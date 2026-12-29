import { gardenLift, clamp, pointInPolygon, advance, orientation } from './navigation.mjs';
export const getAngle=a=>Math.atan2(Math.sin(a),Math.cos(a));
export function createWorld(config){
 const all=config.obstacles, zones=new Map(), roofs=config.buildings.filter(row=>!['G01','A04','N03'].includes(row.id));
 const key=(x,y)=>Math.floor(x/12)+128*Math.floor(y/12);
 const [x0,y0,x1,y1]=config.bounds.map((a,i)=>a+(i<2?-1:1)*config.padding);
 function put(poly,top,bottom=0,building=false){
  const x=poly.map(q=>q[0]),y=poly.map(q=>q[1]),left=Math.min(...x)-.45,right=Math.max(...x)+.45,north=Math.max(...y)+.45,south=Math.min(...y)-.45;
  const r={poly,left,right,north,south,top,bottom,building};
  for(let i=Math.floor(left/12);i<=Math.floor(right/12);i++)for(let j=Math.floor(south/12);j<=Math.floor(north/12);j++){
   const id=i+j*128;if(!zones.has(id))zones.set(id,[]);zones.get(id).push(r);
  }
 }
 all.forEach((poly,i)=>{
  const roof=roofs[i];let high=roof?.height;
  const x=poly.map(p=>p[0]), y=poly.map(p=>p[1]);
  const longest=Math.max(Math.max(...x)-Math.min(...x),Math.max(...y)-Math.min(...y));
  if(!roof)high=i===roofs.length?2.8:i===roofs.length+1?2.82:longest<=1.05?5.6:longest>35?2.9:1.48;
  put(poly,high,0,!!roof);
 });
 for(const row of config.buildings){
  if(row.id==='G01')put(row.shape,11.7,6.7,true);
  if(['A04','N03'].includes(row.id))put(row.shape,row.height,3.25,true);
 }
 function inside(o,x,y,r){
  if(x<o.left||x>o.right||y<o.south||y>o.north)return false;
  if(pointInPolygon(x,y,o.poly))return true;
  if(!r)return false;
  let a=o.poly.at(-1);
  for(const b of o.poly){
   const dx=b[0]-a[0],dy=b[1]-a[1],t=clamp(((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
   if((a[0]+dx*t-x)**2+(a[1]+dy*t-y)**2<r*r)return true;a=b;
  }
  return false;
 }
 function ground(x,y){return config.ground+gardenLift([x,y])}
 function column(x,y,z,r=.21,head=1.74){
  let floor=ground(x,y),ceil=256,blocked=false;
  for(const o of zones.get(key(x,y))||[]){
   if(!inside(o,x,y,r))continue;
   const high=o.top+(o.building?0:floor);
   if(high<=z+.12)floor=Math.max(floor,high);
   else if(o.bottom>=z+head-.01)ceil=Math.min(ceil,o.bottom);
   else blocked=true;
  }
  return {floor,ceil,blocked};
 }
 // The camera orbits a fixed point on the torso. The body turns only on movement.
 function chase(p,dist){
  const pivot=p.z+p.eye-.665;
  const low=-Math.asin(clamp((pivot-ground(p.x,p.y)-.17)/dist,0,1));
  const elevation=clamp(.21-p.pitch,low,1.50);
  const c=Math.cos(elevation),dx=-Math.sin(p.yaw)*c,dy=-Math.cos(p.yaw)*c,dz=Math.sin(elevation);
  let d=0;
  for(let i=1,n=Math.ceil(dist/.085);i<=n;i++){
   const t=i*dist/n,x=p.x+dx*t,y=p.y+dy*t,z=pivot+dz*t,q=column(x,y,z,.14,.13);
   if(q.blocked||q.floor>z-.14||q.ceil<z+.135)break;
   d=t;
  }
  return [p.x+dx*d,p.y+dy*d,pivot+dz*d,d,-elevation];
 }
 function step(p,forward,right,vertical,sprint,slow,dt){
  const v=p.fly?(sprint?21:10.2):slow?1.7:(sprint?6.1:4.3);
  const [dx,dy]=advance(p.yaw,forward,right,v*dt);
  const startX=p.x,startY=p.y;
  function move(x,y){
   const q=column(x,y,p.z);
   if(q.blocked||q.floor>p.z+.345||q.ceil-q.floor<1.73)return false;
   p.x=x;p.y=y;
   if(q.floor>p.z||(p.grounded&&!p.fly&&p.vz<=0&&q.floor>p.z-.23))p.z=q.floor;
   return true;
  }
  const tx=clamp(p.x+dx,x0,x1),ty=clamp(p.y+dy,y0,y1);
  if(!move(tx,ty)){move(tx,p.y);move(p.x,ty)}
  const here=column(p.x,p.y,p.z);
  p.vz=p.fly?(vertical*(sprint?13:7)):Math.max(-34,p.vz-23.8*dt);
  p.z=clamp(p.z+p.vz*dt,here.floor,Math.min(240,here.ceil-1.75));
  p.grounded=p.z<=here.floor+.0001;
  if(p.grounded||p.z>=here.ceil-1.751)p.vz=0;
  const moveBy=Math.hypot(p.x-startX,p.y-startY);
  p.walking=moveBy>dt*.25;
  if(!p.third)p.facing=p.yaw;
  else if(p.walking){
   const aim=Math.atan2(p.x-startX,p.y-startY);
   p.facing=getAngle(p.facing+getAngle(aim-p.facing)*(1-Math.exp(-dt*17)));
  }
  p.gait+=moveBy*2.53;
  p.eye+=((slow&&!p.fly?1.33:1.625)-p.eye)*Math.min(1,dt*15);
 }
 function spawn(v,desiredZ=null){
  const x=clamp(v.eye[0],x0,x1),y=clamp(v.eye[1],y0,y1);
  let z=desiredZ??ground(x,y);
  let q=column(x,y,z);
  let px=x,py=y;
  for(let r=.23;q.blocked&&r<=(v.onMap?48:5);r+=(v.onMap?.43:.23)){
   for(let a=0;a<6.28;a+=(v.onMap?.22:.48)){
    const tx=x+r*Math.cos(a),ty=y+r*Math.sin(a);
    if(tx<x0||tx>x1||ty<y0||ty>y1)continue;
    const h=column(tx,ty,ground(tx,ty));
    if(!h.blocked){q=h;px=tx;py=ty;z=q.floor;break}
   }
  }
  if(q.blocked){z=42;q=column(x,y,z)}
  const {heading,pitch}=orientation(v.eye,v.target);
  return {x:px,y:py,z:Math.max(q.floor,z),yaw:heading,facing:heading,pitch:clamp(pitch,-1.5,1.5),vz:0,fly:z>q.floor+.48,grounded:z<=q.floor+.01,gait:0,walking:false,eye:1.625};
 }
 return {step,chase,ground,spawn,column,x0,y0,x1,y1};
}
export function newJump(windowMS=305){
 let last=-Infinity;
 function press(p,now){
  if(now-last<windowMS&&now>last){last=-Infinity;p.fly=!p.fly;p.vz=0;if(p.fly){p.z+=.16;p.grounded=false}return p.fly?'flight':'land'}
  last=now;if(!p.fly&&p.grounded){p.vz=7.82;p.grounded=false;return 'jump'}
 }
 press.clear=()=>last=-Infinity;return press;
}
export const encodePose=p=>[+p.x.toFixed(2),+p.y.toFixed(2),+p.z.toFixed(2),+getAngle(p.third?p.facing:p.yaw).toFixed(3),+(p.third?0:p.pitch).toFixed(3),(p.walking?1:0)|(p.fly?2:0)|(!p.grounded&&!p.fly?4:0)|(p.eye<1.5?8:0)];
// Keep the first arrival at the photographed gate viewpoint. Later arrivals use a nearby free place.
export function spaceAtGate(world,state,gate,others){
 if(state.fly||Math.hypot(state.x-gate.eye[0],state.y-gate.eye[1])>.08)return;
 const crowded=(x,y)=>others.some(a=>a&&Math.abs(a[2]-state.z)<1.85&&Math.hypot(a[0]-x,a[1]-y)<1.65);
 if(!crowded(state.x,state.y))return;
 for(const dy of [4.5,7.5,2,10,-2,12.5]){
  for(const dx of [1.45,-1.45,3.6,-3.6,5.8,-5.8,8,-8,10.4,-10.4]){
   const x=gate.eye[0]+dx,y=gate.eye[1]+dy;
   if(crowded(x,y)||world.column(x,y,state.z,.4).blocked)continue;
   state.x=x;state.y=y;state.z=world.ground(x,y);return;
  }
 }
}
