import {PlaneGeometry,Mesh,MeshBasicMaterial,CanvasTexture,SRGBColorSpace,Matrix4,Vector3,Frustum,Sphere} from 'three';
import {surfaceIndex,frame} from './art-surfaces.mjs';
import {getPhoto,rememberPhoto,submission} from './poster-photo.mjs';
import {bounds,paintSurface} from './art-print.mjs';
import {api,toast} from './ui.mjs';
import {mobileInk,inkBlock} from './mobile-ink.mjs';
import {inkReader} from './ink-client.mjs';

// Reuse the exact brush padding of the editor and admin renderer without
// materializing the full path of a stroke outside the camera.
function loadedBounds(a){
 if(!a._inkBounds)return bounds(a);
 const [l,b,r,t]=a._inkBounds;
 return bounds({kind:a.kind,width:a.width,pts:[[l,b],[r,t]]});
}

export function gallery(stage,config,net,enabled=true){
 const pending=new Set(),readInk=inkReader();
 const index=stage.surfaces=surfaceIndex(stage,config),quad=new PlaneGeometry(1,1);
 const records=new Map(),versions=new Map(),last=new Vector3(Infinity,0,0),frustum=new Frustum();
 const mat=new Matrix4(),center=new Vector3(),area=new Sphere(),{scene,camera,invalidate}=stage;
 let cursor=0,syncing=false,again=false,queue=Promise.resolve(),draft=null,scheduled=0,local=0;
 let dirty=true,readyLayers=-1,lastYaw=0,lastPitch=0,lastZoom=0,waiting=[],bytes=0;
 const atlas=config.lean?mobileInk(scene):null;
 let settle=0,refine=false;
 const limit=(config.lean?24:64)*1024*1024;
 function remove(m){
  if(!m)return;
  atlas?.untrack(m);scene.remove(m);const t=m.material.map;
  bytes-=m.userData.bytes||0;t.dispose();m.material.dispose();
 }
 function draw(a,order,clip,side=640,previous=null){
  if(!clip?.length){remove(previous);return null}
  const {o,n,u,v}=frame(a),b=bounds(a);
  const res=Math.min(side/Math.max(b.w,b.h),a.kind==='poster'?1400:Math.min(1900,Math.max(205,14/a.width)));
  // A 32 px bucket wastes most of a small stroke's canvas. Keep coarser
  // steps for larger surfaces so moving a pen still reuses its texture.
  const length=x=>{
   const px=x*res,step=px<=64?8:32;
   return Math.max(16,Math.ceil(px/step)*step);
  };
  const w=length(b.w),h=length(b.h);
  let m=previous,c=m?.material.map.image;
  if(atlas&&m?.userData.inkId&&a.kind!=='poster'&&c.width===w&&c.height===h)return m;
  if(!c||c.width!==w||c.height!==h){
   remove(previous);
   c=document.createElement('canvas');c.width=w;c.height=h;
   const texture=new CanvasTexture(c);texture.colorSpace=SRGBColorSpace;
   texture.anisotropy=4;
   m=new Mesh(quad,new MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-.55,polygonOffsetUnits:-2,toneMapped:false}));
   m.userData.bytes=w*h*10;bytes+=m.userData.bytes;
   scene.add(m);
  }
  paintSurface(c,a,b,clip);m.material.map.needsUpdate=true;
  m.position.copy(o).addScaledVector(u,b.x).addScaledVector(v,b.y).addScaledVector(n,Math.abs(n.y)>.8?.006:.014);
  m.quaternion.setFromRotationMatrix(mat.makeBasis(u,v,n));
  m.scale.set(b.w,b.h,1);m.renderOrder=order;m.name='校园涂鸦 '+order;
  m.updateMatrix();m.matrixAutoUpdate=false;return m;
 }
 function redraw(){
  scheduled=0;
  if(!draft)return;
  draft.mesh=draw(draft.art,2e10+local,draft.clip,draft.ghost?384:512,draft.mesh);
  if(draft.mesh)draft.mesh.material.opacity=draft.ghost?.68:1;
  invalidate();
 }
 function preview(a,ghost=false){
  if(!draft||draft.art!==a||draft.ghost!==ghost){
   const radius=ghost?(a.kind==='poster'?a.width*1.35:a.width)+.04:a.kind==='poster'?6:18;
   draft={art:a,ghost,mesh:draft?.mesh,clip:index.patch(a,radius)};
  }
  if(ghost){cancelAnimationFrame(scheduled);redraw()}
  else if(!scheduled)scheduled=requestAnimationFrame(redraw);
 }
 function cancel(){
  cancelAnimationFrame(scheduled);scheduled=0;
  if(draft){remove(draft.mesh);draft=null;invalidate()}
 }
 function apply(item){
  if(!item||item.rev<=(versions.get(item.id)||0))return;
  versions.set(item.id,item.rev);
  const prev=records.get(item.id);
  if(prev)remove(prev.mesh);
  if(item.art){
   const b=loadedBounds(item.art),radius=Math.hypot(b.x,b.y)+Math.hypot(b.w,b.h)*.5+.05;
   records.set(item.id,{id:item.id,rev:item.rev,art:item.art,radius,long:Math.max(b.w,b.h),mesh:null});
  }else records.delete(item.id);
  dirty=true;invalidate();
 }
 function post(command=''){
  const copy=command?null:draft;
  if(!enabled||!command&&(!copy||copy.ghost))return;
  if(copy){
   cancelAnimationFrame(scheduled);if(scheduled||!copy.mesh)redraw();
   draft=null;local++;
   if(!copy.mesh){toast('请换一处平整的墙面或地面');return}
   pending.add(copy.mesh);
  }
  queue=queue.then(async()=>{
   try{
    const {item}=await api(command?'art/'+command:'art',copy?submission(copy.art):{});
    if(copy?.art._image)rememberPhoto(item.art?.photo,copy.art._image);
    apply(item);
    if(command)toast(command==='redo'?'已重做':'已撤回上一笔',1200);
   }catch(e){toast(e.message)}
   finally{pending.delete(copy?.mesh);remove(copy?.mesh);invalidate()}
  });
 }
 function setVisible(show){
  if(enabled===show)return;
  enabled=show;dirty=true;
  for(const m of pending)m.visible=show;
  if(!enabled){
   cancel();waiting=[];clearTimeout(settle);refine=false;
   for(const r of records.values()){remove(r.mesh);r.mesh=null}
   atlas?.flush();
  }else sync();
  invalidate();
 }
 async function sync(){
  if(!enabled)return;
  if(syncing){again=true;return}
  syncing=true;
  try{
   do{
    again=false;
    const r=await readInk(cursor);
    if(!enabled)return;
    for(const item of r.items)apply(item);
    cursor=r.cursor;again ||=r.more;
   }while(again);
  }catch{setTimeout(()=>{if(!document.hidden)sync()},12000)}
  finally{syncing=false}
 }
 document.addEventListener('artchange',e=>{
  if(!enabled)return;
  const item=e.detail;
  apply(item);
  if(item.rev===cursor+1&&!syncing)cursor=item.rev;
  else if(item.rev>cursor)sync();
 });
 document.addEventListener('artsync',e=>{if(e.detail!==cursor)sync()});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
 setInterval(()=>{if(!document.hidden&&!net.me)sync()},12000);
 // A stored stroke and its wall never move. Reuse short clipping paths
 // through zoom changes; cap retained fragments on detailed façades.
 function clipping(r){
  if(r.clip)return r.clip;
  const patch=index.patch(r.art,r.radius);
  if(patch&&patch.length<=16)r.clip=patch;
  return patch;
 }
 function tick(){
  if(!enabled||!records.size){waiting=[];atlas?.flush();return}
  const pos=camera.position,zoom=camera.zoom,rot=camera.rotation;
  if(dirty||readyLayers!==index.loaded.size||last.distanceToSquared(pos)>.5||lastZoom!==zoom||
     Math.abs(lastYaw-rot.y)>.07/zoom||Math.abs(lastPitch-rot.x)>.07/zoom){
   const now=performance.now(),moving=atlas&&!refine&&zoom===lastZoom&&
    (last.distanceToSquared(pos)>.5||lastYaw!==rot.y||lastPitch!==rot.x);
   refine=false;
   dirty=false;readyLayers=index.loaded.size;last.copy(pos);lastYaw=rot.y;lastPitch=rot.x;lastZoom=zoom;
   camera.updateMatrixWorld(true);
   frustum.setFromProjectionMatrix(mat.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
   const range=Math.min(520,115*zoom);
   waiting=[];const spare=[],front=[];
   const factor=stage.renderer.domElement.height*.5*camera.projectionMatrix.elements[5];
   let demand=0;
   for(const r of records.values()){
    const a=r.art;
    if(!index.loaded.has(a.layer)||r.empty)continue;
    center.fromArray(a.o);
    const d=r.distance=center.distanceTo(pos);
    const n=a.n,side=(pos.x-center.x)*n[0]+(pos.y-center.y)*n[1]+(pos.z-center.z)*n[2];
    const visible=side>-.03&&d<range+r.radius&&frustum.intersectsSphere(area.set(center,r.radius+Math.max(1.2,d*.15/zoom)));
    if(visible){
     // Size to projected pixels. Only load a photograph when it can be seen.
     const pixels=r.long*factor/Math.max(.5,d-.35*r.radius);
     const max=a.kind==='poster'?1024:768;
     r.request=Math.min(max,Math.max(64,2**Math.ceil(Math.log2(pixels*1.6))));
     r.needsPhoto=!!a.photo&&pixels>14;r.projected=pixels;r.seen=now;
     demand+=r.request*r.request*10;front.push(r);
    }else if(r.mesh)spare.push(r);
   }
   const scale=Math.min(1,Math.sqrt(limit/Math.max(1,demand)));
   let deferred=false;
   for(const r of front){
    r.side=Math.max(48,Math.round(r.request*scale/32)*32);
    const update=!r.mesh||r.needsPhoto&&!r.imageRequested;
    const enlarge=r.side>r.size*1.22,shrink=r.size>r.side*2.15;
    // Keep an already pixel-dense stroke stable during a pan. A single
    // idle update restores the usual oversampling after motion stops.
    if(!update&&moving&&(enlarge||shrink)&&r.projected<=r.size*1.08&&bytes<=limit){
     deferred=true;continue;
    }
    if(update||enlarge||shrink)waiting.push(r);
   }
   if(moving||deferred){
    clearTimeout(settle);settle=0;
    if(deferred||bytes>limit*.75)settle=setTimeout(()=>{if(enabled){refine=true;dirty=true;invalidate()}},220);
   }
   for(const r of spare.sort((a,b)=>b.distance-a.distance)){
    const cold=!atlas||now-r.seen>1500;
    if(r.distance>range+30||bytes>limit||cold&&bytes>limit*.75){remove(r.mesh);r.mesh=null}
   }
   if(atlas&&waiting.length>3){
    const nearest=new Map();
    for(const r of waiting){
     const key=inkBlock(r.id);nearest.set(key,Math.min(r.distance,nearest.get(key)??Infinity));
    }
    waiting.sort((a,b)=>nearest.get(inkBlock(b.id))-nearest.get(inkBlock(a.id))||b.id-a.id);
   }else waiting.sort((a,b)=>b.distance-a.distance);
  }
  const until=performance.now()+(atlas?2.45:4);
  while(waiting.length){
   const r=waiting.pop();
   const old=r.mesh;
   r.mesh=draw(r.art,20+r.id,clipping(r),r.side,old);r.empty=!r.mesh;r.size=r.side;
   if(r.mesh&&r.mesh!==old)atlas?.track(r.id,r.mesh,r.art.kind==='poster');
   r.imageRequested=r.needsPhoto;
   if(r.mesh&&r.needsPhoto){
    const current=r.mesh;
    getPhoto(r.art.photo).then(image=>{
     if(r.mesh!==current||records.get(r.id)!==r)return;
     const map=current.material.map;
     paintSurface(map.image,{...r.art,_image:image},bounds(r.art),clipping(r));
     map.needsUpdate=true;invalidate();
    }).catch(()=>{if(r.mesh===current)r.imageRequested=false});
   }
   if(performance.now()>until)break;
  }
  atlas?.flush();
  if(waiting.length)invalidate();
 }
 return {index,tick,preview,post,cancel,sync,setVisible};
}
