/* Classic script, loaded after app.js. */
(() => {
  'use strict';
  const MAX = 750000;
  const check = ok => {if (!ok) throw Error('Dữ liệu đề không hợp lệ.');};
  const text = (v,n) => typeof v === 'string' && v.trim() && v.length <= n;
  const exact = (o,keys) => check(o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length === keys.length && keys.every(k => Object.hasOwn(o,k)));
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d');
  function makeCatalog(manifest,raw) {
    const lessons = new Map();
    for (const g of manifest) for (const c of g.chapters) for (const l of c.lessons) lessons.set(`${g.grade}:${l.number}`,{grade:g.grade,chapter:c.number,lesson:l.number,title:l.title});
    const bank = raw.map(({id,grade,lesson,question,options,answer}) => ({id:`bank:${id}`,grade,chapter:lessons.get(`${grade}:${lesson}`).chapter,lesson,question,options,answer}));
    return {manifest,lessons,bank};
  }
  function filterQuestions(catalog,pool,f) {
    const needle = fold((f.keyword || '').trim());
    return pool.filter(q => ['grade','chapter','lesson'].every(k => !f[k] || Number(f[k]) === q[k]) && fold([q.question,...q.options,catalog.lessons.get(`${q.grade}:${q.lesson}`)?.title || ''].join(' ')).includes(needle));
  }
  function question(q,c) {
    exact(q,['id','grade','chapter','lesson','question','options','answer']);
    check(typeof q.id==='string' && /^(teacher|bank):[a-zA-Z0-9_-]{1,100}$/.test(q.id));
    check([q.grade,q.chapter,q.lesson].every(Number.isInteger) && c.lessons.get(`${q.grade}:${q.lesson}`)?.chapter===q.chapter);
    check(text(q.question,2000) && Array.isArray(q.options) && q.options.length===4 && q.options.every(o=>text(o,500)) && Number.isInteger(q.answer) && q.answer>=0 && q.answer<4); return q;
  }
  function exam(e,c) {
    exact(e,['type','version','title','questions']); check(e.type==='teacher-exam' && e.version===1 && text(e.title,160) && Array.isArray(e.questions) && e.questions.length>=1 && e.questions.length<=100);
    e.questions.forEach(q=>question(q,c)); check(new Set(e.questions.map(q=>q.id)).size===e.questions.length && new TextEncoder().encode(JSON.stringify(e)).length<=MAX); return e;
  }
  const eligible=u=>!!u?.uid && u.emailVerified===true && !u.isAnonymous;
  const approved=s=>s.exists && !s.metadata.fromCache && !s.metadata.hasPendingWrites && s.data().role==='teacher';
  const server={source:'server'};
  function repository(profile,c,alive) {
    const qs=profile.collection('teacherQuestions'), es=profile.collection('teacherExams');
    async function guard(){if(!alive() || !approved(await profile.get(server)) || !alive()) throw Error('Không có quyền giáo viên.');}
    return {guard,
      async list(){await guard(); const [q,e]=await Promise.all([qs.get(server),es.get(server)]); check(alive()); return {questions:q.docs.map(d=>{const v=question(d.data(),c); check(v.id===`teacher:${d.id}`); return v;}),exams:new Map(e.docs.map(d=>[d.id,exam(d.data(),c)]))};},
      async create(fields){const ref=qs.doc(), q=question({...fields,id:`teacher:${ref.id}`},c); await guard(); check(alive()); await ref.set(q); return q;},
      async save(e,id){exam(e,c); await guard(); check(alive()); const ref=id?es.doc(id):es.doc(); await ref.set(e); return ref.id;}
    };
  }
  function el(tag,value){const node=document.createElement(tag); if(value!==undefined)node.textContent=value; return node;}
  function editor(host,c,repo,library,alive){
    const group=el('fieldset'), status=el('p'); status.setAttribute('role','status'); host.replaceChildren(group,status); group.append(el('legend','Soạn đề riêng tư'));
    function control(label,tag,parent=group){const l=el('label',label+' '), input=el(tag); l.append(input); parent.append(l); return input;}
    function button(parent,label,fn){const b=el('button',label); b.type='button'; parent.append(b); b.onclick=async()=>{if(!alive() || group.disabled)return; group.disabled=true; status.textContent=''; try{await fn();}catch(err){if(alive())status.textContent=err.message;}finally{group.disabled=false;}}; return b;}
    const choose=(select,v,label)=>select.add(new Option(label,v));
    const reset=(select,label)=>{select.replaceChildren(); choose(select,'',label);};
    const pool=c.bank.concat(library.questions), saved=library.exams;
    let id=null, selected=[];
    const picker=control('Đề đã lưu','select'), title=control('Tên đề','input'); title.maxLength=160;
    function refresh(){reset(picker,'Chọn đề'); for(const [key,e] of saved)choose(picker,key,e.title); picker.value=id||'';}
    function load(e,key){id=key; title.value=e.title; selected=e.questions.slice(); refresh(); draw();}
    button(group,'Mở đề',()=>{if(saved.has(picker.value))load(saved.get(picker.value),picker.value);}); button(group,'Đề mới',()=>load({title:'',questions:[]},null));
    group.append(el('h3','Ngân hàng câu hỏi')); const grade=control('Lớp','select'), chapter=control('Chương','select'), lesson=control('Bài','select'), keyword=control('Từ khóa','input'), results=el('ul'); group.append(results);
    const details=el('details'); details.append(el('summary','Tự soạn câu hỏi'),el('p','Chọn lớp, chương và bài trước khi lưu.')); group.append(details);
    const stem=control('Câu hỏi','textarea',details), opts=Array.from('ABCD',l=>control(l,'input',details)), answer=control('Đáp án đúng','select',details); reset(answer,'Chọn đáp án'); Array.from('ABCD',(l,i)=>choose(answer,i,l));
    button(details,'Lưu câu riêng và thêm vào đề',async()=>{check(selected.length<100 && answer.value!==''); const q=await repo.create({grade:+grade.value,chapter:+chapter.value,lesson:+lesson.value,question:stem.value.trim(),options:opts.map(i=>i.value.trim()),answer:+answer.value}); if(!alive())return; pool.push(q); selected.push(q); stem.value=answer.value=''; opts.forEach(i=>i.value=''); draw(); status.textContent='Đã lưu câu hỏi.';});
    const chosen=el('ol'); group.append(el('h3','Câu trong đề'),chosen);
    function row(list,q,label,fn){const li=el('li',q.question+' '), preview=el('details'); preview.append(el('summary','Xem lựa chọn')); q.options.forEach((o,i)=>preview.append(el('p',`${'ABCD'[i]}. ${o}${q.answer===i?' (Đúng)':''}`))); list.append(li); li.append(preview); return button(li,label,fn);}
    function draw(){results.replaceChildren(); chosen.replaceChildren(); const filters={grade:grade.value,chapter:chapter.value,lesson:lesson.value,keyword:keyword.value}; for(const q of filterQuestions(c,pool,filters))row(results,q,'Thêm',()=>{selected.push(q); draw();}).disabled=selected.length>=100 || selected.some(x=>x.id===q.id); for(const q of selected)row(chosen,q,'Bỏ',()=>{selected=selected.filter(x=>x.id!==q.id); draw();});}
    function lessons(){reset(lesson,'Tất cả'); for(const l of c.lessons.values())if(l.grade===+grade.value && l.chapter===+chapter.value)choose(lesson,l.lesson,l.title); draw();}
    function chapters(){reset(chapter,'Tất cả'); for(const ch of c.manifest.find(g=>g.grade===+grade.value)?.chapters||[])choose(chapter,ch.number,ch.title); lessons();}
    reset(grade,'Tất cả'); c.manifest.forEach(g=>choose(grade,g.grade,g.grade)); grade.onchange=chapters; chapter.onchange=lessons; lesson.onchange=draw; keyword.oninput=draw;
    const snapshot=()=>exam({type:'teacher-exam',version:1,title:title.value.trim(),questions:selected.slice()},c);
    button(group,'Lưu đề riêng',async()=>{const e=snapshot(), key=await repo.save(e,id); if(!alive())return; id=key; saved.set(id,e); refresh(); status.textContent='Đã lưu đề.';});
    button(group,'Xuất JSON có đáp án',async()=>{await repo.guard(); if(!alive())return; const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot())],{type:'application/json'})), a=el('a'); a.href=url; a.download='teacher-exam.private.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);});
    const file=control('Tệp JSON riêng','input'); file.type='file'; file.accept='.json,application/json'; button(group,'Nhập bản sao',async()=>{const f=file.files[0]; check(f && f.size<=MAX); const e=exam(JSON.parse(await f.text()),c); if(alive()){load(e,null); file.value=''; status.textContent='Đã nhập. Chọn Lưu đề riêng để lưu.';}}); group.append(el('p','Tệp xuất chứa đáp án. Chỉ lưu trong Drive riêng tư.')); refresh(); chapters();
  }
  function mount(host,authService,store){
    let stop,epoch=0;
    authService.onIdTokenChanged(user=>{
      const generation=++epoch; stop?.(); stop=undefined; host.replaceChildren(); if(!eligible(user))return;
      const profile=store.doc(`users/${user.uid}`), current=()=>generation===epoch && authService.currentUser?.uid===user.uid && eligible(authService.currentUser);
      let active=false,ticket=0; const clear=()=>{active=false; ticket++; host.replaceChildren();};
      stop=profile.onSnapshot({includeMetadataChanges:true},snap=>{
        if(!current())return; if(!approved(snap))return clear(); if(active)return; active=true;
        const token=++ticket, alive=()=>current() && active && token===ticket, btn=el('button','Soạn đề giáo viên'), panel=el('section'); btn.type='button'; host.replaceChildren(btn,panel);
        btn.onclick=async()=>{if(!alive())return; btn.disabled=true; try{const json=async path=>{const r=await fetch(path); if(!r.ok)throw Error(); return r.json();}; const c=makeCatalog(...await Promise.all(['content/index.json','content/questions.json'].map(json))); if(!alive())return; const repo=repository(profile,c,alive), library=await repo.list(); if(alive()){editor(panel,c,repo,library,alive); btn.hidden=true;}}catch{if(alive())panel.textContent='Không mở được đề. Kiểm tra kết nối và quyền Firestore.';}finally{btn.disabled=false;}};
      },()=>{if(current())clear();});
    });
  }
  if(typeof module!=='undefined' && module.exports)module.exports={makeCatalog,filterQuestions,exam,repository,eligible,approved,mount};
  if(typeof document!=='undefined'){const start=()=>{const host=document.getElementById('teacherTools'); if(host && typeof auth!=='undefined' && auth && typeof db!=='undefined' && db)mount(host,auth,db);}; if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true}); else start();}
})();
