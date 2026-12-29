import {Vector3,Raycaster,Matrix4} from 'three';
import {pointInPolygon} from './navigation.mjs';

const layers=new Set(['gate','streets','sport','decor','science','school','east','north','park','bank']);
const excluded=/水$|^水$|湿草|球草|旧草场|园草|^草|苗圃|叶|藤木|枝|花瓣|树皮|竹|泥$|溪底|砂坑|羽|浮体|集热管|旗|灯|车窗|晒衣|晒蚊|帘|晾衣|轮胎|面漆·|车灯|翼羽|枝梢|林木/;
const cell=x=>Math.floor(x/7),block=2048;
const digits=(v,k=1e5)=>v.toArray().map(a=>Math.round(a*k)/k);
const X=new Vector3(),Y=new Vector3(),Z=new Vector3(),edge=new Vector3(),normal=new Vector3(),point=new Vector3();

// Keep large physical triangles in a compact planar index, independent of
// the renderer and of the mobile post-upload disposal of GPU attributes.
export function surfaceIndex(stage,config){
 const chunks=[],cells=new Map(),big=[],loaded=new Set();
 const ray=new Raycaster(),trees=config.stream.tiles.find(t=>t.name==='trees');
 const water=[...config.terrain.water,...config.terrain.creek];
 const formats=[],matrix=new Matrix4(),pose=new Matrix4();
 let size=0;
 function add(layer,root){
  if(!layers.has(layer)||loaded.has(layer))return;
  root.traverse(obj=>{
   if(!obj.isMesh||!obj.geometry.attributes.position||obj.name==='苗圃草丛')return;
   const mat=obj.material,name=mat.name,ok=!excluded.test(name)&&!mat.transparent;
   const geo=obj.geometry,pos=geo.attributes.position.array,ix=geo.index?.array;
   if(!pos||!ix)return;
   const code=formats.length;
   formats.push({layer,ok});
   const instances=obj.isInstancedMesh?obj.count:1;
   for(let j=0;j<instances;j++){
    if(obj.isInstancedMesh){obj.getMatrixAt(j,pose);matrix.multiplyMatrices(obj.matrixWorld,pose)}
    else matrix.copy(obj.matrixWorld);
    for(let i=0;i<ix.length;i+=3){
     X.fromArray(pos,ix[i]*3).applyMatrix4(matrix);
     Y.fromArray(pos,ix[i+1]*3).applyMatrix4(matrix);
     Z.fromArray(pos,ix[i+2]*3).applyMatrix4(matrix);
     normal.subVectors(Y,X).cross(edge.subVectors(Z,X));
     if(normal.lengthSq()<.000256)continue;
     const x0=cell(Math.min(X.x,Y.x,Z.x)),x1=cell(Math.max(X.x,Y.x,Z.x));
     const z0=cell(Math.min(X.z,Y.z,Z.z)),z1=cell(Math.max(X.z,Y.z,Z.z));
     if(x1< -31||x0>36||z1< -77||z0>13)continue;
     const id=size++,k=(id&4095)*10;
     if(!k)chunks.push(new Float32Array(40960));
     const arr=chunks[id>>12];
     X.toArray(arr,k);Y.toArray(arr,k+3);Z.toArray(arr,k+6);arr[k+9]=code;
     if((x1-x0+1)*(z1-z0+1)>45){big.push(id);continue}
     for(let x=x0;x<=x1;x++)for(let z=z0;z<=z1;z++){
      const n=x*block+z;let list=cells.get(n);
      if(!list)cells.set(n,list=[]);list.push(id);
     }
    }
   }
  });
  loaded.add(layer);
 }
 const stamps=[];let serial=0;
 function visit(x0,x1,z0,z1,callback){
  serial++;
  function batch(ids){
   if(!ids)return;
   for(const id of ids){
    let flags=stamps[id>>12];if(!flags)flags=stamps[id>>12]=new Uint32Array(4096);
    if(flags[id&4095]===serial)continue;
    flags[id&4095]=serial;
    const a=chunks[id>>12],k=(id&4095)*10;
    X.fromArray(a,k);Y.fromArray(a,k+3);Z.fromArray(a,k+6);
    callback(formats[a[k+9]]);
   }
  }
  batch(big);
  for(let x=cell(x0);x<=cell(x1);x++)for(let z=cell(z0);z<=cell(z1);z++)batch(cells.get(x*block+z));
 }
 function screen(x,y){
  const rect=stage.renderer.domElement.getBoundingClientRect();
  stage.camera.updateMatrixWorld(true);
  ray.setFromCamera({x:(x-rect.left)/rect.width*2-1,y:1-(y-rect.top)/rect.height*2},stage.camera);
  return ray.ray;
 }
 function pick(x,y){
  const r=screen(x,y),from=r.origin,to=r.at(48,new Vector3());
  let closest=48,best=null;
  visit(Math.min(from.x,to.x),Math.max(from.x,to.x),Math.min(from.z,to.z),Math.max(from.z,to.z),f=>{
   if(!r.intersectTriangle(X,Y,Z,false,point))return;
   const d=point.distanceTo(from);if(d>=closest||d<.1)return;
   normal.subVectors(Y,X).cross(edge.subVectors(Z,X)).normalize();
   if(r.direction.dot(normal)>0)normal.negate();
   closest=d;
   best=f.ok&&normal.y>=-.24&&Math.abs(r.direction.dot(normal))>.085?{layer:f.layer,o:point.clone(),n:normal.clone()}:null;
  });
  if(!best)return;
  if(best.o.y<.34&&water.some(t=>pointInPolygon(best.o.x,-best.o.z,t)))return;
  // Trees, including the simplified tree preview, only occlude the pick.
  const grove=trees?.root||trees?.preview;
  if(grove){
   ray.far=closest;ray.near=.1;
   if(ray.intersectObject(grove,true).some(hit=>hit.distance<closest-.015))return;
  }
  const up=Math.abs(best.n.y)>.82?new Vector3(1,0,0).applyQuaternion(stage.camera.quaternion):null;
  const u=up?up.addScaledVector(best.n,-up.dot(best.n)).normalize():new Vector3(0,1,0).cross(best.n).normalize();
  return {o:digits(best.o,1e4),n:digits(best.n),u:digits(u),layer:best.layer};
 }
 // Collect a matching patch once per gesture. Clip ink with the real triangle
 // silhouettes, so no billboard spans the ends of a wall or a gap in a floor.
 function patch(art,radius){
  if(!loaded.has(art.layer))return null;
  const {o,n,u,v}=frame(art),tri=[],diff=new Vector3();
  visit(o.x-radius,o.x+radius,o.z-radius,o.z+radius,f=>{
   if(!f.ok||f.layer!==art.layer)return;
   if(Math.min(X.y,Y.y,Z.y)>o.y+radius||Math.max(X.y,Y.y,Z.y)<o.y-radius)return;
   // Include the substrate just behind narrow tile joints, never a distant wall.
   const ax=diff.subVectors(X,o).dot(n),ay=diff.subVectors(Y,o).dot(n),az=diff.subVectors(Z,o).dot(n);
   if(Math.min(ax,ay,az)<-.026||Math.max(ax,ay,az)>.014)return;
   normal.subVectors(Y,X).cross(edge.subVectors(Z,X)).normalize();
   if(Math.abs(normal.dot(n))<.998)return;
   const points=[];
   for(const pt of [X,Y,Z]){diff.subVectors(pt,o);points.push(diff.dot(u),diff.dot(v))}
   if(normal.dot(n)<0)tri.push([points[0],points[1],points[4],points[5],points[2],points[3]]);
   else tri.push(points);
  });
  return tri;
 }
 return {add,pick,screen,patch,loaded,get size(){return size}};
}
export function frame(a){
 const o=new Vector3().fromArray(a.o),n=new Vector3().fromArray(a.n).normalize();
 const u=new Vector3().fromArray(a.u);u.addScaledVector(n,-n.dot(u)).normalize();
 const v=new Vector3().crossVectors(n,u).normalize();
 return {o,n,u,v};
}
export function project(plane,ray){
 const {o,n,u,v}=plane,den=n.dot(ray.direction);
 if(den>-.03)return;
 const q=o.clone().sub(ray.origin).dot(n)/den;
 if(q<=0||q>65)return;
 const pos=ray.at(q,new Vector3()).sub(o);
 return [Math.round(pos.dot(u)*1e3)/1e3,Math.round(pos.dot(v)*1e3)/1e3];
}
