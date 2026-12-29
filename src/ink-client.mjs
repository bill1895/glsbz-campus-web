// Public art only. Validate the saved revision against the server before
// revealing it. Never replay a deleted mark while a delta is in flight.
import {frameBytes,inkType,readFrame} from '../server/ink-wire.mjs';
import {inflate} from './stream.mjs';

const full=new URLSearchParams(location.search).get('ink')==='full';
const table='world',ttl=7*86400000,maxCache=6*1024*1024;
let connection;
function open(){
 return connection??=new Promise(resolve=>{
  let expired=false;
  const timer=setTimeout(()=>{expired=true;resolve(null)},900);
  function done(db=null){clearTimeout(timer);resolve(db)}
  try{
   const req=indexedDB.open('glsbz-public-ink',1);
   req.onupgradeneeded=()=>req.result.createObjectStore(table);
   req.onblocked=req.onerror=()=>done();
   req.onsuccess=()=>{
    const db=req.result;
    if(expired){db.close();return}
    db.onversionchange=()=>{db.close();connection=null};done(db);
   };
  }catch{done()}
 });
}
function readLocal(db){
 return new Promise(resolve=>{
  const timer=setTimeout(resolve,950);
  const r=db.transaction(table).objectStore(table).get('snapshot');
  r.onerror=()=>{clearTimeout(timer);resolve()};
  r.onsuccess=()=>{clearTimeout(timer);resolve(r.result)};
 });
}
async function stored(){
 try{
  const db=await open();if(!db)return;
  const s=await readLocal(db);
  if(!s||Date.now()-s.saved>ttl||!Array.isArray(s.parts)||!Number.isSafeInteger(s.cursor))return;
  const records=new Map();
  for(const block of s.parts){
   const f=readFrame(block,true);
   if(f.cursor!==s.cursor||f.more)return;
   for(const a of f.items)records.set(a.id,a);
  }
  if(records.size===s.count)return {records,cursor:s.cursor};
 }catch{/* An unavailable or damaged local copy is always dispensable. */}
}
async function save(records,cursor){
 try{
  const db=await open();if(!db)return;
  let size=0,chunk=[];
  const parts=[];
  for(const r of records.values()){
   if(!r.wire||r.rev>cursor)return;
   size+=r.wire.byteLength;if(size>maxCache)return;
   chunk.push(r.wire);
   if(chunk.length===1024){parts.push(frameBytes(chunk,cursor));chunk=[]}
  }
  if(chunk.length)parts.push(frameBytes(chunk,cursor));
  const tx=db.transaction(table,'readwrite'),store=tx.objectStore(table);
  // One transaction replaces the previous snapshot, including any removed
  // layers. A slower tab must not roll an already newer record backwards.
  const current=store.get('revision');
  current.onsuccess=()=>{
   if(current.result>cursor)return;
   store.put({parts,cursor,count:records.size,saved:Date.now()},'snapshot');
   store.put(cursor,'revision');
  };
  tx.oncomplete=()=>performance.mark('ink-cache-saved',{detail:{size,count:records.size}});
 }catch{/* Quotas and private browsing do not prevent display. */}
}
async function request(since,snapshot=0){
 const url='/api/art?since='+since+'&pack=1'+(full?'':'&overview=1')+(snapshot?'&snapshot='+snapshot:'');
 const r=await fetch(url,{credentials:'same-origin',cache:'no-store'});
 if(!r.ok)throw Error('暂时无法同步涂鸦');
 if(!r.headers.get('Content-Type')?.startsWith(inkType))return r.json();
 const body=new Uint8Array(await r.arrayBuffer());
 const frame=readFrame(body[0]===31?new Uint8Array(await inflate(body)):body,true);
 if(frame.more&&frame.cursor<=since)throw Error('涂鸦同步未继续向前');
 performance.mark('ink-read',{detail:{bytes:body.byteLength,count:frame.items.length,reduced:r.headers.get('X-Ink-Preview')==='1'}});
 return frame;
}
function merge(records,items){
 for(const r of items){
  if(r.art)records.set(r.id,r);else records.delete(r.id);
 }
}
// Preserve the public API shape, including on an older JSON-only server.
// The gallery can display cold pages incrementally, but the disk snapshot
// is published only once all pages have arrived.
export function inkReader(){
 let cold=null;
 return async function read(cursor){
  if(!cursor){
   cold=null;
   const cached=!full&&await stored();
   if(cached?.cursor){
    let delta=await request(cached.cursor);
    if(delta.cursor>=cached.cursor&&delta.latest!=null){
     for(;;){
      merge(cached.records,delta.items);
      if(!delta.more)break;
      delta=await request(delta.cursor);
     }
     if(delta.cursor!==cached.cursor)save(cached.records,delta.cursor);
     performance.mark('ink-cache-hit',{detail:{count:cached.records.size}});
     return {items:cached.records.values(),cursor:delta.cursor,more:false};
    }
   }
   cold={records:new Map(),snapshot:0,cursor:0};
  }
  if(cold&&cold.cursor!==cursor)cold=null;
  const page=await request(cursor,cold?.snapshot);
  if(page.latest==null)cold=null;
  if(cold){
   cold.snapshot||=page.latest;cold.cursor=page.cursor;
   merge(cold.records,page.items);
   if(!page.more){
    if(!full&&cold.cursor)save(cold.records,cold.cursor);
    cold=null;
   }
  }
  return page;
 };
}
