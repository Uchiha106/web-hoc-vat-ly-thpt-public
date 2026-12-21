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

let authMode = 'login';
function openAuth(){resetAuthForm();const modal=document.querySelector('#authModal');if(modal) modal.hidden=false;}
async function ensureAnonymousSession(){if(!auth)return null;if(auth.currentUser)return auth.currentUser;try{return (await auth.signInAnonymously()).user;}catch(error){authMessage('Không thể mở phiên khách: '+error.message);return null;}}
function setAuthFieldVisibility(selector,visible){const el=document.querySelector(selector);if(el){el.hidden=!visible;el.style.display=visible?'':'none';}} function resetAuthForm(){const form=document.querySelector('#authForm');if(form) form.reset();authMode='login';document.querySelector('#authTitle').textContent='Đăng nhập';document.querySelector('#authModeButton').textContent='Tạo tài khoản';setAuthFieldVisibility('#confirmPasswordWrap',false);setAuthFieldVisibility('#registrationFields',false);document.querySelector('#authPasswordConfirm').required=false;document.querySelector('#authDisplayName').required=false;}
function closeAuth(){const modal=document.querySelector('#authModal');if(modal) modal.hidden=true;}
function toggleAuthMode(){authMode=authMode==='login'?'register':'login';document.querySelector('#authTitle').textContent=authMode==='login'?'Đăng nhập':'Tạo tài khoản';document.querySelector('#authModeButton').textContent=authMode==='login'?'Tạo tài khoản':'Đã có tài khoản';setAuthFieldVisibility('#confirmPasswordWrap',authMode==='register');setAuthFieldVisibility('#registrationFields',authMode==='register');document.querySelector('#authPasswordConfirm').required=authMode==='register';document.querySelector('#authDisplayName').required=authMode==='register';document.querySelector('#authMessage').textContent='';}
function authMessage(text){const el=document.querySelector('#authMessage');if(el) el.textContent=text;}
async function saveUserProfile(user, profile = {}) {
 if (!db || !user) return;
 const ref = db.collection('users').doc(user.uid);
 await db.runTransaction(async tx => {
   const snap = await tx.get(ref), stamp = firebase.firestore.FieldValue.serverTimestamp();
   const data = {email:user.email || '', updatedAt:stamp};
   for (const k of ['displayName','school','birthDate','phone']) if (k in profile) data[k]=profile[k];
   if (!snap.exists) Object.assign(data,{role:'student',createdAt:stamp,isActive:true});
   if (profile.role) data.requestedRole=profile.role;
   Object.assign(data,{isAnonymous:!!user.isAnonymous,authProvider:user.isAnonymous?'anonymous':'password'});
   tx.set(ref,data,{merge:true});
 });
}
async function openAccount(){if(!auth?.currentUser||auth.currentUser.isAnonymous){openAuth();return;}const snap=await db.collection('users').doc(auth.currentUser.uid).get();const p=snap.exists?snap.data():{};document.querySelector('#profileEmail').textContent=auth.currentUser.email||'';document.querySelector('#profileDisplayName').value=p.displayName||'';document.querySelector('#profileSchool').value=p.school||'';document.querySelector('#profileBirthDate').value=p.birthDate||'';document.querySelector('#profilePhone').value=p.phone||'';document.querySelector('#profileModal').hidden=false;}
async function saveAccount(){const user=auth.currentUser;if(!user||user.isAnonymous)return;await saveUserProfile(user,{displayName:document.querySelector('#profileDisplayName').value.trim(),school:document.querySelector('#profileSchool').value.trim(),birthDate:document.querySelector('#profileBirthDate').value,phone:document.querySelector('#profilePhone').value.trim()});authMessage('Đã cập nhật thông tin tài khoản.');document.querySelector('#profileModal').hidden=true;}
function closeProfile(){document.querySelector('#profileModal').hidden=true;}
function updateAuthUI(user){const status=document.querySelector('#authStatus'),button=document.querySelector('#authButton'),name=document.querySelector('#userName');if(!status)return;if(user?.isAnonymous){status.textContent='Khách';button.textContent='Đăng ký / đăng nhập';button.onclick=openAuth;name.innerHTML='Khách <span>⌄</span>';}else if(user){status.textContent='Đã đăng nhập';button.textContent='Đăng xuất';button.onclick=()=>auth.signOut();name.innerHTML=(user.email||'Người dùng')+' <span>⌄</span>';}else{status.textContent='Chưa đăng nhập';button.textContent='Đăng nhập';button.onclick=openAuth;name.innerHTML='Khách <span>⌄</span>';}}
if(auth){auth.onAuthStateChanged(user=>updateAuthUI(user));ensureAnonymousSession();document.querySelector('#authForm')?.addEventListener('submit',async event=>{event.preventDefault();const email=document.querySelector('#authEmail').value.trim(),password=document.querySelector('#authPassword').value,confirm=document.querySelector('#authPasswordConfirm').value,role=document.querySelector('#authRole').value,displayName=document.querySelector('#authDisplayName').value.trim();if(authMode==='register'&&password!==confirm){authMessage('Mật khẩu xác nhận không khớp.');return;}try{let result;if(authMode==='login'){result=await auth.signInWithEmailAndPassword(email,password);const profileSnap=await db.collection('users').doc(result.user.uid).get();const savedRole=profileSnap.exists?profileSnap.data().role:null;if((savedRole||'student')!==role){await auth.signOut();throw new Error(`Tài khoản này đã đăng ký với vai trò ${savedRole==='teacher'?'giáo viên':'học sinh'}. Bạn đã chọn sai vai trò.`);}}else{if(!displayName){authMessage('Vui lòng nhập họ và tên.');return;}if(auth.currentUser?.isAnonymous){const credential=firebase.auth.EmailAuthProvider.credential(email,password);result=await auth.currentUser.linkWithCredential(credential);}else{result=await auth.createUserWithEmailAndPassword(email,password);}}await saveUserProfile(result.user,authMode==='register'?{email,displayName,role}:{});if(authMode==='register'&&!result.user.emailVerified){await result.user.sendEmailVerification();authMessage(role==='teacher'?'Đã gửi email xác minh. Tài khoản dùng vai trò học sinh cho đến khi quản trị viên duyệt giáo viên.':'Đăng ký thành công. Hãy mở email để xác nhận tài khoản.');}else{authMessage(authMode==='login'?'Đăng nhập thành công.':'Đăng ký thành công.');}setTimeout(closeAuth,700);}catch(error){const messages={'auth/operation-not-allowed':'Hãy bật Email/Password trong Firebase Console → Authentication → Sign-in method.','auth/email-already-in-use':'Email này đã được đăng ký. Hãy đăng nhập hoặc dùng email khác.','auth/credential-already-in-use':'Email này đã được đăng ký. Hãy đăng nhập bằng tài khoản đó.','auth/provider-already-linked':'Phiên khách đã liên kết với một tài khoản email.','auth/invalid-credential':'Email hoặc mật khẩu không đúng.','auth/weak-password':'Mật khẩu phải có ít nhất 6 ký tự.','auth/invalid-email':'Địa chỉ email không hợp lệ.'};authMessage(messages[error.code]||error.message);}});}
async function resetPassword(){const email=document.querySelector('#authEmail')?.value.trim();if(!auth||!email){authMessage('Nhập email trước khi yêu cầu đặt lại mật khẩu.');return;}try{await auth.sendPasswordResetEmail(email);authMessage('Đã gửi email đặt lại mật khẩu.');}catch(error){authMessage(error.message);}}
