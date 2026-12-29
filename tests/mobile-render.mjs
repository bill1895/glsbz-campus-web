import test from 'node:test';
import assert from 'node:assert/strict';
import {BoxGeometry,BufferGeometry,Float32BufferAttribute,DoubleSide,Frustum,Group,
 InstancedMesh,Matrix4,Mesh,MeshStandardMaterial,PerspectiveCamera,Raycaster,Scene,Vector3} from 'three';
import {clusterStatic} from '../src/mobile-index.mjs';
import {panelTree,rectangles} from '../src/mobile-panels.mjs';
import {solidCover} from '../src/mobile-cover.mjs';
import {mobileVisibility} from '../src/mobile-visibility.mjs';

function camera(){
 const eye=new PerspectiveCamera(65,390/844,.08,7800);eye.position.set(0,2,7);eye.updateMatrixWorld(true);
 return eye;
}
test('分区重排保留每个三角形的朝向和全部顶点，缓存重入不重复计算',()=>{
 const indices=[],pos=[];
 for(let n=0;n<2048;n++){
  const i=n*3,x=(n*31%97)-48,z=(n*43%149)-74;
  pos.push(x,0,z,x+1,0,z,x+1,1,z);indices.push(i,i+1,i+2);
 }
 const mesh={m:1,p:new Float32Array(pos),i:new Uint16Array(indices),sphere:[0,0,0,96]};
 const skip={...mesh,m:2};
 const data={bytes:50,list:[{mats:new Float32Array(16),parts:[mesh,skip]}]};
 const meta={name:'east',separate:[2]};
 assert(clusterStatic(data,meta));assert(!clusterStatic(data,meta));
 assert(!skip.regions);assert(mesh.regions.length>7);
 let start=0;
 const seen=new Set();
 for(let j=0;j<mesh.regions.length;j+=7){
  const end=mesh.regions[j+6];assert(end>start&&end%3===0);
  for(;start<end;start++){
   const k=mesh.i[start];assert.equal(k%3,start%3);
   if(start%3)assert.equal(k,mesh.i[start-1]+1);
   for(let axis=0;axis<3;axis++)assert(pos[k*3+axis]>=mesh.regions[j+axis]&&pos[k*3+axis]<=mesh.regions[j+axis+3]);
   seen.add(k);
  }
 }
 assert.equal(start,indices.length);assert.equal(seen.size,indices.length);
});
function panels(root){
 const parts=[],sides=[];
 root.traverse(o=>{
  if(!o.isMesh)return;
  const g=o.geometry,m=o.material;
  const i=sides.length;
  sides.push(m.transparent||m.opacity<1?0:m.side===DoubleSide?2:1);
  parts.push({m:i,p:g.attributes.position.array,i:g.index.array});
 });
 return panelTree([{mats:new Matrix4().elements,parts}],sides);
}
function wallGrid(scale,count,gap=()=>false,angle=0){
 const parts=[[],[]],mats=new Matrix4().elements;
 for(let j=0;j<count;j++)for(let i=0;i<count;i++){
  if(gap(i,j))continue;
  const v=(x,y)=>[(x/count-.5)*scale*6*Math.cos(angle),y/count*scale*4,(x/count-.5)*scale*6*Math.sin(angle)];
  const p=[v(i,j),v(i+1,j),v(i+1,j+1),v(i,j+1)];
  // Opposite diagonals, interleaved index order, duplicate positions and
  // separate draw calls for the two halves of each rectangular tile.
  const triangles=(i+j)%2?[[1,2,0],[2,3,0]]:[[0,1,3],[2,3,1]];
  for(let k=0;k<2;k++)for(const t of triangles[k])parts[k].push(...p[t]);
 }
 return [{mats,parts:parts.map((p,m)=>({m,sphere:[0,0,0,scale*6],p:new Float32Array(p),i:Uint32Array.from({length:p.length/3},(_,j)=>j)}))}];
}
function gridCheck(rows,scale,angle=0,sides=[2,2]){
 const c=camera(),cover=solidCover();
 c.near=.075*scale;c.far=640*scale;c.updateProjectionMatrix();
 c.position.set(-7*Math.sin(angle)*scale,2*scale,7*Math.cos(angle)*scale);
 c.lookAt(0,2*scale,0);c.updateMatrixWorld(true);
 const view=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse));
 cover.add(panelTree(rows,sides));cover.update(view,c.position,true,c.near);
 const x=8*Math.sin(angle),z=-8*Math.cos(angle);
 return cover.behind([x-.25,1.7,z-.25,x+.25,2.3,z+.25].map(a=>a*scale),0);
}
test('改变墙体尺寸、视距、分块与旋转后，同一实墙继续遮挡背景',()=>{
 for(const scale of [.001,.025,.5,1,50,1000])for(const count of [1,2,7,32])for(const angle of [0,.38,1.54]){
  const rows=wallGrid(scale,count,undefined,angle);
  const merged=rectangles(rows,[2,2]);
  assert.equal(merged.length,1,JSON.stringify({scale,count,angle,rects:merged.length}));
  assert(gridCheck(rows,scale,angle),JSON.stringify({scale,count,angle}));
 }
});
test('正中窗洞、未贴合的缝和镂空材质不能遮挡窗口后的目标',()=>{
 for(const scale of [.01,1,80]){
  assert(!gridCheck(wallGrid(scale,9,(i,j)=>i===4&&j===4),scale));
  assert(!gridCheck(wallGrid(scale,16,i=>i===8),scale));
  assert(!gridCheck(wallGrid(scale,12),scale,0,[2,0]));
  const rows=wallGrid(scale,2);
  for(const part of rows[0].parts){
   // Move both triangles in every right-hand tile away from the seam.
   for(let j=0;j<part.p.length;j+=9)if(Math.max(part.p[j],part.p[j+3],part.p[j+6])>0)
    for(let k=j;k<j+9;k+=3)part.p[k]+=.00001*scale;
  }
  assert(!gridCheck(rows,scale));
 }
});
test('材质改变或地图边界更新会重算遮挡，不会沿用旧模型的实墙',()=>{
 const data={bytes:800,list:wallGrid(1,1)};
 const meta={name:'any-building',sides:[2,2],separate:[],region:[-5,-5,5,5]};
 assert(clusterStatic(data,meta));assert(data.cover);const orig=data.bytes;
 assert(!clusterStatic(data,meta));meta.sides=[0,2];assert(clusterStatic(data,meta));assert(!data.cover);
 meta.sides=[2,2];meta.region=[50,50,60,60];assert(clusterStatic(data,meta));assert(!data.cover);
 meta.region=[-5,-5,5,5];assert(clusterStatic(data,meta));assert(data.cover);assert.equal(data.bytes,orig);
});
test('实墙只遮挡整个在墙后且落在轮廓内的物件，透明墙和缺一角的墙不会遮挡',()=>{
 const c=camera(),view=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse));
 function wall(open=false,transparent=false){
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute([-10,0,0,10,0,0,10,9,0,-10,9,0],3));
  g.setIndex(open?[0,1,2]:[0,1,2,0,2,3]);
  const root=new Group();root.name='school';
  root.add(new Mesh(g,new MeshStandardMaterial({name:'粉墙',side:DoubleSide,transparent})));
  const cover=solidCover();cover.add(panels(root));cover.update(view,c.position);
  return b=>cover.behind(b,0);
 }
 const covered=wall(),inside=[-2,0,-12,1,4,-10];
 assert(covered(inside));assert(!covered([-1,1,-3,1,2,.1]));
 assert(!covered([1,1,-4,25,4,-3]));assert(!covered([0,2,-3,2,18,-2]));
 assert(!wall(true)(inside));assert(!wall(false,true)(inside));
});
test('近处的小墙面能挡住背景，移出墙边或切换正交俯视后不沿用透视遮挡',()=>{
 const c=camera(),root=new Group();root.name='gate';
 const g=new BufferGeometry();
 g.setAttribute('position',new Float32BufferAttribute([-3,0,0,3,0,0,3,4,0,-3,4,0],3));
 g.setIndex([0,1,2,0,2,3]);
 root.add(new Mesh(g,new MeshStandardMaterial({name:'灰粉砖',side:DoubleSide})));
 const cover=solidCover(),view=new Frustum(),back=[-1,1,-9,1,3,-8];cover.add(panels(root));
 function update(usePerspective=true){
  c.updateMatrixWorld(true);
  view.setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix,c.matrixWorldInverse));
  cover.update(view,c.position,usePerspective);
 }
 update();assert(cover.behind(back,0));
 update(false);assert(!cover.behind(back,0));
 c.position.x=8;c.lookAt(0,2,-8);update();assert(!cover.behind(back,0));
});
test('转身后切换至另一组树，画笔选点仍能命中视野外的完整实例',()=>{
 const scene=new Scene(),c=camera(),root=new Group();root.name='trees';
 mobileVisibility({scene},{stream:{tiles:[{name:'trees'}]}});
 const geo=new BoxGeometry(2,2,2),mat=new MeshStandardMaterial();
 for(const z of [-5,17]){
  const o=new InstancedMesh(geo,mat,1);o.setMatrixAt(0,new Matrix4().makeTranslation(0,2,z));root.add(o);
 }
 scene.add(root);
 function check(z){
  c.updateMatrixWorld(true);scene.onBeforeRender({shadowMap:{needsUpdate:false}},scene,c);
  const o=root.children[0];assert.equal(root.children.length,1);assert.equal(o.count,1);
  assert.equal(o.instanceMatrix.array[14],z);
  const back=new Raycaster(c.position,new Vector3(0,0,z<0?1:-1),0,100);
  assert(back.intersectObject(root,true).length>0);assert.equal(o.count,1);
  scene.onAfterRender();
 }
 check(-5);c.rotation.y=Math.PI;check(17);c.rotation.y=0;check(-5);
});
