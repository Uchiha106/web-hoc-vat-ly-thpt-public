const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const app = fs.readFileSync(require.resolve('../app.js'),'utf8');
test('registration disables the login role and resets it to student', () => {
  const fields = new Proxy({}, {get: (o,k) => o[k] ||= {style:{}}});
  fields.authRole.value = 'teacher';
  const context = {accountField: k=>fields[k],authMode:'login',authMessage() {}};
  vm.runInNewContext(app.slice(app.indexOf('function setAuthMode'),app.indexOf('function resetAuthForm')) + `setAuthMode('register')`,context);
  assert.equal(fields.authRole.value,'student');
  assert.equal(fields.authRole.disabled,true);
  vm.runInNewContext(`setAuthMode('login')`,context);
  assert.equal(fields.authRole.disabled,false);
});

// In-process DOM and Firebase/store fixtures; no network, credentials or real writes.
const path = require('node:path');
const source = fs.readFileSync(require.resolve('../school-ui.js'), 'utf8');
const root = path.join(__dirname, '..');
class Element {
  constructor(tag) { this.tag = tag; this.children = []; this.handlers = {}; this.value = ''; this.files = []; this.textContent = ''; }
  append(...nodes) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children.forEach(n => { n.parent = null; }); this.children = []; this.append(...nodes); }
  get childElementCount() { return this.children.length; }
  get isConnected() { return this.tag === 'root' || !!this.parent?.isConnected; }
  addEventListener(name, fn) { this.handlers[name] = fn; }
  setAttribute() {}
  fire(name) { return this.handlers[name]?.({ preventDefault() {} }); }
  click() { this.fire('click'); }
  remove() { this.parent.children = this.parent.children.filter(child => child !== this); this.parent = null; }
  find(fn) { return this.all(fn)[0]; }
  all(fn) { return [...(fn(this) ? [this] : []), ...this.children.flatMap(n => n.all(fn))]; }
  text() { return this.textContent + this.children.map(n => n.text()).join(' '); }
}
const drain = () => new Promise(resolve => setImmediate(resolve));
const users = {
  admin: { uid: 'admin', email: 'administrator@example.test', emailVerified: false },
  visitor: { uid: 'visitor', email: 'student@example.test', emailVerified: false },
  guest: { uid: 'visitor', isAnonymous: true }
};
function setup() {
  const body = new Element('root'), status = new Element('p');
  const calls = [];
  const send = (name, ...args) => calls.push([name, ...args]);
  let listener, permission, permissionError;
  const auth = {
    currentUser: null,
    onIdTokenChanged(cb) { listener = cb; cb(this.currentUser); },
    switch(user) { this.currentUser = user; listener(user); },
    async signOut() { send('signOut'); this.switch(null); }
  };
  let savedPermission = 'view';
  const store = {
    async isAdmin(id, u) { send('isAdmin', id, u.uid); return u === users.admin; },
    async enter(id, u, code) { send('enter', id, u.uid, code); if (code !== '012345') throw Error('Wrong or expired'); },
    watchPermission(id, uid, cb, err) { send('watch', id, uid); permission = cb; permissionError = err; cb(savedPermission); return () => send('unsubscribe'); },
    async issue(id) { send('issue', id); return { code: '012345', expires: Date.now() + 86400000 }; },
    async visitors(id) { send('visitors', id); return [{ uid: 'visitor', email: users.visitor.email, time: 0, permission: savedPermission }]; },
    async setPermission(id, uid, perm) { send('setPermission', id, uid, perm); savedPermission = perm; },
    async listFiles(id) { send('list', id); return [{ id: 'fixture', name: 'Bài tập.txt' }]; },
    async upload(id, file) { send('upload', id, file.size); },
    async download(id, key) { send('download', id, key); return new Blob(['fixture']); }
  };
  const document = { getElementById: id => id === 'schoolStatus' ? status : body, createElement: tag => new Element(tag) };
  const window = { schoolStore: store, openAuth: () => send('loginModal') };
  const fetch = async url => { send('fetch', url); return { ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(root, url), 'utf8')) }; };
  const URL = { createObjectURL: blob => { send('blob', blob.size); return 'blob:fixture'; }, revokeObjectURL() {} };
  vm.runInNewContext(source, { window, document, auth, fetch, URL, setTimeout: fn => fn() });
  const submit = async value => { const f = body.find(e => e.tag === 'form'); f.find(e => e.tag === 'input').value = value; await f.fire('submit'); await drain(); };
  const buttons = text => body.find(e => e.tag === 'button' && e.textContent === text);
  return { body, status, auth, store, calls, submit, buttons, perm: p => permission(p), error: () => permissionError() };
}

test('guest uses app login entry point and a same-UID link unlocks only school-name input', () => {
  const x = setup();
  x.auth.switch(users.guest);
  x.buttons('Đăng nhập').click();
  assert.deepEqual(x.calls, [['loginModal']]);
  assert.equal(x.body.find(n => n.tag === 'form'), undefined);
  x.auth.switch(users.visitor);
  assert.equal(x.body.all(n => n.tag === 'input').length, 1);
  assert.match(x.body.text(), /Tên trường/);
  assert.equal(x.body.find(n => n.type === 'email'), undefined);
});

test('new Firestore school resolves by exact ID or Vietnamese name', async () => {
  for (const [value, id] of [['THCS_NguyenVanB', 'THCS_NguyenVanB'], ['Trường THCS Nguyễn Văn B', 'THCS_NguyenVanB'], ['Trường THPT Lê Quý Đôn', 'THPT_LeQuyDon'], ['THCS_ExampleMixedCase', 'THCS_ExampleMixedCase']]) {
    const x = setup(); x.auth.switch(users.admin); await x.submit(value);
    assert.deepEqual(x.calls[0], ['isAdmin', id, users.admin.uid]);
    assert.ok(x.buttons('Lấy mã'));
  }
});

test('visitor code, school-specific manifest, exact permissions and logout', async () => {
  const x = setup();
  x.auth.switch(users.visitor);
  await x.submit('không tồn tại');
  assert.match(x.body.text(), /Không tìm thấy/);
  await x.submit(' Trường THPT Nguyễn Văn A ');
  await x.submit('999999');
  assert.match(x.body.text(), /mã sai, hết hạn/);
  assert.deepEqual(x.calls, [['isAdmin', 'THPT_NguyenVanA', 'visitor'], ['enter', 'THPT_NguyenVanA', 'visitor', '999999']]);
  await x.submit('012345');
  assert.match(x.body.text(), /Giới thiệu \(tài liệu mẫu\)/);
  assert.ok(!x.buttons('Tải lên'));
  await x.buttons('Tải xuống').fire('click');
  assert.deepEqual(x.calls.at(-1), ['blob', 7]);
  const before = x.calls.length;
  x.perm('upload');
  assert.ok(!x.buttons('Tải xuống'));
  assert.ok(!x.buttons('Làm mới tệp'));
  assert.doesNotMatch(x.body.text(), /Tài liệu công khai/);
  const input = x.body.find(e => e.type === 'file');
  input.files = [{ size: 245761 }];
  await x.buttons('Tải lên').fire('click');
  assert.match(x.body.text(), /tối đa 240 KiB/);
  input.files = [{ size: 245760 }];
  await x.buttons('Tải lên').fire('click');
  assert.deepEqual(x.calls.slice(before), [['upload', 'THPT_NguyenVanA', 245760]]);
  x.perm('view_upload');
  await drain();
  assert.ok(x.buttons('Tải lên') && x.buttons('Tải xuống'));
  x.auth.switch({ ...users.visitor }); // token refresh should not wipe access
  assert.ok(x.buttons('Tải xuống'));
  x.error();
  assert.ok(!x.buttons('Tải lên'));
  await x.buttons('Đăng xuất').fire('click');
  x.perm('view_upload'); // queued callback must not repopulate signed-out UI
  assert.ok(x.buttons('Đăng nhập') && !x.buttons('Tải xuống'));
  assert.deepEqual(x.calls.slice(-2), [['unsubscribe'], ['signOut']]);
});

test('admin uses north manifest, issues six-digit code, refreshes visitors and sets permissions', async () => {
  const x = setup();
  x.auth.switch(users.admin);
  await x.submit('north');
  assert.match(x.status.textContent, /Bình Minh.*Quản trị viên/);
  assert.match(x.body.text(), /Nội quy/);
  assert.ok(x.buttons('Tải lên') && x.buttons('Tải xuống'));
  await x.buttons('Lấy mã').fire('click');
  assert.match(x.body.text(), /012345.*24 giờ/);
  x.buttons('Làm mới danh sách').click();
  await drain();
  const select = x.body.find(e => e.tag === 'select');
  select.value = 'upload';
  await select.fire('change');
  assert.equal(x.body.find(e => e.tag === 'select').value, 'upload');
  assert.ok(x.calls.some(c => JSON.stringify(c) === JSON.stringify(['setPermission', 'north', 'visitor', 'upload'])));
  assert.ok(x.calls.filter(c => c[0] === 'visitors').length >= 4);
});

test('delayed admin check and downloads cannot leak across account changes', async () => {
  const x = setup();
  x.auth.switch(users.admin);
  let release;
  x.store.isAdmin = () => new Promise(resolve => { release = resolve; });
  const first = x.submit('Bình Minh');
  x.auth.switch(users.visitor);
  release(true);
  await first;
  assert.ok(!x.buttons('Lấy mã'));
  x.store.isAdmin = async () => false;
  await x.submit('THPT_NguyenVanA');
  await x.submit('012345');
  x.store.download = () => new Promise(resolve => { release = resolve; });
  const second = x.buttons('Tải xuống').fire('click');
  x.auth.switch(users.admin);
  release(new Blob(['fixture']));
  await second;
  assert.ok(!x.calls.some(c => c[0] === 'blob'));
  assert.ok(x.buttons('Kiểm tra') && !x.buttons('Tải xuống'));
});

test('index loads store after app and before school UI', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /src="app\.js(?:\?v=[^"]+)?"[\s\S]*src="school-store\.js\?v=[^"]+"[\s\S]*src="school-ui\.js\?v=[^"]+"/);
});
