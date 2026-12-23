/* Load after Firebase compat initialization and before the school UI. */
(() => {
  'use strict';
  const db = () => firebase.firestore();
  const server = { source: 'server' };
  const timestamp = () => firebase.firestore.FieldValue.serverTimestamp();
  function key(value) {
    if (typeof value !== 'string' || !value || value.includes('/') || ['.', '..'].includes(value)) throw new Error('Invalid document ID');
    return value;
  }
  const school = id => db().collection('sharedSchools').doc(key(id));
  const member = (id, uid) => school(id).collection('visitors').doc(key(uid));
  const files = id => school(id).collection('files');
  function eligible(user) {
    const live = firebase.auth().currentUser;
    return !!(live && !live.isAnonymous && live.email && user && user.uid === live.uid);
  }
  async function isAdmin(id, user) {
    if (!eligible(user)) return false;
    // Only the matching active admin can get this document under the Rules.
    try { return (await db().collection('admin').doc(key(id)).get(server)).exists; }
    catch (e) { if (e.code === 'permission-denied') return false; throw e; }
  }
  async function issue(id) {
    const ref = school(id).collection('access').doc('current');
    await db().runTransaction(async tx => {
      const previous = (await tx.get(ref)).data()?.code;
      let code, n;
      do {
        do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= 4294000000);
        code = String(n % 1000000).padStart(6, '0');
      } while (code === previous);
      tx.set(ref, { code, issuedAt: timestamp() });
    });
    const { code, issuedAt } = (await ref.get(server)).data();
    return { code, expires: issuedAt.toMillis() + 86400000 };
  }
  async function enter(id, user, code) {
    if (!eligible(user) || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Sign in and enter six digits');
    const ref = member(id, user.uid), email = firebase.auth().currentUser.email;
    await db().runTransaction(async tx => {
      const previous = await tx.get(ref);
      tx.set(ref, { code, email, time: timestamp(), permission: previous.exists ? previous.data().permission : 'view' });
    });
  }
  async function visitors(id) {
    const result = await school(id).collection('visitors').get(server);
    return result.docs.map(doc => ({ uid: doc.id, email: doc.get('email'), time: doc.get('time').toMillis(), permission: doc.get('permission') }));
  }
  async function setPermission(id, uid, permission) {
    if (!['view', 'upload', 'view_upload'].includes(permission)) throw new Error('Invalid permission');
    await member(id, uid).update({ permission });
  }
  function watchPermission(id, uid, callback, error) {
    return member(id, uid).onSnapshot({ includeMetadataChanges: true }, snap => {
      callback(!snap.metadata.fromCache && !snap.metadata.hasPendingWrites && snap.exists ? snap.get('permission') : null);
    }, error);
  }
  async function listFiles(id) {
    return (await files(id).get(server)).docs.map(doc => ({ name: doc.get('name'), id: doc.id }));
  }
  async function upload(id, file) {
    if (!file || file.size > 245760 || !file.name || file.name.length > 200) throw new Error('Invalid file (maximum 240 KiB and 200 name characters)');
    const body = firebase.firestore.Blob.fromUint8Array(new Uint8Array(await file.arrayBuffer()));
    await files(id).add({ name: file.name, body });
  }
  async function download(id, fileId) {
    const snap = await files(id).doc(key(fileId)).get(server);
    if (!snap.exists) throw new Error('File not found');
    return new Blob([snap.get('body').toUint8Array()], { type: 'application/octet-stream' });
  }
  window.schoolStore = Object.freeze({ isAdmin, issue, enter, visitors, setPermission, watchPermission, listFiles, upload, download });
})();
