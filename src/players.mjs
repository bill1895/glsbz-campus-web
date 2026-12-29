import {checkRelease} from './ui.mjs';
import {Group,Mesh,ShaderMaterial,PlaneGeometry,Sprite,SpriteMaterial,CanvasTexture,SRGBColorSpace,LinearFilter} from 'three';
import {encodePose,getAngle} from './physics.mjs';
import {student} from './student.mjs';
function tag(name,verified){
 const c=document.createElement('canvas');c.width=576;c.height=88;const g=c.getContext('2d');
 g.font='600 37px system-ui,"Microsoft YaHei"';
 const w=Math.min(570,g.measureText(name).width+75);
 g.translate(c.width/2,c.height/2);
 g.fillStyle='#10282def';g.beginPath();g.roundRect(-w/2,-34,w,68,30);g.fill();
 g.lineWidth=2.5;g.strokeStyle='#ffffff99';g.stroke();
 g.fillStyle=verified?'#75e8bb':'#ffd28e';g.beginPath();g.arc(-w/2+25,0,8,0,Math.PI*2);g.fill();
 g.fillStyle='white';g.textAlign='center';g.textBaseline='middle';g.fillText(name,11,0,w-60);
 const t=new CanvasTexture(c);t.colorSpace=SRGBColorSpace;t.minFilter=LinearFilter;t.generateMipmaps=false;
 const sprite=new Sprite(new SpriteMaterial({map:t,depthWrite:false,transparent:true,toneMapped:false}));
 sprite.position.y=2.1;sprite.renderOrder=8;return sprite;
}

let contact,shade;
function groundShadow(){
 if(!contact){
  shade=new ShaderMaterial({transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,
   vertexShader:'varying vec2 vP; void main(){vP=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
   fragmentShader:`varying vec2 vP;
    void main(){
     vec2 p=vP*vec2(1.16,1.);
     vec2 f=vec2(abs(p.x)-.12,p.y-.045+.076*sign(p.x));
     float under=exp(-dot(p,p)*15.)*.34;
     float nearFoot=exp(-dot(f*f,vec2(120.,42.)))*.47;
     gl_FragColor=vec4(.033,.049,.058,(under+nearFoot)*(1.-smoothstep(.39,.50,length(vP))));
    }`});
  contact=new PlaneGeometry(1.16,1).rotateX(-Math.PI/2);
 }
 const m=new Mesh(contact,shade);m.position.y=.018;m.renderOrder=4;return m;
}
export function avatar(scene,identity,local=false){
 const root=new Group(),body=student(identity.color||0),foot=groundShadow();
 root.name='校友 · '+identity.name;root.visible=false;root.add(body.mesh,foot);scene.add(root);
 const badge=local?null:tag(identity.name,identity.member);if(badge)root.add(badge);
 return {root,badge,update(a,dt,camera,showLabels=true){
  const [x,y,h,yaw,pitch,flags]=a;root.position.set(x,h,-y);root.rotation.y=-yaw;
  const distance=camera.position.distanceTo(root.position);
  body.mesh.visible=distance<225;
  if(body.mesh.visible)body.animate(dt,flags,pitch,x,y,h,yaw);
  foot.visible=!(flags&6)&&distance<54;
  if(badge){
   badge.visible=showLabels&&distance<72&&distance>1;
   badge.scale.setScalar(Math.max(1.12,distance*.214));badge.scale.y*=.1528;
   badge.position.y=flags&8?1.84:2.06;
  }
 },remove(){scene.remove(root);body.dispose();if(badge){badge.material.map.dispose();badge.material.dispose()}}};
}

export function campusNet(scene,{onState,getPlayer,arrive,notices}){
 const peers=new Map();let socket=null,my=null,attempts=0,retry=null,aliveAt=0,status='连接中',count=0;
 let last='',sent=-Infinity,local=null,muted=false,manual=false;
 let activityUntil=0,markersDirty=false;
 // A body is hidden beyond 225 m. Leave headroom for the chase camera and
 // short interpolated moves. A transition in either direction still paints.
 function movePeer(peer,pose){
  const old=peer.target;
  if(old&&!pose.some((v,i)=>v!==old[i]))return;
  const me=getPlayer();
  const far=a=>a&&(a[0]-me.x)**2+(a[1]-me.y)**2>245**2;
  if(me&&far(peer.current)&&far(old)&&far(pose)){
   peer.current=pose.slice();
   markersDirty=true;
  }else{
   if(!peer.current)peer.current=pose.slice();
   changed();
  }
  peer.target=pose;
 }
 function changed(){activityUntil=performance.now()+720}
 const notify=()=>{changed();onState({count,status,me:my,peers:[...peers.values()].map(v=>v.info)})};
 function add(info){
  if(!info||info.id===my?.id||peers.has(info.id))return;
  const item=avatar(scene,info);
  peers.set(info.id,{info,item,target:info.pose,current:info.pose?.slice()||null});
 }
 function clear(){for(const p of peers.values())p.item.remove();peers.clear();my=null;count=0}
 function send(now,force=false){
  const p=getPlayer();if(!p||!my||socket?.readyState!==1||(!force&&now-sent<126))return;
  const pose=JSON.stringify(encodePose(p));if(!force&&pose===last&&now-sent<54000)return;
  if(socket.bufferedAmount<16384){socket.send(pose);last=pose;sent=now}
 }
 function start(){
  clearTimeout(retry);clear();if(socket){socket.onclose=socket.onmessage=null;socket.close();socket=null}
  if(muted||manual){status='单人';notify();return}
  status=attempts?'重连中':'连接中';notify();
  const ws=new WebSocket((location.protocol==='https:'?'wss:':'ws:')+'//'+location.host+'/api/live');socket=ws;
  ws.onopen=()=>{aliveAt=Date.now()};
  ws.onmessage=e=>{
   if(ws!==socket)return;
   aliveAt=Date.now();if(e.data==='pong')return;
   const m=JSON.parse(e.data);
   if(m.release)checkRelease(m.release);
   if(m.t==='chat'){document.dispatchEvent(new CustomEvent('chatmessage',{detail:m.item}));return}
   if(m.t==='art'){document.dispatchEvent(new CustomEvent('artchange',{detail:m.item}));return}
   if(m.t==='notices'){notices(m.stamp);return}
   if(m.t==='hello'){
    notices(m.noticeStamp);document.dispatchEvent(new CustomEvent('artsync',{detail:m.artVersion}));
    clear();attempts=0;my=m.self;
    if(local)local.remove();local=avatar(scene,my,true);
    for(const info of m.peers)add(info);
    arrive?.(m.peers.map(peer=>peer.pose||[getPlayer().x,getPlayer().y,0]));
    status='在线';count=m.count;send(performance.now(),true);notify();
   }else if(m.t==='join'){add(m.player);count=m.count;notify()}
   else if(m.t==='leave'){peers.get(m.id)?.item.remove();peers.delete(m.id);count=m.count;notify()}
   else if(m.t==='move'){const p=peers.get(m.id);if(p)movePeer(p,m.pose)}
  };
  ws.onclose=()=>{
   if(socket!==ws)return;clear();status='重连中';notify();
   retry=setTimeout(start,Math.min(32000,1200*2**Math.min(5,attempts++))+Math.random()*450);
  };
  ws.onerror=()=>ws.close();
 }
 setInterval(()=>{if(socket?.readyState===1){if(Date.now()-aliveAt>68000){socket.close();return}socket.send('ping')}},26000);
 window.addEventListener('online',()=>{if(socket?.readyState!==1)start()});
 window.addEventListener('pagehide',()=>{manual=true;start()});
 window.addEventListener('pageshow',()=>{if(manual){manual=false;start()}});
 local=avatar(scene,{name:'我',color:0},true);
 return {peers,start,
  takeMarkers(){const dirty=markersDirty;markersDirty=false;return dirty},
  active:now=>now<activityUntil,pulse:now=>send(now),get me(){return my},solo(v){muted=v;start()},tick(now,dt,camera,third,labels=true){
  const p=getPlayer();if(!p)return;
  markersDirty=false;send(now);local.root.visible=!!third;
  if(third)local.update([p.x,p.y,p.z,p.facing,0,encodePose(p)[5]],dt,camera);
  const k=1-Math.exp(-dt*16);
  for(const entry of peers.values()){
   const {current:a,target:b,item}=entry;if(!a||!b)continue;
   const dist=Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
   for(let i=0;i<3;i++)a[i]+=(b[i]-a[i])*(dist>9?1:k);
   a[3]+=getAngle(b[3]-a[3])*k;a[4]+=(b[4]-a[4])*k;a[5]=b[5];
   item.root.visible=Math.hypot(a[0]-camera.position.x,a[1]+camera.position.z,Math.max(0,Math.abs(a[2]+.9-camera.position.y)-.91))>.49;
   item.update(a,dt,camera,labels);
  }
 },hideTags(){for(const p of peers.values())p.item.badge.visible=false}};
}