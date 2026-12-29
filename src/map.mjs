import {$,open,close} from './ui.mjs';
export function maps(config,player,getNet,jump){
 const layers=config.terrain,source=document.createElement('canvas');
 const xmin=-240,ymax=560,m=4;
 // The small map is hidden on phones. Avoid a 2144 × 2720 backing
 // store and repeated redraws until somebody actually opens the map.
 let prepared=false;
 function preparePlan(){
  if(prepared)return;
  prepared=true;
  source.width=536*m;source.height=680*m;
  const g=source.getContext('2d');
  g.scale(m,m);g.translate(-xmin,ymax);g.scale(1,-1);
  function shape(points){
   g.moveTo(...points[0]);for(const p of points.slice(1))g.lineTo(...p);g.closePath();
  }
  function draw(set,color,line){
   g.beginPath();for(const p of set)shape(p);
   g.fillStyle=color;g.fill();g.lineWidth=line?.45:.12;g.strokeStyle=line||color;g.stroke();
  }
  g.fillStyle='#dadcd0';g.fillRect(xmin,-120,536,680);
  for(const [k,color] of Object.entries({junior:'#c1cbbc',site:'#a8c9a7',park:'#94ba8f',asphalt:'#babdb6',paves:'#ebe4cc',north:'#dbd8c2',roads:'#fff8e4',paths:'#f3e6ca',creek:'#61a6b5',water:'#61a6b5',court:'#80b7a3',northcourt:'#91b9a3',pycourt:'#cec8b6',red:'#ca8273'}))draw(layers[k],color);
  g.save();g.lineCap='round';g.lineWidth=5.48;g.strokeStyle='#ca8273';
  g.beginPath();g.moveTo(-19.6,94);g.lineTo(-14.95,162);g.stroke();g.restore();
  const track=config.footprints[1];draw([track],'#ce8171','#a65d56');
  const cx=track.reduce((s,p)=>s+p[0],0)/track.length,cy=track.reduce((s,p)=>s+p[1],0)/track.length;
  draw([track.map(([x,y])=>[cx+.814*(x-cx),cy+.9*(y-cy)])],'#8db889','#fae5d4');
  let bestLen=0,trackAngle=0;
  for(let i=0;i<track.length;i++){
   const a=track[i],b=track[(i+1)%track.length],dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
   if(len>bestLen){bestLen=len;trackAngle=Math.atan2(dy<0?-dy:dy,dy<0?-dx:dx)-Math.PI/2}
  }
  g.save();g.translate(cx,cy);g.rotate(trackAngle);
  g.lineWidth=.52;g.strokeStyle='#edf2cf';g.strokeRect(-25,-46,50,92);g.beginPath();g.arc(0,0,6,0,6.3);g.moveTo(-25,0);g.lineTo(25,0);g.stroke();
  g.restore();
  g.save();g.translate(1,-1.6);draw(config.footprints.slice(3),'#7d927e');g.restore();
  for(const b of config.buildings)draw([b.shape],b.id[0]==='N'?'#eac8b5':b.id[0]==='A'?'#ffdcaf':'#f9f1df','#999f91');
  g.lineWidth=1.15;g.strokeStyle='#b19c6f';g.beginPath();g.moveTo(14.2,112.9);g.lineTo(20.4,109.7);g.moveTo(25.6,144.5);g.lineTo(35.2,144.5);g.stroke();
 }
 const radar=$('radar'),ctx=radar.getContext('2d');
 let visible=radar.clientWidth>0;
 new ResizeObserver(([entry])=>{visible=entry.contentRect.width>0}).observe(radar);
 const spots=config.views;
 const labels=[
  ['高三园区',22,369.5,1.06],
  ['高一、二教学区',3.5,248.5,.98],
  ['办公楼',-39.6,222.4,.88],
  ['行政楼',-40.9,194.8,.88],
  ['科技楼',21.9,192.9,1],
  ['第一食堂',157.5,233.1,.94],
  ['宿舍楼区',94.7,180.2,1.02],
  ['操场',-70.3,112,1.12],
  ['未名池',25.1,129,1],
  ['运动场 & 主席台',26.2,57.8,.86],
  ['体育馆',93.8,79.5,1.04],
 ];
 let stamp=-300,zone='',updatePlan=null;
 function marker(c,x,y,angle,r){
  c.save();c.translate(x,y);c.rotate(angle);
  c.beginPath();c.moveTo(0,-r*1.22);c.lineTo(r*.84,r*.93);c.lineTo(0,r*.5);c.lineTo(-r*.84,r*.93);c.closePath();
  c.fillStyle='#e96435';c.lineWidth=r*.25;c.strokeStyle='white';c.lineJoin='round';c.stroke();c.fill();c.restore();
 }
 function nearest(p){
  let d=Infinity,best=0;
  spots.forEach((v,i)=>{const z=Math.hypot(p.x-v.eye[0],p.y-v.eye[1]);if(z<d){d=z;best=i}});return best;
 }
 function area(p){
  if(p.z>35)return '校园上空';
  if(p.y<10&&Math.abs(p.x+25)<50)return '横塘路校门';
  if(p.x< -45&&p.y<170&&p.y>0)return '田径场';
  if(p.y>=98&&p.y<165&&p.x>0&&p.x<52)return '生物科技园';
  if(Math.abs(p.x+23)<10&&p.y<171)return '林荫主路';
  if(p.y>374)return '高三公寓';
  if(p.y>290)return '高三园区';
  return spots[nearest(p)].name;
 }
 function drawOthers(c,project,r,stroke=2.5,latest=false){
  for(const {current,target} of getNet()?.peers.values()||[]){
   const p=latest?(target||current):current;
   if(!p)continue;
   const [x,y]=project(p[0],p[1]);c.beginPath();c.arc(x,y,r,0,6.29);c.fillStyle='#326eb8';c.fill();c.lineWidth=stroke;c.strokeStyle='#fff';c.stroke();
  }
 }
 function tick(now){
  if(updatePlan)updatePlan();
  if(now-stamp<90)return;stamp=now;
  const p=player(),s=radar.width,scale=s/172;
  if(!visible){const name=area(p);if(zone!==name){zone=name;$('zone').textContent=zone}return}
  preparePlan();
  ctx.fillStyle='#d3dfcd';ctx.fillRect(0,0,s,s);
  ctx.drawImage(source,(p.x-86-xmin)*m,(ymax-p.y-86)*m,172*m,172*m,0,0,s,s);
  ctx.beginPath();ctx.moveTo(s/2,s/2);ctx.arc(s/2,s/2,111,p.yaw-Math.PI/2-.58,p.yaw-Math.PI/2+.58);
  ctx.closePath();let fog=ctx.createRadialGradient(s/2,s/2,5,s/2,s/2,102);fog.addColorStop(0,'#d34f2380');fog.addColorStop(1,'#e4622d00');ctx.fillStyle=fog;ctx.fill();
  drawOthers(ctx,(x,y)=>[s/2+(x-p.x)*scale,s/2-(y-p.y)*scale],7);
  marker(ctx,s/2,s/2,p.yaw,16);
  const name=area(p);if(zone!==name){zone=name;$('zone').textContent=zone}
 }
 // Player positions use an independent transparent layer, so a multiplayer
 // update does not resample the campus plan or intercept taps and gestures.
 function show(){
  preparePlan();
  open('校园地图','<canvas id="plan" width="1600" height="2264" aria-label="校园地图，可缩放、拖动，点选位置前往"></canvas><canvas id="planPlayers" aria-hidden="true"></canvas>','mapOnly');
  const c=$('plan'),ctx=c.getContext('2d');
  const left=-181,top=511,w=400,h=566;
  const clamp=(u,min,max)=>Math.min(max,Math.max(min,u));
  let zoom=1,x=0,y=0,moved=false,start=null;
  const points=new Map();
  const overlay=$('planPlayers'),ink=overlay.getContext('2d');
  function drawPlayers(){
   const cw=c.clientWidth,ch=c.clientHeight;
   if(!cw||!ch)return;
   const dpr=Math.min(3,window.devicePixelRatio||1);
   const width=Math.round(cw*dpr),height=Math.round(ch*dpr);
   if(overlay.width!==width||overlay.height!==height){overlay.width=width;overlay.height=height}
   ink.setTransform(width/cw,0,0,height/ch,0,0);
   ink.clearRect(0,0,cw,ch);
   const project=(px,py)=>[((px-left)/w-x)*zoom*cw,((top-py)/h-y)*zoom*ch];
   const base=Math.max(9.5,cw*.027)*Math.pow(zoom,.35);
   ink.save();ink.textAlign='center';ink.textBaseline='middle';ink.lineJoin='round';ink.lineCap='round';
   for(const [name,lx,ly,mult] of labels){
    const [px,py]=project(lx,ly);
    if(px<-120||px>cw+120||py<-60||py>ch+60)continue;
    const fs=base*mult;
    ink.font='600 '+fs.toFixed(1)+'px "PingFang SC","Microsoft YaHei","Segoe UI",system-ui,sans-serif';
    ink.strokeStyle='rgba(252,252,247,.92)';ink.lineWidth=fs*.24;
    ink.shadowColor='rgba(25,58,57,.14)';ink.shadowBlur=2.5;ink.shadowOffsetY=1;
    ink.strokeText(name,px,py);
    ink.shadowColor='transparent';ink.shadowBlur=0;ink.shadowOffsetY=0;
    ink.fillStyle='#193a39';ink.fillText(name,px,py);
   }
   ink.restore();
   drawOthers(ink,project,4.8,1.75,true);
   const self=player();
   marker(ink,...project(self.x,self.y),self.yaw,10.5);
  }
  updatePlan=drawPlayers;
  const observer=new ResizeObserver(drawPlayers);
  observer.observe(c);
  function detach(){
   observer.disconnect();updatePlan=null;
   document.removeEventListener('gamepause',detach);
   document.removeEventListener('gameclose',detach);
  }
  document.addEventListener('gamepause',detach);
  document.addEventListener('gameclose',detach);
  function render(){
   x=clamp(x,0,1-1/zoom);y=clamp(y,0,1-1/zoom);
   ctx.imageSmoothingQuality='high';
   ctx.drawImage(source,(left-xmin+x*w)*m,(ymax-top+y*h)*m,w*m/zoom,h*m/zoom,0,0,c.width,c.height);
   c.classList.toggle('pan',zoom>1.01);drawPlayers();
  }
  function local(e){
   const rect=c.getBoundingClientRect();
   return [(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height];
  }
  function change(z,from,to=from){
   const nz=clamp(z,1,5);
   x+=from[0]/zoom-to[0]/nz;y+=from[1]/zoom-to[1]/nz;zoom=nz;render();
  }
  c.onwheel=e=>{e.preventDefault();change(zoom*Math.exp(-e.deltaY*(e.deltaMode?.047:.0016)),local(e))};
  c.onpointerdown=e=>{
   if(e.button!==0)return;
   if(!points.size){start=[e.clientX,e.clientY];moved=false}else moved=true;
   c.setPointerCapture(e.pointerId);points.set(e.pointerId,local(e));
  };
  const span=([a,b])=>Math.hypot((a[0]-b[0])*w,(a[1]-b[1])*h);
  const mid=([a,b])=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  c.onpointermove=e=>{
   const last=points.get(e.pointerId);if(!last)return;
   if(Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)moved=true;
   const old=[...points.values()],next=local(e);
   points.set(e.pointerId,next);const curr=[...points.values()];
   if(moved&&curr.length===1)change(zoom,last,next);
   if(curr.length===2)change(zoom*span(curr)/Math.max(1,span(old)),mid(old),mid(curr));
  };
  c.onpointercancel=e=>{moved=true;points.delete(e.pointerId)};
  c.onpointerup=e=>{
   if(!points.delete(e.pointerId)||moved||points.size)return;
   const [u,v]=local(e),px=left+(x+u/zoom)*w,py=top-(y+v/zoom)*h;
   const p=player(),candidate=spots[nearest({x:px,y:py})];
   if(Math.hypot(candidate.eye[0]-px,candidate.eye[1]-py)<5)jump(candidate);
   else jump({eye:[px,py,1.7],target:[px+Math.sin(p.yaw)*10,py+Math.cos(p.yaw)*10,2.4],onMap:true});
   close();
  };
  render();
 }
 return {show,tick,nearest,area,refreshPlayers(){updatePlan?.()}};
}
