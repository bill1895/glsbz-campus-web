// Derive opaque panels from the decoded geometry, off the rendering thread.
// Opposite triangles are paired by their actual diagonal, not object names,
// material labels, index order or the dimensions of a particular building.
function half(p,a,b,c,double,out){
 if(p[a+1]!==p[b+1]){
  if(p[b+1]===p[c+1]){const k=a;a=b;b=c;c=k}
  else if(p[c+1]===p[a+1]){const k=c;c=b;b=a;a=k}
  else return false;
 }
 if(p[a+1]===p[c+1])return false;
 let side;
 if(p[b]===p[c]&&p[b+2]===p[c+2])side=1;
 else if(p[a]===p[c]&&p[a+2]===p[c+2]){a=b;side=-1}
 else return false;
 if(p[a]===p[c]&&p[a+2]===p[c+2])return false;
 const bottom=p[a+1]<p[c+1],lo=bottom?a:c,hi=bottom?c:a;
 out.x=p[lo];out.z=p[lo+2];out.y=p[lo+1];
 out.X=p[hi];out.Z=p[hi+2];out.Y=p[hi+1];out.side=double?0:side;
 out.bottom=bottom;return true;
}
function emit(q,list){
 const {x,z,X,Z,y,Y,side}=q;
 // One canonical direction along a continuous facade.
 const reverse=Math.abs(x-X)>Math.abs(z-Z)?x>X:z>Z;
 list.push(reverse?{x:X,z:Z,X:x,Z:z,y,Y,side:-side,e:0}:{x,z,X,Z,y,Y,side,e:0});
}
function pair(rows,sides,region){
 const list=[],pending=new Map();
 let a={},b={};
 function save(q){
  const key=[q.x,q.z,q.X,q.Z,q.y,q.Y,q.side].join('/');
  const prev=pending.get(key);
  if(prev===undefined)pending.set(key,q.bottom);
  else if(prev!==q.bottom){pending.delete(key);emit(q,list)}
 }
 for(const {mats,parts}of rows){
  // prepareScene bakes single opaque objects to world coordinates. Animated,
  // instanced and unmapped local-space surfaces aren't assumed to be walls.
  if(mats.length!==16||!mats.every((v,k)=>v===(k%5===0?1:0)))continue;
  for(const {p,i,m,color,uv,sphere}of parts){
   if(!sides[m]||color||uv)continue;
   if(region&&sphere){
    const [x,,z,r]=sphere;
    if(x+r<region[0]||x-r>region[2]||z+r<region[1]||z-r>region[3])continue;
   }
   let waiting=false;
   for(let j=0;j+2<i.length;j+=3){
    if(!half(p,i[j]*3,i[j+1]*3,i[j+2]*3,sides[m]===2,b))continue;
    if(waiting){
     if(a.bottom!==b.bottom&&a.x===b.x&&a.z===b.z&&a.X===b.X&&a.Z===b.Z&&
        a.y===b.y&&a.Y===b.Y&&a.side===b.side){
      emit(a,list);waiting=false;continue;
     }
     save(a);
    }
    const tmp=a;a=b;b=tmp;waiting=true;
   }
   if(waiting)save(a);
  }
 }
 return list;
}
// Only weld full shared edges. A physical gap, including an unglazed
// opening, must never be bridged just because two panels are close.
function merge(rows,vertical){
 const starts=new Map(),out=[];
 function key(r,end){
  const x=end&&!vertical?r.X:r.x,z=end&&!vertical?r.Z:r.z,y=end&&vertical?r.Y:r.y;
  // Numeric hash is only a lookup accelerator. All coordinates are checked.
  return Math.imul(x*4096,73856093)^Math.imul(z*4096,19349663)^Math.imul(y*4096,83492791);
 }
 for(const r of rows){
  const id=key(r,false);r.next=starts.get(id);starts.set(id,r);
 }
 for(const a of rows){
  if(a.used)continue;
  next:for(;;){
   for(let b=starts.get(key(a,true));b;b=b.next){
    if(b===a||b.used||a.side!==b.side)continue;
    if(vertical){
     if(a.Y!==b.y||a.x!==b.x||a.z!==b.z||a.X!==b.X||a.Z!==b.Z)continue;
     a.Y=b.Y;a.e=Math.max(a.e,b.e);
    }else{
     if(a.X!==b.x||a.Z!==b.z||a.y!==b.y||a.Y!==b.Y)continue;
     const dx=a.X-a.x,dz=a.Z-a.z,ex=b.X-b.x,ez=b.Z-b.z;
     if(dx*ex+dz*ez<=0)continue;
     const len=Math.hypot(dx+ex,dz+ez);
     const err=Math.abs(dx*ez-dz*ex)/len+Math.max(a.e,b.e);
     const scale=Math.max(len,Math.abs(a.x),Math.abs(a.z),Math.abs(b.X),Math.abs(b.Z));
     if(err>scale*3e-7)continue; // Float32 precision, not a physical gap allowance
     a.X=b.X;a.Z=b.Z;a.e=err;
    }
    b.used=true;continue next;
   }
   break;
  }
 }
 for(const r of rows)if(!r.used){r.next=null;out.push(r)}
 return out;
}
export function rectangles(rows,sides,region){
 let list=pair(rows,sides,region);
 for(let pass=0;pass<4;pass++){
  const n=list.length;
  list=merge(merge(list,false),true);
  if(list.length===n)break;
 }
 return list;
}
// The hierarchy stores bounds and a conservative upper bound on the angular
// area of every individual descendant. No wall-size or distance cutoff.
export function panelTree(rows,sides,region){
 // An exterior backdrop cannot occlude anything between two points inside
 // the playable bounds. It still renders and can itself be occluded.
 let list=rectangles(rows,sides,region);
 if(region){
  const [x0,z0,x1,z1]=region;
  list=list.filter(a=>Math.min(a.x,a.X)<=x1&&Math.max(a.x,a.X)>=x0&&Math.min(a.z,a.Z)<=z1&&Math.max(a.z,a.Z)>=z0);
 }
 if(!list.length)return null;
 const n=list.length,codes=new Uint32Array(4*n),nodes=[];
 for(const a of list)a.area=Math.hypot(a.X-a.x,a.Z-a.z)*(a.Y-a.y);
 function build(lo,hi,depth){
  let x=Infinity,y=Infinity,z=Infinity,X=-Infinity,Y=-Infinity,Z=-Infinity,max=0,min=Infinity;
  for(let j=lo;j<hi;j++){
   const a=list[j];x=Math.min(x,a.x,a.X);y=Math.min(y,a.y);z=Math.min(z,a.z,a.Z);
   X=Math.max(X,a.x,a.X);Y=Math.max(Y,a.Y);Z=Math.max(Z,a.z,a.Z);
   max=Math.max(max,a.area);min=Math.min(min,a.area);
  }
  const pos=nodes.length;
  nodes.push(x,y,z,X,Y,Z,max,lo*4,hi*4);
  if(hi-lo<=28||depth>=30)return pos;
  const byArea=max>min*16,axis=byArea?3:Math.max(Y-y,Z-z)<X-x?0:Z-z>Y-y?2:1;
  const pivot=byArea?Math.sqrt(min*max):axis===0?x+X:axis===1?y+Y:z+Z;
  let m=lo;
  for(let j=lo;j<hi;j++){
   const a=list[j];
   if((axis===3?a.area:axis===0?a.x+a.X:axis===2?a.z+a.Z:a.y+a.Y)<pivot){
    list[j]=list[m];list[m++]=a;
   }
  }
  if(m===lo||m===hi)m=lo+((hi-lo)>>1);
  nodes[pos+7]=-1;
  build(lo,m,depth+1);
  nodes[pos+8]=build(m,hi,depth+1);
  return pos;
 }
 build(0,n,0);
 // Dictionary-code repeated corners and storeys losslessly. If a future
 // tile outgrows 16-bit indices, keep its original 32-bit codes.
 const corners=[],height=[],columns=new Map(),levels=new Map();
 function column(x,z){
  const key=x*.6180339887498949+z,id=columns.get(key);
  if(id!==undefined&&corners[id*2]===x&&corners[id*2+1]===z)return id;
  const next=corners.length/2;corners.push(x,z);columns.set(key,next);return next;
 }
 function level(y){
  let k=levels.get(y);
  if(k===undefined){k=height.length;height.push(y);levels.set(y,k)}
  return k;
 }
 for(let j=0,k=0;j<n;j++,k+=4){
  const a=list[j];codes[k]=column(a.x,a.z);codes[k+1]=column(a.X,a.Z);
  codes[k+2]=4*level(a.y)+a.side+1;codes[k+3]=level(a.Y);
 }
 const panels=corners.length<=131072&&height.length<=16384?new Uint16Array(codes):codes;
 return {panels,nodes:new Float32Array(nodes),columns:new Float32Array(corners),levels:new Float32Array(height)};
}