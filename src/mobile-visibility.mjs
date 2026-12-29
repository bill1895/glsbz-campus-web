// Static campus visibility for phones. The index contains the unmodified
// world-space instances; the GPU sees a compact list of the current subset.
import {batchDetails} from './mobile-details.mjs';
import {solidCover} from './mobile-cover.mjs';
import {Box3,DynamicDrawUsage,Frustum,InstancedBufferAttribute,Matrix4,Quaternion,Vector3} from 'three';

const box=new Box3(),matrix=new Matrix4();
function measure(geo){
 if(!geo.boundingBox)geo.computeBoundingBox();
 return geo.boundingBox;
}
function writeBox(dst,i,b){
 dst[i]=b.min.x;dst[i+1]=b.min.y;dst[i+2]=b.min.z;
 dst[i+3]=b.max.x;dst[i+4]=b.max.y;dst[i+5]=b.max.z;
}
function intersects(planes,b,i,margin){
 for(let k=0;k<6;k++){
  const p=planes[k],n=p.normal;
  if(n.x*b[n.x>=0?i+3:i]+n.y*b[n.y>=0?i+4:i+1]+n.z*b[n.z>=0?i+5:i+2]+p.constant < -margin)return false;
 }
 return true;
}

// Reuse one vertex/index buffer even when only some spatial cells are in
// view. Merge small gaps to keep extra driver calls below the work saved.
function ranged(o){
 const g=o.geometry,limits=g.userData.regions;
 if(!limits)return null;
 if(!o.matrixWorld.equals(identity)){
  for(let i=0;i<limits.length;i+=7){
   box.min.fromArray(limits,i);box.max.fromArray(limits,i+3);
   writeBox(limits,i,box.applyMatrix4(o.matrixWorld));
  }
 }
 const split=g.index.count>24000;
 if(split)o.material=[o.material];
 const bands=Array.from({length:6},()=>({start:0,count:0,materialIndex:0}));
 return visible=>{
  let start=-1,end=0,prev=0,n=0;
  for(let i=0;i<limits.length;i+=7){
   const next=limits[i+6];
   if(visible(limits,i,o.castShadow)){
    if(start===-1)start=prev;
    if(split&&prev-end>7200&&end>start&&n<5){
     bands[n].start=start;bands[n].count=end-start;n++;start=prev;
    }
    end=next;
   }
   prev=next;
  }
  if(start<0)return false;
  if(!split)g.setDrawRange(start,end-start);
  else{
   bands[n].start=start;bands[n].count=end-start;g.groups.length=n+1;
   for(let j=0;j<=n;j++)g.groups[j]=bands[j];
  }
  return true;
 };
}
const identity=new Matrix4();
function batch(rows,sprigs=false){
 const mesh=rows[0],local=measure(mesh.geometry);
 const capacity=rows.reduce((n,r)=>n+r.instanceMatrix.count,0);
 const src=new InstancedBufferAttribute(new Float32Array(capacity*16),16);
 const arr=src.array,limits=new Float32Array(capacity*6),ids=new Int32Array(capacity).fill(-1);
 let n=0;
 if(!sprigs){
  for(const row of rows){
   arr.set(row.instanceMatrix.array,n*16);n+=row.count;
   if(row!==mesh)row.removeFromParent();
  }
  mesh.instanceMatrix=src;mesh.count=n;mesh.computeBoundingSphere();
 }
 const gpu=new InstancedBufferAttribute(new Float32Array(capacity*16),16).setUsage(DynamicDrawUsage);
 let lastVersion=-1;
 function bounds(){
  for(let i=0;i<n;i++)writeBox(limits,i*6,box.copy(local).applyMatrix4(matrix.fromArray(arr,16*i)));
 }
 if(!sprigs){
  bounds();
  // Surface picking must use all trees even during a fast camera turn.
  const full=mesh.raycast;
  mesh.raycast=function(ray,hits){
   const count=this.count;
   this.count=n;this.instanceMatrix=src;
   try{full.call(this,ray,hits)}finally{this.count=count;this.instanceMatrix=gpu}
  };
 }
 const original=mesh.instanceMatrix;
 let oldCount=0,oldVisible=false;
 function select(visible){
  if(sprigs){
   oldCount=mesh.count;oldVisible=mesh.visible;
   if(!oldVisible||!oldCount)return;
   if(lastVersion!==original.version){
    lastVersion=original.version;n=oldCount;
    arr.set(original.array.subarray(0,n*16));ids.fill(-1);bounds();
   }
  }
  let take=0,first=n,last=-1;
  for(let j=0;j<n;j++){
   if(!visible(limits,6*j,mesh.castShadow))continue;
   if(ids[take]!==j){
    ids[take]=j;
    for(let k=0;k<16;k++)gpu.array[take*16+k]=arr[j*16+k];
    first=Math.min(first,take);last=take;
   }
   take++;
  }
  if(last>=0){
   const prev=gpu.updateRanges[0];
   if(prev){first=Math.min(first,prev.start/16);last=Math.max(last,(prev.start+prev.count)/16-1);gpu.clearUpdateRanges()}
   gpu.addUpdateRange(first*16,(last-first+1)*16);gpu.needsUpdate=true;
  }
  mesh.instanceMatrix=gpu;mesh.visible=take>0;mesh.count=take;
 }
 return {select,restore(){mesh.instanceMatrix=original;mesh.visible=oldVisible;mesh.count=oldCount}};
}
export function mobileVisibility(stage,config){
 const {scene}=stage,names=new Set(config.stream.tiles.map(t=>t.name));
 if(config.bounds){
  const [x0,y0,x1,y1]=config.bounds,pad=config.padding||0;
  stage.coverRegion=[x0-pad,-y1-pad,x1+pad,-y0+pad];
 }
 const sets=[],singles=[],sprigs=[],cover=solidCover();
 let dirty=true,hadShadow=false;
 const view=new Frustum(),proj=new Matrix4(),eye=new Vector3(),rot=new Quaternion(),perspective=new Matrix4();
 const light=scene.children.find(x=>x.isDirectionalLight);
 let shadow=null;
 // Include a guard band for rotations until the next cull pass. Its angular
 // term uses the farthest L1 distance to the box, conservative at every zoom.
 function visible(b,i,casts){
  const reach=Math.abs(eye.x-b[i])+Math.abs(eye.y-b[i+1])+Math.abs(eye.z-b[i+2])+
   b[i+3]-b[i]+b[i+4]-b[i+1]+b[i+5]-b[i+2];
  return !!(shadow&&casts&&intersects(shadow,b,i,.12))||intersects(view.planes,b,i,.17+reach*.016)&&!cover.behind(b,i);
 }
 function register({child}){
  if(child.isInstancedMesh&&child.name.endsWith(' · 近距细梢')){
   sprigs.push(batch([child],true));dirty=true;return;
  }
  if(!child.isGroup||!names.has(child.name))return;
  cover.add(child.userData.cover);
  batchDetails(child);
  const groups=new Map();
  child.traverse(o=>{
   if(!o.isMesh||!o.visible)return;
   if(o.isInstancedMesh){
    const k=o.geometry.id+'/'+o.material.id;
    if(!groups.has(k))groups.set(k,[]);
    groups.get(k).push(o);
   }else{
    const bounds=new Float32Array(6);
    writeBox(bounds,0,box.copy(measure(o.geometry)).applyMatrix4(o.matrixWorld));
    singles.push({o,bounds,clip:ranged(o)});
   }
  });
  for(const group of groups.values())sets.push(batch(group));
  dirty=true;
 }
 scene.addEventListener('childadded',register);
 const before=scene.onBeforeRender,after=scene.onAfterRender;
 scene.onBeforeRender=function(renderer,root,camera,...args){
  before.call(this,renderer,root,camera,...args);
  // Three r180 increments its upload generation between the camera and
  // shadow passes. Shadow casters can therefore look already uploaded to
  // the next camera pass even after their instance lists have changed.
  // Start a fresh upload generation. This does not render an extra frame.
  if(hadShadow&&renderer.info?.render)renderer.info.render.frame++;
  const refresh=!!(light?.castShadow&&renderer.shadowMap.needsUpdate);
  if(dirty||refresh||hadShadow||!perspective.equals(camera.projectionMatrix)||
     !eye.equals(camera.position)||1-Math.abs(rot.dot(camera.quaternion))>.000024){
   dirty=false;hadShadow=refresh;
   eye.copy(camera.position);rot.copy(camera.quaternion);perspective.copy(camera.projectionMatrix);
   view.setFromProjectionMatrix(proj.multiplyMatrices(perspective,camera.matrixWorldInverse));
   cover.update(view,eye,camera.isPerspectiveCamera,camera.near);
   if(refresh)light.shadow.updateMatrices(light);
   shadow=refresh?light.shadow.getFrustum().planes:null;
   for(const {o,bounds,clip}of singles)o.visible=visible(bounds,0,o.castShadow)&&(!clip||clip(visible));
   for(const entry of sets)entry.select(visible);
  }
  // The procedural leaf pass has its own near-distance list. Restore that
  // list immediately after the draw so its cached matrices never drift.
  for(const entry of sprigs)entry.select(visible);
 };
 scene.onAfterRender=function(...args){
  for(const row of sprigs)row.restore();
  after.apply(this,args);
 };
}
