(() => {
  'use strict';
  const body = document.getElementById('schoolBody');
  const status = document.getElementById('schoolStatus');
  if (!body || !status) return;
  const session = typeof auth !== 'undefined' ? auth : null;
  const store = window.schoolStore;
  const maxBytes = 240 * 1024;
  const permissions = { view: 'Xem', upload: 'Tải lên', view_upload: 'Xem và tải lên' };
  const schools = [
    { id: 'THPT_NguyenVanA', name: 'Trường THPT Nguyễn Văn A', aliases: ['THPT Nguyễn Văn A', 'Nguyễn Văn A'] },
    { id: 'THCS_NguyenVanB', name: 'Trường THCS Nguyễn Văn B', aliases: ['THCS Nguyễn Văn B', 'Nguyễn Văn B'] },
    { id: 'north', name: 'Trường THPT Bình Minh', aliases: ['THPT Bình Minh', 'Bình Minh'] }
  ];
  const key = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/[\s_-]+/g, '');
  function schoolFor(text) {
    const known = schools.find(s => [s.id, s.name, ...s.aliases].some(a => key(a) === key(text)));
    if (known) return known;
    // Preserve the case of an exact Firestore ID. For a school name, use the conventional Level_Name ID.
    let id = text;
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,119}$/.test(id)) {
      const words = text.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g,'d').replace(/Đ/g,'D').trim().match(/^(?:truong\s+)?(THCS|THPT|TH|MN)\s+([a-z0-9]+(?:\s+[a-z0-9]+)*)$/i);
      if (!words) return null;
      id = words[1].toUpperCase() + '_' + words[2].split(/\s+/).map(w => w[0].toUpperCase()+w.slice(1).toLowerCase()).join('');
      if (id.length > 120) return null;
    }
    return {id, name: text};
  }
  const account = u => Boolean(u?.uid && !u.isAnonymous);
  const date = ms => Number.isFinite(ms) ? new Date(ms).toLocaleString('vi-VN') : '—';
  let user = null, generation = 0, unsubscribe;

  function el(tag, text, props) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    return Object.assign(n, props);
  }
  function button(text, action) {
    const b = el('button', text, { type: 'button', className: 'secondary-btn' });
    b.addEventListener('click', action);
    return b;
  }
  function field(text, attrs) {
    const label = el('label', text), input = el('input', null, attrs);
    label.append(input);
    return { label, input };
  }
  function note(parent) {
    const n = el('p', '', { className: 'panel-note' });
    n.setAttribute('role', 'status');
    parent.append(n);
    return n;
  }
  function reset(text) {
    ++generation;
    const stop = unsubscribe;
    unsubscribe = null;
    stop?.();
    body.replaceChildren();
    status.textContent = text;
    return generation;
  }
  const current = token => token === generation && account(user) && account(session.currentUser) && session.currentUser.uid === user.uid;
  function form(labelText, attrs, actionText, submit) {
    const f = el('form');
    const { label, input } = field(labelText, { ...attrs, required: true });
    const b = el('button', actionText, { type: 'submit', className: 'secondary-btn' });
    f.append(label, b);
    const message = note(f);
    f.addEventListener('submit', async e => {
      e.preventDefault();
      if (b.disabled) return;
      b.disabled = input.disabled = true;
      try { await submit(input.value.trim(), message); }
      finally { b.disabled = input.disabled = false; }
    });
    body.append(f);
  }
  function toolbar(token, back) {
    const bar = el('div');
    if (back) bar.append(button('Đổi trường', () => { if (current(token)) chooseSchool(); }));
    bar.append(button('Đăng xuất', async () => {
      if (!current(token)) return;
      const pending = reset('Đang đăng xuất…');
      try { await session.signOut(); }
      catch {
        if (generation !== pending) return;
        authChanged(session.currentUser);
        status.textContent = 'Không thể đăng xuất. Vui lòng thử lại.';
      }
    }));
    body.append(bar);
  }
  function authChanged(next) {
    user = next;
    if (account(user)) { chooseSchool(); return; }
    reset('Đăng nhập để sử dụng khu vực trường.');
    if (typeof window.openAuth === 'function') body.append(button('Đăng nhập', () => window.openAuth()));
  }
  function chooseSchool() {
    const token = reset(`Tài khoản: ${user.email || 'Đã đăng nhập'}`);
    form('Tên trường', { type: 'text', autocomplete: 'organization' }, 'Kiểm tra', async (text, message) => {
      if (!current(token)) return;
      const school = schoolFor(text);
      if (!school) { message.textContent = 'Không tìm thấy trường này.'; return; }
      message.textContent = 'Đang kiểm tra quyền…';
      try {
        const admin = await store.isAdmin(school.id, user);
        if (current(token)) (admin === true ? adminPanel : visitorCode)(school);
      } catch {
        if (current(token)) message.textContent = 'Không thể kiểm tra quyền trường. Vui lòng thử lại.';
      }
    });
    toolbar(token);
  }
  function visitorCode(school) {
    const token = reset(`${school.name} · Nhập mã truy cập để tiếp tục.`);
    form('Mã truy cập (6 chữ số)', { type: 'text', inputMode: 'numeric', pattern: '[0-9]{6}', maxLength: 6, autocomplete: 'off' }, 'Mở trường', async (code, message) => {
      if (!current(token) || !/^[0-9]{6}$/.test(code)) return;
      message.textContent = 'Đang kiểm tra mã…';
      try { await store.enter(school.id, user, code); }
      catch {
        if (current(token)) message.textContent = 'Không thể mở trường: mã sai, hết hạn hoặc dịch vụ không khả dụng.';
        return;
      }
      if (current(token)) watchVisitor(school);
    });
    toolbar(token, true);
  }
  function watchVisitor(school) {
    const token = reset(`${school.name} · Đang tải quyền…`);
    toolbar(token, true);
    const panel = el('div');
    body.append(panel);
    let access;
    function show(permission = null) {
      if (!current(token) || permission === access) return;
      access = permission;
      panel.replaceChildren();
      const title = Object.hasOwn(permissions, access) ? permissions[access] : '';
      status.textContent = `${school.name} · ${title || 'Chưa có quyền dùng tệp'}`;
      if (title) filePanel(panel, school, access, () => current(token) && permission === access);
    }
    function unavailable() {
      if (!current(token)) return;
      access = undefined;
      panel.replaceChildren();
      status.textContent = `${school.name} · Không thể tải quyền. Hãy chọn lại trường.`;
    }
    try { unsubscribe = store.watchPermission(school.id, user.uid, show, unavailable); }
    catch { unavailable(); }
  }
  function adminPanel(school) {
    const token = reset(`${school.name} · Quản trị viên`);
    const active = () => current(token);
    toolbar(token, true);
    const codeMessage = note(body);
    const issue = button('Lấy mã', async () => {
      if (!active() || issue.disabled) return;
      issue.disabled = true;
      codeMessage.textContent = 'Đang tạo mã…';
      try {
        const { code, expires } = await store.issue(school.id);
        if (!active()) return;
        if (!/^[0-9]{6}$/.test(String(code)) || !Number.isFinite(expires)) throw new Error('Invalid code response');
        codeMessage.textContent = `Mã truy cập: ${code} · Hết hạn: ${date(expires)} (24 giờ)`;
        await refresh();
      } catch {
        if (active()) codeMessage.textContent = 'Không thể cấp mã truy cập.';
      } finally { issue.disabled = false; }
    });
    const list = el('ul');
    body.append(issue, el('h3', 'Người truy cập'), button('Làm mới danh sách', () => void refresh()), list);
    const message = note(body);
    let request = 0;
    async function refresh() {
      if (!active()) return;
      const version = ++request;
      message.textContent = 'Đang tải danh sách…';
      try {
        const visitors = await store.visitors(school.id);
        if (!active() || request !== version) return;
        list.replaceChildren(...visitors.map(v => {
          const row = el('li');
          const label = el('label', `${v.email || v.uid} · ${date(v.time)} · Quyền `);
          const select = el('select');
          select.append(...Object.entries(permissions).map(([value, text]) => el('option', text, { value })));
          select.value = v.permission;
          select.addEventListener('change', async () => {
            if (!active() || !row.isConnected || select.disabled) return;
            select.disabled = true;
            try { await store.setPermission(school.id, v.uid, select.value); if (active()) await refresh(); }
            catch {
              if (active() && row.isConnected) { select.value = v.permission; message.textContent = 'Không thể cập nhật quyền truy cập.'; }
            } finally { select.disabled = false; }
          });
          label.append(select);
          row.append(label);
          return row;
        }));
        message.textContent = visitors.length ? '' : 'Chưa có người truy cập.';
      } catch {
        if (active() && request === version) { list.replaceChildren(); message.textContent = 'Không thể tải danh sách người truy cập.'; }
      }
    }
    void refresh();
    filePanel(body, school, 'view_upload', active);
  }
  async function showManifest(panel, school, active) {
    const folder = `school-files/${school.id}/`;
    panel.append(el('h3', 'Tài liệu công khai'), el('p', 'Tài liệu mẫu được công khai trên GitHub Pages; không dùng cho dữ liệu riêng tư.', { className: 'panel-note' }));
    const message = note(panel);
    message.textContent = 'Đang tải tài liệu…';
    try {
      const response = await fetch(`${folder}manifest.json`);
      if (!response.ok) throw new Error('Manifest unavailable');
      const data = await response.json();
      if (data.schoolId !== school.id || !Array.isArray(data.documents)) throw new Error('Invalid manifest');
      if (!active()) return;
      const list = el('ul');
      for (const doc of data.documents) {
        if (typeof doc?.name !== 'string' || typeof doc.path !== 'string' || !doc.path.startsWith(folder) || !/^[\w-]+\.[\w-]+$/.test(doc.path.slice(folder.length))) continue;
        const row = el('li');
        row.append(el('a', doc.name, { href: doc.path, target: '_blank', rel: 'noopener noreferrer' }));
        list.append(row);
      }
      message.textContent = list.childElementCount ? '' : 'Chưa có tài liệu công khai.';
      panel.append(list);
    } catch {
      if (active()) message.textContent = 'Không thể tải tài liệu công khai.';
    }
  }
  function filePanel(parent, school, permission, currentAccess) {
    const panel = el('div');
    parent.append(panel);
    const active = () => currentAccess() && panel.isConnected;
    const view = permission === 'view' || permission === 'view_upload';
    if (view) void showManifest(panel, school, active);
    panel.append(el('h3', 'Tệp dùng chung'));
    const message = note(panel);
    let refresh = () => {};
    if (view) {
      const list = el('ul');
      let request = 0;
      refresh = async () => {
        if (!active()) return;
        const version = ++request;
        try {
          const files = await store.listFiles(school.id);
          if (!active() || version !== request) return;
          list.replaceChildren(...files.map(file => {
            const row = el('li', `${file.name} `);
            const download = button('Tải xuống', async () => {
              if (!active() || !row.isConnected || download.disabled) return;
              download.disabled = true;
              try {
                const blob = await store.download(school.id, file.id);
                if (!active()) return;
                const url = URL.createObjectURL(blob);
                const link = el('a', null, { href: url, download: file.name });
                panel.append(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch {
                if (active()) message.textContent = 'Không thể tải xuống tệp.';
              } finally { download.disabled = false; }
            });
            row.append(download);
            return row;
          }));
          if (!files.length) list.append(el('li', 'Chưa có tệp dùng chung.'));
        } catch {
          if (active() && version === request) { list.replaceChildren(); message.textContent = 'Không thể tải danh sách tệp.'; }
        }
      };
      panel.append(button('Làm mới tệp', () => void refresh()), list);
      void refresh();
    }
    if (permission === 'upload' || permission === 'view_upload') {
      const { label, input } = field('Chọn tệp (tối đa 240 KiB)', { type: 'file' });
      const upload = button('Tải lên', async () => {
        if (!active() || upload.disabled) return;
        const file = input.files[0];
        if (!file || !file.size || file.size > maxBytes) {
          message.textContent = 'Hãy chọn tệp không rỗng, tối đa 240 KiB.';
          return;
        }
        upload.disabled = input.disabled = true;
        message.textContent = 'Đang tải lên…';
        try {
          await store.upload(school.id, file);
          if (!active()) return;
          input.value = '';
          message.textContent = 'Đã tải lên tệp.';
          await refresh();
        } catch {
          if (active()) message.textContent = 'Không thể tải lên tệp.';
        } finally { upload.disabled = input.disabled = false; }
      });
      panel.append(label, upload);
    }
  }

  if (!session || !store) { reset('Dịch vụ trường chưa sẵn sàng.'); return; }
  // An anonymous account can link to email without changing its UID.
  // Token changes catch that transition; routine refreshes should not close the panel.
  let identity;
  session.onIdTokenChanged(next => {
    const key = JSON.stringify(next ? [next.uid, next.isAnonymous, next.email] : null);
    if (identity !== key) {
      identity = key;
      authChanged(next);
    } else {
      user = next;
    }
  }, () => { identity = undefined; user = null; reset('Không thể xác nhận phiên đăng nhập.'); });
})();
