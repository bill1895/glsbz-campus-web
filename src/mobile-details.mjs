// Batch small opaque details with matching shader, side and shadow rules.
// Per-vertex paint and PBR parameters preserve each original material.
import {BufferGeometry,BufferAttribute,Matrix4,Mesh} from 'three';
const identity=new Matrix4();
function painted(src){
 const m=src.clone();
 m.vertexColors=true;m.color.setRGB(1,1,1);
 m.customProgramCacheKey=()=>src.customProgramCacheKey()+'-tiled';
 m.onBeforeCompile=shader=>{
  src.onBeforeCompile(shader);
  shader.vertexShader='attribute vec2 htPaint; varying vec2 htFinish;\n'+shader.vertexShader
   .replace('#include <begin_vertex>','#include <begin_vertex>\n htFinish=htPaint;');
  shader.fragmentShader='varying vec2 htFinish;\n'+shader.fragmentShader
   .replace('#include <roughnessmap_fragment>','float roughnessFactor = htFinish.x;')
   .replace('#include <metalnessmap_fragment>','float metalnessFactor = htFinish.y;');
 };
 return m;
}
function pack(root,rows,total,indices,material){
 const p=new Float32Array(total*3),n=new Int8Array(total*3),ix=new Uint16Array(indices);
 const color=new Float32Array(total*3),pair=new Uint16Array(total*2);
 const limits=new Float32Array(7*rows.length);
 let pos=0,base=0,k=0;
 for(const o of rows){
  const g=o.geometry,mat=o.material,source=g.index.array;
  const {min,max}=g.boundingBox,{r,g:green,b}=mat.color;
  p.set(g.attributes.position.array,3*base);
  n.set(g.attributes.normal.array,3*base);
  const end=base+g.attributes.position.count;
  for(let i=0;i<source.length;i++)ix[pos++]=source[i]+base;
  const rough=Math.round(65535*mat.roughness),metal=Math.round(65535*mat.metalness);
  for(;base<end;base++){
   color[3*base]=r;color[3*base+1]=green;color[3*base+2]=b;
   pair[2*base]=rough;pair[2*base+1]=metal;
  }
  limits.set([min.x,min.y,min.z,max.x,max.y,max.z,pos],k);k+=7;
  o.removeFromParent();
 }
 function release(){this.array=null}
 const geo=new BufferGeometry();
 geo.setAttribute('position',new BufferAttribute(p,3).onUpload(release));
 geo.setAttribute('normal',new BufferAttribute(n,3,true).onUpload(release));
 geo.setAttribute('color',new BufferAttribute(color,3).onUpload(release));
 geo.setAttribute('htPaint',new BufferAttribute(pair,2,true).onUpload(release));
 geo.setIndex(new BufferAttribute(ix,1).onUpload(release));
 geo.userData.regions=limits;geo.computeBoundingSphere();
 const o=new Mesh(geo,material);
 o.name='固定构件';o.matrixAutoUpdate=false;o.matrixWorldAutoUpdate=false;
 o.receiveShadow=true;o.castShadow=rows[0].castShadow;
 root.add(o);
}
export function batchDetails(root){
 if(['trees','suburb','city','hills'].includes(root.name))return;
 const map=new Map();
 root.traverse(o=>{
  if(!o.isMesh||o.isInstancedMesh||!o.visible||!o.matrixWorld.equals(identity))return;
  const g=o.geometry,m=o.material;
  if(!g.index||g.index.count>4700||!m?.isMeshStandardMaterial||m.transparent||m.opacity<1||
    m.alphaTest||m.map||m.vertexColors||m.name==='水'||m.emissive.getHex()!==0||
    g.attributes.color||g.attributes.uv||!(g.attributes.normal?.array instanceof Int8Array))return;
  g.computeBoundingBox();
  const key=m.customProgramCacheKey()+'/'+m.side+'/'+Number(o.castShadow);
  if(!key.startsWith('ht-'))return;
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(o);
 });
 for(const rows of map.values()){
  if(rows.length<4)continue;
  const mat=painted(rows[0].material);
  let group=[],total=0,count=0;
  function flush(){
   if(group.length>=3)pack(root,group,total,count,mat);
   group=[];total=count=0;
  }
  rows.sort((a,b)=>a.geometry.boundingBox.min.z-b.geometry.boundingBox.min.z);
  for(const o of rows){
   const size=o.geometry.attributes.position.count;
   if(total+size>65000||count+o.geometry.index.count>32000)flush();
   total+=size;count+=o.geometry.index.count;group.push(o);
  }
  flush();
 }
}