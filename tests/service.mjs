// A disposable local Worker and database keep integration tests away from real accounts.
import {readFile} from 'node:fs/promises';
import {randomBytes,pbkdf2Sync,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {Miniflare} from 'miniflare';
import WS from 'ws';
import sharp from 'sharp';

const config = JSON.parse(await readFile('wrangler.jsonc','utf8'));
const worker = await build({entryPoints:[config.main],bundle:true,format:'esm',target:'es2022',
  write:false,external:['cloudflare:workers']});
const claim = randomBytes(32).toString('hex');
const runtime = new Miniflare({
  host:'127.0.0.1', port:0, enableDevRegistry:false, logRequests:false,
  workers:[{config:{
    name:'campus-test', compatibilityDate:config.compatibility_date,
    manifest:{mainModule:'worker.mjs',modulesRoot:process.cwd(),
      modules:{'worker.mjs':{type:'esm',contents:worker.outputFiles[0].text}}},
    env:{
      SITE_SECRET:{type:'text',value:randomBytes(32).toString('hex')},
      OWNER_HASH:{type:'text',value:createHash('sha256').update(claim).digest('hex')},
      CAMPUS:{type:'durable-object',worker:'campus-test',exportName:'Campus'},
    },
    exports:{Campus:{type:'durable-object',storage:'sqlite'}},
  }}],
});
try {
  const local = await runtime.ready;
  await verify(local.origin);
} finally {
  await runtime.dispose();
}

async function verify(base) {
  const origin=base,nick='校友'+randomBytes(4).toString('hex');
  function account(){
   const u={cookie:''};
   u.send=async(path,data,method,code=200,custom={})=>{
     const multi=data instanceof FormData;
     const r=await fetch(base+'/api'+path,{method:method||(data?'POST':'GET'),headers:{origin,cookie:u.cookie,...(data&&!multi?{'Content-Type':'application/json'}:{}),...custom},body:data?(multi?data:JSON.stringify(data)):undefined});
     if(r.headers.get('set-cookie'))u.cookie=r.headers.get('set-cookie').split(';')[0];
     if(r.headers.get('content-type')?.includes('image/')){assert.equal(r.status,code);return r.arrayBuffer()}
     const text=await r.text();
     assert.equal(r.status,code,path+' '+text.slice(0,100));
     return JSON.parse(text);
   };
   u.proof=async(name,password)=>{
    const {salt,iterations}=await u.send('/salt',{name});
    return {name,proof:pbkdf2Sync(password,Buffer.from(salt,'hex'),iterations,32,'sha256').toString('hex')};
   };
   u.ws=async()=>{
    const socket=new WS(base.replace('http:', 'ws:')+'/api/live',{headers:{origin,cookie:u.cookie}});
    const log=[];socket.on('message',raw=>log.push(JSON.parse(raw)));
    const wait=async (predicate)=>{for(let i=0;i<80;i++){const item=log.find(predicate);if(item)return item;await new Promise(resolve=>setTimeout(resolve,35))}throw Error('event missing '+JSON.stringify(log).slice(0,160))};
    await wait(m=>m.t==='hello');return {socket,log,wait};
   };return u;
  }
  const guest=account(),a=account(),b=account();
  await guest.send('/admin/feedback',null,'GET',401);
  await guest.send('/register',{name:'abc'},'POST',403,{origin:'https://invalid.example'});
  const savedGuest=await guest.send('/session');
  assert(!savedGuest.user&&/^访客[0-9A-F]{6}$/.test(savedGuest.guest));
  const g2=account();g2.cookie=guest.cookie;
  assert.equal((await g2.send('/session')).guest,savedGuest.guest);
  const g3=account();assert.notEqual((await g3.send('/session')).guest,savedGuest.guest);
  const gSocket=await g2.ws();assert.equal(gSocket.log[0].self.name,savedGuest.guest);assert(!gSocket.log[0].self.member);gSocket.socket.close();
  await guest.send('/feedback',{},'POST',415);
  await guest.send('/admin/notices',{title:'测试',content:'测试'},'POST',401);
  const owner='本地校友'+randomBytes(3).toString('hex');
  let identity=await a.proof(owner,'mock-local-2027'),other=await b.proof(nick+'2','mock-secure-credential');
  let existing=false;try{assert(!(await a.send('/register',identity)).user.admin)}catch(e){if(!String(e).includes('昵称已使用'))throw e;existing=true;await a.send('/login',identity)}
  assert((await a.send('/session')).user.name===owner);
  await b.send('/register',identity,'POST',409);
  await b.send('/register',other);
  console.log('registration, cookie and origin checks passed');
  const admin=existing&&(await a.send('/session')).user.admin?await a.send('/session'):await a.send('/admin/claim',{code:claim},'POST',200).catch(async e=>{
   if(!String(e).includes('本站已设置站长'))throw e;
   return null
  });
  if(admin)assert.equal(admin.user.admin,true);
  await b.send('/admin/claim',{code:randomBytes(32).toString('hex')},'POST',403);
  await b.send('/admin/feedback',null,'GET',403);
  const bad=new FormData();bad.set('message','故意上传文本');bad.set('category','建模');bad.set('image',new Blob(['<script>bad</script>'],{type:'image/jpeg'}),'bad.jpg');
  await b.send('/feedback',bad,'POST',415);
  if(admin){
   const fd=new FormData();fd.set('message','校门左侧的铭牌');fd.set('category','建模');fd.set('pose','[3,45,0,1,0,842]');
   const img=await sharp({create:{width:350,height:210,channels:3,background:'#194a47'}}).jpeg().toBuffer();
   fd.set('image',new Blob([img],{type:'image/jpeg'}),'ok.jpg');
   const anon=await guest.send('/feedback',fd,'POST',201);
   const rec=(await a.send('/admin/feedback')).items.find(x=>x.id===anon.id);
   assert(rec.guest&&rec.author===savedGuest.guest&&rec.pose==='[3,45,0,1,0]');
   await guest.send('/admin/feedback/'+anon.id+'/image',null,'GET',401);
   if(fd.has('image'))assert((await a.send('/admin/feedback/'+anon.id+'/image')).byteLength>50);
   await a.send('/admin/feedback/'+anon.id,null,'DELETE');
   await b.send('/admin/notices',{title:'测试',content:'测试'},'POST',403);
   const post=await a.send('/admin/notices',{title:'仅本地公告',content:'纸飞机<测试>'},'POST',201);
   const ann='/admin/notices/'+post.id;
   assert((await guest.send('/notices')).items.some(n=>n.id===post.id&&n.content==='纸飞机<测试>'));
   await a.send(ann,{title:'调整',content:'已更新'},'PATCH');
   assert.equal((await guest.send('/notices')).items[0].title,'调整');
   await a.send(ann,null,'DELETE');
   assert(!(await guest.send('/notices')).items.some(n=>n.id===post.id));
   console.log('Persistent guest, anonymous feedback with photo, notice CRUD and access checks passed');
   const t=await b.send('/feedback',fd,'POST',201);const target='/admin/feedback/'+t.id;
   assert.equal((await a.send('/admin/feedback')).items[0].id,t.id);
   if(fd.has('image'))assert((await a.send(target+'/image')).byteLength>50);
   await b.send(target+'/image',null,'GET',403);await b.send(target,{status:'已完成'},'PATCH',403);
   await a.send(target,{status:'处理中'},'PATCH');assert.equal((await a.send('/admin/feedback?status=处理中')).items[0].status,'处理中');
   await a.send(target,null,'DELETE');await a.send(target+'/image',null,'GET',404);console.log('feedback private photo, queue, status and deletion passed');
  }
  const aa=await a.ws(),bb=await b.ws();
  assert(bb.log[0].peers.length>=1);
  const pose=[1,2,3,1,0,3];
  bb.socket.send(JSON.stringify(pose));
  const move=await aa.wait(t=>t.t==='move');assert.deepEqual(move.pose,pose);assert.equal(move.id,bb.log[0].self.id);
  await b.send('/logout',{});await aa.wait(t=>t.t==='leave');aa.socket.close();bb.socket.close();
  await b.send('/login',{...other,proof:'1'.repeat(64)},'POST',401);
  await b.send('/login',other);
  assert.equal((await b.send('/session')).user.name,nick+'2');console.log('two sockets, logout, wrong password and re-login passed');
  for(const path of ['/admin/stats','/admin/users']){
   await guest.send(path,null,'GET',401);
   await b.send(path,null,'GET',403);
  }
  await a.send('/admin/users?sort=__proto__',null,'GET',400);
  await a.send('/admin/stats?days=31',null,'GET',400);
  await guest.send('/visit',{visible:true,tab:'bad',seq:1},'POST',400);
  await guest.send('/visit',{visible:true,tab:'1'.repeat(24),seq:1},'POST',403,{origin:'https://invalid.example'});
  console.log('Owner-only metrics, input and origin checks passed');
}
