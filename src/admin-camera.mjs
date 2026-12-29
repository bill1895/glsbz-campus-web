// Read-only studio. This module is imported only by a visible moderation card.
// It shares the campus meshes, lights, sky, paint and clipping with the game,
// without creating a player, a live socket or an animation loop.
import {Vector3,Matrix4,Frustum,Sphere,PlaneGeometry,Mesh,MeshBasicMaterial,CanvasTexture,SRGBColorSpace} from 'three';
import {assemble,library,unpacker,lean,inflate,bitmap} from './stream.mjs';
import {preview} from './decode.mjs';
import {createStage} from './stage.mjs';
import {prepareAmbient} from './ambient.mjs';
import {surfaceIndex,frame} from './art-surfaces.mjs';
import {bounds,paintSurface} from './art-print.mjs';

const vector=a=>new Vector3().fromArray(a);
const point=(f,x,y,z=0)=>f.o.clone().addScaledVector(f.u,x).addScaledVector(f.v,y).addScaledVector(f.n,z);
const depth=n=>Math.abs(n.y)>.8?.006:.014;
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));

// A gesture may travel several metres past a narrow pillar. Fit the camera
// to the actual alpha on the matching mesh, including disconnected ends.
// This mask is only used to aim; the finished shot uses full 3D geometry.
function inkBounds(entry,clip,canvas){
 if(!clip?.length)return null;
 const {row:{art:a},b}=entry;
 const density=Math.min(384/Math.max(b.w,b.h),320);
 const w=canvas.width=Math.max(24,Math.ceil(b.w*density)),h=canvas.height=Math.max(24,Math.ceil(b.h*density));
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 paintSurface(canvas,a,b,clip);
 const data=ctx.getImageData(0,0,w,h).data;
 let l=w,t=h,r=-1,d=-1,first,last;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(!data[(y*w+x)*4+3])continue;
  if(x<l)l=x;if(x>r)r=x;if(y<t)t=y;if(y>d)d=y;
  first??=y*w+x;last=y*w+x;
 }
 if(r<0)return null;
 l=Math.max(0,l-1);r=Math.min(w,r+2);t=Math.max(0,t-1);d=Math.min(h,d+2);
 const posX=x=>b.x+b.w*(x/w-.5),posY=y=>b.y+b.h*(.5-y/h);
 return {box:{x:posX((l+r)*.5),y:posY((t+d)*.5),w:(r-l)/w*b.w,h:(d-t)/h*b.h},
  probes:[first,last].map(k=>point(entry.f,posX(k%w+.5),posY(Math.floor(k/w)+.5)))};
}
function fitted(group,parts){
 if(!parts.length)throw Error('原笔迹在模型表面之外');
 const f=frame(group.layers[0].r.art);
 let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;
 for(const {r:row,box:q} of parts){
  const axes=frame(row.art);
  for(const a of [-.5,.5])for(const d of [-.5,.5]){
   const p=point(axes,q.x+a*q.w,q.y+d*q.h).sub(f.o);
   const x=p.dot(f.u),y=p.dot(f.v);
   l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y);
  }
 }
 return {...group,layers:parts,center:point(f,(l+r)*.5,(b+t)*.5).toArray(),w:r-l,h:t-b};
}

// Fit the actual projected corners of every stroke. Test rays through the
// artwork, not just its bounding-box centre (which can land in a window).
function aim(camera,index,work,aspect,wide){
 const center=vector(work.center),{n,u,v}=frame(work.layers[0].r.art);
 const flat=n.y>.82,edges=[],samples=[];
 const {layers}=work;
 for(const {r,box:b} of layers){
  const f=frame(r.art),z=depth(f.n);
  for(const a of [-.5,.5])for(const d of [-.5,.5])edges.push(point(f,b.x+a*b.w,b.y+d*b.h,z));
 }
 const count=Math.min(5,layers.length);
 for(let i=0;i<count;i++){
  const layer=layers[Math.round(i*(layers.length-1)/Math.max(1,count-1))];
  samples.push(layer.probes[i%2]);
  if(count<=2)samples.push(layer.probes[1-i%2]);
 }
 camera.near=.023;camera.aspect=aspect;camera.fov=wide?49:39;
 const size=Math.max(work.w/aspect,work.h);
 const envelope=wide?Math.max(4.2,size*2.85):Math.max(.48,size*1.59);
 const distance=envelope/(2*Math.tan(camera.fov*Math.PI/360));
 const pos=new Vector3(),p=new Vector3();
 const choices=flat?[[0,wide?-1.07:-.37,1],[0,0,.92],[0,-.3,.57],[.36,-.18,.74],[-.36,-.18,.74],[0,0,.41]]:
  [[wide?.56:.18,wide?.18:.069,1],[0,0,.9],[0,0,.58],[-.46,.06,.86],[.43,.1,.76],[0,.52,.76],[0,0,.36]];
 let best;
 for(const [x,y,d] of choices){
  pos.copy(center).addScaledVector(n,distance*d).addScaledVector(u,x*distance*d).addScaledVector(v,y*distance*d);
  if(pos.y<.09)pos.y=.09;
  camera.position.copy(pos);camera.up.copy(v);camera.lookAt(center);
  camera.zoom=1;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
  let edge=0;
  for(const pt of edges){
   p.copy(pt).project(camera);
   if(p.z<=-1||p.z>=1){edge=Infinity;break}
   edge=Math.max(edge,Math.abs(p.x),Math.abs(p.y));
  }
  if(!(edge>0&&Number.isFinite(edge)))continue;
  camera.zoom=Math.min(1.13,size/envelope/edge);
  camera.updateProjectionMatrix();
  let clear=0;
  for(const sample of samples){
   if(sample.distanceTo(pos)>47.5){clear++;continue}
   p.copy(sample).project(camera);
   const hit=index.pick(p.x,-p.y);
   if(hit&&vector(hit.o).distanceTo(sample)<.085)clear++;
  }
  if(!best||clear>best.clear)best={clear,pos:pos.clone(),zoom:camera.zoom};
  if(clear===samples.length)break;
 }
 if(!best)throw Error('无法容纳完整画面');
 camera.position.copy(best.pos);camera.lookAt(center);camera.zoom=best.zoom;
 camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
 return {center,distance:center.distanceTo(best.pos),blocked:best.clear===0};
}

async function resource(entry,signal){
 const r=await fetch(entry.file,{signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),priority:'low'});
 if(!r.ok)throw Error('校园分区加载失败');
 const buf=await r.arrayBuffer();
 if(entry.bytes!==buf.byteLength)throw Error('校园分区长度不符');
 if(crypto.subtle){
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',buf));
  const short=Array.from(hash.subarray(0,10),b=>b.toString(16).padStart(2,'0')).join('');
  if(!entry.file.includes(short))throw Error('校园分区校验失败');
 }
 return buf;
}

export async function createStudio(signal,photo){
 if(!window.WebGL2RenderingContext)throw Error('设备不支持 WebGL 2');
 const response=await fetch(__SCENE__,{signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])});
 if(!response.ok)throw Error('校园信息读取失败');
 const config=await response.json(),{stream}=config;
 if(stream.version!==3||stream.source!==config.digest)throw Error('校园版本不匹配');
 config.lean=lean;
 const boot=await inflate(await resource(stream.base,signal));
 const {sky}=preview(new Uint8Array(boot),stream.palette);
 const skyMap=await bitmap(sky);
 signal.throwIfAborted();
 const output=document.createElement('canvas');
 let stage;
 try{stage=createStage(output,config,skyMap)}
 catch(error){skyMap.dispose();skyMap.image?.close?.();throw error}
 const {renderer,camera,scene}=stage;
 // The picking interface expects CSS pixels. A detached canvas has no
 // layout, so give it a normalized -1..1 viewport for exact ray tests.
 const index=stage.surfaces=surfaceIndex({camera,renderer:{domElement:{
  getBoundingClientRect:()=>({left:-1,top:-1,width:2,height:2})
 }}},config);
 const decoder=unpacker(),materials=library(stream.palette),quad=new PlaneGeometry(1,1);
 const separate=materials.flatMap((m,i)=>m.transparent||m.name==='水'?[i]:[]);
 const tints=Object.fromEntries(materials.flatMap((m,i)=>/^叶(?:[0-9]|1[0-6]|18|19|20|25)$/.test(m.name)?[[i,m.color.toArray()]]:[]));
 const putAO=prepareAmbient(renderer,stream.occlusion.shape);
 const light=putAO?resource(stream.occlusion,signal).then(inflate).then(buf=>{
  if(!signal.aborted)putAO(new Uint8Array(buf));
 }).catch(()=>{}):null;
 let closed=false;
 function dispose(){
  if(closed)return;
  closed=true;decoder.stop();
  const resources=new Set([skyMap,quad,stage.environment,...materials]);
  scene.traverse(m=>{
   if(m.isInstancedMesh)m.dispose();
   if(m.isLight)m.shadow?.dispose();
   resources.add(m.geometry);resources.add(m.material);resources.add(m.material?.map);
  });
  for(const resource of resources){resource?.dispose?.();resource?.image?.close?.()}
  renderer.dispose();renderer.forceContextLoss();output.width=output.height=1;
 }
 signal.addEventListener('abort',dispose,{once:true});
 async function load(tile){
  const meta={name:tile.name,key:tile.file+'@0',length:tile.raw,faces:tile.faces,separate};
  if(tile.name==='trees'){meta.tints=tints;meta.key+=':'+JSON.stringify(tints)}
  const data=await decoder.unpack(meta,()=>resource(tile,signal));
  signal.throwIfAborted();
  tile.root=await assemble(tile,data,materials,stage);
  stage.invalidate();renderer.shadowMap.needsUpdate=true;
 }
 // Only assemble regions in reach of this shot. Do not fetch the distant
 // city, suburbs or karst panorama for a close-up of a wall or a road.
 async function prepare(work){
  const [x,,z]=work.center,range=32+Math.hypot(work.w,work.h)*2;
  const todo=stream.tiles.filter(t=>!t.root&&(t.name===work.layer||
   ['streets','decor','trees'].includes(t.name)||
   !['city','suburb','hills'].includes(t.name)&&Math.hypot(t.x-x,t.z-z)<t.r+range));
  async function next(){
   while(todo.length){signal.throwIfAborted();await load(todo.shift())}
  }
  const done=await Promise.allSettled(Array.from({length:lean?1:3},next));
  decoder.stop();
  if(!index.loaded.has(work.layer))throw done.find(p=>p.status==='rejected')?.reason||Error('表面未载入');
  await light;
  return done.some(p=>p.status==='rejected');
 }

 const matrix=new Matrix4(),frustum=new Frustum();
 // A browser snapshot has one depth buffer. Other authors and posters are
 // rendered in the same world positions and ID order as in the campus.
 function place(entry,side,image,clip){
  const {art:a,id}=entry.row,b=entry.b,{o,u,v,n}=entry.f;
  if(!clip?.length)return null;
  const res=Math.min(side/Math.max(b.w,b.h),a.kind==='poster'?1400:Math.min(1900,Math.max(205,14/a.width)));
  const c=document.createElement('canvas');
  c.width=Math.max(8,Math.ceil(b.w*res));c.height=Math.max(8,Math.ceil(b.h*res));
  paintSurface(c,image?{...a,_image:image}:a,b,clip);
  const texture=new CanvasTexture(c);texture.colorSpace=SRGBColorSpace;texture.anisotropy=4;
  const mesh=new Mesh(quad,new MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,
   polygonOffset:true,polygonOffsetFactor:-.55,polygonOffsetUnits:-2,toneMapped:false}));
  mesh.position.copy(o).addScaledVector(u,b.x).addScaledVector(v,b.y).addScaledVector(n,depth(n));
  mesh.quaternion.setFromRotationMatrix(matrix.makeBasis(u,v,n));
  mesh.scale.set(b.w,b.h,1);mesh.renderOrder=20+id;
  mesh.updateMatrix();mesh.matrixAutoUpdate=false;
  scene.add(mesh);return mesh;
 }
 const props=new WeakMap(),mask=document.createElement('canvas');
 function patch(node){
  const {row,b,radius}=node;
  return index.patch(row.art,Math.hypot(b.x,b.y)+radius+.05);
 }
 function describe(row){
  if(props.has(row))return props.get(row);
  const b=bounds(row.art),f=frame(row.art),radius=Math.hypot(b.w,b.h)/2;
  const entry={row,b,f,radius,sphere:new Sphere(point(f,b.x,b.y,depth(f.n)),radius+.03)};
  props.set(row,entry);return entry;
 }
 async function shoot(work,rows,width,height,wide,current,incomplete){
  signal.throwIfAborted();
  if(!current())return;
  renderer.setDrawingBufferSize(width,height,1);
  const regions=new Map(),parts=[];
  let tick=performance.now();
  for(const {r} of work.layers){
   const node=describe(r);
   if(node.ink===undefined){
    const clip=patch(node);regions.set(r.id,clip);
    node.ink=inkBounds(node,clip,mask);
   }
   if(node.ink)parts.push({r,...node.ink});
   if(performance.now()-tick>10){await pause();if(!current())return;tick=performance.now()}
  }
  const subject=fitted(work,parts);
  const pose=aim(camera,index,subject,width/height,wide);
  frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
  const required=new Set(work.layers.map(l=>l.r.id)),entries=[];
  let budget=0,painted=0;
  const pixels=height*.5*camera.projectionMatrix.elements[5];
  for(const row of rows){
   if(!index.loaded.has(row.art.layer))continue;
   const node=describe(row),{b,f,sphere}=node;
   if(!required.has(row.id)&&(!frustum.intersectsSphere(sphere)||
    camera.position.clone().sub(f.o).dot(f.n)<-.03||camera.position.distanceTo(sphere.center)>115+sphere.radius))continue;
   const scale=pixels/Math.max(.15,camera.position.distanceTo(sphere.center)-node.radius*.3);
   const length=scale*Math.max(b.w,b.h);
   if(!required.has(row.id)&&length<1)continue;
   const side=Math.max(48,Math.min(row.art.kind==='poster'?1024:768,Math.ceil(length*1.6)));
   budget+=side*side*Math.min(b.w,b.h)/Math.max(b.w,b.h);
   entries.push({node,side,needsPhoto:row.art.photo&&(length>14||required.has(row.id))});
  }
  const ratio=Math.min(1,Math.sqrt((lean?2.4e6:6e6)/Math.max(1,budget)));
  const meshes=[];
  try{
   await Promise.all(entries.map(async e=>{
    if(!e.needsPhoto)return;
    try{e.image=await photo(e.node.row.art.photo)}
    catch(err){if(required.has(e.node.row.id))throw err;incomplete=true}
   }));
   let start=performance.now();
   for(const {node,side,image} of entries){
    if(!current())return;
    const mesh=place(node,Math.max(24,Math.round(side*ratio)),image,regions.get(node.row.id)||patch(node));
    if(mesh){meshes.push(mesh);if(required.has(node.row.id))painted++}
    if(performance.now()-start>10){await pause();start=performance.now()}
   }
   if(!current())return;
   if(!painted)throw Error('此处已没有对应的墙面或地面');
   stage.render(pose.center,pose.distance,true);
   if(renderer.getContext().isContextLost())throw Error('图形设备不可用');
   // Copy synchronously before WebGL discards the frame.
   const copy=document.createElement('canvas');
   copy.width=width;copy.height=height;
   copy.getContext('2d',{alpha:false}).drawImage(output,0,0);
   const view={eye:camera.position.toArray(),planes:frustum.planes.map(p=>[...p.normal.toArray(),p.constant])};
   return {image:copy,view,incomplete,blocked:pose.blocked||painted!==required.size,
    subject:{center:subject.center,w:subject.w,h:subject.h}};
  }finally{
   for(const mesh of meshes){
    mesh.removeFromParent();mesh.material.map.dispose();mesh.material.dispose();
   }
  }
 }
 return {prepare,shoot,dispose};
}
