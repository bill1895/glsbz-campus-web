// All times are server timestamps in milliseconds. Day numbers follow UTC+8.
import {DAY,ensure} from './security.mjs';
const OFFSET=8*3600000;
const dayOf=now=>Math.floor((now+OFFSET)/DAY);
const startOf=day=>day*DAY-OFFSET;
export const LEASE=95000;
const schema=[
 'CREATE TABLE IF NOT EXISTS usage_meta (id INTEGER PRIMARY KEY, since INTEGER NOT NULL, visitors INTEGER NOT NULL DEFAULT 0, peak INTEGER NOT NULL DEFAULT 0, peakAt INTEGER)',
 'CREATE TABLE IF NOT EXISTS usage_days (day INTEGER PRIMARY KEY, visitors INTEGER NOT NULL DEFAULT 0, peak INTEGER NOT NULL DEFAULT 0)',
 // A separate HMAC of the visitor cookie. No IPs, account IDs, or browsing history in this table.
 'CREATE TABLE IF NOT EXISTS usage_visitors (vid TEXT PRIMARY KEY, day INTEGER NOT NULL) WITHOUT ROWID',
 'CREATE TABLE IF NOT EXISTS usage_members (uid TEXT PRIMARY KEY, lastLogin INTEGER, elapsed INTEGER NOT NULL DEFAULT 0, settled INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID',
 // Closed tabs are kept briefly to reject late, out-of-order keepalives.
 'CREATE TABLE IF NOT EXISTS usage_tabs (vid TEXT NOT NULL, tab TEXT NOT NULL, seq INTEGER NOT NULL, uid TEXT, seen INTEGER NOT NULL, visible INTEGER NOT NULL, PRIMARY KEY(vid,tab)) WITHOUT ROWID',
 'CREATE INDEX IF NOT EXISTS usage_expiry ON usage_tabs(seen)',
 'CREATE INDEX IF NOT EXISTS usage_online ON usage_tabs(uid,visible,seen)',
 'CREATE INDEX IF NOT EXISTS registration_time ON users(created)'
];
export class Usage {
 constructor(db,now=Date.now()){
  this.db=db;
  for(const sql of schema)db.run(sql);
  db.run('INSERT OR IGNORE INTO usage_meta(id,since) VALUES (1,?)',now);
 }
 login(uid,now){
  this.db.run('INSERT INTO usage_members(uid,lastLogin) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET lastLogin=MAX(COALESCE(lastLogin,0),excluded.lastLogin)',uid,now);
 }
 sweep(now){this.db.run('DELETE FROM usage_tabs WHERE seen<?',now-2*LEASE)}
 // Bill the union of overlapping foreground intervals. Never extend an expired
 // interval through a lost connection, or charge separately for multiple tabs.
 settle(uid,now){
  if(!uid)return;
  const last=this.db.one('SELECT MAX(seen) AS t FROM usage_tabs WHERE uid=? AND visible=1',uid).t;
  const origin=last!=null&&last>now-LEASE?last:now;
  this.db.run('INSERT INTO usage_members(uid,settled) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET elapsed=elapsed+MAX(0,excluded.settled-MAX(settled,?)),settled=MAX(settled,excluded.settled)',uid,now,origin);
 }
 live(now){
  return this.db.one('SELECT COUNT(DISTINCT vid) AS online,COUNT(DISTINCT uid) AS members FROM usage_tabs WHERE visible=1 AND seen>?',now-LEASE);
 }
 countDay(vid,day){
  const v=this.db.one('SELECT day FROM usage_visitors WHERE vid=?',vid);
  if(v&&v.day>=day)return false;
  if(!v)this.db.run('UPDATE usage_meta SET visitors=visitors+1 WHERE id=1');
  this.db.run('INSERT INTO usage_visitors(vid,day) VALUES(?,?) ON CONFLICT(vid) DO UPDATE SET day=excluded.day',vid,day);
  this.db.run('INSERT INTO usage_days(day,visitors) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET visitors=visitors+1',day);
  return true;
 }
 peak(day,now){
  const {online}=this.live(now);
  this.db.run('UPDATE usage_days SET peak=? WHERE day=? AND peak<?',online,day,online);
  this.db.run('UPDATE usage_meta SET peak=?,peakAt=? WHERE id=1 AND peak<?',online,now,online);
 }
 // Carry foreground browsers across the UTC+8 day boundary once. Replays
 // after object hibernation remain idempotent via usage_visitors.day.
 rollover(now){
  const day=dayOf(now);
  if(this.checkedDay===day)return;
  const start=startOf(day);
  if(now-start<LEASE){
   const tabs=this.db.run('SELECT DISTINCT vid FROM usage_tabs WHERE visible=1 AND seen>? AND seen<?',now-LEASE,start).toArray();
   if(tabs.length)this.db.ctx.storage.transactionSync(()=>{
    for(const {vid} of tabs)this.countDay(vid,day);
    this.peak(day,now);
   });
  }
  this.checkedDay=day;
 }
 pulse(vid,uid,{tab,seq,visible},now,limit){
  ensure(typeof tab==='string'&&/^[a-f0-9]{24}$/.test(tab)&&Number.isSafeInteger(seq)&&seq>=1&&typeof visible==='boolean',400,'访问状态有误');
  const db=this.db;
  const prev=db.one('SELECT seq,uid,seen,visible FROM usage_tabs WHERE vid=? AND tab=?',vid,tab);
  if(prev&&prev.seq>=seq)return;
  if(!prev)limit?.();
  const running=!!prev?.visible&&prev.seen>now-LEASE;
  if(visible&&running&&seq===prev.seq+1&&prev.uid===uid&&now-prev.seen<5000&&dayOf(prev.seen)===dayOf(now))return;
  this.rollover(now);
  db.ctx.storage.transactionSync(()=>{
   const day=dayOf(now);
   // A delayed hide after expiry is not evidence that the player is still
   // present. A returning visible tab starts a fresh interval at this pulse.
   if(running)this.settle(prev.uid,now);
   if(visible&&(!running||uid!==prev.uid))this.settle(uid,now);
   // Keep daily totals accurate when a player stays through midnight.
   const newDay=(visible||running)&&this.countDay(vid,day);
   if(newDay&&running)this.peak(day,now);
   db.run('INSERT INTO usage_tabs(vid,tab,seq,uid,seen,visible) VALUES(?,?,?,?,?,?) ON CONFLICT(vid,tab) DO UPDATE SET seq=excluded.seq,uid=excluded.uid,seen=excluded.seen,visible=excluded.visible',vid,tab,seq,visible?uid:null,now,visible?1:0);
   if(visible&&!running)this.peak(day,now);
  });
 }
 summary(params,now=Date.now()){
  const days=Number(params.get('days')||7);
  ensure([7,30,90].includes(days),400,'统计区间有误');
  this.rollover(now);
  const meta=this.db.one('SELECT since,visitors,peak,peakAt FROM usage_meta WHERE id=1');
  const today=dayOf(now),first=today-days+1;
  const rows=this.db.run('SELECT day,visitors,peak FROM usage_days WHERE day BETWEEN ? AND ? ORDER BY day',first,today).toArray();
  const byDay=new Map(rows.map(r=>[r.day,r]));
  const trend=Array.from({length:days},(_,i)=>{
   const day=first+i,value=byDay.get(day),empty=day<dayOf(meta.since)?null:0;
   return {date:startOf(day),visitors:value?.visitors??empty,peak:value?.peak??empty};
  });
  return {...meta,...this.live(now),today:trend[days-1].visitors,now,trend};
 }
 users(params,now=Date.now()){
  const sort=params.get('sort')||'created',page=Number(params.get('page')||1);
  const q=(params.get('q')||'').normalize('NFKC').trim().toLowerCase();
  const orders={created:'u.created DESC',login:'a.lastLogin DESC',seen:'lastOnline DESC',duration:'duration DESC',online:'online DESC,lastOnline DESC'};
  ensure(Object.hasOwn(orders,sort)&&Number.isSafeInteger(page)&&page>=1&&page<=1000000&&q.length<=40,400,'查询条件有误');
  const db=this.db,size=20;
  const summary=db.one('SELECT COUNT(*) AS total,COUNT(CASE WHEN created>=? THEN 1 END) AS today FROM users',startOf(dayOf(now)));
  const matched=q?db.one('SELECT COUNT(*) AS n FROM users WHERE instr(canonical,?)>0',q).n:summary.total;
  const pages=Math.max(1,Math.ceil(matched/size)),current=Math.min(page,pages);
  const items=db.run(`WITH live AS (
    SELECT uid,MAX(seen) AS t FROM usage_tabs WHERE visible=1 AND uid IS NOT NULL AND seen>? GROUP BY uid
   )
   SELECT u.label AS name,u.created,u.role AS admin,a.lastLogin,(live.t IS NOT NULL) AS online,
      NULLIF(MAX(COALESCE(a.settled,0),COALESCE(live.t,0)),0) AS lastOnline,
      COALESCE(a.elapsed,0)+CASE WHEN live.t IS NULL THEN 0 ELSE MAX(0,?-MAX(COALESCE(a.settled,0),live.t)) END AS duration
   FROM users u LEFT JOIN usage_members a ON a.uid=u.id LEFT JOIN live ON live.uid=u.id
   WHERE instr(u.canonical,?)>0
   ORDER BY ${orders[sort]},u.created DESC,u.id ASC LIMIT ? OFFSET ?`,now-LEASE,now,q,size,(current-1)*size).toArray();
  return {...summary,now,since:db.one('SELECT since FROM usage_meta WHERE id=1').since,online:this.live(now).members,matched,page:current,pages,items};
 }
}