import {panelTree} from './mobile-panels.mjs';
import {readCache as read,saveCache as write} from './cache.mjs';
// Worker-side spatial index. Reorder opaque triangle triplets, not vertices.
// Distant terrain is best indexed by viewing direction around campus. A
// Morton grid keeps nearby walls, railings and stones in adjacent runs.
function spread(v){v=(v|v<<8)&0x00ff00ff;v=(v|v<<4)&0x0f0f0f0f;v=(v|v<<2)&0x33333333;return(v|v<<1)&0x55555555}
function partition(row,radial){
 const {p,i,sphere:[x,,z,r]}=row;
 if(i.length<1350||r<3)return;
 const count=i.length/3,side=r>57?32:r>19?16:8,scale=side/(r*2.001);
 const cells=radial?256:side*side;
 const keys=new Uint16Array(count),offset=new Uint32Array(cells+1);
 for(let j=0,k=0;j<count;j++,k+=3){
  const u=i[k]*3,v=i[k+1]*3,w=i[k+2]*3;
  const cx=(p[u]+p[v]+p[w])/3,cz=(p[u+2]+p[v+2]+p[w+2])/3;
  // Co-locate common triangle pairs to keep rectangular spans contiguous.
  // The occluder index independently matches even non-adjacent triangles.
  const pair=k>=3&&i[k]===i[k-3]&&i[k+1]===i[k-1];
  const key=pair?keys[j-1]:radial?((Math.atan2(cx-18,-216-cz)*40.7436654+128)&255):
   spread(((cx-x)*scale+side*.5)|0)|spread(((cz-z)*scale+side*.5)|0)<<1;
  keys[j]=key;offset[key+1]+=3;
 }
 let groups=0;
 for(let k=1;k<=cells;k++){if(offset[k])groups++;offset[k]+=offset[k-1]}
 if(groups<2)return;
 const index=new i.constructor(i.length);
 for(let j=0,k=0;j<count;j++,k+=3){
  const cell=keys[j],to=offset[cell];offset[cell]+=3;
  index[to]=i[k];index[to+1]=i[k+1];index[to+2]=i[k+2];
 }
 const boxes=[];
 let a=0;
 for(let k=0;k<cells;k++){
  const end=offset[k];if(end===a||end-a<384&&end<i.length)continue;
  let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
  for(let j=a;j<end;j++){
   const h=index[j]*3,x=p[h],y=p[h+1],z=p[h+2];
   if(x<x0)x0=x;if(x>x1)x1=x;
   if(y<y0)y0=y;if(y>y1)y1=y;
   if(z<z0)z0=z;if(z>z1)z1=z;
  }
  boxes.push(x0,y0,z0,x1,y1,z1,end);
  a=end;
 }
 if(boxes.length<=7)return;
 row.i=index;row.regions=new Float32Array(boxes);
}
export function clusterStatic(data,meta){
 const key=(meta.sides?.join('')||'')+'/'+(meta.region||[]);
 if(data.mobileCells===4&&data.panelKey===key)return false;
 const bytes=t=>t?t.panels.byteLength+t.nodes.byteLength+(t.columns?.byteLength||0)+(t.levels?.byteLength||0):0;
 data.bytes-=bytes(data.cover);
 data.cover=null;
 if(meta.sides){
  try{data.cover=panelTree(data.list,meta.sides,meta.region)}
  catch(e){console.warn('遮挡索引不可用，保留完整几何',e.message)}
 }
 data.panelKey=key;data.bytes+=bytes(data.cover);
 const keep=new Set(meta.separate);
 for(const o of data.list){
  if(o.mats.length!==16||meta.name==='trees')continue;
  for(const row of o.parts){
   if(keep.has(row.m)||row.regions)continue;
   partition(row,(meta.name==='city'||meta.name==='hills')&&row.sphere[3]>550);
   if(row.regions)data.bytes+=row.regions.byteLength;
  }
 }
 // Never evict a previously cacheable model to make room for an optional index.
 if(data.cover&&data.bytes>25*1024*1024){data.bytes-=bytes(data.cover);data.cover=null}
 data.mobileCells=4;return true;
}
// The player worker uses this cache adapter. Upgrade previously decoded
// geometry in-place without downloading a second copy of the same model.
export async function readCache(meta){
 const data=await read(meta);
 if(meta.cull&&data&&clusterStatic(data,meta))await write(meta,data);
 return data;
}
export function saveCache(meta,data){
 if(meta.cull)clusterStatic(data,meta);
 return write(meta,data);
}
