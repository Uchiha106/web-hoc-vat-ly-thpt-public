/* Classroom management UI for Firebase compat Firestore. */
(function (global) {
  'use strict';
  const server = {source:'server'};
  const hexCode = () => { const bytes = new Uint8Array(16); crypto.getRandomValues(bytes); return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''); };
  const text = (el, value) => { el.textContent = value == null ? '' : String(value); };
  const errText = e => e?.code === 'permission-denied' ? 'Bạn không có quyền thực hiện thao tác này.' : (e?.message || 'Đã xảy ra lỗi.');

  async function createClass(db, user, name) {
    if (!db || !user?.uid || !name?.trim()) throw Error('Vui lòng nhập tên lớp.');
    const classRef = db.collection('classrooms').doc();
    const code = hexCode(), inviteRef = db.collection('classInvites').doc(code);
    const privateRef = db.collection('users').doc(user.uid).collection('classCodes').doc(classRef.id);
    const batch = db.batch();
    batch.set(classRef, { ownerUid: user.uid, name: name.trim() });
    batch.set(inviteRef, { classId: classRef.id, name: name.trim() });
    batch.set(privateRef, { code });
    await batch.commit();
    return { id: classRef.id, name: name.trim(), code };
  }
  async function resolveInvite(db, code) {
    const value = (code || '').trim().toLowerCase();
    if (!/^[0-9a-f]{32}$/.test(value)) throw Error('Mã lớp không hợp lệ.');
    const snap = await db.collection('classInvites').doc(value).get(server);
    if (!snap.exists) throw Error('Không tìm thấy mã lớp.');
    return { code: value, ...snap.data() };
  }
  async function joinClass(db, user, code, name, displayName, guard = () => {}) {
    if (!user?.uid) throw Error('Vui lòng đăng nhập để tham gia lớp.');
    const invite = await resolveInvite(db, code);
    guard();
    if (!name?.trim() || name.trim().normalize() !== invite.name.normalize()) throw Error('Tên lớp không khớp với mã mời.');
    const ref = db.collection('classMemberships').doc(`${invite.classId}_${user.uid}`);
    try { await ref.set({ classId: invite.classId, uid: user.uid, className: invite.name, displayName: (displayName || user.displayName || user.email || 'Học sinh').trim(), status: 'pending', inviteCode: invite.code }); } catch (error) {
      guard();
      const existing = await ref.get(server).catch(() => null);
      guard();
      if (existing?.exists) throw Error('Bạn đã gửi yêu cầu vào lớp này.');
      throw error;
    }
    guard();
    return invite;
  }
  async function setMembershipStatus(db, membershipId, status) {
    if (!['approved', 'rejected'].includes(status)) throw Error('Trạng thái không hợp lệ.');
    await db.collection('classMemberships').doc(membershipId).update({ status });
  }

  function el(tag, label, parent) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    parent?.append(node);
    return node;
  }
  function button(parent, label, action) {
    const b = el('button', label, parent);
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  function input(parent, label) {
    const node = el('input', '', el('label', label, parent));
    node.required = true;
    return node;
  }
  function start(root, auth, db) {
    let generation = 0, cleanup = () => {};
    root.classList.add('classroom-tools');
    auth.onAuthStateChanged(async user => {
      const epoch = ++generation;
      try { cleanup(); } finally { cleanup = () => {}; root.replaceChildren(); }
      const view = el('div', '', root);
      el('h2', 'Lớp học', view);
      const msg = el('p', '', view);
      msg.setAttribute('role','status');
      const live = () => generation === epoch && auth.currentUser?.uid === user?.uid && auth.currentUser?.emailVerified && !auth.currentUser.isAnonymous;
      const guard = () => { if (!live()) throw Error('Phiên đăng nhập đã thay đổi.'); };
      if (!user || user.isAnonymous || !user.emailVerified) {
        msg.textContent = 'Đăng nhập bằng tài khoản đã xác minh email để sử dụng lớp học.';
        return;
      }
      try {
        const profile = (await db.collection('users').doc(user.uid).get(server)).data();
        guard();
        if (!['student','teacher'].includes(profile?.role)) throw Error('Tài khoản chưa có vai trò hợp lệ.');
        const owner = profile.role === 'teacher';
        const form = el('form','',view), name = input(form,'Tên lớp');
        const code = owner ? null : input(form,'Mã mời');
        const submit = el('button', owner ? 'Tạo lớp' : 'Gửi yêu cầu tham gia',form);
        submit.type = 'submit';
        const refresh = button(view,'Cập nhật danh sách',loadList);
        const list = el('div','',view), panel = el('div','',view);
        list.className = 'classroom-list';
        let version = 0, detail = 0, opened = null, stopList = () => {};
        let panelStops = [];
        const approved = new Set();
        cleanup = () => { stopList(); close(); };
        function close() {
          detail++;
          opened = null;
          for (const stop of panelStops.splice(0)) {
            try { stop(); } catch (e) { console.warn('Không thể đóng bảng lớp học.', e); }
          }
          panel.replaceChildren();
        }
        async function loadList() {
          if (!live()) return;
          const v = ++version;
          stopList(); stopList = () => {};
          refresh.disabled = true;
          approved.clear(); list.replaceChildren(); close();
          function render(snap) {
            if (!live() || v !== version) return;
            list.replaceChildren(); approved.clear();
            if (!owner && (snap.metadata?.fromCache || snap.metadata?.hasPendingWrites)) {
              close();
              el('p','Đang xác minh quyền truy cập lớp…',list);
              return;
            }
            if (!snap.docs.length) el('p','Chưa có lớp học.',list);
            for (const doc of snap.docs) {
              const d = doc.data(), title = owner ? d.name : d.className;
              const row = el('article','',list); row.className = 'classroom-member';
              el('strong',title,row);
              if (!owner) el('span',statusText(d.status),row);
              if (!owner && d.status === 'approved') approved.add(d.classId);
              if (owner || d.status === 'approved') button(row,'Mở lớp',() => open(owner ? doc.id : d.classId,title));
            }
            if (!owner && opened !== null && !approved.has(opened)) close();
          }
          function failed(e) {
            if (!live() || v !== version) return;
            approved.clear(); close(); list.replaceChildren(); el('p',errText(e),list);
          }
          try {
            if (owner) render(await db.collection('classrooms').where('ownerUid','==',user.uid).get(server));
            else stopList = db.collection('classMemberships').where('uid','==',user.uid)
              .onSnapshot({includeMetadataChanges:true},render,failed);
          } catch(e) { failed(e); }
          finally { if(v === version) refresh.disabled = false; }
        }
        async function open(cid,title) {
          if (!live() || (!owner && !approved.has(cid))) return;
          close(); opened = cid;
          const token = detail, active = () => live() && token === detail;
          const card = el('section','',panel); card.className = 'classroom-panel';
          el('h3',title,card);
          button(card,'Đóng lớp',close);
          function mount(fn,...args) {
            if (typeof fn !== 'function') return;
            const container = el('div','',card);
            function register(stop) {
              if (typeof stop !== 'function') return;
              if (active()) panelStops.push(stop); else stop();
            }
            const failed = e => { if (active()) el('p',errText(e),container); };
            try {
              const result = fn(container,...args);
              if (result?.then) Promise.resolve(result).then(register).catch(failed);
              else register(result);
            } catch(e) { failed(e); }
          }
          mount(global.mountClassAssignments,cid,owner,user,db);
          mount(global.mountClassChat,cid,user,db,profile.displayName);
          if (!owner) return;
          const share = el('div','',card), roster = el('div','',card);
          db.collection('users').doc(user.uid).collection('classCodes').doc(cid).get(server).then(s => {
            if (!active()) return;
            const invite = s.data()?.code;
            if (!/^[0-9a-f]{32}$/.test(invite || '')) throw Error('Không tìm thấy mã mời.');
            const url = new URL(global.location.href); url.search = ''; url.searchParams.set('join',invite); url.hash = 'classroomTools';
            el('p','Mã mời: '+invite,share);
            const link = input(share,'Liên kết mời'); link.readOnly = true; link.value = url.href;
          }).catch(e => { if(active()) el('p',errText(e),share); });
          try {
            const snap = await db.collection('classMemberships').where('classId','==',cid).get(server);
            if (!active()) return;
            el('h4','Thành viên',roster);
            if (!snap.docs.length) el('p','Chưa có yêu cầu tham gia.',roster);
            for (const doc of snap.docs) {
              const m = doc.data(), row = el('div','',roster); row.className = 'classroom-member';
              el('strong',m.displayName,row);
              const state = el('span',statusText(m.status),row);
              function offerRemoval() {
                const remove = button(row,'Xóa khỏi lớp',async () => {
                  if (!active() || remove.disabled || !global.confirm(`Xóa ${m.displayName} khỏi lớp ${title}?`)) return;
                  remove.disabled = true;
                  try {
                    await db.collection('classMemberships').doc(doc.id).delete();
                    if (active()) { row.remove(); msg.textContent = 'Đã xóa thành viên khỏi lớp.'; }
                  } catch(e) { if (active()) { msg.textContent = errText(e); remove.disabled = false; } }
                });
              }
              if (m.status === 'approved') offerRemoval();
              if (m.status !== 'pending') continue;
              const actions = el('div','',row);
              const controls = ['approved','rejected'].map(status => button(actions,status === 'approved' ? 'Duyệt' : 'Từ chối',async () => {
                if (!active() || controls[0].disabled) return;
                controls.forEach(b => b.disabled = true);
                try {
                  await setMembershipStatus(db,doc.id,status);
                  if (active()) { state.textContent = statusText(status); actions.remove(); if (status === 'approved') offerRemoval(); }
                } catch(e) { if(active()) { msg.textContent = errText(e); controls.forEach(b => b.disabled = false); } }
              }));
            }
          } catch(e) { if(active()) el('p',errText(e),roster); }
        }
        form.onsubmit = async event => {
          event.preventDefault();
          if (!live() || submit.disabled) return;
          submit.disabled = true;
          try {
            const result = owner ? await createClass(db,user,name.value) : await joinClass(db,user,code.value,name.value,profile.displayName,guard);
            guard(); msg.textContent = owner ? 'Đã tạo lớp.' : 'Đã gửi yêu cầu tham gia.';
            form.reset(); await loadList();
            if (owner && live()) await open(result.id,result.name);
          } catch(e) { if(live()) msg.textContent = errText(e); }
          finally { submit.disabled = false; }
        };
        loadList();
        const fromLink = new URL(global.location.href).searchParams.get('join');
        if (!owner && fromLink !== null) {
          submit.disabled = true;
          try {
            const invite = await resolveInvite(db,fromLink);
            guard();
            if (!name.value && !code.value) { name.value = invite.name; code.value = invite.code; }
          } finally { submit.disabled = false; }
        }
      } catch(e) { if(live()) msg.textContent = errText(e); }
    });
  }
  function statusText(status) {
    return ({pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Bị từ chối'})[status] || 'Chưa rõ';
  }
  if (typeof module !== 'undefined') module.exports = {createClass,resolveInvite,joinClass,setMembershipStatus,start};
  if (typeof document !== 'undefined') {
    const boot = () => {
      const root = document.getElementById('classroomTools');
      if (!root) return;
      if (typeof auth !== 'undefined' && auth && typeof db !== 'undefined' && db) start(root,auth,db);
      else root.textContent = 'Dịch vụ lớp học chưa sẵn sàng.';
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',boot,{once:true}); else boot();
  }
})(typeof window !== 'undefined' ? window : globalThis);
