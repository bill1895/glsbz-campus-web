import {encodeMark,frameBytes,inkType} from './ink-wire.mjs';
import {overviewFrame} from './ink-preview.mjs';
import {ensure,responseHeaders} from './security.mjs';

const recordsPerPage=1536,bytesPerPage=196*1024;
const memoLimit=4*1024*1024;
function packed(room,row){
 // A revision is immutable. New, removed and restored records always get a
 // different revision, even if a redo reuses its original layer number.
 const cache=room.inkCache??={bytes:0,map:new Map()};
 const previous=cache.map.get(row.id);
 if(previous?.rev===row.changed)return previous;
 if(previous){cache.map.delete(row.id);cache.bytes-=previous.bytes.length}
 const art=row.content?JSON.parse(row.content):null;
 const bytes=encodeMark(row.id,row.changed,art);
 const entry={bytes,rev:row.changed,stroke:!!art?.pts};
 if(!art)return entry;
 cache.map.set(row.id,entry);cache.bytes+=bytes.length;
 while(cache.bytes>memoLimit||cache.map.size>12000){
  const first=cache.map.keys().next().value;
  cache.bytes-=cache.map.get(first).bytes.length;cache.map.delete(first);
 }
 return entry;
}
async function zip(data){
 if(data.length<=600||!globalThis.CompressionStream)return data;
 const stream=new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
 const body=new Uint8Array(await new Response(stream).arrayBuffer());
 return body.length<data.length?body:data;
}
// Reserve room for posters, headers and pagination. Only count unique
// pictures currently in use, including pre-upgrade JPEGs. Length on a BLOB
// needs no decoding. This query is skipped for small or compact collections.
function allowance(room,cache){
 if(cache.per)return cache.per;
 const count=room.one('SELECT COUNT(*) AS n FROM art WHERE content IS NOT NULL').n;
 const files=room.one('SELECT COALESCE(SUM(length(data)),0) AS size FROM art_images i WHERE EXISTS (SELECT 1 FROM art_photos p JOIN art a ON a.id=p.id WHERE p.key=i.key AND a.content IS NOT NULL)').size;
 return cache.per=Math.max(140,Math.floor((4650000-files)/Math.max(count,1)));
}
function send({body,reduced}){
 return new Response(body,{headers:{...responseHeaders,'Content-Type':inkType,...(reduced?{'X-Ink-Preview':'1'}:{})}});
}
export async function packedPage(room,url,since,latest){
 const start=Number(url.searchParams.get('snapshot')||0);
 ensure(Number.isSafeInteger(start)&&start>=0,400,'同步位置无效');
 // An empty client can ignore tombstones predating the first page. It must
 // still see deletions made while that snapshot was being transferred.
 const omitBefore=since===0?latest:Math.min(start,latest);
 const overview=url.searchParams.get('overview')==='1';
 // Cache immutable compressed public pages only within the same revision.
 // Old in-flight attempts cannot populate a newer revision's cache.
 if(room.inkPages?.latest!==latest)room.inkPages={latest,map:new Map(),size:0};
 const cache=room.inkPages,cacheKey=since+':'+omitBefore+':'+Number(overview);
 if(cache.map.has(cacheKey))return send(cache.map.get(cacheKey));
 let cursor=latest,used=0,last=0,strokes=0,other=0;
 const marks=[];
 if(since<latest){
  const rows=room.run('SELECT id,changed,content FROM art WHERE changed>? AND (content IS NOT NULL OR changed>?) ORDER BY changed LIMIT ?',since,omitBefore,recordsPerPage+1);
  for(const row of rows){
   if(marks.length>=recordsPerPage){cursor=last;break}
   const {bytes:mark,stroke}=packed(room,row);
   if(marks.length&&used+mark.byteLength>bytesPerPage){cursor=last;break}
   if(stroke)strokes++;else other+=mark.byteLength;
   used+=mark.byteLength;marks.push(mark);last=row.changed;
  }
 }
 const data=frameBytes(marks,cursor,latest);
 const heavy=overview&&strokes&&latest>=750&&(!since||start||latest-since>=128)&&used>other+140*strokes+512;
 const per=heavy?allowance(room,cache):0;
 let body=await zip(data),reduced=false;
 if(per&&body.length>other+per*strokes+512){
  // Gzip usually frees another 15-25%. Spend some of it on finer corners
  // when possible, and verify the actual length before sending anything.
  let small=await zip(overviewFrame(data,Math.floor(per*1.14)));
  if(small.length>other+per*strokes+512)small=await zip(overviewFrame(data,per));
  if(small.length<body.length){body=small;reduced=true}
 }
 const result={body,reduced};
 if(overview&&marks.length>=16&&!cache.map.has(cacheKey)&&cache.map.size<180&&cache.size+body.length<=4800000){
  cache.map.set(cacheKey,result);cache.size+=body.length;
 }
 return send(result);
}
