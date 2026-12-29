import test from 'node:test';
import assert from 'node:assert/strict';
import {groupWorks,defaults,locationLink} from '../src/art-groups.mjs';
import {workReader,matches} from '../src/admin-art-data.mjs';

const base=Date.parse('2026-12-28T07:00:00Z');
const wall=(id,x=0,y=0,art={},other={})=>({id,uid:'uid-a',author:'相同昵称',created:base+id*1000,
 art:{kind:'pen',o:[x,y,-10],n:[0,0,1],u:[1,0,0],layer:'gate',pts:[[0,0]],width:.1,ink:'#165542',...art},...other});
const ids=gs=>gs.map(g=>g.layers.map(l=>l.r.id));
test('同一作者的画笔和喷枪可以交错，其他作者、海报和不同区域保持独立',()=>{
 const rows=[wall(5,.4,0,{layer:'sport'}),wall(3,.3,0,{kind:'spray'}),
  wall(2,.1,0,{}, {uid:'uid-b'}),wall(4,.2,0,{kind:'poster',ratio:1,angle:0}),wall(1)];
 assert.deepEqual(ids(groupWorks(rows)),[[5],[4],[1,3],[2]]);
 assert.deepEqual(ids(groupWorks(rows.reverse())),[[5],[4],[1,3],[2]]);
 assert.deepEqual(ids(groupWorks(rows.concat(rows))),[[5],[4],[1,3],[2]]);
});
test('绘制时间使用新建时间，撤回重做的修订号不改变层次，允许相邻笔迹连通',()=>{
 const a=wall(1,.01,0,{}, {created:base,rev:89}),b=wall(2,.5,0,{}, {created:base+600000,rev:4});
 const c=wall(3,1.1,0,{}, {created:base+1200000,rev:6});
 assert.deepEqual(ids(groupWorks([a,b,c])),[[1,2,3]]);
 assert.equal(groupWorks([a,b,c],{minutes:5}).length,3);
 assert.equal(groupWorks([a,b,c],{gap:.15}).length,3);
 assert.equal(groupWorks([a,b,c],{single:true}).length,3);
});
test('以笔迹边缘和线段判断距离，处理长线相交、跨网格、单点、错位包围盒和桥接',()=>{
 const a=wall(1,-5,0,{pts:[[0,0],[10,0]]});
 const b=wall(2,4.9,1,{pts:[[0,0],[0,-3]]});
 assert.equal(groupWorks([a,b],{gap:.1}).length,1);
 assert.equal(groupWorks([wall(1,3.8),wall(2,4.5)],{gap:.6}).length,1);
 assert.equal(groupWorks([wall(1,3.8),wall(2,4.51)],{gap:.6}).length,2);
 assert.equal(groupWorks([wall(1,0,0,{pts:[[0,0],[4,4]]}),wall(2,1,3)],{gap:.5}).length,2);
 assert.deepEqual(ids(groupWorks([wall(1,0),wall(2,4),wall(3,.3,0,{pts:[[0,0],[3.5,0]]})])),[[1,2,3]]);
});
test('不同楼层、墙壁另一侧和转角不会误合并',()=>{
 const a=wall(1),b=wall(2,0,0,{n:[0,0,-1]}),c=wall(3,0,0,{n:[0,1,0]}),d=wall(4,0,0,{o:[0,0,-10.25]});
 assert.equal(groupWorks([a,b,c,d]).length,4);
});
test('地面绘制时相机旋转，合成画幅仍保留真实相对位置与宽高比，预览以画幅中心定位',()=>{
 const g=groupWorks([wall(1,0,0,{n:[0,1,0],pts:[[0,0],[2,0]]}),
  wall(2,2,0,{n:[0,1,0],u:[0,0,-1],pts:[[0,0],[1,0]]})])[0];
 assert.equal(g.layers.length,2);
 assert.ok(Math.abs(g.w-2.128)<1e-6&&Math.abs(g.h-1.128)<1e-6);
 assert.deepEqual(g.center,[1,0,-10.5]);
 assert.equal(g.layers[1].uy,1);
 assert.ok(matches(g,{term:'#2'}));assert.ok(matches(g,{day:'2026-12-28'}));
 assert.ok(!matches(g,{author:'uid-b'}));
 const pose=JSON.parse(decodeURIComponent(locationLink(g).split('=')[1]));
 assert.ok(pose.length===5&&pose.every(Number.isFinite));
});
test('同一作品跨三次分页仍完整，按作品筛选复用已获取记录，删除只移除明示编号',async()=>{
 const rows=Array.from({length:61},(_,i)=>wall(61-i,(i%8)*.12));
 const requests=[];
 const reader=workReader(async before=>{
  requests.push(before);
  const a=rows.filter(r=>!before||r.id<before);
  return {items:a.slice(0,25),more:a.length>25};
 });
 const x=await reader.collect(defaults,{},1);
 assert.equal(x.shown[0].layers.length,61);assert.deepEqual(requests,[0,37,12]);
 reader.remove([2,7]);
 const y=await reader.collect(defaults,{term:'#12'},5);
 assert.equal(y.shown[0].layers.length,59);assert.equal(requests.length,3);
 assert.equal((await reader.collect(defaults,{term:'#7'},5)).found,0);
});
test('时间窗口闭合后停止读取，翻页再补读旧作品',async()=>{
 const rows=Array.from({length:45},(_,i)=>wall(45-i,i*2,0,{}, {created:base-i*900000}));
 let requests=0;
 const reader=workReader(async before=>{
  requests++;
  const entries=rows.filter(r=>!before||r.id<before);
  return {items:entries.slice(0,25),more:entries.length>25};
 });
 assert.equal((await reader.collect(defaults,{},12)).shown.length,12);assert.equal(requests,1);
 assert.equal((await reader.collect(defaults,{},36)).shown.length,36);assert.equal(requests,2);
});

test('重复进入时只取新修订。若发生撤回、重做、跨页失败或快照回退，保留正确的归组和游标',async()=>{
 const initial=[wall(2,.18,0,{}, {rev:2}),wall(1,0,0,{}, {rev:1})];
 let pages=0,mode='same';const queries=[];
 const reader=workReader(async()=>{pages++;return {items:initial,more:false,cursor:2}},async since=>{
  queries.push(since);
  if(mode==='same')return {cursor:2,items:[]};
  if(mode==='reset')return {cursor:0,items:[],reset:true};
  if(since===2)return {cursor:3,items:[{id:2,rev:3,art:null}],more:true};
  if(mode==='error')throw Error('interrupted');
  return {cursor:4,items:[wall(3,8,0,{}, {rev:4})]};
 });
 const list=()=>reader.collect(defaults,{},12);
 const first=(await list()).shown[0];
 assert.equal(first.layers.length,2);
 assert.deepEqual(await Promise.all([reader.sync(),reader.sync()]),[false,false]);
 assert.equal((await list()).shown[0],first);assert.deepEqual(queries,[2]);
 mode='error';await assert.rejects(reader.sync(),/interrupted/);assert.equal(reader.cursor,2);assert.equal(reader.size,2);
 mode='change';assert.equal(await reader.sync(),true);
 assert.equal(reader.cursor,4);assert.deepEqual(ids((await list()).shown),[[3],[1]]);
 assert.equal((await reader.all()).length,2);assert.equal(pages,1);
 mode='reset';await reader.sync();assert.equal(reader.ready,false);assert.equal(reader.size,0);
 await list();assert.equal(pages,2);
});
