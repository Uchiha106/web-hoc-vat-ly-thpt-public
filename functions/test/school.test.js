const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const {service} = require('../school');

// Serialized copy-on-write transactions: no partial writes on rejection.
function fixture() {
  let rows = new Map(), queue = Promise.resolve();
  const db = {doc: p => p, runTransaction(fn) {
    const task = queue.then(async () => {
      const next = new Map(rows);
      const result = await fn({get: async p => ({data: () => next.get(p)}),
        create(p,v) { assert.ok(!next.has(p)); next.set(p,v); },
        set: (p,v) => next.set(p,v), delete: p => next.delete(p)});
      rows = next; return result;
    }); queue = task.catch(() => {}); return task;
  }};
  let now = 1000;
  return {api: service(db, () => now), advance: n => now += n, read: p => rows.get(p)};
}
const pass = 'fixture-passphrase';
const actor = {uid:'alice',token:{email:'alice@example.invalid',email_verified:true}};
const bound = {schoolId:'north',email:actor.token.email,orgPassword:pass};
const form = {name:'North',orgPassword:pass};
test('one invite creates one school and paired admin records', async () => {
  const {api,read} = fixture(); const inviteCode = await api.invite(bound);
  const create = () => api.create(actor,{...form,inviteCode});
  const results = await Promise.allSettled([create(),create()]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.deepEqual(read('schoolUsers/alice'),{schoolId:'north',role:'schoolAdmin'});
  assert.equal(read('schools/north/members/alice').role,'schoolAdmin');
  assert.ok(await bcrypt.compare(pass,read('schoolSecrets/north').passwordHash));
});

test('redemption requires the verified invitee, correct password and unexpired code', async () => {
  const {api,advance,read} = fixture(); const inviteCode = await api.invite(bound);
  const data = {...form,inviteCode};
  await assert.rejects(api.create(null,data),{code:'unauthenticated'});
  await assert.rejects(api.create({...actor,token:{...actor.token,email_verified:false}},data),{code:'permission-denied'});
  await assert.rejects(api.create({...actor,token:{...actor.token,email:'other@example.invalid'}},data),{code:'permission-denied'});
  await assert.rejects(api.create(actor,{...data,orgPassword:'incorrect passphrase'}),{code:'permission-denied'});
  advance(86400000);
  await assert.rejects(api.create(actor,data),{code:'permission-denied'});
  assert.equal(read('schoolUsers/alice'),undefined);
});

test('failed attempts count and the limit resets after the window', async () => {
  const {api,advance} = fixture(); const data = {...form,inviteCode:'0'.repeat(64)};
  for (let n=0;n<5;n++) await assert.rejects(api.create(actor,data),{code:'permission-denied'});
  await assert.rejects(api.create(actor,data),{code:'resource-exhausted'});
  advance(900000);
  await assert.rejects(api.create(actor,data),{code:'permission-denied'});
});

test('admin changes synchronize both membership records and enforce one school', async () => {
  const {api,read} = fixture(); const other = {...actor,uid:'bob'};
  await api.direct({...bound,uid:'alice',name:'North'});
  await api.direct({...bound,schoolId:'south',uid:'bob',name:'South'});
  const edit = (auth,schoolId,uid,role) => api.setMember(auth,{schoolId,uid,role});
  await assert.rejects(edit(other,'north','target','teacher'),{code:'permission-denied'});
  await assert.rejects(edit(actor,'north','alice','remove'),{code:'permission-denied'});
  for (const role of ['student','teacher','schoolAdmin']) {
    await edit(actor,'north','target',role);
    assert.deepEqual(read('schoolUsers/target'),{schoolId:'north',role});
    assert.equal(read('schools/north/members/target').role,role);
  }
  for (const role of ['student','remove']) await assert.rejects(edit(other,'south','target',role),{code:'failed-precondition'});
  await edit(actor,'north','target','remove');
  assert.equal(read('schools/north/members/target'),undefined);
  assert.equal(read('schoolUsers/target'),undefined);
  await edit(other,'south','target','student');
  await assert.rejects(api.direct({...bound,schoolId:'west',uid:'target',name:'West'}),{code:'already-exists'});
  assert.equal(read('schools/west'),undefined);
});
