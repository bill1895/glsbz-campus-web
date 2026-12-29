import {encodeMark,frameBytes,readFrame} from './ink-wire.mjs';

// The same zigzag ranges as the wire format, measured in millimetres.
const size=d=>d>=-64&&d<64?1:d>=-8192&&d<8192?2:3;
const line=(a,b)=>size(Math.round((b[0]-a[0])*1000))+size(Math.round((b[1]-a[1])*1000));

// Progressive Douglas-Peucker. Always split the worst remaining chord first.
// Use distance to the finite segment so a reversal or loop isn't lost when
// the two ends of a stroke are close. Both original endpoints are mandatory.
export function outline(pts,budget){
 const last=pts.length-1,chosen=new Uint8Array(pts.length),pending=[];
 chosen[0]=chosen[last]=1;
 function offer(a,b){
  if(b<=a+1)return;
  const x=pts[a][0],y=pts[a][1],dx=pts[b][0]-x,dy=pts[b][1]-y,len=dx*dx+dy*dy;
  let error=1e-16,index=-1;
  for(let i=a+1;i<b;i++){
   const u=pts[i][0]-x,v=pts[i][1]-y,t=u*dx+v*dy;
   const d=t<=0?u*u+v*v:t>=len?(u-dx)**2+(v-dy)**2:(dx*v-dy*u)**2/len;
   if(d>error){error=d;index=i}
  }
  if(index>=0)pending.push({a,b,index,error});
 }
 let n=2;offer(0,last);
 while(pending.length&&budget>0){
  let j=0;
  for(let k=1;k<pending.length;k++)if(pending[k].error>pending[j].error)j=k;
  const {a,b,index:i}=pending[j];
  pending[j]=pending[pending.length-1];pending.pop();
  const extra=line(pts[a],pts[i])+line(pts[i],pts[b])-line(pts[a],pts[b])+(n===127?1:0);
  if(extra>budget)continue;
  budget-=extra;chosen[i]=1;n++;
  offer(a,i);offer(i,b);
 }
 return pts.filter((_,i)=>chosen[i]);
}

// This path is only reached when a full gzip page exceeds its share of the
// transfer target. Never mutate stored rows, realtime messages or admin data.
export function overviewFrame(raw,per){
 const {items,cursor,latest}=readFrame(raw);
 let surplus=0,large=0;
 for(const {art,wire} of items){
  if(!art?.pts)continue;
  if(wire.length<=per)surplus+=per-wire.length;else large++;
 }
 const budget=per+Math.floor(surplus/Math.max(1,large));
 const result=items.map(({id,rev,art,wire})=>{
  if(!art?.pts||wire.length<=budget)return wire;
  const pts=art.pts,ends=encodeMark(id,rev,{...art,pts:[pts[0],pts.at(-1)]});
  const reduced=outline(pts,budget-ends.length);
  return encodeMark(id,rev,{...art,pts:reduced});
 });
 return frameBytes(result,cursor,latest);
}
