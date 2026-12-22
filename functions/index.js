const {onCall} = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const {service} = require('./school');
const files = require('./files');
if (!admin.apps.length) admin.initializeApp();
const db = {
  doc: path => admin.firestore().doc(path),
  runTransaction: fn => admin.firestore().runTransaction(fn)
};
const schools = service(db);
exports.schoolCreate = onCall(request => schools.create(request.auth, request.data));
exports.schoolSetMember = onCall(request => schools.setMember(request.auth, request.data));
Object.assign(exports, files);
// Invite issuance and direct provisioning are intentionally CLI-only.
