// Public campus ink transport, version 1. Only geometry and draw order cross
// this boundary. The canonical JSON and all moderation fields stay in SQLite.
export const layers=['gate','streets','sport','decor','science','school','east','north','park','bank'];
export const photoLimit=24*1024;
export const inkType='application/x-glsbz-ink-v1';
const utf8=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const bad=()=>{throw Error('涂鸦数据不完整')};
class Writer{
 constructor(capacity){this.data=new Uint8Array(capacity);this.p=0}
 byte(v){this.data[this.p++]=v}
 uint(n){
  while(n>=128){this.byte(128+(n%128));n=Math.floor(n/128)}
  this.byte(n);
 }
 int(n){this.uint(n<0?-n*2-1:n*2)}
 float(n){new DataView(this.data.buffer).setFloat64(this.p,n,true);this.p+=8}
 push(bytes){this.data.set(bytes,this.p);this.p+=bytes.length}
 finish(){if(this.p>this.data.length)bad();return this.data.slice(0,this.p)}
}
class Reader{
 constructor(bytes){this.data=bytes;this.p=0}
 byte(){if(this.p>=this.data.length)bad();return this.data[this.p++]}
 uint(){
  let n=0,f=1;
  for(let i=0;i<8;i++){
   const k=this.byte();n+=(k&127)*f;
   if(k<128){if(!Number.isSafeInteger(n))bad();return n}
   f*=128;
  }
  bad();
 }
 int(){const v=this.uint();return v%2?-(v+1)/2:v/2}
 float(){const v=new DataView(this.data.buffer,this.data.byteOffset+this.p,8).getFloat64(0,true);this.p+=8;return v}
 take(size){
  const begin=this.p;this.p+=size;if(this.p>this.data.length)bad();
  return this.data.subarray(begin,this.p);
 }
}
// Exact integer grids used by validateArt. Preserve an unusual, fractional
// brush diameter with a float instead of rounding it to whole centimetres.
export function encodeMark(id,rev,a){
 const poster=a?.kind==='poster'?utf8.encode(JSON.stringify(a)):null;
 const w=new Writer(96+(poster?.length??(a?.pts.length||0)*6));
 w.uint(id);w.uint(rev);
 if(!a){w.byte(0);return w.finish()}
 if(poster){w.byte(1);w.uint(poster.length);w.push(poster);return w.finish()}
 const index=layers.indexOf(a.layer);if(index<0)bad();
 w.byte(2+index*2+(a.kind==='spray'?1:0));
 for(const k of ['o','n','u'])for(const x of a[k])w.int(Math.round(x*(k==='o'?1e4:1e5)));
 for(let j=1;j<=6;j++)w.byte(a.ink.charCodeAt(j));
 const cm=Math.round(a.width*100);
 if(cm>0&&cm<=120&&cm/100===a.width)w.byte(cm);else{w.byte(0);w.float(a.width)}
 w.uint(a.seed);w.uint(a.pts.length);
 let x=0,y=0;
 for(const pt of a.pts){
  const nx=Math.round(pt[0]*1000),ny=Math.round(pt[1]*1000);
  w.int(nx-x);w.int(ny-y);x=nx;y=ny;
 }
 return w.finish();
}
function points(r,count){
 let x=0,y=0;
 const pts=new Array(count);
 for(let i=0;i<count;i++){
  x+=r.int();y+=r.int();
  if(Math.abs(x)>12000||Math.abs(y)>12000)bad();
  pts[i]=[x/1000,y/1000];
 }
 return pts;
}
function decodeArt(r,tag,lazy){
 if(!tag)return null;
 if(tag===1){
  const a=JSON.parse(decoder.decode(r.take(r.uint())));
  if(a.kind!=='poster'||!layers.includes(a.layer))bad();
  return a;
 }
 const layer=layers[(tag-2)>>1];if(!layer)bad();
 const vector=f=>[r.int()/f,r.int()/f,r.int()/f];
 const o=vector(1e4),n=vector(1e5),u=vector(1e5);
 const ink='#'+String.fromCharCode(...r.take(6));
 const cm=r.byte(),width=cm?cm/100:r.float(),seed=r.uint(),length=r.uint();
 if(length<1||length>420||!(width>=.01&&width<=1.2)||!/^#[\da-fA-F]{6}$/.test(ink))bad();
 const a={kind:tag&1?'spray':'pen',o,n,u,ink,layer,width,seed};
 if(!lazy){a.pts=points(r,length);return a}
 // Scan the bounds without materializing thousands of JS arrays for walls
 // outside the camera. Expand an individual stroke on its first paint.
 const start=r.p;
 let x=0,y=0,l=Infinity,b=Infinity,h=-Infinity,t=-Infinity;
 for(let i=0;i<length;i++){
  x+=r.int();y+=r.int();if(Math.abs(x)>12000||Math.abs(y)>12000)bad();
  l=Math.min(l,x);b=Math.min(b,y);h=Math.max(h,x);t=Math.max(t,y);
 }
 const raw=r.data.subarray(start,r.p);
 Object.defineProperty(a,'_inkBounds',{value:[l/1000,b/1000,h/1000,t/1000]});
 Object.defineProperty(a,'pts',{enumerable:true,configurable:true,get(){
  const p=points(new Reader(raw),length);
  Object.defineProperty(this,'pts',{enumerable:true,configurable:true,value:p});return p;
 }});
 return a;
}
export function frameBytes(chunks,cursor,latest=cursor){
 const w=new Writer(32+chunks.reduce((n,r)=>n+r.byteLength,0));
 w.byte(73);w.byte(78);w.byte(75);w.byte(1);
 w.uint(cursor);w.uint(latest);w.uint(chunks.length);
 for(const bytes of chunks)w.push(bytes);
 return w.finish();
}
export function readFrame(data,lazy=false){
 const r=new Reader(data);
 if(r.byte()!==73||r.byte()!==78||r.byte()!==75||r.byte()!==1)bad();
 const cursor=r.uint(),latest=r.uint(),count=r.uint();
 if(count>120000||cursor>latest||count*3>data.length)bad();
 const items=[];
 for(let i=0;i<count;i++){
  const start=r.p,id=r.uint(),rev=r.uint(),art=decodeArt(r,r.byte(),lazy);
  if(!id||!rev||rev>cursor)bad();
  items.push({id,rev,art,wire:data.subarray(start,r.p)});
 }
 if(r.p!==data.length)bad();
 return {cursor,latest,more:cursor<latest,items};
}
