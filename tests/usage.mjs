import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {Usage,LEASE} from '../server/usage.mjs';
const T=Date.parse('2026-12-27T15:59:30Z');
const A='1'.repeat(24),B='2'.repeat(24);
const args=o=>new URLSearchParams(o);
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE users(id TEXT PRIMARY KEY,canonical TEXT,label TEXT,role INTEGER,created INTEGER,proof TEXT)');
 const db={
  run(q,...p){const st=sql.prepare(q);if(st.columns().length)return {toArray:()=>st.all(...p)};return st.run(...p)},
  one(q,...p){return sql.prepare(q).get(...p)},
  ctx:{storage:{transactionSync(fn){sql.exec('BEGIN');try{fn();sql.exec('COMMIT')}catch(e){sql.exec('ROLLBACK');throw e}}}}
 };
 const add=(name,ts,id='account')=>db.run('INSERT INTO users VALUES(?,?,?,?,?,?)',id,name.toLowerCase(),name,0,ts,'must-not-be-returned');
 add('有光Aa',T-86400000);
 const stats=new Usage(db,T);
 const play=(offset,seq,visible=true,tab=A,vid='v1',uid='account')=>stats.pulse(vid,uid,{tab,seq,visible},T+offset);
 return {stats,db,add,play,read:t=>stats.summary(args(),T+t),people:t=>stats.users(args(),T+t)};
}
test('既有账号保留注册时间，先前未记录的登录时间留空，查询仅投影必要信息',()=>{
 const {people,stats}=fixture();
 const r=people(0);
 assert.equal(r.total,1);assert.equal(r.today,0);
 assert.equal(r.items[0].lastLogin,null);assert.equal(r.items[0].created,T-86400000);
 assert.deepEqual(Object.keys(r.items[0]).sort(),['admin','created','duration','lastLogin','lastOnline','name','online']);
 stats.login('account',T+10);assert.equal(people(50).items[0].lastLogin,T+10);
 assert.equal(people(50).items[0].duration,0);
 assert.equal(people(50).items[0].lastOnline,null);
});
test('同一浏览器的访客、登录、两个标签页只计一次，重叠时长取并集',()=>{
 const {play,read,people}=fixture();
 play(0,1,true,A,'v1',null);play(1000,2);play(3500,1,true,B);
 play(10000,3,false);assert.equal(people(12000).items[0].duration,11000);
 play(16000,2,false,B);
 assert.equal(people(18000).items[0].duration,15000);
 const report=read(18000);
 assert.equal(report.online,0);assert.equal(report.visitors,1);assert.equal(report.today,1);assert.equal(report.peak,1);
 play(23000,4);assert.equal(people(26000).items[0].duration,18000);
});
test('跨午夜按北京时间分日，重启后总访客不重复，两个浏览器共享一个账号不叠加时长',()=>{
 const {db,play,read,people}=fixture();
 play(0,1);play(13000,1,true,B,'v2');
 const day2=read(30005);
 assert.equal(day2.visitors,2);assert.equal(day2.today,2);
 assert.equal(day2.trend[4].visitors,null);
 assert.equal(day2.trend[5].visitors,2);assert.equal(day2.trend[6].peak,2);
 assert.equal(day2.members,1);assert.equal(day2.peakAt,T+13000);
 play(40000,2);play(46000,2,false,B,'v2');play(57000,3,false);
 assert.equal(people(61000).items[0].duration,57000);
 const fresh=new Usage(db,T+70000),again=fresh.summary(args({days:30}),T+70000);
 assert.equal(again.since,T);assert.equal(again.visitors,2);assert.equal(again.peak,2);
 assert.equal(again.trend.length,30);assert.equal(again.trend.at(-1).visitors,2);
 const later=fresh.summary(args({days:90}),T+2*86400000);
 assert.equal(later.today,0);assert.equal(later.trend.at(-1).visitors,0);
});
test('乱序上报不覆盖新状态，丢失离线信号后停止计时，间隔不补算',()=>{
 const {play,read,people,stats,db}=fixture();
 play(0,1);play(2000,3);play(3000,2,false);
 assert.equal(read(3500).online,1);
 play(40000,4);
 assert.equal(read(40000+LEASE).online,0);
 assert.equal(people(40000+LEASE).items[0].duration,40000);
 play(160000,5);play(167000,6,false);play(170000,5);
 assert.equal(read(171000).online,0);assert.equal(people(171000).items[0].duration,47000);
 stats.sweep(T+400000);assert.equal(db.one('SELECT COUNT(*) AS n FROM usage_tabs').n,0);
});
test('昵称检索、分页、排序、参数边界',()=>{
 const {stats,add,play}=fixture();
 for(let i=0;i<42;i++)add('学生'+i,T+i,'s'+i);
 play(0,1);const search=o=>stats.users(args(o),T+20000);
 assert.equal(search({q:'Ａａ'}).matched,1);
 assert.equal(search({q:'_'}).matched,0);
 assert.equal(search({page:10}).items.length,3);
 assert.equal(search({sort:'created'}).items[0].name,'学生41');
 for(const sort of ['online','duration'])assert.equal(search({sort}).items[0].name,'有光Aa');
 for(const opts of [{page:'x'},{page:0},{sort:'__proto__'},{sort:'random'}])assert.throws(()=>search(opts));
 assert.throws(()=>stats.summary(args({days:200})));
 assert.throws(()=>stats.pulse('v','account',{seq:1,visible:'yes',tab:A},T));
});
test('最近在线来自校园可见心跳和离开事件，后台登录、过期的迟到隐藏事件不改变记录',()=>{
 const {stats,play,people,add,db}=fixture();
 stats.login('account',T-1000);
 play(0,1);play(30000,2);
 const current=people(34000).items[0];
 assert.equal(current.lastOnline,T+30000);
 assert.equal(current.lastLogin,T-1000);
 assert.equal(current.duration,34000);
 play(38000,3,false);
 stats.login('account',T+45000);
 assert.equal(people(50000).items[0].lastOnline,T+38000);
 play(55000,4);play(55000+LEASE+3000,5,false);
 const offline=people(55000+LEASE+4000).items[0];
 assert.equal(offline.lastOnline,T+55000);
 assert.equal(offline.duration,38000);
 stats.sweep(T+500000);
 add('只登录',T+125000,'only');stats.login('only',T+225000);
 add('后来上线',T-3600000,'active');
 play(240000,1,true,B,'v2','active');
 const page=new Usage(db,T+520000).users(args({sort:'seen'}),T+520000);
 assert.deepEqual(page.items.map(r=>r.lastOnline),[T+240000,T+55000,null]);
 assert.deepEqual(page.items.map(r=>r.name),['后来上线','有光Aa','只登录']);
});
