// All presets share one complete, content-addressed record per region.
// Supplemental lighting and foliage buffers do not have a face count.
const format=2;
let dbPromise;
function openDB(){
 if(!globalThis.indexedDB)return Promise.resolve(null);
 if(!dbPromise)dbPromise=new Promise(resolve=>{
  let expired=false;
  const timeout=setTimeout(()=>{expired=true;resolve(null)},900);
  function finish(db=null){clearTimeout(timeout);resolve(db)}
  try{
   const req=indexedDB.open('glsbz-campus-render',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('tiles');
   req.onsuccess=()=>{
    const db=req.result;
    if(expired){db.close();return}
    db.onversionchange=()=>{db.close();dbPromise=null};
    finish(db);
   };
   req.onblocked=req.onerror=()=>finish();
  }catch{finish()}
 });
 return dbPromise;
}
export async function readCache(meta){
 const db=await openDB();if(!db)return;
 return new Promise(resolve=>{
  const timeout=setTimeout(()=>resolve(),1200);
  const finish=value=>{clearTimeout(timeout);resolve(value)};
  try{
   const req=db.transaction('tiles').objectStore('tiles').get(meta.name);
   req.onsuccess=()=>{
    const record=req.result;
    if(record&&record.format===format&&record.key===meta.key&&record.data?.list&&
       (meta.faces==null||record.data.triangles===meta.faces))finish(record.data);
    else finish();
   };
   req.onerror=()=>finish();
  }catch{finish()}
 });
}
export async function saveCache(meta,data){
 const db=await openDB();if(!db||data.bytes>25*1024*1024)return;
 return new Promise(resolve=>{
  const timeout=setTimeout(resolve,1000);
  function finish(){clearTimeout(timeout);resolve()}
  try{
   const tx=db.transaction('tiles','readwrite');
   tx.oncomplete=tx.onabort=tx.onerror=finish;
   tx.objectStore('tiles').put({format,key:meta.key,data},meta.name);
  }catch{finish()}
 });
}