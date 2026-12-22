const {onCall, HttpsError} = require('firebase-functions/v2/https');
const admin = require('firebase-admin');

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_BASE64 = 4 * Math.ceil(MAX_BYTES / 3);
const OPTIONS = {maxInstances: 10, concurrency: 4, memory: '512MiB'};
const ROLES = new Set(['student', 'teacher', 'schoolAdmin']);
const AUDIENCES = new Set(['school', 'teachers', 'admins', 'class', 'selected']);

function fail(code, message) { throw new HttpsError(code, message); }
function validId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    && !/[\/\x00-\x1f\x7f]/.test(value) && !/^\.{1,2}$|^__.*__$/.test(value);
}
function id(value, key) {
  if (!validId(value)) fail('invalid-argument', `Invalid ${key}`);
  return value;
}
function object(school, fileId) {
  return admin.storage().bucket().file(`${school.path}/files/${fileId}`);
}
async function context(request, manage = false) {
  if (!request.auth) fail('unauthenticated', 'Authentication required');
  const {uid} = request.auth;
  if (!validId(uid)) fail('permission-denied', 'School access required');
  const data = request.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('invalid-argument', 'Invalid request');
  if (!admin.apps.length) admin.initializeApp();
  const db = admin.firestore();
  const school = db.doc(`schools/${id(data.schoolId, 'schoolId')}`);
  const me = await db.doc(`${school.path}/members/${uid}`).get();
  const role = me.data()?.role;
  if (!ROLES.has(role) || (manage && role !== 'schoolAdmin') || !(await school.get()).exists) {
    fail('permission-denied', 'School access required');
  }
  return {data, db, school, uid, role};
}
function aclOf(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !AUDIENCES.has(value.audience)) return null;
  const {audience, classId, uids} = value;
  if (audience === 'class') return validId(classId) ? {audience, classId} : null;
  if (audience === 'selected') {
    return Array.isArray(uids) && uids.length > 0 && uids.length <= 100 && uids.every(validId)
      ? {audience, uids: [...new Set(uids)]} : null;
  }
  return {audience};
}
async function readClass(ctx, classId) {
  return (await ctx.db.doc(`${ctx.school.path}/classes/${classId}`).get()).data();
}
async function validatedAcl(ctx, value) {
  const acl = aclOf(value);
  if (!acl) fail('invalid-argument', 'Invalid ACL');
  if (acl.audience === 'class' && !validId((await readClass(ctx, acl.classId))?.ownerUid)) {
    fail('failed-precondition', 'School class not available');
  }
  if (acl.audience === 'selected') {
    const recipients = await Promise.all(acl.uids.map(uid => ctx.db.doc(`${ctx.school.path}/members/${uid}`).get()));
    if (!recipients.every(snap => ROLES.has(snap.data()?.role))) {
      fail('failed-precondition', 'Selected recipients must be school members');
    }
  }
  return acl;
}
async function classAccess(ctx, classId) {
  const room = await readClass(ctx, classId);
  if (!validId(room?.ownerUid)) return false;
  if (room.ownerUid === ctx.uid) return true;
  const member = await ctx.db.doc(`${ctx.school.path}/classes/${classId}/members/${ctx.uid}`).get();
  return member.data()?.status === 'approved';
}
function canRead(ctx, acl, cache) {
  switch (acl?.audience) {
    case 'school': return true;
    case 'teachers': return ctx.role === 'teacher' || ctx.role === 'schoolAdmin';
    case 'admins': return ctx.role === 'schoolAdmin';
    case 'selected': return acl.uids.includes(ctx.uid);
    case 'class':
      if (!cache.has(acl.classId)) cache.set(acl.classId, classAccess(ctx, acl.classId));
      return cache.get(acl.classId);
    default: return false;
  }
}
function bytesOf(base64) {
  if (typeof base64 !== 'string' || !base64.length) fail('invalid-argument', 'Base64 required');
  if (base64.length > MAX_BASE64) fail('resource-exhausted', 'File exceeds 5 MiB');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.length > MAX_BYTES) fail('resource-exhausted', 'File exceeds 5 MiB');
  if (!bytes.length || bytes.toString('base64') !== base64) fail('invalid-argument', 'Expected standard padded base64');
  return bytes;
}
function nameOf(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 255 || /[\\/\x00-\x1f\x7f]/.test(value)
      || /^\.{1,2}$/.test(value.trim())) fail('invalid-argument', 'Invalid file name');
  return value.trim();
}
function missing() { fail('not-found', 'File not found'); }
function fileRef(ctx) { return ctx.school.collection('files').doc(id(ctx.data.fileId, 'fileId')); }

const schoolFiles = onCall(OPTIONS, async request => {
  const ctx = await context(request);
  const snapshots = await ctx.school.collection('files').orderBy('createdAt', 'desc').get();
  const cache = new Map();
  const files = [];
  for (const snap of snapshots.docs) {
    const {name, acl: storedAcl} = snap.data();
    const acl = aclOf(storedAcl);
    if (typeof name === 'string' && await canRead(ctx, acl, cache)) {
      files.push({id: snap.id, name, ...(ctx.role === 'schoolAdmin' ? {acl} : {})});
    }
  }
  return {files};
});

const schoolUpload = onCall(OPTIONS, async request => {
  const ctx = await context(request, true);
  const {name: rawName, base64, acl: rawAcl} = ctx.data;
  const name = nameOf(rawName);
  const bytes = bytesOf(base64);
  const acl = await validatedAcl(ctx, rawAcl);
  const ref = ctx.school.collection('files').doc();
  const blob = object(ctx.school, ref.id);
  await blob.save(bytes, {
    resumable: false,
    preconditionOpts: {ifGenerationMatch: 0},
    metadata: {contentType: 'application/octet-stream', cacheControl: 'private, no-store'},
  });
  try {
    await ref.create({name, acl, size: bytes.length, createdBy: ctx.uid, createdAt: admin.firestore.FieldValue.serverTimestamp()});
  } catch (error) {
    // A transport error is ambiguous; remove the blob only if absence is confirmed.
    const status = await ref.get().catch(() => null);
    if (status && !status.exists) await blob.delete({ignoreNotFound: true}).catch(() => {});
    throw error;
  }
  return {id: ref.id, name, acl};
});

const schoolReadFile = onCall(OPTIONS, async request => {
  const ctx = await context(request);
  const ref = fileRef(ctx);
  const file = (await ref.get()).data();
  if (!file || typeof file.name !== 'string' || !await canRead(ctx, aclOf(file.acl), new Map())) missing();
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > MAX_BYTES) {
    fail('resource-exhausted', 'Invalid file size');
  }
  const stream = object(ctx.school, ref.id).createReadStream();
  const chunks = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      size += chunk.length;
      if (size > MAX_BYTES) fail('resource-exhausted', 'File exceeds 5 MiB');
      chunks.push(chunk);
    }
  } catch (error) {
    if (Number(error.code) === 404) missing();
    throw error;
  } finally {
    stream.destroy();
  }
  if (size !== file.size) fail('data-loss', 'File size mismatch');
  return {name: file.name, base64: Buffer.concat(chunks, size).toString('base64')};
});

const schoolSetAcl = onCall(OPTIONS, async request => {
  const ctx = await context(request, true);
  const ref = fileRef(ctx);
  const file = (await ref.get()).data();
  if (!file) missing();
  const acl = await validatedAcl(ctx, ctx.data.acl);
  await ref.update({acl, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
  return {id: ref.id, name: file.name, acl};
});

const schoolDeleteFile = onCall(OPTIONS, async request => {
  const ctx = await context(request, true);
  const ref = fileRef(ctx);
  if (!(await ref.get()).exists) missing();
  await object(ctx.school, ref.id).delete({ignoreNotFound: true});
  await ref.delete();
  return {deleted: true};
});
module.exports = {schoolFiles, schoolUpload, schoolReadFile, schoolSetAcl, schoolDeleteFile};
