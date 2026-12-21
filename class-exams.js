/* Classic script: mounted by the classroom dashboard after its access check. */
(() => {
  'use strict';

  const mounts = new WeakMap();
  let nextMountId = 0;
  const server = { source: 'server' };
  const eligible = user => Boolean(user?.uid && user.emailVerified === true && !user.isAnonymous);
  const usableText = (value, max) => typeof value === 'string' && value.trim() !== '' && value.length <= max;

  function projectExam(raw) {
    if (!usableText(raw?.title, 160) || !Array.isArray(raw.questions) ||
        raw.questions.length < 1 || raw.questions.length > 100) return null;
    const questions = [];
    for (const item of raw.questions) {
      if (!usableText(item?.question, 2000) || !Array.isArray(item.options) || item.options.length !== 4) return null;
      const options = Array.from(item.options);
      if (!options.every(option => usableText(option, 500))) return null;
      // Keep the allowlist explicit, including the shape of every nested question.
      questions.push({ question: item.question, options });
    }
    return { title: raw.title, questions };
  }

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function picker(panel, label, placeholder, exams) {
    const wrapper = element('label', `${label} `);
    const select = element('select');
    const empty = element('option', placeholder);
    empty.value = '';
    select.append(empty);
    for (const [id, exam] of exams) {
      const option = element('option', exam.title);
      option.value = id;
      select.append(option);
    }
    wrapper.append(select);
    panel.append(wrapper);
    return select;
  }

  window.mountClassAssignments = async function mountClassAssignments(container, classId, isOwner, user, db) {
    mounts.get(container)?.();
    const panel = element('section');
    const status = element('p', 'Đang tải đề…');
    status.setAttribute('role', 'status');
    panel.append(element('h3', 'Đề được giao'), status);
    container.replaceChildren(panel);

    const firebase = window.firebase;
    const auth = firebase?.auth();
    const uid = user?.uid;
    const sameSession = current => eligible(current) && current.uid === uid;
    const wasConnected = container.isConnected;
    let closed = false;
    let unsubscribe;
    let observer;

    function close(message) {
      if (closed) return;
      closed = true;
      unsubscribe?.();
      observer?.disconnect();
      mounts.delete(container);
      // Only clear the DOM owned by this mount, not a newer classroom view.
      if (panel.parentNode === container) {
        panel.replaceChildren(...(message ? [element('p', message)] : []));
      }
    }

    function alive() {
      if (closed) return false;
      if (panel.parentNode !== container || (wasConnected && !container.isConnected)) close();
      else if (!sameSession(auth?.currentUser)) close('Phiên đăng nhập đã thay đổi. Mở lại lớp để tiếp tục.');
      return !closed;
    }

    if (!eligible(user) || !sameSession(auth?.currentUser) || typeof classId !== 'string' || !classId || classId.includes('/')) {
      status.textContent = 'Không thể mở đề trong phiên này.';
      return;
    }

    mounts.set(container, close);
    unsubscribe = auth.onAuthStateChanged(current => {
      if (!sameSession(current)) close('Phiên đăng nhập đã thay đổi. Mở lại lớp để tiếp tục.');
    });
    if (closed) { unsubscribe(); return; }
    if (wasConnected && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => { alive(); });
      observer.observe(container.getRootNode(), { childList: true, subtree: true });
    }

    try {
      const classExams = db.collection(`classrooms/${classId}/exams`);
      if (!alive()) return;
      if (isOwner !== true) {
        const snapshot = await classExams.get(server);
        if (!alive()) return;
        const mountId = ++nextMountId;
        panel.replaceChildren(element('h3', 'Bài tập của lớp'));
        for (const doc of snapshot.docs) {
          const exam = projectExam(doc.data());
          if (!exam) continue;
          const article = element('article');
          article.append(element('h4', exam.title));
          exam.questions.forEach((question, index) => {
            const block = element('fieldset');
            block.append(element('legend', `${index + 1}. ${question.question}`));
            question.options.forEach((option, choice) => {
              const label = element('label');
              const input = element('input');
              input.type = 'radio';
              input.name = `class-exam-${mountId}-${doc.id}-${index}`;
              input.value = String(choice);
              label.append(input, element('span', `${'ABCD'[choice]}. ${option}`));
              block.append(label);
            });
            article.append(block);
          });
          panel.append(article);
        }
        if (panel.children.length === 1) panel.append(element('p', 'Chưa có đề được giao.'));
        else panel.append(element('p', 'Bạn có thể chọn đáp án để tự luyện. Lựa chọn không được lưu hoặc chấm điểm.'));
        return;
      }
      const snapshot = await db.collection(`users/${uid}/teacherExams`).get(server);
      if (!alive()) return;
      const drafts = new Map();
      for (const doc of snapshot.docs) {
        const exam = projectExam(doc.data());
        if (exam) drafts.set(doc.id, exam);
      }
      if (!drafts.size) {
        status.textContent = 'Không có đề nháp hợp lệ. Hãy lưu đề trong phần soạn đề giáo viên.';
        return;
      }
      status.textContent = 'Chọn đề đã lưu để giao cho lớp. Đáp án đúng không được chia sẻ.';
      const select = picker(panel, 'Đề đã lưu', 'Chọn đề', drafts);
      const publish = element('button', 'Giao đề');
      publish.type = 'button';
      panel.append(publish);
      publish.onclick = async () => {
        if (!alive() || publish.disabled) return;
        const id = select.value;
        const exam = drafts.get(id);
        if (!exam) {
          status.textContent = 'Hãy chọn một đề đã lưu.';
          return;
        }
        publish.disabled = select.disabled = true;
        status.textContent = 'Đang giao đề…';
        try {
          await classExams.doc(id).set({
            title: exam.title,
            questions: exam.questions,
            publishedAt: firebase.firestore.FieldValue.serverTimestamp()
          });
          if (alive()) status.textContent = 'Đã giao đề cho lớp.';
        } catch {
          if (alive()) status.textContent = 'Không giao được đề. Kiểm tra kết nối và quyền truy cập.';
        } finally {
          if (alive()) publish.disabled = select.disabled = false;
        }
      };
    } catch {
      if (alive()) status.textContent = 'Không tải được đề. Kiểm tra kết nối và quyền truy cập.';
    }
  };
})();
