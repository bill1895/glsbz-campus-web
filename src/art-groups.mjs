// Admin-only. Never rewrite a world stroke or its creator, ID or revision.
import {bounds} from './art-print.mjs';
export const defaults={minutes:10,gap:.8};
export const areas={
 gate:'校门',streets:'道路与广场',sport:'运动场',decor:'校园设施',science:'科技综合楼',
 school:'教学区',east:'东区',north:'北区',park:'生物科技园',bank:'未名池畔'
};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const shift=(a,b,s)=>[a[0]+s*b[0],a[1]+s*b[1],a[2]+s*b[2]];
const unit=a=>a.map(x=>x/Math.hypot(...a));
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const clamp=x=>Math.max(0,Math.min(1,x));

function basis(a){
 const n=unit(a.n),u=unit(shift(a.u,n,-dot(a.u,n))),v=unit(cross(n,u));
 return {o:a.o,n,u,v};
}
const world=(f,x,y)=>shift(shift(f.o,f.u,x),f.v,y);
const local=(f,p)=>{const d=sub(p,f.o);return [dot(d,f.u),dot(d,f.v)]};
const square=x=>x*x;
function distance2(a,b){
 return square(a[0]-b[0])+square(a[1]-b[1])+square(a[2]-b[2]);
}
// Closest points on two finite segments, including isolated brush dots.
function segmentDistance2(p,q,r,s){
 const u=sub(q,p),v=sub(s,r),w=sub(p,r);
 const a=dot(u,u),b=dot(u,v),c=dot(v,v),d=dot(u,w),e=dot(v,w);
 if(a<1e-12)return c<1e-12?distance2(p,r):distance2(p,shift(r,v,clamp(e/c)));
 if(c<1e-12)return distance2(shift(p,u,clamp(-d/a)),r);
 const det=a*c-b*b;
 let x=det>1e-12?clamp((b*e-c*d)/det):0,y=(b*x+e)/c;
 if(y<0){y=0;x=clamp(-d/a)}
 else if(y>1){y=1;x=clamp((b-d)/a)}
 return distance2(shift(p,u,x),shift(r,v,y));
}

const cache=new WeakMap();
function describe(r){
 let item=cache.get(r);
 if(item)return item;
 const a=r.art,f=basis(a),box=bounds(a);
 const pts=(a.pts||[[0,0]]).map(([x,y])=>world(f,x,y));
 const lo=pts[0].slice(),hi=pts[0].slice(),rad=a.width*.5;
 for(const p of pts)for(let k=0;k<3;k++){
  lo[k]=Math.min(lo[k],p[k]-rad);hi[k]=Math.max(hi[k],p[k]+rad);
 }
 item={r,f,box,pts,lo,hi,rad};
 cache.set(r,item);return item;
}
function near(a,b,gap){
 // A floor and a wall can touch, as can opposite sides of a thin wall.
 if(dot(a.f.n,b.f.n)<.985)return false;
 const delta=sub(a.f.o,b.f.o);
 if(Math.abs(dot(delta,a.f.n))>.12||Math.abs(dot(delta,b.f.n))>.12)return false;
 let dist=0;
 for(let k=0;k<3;k++)dist+=square(Math.max(0,a.lo[k]-b.hi[k],b.lo[k]-a.hi[k]));
 if(dist>gap*gap+1e-9)return false;
 const limit=gap+a.rad+b.rad,limit2=limit*limit+1e-9;
 const A=a.pts,B=b.pts;
 if(distance2(A[0],B[0])<=limit2)return true;
 for(let i=0;i<Math.max(1,A.length-1);i++){
  const p=A[i],q=A[i+1]||p;
  for(let j=0;j<Math.max(1,B.length-1);j++){
   const r=B[j],s=B[j+1]||r;
   let apart=false;
   for(let k=0;k<3;k++){
    if(Math.max(p[k],q[k])+limit+1e-8<Math.min(r[k],s[k])||Math.min(p[k],q[k])>Math.max(r[k],s[k])+limit+1e-8){apart=true;break}
   }
   if(!apart&&segmentDistance2(p,q,r,s)<=limit2)return true;
  }
 }
 return false;
}
function buckets(a,extra,fn){
 const [x0,y0,z0]=a.lo.map(x=>Math.floor((x-extra)/4));
 const [x1,y1,z1]=a.hi.map(x=>Math.floor((x+extra)/4));
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(let z=z0;z<=z1;z++)fn(x+','+y+','+z);
}

function combine(parts){
 // IDs are the draw order in the 3D client, including after an undo/redo.
 parts.sort((a,b)=>a.r.id-b.r.id);
 const first=parts[0],f=first.f;
 const min=[Infinity,Infinity],max=[-Infinity,-Infinity];
 let start=Infinity,end=-Infinity;
 const layers=parts.map(({r,f:src,box})=>{
  const c=local(f,world(src,box.x,box.y));
  const ux=dot(src.u,f.u),uy=dot(src.u,f.v),vx=dot(src.v,f.u),vy=dot(src.v,f.v);
  const half=[(Math.abs(ux)*box.w+Math.abs(vx)*box.h)/2,(Math.abs(uy)*box.w+Math.abs(vy)*box.h)/2];
  for(let k=0;k<2;k++){min[k]=Math.min(min[k],c[k]-half[k]);max[k]=Math.max(max[k],c[k]+half[k])}
  start=Math.min(start,r.created);end=Math.max(end,r.created);
  return {r,box,c,ux,uy,vx,vy};
 });
 const w=max[0]-min[0],h=max[1]-min[1];
 const center=world(f,min[0]+w/2,min[1]+h/2);
 const {uid,author,art}=first.r;
 return {id:first.r.id,lastId:parts.at(-1).r.id,uid,author,layer:art.layer,poster:art.kind==='poster',
  layers,start,end,center,f,min,max,w,h};
}

// Partition by stable author ID and model layer. The moving time window and
// 4 m grid prune candidates, but only actual stroke distances decide membership.
export function groupWorks(rows,{minutes=defaults.minutes,gap=defaults.gap,single=false}={}){
 const sorted=[...new Map(rows.map(r=>[r.id,r])).values()].sort((a,b)=>a.created-b.created||a.id-b.id);
 const items=sorted.map(describe),parent=items.map((_,i)=>i);
 const roots=i=>{while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i]}return i};
 const cutoff=minutes*60000,grids=new Map();
 if(!single)items.forEach((a,i)=>{
  if(a.r.art.kind==='poster'||!a.r.uid)return;
  const key=a.r.uid+'/'+a.r.art.layer;
  let grid=grids.get(key);if(!grid)grids.set(key,grid=new Map());
  const visited=new Set();
  buckets(a,gap,k=>{
   const bin=grid.get(k);if(!bin)return;
   for(let l=bin.length-1;l>=0;l--){
    const j=bin[l],b=items[j];
    if(a.r.created-b.r.created>cutoff)break;
    const left=roots(i),right=roots(j);
    if(left===right||visited.has(j))continue;
    visited.add(j);
    if(near(a,b,gap))parent[Math.max(left,right)]=Math.min(left,right);
   }
  });
  buckets(a,0,k=>{const bin=grid.get(k);if(bin)bin.push(i);else grid.set(k,[i])});
 });
 const groups=new Map();
 items.forEach((a,i)=>{const root=roots(i);if(!groups.has(root))groups.set(root,[]);groups.get(root).push(a)});
 return [...groups.values()].map(combine).sort((a,b)=>b.end-a.end||b.lastId-a.lastId);
}

export function locationLink(group){
 const {center:[x,y,z],f:{n,v},w,h}=group;
 const dist=Math.min(39,Math.max(2.6,Math.max(w,h)*1.24));
 const [dx,dy,dz]=n.map((n0,i)=>(n0-(n[1]>.82?v[i]*.22:0))*dist);
 const height=Math.max(0,y+dy-1.625);
 const pos=[x+dx,-z-dz,height,Math.atan2(-dx,dz),Math.atan2(y-(height+1.625),Math.hypot(dx,dz))];
 return '/#location='+encodeURIComponent(JSON.stringify(pos.map(x=>+x.toFixed(4))));
}
export function place(g){
 const y=g.f.n[1],face=y>.82?'地面':Math.abs(y)<.24?'墙面':'斜面';
 return (areas[g.layer]||g.layer)+' · '+face;
}
