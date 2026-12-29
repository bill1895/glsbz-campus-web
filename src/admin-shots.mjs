// Administrative previews only. Persist compressed pixels and the camera's
// visibility bounds. Names, author IDs and moderation rows stay in memory.
import {bounds} from './art-print.mjs';

const dbName='glsbz-admin-scenes',table='shots',maxAge=7*86400000;
const maxBytes=32*1024*1024,maxCount=320;
const extent=new WeakMap();

// Conservative copy of the bounding sphere test in the 3D camera. It can
// run on a cached view without importing Three.js or opening a WebGL context.
function area(row){
 if(extent.has(row))return extent.get(row);
 const a=row.art,{x,y,w,h}=bounds(a),{o,n,u}=a;
 const v=[n[1]*u[2]-n[2]*u[1],n[2]*u[0]-n[0]*u[2],n[0]*u[1]-n[1]*u[0]];
 const center=o.map((s,i)=>s+x*u[i]+y*v[i]);
 const result=[...center,Math.hypot(w,h)*.5+.09];
 extent.set(row,result);return result;
}
export function shotSignature(view,rows){
 const [X,Y,Z]=view.eye;
 const ids=[];
 for(const row of rows){
  const {n,o}=row.art;
  if((X-o[0])*n[0]+(Y-o[1])*n[1]+(Z-o[2])*n[2]<-.04)continue;
  const [x,y,z,r]=area(row);
  if((x-X)**2+(y-Y)**2+(z-Z)**2>(116+r)**2)continue;
  if(view.planes.some(p=>p[0]*x+p[1]*y+p[2]*z+p[3]<-r))continue;
  ids.push(row.id+'.'+row.rev);
 }
 return ids.sort().join(',');
}

let connection;
function database(){
 if(!globalThis.indexedDB)return Promise.resolve(null);
 return connection??=new Promise(resolve=>{
  let timeout=false;
  const timer=setTimeout(()=>{timeout=true;resolve(null)},1100);
  function finish(db=null){clearTimeout(timer);resolve(db)}
  try{
   const req=indexedDB.open(dbName,1);
   req.onupgradeneeded=()=>{
    const store=req.result.createObjectStore(table);
    store.createIndex('byDate','saved');
   };
   req.onsuccess=()=>{
    const db=req.result;
    if(timeout){db.close();return}
    db.onversionchange=()=>{db.close();connection=null};
    finish(db);
   };
   req.onerror=req.onblocked=()=>finish();
  }catch{finish()}
 });
}
function read(db,key){
 return new Promise(resolve=>{
  const timer=setTimeout(resolve,900);
  try{
   const req=db.transaction(table).objectStore(table).get(key);
   req.onsuccess=()=>{clearTimeout(timer);resolve(req.result)};
   req.onerror=()=>{clearTimeout(timer);resolve()};
  }catch{clearTimeout(timer);resolve()}
 });
}
function trim(db){
 // A newest-first sweep is scheduled only after a batch of writes.
 try{
  const store=db.transaction(table,'readwrite').objectStore(table);
  const req=store.index('byDate').openCursor(null,'prev');
  let bytes=0,count=0;
  req.onsuccess=()=>{
   const cur=req.result;if(!cur)return;
   const {saved,blob,signature}=cur.value;
   bytes+=blob.size+signature.length*2+600;
   if(++count>maxCount||bytes>maxBytes||Date.now()-saved>maxAge)cur.delete();
   cur.continue();
  };
 }catch{}
}
async function digest(scope,key){
 if(!globalThis.crypto?.subtle)return;
 const data=new TextEncoder().encode('2/'+scope+'/'+key);
 const hash=await crypto.subtle.digest('SHA-256',data);
 return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
function unpack(blob){
 if(typeof createImageBitmap==='function')return createImageBitmap(blob);
 const image=new Image(),url=URL.createObjectURL(blob);
 image.src=url;
 return image.decode().then(()=>image).finally(()=>URL.revokeObjectURL(url));
}

export function forgetShots(){
 // A logout or an account switch releases persisted scenes as well.
 if(!globalThis.indexedDB)return;
 database().then(db=>{try{db?.transaction(table,'readwrite').objectStore(table).clear()}catch{}});
}

export function shotStore(scope){
 const recent=new Map(),saving=new Map();
 const limit=(navigator.deviceMemory<=4||matchMedia('(pointer:coarse)').matches)?4e6:8e6;
 let size=0,dead=false,sweep;
 function remember(key,record){
  const previous=recent.get(key);
  if(previous){
   size-=previous.image.width*previous.image.height;
   recent.delete(key);
  }
  recent.set(key,record);size+=record.image.width*record.image.height;
  while(size>limit&&recent.size>1){
   const id=recent.keys().next().value;
   const {image}=recent.get(id);size-=image.width*image.height;
   recent.delete(id);
  }
 }
 function peek(key,reader){
  const entry=recent.get(key);
  if(entry&&reader.cursor!==null&&entry.cursor===reader.cursor){
   remember(key,entry);return entry;
  }
 }
 function write(db,key,record){
  if(dead)return;
  try{
   db.transaction(table,'readwrite').objectStore(table).put(record,key);
   clearTimeout(sweep);sweep=setTimeout(()=>trim(db),700);
  }catch{}
 }
 async function persist(key,record){
  const {image,...meta}=record;
  const [db,id]=await Promise.all([database(),digest(scope,key)]);
  if(!db||!id||dead)return;
  const blob=await new Promise(r=>image.toBlob(r,'image/webp',.94));
  if(!blob?.size||blob.size>maxBytes||dead||saving.get(key)!==record)return;
  write(db,id,{...meta,blob,saved:Date.now()});
 }
 function save(key,result,rows,cursor){
  if(dead||result.incomplete)return;
  const record={...result,cursor,signature:shotSignature(result.view,rows)};
  remember(key,record);
  saving.set(key,record);
  persist(key,record).catch(()=>{}).finally(()=>{if(saving.get(key)===record)saving.delete(key)});
 }
 async function find(key,reader,current){
  try{
   let row=recent.get(key)||saving.get(key),db,id;
   if(!row){
    [db,id]=await Promise.all([database(),digest(scope,key)]);
    if(!db||!id||!current())return;
    row=await read(db,id);
    if(!row||Date.now()-row.saved>maxAge||!current())return;
   }
   if(reader.cursor===null||reader.cursor!==row.cursor){
    const rows=await reader.all(current);
    if(!rows||!current()||shotSignature(row.view,rows)!==row.signature)return;
    row.cursor=reader.cursor;
    if(db&&id)write(db,id,row);
   }
   if(!row.image){
    const {blob,...meta}=row;
    const image=await unpack(blob);
    if(!current()){image.close?.();return}
    row={...meta,image};
   }
   if(current()){remember(key,row);return row}
  }catch(err){
   if(err?.status)throw err;
   // Quota, disabled storage and damaged thumbnails fall back to a live shot.
  }
 }
 function dispose(){
  dead=true;clearTimeout(sweep);recent.clear();saving.clear();size=0;
 }
 return {peek,find,save,dispose};
}
