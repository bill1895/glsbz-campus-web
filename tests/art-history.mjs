import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {gunzipSync} from 'node:zlib';
import {encodeMark,frameBytes,inkType,layers,photoLimit,readFrame} from '../server/ink-wire.mjs';
import {overviewFrame} from '../server/ink-preview.mjs';
import {cleanPoster} from '../server/poster-image.mjs';
import sharp from 'sharp';
import {artwork,artSchema} from '../server/art.mjs';

const ink={kind:'pen',o:[20,1,-101],n:[0,0,1],u:[1,0,0],layer:'gate',pts:[[0,0],[.5,.4]],ink:'#406786',seed:22,width:.08};

function fixture(t){
 const sql=new DatabaseSync(':memory:');
 t.after(()=>sql.close());
 for(const q of artSchema)sql.exec(q);
 const events=[];
 const room={
  sql:{databaseSize:0},limit(){},broadcast(m){events.push(m.item)},
  run(q,...args){const s=sql.prepare(q);return s.columns().length?{toArray:()=>s.all(...args),[Symbol.iterator]:()=>s.iterate(...args)}:s.run(...args)},
  one(q,...args){return sql.prepare(q).get(...args)},
  ctx:{storage:{transactionSync(fn){
   sql.exec('BEGIN');try{const result=fn();sql.exec('COMMIT');return result}
   catch(e){sql.exec('ROLLBACK');throw e}
  }}}
 };
 const call=async(uid,path,data,method='POST')=>{
  const url=new URL('https://localhost/api/art'+path);
  const init={method};
  if(method==='POST'){
   if(data instanceof FormData)init.body=data;
   else{init.headers={'content-type':'application/json'};init.body=JSON.stringify(data??{})}
  }
  return artwork(room,{path:url.pathname.slice(4),method,url,req:new Request(url,init),guestId:async()=>uid,
   user:uid.startsWith('v:')?null:{id:uid},browser:{known:true},ip:async()=>'test'});
 };
 const run=async(uid,path='',data)=> (await (await call(uid,path,data)).json()).item;
 return {run,events,call,room};
}
test('多次重做保持原图层、作者、笔触和同步顺序',async t=>{
 const {run,events,call}=fixture(t);
 const first=await run('a','',ink),second=await run('a','',{...ink,kind:'spray'});
 const other=await run('v:b','',ink);
 assert.equal((await run('a','/undo',{id:other.id})).id,second.id);
 assert.equal((await run('a','/undo')).id,first.id);
 await assert.rejects(run('v:b','/redo',{id:first.id}),{status:404});
 for(const original of [first,second]){
  const item=await run('a','/redo');
  assert.equal(item.id,original.id);assert.deepEqual(item.art,original.art);
 }
 assert.deepEqual(events.map(i=>i.rev),[1,2,3,4,5,6,7]);
 const {items}=await (await call('a','?since=5',null,'GET')).json();
 assert.deepEqual(items.map(i=>i.id),[first.id,second.id]);
 assert.ok(items.every(i=>!i.uid&&!i.author));
});
test('新笔画只会清除自己的重做记录，无效笔画不影响历史',async t=>{
 const {run}=fixture(t);
 await run('a','',ink);const b=await run('v:b','',ink);
 await run('a','/undo');await run('v:b','/undo');
 await assert.rejects(run('v:b','',{...ink,width:-1}),{status:400});
 await run('a','',ink);await assert.rejects(run('a','/redo'),{status:404});
 assert.equal((await run('v:b','/redo')).id,b.id);
});
test('图片撤回后暂时不可见，重做不重新上传，分支清理不中断其他引用',async t=>{
 const {run,call,room}=fixture(t);
 const bytes=await sharp({create:{width:40,height:30,channels:3,background:'#548989'}}).jpeg().toBuffer();
 const data=new FormData();
 data.set('art',JSON.stringify({...ink,kind:'poster',width:1,layout:1,title:'',text:'',paper:'#ffffff',accent:'#334455',ratio:1,font:1,align:'left',bold:false,scale:100,spacing:135,angle:0}));
 data.set('image',new Blob([bytes],{type:'image/jpeg'}),'image.jpg');
 const first=await run('a','',data),second=await run('b','',data);
 const photo=()=>call('c','/photo/'+first.art.photo,null,'GET');
 assert.equal(first.art.photo,second.art.photo);
 await run('a','/undo');assert.equal((await photo()).status,200);
 await run('b','/undo');await assert.rejects(photo(),{status:404});
 assert.equal((await run('a','/redo')).id,first.id);
 await run('b','',ink);assert.equal((await photo()).status,200);
 await run('a','/undo');await run('a','',ink);
 assert.equal(room.one('SELECT COUNT(*) AS n FROM art_images').n,0);
});

test('后台更新只返回变化的记录，能跨分页同步撤回、重做和删除，无权限不能读取',async t=>{
 const {room,run,call}=fixture(t);
 room.run('CREATE TABLE users(id TEXT PRIMARY KEY,label TEXT)');
 room.run('INSERT INTO users VALUES(?,?)','a','作者甲');
 async function request(query='',authorized=true,method='GET'){
  const url=new URL('https://localhost/api/admin/art'+query);
  return (await artwork(room,{path:url.pathname.slice(4),url,method,admin(){if(!authorized)throw Error('denied')}})).json();
 }
 await assert.rejects(request('?since=0',false),/denied/);
 for(const q of ['?limit=0','?limit=129','?since=-1','?since=2&before=8','?since=x'])await assert.rejects(request(q),{status:400});
 const one=await run('a','',ink);
 const second=await run('v:guest','',ink);
 const page=await request('?limit=1');
 assert.equal(page.cursor,2);assert.equal(page.more,true);assert.equal(page.items[0].id,second.id);
 assert.equal((await request('?before=2')).items[0].author,'作者甲');
 assert.deepEqual((await request('?since=2')).items,[]);
 await run('a','/undo');await run('v:guest','/undo');
 const changes=await request('?since=2&limit=1');
 assert.equal(changes.cursor,3);assert.equal(changes.more,true);
 assert.deepEqual(changes.items,[{id:one.id,art:null,rev:3}]);
 await run('a','/redo');
 const fresh=await request('?since=3');
 assert.deepEqual(fresh.items.map(r=>[r.id,r.rev]),[[second.id,4],[one.id,5]]);
 assert.equal(fresh.items[1].author,'作者甲');
 await request('/'+one.id,true,'DELETE');
 assert.equal((await request('?since=5')).items[0].art,null);
 assert.equal((await request('?since=999')).reset,true);
 const publicData=await (await call('a','?since=3',null,'GET')).json();
 assert.ok(publicData.items.every(r=>!('uid' in r)&&!('author' in r)));
});


test('大批次公开与后台涂鸦保持顺序、归属隔离、游标和旧版分页',async t=>{
 const {room,call}=fixture(t);
 room.run('CREATE TABLE users(id TEXT PRIMARY KEY,label TEXT)');
 const author='合成示例 "甲" \\ 图',uid='acct1';
 room.run('INSERT INTO users VALUES(?,?)',uid,author);
 const text=JSON.stringify({...ink,pts:Array.from({length:18},(_,i)=>[i*.01,0])});
 for(let id=1;id<=880;id++)room.run('INSERT INTO art(id,uid,content,created,changed) VALUES(?,?,?,?,?)',id,uid,text,10000+id,id);
 async function desk(query,ok=true){
  const url=new URL('https://localhost/api/admin/art?'+query);
  return (await artwork(room,{path:'/admin/art',method:'GET',url,admin(){assert.ok(ok,'auth required')}})).json();
 }
 await assert.rejects(desk('batch=1',false),/auth required/);
 await assert.rejects(desk('batch=1&limit=513'),{status:400});
 assert.equal((await desk('')).items.length,25);
 assert.equal((await desk('limit=128')).items.length,128);
 const newer=await desk('batch=1');
 assert.equal(newer.cursor,880);assert.equal(newer.items.length,512);
 const older=await desk('batch=1&before='+newer.items.at(-1).id);
 assert(!older.more);assert.equal(older.cursor,880);
 const all=newer.items.concat(older.items);
 assert.equal(all.length,880);
 assert.ok(all.every((o,i)=>o.uid===uid&&o.author===author&&!o.guest&&o.id===880-i));
 const read=async since=>(await call('a','?since='+since,null,'GET')).json();
 const first=await read(0);
 assert.equal(first.items.length,512);assert.equal(first.cursor,512);assert.ok(first.more);
 assert(first.items.every(r=>Object.keys(r).sort().join(',')==='art,id,rev'));
 room.run('UPDATE art SET content=NULL,changed=881 WHERE id=2');
 room.run('INSERT INTO art(id,uid,content,created,changed) VALUES(?,?,?,?,?)',881,uid,text,10999,882);
 const tail=await read(first.cursor);
 assert(!tail.more);assert.equal(tail.cursor,882);
 const visible=new Set();
 for(const r of [...first.items,...tail.items])r.art?visible.add(r.id):visible.delete(r.id);
 assert.equal(visible.size,880);assert(!visible.has(2)&&visible.has(881));
 assert.deepEqual((await read(882)).items,[]);
 const update=await desk('batch=1&since=880');
 assert.deepEqual(update.items[0],{id:2,art:null,rev:881});assert.equal(update.items[1].author,author);
});

for(const [kind,x] of [['常规长笔画',1.112],['超长记录',10.101]])test(kind+'分批检查实际 UTF-8 字节数与跨页连续性',async t=>{
 const {room,call}=fixture(t);
 const data=JSON.stringify({...ink,pts:Array.from({length:420},(_,j)=>j?[x,x]:[0,0])});
 for(let i=1;i<=180;i++)room.run('INSERT INTO art(uid,content,created,changed) VALUES(?,?,?,?)','test',data,i,i);
 let cursor=0,count=0,pages=0;
 for(;;){
  const res=await call('a','?since='+cursor,null,'GET');
  const body=await res.text();
  assert(Buffer.byteLength(body)<=512*1024);
  const batch=JSON.parse(body);
  assert(batch.cursor>cursor);cursor=batch.cursor;
  for(const item of batch.items){assert.equal(item.id,++count);assert.equal(item.art.pts.length,420)}
  if(!pages++){
   const first=Math.min(80,Math.floor((512*1024-128)/(Buffer.byteLength(data)+32)));
   assert.equal(count,first);
   if(count<80)assert(Buffer.byteLength(body)+Buffer.byteLength(data)>512*1024);
  }
  if(!batch.more)break;
 }
 assert.equal(pages,3);assert.equal(count,180);
});

test('二进制涂鸦保持毫米精度、小数直径、排序、种子及中文海报，损坏帧会拒绝读取',()=>{
 const rows=layers.map((layer,k)=>({...ink,layer,kind:k%2?'spray':'pen',o:[-201.9999,2.1,-521.1234],
  n:[.86603,0,.5],u:[.5,0,-.86603],ink:'#aBCd01',seed:k?2147483647:0,width:k===1?.01817:1.2,
  pts:[[.001,-.002],[0,.063],[-8.192,.064],[12,-12],[-12,12]]}));
 rows.push(null,{kind:'poster',layer:'gate',text:'回到横塘\n🎨',title:'你好',font:4,angle:-180,photo:'f'.repeat(64)});
 const raw=frameBytes(rows.map((a,i)=>encodeMark(129+i,60000+i,a)),61000,62000);
 for(const lazy of [true,false]){
  const frame=readFrame(raw,lazy);
  assert(frame.more);assert.equal(frame.cursor,61000);assert.equal(frame.latest,62000);
  if(lazy)assert.deepEqual(frame.items[0].art._inkBounds,[-12,-12,12,12]);
  assert.deepEqual(frame.items.map(v=>v.art),rows);
  assert.deepEqual(frameBytes(frame.items.map(a=>a.wire),61000,62000),raw);
 }
 assert.throws(()=>readFrame(raw.subarray(0,-1)));
 const invalid=raw.slice();invalid[0]=0;assert.throws(()=>readFrame(invalid));
});
test('同步期间删除已收的第一笔、再重做，快照和增量都不会丢失记录或作者隔离',async t=>{
 const {room,call}=fixture(t),privateName='should-never-be-serialized';
 for(let i=1;i<=1540;i++)room.run('INSERT INTO art(id,uid,content,created,changed) VALUES(?,?,?,?,?)',i,privateName,i===2?null:JSON.stringify(ink),i,i);
 async function page(since=0,start=0){
  const res=await call('a','?pack=1&overview=1&since='+since+'&snapshot='+start,null,'GET');
  assert.equal(res.headers.get('Content-Type'),inkType);
  const bytes=Buffer.from(await res.arrayBuffer()),raw=bytes[0]===31?gunzipSync(bytes):bytes;
  assert(!raw.includes(privateName));
  return readFrame(raw);
 }
 const first=await page();assert(first.more);assert.equal(first.latest,1540);assert.equal(first.items.length,1536);
 assert(!first.items.some(m=>m.id===2));assert.deepEqual(first,await page());
 room.run('UPDATE art SET content=NULL,changed=1541 WHERE id=1');
 const tail=await page(first.cursor,first.latest);assert(!tail.more);assert.equal(tail.cursor,1541);
 assert.equal(tail.items.at(-1).id,1);assert.equal(tail.items.at(-1).art,null);
 assert.equal((await page()).items[0].id,3);
 room.run('UPDATE art SET content=?,changed=1542 WHERE id=1',JSON.stringify(ink));
 const change=await page(tail.cursor);assert.equal(change.items.length,1);assert.equal(change.items[0].id,1);
 assert.deepEqual(change.items[0].art,ink);
 assert.equal((await page(1542)).items.length,0);
 await assert.rejects(call('a','?pack=1&snapshot=-1',null,'GET'),{status:400});
});
test('长笔画在限流预览中保留首尾、尖角与顺序，海报和原图不变',()=>{
 const pts=Array.from({length:420},(_,i)=>[i/100,Math.min(i,419-i)/100]);
 pts[200]=[2,3.8];
 const art={...ink,pts},poster={kind:'poster',layer:'gate',text:'你好',title:'海报'};
 const data=frameBytes([encodeMark(1,1,art),encodeMark(2,2,poster),encodeMark(3,3,null)],3);
 const a=readFrame(overviewFrame(data,169));
 assert.deepEqual(readFrame(data).items[0].art,art);assert(a.items[0].wire.length<=169);
 const line=a.items[0].art.pts;assert(line.length<pts.length);assert.deepEqual(line[0],pts[0]);assert.deepEqual(line.at(-1),pts.at(-1));
 assert(line.some(p=>p[1]===3.8));assert(line.every((p,i)=>!i||line[i-1][0]<p[0]));
 assert.deepEqual(a.items[1].art,poster);assert.equal(a.items[2].art,null);
});
test('海报上传兼容 JPEG 和静态 WebP，服务端移除元数据，限制边长、格式和体积',async t=>{
 const {run,call}=fixture(t);
 const image=sharp({create:{width:70,height:30,channels:3,background:'#435678'}});
 const b=await image.clone().withMetadata().webp().toBuffer(),data=new FormData();
 data.set('art',JSON.stringify({...ink,kind:'poster',width:1,layout:1,title:'横塘',text:'',paper:'#ffffff',accent:'#334455',ratio:1,font:1,align:'left',bold:false,scale:100,spacing:135,angle:0}));
 data.set('image',new Blob([b],{type:'image/webp'}),'poster.webp');
 const mark=await run('a','',data);
 const res=await call('b','/photo/'+mark.art.photo,null,'GET');
 assert.equal(res.headers.get('Content-Type'),'image/webp');
 const clean=Buffer.from(await res.arrayBuffer());
 assert(clean.length<b.length);assert.equal(clean.toString('ascii',12,16),'VP8 ');
 const metadata=await sharp(clean).metadata();assert.equal(metadata.width,70);assert.equal(metadata.height,30);
 assert(!metadata.exif&&!metadata.icc);
 for(const raw of [b.subarray(0,-1),await image.clone().resize(769,100).webp().toBuffer(),await image.clone().jpeg().toBuffer(),Buffer.from('bad')]){
  assert.throws(()=>cleanPoster(raw,'image/webp'),{status:415});
 }
 const huge=Buffer.alloc(photoLimit+100,47);clean.copy(huge);
 huge.writeUInt32LE(huge.length-8,4);huge.writeUInt32LE(huge.length-20,16);
 assert.throws(()=>cleanPoster(huge,'image/webp'),{status:413});
});
