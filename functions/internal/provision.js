const {applicationDefault,initializeApp} = require('firebase-admin/app');
const {getFirestore} = require('firebase-admin/firestore');
const {getAuth} = require('firebase-admin/auth');
const {service} = require('../school');

async function main([mode,projectId,schoolId,email,...words]) {
  if (!['invite','direct'].includes(mode) || !projectId || !schoolId || !email ||
      (mode === 'direct' ? !words.length : words.length) || process.stdin.isTTY) {
    throw Error('usage');
  }
  let buf = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    if (buf.length + chunk.length > 80) throw Error('password length');
    buf = Buffer.concat([buf,chunk]);
  }
  const orgPassword = buf.toString('utf8').replace(/\r?\n$/, '');
  const app = initializeApp({credential:applicationDefault(),projectId});
  const api = service(getFirestore(app));
  if (mode === 'invite') {
    process.stdout.write(await api.invite({schoolId,email,orgPassword})+'\n');
  } else {
    const user = await getAuth(app).getUserByEmail(email);
    if (!user.emailVerified || user.disabled) throw Error('invalid user');
    await api.direct({schoolId,uid:user.uid,name:words.join(' '),orgPassword});
    process.stdout.write('School provisioned.\n');
  }
}
main(process.argv.slice(2)).catch(() => {
  console.error('Provisioning failed. Check arguments, password input, ADC permissions and target account. See README.md.');
  process.exitCode = 1;
});
