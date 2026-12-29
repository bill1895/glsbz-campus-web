import {meadow,city} from './rebuild.mjs';
function packet(raw){
 const n=new DataView(raw.buffer,raw.byteOffset).getUint32(0,true);
 const header=JSON.parse(new TextDecoder().decode(raw.subarray(4,4+n)));
 return [header,raw.subarray(4+n)];
}
function reader(b){
 let off=0;
 function get(){
  let x=0,shift=0,t;
  do{t=b[off++];x|=(t&127)<<shift;shift+=7}while(t>=128);
  return (x>>>1)^-(x&1);
 }
 function column(n){
  const a=new Int32Array(n);
  let last=0;
  for(let k=0;k<n;k++)a[k]=last+=get();
  return a;
 }
 return {get,column,get offset(){return off},end:()=>{if(off!==b.length)throw Error('Misaligned data column')}};
}
export function preview(raw,palette){
 const [[rows,len],data]=packet(raw),r=reader(data.subarray(0,-len)),items=[];
 const colors=palette.map(c=>c.slice(1,4).map(x=>Math.round(x*255)));
 for(const [name,count,nt]of rows){
  const p=new Float32Array(count*9),rgb=new Uint8Array(count*9);
  const m=r.column(count),q=name==='hills'?[10,20,10]:[200,100000,200];
  for(let k=0;k<3;k++){
   const a=r.column(count*3);
   for(let j=0;j<a.length;j++){p[j*3+k]=a[j]/q[k];rgb[j*3+k]=colors[m[Math.floor(j/3)]][k]}
  }
  const trees=Array.from({length:nt},()=>[]);
  for(let k=0;k<5;k++){const a=r.column(nt);for(let j=0;j<nt;j++)trees[j].push(a[j])}
  // Water is an independent single-pass surface, never blend it with the bank.
  let used=0;
  if(name==='bank'){
   for(let i=0;i<count;i++){
    if(palette[m[i]][0]==='水')continue;
    if(used!==i*9){
     p.copyWithin(used,i*9,i*9+9);rgb.copyWithin(used,i*9,i*9+9);
    }
    used+=9;
   }
  }else used=p.length;
  items.push({name,p:p.subarray(0,used),rgb:rgb.subarray(0,used),trees});
 }
 r.end();return {items,sky:data.slice(-len)};
}
function normals({p,i}){
 const n=new Float32Array(p.length);
 for(let t=0;t<i.length;t+=3){
  const a=i[t]*3,b=i[t+1]*3,c=i[t+2]*3;
  const ux=p[b]-p[a],uy=p[b+1]-p[a+1],uz=p[b+2]-p[a+2];
  const vx=p[c]-p[a],vy=p[c+1]-p[a+1],vz=p[c+2]-p[a+2];
  const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx;
  n[a]+=x;n[a+1]+=y;n[a+2]+=z;
  n[b]+=x;n[b+1]+=y;n[b+2]+=z;
  n[c]+=x;n[c+1]+=y;n[c+2]+=z;
 }
 for(let j=0;j<n.length;j+=3){
  const x=n[j],y=n[j+1],z=n[j+2],d=x*x+y*y+z*z;
  if(d>0){const f=1/Math.sqrt(d);n[j]=x*f;n[j+1]=y*f;n[j+2]=z*f}
  else n[j+1]=1;
 }
 return n;
}
const indices=[0,1,2,4,5,6,8,9,10,12,13,14],identity=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
export function decode(raw){
 const [info,body]=packet(raw);
 let off=0;
 const [runs,x,y,z,ix]=info.lengths.map(n=>{const s=body.subarray(off,off+n);off+=n;return s});
 const rx=reader(x),ry=reader(y),rz=reader(z),ri=reader(ix),r=reader(body.subarray(off));
 let run=0;
 const list=[];
 function create(id,name,mats,rows){
  const parts=[];
  for(const row of rows){
   row.n=normals(row);
   if(id===257){
    const uv=row.uv=new Float32Array(row.p.length/3*2);
    for(let k=0;k<row.p.length;k+=3){
     uv[2*k/3]=Math.max(.00032,Math.min(.99968,.5+row.p[k]/18180));
     uv[2*k/3+1]=Math.max(.00032,Math.min(.99968,.5+row.p[k+2]/18180));
    }
   }
   parts.push(row);
  }
  if(parts.length)list.push({id,name,mats,parts});
 }
 for(const [id,name,count,mask,pr]of info.meshes){
  const mats=new Float32Array(16*count);
  for(let k=0;k<count;k++)mats.set(identity,k*16);
  for(let j=0;j<indices.length;j++)if(mask&(1<<j)){
   const at=indices[j],scale=at<12?100000:1000;
   let a=0;for(let k=0;k<count;k++)mats[16*k+at]=(a+=r.get())/scale;
  }
  const rows=[];
  for(const [m,q,n,nv,ni,qy=q]of pr){
   const p=new Float32Array(nv*3),i=nv<=65535?new Uint16Array(ni):new Uint32Array(ni);
   let a=0,b=0,c=0,j=0,t=0;
   for(let k=0;k<n;k++){
    a+=rx.get();b+=ry.get();c+=rz.get();
    const x=a/q,y=b/qy,z=c/q;
    for(let s=runs[run++];s>=0;s--){p[j++]=x;p[j++]=y;p[j++]=z}
   }
   if(j!==p.length)throw Error('Vertex run mismatch');
   for(let k=0;k<ni;k++){t+=ri.get();if(t<0||t>=nv)throw Error('Index range');i[k]=t}
   rows.push({m,p,i});
  }
  create(id,name,mats,rows);
 }
 if(info.grass)create(277,'苗圃草丛',new Float32Array(identity),meadow(info.grass));
 if(info.city){
  const [layout,num,win]=info.city;
  create(308,'山前楼群',new Float32Array(identity),city(layout,Array.from({length:9},()=>r.column(num)),win));
 }
 if(run!==runs.length)throw Error('Trailing positions');
 for(const stream of [rx,ry,rz,ri])stream.end();
 if(off+r.offset+(info.terrain||0)!==body.length)throw Error('Bad mesh data');
 const texture=info.terrain?body.slice(-info.terrain):null;
 return {list,texture};
}
