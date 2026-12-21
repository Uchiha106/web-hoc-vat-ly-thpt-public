let questionBank=[],activeTest=null,clock=null;
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const studyBankReady=fetch('content/questions.json').then(r=>{if(!r.ok)throw Error();return r.json()}).then(x=>questionBank=x).catch(()=>showToast('Không tải được ngân hàng câu hỏi'));
function buildTest(){if(activeTest){showToast('Hãy nộp bài đang làm trước');return}return buildConfiguredExam()}
const mockStore=uid=>createMockStore(localStorage,uid);
const mockCloudReady=uid=>uid&&owner()===uid&&!auth.currentUser.isAnonymous&&db&&navigator.onLine!==false;
const mockJobs=new Map();
function refreshMockStore(uid){
 if(!mockCloudReady(uid))return Promise.resolve(false);
 const jobs=(mockJobs.get(uid)||Promise.resolve()).then(async()=>{
  if(!mockCloudReady(uid))return false;
  const col=db.collection(`users/${uid}/mockExams`);
  const check=()=>{if(!mockCloudReady(uid))throw Error('Phiên đã đổi')};
  await mockStore(uid).sync({save:e=>{check();return col.doc(e.id).set(e)},remove:id=>{check();return col.doc(id).delete()},list:async()=>{check();return (await col.get({source:'server'})).docs.map(d=>({...d.data(),id:d.id}))}});
  return true;
 }).catch(()=>false);
 mockJobs.set(uid,jobs);jobs.finally(()=>{if(mockJobs.get(uid)===jobs)mockJobs.delete(uid)});return jobs;
}
examNameForm.onsubmit=e=>{
 e.preventDefault();const name=document.querySelector('#examName').value.trim();
 if(!name||!examDraft){showToast('Vui lòng nhập tên đề');return}
 const id=Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('');
 try{mockStore(owner()).save({...examDraft,id,name,createdAt:new Date().toISOString()})}catch{showToast('Không lưu được đề trên thiết bị');return}
 updateBuilderStatus();showToast('Đã lưu đề');startMockTest();
};
let mockListVersion=0;
function startMockTest(){
 if(activeTest){openPanel('mockPanel');return}
 const uid=owner(),store=mockStore(uid),version=++mockListVersion;
 const status=document.querySelector('#mockListStatus'),list=document.querySelector('#mockExamList');
 openPanel('mockListPanel');
 function render(){
  list.replaceChildren();const exams=store.list().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  if(!exams.length)list.textContent='Bạn chưa có đề thi nào.';
  for(const exam of exams){
   const card=document.createElement('article'),title=document.createElement('h3'),meta=document.createElement('p'),start=document.createElement('button'),del=document.createElement('button');
   card.className='question-card';title.textContent=`Mã đề: ${exam.name}`;meta.textContent=`Thời lượng: ${exam.minutes} phút · Số câu hỏi: ${exam.questions.length}`;start.className='primary-btn';start.textContent='Bắt đầu thi';del.className='secondary-btn';del.textContent='Xóa đề';
   start.onclick=()=>{if(uid!==owner())return startMockTest();runStudy(exam.questions,exam.minutes,title.textContent)};
   del.onclick=()=>{if(uid!==owner())return startMockTest();if(!confirm(`Xóa đề ${exam.name}?`))return;try{store.remove(exam.id)}catch{showToast('Không xóa được đề');return}startMockTest()};
   card.append(title,meta,start,del);list.append(card);
  }
 }
 render();status.textContent=mockCloudReady(uid)?'Đang đồng bộ…':'Đề được lưu trên thiết bị.';
 refreshMockStore(uid).then(ok=>{if(uid!==owner()||version!==mockListVersion)return;render();status.textContent=ok?'Đã đồng bộ với tài khoản.':'Đề được lưu trên thiết bị.'});
}
function refreshVisibleMocks(){if(document.querySelector('#mockListPanel').classList.contains('panel-open'))startMockTest();else refreshMockStore(owner())}
window.addEventListener('online',refreshVisibleMocks);
auth?.onAuthStateChanged(()=>{if(examDraft)updateBuilderStatus();refreshVisibleMocks()});
function runStudy(qs,minutes,title,lesson=null,redraw=null){if(activeTest){showToast('Hãy nộp bài đang làm trước');return}if(!qs.length){showToast('Chưa có câu hỏi');return}const questions=qs.map(q=>({...q,choices:shuffle(q.options.map((text,i)=>({text,correct:i===q.answer})))}));activeTest={questions,uid:owner(),lesson,redraw,deadline:Date.now()+minutes*60000,hidden:0,title};openPanel('mockPanel');document.querySelector('#mockTitle').textContent=title;const root=document.querySelector('#mockContent');root.innerHTML=questions.map((q,i)=>`<div class="question-card"><h3>${i+1}. ${esc(q.question)}</h3>${q.choices.map((o,j)=>`<label><input type="radio" name="study${i}" value="${j}"> ${esc(o.text)}</label>`).join('')}</div>`).join('')+'<button class="primary-btn" id="submitStudy">Nộp bài</button>';document.querySelector('#submitStudy').onclick=finishStudy;tickStudy();clock=setInterval(tickStudy,250)}
function tickStudy(){if(!activeTest)return;const s=Math.max(0,Math.ceil((activeTest.deadline-Date.now())/1000));document.querySelector('#timer').textContent=`${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;if(!s)finishStudy()}
document.addEventListener('visibilitychange',()=>{if(document.hidden&&activeTest)activeTest.hidden++});
// Local state and replay queue are scoped to the identity that started the exercise.
const owner=()=>auth?.currentUser?.uid || null;
const namespace=uid=>'vatly:study:'+JSON.stringify(uid);
const cloud=uid=>uid && owner()===uid && auth.currentUser.emailVerified && !auth.currentUser.isAnonymous && db && navigator.onLine!==false;
function state(uid){try{return JSON.parse(localStorage.getItem(namespace(uid)))||{progress:{},queue:{}}}catch{return {progress:{},queue:{}}}}
function store(uid,s){try{localStorage.setItem(namespace(uid),JSON.stringify(s))}catch{showToast('Không lưu được trên thiết bị')}}
const syncing=new Map();
function flush(uid){
 if(!cloud(uid))return Promise.resolve();
 if(syncing.has(uid))return syncing.get(uid);
 const job=(async()=>{while(cloud(uid)){
   const entry=Object.entries(state(uid).queue)[0];if(!entry)break;
   const [id,event]=entry;
   try{await db.doc(`users/${uid}/${event.path}`).set(event.data,{merge:true})}catch{break}
   const s=state(uid);delete s.queue[id];store(uid,s);if(state(uid).queue[id])break;
 }})().finally(()=>syncing.delete(uid));syncing.set(uid,job);return job;
}
function record(uid,key,progress,result){
 const s=state(uid),id=Array.from(crypto.getRandomValues(new Uint32Array(4)),x=>x.toString(16).padStart(8,'0')).join('');
 if(progress){s.progress[key]={...s.progress[key],...progress};if(uid)s.queue[id+'p']={path:'progress/'+key,data:progress}}
 if(result){(s.results||=[]).push(result);if(uid)s.queue[id+'r']={path:'results/'+id,data:result}}
 store(uid,s);return flush(uid);
}
window.addEventListener('online',()=>flush(owner()));
function finishStudy(){
 if(!activeTest)return;clearInterval(clock);const t=activeTest;activeTest=null;
 let correct=0;const results=t.questions.map((q,i)=>{
   const el=document.querySelector(`input[name=study${i}]:checked`),choice=el&&q.choices[+el.value];
   if(choice?.correct)correct++;
   return `<p>${i+1}. ${choice?(choice.correct?'Đúng':'Sai'):'Bỏ trống'} · Đáp án đúng: ${esc(q.options[q.answer])}<br>Giải thích: ${esc(q.explanation)}</p>`;
 });
 const total=t.questions.length;
 document.querySelector('#mockContent').innerHTML=`<h3>${correct}/${total} câu đúng · ${(10*correct/total).toFixed(2)}/10</h3><p>Số lần ẩn tab: ${t.hidden} (chỉ là tín hiệu tham khảo).</p>${results.join('')}<button class="secondary-btn" onclick="startMockTest()">Danh sách đề thi</button>`;
 if(owner()!==t.uid){showToast('Phiên đăng nhập đã đổi; không lưu kết quả');return}
 const score={...t.lesson,correct,total,at:new Date().toISOString()};
 const saved=record(t.uid,t.lesson&&`${t.lesson.grade}-${t.lesson.lesson}`,t.lesson&&score,{...score,title:t.title,hidden:t.hidden});
 t.redraw?.();saved.then(()=>t.redraw?.());return saved;
}
async function mountLessonStudy(l,article){
 article.querySelector('.study-actions')?.remove();
 const uid=owner(),grade=Number(l.grade),lesson=Number(l.number),key=`${grade}-${lesson}`;
 const actions=document.createElement('section'),status=document.createElement('p'),practice=document.createElement('button'),mark=document.createElement('button');
 actions.className='study-actions';practice.className=mark.className='secondary-btn';
 practice.textContent='Luyện tập bài này';mark.textContent='Đánh dấu đã học';actions.append(status,practice,mark);article.append(actions);
 function draw(){if(owner()!==uid){status.textContent='Phiên đã đổi; hãy mở lại bài.';practice.disabled=mark.disabled=true;return}
   const s=state(uid),v=s.progress[key]||{};
   status.textContent=`${v.studied?'Đã học':'Chưa đánh dấu đã học'} · ${v.total?`Lần luyện gần nhất: ${v.correct}/${v.total}`:'Chưa luyện tập'} · ${!auth?.currentUser?.emailVerified||auth.currentUser.isAnonymous?'Chỉ lưu trên thiết bị':Object.keys(s.queue).length?'Chờ đồng bộ':'Không có thay đổi chờ gửi'}`;
   mark.disabled=!!v.studied;
 }
 practice.disabled=true;draw();
 mark.onclick=()=>{if(uid!==owner())return draw();const saved=record(uid,key,{grade,lesson,studied:true},null);draw();return saved.then(draw)};
 practice.onclick=()=>{if(uid!==owner())return draw();runStudy(questionBank.filter(q=>q.grade===grade&&q.lesson===lesson),5,l.title,{grade,lesson},draw)};
 await studyBankReady;practice.disabled=!questionBank.some(q=>q.grade===grade&&q.lesson===lesson);if(practice.disabled)practice.textContent='Không có câu hỏi khả dụng';
 await flush(uid);
 if(cloud(uid)){try{const snap=await db.doc(`users/${uid}/progress/${key}`).get();const s=state(uid);if(snap.exists&&owner()===uid&&!Object.values(s.queue).some(e=>e.path==='progress/'+key)){s.progress[key]=snap.data();store(uid,s)}}catch{/* Offline: keep the local view. */}}
 draw();
}
window.mountLessonStudy=mountLessonStudy;
