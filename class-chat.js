/* Realtime class chat. Uses the compat Firestore API. */
(function (global) {
  'use strict';
  const PAGE_SIZE = 30;
  const MAX_TEXT = 2000;
  function make(tag, text, parent) {
    const n = global.document.createElement(tag); if (text != null) n.textContent = text;
    if (parent) parent.append(n); return n;
  }
  function chatCollection(db, classId) {
    return db.collection('appData').doc('comunication').collection(classId);
  }
  function validName(name) {
    return typeof name === 'string' && name.trim().length > 0 && name.length <= 80;
  }
  const mounts = new WeakMap();
  function mountClassChat(container, classId, user, db, displayName) {
    mounts.get(container)?.();
    const auth = db.app.auth(), uid = user?.uid, stops = new Set();
    let closed = false, started = false, checkingMember = false;
    let cursor = null, history = [], recent = [], more = false;
    function cleanup() {
      if (closed) return;
      closed = true;
      for (const off of stops) off();
      stops.clear(); history = []; recent = []; cursor = null;
      container.replaceChildren(); mounts.delete(container);
    }
    function active() {
      if (!uid || auth.currentUser?.uid !== uid || auth.currentUser.isAnonymous) cleanup();
      return !closed;
    }
    mounts.set(container, cleanup);
    container.replaceChildren();
    if (!active() || typeof classId !== 'string' || !classId.trim() || classId.includes('/') || ['.', '..'].includes(classId)) {
      cleanup(); return cleanup;
    }
    const root = make('section', null, container);
    make('h4', 'Trò chuyện trong lớp', root);
    const older = make('button', 'Tải tin cũ hơn', root); older.type = 'button'; older.hidden = true;
    const list = make('div', null, root); list.setAttribute('role', 'log');
    const form = make('form', null, root);
    const input = make('textarea', null, form); input.setAttribute('aria-label', 'Tin nhắn');
    input.maxLength = MAX_TEXT; input.required = true;
    const send = make('button', 'Gửi', form); send.type = 'submit'; send.disabled = true;
    const status = make('p', 'Đang tải…', root); status.setAttribute('role', 'status');
    const collection = chatCollection(db, classId), ordered = collection.orderBy('createdAt', 'desc');
    function render() {
      list.replaceChildren();
      for (const doc of [...recent, ...history].reverse()) {
        const m = doc.data(), row = make('article', null, list);
        make('strong', m.senderName, row); make('p', m.text, row);
      }
      older.hidden = !more;
    }
    function failed(error, message) {
      if (!active()) return;
      if (['permission-denied', 'unauthenticated'].includes(error?.code)) cleanup();
      else status.textContent = message;
    }
    older.onclick = async () => {
      if (!active() || !more || older.disabled) return;
      older.disabled = true;
      try {
        const page = await ordered.startAfter(cursor).limit(PAGE_SIZE).get({source: 'server'});
        if (!active()) return;
        history.push(...page.docs); cursor = page.docs.at(-1) || cursor;
        more = page.docs.length === PAGE_SIZE; render();
      } catch (e) { failed(e, 'Không thể tải tin cũ hơn.'); }
      finally { older.disabled = false; }
    };
    form.onsubmit = async event => {
      event.preventDefault();
      if (!active() || !validName(displayName) || send.disabled) return;
      const draft = input.value, text = draft.trim();
      if (!text || text.length > MAX_TEXT) { status.textContent = 'Nhập từ 1 đến 2000 ký tự.'; return; }
      send.disabled = true;
      try {
        await collection.add({senderUid: uid, senderName: displayName, text,
          createdAt: global.firebase.firestore.FieldValue.serverTimestamp()});
        if (active() && input.value === draft) input.value = '';
      } catch (e) { failed(e, 'Không thể gửi tin nhắn.'); }
      finally { if (active()) send.disabled = false; }
    };
    function watch(ref, receive) {
      const off = ref.onSnapshot({includeMetadataChanges: true}, snap => {
        if (active() && !snap.metadata.fromCache && !snap.metadata.hasPendingWrites) receive(snap);
      }, cleanup);
      stops.add(off); return off;
    }
    function startFeed() {
      if (started) return;
      started = true;
      const first = watch(ordered.limit(PAGE_SIZE), page => {
        first(); stops.delete(first);
        recent = page.docs; cursor = recent.at(-1); more = recent.length === PAGE_SIZE;
        render(); send.disabled = !validName(displayName);
        status.textContent = send.disabled ? 'Cập nhật tên trong hồ sơ để gửi tin.' : '';
        // Pin the boundary so a burst of new messages cannot displace unseen rows.
        watch(cursor ? ordered.endAt(cursor) : ordered, updates => { recent = updates.docs; render(); });
      });
    }
    stops.add(auth.onAuthStateChanged(account => { if (account?.uid !== uid) cleanup(); }));
    watch(db.collection('classrooms').doc(classId), room => {
      if (!room.exists) return cleanup();
      if (room.data().ownerUid === uid) return startFeed();
      if (started && !checkingMember) return cleanup();
      if (checkingMember) return;
      checkingMember = true;
      watch(db.collection('classMemberships').doc(`${classId}_${uid}`), member => {
        const m = member.data();
        if (!member.exists || m.uid !== uid || m.classId !== classId || m.status !== 'approved') return cleanup();
        startFeed();
      });
    });
    return cleanup;
  }
  global.mountClassChat = mountClassChat;
})(window);
