(() => {
 const body=document.getElementById('schoolBody'), status=document.getElementById('schoolStatus');
 const demoMode=false;
 const publicDemoSchool='north';
 const demoStateKey='pr21-school-demo-state';
 function demoState(){try{return JSON.parse(localStorage.getItem(demoStateKey)||'{}')}catch{return {}}}
 function saveDemoState(state){try{localStorage.setItem(demoStateKey,JSON.stringify(state))}catch{}}
 const roles={student:'Học sinh',teacher:'Giáo viên',schoolAdmin:'Quản trị trường'};
 const audiences={school:'Toàn trường',teachers:'Giáo viên',admins:'Quản trị trường',class:'Một lớp',selected:'Người được chọn'};
 const limit=1024*1024; let epoch=0;
 function node(tag,text=''){const n=document.createElement(tag); n.textContent=text; return n;}
 function button(text,fn){const b=node('button',text); b.type='button'; b.className='secondary-btn'; b.onclick=fn; return b;}
 function field(parent,label,kind='text'){
   const wrap=node('label',label), select=typeof kind==='object', n=node(select?'select':'input');
   if(select) for(const [v,t] of Object.entries(kind)) n.add(new Option(t,v));
   else {n.type=kind;n.autocomplete='off';} n.required=true; wrap.append(n); parent.append(wrap); return n;
 }
 function aclFields(parent,initial={}){
   const who=field(parent,'Ai được tải tài liệu?',audiences), cls=field(parent,'Mã lớp'), ids=field(parent,'UID người nhận (cách nhau bằng dấu phẩy)');
   who.value=initial.audience||'school'; cls.value=initial.classId||''; ids.value=initial.uids?.join(', ')||'';
   who.onchange=()=>{for(const [input,k] of [[cls,'class'],[ids,'selected']]) input.parentNode.hidden=input.disabled=who.value!==k;};who.onchange();
   return ()=>{const audience=who.value; if(audience==='class') return {audience,classId:cls.value.trim()}; if(audience==='selected') return {audience,uids:[...new Set(ids.value.split(/[\s,]+/).filter(Boolean))]};return {audience};};
 }
 async function render(user){
   const token=++epoch; body.replaceChildren();
   if(demoMode){ status.textContent='Bản demo: nhập mã do quản trị trường cấp để xem tài liệu.'; return; }
   if(!user||user.isAnonymous||!user.emailVerified){status.textContent='Đăng nhập bằng tài khoản đã xác minh email để sử dụng khu vực trường.'; return;}
   let adminRecord=null;
   try { const q=await db.collection('admin').where('email','==',user.email).limit(1).get(); if(!q.empty) adminRecord={ref:q.docs[0].ref,...q.docs[0].data()}; } catch(e){status.textContent='Không thể kiểm tra quyền quản trị trường.';return;}
   const admin=adminRecord?.active===true&&adminRecord?.role==='schoolAdmin';
   const schoolId=typeof adminRecord?.schoolId==='string'&&adminRecord.schoolId.trim()?adminRecord.schoolId.trim():publicDemoSchool;
   const state=demoState(), currentCode=state[schoolId]||adminRecord?.demoAccessCode;
   if(!admin){
     status.textContent='Bản demo: nhập mã do quản trị trường cấp để xem tài liệu.';
     const formBox=document.createElement('form'), code=field(formBox,'Mã truy cập trường','password');
     const result=node('div'); formBox.append(button('Mở khóa tài liệu',async()=>{
       result.replaceChildren();
       try{const r=await fetch(`school-files/${encodeURIComponent(publicDemoSchool)}/manifest.json`,{cache:'no-store'});const m=await r.json();
         if(code.value.trim()!==(state[publicDemoSchool]||m.demoAccessCode)){result.append(node('p','Mã không đúng.'));return;}
         result.append(node('h3',m.schoolName),node('p','Đã mở khóa tài liệu.'));
         for(const d of m.documents||[]){const row=node('article');row.append(node('strong',d.name),button('Xem tài liệu',async()=>{const a=await fetch(d.path);row.append(node('pre',await a.text()));}));result.append(row);}
       }catch{result.append(node('p','Không tải được tài liệu demo.'));}
     })); body.append(formBox,result); return;
   }
   status.textContent='Khu vực quản trị trường · bản demo công khai.';
   const adminForm=document.createElement('form'), input=field(adminForm,'Mã truy cập mới'); input.value=currentCode||'BINHMINH2026'; input.minLength=6;
   adminForm.append(button('Lưu mã demo',async()=>{const code=input.value.trim();if(code.length<6)return;const next=demoState();next[schoolId]=code;saveDemoState(next);try{await adminRecord.ref.set({demoAccessCode:code},{merge:true});status.textContent='Đã lưu mã demo.';}catch{status.textContent='Đã lưu mã trên thiết bị này; Firestore không cho phép ghi.';}}));
   body.append(node('h3',adminRecord.schoolName||schoolId),node('p','Tài liệu demo công khai được quản lý qua Firestore/localStorage; trình duyệt không thể ghi GitHub.'),adminForm); return;
   if(!user||user.isAnonymous||!user.emailVerified){status.textContent='Đăng nhập bằng tài khoản đã xác minh email để sử dụng khu vực trường.'; return;}
   const current=()=>epoch===token && auth.currentUser?.uid===user.uid && auth.currentUser.emailVerified && !auth.currentUser.isAnonymous;
   const check=()=>{if(!current()) throw Error('session');};
   const refresh=()=>{if(current()) render(user);};
   const report=e=>{if(current()) status.textContent=e.code?.endsWith('permission-denied')?'Máy chủ từ chối quyền truy cập.':e.code?.endsWith('invalid-argument')?'Dữ liệu không hợp lệ. Vui lòng kiểm tra lại.':'Không thể thực hiện thao tác. Dịch vụ trường có thể chưa khả dụng; hãy thử lại.';};
   const act=async fn=>{try{check(); await fn();}catch(e){report(e);}};
   function form(parent,title,submit,build){
     const f=node('form'); f.append(node('h4',title)); const fn=build(f), b=button(submit); b.type='submit';f.append(b);parent.append(f);
     f.onsubmit=e=>{e.preventDefault();if(!b.disabled){b.disabled=true;act(fn).finally(()=>{b.disabled=false;});}};
   }
   status.textContent='Đang tải thông tin trường…';body.append(button('Làm mới',refresh));
   try{
     const service=firebase.app().functions('us-central1');
     const call=async(name,data)=>{check();const r=await service.httpsCallable(name)(data);check();return r.data;};
     const read=(col,id)=>db.collection(col).doc(id).get({source:'server'});
     const scope=await read('schoolUsers',user.uid);check();
     if(!scope.exists){status.textContent='Bạn chưa thuộc trường nào.';
       form(body,'Tạo trường bằng mã mời','Tạo trường',f=>{const name=field(f,'Tên trường'),invite=field(f,'Mã mời'),pwd=field(f,'Mật khẩu tổ chức','password');
         return async()=>{const data={name:name.value.trim(),inviteCode:invite.value.trim(),orgPassword:pwd.value}; pwd.value='';await call('schoolCreate',data);refresh();};});return;
     }
     const {schoolId,role}=scope.data(); if(!schoolId||!Object.hasOwn(roles,role)) throw Error('scope');
     const school=await read('schools',schoolId);check();if(!school.exists) throw Error('school');
     body.append(node('h3',school.data().name),node('p',`Vai trò: ${roles[role]} · UID: ${user.uid}`));
     const admin=role==='schoolAdmin', scoped=(name,data={})=>call(name,{...data,schoolId});
     if(admin){form(body,'Quản lý thành viên','Cập nhật thành viên',f=>{const uid=field(f,'UID thành viên'),choice=field(f,'Vai trò mới',{...roles,remove:'Xóa khỏi trường'});
       return async()=>{if(confirm(`Áp dụng “${choice.selectedOptions[0].text}” cho ${uid.value.trim()}?`)){await scoped('schoolSetMember',{uid:uid.value.trim(),role:choice.value});refresh();}};});
       form(body,'Tải tài liệu lên','Tải lên',f=>{const input=field(f,'Chọn tệp (tối đa 1 MiB)','file'),sharing=aclFields(f);
         return async()=>{const file=input.files[0];if(!file?.size||file.size>limit){status.textContent='Chọn tệp không rỗng, tối đa 1 MiB.';return;}
           const acl=sharing(),bytes=new Uint8Array(await file.arrayBuffer());check();let raw=''; for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));
           await scoped('schoolUpload',{name:file.name,base64:btoa(raw),acl});refresh();};});
     }
     body.append(node('h3','Tài liệu được chia sẻ'));const {files}=await scoped('schoolFiles');check();if(!Array.isArray(files)) throw Error('files');
     status.textContent=files.length?`${files.length} tài liệu bạn có thể tải.`:'Chưa có tài liệu được chia sẻ với bạn.';
     for(const {id:fileId,name,acl} of files){const row=node('article');row.append(node('strong',name),button('Tải xuống',()=>act(async()=>{
       const result=await scoped('schoolReadFile',{fileId});check();if(typeof result.base64!=='string'||result.base64.length>4*Math.ceil(limit/3)){status.textContent='Tệp không hợp lệ hoặc vượt quá 1 MiB.';return;}
       const raw=atob(result.base64);if(raw.length>limit){status.textContent='Tệp vượt quá 1 MiB.';return;}
       const a=node('a'),blob=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:'application/octet-stream'});a.href=URL.createObjectURL(blob);
       a.download=String(result.name||'tai-lieu').replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_');
       try{body.append(a);a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),0);}
     })));
       if(admin){const details=node('details');details.append(node('summary','Quản lý tài liệu'));
         form(details,'Quyền tải xuống','Lưu quyền',f=>{const sharing=aclFields(f,acl);return async()=>{await scoped('schoolSetAcl',{fileId,acl:sharing()});refresh();};});
         details.append(button('Xóa tài liệu',()=>act(async()=>{if(confirm(`Xóa tài liệu “${name}”?`)){await scoped('schoolDeleteFile',{fileId});refresh();}})));row.append(details);
       }body.append(row);
     }
   }catch(e){report(e);}
 }
 if(auth) auth.onIdTokenChanged(render);else{render(null);status.textContent+=' Dịch vụ tài khoản chưa khả dụng.';}
})();
