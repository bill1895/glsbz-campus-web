// Static ink on phones. Pack consecutive layers into one GPU texture and
// one indexed mesh. Quads stay on their original planes, including across
// corners. The sorted indices retain per-stroke alpha blending order.
import {BufferGeometry,BufferAttribute,CanvasTexture,Mesh,MeshBasicMaterial,SRGBColorSpace} from 'three';

const edge=512,gutter=4,groupSize=64;
export const inkBlock=id=>Math.floor((id-1)/groupSize);
function sheet(scene,rows,w,h){
 const canvas=document.createElement('canvas');
 canvas.width=w;canvas.height=h;
 const ctx=canvas.getContext('2d'),n=rows.length;
 const pos=new Float32Array(12*n),uv=new Float32Array(8*n),ix=new Uint16Array(6*n);
 for(let i=0;i<n;i++){
  const {m,x,y,image}=rows[i],a=m.matrix.elements;
  ctx.drawImage(image,x,y);
  for(let j=0;j<4;j++){
   const right=j&1,top=j<2,b=right?.5:-.5,c=top?.5:-.5,k=i*4+j;
   for(let p=0;p<3;p++)pos[3*k+p]=a[12+p]+a[p]*b+a[p+4]*c;
   uv[2*k]=(x+right*image.width)/w;uv[2*k+1]=1-(y+(top?0:image.height))/h;
  }
  const p=4*i;ix.set([p,p+2,p+1,p+2,p+3,p+1],6*i);
 }
 const g=new BufferGeometry();
 g.setAttribute('position',new BufferAttribute(pos,3));
 g.setAttribute('uv',new BufferAttribute(uv,2));g.setIndex(new BufferAttribute(ix,1));g.computeBoundingSphere();
 const texture=new CanvasTexture(canvas);texture.colorSpace=SRGBColorSpace;texture.anisotropy=4;
 const mat=new MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,
   polygonOffset:true,polygonOffsetFactor:-.55,polygonOffsetUnits:-2,toneMapped:false});
 const mesh=new Mesh(g,mat);
 mesh.matrixAutoUpdate=false;mesh.renderOrder=rows[0].m.renderOrder;
 mesh.name='校园涂鸦 · '+rows.length+' 笔';scene.add(mesh);
 return mesh;
}
export function mobileInk(scene){
 const blocks=new Map(),dirty=new Set();
 function track(id,m,poster){
  const key=inkBlock(id);
  let group=blocks.get(key);
  if(!group)blocks.set(key,group={key,entries:new Map(),sheets:[]});
  m.userData.inkId=id;m.userData.poster=poster;
  group.entries.set(id,m);dirty.add(group);
 }
 function untrack(m){
  const id=m.userData.inkId;
  if(id==null)return;
  const group=blocks.get(inkBlock(id));
  if(group?.entries.get(id)===m){group.entries.delete(id);dirty.add(group)}
 }
 function rebuild(group){
  for(const s of group.sheets){
   s.removeFromParent();s.geometry.dispose();s.material.map.dispose();s.material.dispose();
   s.material.map.image.width=1;
  }
  group.sheets.length=0;
  if(!group.entries.size){blocks.delete(group.key);return}
  let x=0,y=0,line=0,w=0,rows=[];
  function flush(){
   if(!rows.length)return;
   if(rows.length<=2){
    for(const {m}of rows)if(!m.parent)scene.add(m);
   }else{
    group.sheets.push(sheet(scene,rows,w,y+line));
    for(const {m}of rows)m.removeFromParent();
   }
   x=y=line=w=0;rows=[];
  }
  const ordered=[...group.entries.values()].sort((a,b)=>a.renderOrder-b.renderOrder);
  for(const m of ordered){
   const image=m.material.map.image;
   const width=image.width+2*gutter,height=image.height+2*gutter;
   // Posters, large closeups and live drafts retain their own textures.
   // Split here: later strokes must always be painted above such a layer.
   if(m.userData.poster||width>192||height>192){flush();if(!m.parent)scene.add(m);continue}
   if(x+width>edge){x=0;y+=line;line=0}
   if(y+height>edge)flush();
   rows.push({m,image,x:x+gutter,y:y+gutter});x+=width;
   w=Math.max(w,x);line=Math.max(line,height);
  }
  flush();
 }
 function flush(){
  if(!dirty.size)return;
  for(const group of dirty)rebuild(group);
  dirty.clear();
 }
 return {track,untrack,flush};
}
