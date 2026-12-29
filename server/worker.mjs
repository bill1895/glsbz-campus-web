import {release} from './release.mjs';
import {artwork,artSchema,artVersion,chat} from './art.mjs';
import {Usage} from './usage.mjs';
import {DurableObject} from 'cloudflare:workers';
import {DAY,Problem,ensure,rand,hash,keyOf,mac,checkMac,json,fail,responseHeaders,security,sessionCookie,visitorCookie,username,body,parseFeedback} from './security.mjs';

const schema = [
 ...artSchema,
 'CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, canonical TEXT UNIQUE NOT NULL, label TEXT NOT NULL, proof TEXT NOT NULL, role INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)',
 'CREATE UNIQUE INDEX IF NOT EXISTS sole_owner ON users(role) WHERE role=1',
 'CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS expiry ON sessions(expires)',
 'CREATE INDEX IF NOT EXISTS user_sessions ON sessions(uid)',
 'CREATE TABLE IF NOT EXISTS limits(k TEXT PRIMARY KEY, n INTEGER NOT NULL, until_ms INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS until_index ON limits(until_ms)',
 'CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, category TEXT NOT NULL, message TEXT NOT NULL, pose TEXT, bytes INTEGER DEFAULT 0, status TEXT NOT NULL, created INTEGER NOT NULL)',
 'CREATE INDEX IF NOT EXISTS tickets_recent ON tickets(status,id)',
 'CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS photos(id INTEGER PRIMARY KEY, data BLOB NOT NULL)'
];
const STATUSES=['待查看','处理中','已完成'];
const dev=/^(localhost|127\.0\.0\.1|\[::1\])$/;
function profile(user){return user?{id:user.id,name:user.label,admin:!!user.role}:null}
const guestLabel=uid=>'访客'+uid.slice(-6).toUpperCase();
function requireUser(u){ensure(u,401,'请先登录')}
function requireAdmin(u){requireUser(u);ensure(u.role===1,403,'仅站长可访问')}

export default {
 async fetch(req,env) {
  try{
   const url=new URL(req.url);
   // Redirect HTML entry points before loading an account form or opening a WebSocket.
   if(url.hostname===env.PUBLIC_HOST&&url.protocol==='http:'&&(req.method==='GET'||req.method==='HEAD')){
    url.protocol='https:';url.port='';return Response.redirect(url.toString(),308);
   }
   if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req);
   security(req,env.PUBLIC_HOST);
   if(url.pathname==='/api/health')return json({ok:true,version:'1.2.1',release});
   ensure(env.SITE_SECRET?.length>=48,503,'校园服务尚未设置');
   const room=env.CAMPUS.get(env.CAMPUS.idFromName(dev.test(url.hostname)?'campus-local-v1':'campus-v1'));
   // Never trust client-supplied identity. Forward only original request & platform source IP.
   const h=new Headers(req.headers);h.set('X-Client',dev.test(url.hostname)?'local':req.headers.get('CF-Connecting-IP')||'unknown');
   return await room.fetch(new Request(req,{headers:h}));
  }catch(e){return fail(e)}
 }
};

export class Campus extends DurableObject {
 constructor(ctx,env){
  super(ctx,env);this.sql=ctx.storage.sql;this.key=keyOf(env.SITE_SECRET);
  for(const statement of schema)this.sql.exec(statement);
  this.usage=new Usage(this);
  this.peers=new Map();this.nextSweep=0;
  for(const s of ctx.getWebSockets()){const p=s.deserializeAttachment();if(p)this.peers.set(s,p)}
  ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  if(this.peers.size)this.broadcast({t:'release',release});
 }
 one(q,...params){return this.sql.exec(q,...params).toArray()[0]}
 run(q,...params){return this.sql.exec(q,...params)}
 limit(k,n,span){
  const now=Date.now();
  const res=this.one('INSERT INTO limits(k,n,until_ms) VALUES(?,1,?) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN until_ms<=? THEN 1 ELSE n+1 END, until_ms=CASE WHEN until_ms<=? THEN excluded.until_ms ELSE until_ms END RETURNING n',k,now+span,now,now);
  ensure(res.n<=n,429,'操作较频繁，请稍后再试');
 }
 noticeStamp(){return this.one('SELECT COALESCE(MAX(updated),0) AS stamp FROM notices').stamp}
 async fetch(req){try{return await this.request(req)}catch(e){return fail(e)}}
 async request(req){
  const url=new URL(req.url),path=url.pathname.slice(4),method=req.method,now=Date.now();
  if(now>this.nextSweep){
   this.nextSweep=now+180000;
   this.usage.sweep(now);
   this.run('DELETE FROM sessions WHERE expires<=?',now);
   this.run('DELETE FROM limits WHERE until_ms<=?',now);
  }
  const raw=sessionCookie(req).value;
  const token=/^[a-f0-9]{64}$/.test(raw)?await hash(raw):'';
  const user=token?this.one('SELECT u.id,u.label,u.role,s.expires FROM sessions s JOIN users u ON s.uid=u.id WHERE s.token=? AND s.expires>?',token,Date.now()):null;
  const ip=async()=> (await mac(this.key,'net:'+req.headers.get('X-Client'))).slice(0,28);
  const browser=visitorCookie(req);
  const guestId=async()=>'v:'+ (await mac(this.key,'guest1:'+browser.value)).slice(0,32);
  if(/^\/(?:admin\/)?chat(?:\/|$)/.test(path)){
   return chat(this,{path,method,req,url,user,guestId,browser,ip,admin:requireAdmin});
  }
  if(/^\/(?:admin\/)?art(?:\/|$)/.test(path)){
   return artwork(this,{path,method,req,url,user,guestId,browser,ip,admin:requireAdmin});
  }
  if(path==='/visit'&&method==='POST'){
   const pulse=await body(req);
   if(!browser.known)return json({retry:true},200,browser.header);
   const [vid,source]=await Promise.all([mac(this.key,'count1:'+browser.value),ip()]);
   this.usage.pulse(vid.slice(0,32),user?.id||null,pulse,Date.now(),()=>this.limit('arrival:'+source,480,60000));
   return json({ok:true});
  }
  if((path==='/admin/users'||path==='/admin/stats')&&method==='GET'){
   requireAdmin(user);
   return json(path==='/admin/users'?this.usage.users(url.searchParams):this.usage.summary(url.searchParams));
  }
  if(path==='/session'&&method==='GET'){
   const info={user:profile(user),online:this.peers.size,noticeStamp:this.noticeStamp()};
   if(!user)return json({...info,guest:guestLabel(await guestId())},200,browser.header);
   if(!user.role&&user.expires<now+7*DAY){
    this.run('UPDATE sessions SET expires=? WHERE token=? AND uid=?',now+14*DAY,token,user.id);
    return json(info,200,sessionCookie(req,raw).header);
   }
   return json(info);
  }
  if(path==='/notices'&&method==='GET'){
   const items=this.run('SELECT id,title,content,created,updated FROM notices ORDER BY updated DESC,id DESC LIMIT 60').toArray();
   return json({items,stamp:items[0]?.updated||0});
  }
  const board=/^\/admin\/notices(?:\/(\d{1,12}))?$/.exec(path);
  if(board){
   requireAdmin(user);
   const id=Number(board[1]||0);
   let row;
   if(method==='DELETE'&&id){
    row=this.one('DELETE FROM notices WHERE id=? RETURNING id',id);
   }else if((method==='POST'&&!id)||(method==='PATCH'&&id)){
    const input=await body(req);
    const title=typeof input.title==='string'?input.title.trim():'';
    const content=typeof input.content==='string'?input.content.trim():'';
    ensure(title.length>=1&&title.length<=60&&content.length>=1&&content.length<=1800,400,'请填写公告标题和正文，标题最多 60 字，正文最多 1800 字');
    const stamp=Math.max(Date.now(),this.noticeStamp()+1);
    if(id)row=this.one('UPDATE notices SET title=?,content=?,updated=? WHERE id=? RETURNING id',title,content,stamp,id);
    else {
     ensure(this.one('SELECT COUNT(*) AS n FROM notices').n<60,409,'公告栏已满，请先删除旧公告');
     row=this.one('INSERT INTO notices(title,content,created,updated) VALUES(?,?,?,?) RETURNING id',title,content,stamp,stamp);
    }
   }else throw new Problem(405,'操作不支持');
   ensure(row,404,'这条公告已删除');
   const stamp=this.noticeStamp();
   this.broadcast({t:'notices',stamp});
   return json({id:row.id,stamp},method==='POST'?201:200);
  }
  if(path==='/live'&&method==='GET'){
   ensure(req.headers.get('Upgrade')?.toLowerCase()==='websocket',426,'请使用实时连接');
   const source=await ip();
   return this.join(user,token,source,user?null:await guestId());
  }
  if(path==='/logout'&&method==='POST'){
   if(token){this.run('DELETE FROM sessions WHERE token=?',token);for(const [s,p] of this.peers)if(p.session===token)this.drop(s,4001,'用户退出')}
   return json({ok:true},200,sessionCookie(req).header);
  }
  if(path==='/salt'&&method==='POST'){
   const {canonical}=username((await body(req)).name);
   this.limit('salt:'+await ip(),90,60000);
   return json({salt:await mac(this.key,'kdf1:'+canonical),iterations:600000});
  }
  if((path==='/register'||path==='/login')&&method==='POST'){
   const {name,proof}=await body(req),{canonical,label}=username(name),source=await ip();
   ensure(typeof proof==='string'&&/^[a-f0-9]{64}$/.test(proof),400,'口令格式错误');
   this.limit('auth:'+source,40,600000);
   this.limit('auth:'+source+':'+canonical,12,300000);
   let row=this.one('SELECT id,label,proof,role FROM users WHERE canonical=?',canonical);
   const plain='proof1:'+canonical+':'+proof;
   const newToken=rand(),digest=await hash(newToken);
   if(path==='/register'){
    this.limit('new:'+source,12,3600000);
    const verifier=await mac(this.key,plain);
    row=this.one('INSERT OR IGNORE INTO users(id,canonical,label,proof,created) VALUES(?,?,?,?,?) RETURNING id,label,role',rand(12),canonical,label,verifier,now);
    ensure(row,409,'昵称已使用，请换一个或直接登录');
   }else{
    const ok=await checkMac(this.key,row?.proof||'0'.repeat(64),plain);
    ensure(row&&ok,401,'昵称或密码不正确');
   }
   if(token){this.run('DELETE FROM sessions WHERE token=?',token);for(const[s,p]of this.peers)if(p.session===token)this.drop(s,4001,'更换账号')}
   this.run('INSERT INTO sessions(token,uid,expires) VALUES(?,?,?)',digest,row.id,now+14*DAY);
   this.usage.login(row.id,Date.now());
   return json({user:profile(row)},200,sessionCookie(req,newToken).header);
  }
  if(path==='/admin/claim'&&method==='POST'){
   requireUser(user);this.limit('claim:'+await ip(),6,15*60000);
   const {code}=await body(req);
   ensure(typeof code==='string'&&code.length>=40&&code.length<=128&&this.env.OWNER_HASH&&await hash(code)===this.env.OWNER_HASH,403,'开通凭证无效');
   const promoted=this.one('UPDATE users SET role=1 WHERE id=? AND NOT EXISTS (SELECT 1 FROM users WHERE role=1) RETURNING id,label,role',user.id);
   ensure(promoted,409,'本站已设置站长，请使用站长账号登录');
   return json({user:profile(promoted)});
  }
  if(path==='/feedback'&&method==='POST'){
   const uid=user?.id||await guestId(),source=await ip();
   this.limit('tickets:'+uid,8,3600000);this.limit('image-day:'+source,48,DAY);
   if(!user)this.limit('visitor-post:'+source,24,3600000);
   const f=await parseFeedback(req);
   ensure(this.sql.databaseSize<830000000,507,'反馈箱存储空间不足，请联系站长');
   const ticket=this.ctx.storage.transactionSync(()=>{
    const r=this.one("INSERT INTO tickets(uid,category,message,pose,bytes,status,created) VALUES(?,?,?,?,?,'待查看',?) RETURNING id",uid,f.category,f.message,f.pose,f.photo?.byteLength||0,now);
    if(f.photo)this.run('INSERT INTO photos VALUES(?,?)',r.id,f.photo);
    return r;
   });
   return json({id:ticket.id},201,user?{}:browser.header);
  }
  if(path==='/admin/feedback'&&method==='GET'){
   requireAdmin(user);
   const cursor=Number(url.searchParams.get('before'))||Number.MAX_SAFE_INTEGER;
   const status=url.searchParams.get('status')||'',category=url.searchParams.get('category')||'';
   ensure(Number.isSafeInteger(cursor)&&cursor>0,400,'分页有误');
   const rows=this.run("SELECT t.id,t.category,t.message,t.status,t.pose,t.created,t.bytes,COALESCE(u.label,'访客'||UPPER(SUBSTR(t.uid,-6))) AS author, (u.id IS NULL) AS guest FROM tickets t LEFT JOIN users u ON u.id=t.uid WHERE t.id<? AND (?='' OR t.status=?) AND (?='' OR t.category=?) ORDER BY t.id DESC LIMIT 26",cursor,status,status,category,category).toArray();
   const counts=this.run('SELECT status,COUNT(*) AS count FROM tickets GROUP BY status').toArray();
   return json({items:rows.slice(0,25),more:rows.length>25,counts});
  }
  const match=/^\/admin\/feedback\/(\d{1,12})(\/image)?$/.exec(path);
  if(match){
   requireAdmin(user);const id=Number(match[1]);
   if(match[2]&&method==='GET'){
    const row=this.one('SELECT data FROM photos WHERE id=?',id);ensure(row,404,'没有这张图片');
    return new Response(row.data,{headers:{...responseHeaders,'Content-Type':'image/jpeg','Content-Disposition':'inline; filename="feedback-'+id+'.jpg"'}});
   }
   if(!match[2]&&method==='PATCH'){
    const {status}=await body(req);ensure(STATUSES.includes(status),400,'不支持的状态');
    ensure(this.one('UPDATE tickets SET status=? WHERE id=? RETURNING id',status,id),404,'反馈已删除');return json({ok:true});
   }
   if(!match[2]&&method==='DELETE'){
    this.ctx.storage.transactionSync(()=>{this.run('DELETE FROM photos WHERE id=?',id);this.run('DELETE FROM tickets WHERE id=?',id)});
    return json({ok:true});
   }
  }
  throw new Problem(404,'未找到此页面');
 }
 // Hibernatable room. Names, IDs and roles are assigned by the server. Public chat is stored separately. No movement history.
 avatar(p){return {id:p.id,name:p.name,color:p.color,pose:p.pose,member:p.member}}
 join(user,token,source,visitor){
  const active=[...this.peers.values()];
  ensure(active.length<56&&active.filter(p=>p.source===source).length<24,429,'当前校园已满，请稍后再进入');
  this.limit('join:'+source,80,60000);
  const [client,s]=Object.values(new WebSocketPair());
  const id=rand(8);
  const p={id,name:user?.label||guestLabel(visitor),member:!!user,session:user?token:'',source,expires:user?.expires||Date.now()+DAY,color:parseInt((user?.id||visitor).slice(-4),16)%6,pose:null,time:0,budget:0,start:0};
  this.ctx.acceptWebSocket(s);s.serializeAttachment(p);
  this.peers.set(s,p);
  s.send(JSON.stringify({t:'hello',release,artVersion:artVersion(this),noticeStamp:this.noticeStamp(),self:this.avatar(p),peers:active.map(z=>this.avatar(z)),count:this.peers.size}));
  this.broadcast({t:'join',player:this.avatar(p),count:this.peers.size},s);
  return new Response(null,{status:101,webSocket:client});
 }
 broadcast(msg,except){
  const data=JSON.stringify(msg);
  for(const s of this.peers.keys())if(s!==except)try{s.send(data)}catch{}
 }
 webSocketMessage(s,raw){
  const p=this.peers.get(s),now=Date.now();
  if(!p||p.expires<=now)return this.drop(s,4001,'会话过期');
  if(typeof raw!=='string'||raw.length>256)return this.drop(s,1008,'无效消息');
  if(now-p.start>=1000){p.start=now;p.budget=0}
  if(++p.budget>30)return this.drop(s,1008,'更新过快');
  if(now-p.time<54)return;
  let a;try{a=JSON.parse(raw)}catch{return this.drop(s,1008,'无效消息')}
  if(!Array.isArray(a)||a.length!==6||!a.every(Number.isFinite))return;
  const [x,y,h,yaw,pitch,flags]=a;
  if(x< -202||x>242||y< -81||y>524||h< -1||h>241||Math.abs(yaw)>6.3||Math.abs(pitch)>1.58||!Number.isInteger(flags)||flags<0||flags>15)return;
  p.pose=a;p.time=now;s.serializeAttachment(p);
  this.broadcast({t:'move',id:p.id,pose:a},s);
 }
 drop(s,code=1000,reason=''){
  const p=this.peers.get(s);if(!p)return;
  this.peers.delete(s);try{s.close(code,reason)}catch{}
  this.broadcast({t:'leave',id:p.id,count:this.peers.size});
 }
 webSocketClose(s){this.drop(s)}
 webSocketError(s){this.drop(s)}
}
