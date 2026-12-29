import {mobileVisibility} from './mobile-visibility.mjs';
import {community} from './community.mjs';
import {activity} from './activity.mjs';
import {campusBoard} from './notices.mjs';
import {accounts,$,actions,panel,toast} from './ui.mjs';
import {icon} from './icons.mjs';
import {maps} from './map.mjs';
import {createWorld,newJump,getAngle,spaceAtGate} from './physics.mjs';
import {campusNet} from './players.mjs';
import {gameTools} from './tools.mjs';
import {clamp} from './navigation.mjs';

function compass(){
 const span=$('directions'),deg=$('degree'),marks=[];
 for(let i=0;i<72;i++){
  const el=document.createElement('span');span.append(el);
  if(i%9===0){el.textContent=['北','东北','东','东南','南','西南','西','西北'][i/9];el.className='major'}
  marks.push(el);
 }
 const bar=$('bear'),dots=new Map();
 let half=bar.clientWidth*.5;
 new ResizeObserver(([entry])=>{half=entry.contentRect.width*.5}).observe(bar);
 let last=10000;
 return (p,peers)=>{
  if(!half)return;
  const d=(p.yaw*180/Math.PI+360)%360;
  if(Math.abs(d-last)>=.16){
   last=d;
   deg.textContent=(Math.round(d)%360)+'°';
   for(let i=0;i<72;i++){
    const delta=(i*5-d+540)%360-180,el=marks[i];
    if(Math.abs(delta)>61){if(!el.hidden)el.hidden=true;continue}
    el.hidden=false;el.style.left='calc(50% + '+(delta*2.44)+'px)';
   }
  }
  for(const [id,dot]of dots)if(!peers.has(id)){dot.remove();dots.delete(id)}
  for(const [id,peer]of peers){
   const xy=peer.target||peer.current;
   if(!xy)continue;
   const dx=xy[0]-p.x,dy=xy[1]-p.y;
   let dot=dots.get(id);
   if(!dot){
    dot=document.createElement('span');dot.className='peerBearing';
    dot.setAttribute('aria-hidden','true');bar.append(dot);dots.set(id,dot);
   }
   const overlap=dx*dx+dy*dy<.0025;
   if(dot.hidden!==overlap)dot.hidden=overlap;
   if(overlap)continue;
   const offset=getAngle(Math.atan2(dx,dy)-p.yaw)*180/Math.PI*2.44;
   const limit=Math.max(0,half-12),side=offset< -limit?'left':offset>limit?'right':'';
   const shift='translateX('+clamp(offset,-limit,limit).toFixed(1)+'px)';
   if(dot.style.transform!==shift)dot.style.transform=shift;
   if(dot.dataset.side!==side)dot.dataset.side=side;
  }
 };
}
export function game(stage,config) {
 if(config.lean)mobileVisibility(stage,config);
 const target=$('campus'),camera=stage.camera,scene=stage.scene;
 const touch=matchMedia('(pointer:coarse)').matches;
 let prefs={};try{prefs=JSON.parse(localStorage.getItem('ht-prefs1'))||{}}catch{}
 const state={third:!!prefs.third,quality:([0,1,2].includes(prefs.quality)?prefs.quality:(config.lean?0:1)),distance:clamp(+prefs.distance||4,2.42,7.6),labels:prefs.labels!==false,showArt:prefs.showArt!==false,sensitivity:clamp(+prefs.sensitivity||1,.35,2),solo:!!prefs.solo};
 function save(){try{localStorage.setItem('ht-prefs1',JSON.stringify(state))}catch{}}
 const world=createWorld(config),p=world.spawn(config.views[0]),map=maps(config,()=>p,()=>net,teleport);
 const azimuth=compass(),jump=newJump(touch?410:305);
 let drag=null,joy=null,stickX=0,stickY=0,previous=performance.now(),lastPaint=0,ready=false,active=true;
 const keys=new Set();let lastForward=-Infinity,quick=false;
 const notices=campusBoard();
 document.addEventListener('noticecheck',e=>notices(e.detail));
 let initialized=false,syncVisit;
 let arrivals=!location.hash.includes('location=');
 const account=accounts(()=>{syncVisit?.();if(initialized&&!state.solo)net.start();initialized=true});
 const net=campusNet(scene,{notices,getPlayer:()=>p,arrive:others=>{
  if(arrivals)spaceAtGate(world,p,config.views[0],others);arrivals=false;
 },onState:({status,count,me})=>{
  $('online').textContent=status==='在线'?count+' 人在线':status;
  $('online').parentElement.classList.toggle('off',status!=='在线');
  if(me&&account.user&&!me.member)account.refresh().catch(()=>{});
 }});
 function changeQuality(level){state.quality=level;stage.quality(level);save()}
 const reset=()=>{teleport(config.views[0]);toast('已回到横塘路校门')};
 function pose(){return [p.x,p.y,p.z,getAngle(p.yaw),p.pitch]}
 gameTools({account,stage,p,world,state,net,pose,paint,changeQuality,reset,save,showArt:visible=>social.setVisible(visible)});
 const social=community({stage,config,net,state,clear,look});
 function teleport(v){
  clear();Object.assign(p,world.spawn(v),{third:state.third});$('flight').hidden=!p.fly;
 }
 function navigateHash(){
  const raw=new URLSearchParams(location.hash.slice(1)).get('location');if(!raw)return;
  try{
   const pos=JSON.parse(raw);if(!Array.isArray(pos)||![5,6].includes(pos.length)||!pos.every(Number.isFinite))return;
   const [x,y,z,yaw,pitch]=pos;
   if(x<world.x0||x>world.x1||y<world.y0||y>world.y1||z<0||z>240||Math.abs(pitch)>1.58)return;
   const point=world.spawn({eye:[x,y,z+1.63],target:[x,y+2,z+1.63]},z);
   Object.assign(p,point,{yaw:getAngle(yaw),facing:getAngle(yaw),third:state.third,pitch:clamp(pitch,-1.5,1.5)});
   $('flight').hidden=!p.fly;toast('已到达指定位置');
  }catch{}
 }
 function changeView(tell=true){
  if(tell)state.third=!state.third;
  p.third=state.third;p.facing=p.yaw;
  document.querySelector('.aim').hidden=state.third;
  if(p.third)look(0,0);
  $('viewtag').textContent=state.third?'第三人称':'第一人称';$('eyeIcon').innerHTML=icon(state.third?'person':'view');
  save();if(tell)toast('已切换至'+$('viewtag').textContent,1300);
 }
 function space(now){
  const j=jump(p,now||performance.now());
  if(j==='flight'||j==='land'){
   $('flight').hidden=!p.fly;
   toast(p.fly?(touch?'飞行已开启 · 按住箭头升降':'飞行已开启 · 空格上升，Shift 下降'):'已结束飞行',1900);
  }
 }
 function unstick(){joy=null;stickX=stickY=0;$('stick').style.transform=''}
 function clear(){drag=null;unstick();keys.clear();jump.clear();lastForward=-Infinity;quick=false}
 function look(dx,dy,s=1){
  const f=state.sensitivity*s*.00234/camera.zoom;
  p.yaw=getAngle(p.yaw+dx*f);const upper=p.third?Math.min(1.46,.21+Math.asin(clamp((p.z-world.ground(p.x,p.y)+p.eye-.835)/state.distance,0,1))):1.495;
  p.pitch=clamp(p.pitch-dy*f,p.third?-1.29:-1.495,upper);
 }
 function movement(dt){
  const any=(...list)=>list.some(k=>keys.has(k))?1:0;
  const forward=any('KeyW','ArrowUp')-any('KeyS','ArrowDown')+stickY;
  const right=any('KeyD','ArrowRight')-any('KeyA','ArrowLeft')+stickX;
  const shift=any('ShiftLeft','ShiftRight'),sprint=quick||Math.hypot(stickX,stickY)>.94;
  let n=Math.ceil(dt/.012);
  for(let i=0;i<n;i++)world.step(p,forward,right,any('Space')-shift,sprint,shift,dt/n);
 }
 function paint(shot=false,dt=.016,now=performance.now()){
  const follow=state.third?world.chase(p,Math.max(innerHeight<510?2.85:2.42,state.distance)):null;
  const eye=follow||[p.x,p.y,p.z+p.eye];
  camera.position.set(eye[0],eye[2],-eye[1]);
  camera.rotation.set(follow?follow[4]:p.pitch,-p.yaw,0,'YXZ');
  net.tick(now,dt,camera,state.third&&follow[3]>.95,state.labels&&!shot);
  if(shot)net.hideTags();
  azimuth(p,net.peers);map.tick(now);social.tick();
  stage.render(camera.position,Math.max(8,p.z),shot);
 }
 // One GPU frame per change, plus a short interval for interpolation and
 // avatar motion to settle. Network heartbeats continue while standing still.
 let lastPulse=0,lastMarkers=0,settle=0;
 const seen={};
 function needsFrame(now){
  const changed=seen.x!==p.x||seen.y!==p.y||seen.z!==p.z||seen.pitch!==p.pitch||seen.yaw!==p.yaw||
    seen.facing!==p.facing||seen.eye!==p.eye||seen.third!==p.third||seen.distance!==state.distance||
    seen.walking!==p.walking||seen.labels!==state.labels||seen.fly!==p.fly||seen.grounded!==p.grounded;
  if(changed)settle=now+(p.third?405:95);
  return changed||seen.rev!==stage.revision||net.active(now)||now<settle;
 }
 function remember(){
  Object.assign(seen,{x:p.x,y:p.y,z:p.z,pitch:p.pitch,yaw:p.yaw,facing:p.facing,eye:p.eye,
   third:p.third,distance:state.distance,walking:p.walking,labels:state.labels,fly:p.fly,
   grounded:p.grounded,rev:stage.revision});
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)stage.invalidate()});
 window.addEventListener('pageshow',stage.invalidate);
 function loop(now){
  if(!active)return;requestAnimationFrame(loop);
  if(document.hidden)return;
  const dt=clamp((now-previous)/1000,0,.115);previous=now;
  if(!panel.open){
   if(keys.size||stickX||stickY||p.walking||p.vz!==0||(!p.fly&&!p.grounded)||Math.abs(p.eye-1.625)>.0001)movement(dt);
   else {p.eye=1.625;if(!p.third)p.facing=p.yaw}
  }
  if(now-lastPulse>300){net.pulse(now);lastPulse=now}
  if(now-lastPaint<(panel.open?280:config.lean?30:14)||!needsFrame(now)){
   // Coalesce distant updates without touching WebGL or the minimap.
   if(now-lastMarkers>=80&&net.takeMarkers()){
    lastMarkers=now;azimuth(p,net.peers);map.refreshPlayers();
   }
   return;
  }
  remember();
  const elapsed=clamp((now-lastPaint)/1000,0,.12);lastPaint=now;
  paint(false,elapsed,now);
 }
 actions.set('map',map.show);actions.set('view',changeView);
 const keyControls={KeyV:'view',F5:'view',KeyP:'camera',KeyM:'map',KeyB:'feedback',KeyF:'full',Slash:'menu',F1:'menu'};
 let lastEscape=0;
 document.addEventListener('keydown',e=>{
  if(e.altKey)return;
  if(panel.open||!ready)return;
  if(e.target.matches('input,textarea,select'))return;
  if(social.key(e)||e.metaKey)return;
  const code=e.code;
  if(code==='Escape'){
   if(!e.repeat&&!document.pointerLockElement&&performance.now()-lastEscape>80){e.preventDefault();actions.get('menu')()}
   return;
  }
  if(e.ctrlKey&&code==='KeyW')return;
  if(e.ctrlKey&&['KeyL','KeyT','KeyN','KeyP','Tab','F5'].includes(code)&&!document.pointerLockElement)return;
  if(keyControls[code]||['KeyR','KeyH','Space','KeyW','KeyA','KeyS','KeyD','ShiftLeft','ShiftRight','ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(code)){
   e.preventDefault();if(e.repeat||keys.has(code))return;
   keys.add(code);
   if(code==='KeyW'){quick=e.timeStamp-lastForward<305;lastForward=e.timeStamp}
   if(code==='Space')space(e.timeStamp);
   else if(code==='KeyR')reset();
   else if(code==='KeyH')$('hud').hidden=!$('hud').hidden;
   else if(keyControls[code])actions.get(keyControls[code])();
  }
 });
 document.addEventListener('keyup',e=>{keys.delete(e.code);if(e.code==='KeyW')quick=false});
 window.addEventListener('blur',clear);document.addEventListener('visibilitychange',clear);
 document.addEventListener('gamepause',clear);document.addEventListener('gameclose',clear);
 document.addEventListener('pointerlockchange',()=>{drag=null;if(!document.pointerLockElement){clear();lastEscape=performance.now();$('hud').hidden=false}});
 document.addEventListener('mousemove',e=>{if(document.pointerLockElement===target&&!panel.open)look(e.movementX,e.movementY)});
 target.addEventListener('wheel',e=>{
  if(!p.third||panel.open||e.ctrlKey)return;
  e.preventDefault();
  state.distance=clamp(state.distance*Math.exp(e.deltaY*(e.deltaMode?.039:.00135)),2.42,7.6);
  look(0,0);save();
 },{passive:false});
 target.addEventListener('pointerdown',e=>{
  if(document.pointerLockElement||panel.open||e.button!==0)return;target.focus();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,dist:0,touch:e.pointerType!=='mouse'};target.setPointerCapture(e.pointerId);
 });
 target.addEventListener('pointermove',e=>{
  if(!drag||e.pointerId!==drag.id||document.pointerLockElement)return;
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  look(dx,dy,drag.touch?2.08:1.65);drag.dist+=Math.abs(dx)+Math.abs(dy);drag.x=e.clientX;drag.y=e.clientY;
 });
 target.addEventListener('pointerup',e=>{
  if(!drag||e.pointerId!==drag.id)return;
  if(!drag.touch&&drag.dist<6&&target.requestPointerLock){
   try{target.requestPointerLock()?.catch(()=>toast('按住鼠标拖动也可环顾'))}catch{}
  }
  drag=null;
 });
 target.addEventListener('pointercancel',()=>drag=null);
 const pad=$('joystick');let padBox=null;
 function thumb(e){
  if(joy!==e.pointerId)return;const b=padBox??=pad.getBoundingClientRect(),r=b.width*.325;
  const x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2,m=Math.max(r,Math.hypot(x,y));
  stickX=x/m;stickY=-y/m;$('stick').style.transform='translate('+(stickX*r)+'px,'+(-stickY*r)+'px)';
 }
 pad.onpointerdown=e=>{e.preventDefault();joy=e.pointerId;padBox=null;pad.setPointerCapture(joy);thumb(e)};pad.onpointermove=thumb;pad.onlostpointercapture=unstick;
 for(const [id,k]of [['ascend','Space'],['descend','ShiftLeft']]){
  const el=$(id);
  el.onpointerdown=e=>{e.preventDefault();el.setPointerCapture(e.pointerId);keys.add(k);if(k==='Space')space(e.timeStamp)};
  el.onlostpointercapture=()=>keys.delete(k);
 }
 window.addEventListener('resize',()=>{padBox=null;stage.resize();camera.fov=camera.aspect<.75?75:66;camera.updateProjectionMatrix()});window.addEventListener('hashchange',navigateHash);
 window.addEventListener('pagehide',()=>{active=false});
 window.addEventListener('pageshow',e=>{if(e.persisted){active=true;requestAnimationFrame(loop)}});
 changeQuality(state.quality);
 camera.fov=camera.aspect<.75?75:66;camera.updateProjectionMatrix();
 changeView(false);navigateHash();
 paint();ready=true;
 // Resolve the visitor cookie before the first WebSocket handshake.
 account.refresh().catch(()=>{initialized=true}).finally(()=>{net.solo(state.solo);syncVisit=activity();if(state.solo)social.sync()});
 requestAnimationFrame(loop);
}