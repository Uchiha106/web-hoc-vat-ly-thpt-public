# School provisioning (server only)

Use Node 22, `npm ci`, `npm test` in this directory. Never serve this directory with the static frontend. Configure Firebase Functions source `functions` and exclude `functions/**` from Hosting. No service-account keys belong here. Operators must use trusted Application Default Credentials with only the required Firestore permissions and, for direct mode, Auth user lookup.

From this directory run one of these commands. Pipe the organization passphrase from a secret manager into stdin (12+ characters, maximum 72 UTF-8 bytes); never put it on the command line or in source. Always specify the intended project explicitly.

```
node internal/provision.js invite PROJECT_ID SCHOOL_ID ADMIN_EMAIL
node internal/provision.js direct PROJECT_ID SCHOOL_ID ADMIN_EMAIL "School Name"
```

Invite mode prints a single bearer code. Deliver it privately, avoid logging stdout, and communicate the passphrase separately. The code is random, stored by digest, valid for 24 hours and bound to the school ID and verified email. Direct mode resolves the verified, enabled Auth user and creates the school without issuing a code. Neither operation is a public function.

`schoolCreate({inviteCode, orgPassword, name})` returns `{schoolId}`. Verified accounts have five well-formed attempts per 15-minute window, including unsuccessful requests. The transaction consumes the invite and writes the school, private bcrypt password hash, founding membership and profile index together. Existing schools and users already indexed to a school are rejected.

`schoolSetMember({schoolId, uid, role})` returns `{schoolId,uid,role}`. Use a Firebase Auth UID. A verified school admin can assign `student`, `teacher`, `schoolAdmin` or `remove`; admins cannot remove or demote themselves. Remove an existing membership before assigning another school. Authorization reads the canonical `schools/{schoolId}/members/{uid}`; `schoolUsers/{uid}` holds only `{schoolId,role}`. Neither profile fields nor caller-supplied claims grant school roles. Keep client writes denied to all of these paths; allow only self-get on the index. `schoolAttempts`, `schoolInvites` and `schoolSecrets` must never be client-readable or writable.
