import {CanvasTexture,RepeatWrapping,Mesh,Group,MeshStandardMaterial,MeshLambertMaterial,DoubleSide,FrontSide,BufferAttribute,BufferGeometry,InstancedMesh,IcosahedronGeometry,CylinderGeometry,Object3D,Color,Texture,SRGBColorSpace,Matrix4,Sphere,Vector3} from 'three';
import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import {lightCampus,sceneCounts} from './static.mjs';
import {sprays} from './sprays.mjs';
import {prepareAmbient,installLight} from './ambient.mjs';
import {decode} from './decode.mjs';
import {prepareScene} from './prepare.mjs';
import {readCache,saveCache} from './cache.mjs';
export const lean=matchMedia('(pointer:coarse)').matches||/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||navigator.deviceMemory<=4||!!navigator.connection?.saveData;
export async function inflate(buf){
 if(globalThis.DecompressionStream)return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 return gunzipSync(new Uint8Array(buf)).slice().buffer;
}

export async function bitmap(bytes,color=false){
 const blob=new Blob([bytes],{type:'image/webp'});
 let image;
 if(globalThis.createImageBitmap){
  try{image=await createImageBitmap(blob,{colorSpaceConversion:'none'})}catch{}
 }
 if(!image){
  const url=URL.createObjectURL(blob);
  try{image=new Image();image.src=url;await image.decode()}finally{URL.revokeObjectURL(url)}
 }
 const tex=new Texture(image);tex.flipY=false;
 if(color)tex.colorSpace=SRGBColorSpace;
 else tex.wrapS=RepeatWrapping;
 tex.needsUpdate=true;return tex;
}
function geometry(p,rgb,material){
 const geo=new BufferGeometry();
 geo.setAttribute('position',new BufferAttribute(p,3));
 geo.setAttribute('color',new BufferAttribute(rgb,3,true));
 geo.computeVertexNormals();geo.computeBoundingSphere();
 const mesh=new Mesh(geo,material);
 mesh.castShadow=mesh.receiveShadow=true;mesh.matrixAutoUpdate=false;return mesh;
}
function plant(root,trees){
 const rows=trees.filter(([x,y,z,r,h])=>r>8&&x>-26000&&x<24500&&z<14600&&z> -56000);
 const trunks=rows.filter(t=>t[4]>260);
 // One shared, mipmapped canopy pattern for every lightweight tree.
 const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.fillStyle='#b0b0b0';ctx.fillRect(0,0,256,256);
 let rand=3817;const noise=()=>((rand=Math.imul(1664525,rand)+1013904223>>>0)/4294967296);
 for(let i=0;i<4600;i++){
  const v=Math.floor(93+noise()*162),r=i<850?11:3.6;
  ctx.fillStyle='rgb('+v+','+v+','+v+')';ctx.beginPath();
  ctx.ellipse(noise()*256,noise()*256,r,.52*r,noise()*3,0,6.284);ctx.fill();
 }
 const leaf=new CanvasTexture(canvas);leaf.wrapS=leaf.wrapT=RepeatWrapping;leaf.repeat.set(3,1.5);
 const mat=new MeshLambertMaterial({color:0xffffff,map:leaf});
 const crowns=new InstancedMesh(new IcosahedronGeometry(1,0),mat,rows.length+2*trunks.length);
 const stems=new InstancedMesh(new CylinderGeometry(.58,1,1,5),new MeshLambertMaterial({color:0x68543f}),trunks.length);
 const obj=new Object3D(),col=new Color();
 let i=0,j=0;
 for(const row of rows){
  const [x,y,z,r,h]=row.map(n=>n/100);
  const seed=Math.abs(Math.sin(x*21+z*53)),tall=h>2.6;
  const rh=tall?Math.min(h*.318,Math.max(.39,(h-2.65)*.48),Math.max(r*.67,h*.25)):h*.54;
  if(tall){
   obj.position.set(x,y+h*.39,z);obj.rotation.set(0,seed*5,0);
   const w=Math.min(.24,h*.021);
   obj.scale.set(w,h*.78,w);obj.updateMatrix();stems.setMatrixAt(j++,obj.matrix);
  }
  for(let k=0;k<(tall?3:1);k++){
   const angle=seed*6+k*2.7,offset=k?r*.47:0;
   obj.position.set(x+Math.cos(angle)*offset,y+h-rh-(k?rh*.21:0),z+Math.sin(angle)*offset);
   obj.rotation.set(.08,angle,.14*seed);
   const s=k?.68:1;
   obj.scale.set(r*s,rh*s,r*s*.96);obj.updateMatrix();crowns.setMatrixAt(i,obj.matrix);
   col.setHSL(.265+seed*.062,.41+seed*.11,.068+seed*.049-.006*k);crowns.setColorAt(i++,col);
  }
 }
 crowns.castShadow=crowns.receiveShadow=stems.castShadow=stems.receiveShadow=true;
 root.add(crowns,stems);
}

// The main thread never keeps a full uncompressed GLB. Transfer each decoded
// buffer once, and reuse geometry across all matrices of a given mesh.
function unpacker(){
 let worker,serial=0,unavailable=false;
 const queue=new Map();
 function stop(){worker?.terminate();worker=null}
 function start(){
  const url=URL.createObjectURL(new Blob([__UNPACK__],{type:'text/javascript'}));
  try{
   worker=new Worker(url);
   worker.onmessage=({data})=>{
    const cb=queue.get(data.id);
    if(!cb)return;
    if(data.miss){cb.load();return}
    queue.delete(data.id);
    if(data.error)cb.reject(Error(data.error));else cb.resolve(data);
   };
   worker.onerror=e=>{e.preventDefault();stop();unavailable=true;
    for(const cb of queue.values())cb.reject(Error('Worker stopped'));queue.clear()};
  }catch{unavailable=true}finally{URL.revokeObjectURL(url)}
 }
 async function unpack(meta,load){
  if(!worker&&!unavailable)start();
  if(unavailable)return prepareScene(decode(new Uint8Array(await inflate(await load()))),meta.name,meta.separate,meta.tints);
  return new Promise((resolve,reject)=>{
   const id=++serial;
   queue.set(id,{resolve,reject,load:async()=>{
    try{
     const bytes=await load();
     if(queue.has(id))worker.postMessage({id,bytes,meta},[bytes]);
    }catch(e){queue.delete(id);reject(e)}
   }});
   worker.postMessage({id,meta});
  });
 }
 return {unpack,stop};
}
function library(palette){
 return palette.map(([name,r,g,b,alpha,roughness,metalness,double,emissive])=>{
  if(/^叶\d+$/.test(name)){roughness=.93;r*=.815;g*=.86;b*=.89}
  if(name==='旧桃石'||name==='浅桃石'||name==='红花岗'){r*=.925;b*=1.12}
  if(name==='沥青'||name==='老路'||name==='混凝土'){r*=.865;g*=.919;b*=1.055}
  if(name==='球草'){r*=1.11;g*=.86;b*=.83}
  if(name==='胶跑'){r*=.88;g*=.90;b*=1.20}
  const m=new MeshStandardMaterial({name,color:new Color(r,g,b),roughness,metalness,side:double?DoubleSide:FrontSide,
    opacity:alpha,transparent:alpha<1,depthWrite:alpha>=1});
  if(emissive)m.emissive.fromArray(emissive);return m;
 });
}
// Immutable campus buffers already have their bounds and normals. On lean
// devices discard the duplicate CPU array only after the actual GPU upload.
// Keep instance matrices and animated geometry readable. IndexedDB stores an
// independent copy; a lost WebGL context is rebuilt by the viewer's reload.
function uploaded(){this.array=null}
function staticAttribute(data,n,normalized=false,keep=false){
 const attr=new BufferAttribute(data,n,normalized);
 if(lean&&!keep)attr.onUpload(uploaded);
 return attr;
}
async function assemble(tile,data,materials,stage){
 const root=new Group();root.name=tile.name;
 const map=data.texture?await bitmap(data.texture,true):null;
 const grove=tile.name==='trees',surroundings=tile.name==='suburb',seeds=new Group(),mat=new Matrix4();
 let counter=0,foliageMat;
 for(const {name,mats,parts}of data.list){
  const prototypes=parts.map(({p,i,m,n,uv,sphere,color})=>{
   const geo=new BufferGeometry();
   geo.setAttribute('position',staticAttribute(p,3,false,grove));
   geo.setAttribute('normal',staticAttribute(n,3,true,grove));
   geo.boundingSphere=new Sphere(new Vector3().fromArray(sphere),sphere[3]);
   geo.setIndex(staticAttribute(i,1,false,grove));
   if(uv){geo.setAttribute('uv',staticAttribute(uv,2,false,grove));materials[m].map=map}
   if(color){
    if(!foliageMat){
     foliageMat=materials[m].clone();foliageMat.vertexColors=true;foliageMat.color.setRGB(1,1,1);
    }
    geo.setAttribute('color',staticAttribute(color,3,true));
    return {geo,material:foliageMat};
   }
   return {geo,material:materials[m]};
  });
  if(typeof __MOBILE_RENDER__!=='undefined'&&lean){
   for(let j=0;j<parts.length;j++)if(parts[j].regions)prototypes[j].geo.userData.regions=parts[j].regions;
  }
  if(grove){
   const group=new Group();group.userData.placements=mats;group.name=name;
   for(const {geo,material}of prototypes){const leaf=new Mesh(geo,material);leaf.name=name;group.add(leaf)}
   seeds.add(group);
  }
  // Avoid instantiating tens of thousands of temporary Mesh objects.
  if(mats.length>=32&&!prototypes.some(p=>p.material.transparent)){
   const zones=new Map(),span=grove?176:surroundings?420:119;
   for(let j=0;j<mats.length;j+=16){
    const key=Math.floor((mats[j+12]+95)/span)+','+Math.floor((mats[j+14]+48)/span);
    if(!zones.has(key))zones.set(key,[]);zones.get(key).push(j);
   }
   for(const indices of zones.values())for(const {geo,material}of prototypes){
    const mesh=new InstancedMesh(geo,material,indices.length);
    mesh.name=name;
    for(let k=0;k<indices.length;k++)mesh.setMatrixAt(k,mat.fromArray(mats,indices[k]));
    mesh.computeBoundingSphere();root.add(mesh);
   }
   continue;
  }
  for(let j=0;j<mats.length;j+=16){
   const o=new Group();o.name=name;o.matrix.fromArray(mats,j);o.matrixAutoUpdate=false;
   for(const {geo,material}of prototypes){
    const child=new Mesh(geo,material);child.name=name;child.matrixAutoUpdate=false;
    o.add(child);
   }
   root.add(o);
   if(++counter%450===0)await new Promise(r=>setTimeout(r,0));
  }
 }
 let foliage;
 if(grove){
  const key={name:'sprigs',key:tile.file+'@2'};
  const card=await readCache(key);
  foliage=sprays(seeds,card?.list);
  if(!card)saveCache(key,{list:foliage.baked,bytes:Object.values(foliage.baked).reduce((a,r)=>a+r.index.byteLength+Object.values(r.attrs).reduce((s,[attr])=>s+attr.byteLength,0),0)});
  else performance.mark('sprigs-cache-hit');
 }

 if(typeof __MOBILE_RENDER__!=='undefined'&&lean)root.userData.cover=data.cover;
 lightCampus(root);
 stage.surfaces?.add(tile.name,root);
 const counts=sceneCounts(root);
 if(counts.triangles!==tile.faces)throw Error('校园模型面数不符 '+tile.name);
 if(foliage){stage.leaves(foliage);performance.mark('campus-sprigs',{detail:{models:foliage.count}})}
 stage.scene.add(root);
 if(tile.name==='bank')stage.water(root);
 tile.triangles=counts.triangles;tile.draws=counts.draws;
 return root;
}
function releasePreview(root){
 root.removeFromParent();const disposing=new Set();
 root.traverse(o=>{
  if(o.geometry)disposing.add(o.geometry);
  if(o.material){disposing.add(o.material);if(o.material.map)disposing.add(o.material.map)}
  if(o.isInstancedMesh)o.dispose();
 });
 for(const object of disposing)object.dispose();
}
// Coarse and precise layers use exactly the same coverage. A finished region
// replaces only its own preview, including its corresponding tree instances.
export function startStream(stage,manifest,items,binary){
 const {palette,tiles,occlusion}=manifest;
 const putAO=prepareAmbient(stage.renderer,occlusion.shape);
 const materials=library(palette),decoder=unpacker();
 const tints=Object.fromEntries(materials.flatMap((m,i)=>/^叶(?:[0-9]|1[0-6]|18|19|20|25)$/.test(m.name)?[[i,m.color.toArray()]]:[]));
 const separate=materials.flatMap((m,i)=>m.transparent||m.name==='水'?[i]:[]);
 const sides=typeof __MOBILE_RENDER__!=='undefined'&&lean?
  materials.map((m,i)=>separate.includes(i)||tints[i]||m.alphaTest||m.transmission||!m.depthWrite||m.opacity<1?0:m.side===DoubleSide?2:1):null;
 let shadowTimer;
 function changed(){
  stage.invalidate();
  clearTimeout(shadowTimer);
  shadowTimer=setTimeout(()=>{stage.renderer.shadowMap.needsUpdate=true;stage.invalidate()},120);
 }
 const lowMat=new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.88,flatShading:true});
 lowMat.onBeforeCompile=installLight;lowMat.customProgramCacheKey=()=> 'campus-preview';
 for(const t of tiles){
  const it=items.find(i=>i.name===t.name),root=t.preview=new Group();
  if(it.p.length)root.add(geometry(it.p,it.rgb,lowMat.clone()));
  if(it.p.length){root.children[0].material.onBeforeCompile=installLight;root.children[0].material.customProgramCacheKey=()=> 'campus-preview'}
  if(it.trees.length)plant(root,it.trees);
  root.name='预览 · '+t.name;stage.scene.add(root);
 }
 // Image quality never participates in selection, decode or eviction. A
 // constrained device limits concurrent work, not the final set of meshes.
 let live=false,active=0,done=false,lit=!putAO,aoLoading=false;
 let nextLight=0;
 const network=navigator.connection,link=network?.effectiveType;
 const constrained=network?.saveData||link==='slow-2g'||link==='2g'||
   navigator.deviceMemory<=4||navigator.hardwareConcurrency<=2||!globalThis.Worker;
 const distance=t=>Math.hypot(t.x-stage.camera.position.x,t.z-stage.camera.position.z);
 // Overlap downloads on capable phones, sharing the existing decode worker.
 // A constrained device or an interrupted stream falls back to one request.
 let parallel=constrained?1:lean||link==='3g'?2:3;
 function score(t){
  if(t.name==='streets')return 37;
  if(t.name==='decor')return 135;
  if(t.name==='trees')return 27;
  if(t.name==='hills')return 166;
  if(t.name==='suburb'||t.name==='city')return 810+t.bytes/3000;
  return distance(t)-.36*t.r-(t.name==='gate'?22:0);
 }
 async function lights(){
  aoLoading=true;
  try{
   const key={name:'ambient',key:occlusion.file};
   let ao=await readCache(key);
   if(!ao||ao.list.byteLength!==occlusion.raw){
    const buf=await binary(occlusion.file.slice(1),occlusion.bytes,null,'low');
    ao={list:new Uint8Array(await inflate(buf)),bytes:occlusion.raw};saveCache(key,ao);
   }else performance.mark('ambient-cache-hit');
   putAO(ao.list);lit=true;stage.invalidate();performance.mark('campus-occlusion');
  }catch(e){nextLight=performance.now()+13000;console.warn('保留基础光照',e.message)}
  finally{aoLoading=false;refresh()}
 }
 async function request(t){
  t.busy=true;active++;
  try{
   // Use the existing full-detail cache key. Legacy partial entries do not
   // match it and get replaced once, without purging other valid regions.
   const meta={name:t.name,key:t.file+'@0',length:t.raw,faces:t.faces,separate,cull:lean};
   if(typeof __MOBILE_RENDER__!=='undefined'&&lean){meta.sides=sides;meta.region=stage.coverRegion}
   if(t.name==='trees'||t.name==='suburb'){
    meta.tints=tints;meta.key+=':'+JSON.stringify(tints);
   }
   const data=await decoder.unpack(meta,()=>binary(t.file.slice(1),t.bytes,null,t.name==='gate'?'high':'low'));
   if(data.hit)performance.mark('campus-cache-'+t.name);
   t.decodeMs=data.ms||0;
   const root=await assemble(t,data,materials,stage);
   t.root=root;
   // No downgrade needs this placeholder again. Free the CPU/GPU buffers
   // immediately instead of retaining a second campus until the last tile.
   releasePreview(t.preview);t.preview=null;changed();
   performance.mark('campus-'+t.name,{detail:{triangles:t.triangles,draws:t.draws}});
  }catch(e){parallel=1;t.retry=performance.now()+8000;console.warn('保留分区预览',t.name,e.message)}
  finally{active--;t.busy=false;refresh()}
 }
 function refresh(){
  if(!live||done||document.hidden)return;
  if(!lit&&!aoLoading&&performance.now()>=nextLight)lights();
  const now=performance.now();
  const todo=tiles.filter(t=>!t.root&&!t.busy&&!(t.retry>now)).sort((a,b)=>score(a)-score(b));
  for(const t of todo){
   if(active>=parallel)break;
   request(t);
  }
  if(!active)decoder.stop();
  if(!active&&lit&&tiles.every(t=>t.root&&t.triangles===t.faces)){
   done=true;clearInterval(timer);
   document.removeEventListener('visibilitychange',refresh);
   window.removeEventListener('online',refresh);
   const sum=k=>tiles.reduce((s,t)=>s+t[k],0);
   console.info('横塘 · 完整场景',JSON.stringify({triangles:sum('triangles'),draws:sum('draws'),workerMs:Math.round(sum('decodeMs')),cacheHits:performance.getEntriesByType('mark').filter(e=>e.name.startsWith('campus-cache-')).length,sceneBytes:sum('bytes')+occlusion.bytes+manifest.base.bytes}));
   performance.mark('campus-fine');
  }
 }
 const timer=setInterval(refresh,350);
 document.addEventListener('visibilitychange',refresh);
 window.addEventListener('online',refresh);
 return ()=>{live=true;refresh()};
}

// The read-only admin camera can load the visible region without starting
// the player's continuous streaming loop. No additional code in the game.
export {library,unpacker,assemble};
