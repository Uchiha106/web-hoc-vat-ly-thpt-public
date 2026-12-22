const {randomBytes, createHash} = require('node:crypto');
const bcrypt = require('bcryptjs');
const {HttpsError} = require('firebase-functions/v2/https');
const deny = (code = 'permission-denied') => { throw new HttpsError(code, code); };
const check = ok => { if (!ok) deny('invalid-argument'); };
function id(s) {
  check(typeof s === 'string' && s.length > 0 && s.length <= 128 && !/[\/\x00-\x1f]/.test(s) && !/^\.{1,2}$|^__.*__$/.test(s));
  return s;
}
function email(s) {
  check(typeof s === 'string' && s.length <= 254 && /^[^\s@]+@[^\s@]+$/.test(s));
  return s.toLowerCase();
}
function password(s) {
  check(typeof s === 'string' && s.length >= 12 && Buffer.byteLength(s) <= 72);
  return s;
}
function verified(auth) {
  if (!auth) deny('unauthenticated');
  if (auth.token?.email_verified !== true || !auth.token.email) deny();
  return id(auth.uid);
}
function nameOf(s) {
  check(typeof s === 'string' && s.trim().length && s.length <= 120);
  return s.trim();
}
const digest = s => createHash('sha256').update(s).digest('hex');
function service(db, now = Date.now) {
  const doc = p => db.doc(p);
  const get = async (tx,p) => (await tx.get(doc(p))).data();
  const index = uid => `schoolUsers/${uid}`;
  const member = (school,uid) => `schools/${school}/members/${uid}`;
  function pair(tx,schoolId,uid,role) {
    tx.set(doc(member(schoolId,uid)), {uid,role});
    tx.set(doc(index(uid)), {schoolId,role});
  }
  async function provision(tx, schoolId, uid, name, passwordHash) {
    if (await get(tx,index(uid)) || await get(tx,`schools/${schoolId}`)) deny('already-exists');
    tx.create(doc(`schools/${schoolId}`), {name});
    tx.create(doc(`schoolSecrets/${schoolId}`), {passwordHash});
    pair(tx,schoolId,uid,'schoolAdmin');
  }
  async function attempt(uid) {
    // Commit before validation so failed redemptions count even on rollback.
    await db.runTransaction(async tx => {
      const p = `schoolAttempts/${uid}`, t = now();
      const last = await get(tx,p);
      const window = last && last.until > t ? last : {count:0,until:t+900000};
      if (window.count >= 5) deny('resource-exhausted');
      tx.set(doc(p),{...window,count:window.count+1});
    });
  }
  return {
    async invite({schoolId,email:address,orgPassword}) {
      const code = randomBytes(32).toString('hex');
      const record = {schoolId:id(schoolId),email:email(address),passwordHash:await bcrypt.hash(password(orgPassword),12),expiresAt:now()+86400000};
      await db.runTransaction(tx => { tx.create(doc(`schoolInvites/${digest(code)}`),record); return Promise.resolve(); });
      return code;
    },
    async create(auth,data) {
      const uid = verified(auth), address = email(auth.token.email);
      const {inviteCode,orgPassword,name} = data || {};
      const display = nameOf(name); password(orgPassword);
      check(typeof inviteCode === 'string' && /^[a-f0-9]{64}$/.test(inviteCode));
      await attempt(uid);
      const p = `schoolInvites/${digest(inviteCode)}`;
      return db.runTransaction(async tx => {
        const i = await get(tx,p);
        if (!i || i.email !== address || !(i.expiresAt > now()) || !await bcrypt.compare(orgPassword,i.passwordHash)) deny();
        await provision(tx,id(i.schoolId),uid,display,i.passwordHash);
        tx.delete(doc(p));
        return {schoolId:i.schoolId};
      });
    },
    async direct({schoolId,uid,name,orgPassword}) {
      id(schoolId); id(uid); const display = nameOf(name);
      const hash = await bcrypt.hash(password(orgPassword),12);
      await db.runTransaction(tx => provision(tx,schoolId,uid,display,hash));
      return {schoolId};
    },
    async setMember(auth,data) {
      const actor = verified(auth), {schoolId,uid,role} = data || {};
      id(schoolId); id(uid); check(['teacher','student','schoolAdmin','remove'].includes(role));
      return db.runTransaction(async tx => {
        const admin = await get(tx,member(schoolId,actor));
        if (admin?.role !== 'schoolAdmin' || (actor === uid && role !== 'schoolAdmin')) deny();
        const current = await get(tx,index(uid));
        if (current && current.schoolId !== schoolId) deny('failed-precondition');
        if (role === 'remove') {
          tx.delete(doc(member(schoolId,uid))); tx.delete(doc(index(uid)));
        } else pair(tx,schoolId,uid,role);
        return {schoolId,uid,role};
      });
    }
  };
}
module.exports = {service};
