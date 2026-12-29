// Prepare draw buffers once in the decoder worker. Cache only plain typed
// arrays, never WebGL handles or account data. All input indices are retained.
const identity=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);

function bounds(p){
 let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
 for(let i=0;i<p.length;i+=3){
  const x=p[i],y=p[i+1],z=p[i+2];
  if(x<x0)x0=x;if(y<y0)y0=y;if(z<z0)z0=z;
  if(x>x1)x1=x;if(y>y1)y1=y;if(z>z1)z1=z;
 }
 const x=(x0+x1)*.5,y=(y0+y1)*.5,z=(z0+z1)*.5;
 let radius=0;
 for(let j=0;j<p.length;j+=3){
  const a=p[j]-x,b=p[j+1]-y,c=p[j+2]-z;radius=Math.max(radius,a*a+b*b+c*c);
 }
 return [x,y,z,Math.sqrt(radius)];
}
function packNormals(row){
 const n=row.n,s=new Int8Array(n.length);
 for(let j=0;j<n.length;j++)s[j]=Math.round(n[j]*127);
 row.n=s;
}
function merge(rows,total,indexCount){
 const p=new Float32Array(3*total),n=new Float32Array(p.length);
 const i=total<65535?new Uint16Array(indexCount):new Uint32Array(indexCount);
 let pos=0,ix=0;
 for(const row of rows){
  p.set(row.p,pos);n.set(row.n,pos);
  const base=pos/3;
  for(let k=0;k<row.i.length;k++)i[ix++]=base+row.i[k];
  pos+=row.p.length;
 }
 return {m:rows[0].m,p,i,n};
}
// Apply the inverse transpose to normals, including non-uniformly scaled parts.
function transform(row,m){
 const [a,b,c,,d,e,f,,g,h,i,,tx,ty,tz]=m;
 const A=e*i-f*h,B=f*g-d*i,C=d*h-e*g,D=h*c-i*b,E=i*a-g*c,F=g*b-h*a,G=b*f-c*e,H=c*d-a*f,I=a*e-b*d;
 if(a*A+b*B+c*C<1e-9)return false;
 const {p,n}=row;
 for(let j=0;j<p.length;j+=3){
  let x=p[j],y=p[j+1],z=p[j+2];
  p[j]=a*x+d*y+g*z+tx;p[j+1]=b*x+e*y+h*z+ty;p[j+2]=c*x+f*y+i*z+tz;
  x=n[j];y=n[j+1];z=n[j+2];
  const X=A*x+D*y+G*z,Y=B*x+E*y+H*z,Z=C*x+F*y+I*z;
  const scale=1/Math.sqrt(X*X+Y*Y+Z*Z||1);
  n[j]=X*scale;n[j+1]=Y*scale;n[j+2]=Z*scale;
 }
 return true;
}

// Leaf shades use the same shader and roughness. Preserve their exact
// per-face tint in a normalized color attribute and submit them together.
function leaves(parts,tints){
 const foliage=parts.filter(p=>tints[p.m]);
 if(foliage.length<2)return parts;
 const count=foliage.reduce((s,p)=>s+p.p.length/3,0);
 const row=merge(foliage,count,foliage.reduce((s,p)=>s+p.i.length,0));
 const colors=row.color=new Uint16Array(row.p.length);
 let k=0;
 for(const p of foliage){
  const [r,g,b]=tints[p.m].map(x=>Math.round(65535*x));
  for(let i=0;i<p.p.length;i+=3){colors[k++]=r;colors[k++]=g;colors[k++]=b}
 }
 return [...parts.filter(p=>!tints[p.m]),row];
}
export function prepareScene(decoded,name,separate=[],tints=null){
 const batches=new Map(),out=[],keep=new Set(separate),opaque=[];
 function flush(batch){
  if(!batch.rows.length)return;
  const row=batch.rows.length===1?batch.rows[0]:merge(batch.rows,batch.vertices,batch.indices);
  opaque.push(row);batch.rows=[];batch.vertices=batch.indices=0;
 }
 for(const o of decoded.list){
  if(tints)o.parts=leaves(o.parts,tints);
  const parts=[];
  for(const row of o.parts){
   if(o.mats.length!==16||name==='trees'||row.uv||row.color||keep.has(row.m)||!transform(row,o.mats)){
    parts.push(row);continue;
   }
   const x=Math.floor(row.p[0]/100),z=Math.floor(row.p[2]/100);
   const key=row.m+'/'+x+'/'+z;
   let batch=batches.get(key);
   if(!batch)batches.set(key,batch={rows:[],vertices:0,indices:0});
   if(batch.vertices+row.p.length/3>=65535)flush(batch);
   batch.rows.push(row);batch.vertices+=row.p.length/3;batch.indices+=row.i.length;
  }
  if(parts.length)out.push({...o,parts});
 }
 for(const batch of batches.values())flush(batch);
 if(opaque.length)out.push({id:-1,name,mats:identity(),parts:opaque});
 let triangles=0,bytes=0;
 for(const o of out){
  bytes+=o.mats.byteLength;
  for(const row of o.parts){
   row.sphere=bounds(row.p);packNormals(row);
   bytes+=row.p.byteLength+row.n.byteLength+row.i.byteLength+(row.uv?.byteLength||0)+(row.color?.byteLength||0);
   triangles+=row.i.length*o.mats.length/48;
  }
 }
 return {list:out,texture:decoded.texture,triangles,bytes};
}