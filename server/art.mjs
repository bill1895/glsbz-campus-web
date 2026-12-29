import {cleanPoster,photoType} from './poster-image.mjs';
import {body,bytes,ensure,hex,json,responseHeaders} from './security.mjs';

import {packedPage} from './ink-page.mjs';
import {layers} from './ink-wire.mjs';

export const artSchema=[
 'CREATE TABLE IF NOT EXISTS art_images(key TEXT PRIMARY KEY,data BLOB NOT NULL)',
 'CREATE TABLE IF NOT EXISTS art_photos(id INTEGER PRIMARY KEY,key TEXT NOT NULL)',
 'CREATE INDEX IF NOT EXISTS art_hash ON art_photos(key)',
 'CREATE TABLE IF NOT EXISTS public_chat(id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, nickname TEXT NOT NULL, message TEXT NOT NULL, created INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS art(id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, content TEXT, created INTEGER NOT NULL, changed INTEGER NOT NULL UNIQUE)',
 'CREATE TABLE IF NOT EXISTS art_redo(id INTEGER PRIMARY KEY, uid TEXT NOT NULL, content TEXT NOT NULL, seq INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS redo_owner ON art_redo(uid,seq DESC)',
 'CREATE INDEX IF NOT EXISTS art_owner ON art(uid,id DESC) WHERE content IS NOT NULL',
 'CREATE INDEX IF NOT EXISTS art_visible ON art(id DESC) WHERE content IS NOT NULL'
];
const num=(n,lo,hi)=>Number.isFinite(n)&&n>=lo&&n<=hi;
const tuple=(v,k,max)=>Array.isArray(v)&&v.length===k&&v.every(x=>num(x,-max,max));
const color=c=>typeof c==='string'&&/^#[0-9a-f]{6}$/i.test(c);
const choice=(s,options)=>options.includes(s);
const rounded=(a,f=100000)=>a.map(n=>Math.round(n*f)/f);
const integer=(n,a,b)=>Number.isInteger(n)&&num(n,a,b);
const valid=(s,max)=>typeof s==='string'&&s.length<=max&&!/[\x00-\x09\x0b-\x1f\x7f]/.test(s);
export function validateArt(x,photo=null){
 ensure(x&&typeof x==='object'&&!Array.isArray(x),400,'作品格式有误');
 const {kind,o,n,u,width,ink,layer}=x;
 ensure(choice(kind,['pen','spray','poster'])&&color(ink),400,'画笔或颜色无效');
 ensure(choice(layer,layers),400,'此处不能涂鸦');
 ensure(tuple(o,3,565)&&num(o[0],-202,242)&&num(o[1],-2,84)&&num(o[2],-524,81),400,'请在校园内作画');
 ensure(tuple(n,3,1.001)&&tuple(u,3,1.001)&&Math.abs(Math.hypot(...n)-1)<.002&&
  Math.abs(Math.hypot(...u)-1)<.002&&Math.abs(n.reduce((a,b,i)=>a+b*u[i],0))<.002&&n[1]>=-.24,400,'表面方向无效');
 const data={kind,o:rounded(o,10000),n:rounded(n),u:rounded(u),ink,layer,width};
 if(kind==='poster'){
  const {title,text,paper,accent,layout,ratio,font,align,bold,scale,spacing,angle}=x;
  ensure(valid(title,44)&&valid(text,360)&&(photo||title.trim()||text.trim())&&text.split('\n').length<=16&&!title.includes('\n'),400,'请检查海报内容或行数');
  ensure(color(paper)&&color(accent)&&integer(font,0,4)&&integer(layout,0,2)&&choice(align,['left','center','right'])&&
   choice(ratio,[.75,1,1.5])&&num(width,.25,5)&&integer(scale,60,155)&&integer(spacing,95,180)&&integer(angle,-180,180),400,'海报排版参数无效');
  return {...data,...(photo?{photo,fit:x.fit===1?1:0}:{}),title,text,paper,accent,layout,ratio,font,align,bold:!!bold,scale,spacing,angle};
 }
 ensure(num(width,.01,1.2)&&Array.isArray(x.pts)&&x.pts.length>0&&x.pts.length<=420,400,'请调整笔触大小或长度');
 let length=0,prev=[0,0];
 for(const p of x.pts){
  ensure(tuple(p,2,12),400,'单笔范围过大');
  length+=Math.hypot(p[0]-prev[0],p[1]-prev[1]);prev=p;
 }
 ensure(length<=65&&Math.hypot(...x.pts[0])<.01,400,'单笔太长，请分笔绘制');
 return {...data,pts:x.pts.map(p=>rounded(p,1000)),seed:integer(x.seed,0,2147483647)?x.seed:1};
}
// Stream a bounded page from SQLite. Art is already validated and stored by
// JSON.stringify on write. Avoid parsing and re-encoding every point on read.
// All account fields are serialized separately and only on the admin path.
const maxBatch=512,encoder=new TextEncoder();
function artPage(rows,limit,latest,admin=false,history=false){
 const items=[];
 let size=128,more=false,last=0;
 for(const r of rows){
  if(items.length>=limit){more=true;break}
  const owner=admin&&r.content?
    ',"created":'+r.created+',"author":'+JSON.stringify(r.author)+',"guest":'+!!r.guest+',"uid":'+JSON.stringify(r.uid):'';
  const item='{"id":'+r.id+',"rev":'+r.changed+',"art":'+(r.content??'null')+owner+'}';
  const bytes=encoder.encode(item).byteLength+1;
  // Aim for 244 KiB, but don't split a typical page of 80 dense strokes
  // into smaller responses. Photos are always stored outside this payload.
  if(items.length&&(size+bytes>512*1024||(items.length>=80&&size+bytes>244*1024))){
   more=true;break;
  }
  items.push(item);size+=bytes;last=r.changed;
 }
 // History is paged by descending ID. Its cursor is a snapshot revision.
 // Delta pages must advance only to the last change delivered, including removals.
 const cursor=more&&!history?last:latest;
 return new Response('{"items":['+items.join(',')+'],"cursor":'+cursor+',"more":'+more+'}',{headers:responseHeaders});
}
function visible(r){
 return {id:r.id,rev:r.changed,art:r.content?JSON.parse(r.content):null};
}
export function artVersion(room){
 return room.one('SELECT COALESCE(MAX(changed),0) AS v FROM art').v;
}
function unlinkPhoto(room,id){
 const old=room.one('DELETE FROM art_photos WHERE id=? RETURNING key',id);
 if(old)room.run('DELETE FROM art_images WHERE key=? AND NOT EXISTS (SELECT 1 FROM art_photos WHERE key=?)',old.key,old.key);
}
// A new stroke invalidates only this author's undone branch. Image bytes stay
// shared until the last active or redo reference disappears.
function clearRedo(room,uid){
 const removed=room.run('DELETE FROM art_photos WHERE id IN (SELECT id FROM art_redo WHERE uid=?) RETURNING key',uid).toArray();
 room.run('DELETE FROM art_redo WHERE uid=?',uid);
 for(const key of new Set(removed.map(r=>r.key))){
  room.run('DELETE FROM art_images WHERE key=? AND NOT EXISTS (SELECT 1 FROM art_photos WHERE key=?)',key,key);
 }
}
async function submission(req){
 const type=req.headers.get('Content-Type');
 if(!type?.startsWith('multipart/form-data;'))return {input:await body(req)};
 const data=await bytes(req,70*1024);
 let form,input;
 try{
  form=await new Response(data,{headers:{'Content-Type':type}}).formData();
  input=JSON.parse(form.get('art'));
 }catch{ensure(false,400,'请检查海报内容')}
 const file=form.get('image');
 ensure(input?.kind==='poster'&&typeof file?.arrayBuffer==='function'&&file.size<=65536,400,'请重新选择海报图片');
 const photo=cleanPoster(new Uint8Array(await file.arrayBuffer()),file.type);
 const key=hex(await crypto.subtle.digest('SHA-256',photo));
 return {input,key,photo};
}
export async function artwork(room,{path,method,req,url,user,guestId,browser,ip,admin}){
 const mod=path.startsWith('/admin/');
 if(mod)admin(user);
 const pic=/^\/art\/photo\/([a-f0-9]{64})$/.exec(path);
 if(method==='GET'&&pic){
  const file=room.one('SELECT i.data FROM art_images i WHERE i.key=? AND EXISTS (SELECT 1 FROM art_photos p JOIN art a ON a.id=p.id WHERE p.key=i.key AND a.content IS NOT NULL)',pic[1]);
  ensure(file,404,'这张海报已撤回');
  return new Response(file.data,{headers:{...responseHeaders,'Content-Type':photoType(file.data),'Cache-Control':'private, max-age=86400, immutable'}});
 }
 if(method==='GET'&&!mod&&path==='/art'){
  const since=Number(url.searchParams.get('since')||0);
  ensure(Number.isSafeInteger(since)&&since>=0,400,'同步位置无效');
  const latest=artVersion(room);
  if(url.searchParams.get('pack')==='1')return packedPage(room,url,since,latest);
  if(since>=latest)return json({cursor:latest,more:false,items:[]});
  const rows=room.run('SELECT id,changed,content FROM art WHERE changed>? AND (?<>0 OR content IS NOT NULL) ORDER BY changed LIMIT ?',since,since,maxBatch+1);
  return artPage(rows,maxBatch,latest);
 }
 if(mod&&method==='GET'&&path==='/admin/art'){
  const latest=artVersion(room),isDelta=url.searchParams.has('since');
  // Existing clients keep their default page size and explicit limit.
  const batched=url.searchParams.get('batch')==='1';
  const limit=Number(url.searchParams.get('limit')||(batched?maxBatch:25));
  ensure(Number.isSafeInteger(limit)&&limit>0&&limit<=(batched?maxBatch:128),400,'分页错误');
  const fields="SELECT a.id,a.changed,a.content,a.created,a.uid,COALESCE(u.label,'访客'||UPPER(SUBSTR(a.uid,-6))) AS author,(u.id IS NULL) AS guest FROM art a LEFT JOIN users u ON a.uid=u.id";
  // Only authenticated moderators can read this stream. Include tombstones
  // so removing or redoing an older stroke updates the cached group.
  if(isDelta){
   const since=Number(url.searchParams.get('since'));
   ensure(Number.isSafeInteger(since)&&since>=0&&!url.searchParams.has('before'),400,'同步位置无效');
   if(since>=latest)return json({cursor:latest,more:false,items:[],reset:since>latest});
   const changes=room.run(fields+' WHERE a.changed>? ORDER BY a.changed LIMIT ?',since,limit+1);
   return artPage(changes,limit,latest,true);
  }
  const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
  ensure(Number.isSafeInteger(before)&&before>0,400,'分页错误');
  const rows=room.run(fields+' WHERE a.content IS NOT NULL AND a.id<? ORDER BY a.id DESC LIMIT ?',before,limit+1);
  return artPage(rows,limit,latest,true,true);
 }
 const remove=/^\/admin\/art\/(\d{1,15})$/.exec(path);
 if(remove&&method==='DELETE'){
  const row=room.one('UPDATE art SET content=NULL,changed=? WHERE id=? AND content IS NOT NULL RETURNING id,changed,content',artVersion(room)+1,Number(remove[1]));
  ensure(row,404,'这件作品已撤回');unlinkPhoto(room,row.id);const item=visible(row);room.broadcast({t:'art',item});return json({item});
 }
 ensure(!mod&&method==='POST'&&['/art','/art/undo','/art/redo'].includes(path),405,'不支持的操作');
 const uid=user?.id||await guestId(),source=await ip();
 const {input,key,photo}=path==='/art'?await submission(req):{input:await body(req)};
 room.limit('ink:'+uid,180,60000);room.limit('ink-net:'+source,900,60000);
 const data=path==='/art'?validateArt(input,key):null;
 const row=room.ctx.storage.transactionSync(()=>{
  const rev=artVersion(room)+1;
  if(path==='/art/undo'){
   const prev=room.one('SELECT id,content FROM art WHERE uid=? AND content IS NOT NULL ORDER BY id DESC LIMIT 1',uid);
   ensure(prev,404,'没有可以撤回的作品');
   room.run('INSERT INTO art_redo(id,uid,content,seq) VALUES(?,?,?,?)',prev.id,uid,prev.content,rev);
   return room.one('UPDATE art SET content=NULL,changed=? WHERE id=? AND uid=? RETURNING id,changed,content',rev,prev.id,uid);
  }
  if(path==='/art/redo'){
   const next=room.one('SELECT id,content FROM art_redo WHERE uid=? ORDER BY seq DESC LIMIT 1',uid);
   ensure(next,404,'没有可以重做的作品');
   // Reuse the original ID, preserving the draw order relative to other authors.
   const restored=room.one('UPDATE art SET content=?,changed=? WHERE id=? AND uid=? AND content IS NULL RETURNING id,changed,content',next.content,rev,next.id,uid);
   ensure(restored,409,'该作品无法重做');
   room.run('DELETE FROM art_redo WHERE id=? AND uid=?',next.id,uid);
   return restored;
  }
  ensure(room.sql.databaseSize<830000000,507,'涂鸦存储空间不足');
  const added=room.one('INSERT INTO art(uid,content,created,changed) VALUES(?,?,?,?) RETURNING id,changed,content',uid,JSON.stringify(data),Date.now(),rev);
  if(photo){
   room.run('INSERT OR IGNORE INTO art_images(key,data) VALUES(?,?)',key,photo);
   room.run('INSERT INTO art_photos(id,key) VALUES(?,?)',added.id,key);
  }
  clearRedo(room,uid);
  return added;
 });
 const item=visible(row);
 room.broadcast({t:'art',item});
 return json({item},path==='/art'?201:200,user||browser.known?{}:browser.header);
}

export async function chat(room,{path,method,req,url,user,guestId,browser,admin}){
 const mod=path.startsWith('/admin/');
 if(mod)admin(user);
 if(method==='GET'&&(path==='/chat'||path==='/admin/chat')){
  const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
  ensure(Number.isSafeInteger(before)&&before>0,400,'分页错误');
  const columns=mod?'id,uid,nickname AS name,message,created':'id,nickname AS name,message,created';
  const rows=room.run('SELECT '+columns+' FROM public_chat WHERE id<? ORDER BY id DESC LIMIT 41',before).toArray();
  return json({items:rows.slice(0,40),more:rows.length>40});
 }
 if(path==='/chat'&&method==='POST'){
  ensure(req.headers.get('content-type')?.split(';')[0].trim()==='application/json',415,'请选择 JSON 格式');
  const uid=user?.id||await guestId(),nickname=user?.label||'访客'+uid.slice(-6).toUpperCase();
  const data=await req.json().catch(()=>null);
  ensure(typeof data?.message==='string'&&data.message.trim(),400,'请输入消息');
  const item=room.one('INSERT INTO public_chat(uid,nickname,message,created) VALUES(?,?,?,?) RETURNING id,nickname AS name,message,created',uid,nickname,data.message,Date.now());
  room.broadcast({t:'chat',item});
  return json({item},201,user||browser.known?{}:browser.header);
 }
 const remove=/^\/admin\/chat\/(\d{1,15})$/.exec(path);
 if(remove&&method==='DELETE'){
  const id=Number(remove[1]);
  ensure(room.one('DELETE FROM public_chat WHERE id=? RETURNING id',id),404,'消息已删除');
  room.broadcast({t:'chat',item:{id,removed:true}});
  return json({ok:true});
 }
 ensure(false,405,'操作不支持');
}
