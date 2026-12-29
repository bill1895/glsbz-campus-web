import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createWorld,newJump,encodePose,spaceAtGate} from '../src/physics.mjs';
import {pointInPolygon,advance} from '../src/navigation.mjs';
const c=JSON.parse(fs.readFileSync(new URL('../assets/campus.json',import.meta.url),'utf8'));
const w=createWorld(c);
const start=()=>w.spawn(c.views[0]);
function run(p,n,forward=0,vertical=0){
 for(let i=0;i<n;i++)w.step(p,forward,0,vertical,false,false,.01);
}
test('校门步行穿过门洞并进入林荫道',()=>{
 const p=start();run(p,1300,1);assert(p.y>40&&p.grounded);
 assert(w.column(c.views[0].eye[0],2,0).blocked===false);
});
test('地图的全部落点都能站立且保持在预定位置',()=>{
 assert(c.views.length>=23);
 for(const v of c.views){const p=w.spawn(v);run(p,16);assert.equal(p.fly,false,v.name);assert(p.grounded,v.name);
  assert(!w.column(p.x,p.y,p.z).blocked,v.name);assert(Math.hypot(p.x-v.eye[0],p.y-v.eye[1])<.37,v.name);
 }
});
test('普通教学楼的碰撞体与模型底面按同一编号排列',()=>{
 const blocks=c.buildings.filter(r=>!['G01','A04','N03'].includes(r.id));
 for(const [i,b]of blocks.entries()){
  assert.deepEqual(c.obstacles[i],b.shape,b.name);assert(Number.isFinite(b.height)&&b.height>2.5,b.name);
  const center=b.shape.reduce((a,p)=>a.map((s,k)=>s+p[k]/b.shape.length),[0,0]);
  if(pointInPolygon(...center,b.shape))assert(w.column(...center,.074).blocked,b.name);
 }
});
test('跳跃会落回地面，双击切换飞行、升降和重力',()=>{
 const p=start(),press=newJump();const ground=p.z;
 assert.equal(press(p,1),'jump');run(p,32);assert(p.z>ground+1.1&&p.z<ground+1.4);
 run(p,50);assert(p.grounded&&p.z===ground);
 assert.equal(press(p,990),'jump');run(p,14);assert.equal(press(p,1130),'flight');
 run(p,100,0,1);assert(p.z>7);const z=p.z;run(p,10);assert.equal(p.z,z);
 run(p,50,0,-1);assert(p.z<z-3);assert.equal(encodePose(p)[5]&2,2);
 press(p,2600);assert.equal(press(p,2740),'land');run(p,130);assert(p.grounded&&!p.fly);
});
test('手机双击容差、空中无二次跳跃和失焦清零',()=>{
 const jump=newJump(410),p=start();jump(p,50);assert.equal(jump(p,428),'flight');jump.clear();assert.equal(jump(p,500),undefined);assert(p.fly);
});
test('过桥和下降到屋顶的支撑高度，边界限位',()=>{
 assert(w.ground(17.31,111.29)>1);
 const p=start();p.x=w.x1;p.y=w.y1;p.z=239;p.fly=true;run(p,200,1,1);
 assert.equal(p.z,240);assert(p.x<=w.x1&&p.y<=w.y1);
 const b=c.buildings[0],mid=b.shape.reduce((a,v)=>a.map((x,k)=>x+v[k]/b.shape.length),[0,0]);
 if(pointInPolygon(...mid,b.shape)){
  Object.assign(p,{x:mid[0],y:mid[1],z:b.height+1.5,fly:false});run(p,100);
  assert(Math.abs(p.z-b.height)<.001);assert(p.grounded);
 }
 assert(Math.abs(Math.hypot(...advance(.37,1,1,5))-5)<.001);
});
test('同时进校的用户分开落位，进入后重连不会移走角色',()=>{
 const peers=[];
 for(let i=0;i<26;i++){
  const p=start();spaceAtGate(w,p,c.views[0],peers);
  assert(!w.column(p.x,p.y,p.z).blocked);assert(peers.every(q=>Math.hypot(q[0]-p.x,q[1]-p.y)>=1.65));peers.push(encodePose(p));
 }
 const p=start();run(p,400,1);const save=encodePose(p);spaceAtGate(w,p,c.views[0],peers);assert.deepEqual(save,encodePose(p));
});
test('第三人称原地环视时，联机朝向随角色保持不变，起步后转向移动方向',()=>{
 const p=start(),yaw=p.yaw;p.third=true;
 const before=encodePose(p);
 p.yaw=yaw-Math.PI;p.pitch=-.24;run(p,12);
 assert.equal(encodePose(p)[3],before[3]);
 const eye=w.chase(p,4);
 assert(eye[3]>3.9&&eye[1]>p.y);
 run(p,52,1);assert(Math.cos(p.facing-p.yaw)>.99);assert(p.y<c.views[0].eye[1]);
});
