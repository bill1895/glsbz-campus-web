// Static, opaque, continuous panels only. Rank by solid angle at the eye.
// The panel hierarchy never rejects geometry directly. A complete bounding
// box must lie strictly inside all five planes of a verified shadow volume.
function write(p,i,x,y,z,c){p[i]=x;p[i+1]=y;p[i+2]=z;p[i+3]=c}
function inside(planes,x,y,z,X,Y,Z){
 for(let k=0;k<6;k++){
  const p=planes[k],n=p.normal;
  if(n.x*(n.x<0?x:X)+n.y*(n.y<0?y:Y)+n.z*(n.z<0?z:Z)+p.constant<0)return false;
 }
 return true;
}
function solid(x,y,d){return Math.atan2(x*y,d*Math.sqrt(x*x+y*y+d*d))}
export function solidCover(){
 const trees=[],top=Array.from({length:20},()=>({score:0,p:new Float64Array(20)}));
 let eye,planes,near,columns,levels,n=0,threshold=0;
 function add(tree){if(tree?.nodes?.length&&tree.columns&&tree.levels)trees.push(tree)}
 function visit(a,i){
  const s0=a[i]*2,s1=a[i+1]*2,code=a[i+2];
  const x=columns[s0],z=columns[s0+1],X=columns[s1],Z=columns[s1+1],base=levels[code>>>2],cap=levels[a[i+3]];
  const dx=eye.x-x,dz=eye.z-z,w=X-x,h=Z-z,len=Math.sqrt(w*w+h*h);
  let nx=-h/len,nz=w/len,d=nx*dx+nz*dz;
  if(!len||((code&3)-1)*d<0||Math.abs(d)<=near)return;
  if(d<0){nx=-nx;nz=-nz;d=-d}
  const u=(w*dx+h*dz)/len,v=eye.y;
  const du=Math.max(0,-u,u-len),dv=Math.max(0,base-v,v-cap),sq=du*du+dv*dv+d*d;
  if(len*(cap-base)*d<=threshold*sq*Math.sqrt(sq))return;
  if(!inside(planes,Math.min(x,X),base,Math.min(z,Z),Math.max(x,X),cap,Math.max(z,Z)))return;
  // Bound Float32 error and any tiny accumulated coplanarity error. A new
  // eye position always triggers a fresh volume; no fixed motion margin.
  const eps=2e-6*Math.max(d,len,cap-base,Math.abs(x),Math.abs(z),Math.abs(X),Math.abs(Z),Math.abs(base),Math.abs(cap));
  const mw=eps*(1+Math.max(Math.abs(u),Math.abs(u-len))/d);
  const mh=eps*(1+Math.max(Math.abs(v-base),Math.abs(v-cap))/d);
  if(2*mw>=len||2*mh>=cap-base)return;
  const left=mw-u,right=len-mw-u,low=base+mh-v,high=cap-mh-v;
  // Integral over a rectangle, in steradians. Scaling both the wall and
  // the eye distance by the same amount leaves its priority unchanged.
  let score=solid(right,high,d)-solid(left,high,d)-solid(right,low,d)+solid(left,low,d);
  if(!(score>threshold))return;
  // Prefer angular coverage in both directions. A thin rail can be long
  // on screen without concealing the complete bounds of any instance.
  const broad=Math.atan2(d*(right-left),d*d+right*left),tall=Math.atan2(d*(high-low),d*d+high*low);
  score*=Math.min(broad,tall)/Math.max(broad,tall);
  if(!(score>threshold))return;
  let k=Math.min(n,top.length-1);
  const slot=top[k];
  while(k>0&&top[k-1].score<score){top[k]=top[k-1];k--}
  top[k]=slot;slot.score=score;if(n<top.length)n++;
  if(n===top.length)threshold=top[n-1].score;
  const p=slot.p,ux=w/len,uz=h/len,plane=nx*x+nz*z,s=ux*x+uz*z;
  const l=-left/d,r=right/d,lo=-low/d,hi=high/d;
  write(p,0,-nx,0,-nz,plane-eps*2);
  write(p,4,ux-l*nx,0,uz-l*nz,-s-mw+l*plane);
  write(p,8,-ux-r*nx,0,-uz-r*nz,s+len-mw+r*plane);
  write(p,12,-lo*nx,1,-lo*nz,-base-mh+lo*plane);
  write(p,16,-hi*nx,-1,-hi*nz,cap-mh+hi*plane);
 }
 function rank(a,i){
  const x=Math.max(0,a[i]-eye.x,eye.x-a[i+3]),y=Math.max(0,a[i+1]-eye.y,eye.y-a[i+4]),z=Math.max(0,a[i+2]-eye.z,eye.z-a[i+5]);
  return a[i+6]/Math.max(near*near,x*x+y*y+z*z);
 }
 function walk(nodes,a,i){
  if(!inside(planes,nodes[i],nodes[i+1],nodes[i+2],nodes[i+3],nodes[i+4],nodes[i+5]))return;
  const start=nodes[i+7],end=nodes[i+8];
  if(start>=0){for(let j=start;j<end;j+=4)visit(a,j);return}
  const left=i+9,r=rank(nodes,end),l=rank(nodes,left);
  if(l>r){
   if(l>threshold)walk(nodes,a,left);
   if(r>threshold)walk(nodes,a,end);
  }else{
   if(r>threshold)walk(nodes,a,end);
   if(l>threshold)walk(nodes,a,left);
  }
 }
 function update(view,position,perspective=true,clip=0){
  n=0;threshold=0;
  if(!perspective)return;
  planes=view.planes;eye=position;near=clip;
  for(const tree of trees)tree.rank=rank(tree.nodes,0);
  trees.sort((a,b)=>b.rank-a.rank);
  for(const tree of trees){
   if(tree.rank<=threshold)break;
   columns=tree.columns;levels=tree.levels;
   walk(tree.nodes,tree.panels,0);
  }
 }
 function behind(b,i){
  outer:for(let k=0;k<n;k++){
   const p=top[k].p;
   for(let j=0;j<20;j+=4){
    const x=p[j],y=p[j+1],z=p[j+2];
    if(x*b[x<0?i+3:i]+y*b[y<0?i+4:i+1]+z*b[z<0?i+5:i+2]+p[j+3]<=0)continue outer;
   }
   return true;
  }
  return false;
 }
 return {add,update,behind};
}