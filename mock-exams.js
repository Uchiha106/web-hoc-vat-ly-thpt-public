function selectMockQuestions(bank,grade,selected,chapter,count){
  const lessons=selected.length?selected:chapter;
  return bank.filter(q=>q.grade===grade&&(!lessons||lessons.includes(q.lesson))).slice(0,count);
}
function createMockStore(storage,uid){
  const key='vatly:mockExams:'+JSON.stringify(uid);
  function read(){try{return JSON.parse(storage.getItem(key))||{exams:[],pending:[]}}catch{return {exams:[],pending:[]}}}
  const write=state=>storage.setItem(key,JSON.stringify(state));
  function apply(items,op){
    const kept=items.filter(x=>x.id!==op.id);
    return op.exam?[...kept,op.exam]:kept;
  }
  function change(op){
    const state=read();state.exams=apply(state.exams,op);
    if(uid)state.pending=[...state.pending.filter(x=>x.id!==op.id),op];
    write(state);
  }
  async function sync(remote){
    const sent=read().pending;
    for(const op of sent)await (op.exam?remote.save(op.exam):remote.remove(op.id));
    const items=await remote.list(),state=read();
    state.pending=state.pending.filter(op=>!sent.some(s=>JSON.stringify(s)===JSON.stringify(op)));
    state.exams=state.pending.reduce(apply,items);write(state);return state.exams;
  }
  return {list:()=>read().exams,save:exam=>change({id:exam.id,exam}),remove:id=>change({id}),sync};
}
if(typeof module==='object'&&module.exports)module.exports={createMockStore,selectMockQuestions};
