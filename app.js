const firebaseReady = typeof firebase !== 'undefined' && window.FIREBASE_CONFIG?.apiKey;
let auth = null;
let db = null;
if (firebaseReady) {
  firebase.initializeApp(window.FIREBASE_CONFIG);
  auth = firebase.auth();
  db = firebase.firestore();
}

// The curriculum is rendered exclusively from content/index.json by content-reader.js.
function scrollToId(id){document.getElementById(id)?.scrollIntoView({behavior:'smooth'});} 
const formulaPanel = document.getElementById('formulaPanel');
const formulaList = document.getElementById('formulaList');
const formulaGrade = document.getElementById('formulaGrade');
const formulaStatus = document.getElementById('formulaStatus');
const formulaRetry = document.getElementById('formulaRetry');
let formulaCatalog = null;
let formulaLoading = false;

function formulaElement(tag, text = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function renderFormulas() {
  if (!formulaCatalog) return;
  const grade = formulaGrade.value;
  const matches = grade === 'all' ? formulaCatalog : formulaCatalog.filter(entry => String(entry.grade) === grade);
  const cards = matches.map(entry => {
    const card = formulaElement('details', '', 'formula-card');
    const summary = formulaElement('summary', '', 'formula-summary');
    summary.append(formulaElement('span', entry.name, 'formula-name'), formulaElement('strong', entry.formula, 'formula-value'));
    const body = formulaElement('div', '', 'formula-details');
    const meta = formulaElement('div', '', 'formula-meta');
    meta.append(formulaElement('span', `LỚP ${entry.grade}`));
    const labels = [...new Set([entry.chapter_lesson_reference, entry.chapter, entry.topic].filter(label => typeof label === 'string' && label.trim()))];
    if (labels.length) meta.append(formulaElement('small', labels.join(' · ')));
    body.append(meta);
    if (entry.lesson) body.append(formulaElement('p', entry.lesson));
    if (entry.meaning) body.append(formulaElement('p', entry.meaning));
    if (Array.isArray(entry.quantities) && entry.quantities.length) {
      const quantities = formulaElement('dl', '', 'formula-quantities');
      entry.quantities.forEach(quantity => {
        const dt = formulaElement('dt', quantity.symbol || '');
        const dd = formulaElement('dd', quantity.meaning || '');
        if (quantity.unit) dd.textContent += ` (${quantity.unit})`;
        quantities.append(dt, dd);
      });
      body.append(quantities);
    }
    card.append(summary, body);
    const copy = formulaElement('button', 'Sao chép');
    copy.type = 'button';
    copy.setAttribute('aria-label', `Sao chép công thức ${entry.name}`);
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(entry.formula);
        showToast('Đã sao chép công thức');
      } catch {
        showToast('Không thể sao chép tự động. Bạn có thể chọn và sao chép công thức.');
      }
    });
    body.append(copy);
    return card;
  });
  formulaList.replaceChildren(...cards);
  formulaStatus.textContent = matches.length
    ? `${matches.length} mục${grade === 'all' ? '' : ` · Lớp ${grade}`}`
    : grade === 'all' ? 'Kho công thức chưa có dữ liệu.' : `Chưa có công thức cho lớp ${grade}.`;
}

async function loadFormulaCatalog() {
  if (!formulaPanel || formulaLoading || formulaCatalog) return;
  formulaLoading = true;
  formulaRetry.hidden = true;
  formulaStatus.textContent = 'Đang tải kho công thức…';
  formulaList.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('data/formulas-inventory.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const rawEntries = Array.isArray(payload) ? payload : (payload?.formulas || payload?.entries);
    const entries = rawEntries?.map(entry => ({
      ...entry,
      name: entry.name,
      formula: entry.formula,
      topic: entry.topic || entry.chapter_lesson_reference,
      meaning: entry.meaning
    }));
    if (!Array.isArray(entries) || entries.some(entry => !entry || !['10', '11', '12'].includes(String(entry.grade))
      || typeof entry.name !== 'string' || !entry.name.trim()
      || typeof entry.formula !== 'string' || !entry.formula.trim())) {
      throw new Error('Invalid formula inventory');
    }
    formulaCatalog = entries;
    renderFormulas();
  } catch (error) {
    formulaCatalog = null;
    formulaStatus.textContent = 'Không thể tải kho công thức.';
    formulaRetry.hidden = false;
    console.warn('Formula inventory:', error);
  } finally {
    formulaLoading = false;
    formulaList.setAttribute('aria-busy', 'false');
  }
}

formulaGrade?.addEventListener('change', renderFormulas);
formulaRetry?.addEventListener('click', loadFormulaCatalog);

function openPanel(id){document.querySelectorAll('.panel-section').forEach(p=>p.classList.remove('panel-open'));const panel=document.getElementById(id);panel?.classList.add('panel-open');panel?.scrollIntoView({behavior:'smooth',block:'start'});if(id==='formulaPanel')loadFormulaCatalog();if(id==='builderPanel')loadBuilderData()}
function closePanel(id){document.getElementById(id)?.classList.remove('panel-open')}
let builderBank=[],curriculumManifest=[],examDraft=null;
const builderSelectedLessons=new Set();
const builderGrade=()=>Number(document.querySelector('#builderGrade').value);
const builderChapters=()=>curriculumManifest.find(g=>g.grade===builderGrade())?.chapters||[];
const examNameForm=document.querySelector('#examNameForm');
let builderLoad;
function loadBuilderData(){
 if(builderLoad)return builderLoad;
 builderLoad=Promise.all(['questions','index'].map(path=>fetch(`content/${path}.json`).then(r=>{if(!r.ok)throw Error(path);return r.json()}))).then(([q,m])=>{builderBank=q;curriculumManifest=m;renderBuilderFilters()}).catch(()=>{builderLoad=null;document.querySelector('#builderStatus').textContent='Không thể tải ngân hàng câu hỏi.'});
 return builderLoad;
}
function renderBuilderFilters(){
 const grade=builderGrade(),chapters=builderChapters(),chapter=document.querySelector('#builderChapter'),selected=chapter.value;
 chapter.replaceChildren(new Option('Tất cả chương',''),...chapters.map(c=>new Option(`Chương ${c.number}: ${c.title}`,c.number)));
 if(chapters.some(c=>String(c.number)===selected))chapter.value=selected;
 const lessons=chapters.filter(c=>!chapter.value||String(c.number)===chapter.value).flatMap(c=>c.lessons);
 document.querySelector('#builderLessons').replaceChildren(...lessons.map(l=>{
  const label=document.createElement('label'),input=document.createElement('input');label.className='lesson-option';input.type='checkbox';input.value=l.number;input.checked=builderSelectedLessons.has(`${grade}:${l.number}`);label.append(input,l.title);return label;
 }));
 updateBuilderStatus();
}
function builderSelection(){
 const grade=builderGrade(),chapter=document.querySelector('#builderChapter').value;
 const selected=[...builderSelectedLessons].filter(key=>key.startsWith(`${grade}:`)).map(key=>Number(key.split(':')[1]));
 const chapterLessons=chapter?(builderChapters().find(c=>String(c.number)===chapter)?.lessons||[]).map(l=>l.number):null;
 return {grade,selected,chapterLessons};
}
function updateBuilderStatus(){
 examDraft=null;examNameForm.hidden=true;
 const {grade,selected,chapterLessons}=builderSelection();
 const available=selectMockQuestions(builderBank,grade,selected,chapterLessons,builderBank.length).length;
 document.querySelector('#builderStatus').textContent=`${available} câu phù hợp · đã chọn ${selected.length} bài`;
}
async function buildConfiguredExam(){
 await loadBuilderData();
 const {grade,selected,chapterLessons}=builderSelection();
 const minutes=Number(document.querySelector('#builderDuration').value),count=Math.min(60,Math.max(1,Math.trunc(Number(document.querySelector('#builderCount').value))||1));
 const questions=selectMockQuestions(builderBank,grade,selected,chapterLessons,count);
 examDraft=null;examNameForm.hidden=true;
 if(!questions.length){showToast('Chưa có câu hỏi phù hợp');return}
 examDraft={grade,minutes,questions,questionIds:questions.map(q=>q.id),questionCount:questions.length};
 document.querySelector('#builderStatus').textContent=`${minutes} phút · ${questions.length} câu${questions.length<count?` (chỉ có ${questions.length}/${count} câu phù hợp)`:''}. Nhập tên để lưu đề.`;
 examNameForm.reset();examNameForm.hidden=false;document.querySelector('#examName').focus();
}
document.querySelector('#builderGrade')?.addEventListener('change',()=>{builderSelectedLessons.clear();document.querySelector('#builderChapter').value='';renderBuilderFilters()});
document.querySelector('#builderChapter')?.addEventListener('change',renderBuilderFilters);
document.querySelector('#builderLessons')?.addEventListener('change',e=>{const key=`${builderGrade()}:${e.target.value}`;if(e.target.checked)builderSelectedLessons.add(key);else builderSelectedLessons.delete(key);updateBuilderStatus()});
for(const id of ['builderDuration','builderCount'])document.getElementById(id)?.addEventListener('input',updateBuilderStatus);
let toastTimer;
function showToast(message){const toast=document.querySelector('.toast');toast.textContent=message;toast.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('show'),2200)}
document.querySelectorAll('.filter button').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.filter button').forEach(item=>item.classList.remove('filter-active'));button.classList.add('filter-active');showToast(`Đã lọc theo ${button.textContent}`)}));

function cleanName(value) {
 return typeof value === 'string' && !value.includes('@') ? value.trim().replace(/\s+/g, ' ') : '';
}
function accountNames(profile = {}) {
 const givenName = cleanName(profile.givenName);
 if (givenName) return {givenName, middleFamilyName: cleanName(profile.middleFamilyName)};
 const words = cleanName(profile.displayName).split(' ');
 return {givenName: words.pop(), middleFamilyName: words.join(' ')};
}
function accountAvatarInitial(name) {
 const letter = name.normalize('NFD').replace(/[đĐ]/g, 'D').match(/[a-zA-Z]/);
 return letter ? letter[0].toUpperCase() : '';
}
let authMode = 'login';
let accountSession = 0;
let headerRead = 0;
let profileRequest = 0;
const accountField = id => document.getElementById(id);

function startDashboardDate(time) {
 const formatter = new Intl.DateTimeFormat('vi-VN', {dateStyle:'full'});
 function refresh() {
   const now = new Date();
   time.textContent = formatter.format(now);
   time.dateTime = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
     .map(value => String(value).padStart(2, '0')).join('-');
   const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
   setTimeout(refresh, tomorrow - now);
 }
 refresh();
}

function initTheme(choice) {
 const key = 'physics-dashboard-theme';
 const apply = mode => {
   const theme = mode === 'dark' ? 'dark' : 'light';
   if (document.documentElement) document.documentElement.dataset.theme = theme;
   choice.value = theme;
 };
 let saved;
 try { saved = window.localStorage.getItem(key); } catch { /* Storage is optional. */ }
 apply(saved);
 choice.addEventListener('change', () => {
   apply(choice.value);
   try { window.localStorage.setItem(key, choice.value); } catch { /* Keep the current theme. */ }
 });
}

const heroDate = accountField('heroDate');
if (heroDate) startDashboardDate(heroDate);
const themeChoice = accountField('themeChoice');
if (themeChoice) initTheme(themeChoice);

const accountSettings = accountField('accountSettings');
const accountTrigger = accountField('userName');
if (accountSettings && themeChoice?.addEventListener && document.addEventListener) {
 const closeSettings = () => { accountSettings.open = false; };
 document.addEventListener('click', event => {
   if (!accountSettings.contains(event.target) && !accountField('openSettings').contains(event.target)) closeSettings();
 });
 accountSettings.addEventListener('keydown', event => {
   if (event.key !== 'Escape' || !accountSettings.open) return;
   closeSettings();
   accountTrigger.focus();
 });
 accountField('editProfile').addEventListener('click', () => {
   closeSettings();
   openAccount();
 });
 accountField('openSettings').addEventListener('click', () => {
   accountSettings.open = true;
   themeChoice.focus();
 });
}

function openAuth() {
 resetAuthForm();
 accountField('authModal').hidden = false;
}
async function ensureAnonymousSession(){if(!auth)return null;if(auth.currentUser)return auth.currentUser;try{return (await auth.signInAnonymously()).user;}catch(error){authMessage('Không thể mở phiên khách: '+error.message);return null;}}
function setAuthMode(mode) {
 authMode = mode;
 const registering = mode === 'register';
 accountField('authTitle').textContent = registering ? 'Tạo tài khoản' : 'Đăng nhập';
 accountField('authModeButton').textContent = registering ? 'Đã có tài khoản' : 'Tạo tài khoản';
 const role = accountField('authRole');
 if (registering) role.value = 'student';
 role.disabled = registering;
 role.hidden = registering;
 const roleWrap = accountField('authRoleWrap');
 roleWrap.hidden = registering;
 roleWrap.style.display = registering ? 'none' : '';
 accountField('authStudentNote').hidden = !registering;
 accountField('authPassword').autocomplete = registering ? 'new-password' : 'current-password';
 for (const id of ['confirmPasswordWrap','registrationFields']) {
   const wrap = accountField(id);
   wrap.hidden = !registering;
   wrap.style.display = registering ? '' : 'none';
 }
 for (const id of ['authPasswordConfirm','authGivenName']) accountField(id).required = registering;
 authMessage('');
}
function resetAuthForm() { accountField('authForm').reset(); setAuthMode('login'); }
function closeAuth() { accountField('authModal').hidden = true; }
function toggleAuthMode() { setAuthMode(authMode === 'login' ? 'register' : 'login'); }
function authMessage(text) { const el = accountField('authMessage'); if (el) el.textContent = text; }
function readNameFields(prefix) {
 return {
   givenName: cleanName(accountField(prefix + 'GivenName').value),
   middleFamilyName: cleanName(accountField(prefix + 'MiddleFamilyName').value)
 };
}
async function saveUserProfile(user, profile = {}) {
 if (!db || !user) return;
 const ref = db.collection('users').doc(user.uid);
 await db.runTransaction(async tx => {
   const snap = await tx.get(ref), stamp = firebase.firestore.FieldValue.serverTimestamp();
   const data = {email:user.email || '', updatedAt:stamp};
   for (const k of ['school','birthDate','phone']) if (k in profile) data[k]=profile[k];
   if (profile.givenName) {
     const {givenName, middleFamilyName} = profile;
     Object.assign(data, {givenName, middleFamilyName, displayName: [middleFamilyName, givenName].filter(Boolean).join(' ')});
   }
   if (!snap.exists) Object.assign(data,{role:'student',createdAt:stamp,isActive:true});
   Object.assign(data,{isAnonymous:!!user.isAnonymous,authProvider:user.isAnonymous?'anonymous':'password'});
   tx.set(ref,data,{merge:true});
 });
}
function isCurrentAccount(user, session) {
 const current = auth?.currentUser;
 return session === accountSession && current?.uid === user.uid && !current.isAnonymous;
}
async function readAccountProfile(user) {
 const snap = await db.collection('users').doc(user.uid).get();
 const profile = snap.exists ? snap.data() : {};
 return {...profile, displayName: cleanName(profile.displayName) || cleanName(user.displayName)};
}
async function openAccount() {
 const user = auth?.currentUser;
 if (!user || user.isAnonymous) { openAuth(); return; }
 const session = accountSession, request = ++profileRequest;
 try {
   const profile = await readAccountProfile(user);
   if (!isCurrentAccount(user, session) || request !== profileRequest) return;
   const names = accountNames(profile);
   accountField('profileEmail').textContent = user.email || '';
   accountField('profileGivenName').value = names.givenName;
   accountField('profileMiddleFamilyName').value = names.middleFamilyName;
   accountField('profileSchool').value = profile.school || '';
   accountField('profileBirthDate').value = profile.birthDate || '';
   accountField('profilePhone').value = profile.phone || '';
   accountField('profileModal').hidden = false;
 } catch (error) {
   if (isCurrentAccount(user, session) && request === profileRequest) showToast('Không thể tải thông tin tài khoản.');
 }
}
async function saveAccount() {
 const user = auth?.currentUser;
 if (!user || user.isAnonymous) return;
 const session = accountSession, request = profileRequest;
 const names = readNameFields('profile');
 if (!names.givenName) { showToast('Vui lòng nhập tên hợp lệ.'); return; }
 try {
   await saveUserProfile(user, {...names, school:accountField('profileSchool').value.trim(), birthDate:accountField('profileBirthDate').value, phone:accountField('profilePhone').value.trim()});
   if (!isCurrentAccount(user, session)) return;
   ++headerRead;
   renderAccountName(user, names);
   if (request === profileRequest) closeProfile();
   showToast('Đã cập nhật thông tin tài khoản.');
 } catch (error) {
   if (isCurrentAccount(user, session)) showToast('Không thể lưu thông tin tài khoản.');
 }
}
function closeProfile() { ++profileRequest; accountField('profileModal').hidden = true; }
function renderAccountName(user, profile) {
 const registered = user && !user.isAnonymous;
 const preferred = registered ? accountNames(profile).givenName || accountNames({displayName:user.displayName}).givenName : '';
 const heroName = accountField('heroName');
 if (heroName) heroName.textContent = preferred || 'bạn';
 accountField('accountLabel').textContent = preferred || (registered ? 'Người dùng' : 'Khách');
 accountField('accountAvatar').textContent = accountAvatarInitial(preferred) || (registered ? 'N' : 'K');
}
async function updateAuthUI(user) {
 const session = ++accountSession, request = ++headerRead;
 closeProfile();
 const status = accountField('authStatus'), button = accountField('authButton');
 const registered = user && !user.isAnonymous;
 status.textContent = registered ? 'Đã đăng nhập' : user ? 'Khách' : 'Chưa đăng nhập';
 button.textContent = registered ? 'Đăng xuất' : user ? 'Đăng ký / đăng nhập' : 'Đăng nhập';
 button.onclick = registered ? () => auth.signOut() : openAuth;
 renderAccountName(user);
 if (!registered) return;
 try {
   const profile = await readAccountProfile(user);
   if (request === headerRead && isCurrentAccount(user, session)) renderAccountName(user, profile);
 } catch (error) {
   console.warn('Account profile:', error);
 }
}
if (auth) {
 const startAuth = async () => {
  try {
   if (typeof auth.setPersistence === 'function' && firebase.auth.Auth?.Persistence?.LOCAL) {
    await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
   }
  } catch (error) { console.warn('Auth persistence:', error); }
  await new Promise(resolve => {
   let initializing = true;
   auth.onAuthStateChanged(user => {
    void updateAuthUI(user);
    if (!initializing) return;
    initializing = false;
    // The first callback runs after Firebase restores the saved account.
    if (user) resolve();
    else void ensureAnonymousSession().finally(resolve);
   });
  });
 };
 const authReady = startAuth();
 accountField('authForm').addEventListener('submit', async event => {
   event.preventDefault();
   const registering = authMode === 'register';
   const email = accountField('authEmail').value.trim(), password = accountField('authPassword').value;
   const role = registering ? 'student' : accountField('authRole').value, names = registering ? readNameFields('auth') : {};
   if (registering && password !== accountField('authPasswordConfirm').value) { authMessage('Mật khẩu xác nhận không khớp.'); return; }
   if (registering && !names.givenName) { authMessage('Vui lòng nhập tên hợp lệ.'); return; }
   try {
     await authReady;
     let result;
     if (!registering) {
       result = await auth.signInWithEmailAndPassword(email, password);
       const profileSnap = await db.collection('users').doc(result.user.uid).get();
       const savedRole = profileSnap.exists ? profileSnap.data().role : null;
       if (auth.currentUser?.uid !== result.user.uid) return;
       if ((savedRole || 'student') !== role) {
         await auth.signOut();
         throw new Error(`Tài khoản này đã đăng ký với vai trò ${savedRole === 'teacher' ? 'giáo viên' : 'học sinh'}. Bạn đã chọn sai vai trò.`);
       }
     } else if (auth.currentUser?.isAnonymous) {
       const credential = firebase.auth.EmailAuthProvider.credential(email, password);
       result = await auth.currentUser.linkWithCredential(credential);
     } else {
       result = await auth.createUserWithEmailAndPassword(email, password);
     }
     if (auth.currentUser?.uid !== result.user.uid) return;
     await saveUserProfile(result.user, names);
     if (auth.currentUser?.uid !== result.user.uid) return;
     if (registering) {
       // Linking an anonymous user can retain the UID without an auth-state event.
       ++headerRead;
       const status = accountField('authStatus'), button = accountField('authButton');
       status.textContent = 'Đã đăng nhập';
       button.textContent = 'Đăng xuất';
       button.onclick = () => auth.signOut();
       renderAccountName(result.user, names);
     }
     if (registering && !result.user.emailVerified) {
       await result.user.sendEmailVerification();
       authMessage('Đã gửi email xác minh. Hãy mở email để xác nhận tài khoản.');
     } else {
       authMessage(registering ? 'Đăng ký thành công.' : 'Đăng nhập thành công.');
     }
     setTimeout(closeAuth, 700);
   } catch (error) {
     const messages={'auth/operation-not-allowed':'Hãy bật Email/Password trong Firebase Console → Authentication → Sign-in method.','auth/email-already-in-use':'Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.','auth/credential-already-in-use':'Email này đã được đăng ký. Hãy đăng nhập bằng tài khoản đó.','auth/provider-already-linked':'Phiên khách đã liên kết với một tài khoản email.','auth/invalid-credential':'Email hoặc mật khẩu không đúng.','auth/weak-password':'Mật khẩu phải có ít nhất 6 ký tự.','auth/invalid-email':'Địa chỉ email không hợp lệ.'};
     authMessage(messages[error.code] || error.message);
   }
 });
}
async function resetPassword(){const email=document.querySelector('#authEmail')?.value.trim();if(!auth||!email){authMessage('Nhập email trước khi yêu cầu đặt lại mật khẩu.');return;}try{await auth.sendPasswordResetEmail(email);authMessage('Đã gửi email đặt lại mật khẩu.');}catch(error){authMessage(error.message);}}
