const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {Readable} = require('node:stream');
const {createRequire} = require('node:module');
const {runInNewContext} = require('node:vm');
const {join} = require('node:path');

const path = join(__dirname, 'files.js');
const source = readFileSync(path, 'utf8');
const actual = createRequire(path);
const max = 5 * 1024 * 1024;

function fixture() {
  let seq = 0;
  const docs = new Map([
    ['schools/north', {name: 'North'}], ['schools/south', {name: 'South'}],
    ...['alice:schoolAdmin', 'bea:teacher', 'cal:student', 'dan:student'].map(x => {
      const [uid, role] = x.split(':'); return [`schools/north/members/${uid}`, {role}];
    }),
    ['schools/south/members/sam', {role: 'schoolAdmin'}],
    ['schoolUsers/outsider', {schoolId: 'north', role: 'schoolAdmin'}],
  ]);
  const blobs = new Map();
  const accesses = [];
  function doc(key) {
    const ref = {path: key, id: key.split('/').at(-1), collection: c => db.collection(`${key}/${c}`),
      async get() { accesses.push(key); return snapshot(ref); },
      async create(value) { assert.ok(!docs.has(key)); docs.set(key, value); },
      async update(value) { assert.ok(docs.has(key)); docs.set(key, {...docs.get(key), ...value}); },
      async delete() { docs.delete(key); },
    };
    return ref;
  }
  const snapshot = ref => ({ref, id: ref.id, exists: docs.has(ref.path), data: () => docs.get(ref.path)});
  const db = {doc, collection(key) { const col = {
    doc(id = `file${++seq}`) { return doc(`${key}/${id}`); },
    orderBy() { return col; },
    async get() { return {docs: [...docs.keys()].filter(k => k.startsWith(`${key}/`) && !k.slice(key.length + 1).includes('/')).map(k => snapshot(doc(k)))}; },
  }; return col; }};
  const bucket = {file(key) { return {
    async save(bytes, opts) { assert.ok(!blobs.has(key)); blobs.set(key, {bytes, opts}); },
    createReadStream() { return Readable.from(blobs.has(key) ? [blobs.get(key).bytes] : (async function* () { throw Object.assign(new Error('missing'), {code: 404}); })()); },
    async delete() { blobs.delete(key); },
  }; }};
  const admin = {apps: [{}], firestore: Object.assign(() => db, {FieldValue: {serverTimestamp: () => 1}}), storage: () => ({bucket: () => bucket})};
  const module = {exports: {}};
  runInNewContext(source, {module, require: id => id === 'firebase-admin' ? admin : actual(id), Buffer, process}, {filename: path});
  const call = async (fn, uid, data = {}) => JSON.parse(JSON.stringify(await module.exports[fn].run({auth: uid ? {uid} : undefined, data: {schoolId: 'north', ...data}})));
  const upload = (acl = {audience: 'school'}, extra = {}) => call('schoolUpload', 'alice', {name: 'lesson.pdf', base64: 'SGk=', acl, ...extra});
  return {call, upload, docs, blobs, accesses, handlers: module.exports};
}
const code = code => err => err.code === code;

test('exports v2 callables and round trips base64 without a URL or token', async () => {
  const {call, upload, blobs, handlers} = fixture();
  for (const fn of ['schoolFiles', 'schoolUpload', 'schoolReadFile', 'schoolSetAcl', 'schoolDeleteFile']) {
    assert.equal(handlers[fn].__endpoint.platform, 'gcfv2');
  }
  const stored = await upload();
  assert.deepEqual(await call('schoolFiles', 'cal'), {files: [{id: stored.id, name: 'lesson.pdf'}]});
  assert.deepEqual(await call('schoolReadFile', 'cal', {fileId: stored.id}), {name: 'lesson.pdf', base64: 'SGk='});
  assert.equal(blobs.size, 1);
  const [key, obj] = [...blobs][0];
  assert.equal(key, `schools/north/files/${stored.id}`);
  assert.equal(obj.opts.preconditionOpts.ifGenerationMatch, 0);
  assert.equal(obj.opts.metadata.contentType, 'application/octet-stream');
  assert.equal(obj.opts.metadata.metadata?.firebaseStorageDownloadTokens, undefined);
  assert.equal(obj.opts.public, undefined);
});

test('canonical membership gates all calls before file metadata and forbids ordinary members from mutating', async () => {
  const {call, upload, docs, accesses} = fixture();
  const {id: fileId} = await upload();
  accesses.length = 0;
  for (const fn of ['schoolFiles', 'schoolUpload', 'schoolReadFile', 'schoolSetAcl', 'schoolDeleteFile']) {
    await assert.rejects(call(fn, null, {fileId}), code('unauthenticated'));
    await assert.rejects(call(fn, 'sam', {fileId}), code('permission-denied'));
    await assert.rejects(call(fn, 'outsider', {fileId}), code('permission-denied'));
  }
  assert.ok(!accesses.some(p => p.includes('/files/')));
  for (const fn of ['schoolUpload', 'schoolSetAcl', 'schoolDeleteFile']) {
    await assert.rejects(call(fn, 'bea', {fileId}), code('permission-denied'));
  }
  docs.delete('schools/north/members/cal');
  await assert.rejects(call('schoolReadFile', 'cal', {fileId}), code('permission-denied'));
});

test('audiences restrict both lists and bytes; admin manages ACL independently of read access', async () => {
  const {call, upload} = fixture();
  const {id: teacher} = await upload({audience: 'teachers'});
  const {id: admin} = await upload({audience: 'admins'});
  const {id: selected} = await upload({audience: 'selected', uids: ['cal', 'cal']});
  const visible = async uid => (await call('schoolFiles', uid)).files.map(f => f.id).sort();
  assert.deepEqual(await visible('bea'), [teacher]);
  assert.deepEqual(await visible('cal'), [selected]);
  assert.deepEqual(await visible('dan'), []);
  await assert.rejects(call('schoolReadFile', 'bea', {fileId: admin}), code('not-found'));
  await assert.rejects(call('schoolReadFile', 'alice', {fileId: selected}), code('not-found'));
  await call('schoolSetAcl', 'alice', {fileId: selected, acl: {audience: 'school'}});
  assert.deepEqual(await visible('dan'), [selected]);
  await call('schoolDeleteFile', 'alice', {fileId: selected});
  assert.deepEqual(await visible('cal'), []);
});

test('class audience ignores legacy classes and same-id classes in another school', async () => {
  const {call, upload, docs} = fixture();
  const acl = {audience: 'class', classId: 'physics'};
  docs.set('classrooms/physics', {ownerUid: 'bea'});
  docs.set('classMemberships/physics_cal', {classId: 'physics', uid: 'cal', status: 'approved'});
  docs.set('schools/south/classes/physics', {ownerUid: 'bea'});
  await assert.rejects(upload(acl), code('failed-precondition'));
  docs.set('schools/north/classes/physics', {ownerUid: 'bea'});
  docs.set('schools/north/classes/physics/members/cal', {status: 'approved'});
  const {id: fileId} = await upload(acl);
  for (const uid of ['bea', 'cal']) assert.equal((await call('schoolReadFile', uid, {fileId})).base64, 'SGk=');
  for (const uid of ['alice', 'dan']) assert.deepEqual(await call('schoolFiles', uid), {files: []});
  docs.delete('schools/north/classes/physics');
  await assert.rejects(call('schoolReadFile', 'cal', {fileId}), code('not-found'));
});

test('validates base64, identifiers and ACLs and stops oversized streams', async () => {
  const {call, upload, docs, blobs} = fixture();
  for (const base64 of ['SGk', 'SGk=\n', '.Gk=', 'YR==', '', Buffer.alloc(max + 1).toString('base64')]) {
    await assert.rejects(upload(undefined, {base64}), err => ['invalid-argument', 'resource-exhausted'].includes(err.code));
  }
  await assert.rejects(upload({audience: 'selected', uids: ['x/y']}), code('invalid-argument'));
  await assert.rejects(upload({audience: 'selected', uids: ['sam']}), code('failed-precondition'));
  await assert.rejects(call('schoolSetAcl', 'alice', {schoolId: '../south', fileId: 'file1'}), code('invalid-argument'));
  assert.equal(blobs.size, 0);
  const {id: fileId} = await upload(undefined, {base64: Buffer.alloc(max).toString('base64')});
  assert.equal(Buffer.from((await call('schoolReadFile', 'cal', {fileId})).base64, 'base64').length, max);
  blobs.get(`schools/north/files/${fileId}`).bytes = Buffer.alloc(max + 1);
  await assert.rejects(call('schoolReadFile', 'cal', {fileId}), code('resource-exhausted'));
  docs.get(`schools/north/files/${fileId}`).acl = undefined;
  assert.deepEqual(await call('schoolFiles', 'cal'), {files: []});
});
