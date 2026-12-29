import {groupWorks} from './art-groups.mjs';

export const dateOf=stamp=>new Date(stamp+8*3600000).toISOString().slice(0,10);
export const timeOf=stamp=>new Date(stamp+8*3600000).toISOString().slice(11,19);
export function timeRange(g,full=false){
 const from=dateOf(g.start),to=dateOf(g.end),t=full?8:5;
 const a=timeOf(g.start).slice(0,t),b=timeOf(g.end).slice(0,t);
 return from+' '+a+(from===to&&a===b?'':' – '+(from===to?'':to+' ')+b);
}
export function matches(g,query){
 if(query.author&&g.uid!==query.author)return false;
 if(query.area&&g.layer!==query.area)return false;
 if(query.kind&&(query.kind==='poster')!==g.poster)return false;
 if(query.day&&!g.layers.some(l=>dateOf(l.r.created)===query.day))return false;
 const s=query.term?.trim().toLowerCase();
 if(!s)return true;
 if((g.author+' '+g.uid).toLowerCase().includes(s))return true;
 return g.layers.some(({r})=>('#'+r.id===s||String(r.id)===s||
  [r.art.title,r.art.text].some(x=>x&&x.toLowerCase().includes(s))));
}

// The existing API pages by descending ID. Stop only when the time window
// of every displayed work is closed or there are no older rows. A server
// page boundary must never cut a drawing in half.
export function workReader(fetchPage,fetchChanges){
 const records=new Map();
 let before=0,more=true,oldest=Infinity,loading=null;
 let groups=[],cachedKey='',rows,cursor=null,syncing=null,modified=false,epoch=0;
 function dirty(){cachedKey='';rows=null}
 function reset(){
  records.clear();groups=[];before=0;more=true;oldest=Infinity;cursor=null;modified=false;epoch++;dirty();
 }
 function adopt(r){
  const prev=records.get(r.id);
  if(prev&&prev.rev>=r.rev)return false;
  if(r.art)records.set(r.id,r);else records.delete(r.id);
  dirty();return true;
 }
 async function next(){
  const initial=!before,generation=epoch;
  const data=await fetchPage(before);
  if(generation!==epoch)return;
  if(initial)cursor=data.cursor??null;
  else if(cursor!==data.cursor)modified=true;
  const last=data.items.at(-1)?.id;
  if(data.more&&(!last||before&&last>=before))throw Error('涂鸦列表没有继续向前，请刷新重试');
  for(const r of data.items){
   adopt(r);oldest=Math.min(oldest,r.created);
  }
  more=!!data.more;before=last||0;
 }
 function read(){
  if(!loading)loading=next().finally(()=>{loading=null});
  return loading;
 }
 // Complete the scene only on a cache miss. The reader and the camera
 // share the page promise and the records, including neighbouring authors.
 async function all(alive=()=>true){
  while(more&&alive())await read();
  if(!more)return rows??=Array.from(records.values());
 }
 async function refresh(){
  if(loading)await loading;
  if(!fetchChanges||cursor==null){reset();return true}
  const batch=[];
  let after=cursor;
  for(;;){
   const data=await fetchChanges(after);
   if(data.reset||!Number.isSafeInteger(data.cursor)){reset();return true}
   if(data.cursor<after||data.more&&data.cursor===after)throw Error('同步位置无效');
   batch.push(...data.items);after=data.cursor;
   if(!data.more)break;
  }
  // Apply the revision range atomically. Partial responses must not replace
  // a working list or advance its cursor when a later network request fails.
  let changed=modified||after!==cursor;
  for(const item of batch)changed=adopt(item)||changed;
  cursor=after;modified=false;
  return changed;
 }
 function sync(){
  if(!syncing)syncing=refresh().finally(()=>{syncing=null});
  return syncing;
 }
 function snapshot(options,query,count){
  const key=[options.single,options.gap,options.minutes].join('-');
  if(cachedKey!==key){groups=groupWorks([...records.values()],options);cachedKey=key}
  const filtered=groups.filter(g=>matches(g,query));
  const shown=filtered.slice(0,count);
  const closed=g=>!more||g.poster||options.single||g.start-oldest>options.minutes*60000;
  return {shown,found:filtered.length,more:more||filtered.length>count,all:!more,
   settled:!more||shown.length>=count&&shown.every(closed)};
 }
 async function collect(options,query,count,alive=()=>true,progress=()=>{}){
  let batch=1;
  while(alive()){
   const view=snapshot(options,query,count);
   if(view.settled)return view;
   for(let i=0;i<batch&&more&&alive();i++){
    await read();
    if(alive())progress(records.size);
   }
   batch=Math.min(5,batch*2);
  }
 }
 return {
  collect,all,sync,
  get ready(){return cursor!==null||before>0||!more},
  get cursor(){return modified?null:cursor},
  get complete(){return !more},
  remove(ids){for(const id of ids)records.delete(id);modified=true;dirty()},
  get size(){return records.size}
 };
}
