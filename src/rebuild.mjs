// Rebuild distant vegetation and grass with deterministic placement.
// Coordinates here use Three axes (east, height, south), in metres.
function surface(m,n,box=false) {
 const vertices=box?24:6;
 return {m,p:new Float32Array(n*vertices*3),i:new (vertices*n>65535?Uint32Array:Uint16Array)(n*(box?36:6)),cursor:0};
}
function check(s) {
 if(s.cursor*3!==s.p.length)throw Error('Procedural geometry count');
 delete s.cursor;return s;
}
const faces=[0,2,1,0,3,2,4,5,6,4,6,7,0,1,5,0,5,4,1,2,6,1,6,5,2,3,7,2,7,6,3,0,4,3,4,7];
export function city(layout,columns,win) {
 const layers=new Map(layout.map(([m,n])=>[m,surface(m,n,true)]));
 const corners=new Float32Array(24);
 const [X,Z,Y,H,W,D,M,R,N]=columns;
 for(let t=0;t<X.length;t++){
  const x=X[t]/50,z=Z[t]/50,top=Y[t]/50,h=H[t]/50,w=W[t]/50,d=D[t]/50;
  const a=17*Math.sin(x*.008)*Math.cos(z*.011)*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  function box(m,ox,oy,y,b,l,r){
   const layer=layers.get(m),{p,i,cursor}=layer;
   for(let j=0;j<8;j++){
    const u=ox+((j%4==1||j%4==2)?b:-b)/2,v=oy+((j&2)?l:-l)/2;
    corners[j*3]=x+u*c-v*s;corners[j*3+1]=y+(j<4?-r:r)/2;corners[j*3+2]=z-u*s-v*c;
   }
   let ptr=cursor*3,off=cursor*1.5;
   for(let f=0;f<36;f++){
    const k=f%6,corner=faces[f]*3;
    if(k<3||k===5){p[ptr++]=corners[corner];p[ptr++]=corners[corner+1];p[ptr++]=corners[corner+2]}
    i[off++]=cursor+Math.floor(f/6)*4+(k<3?k:k===3?0:k===4?2:3);
   }
   layer.cursor+=24;
  }
  box(M[t],0,0,top-h/2,w,d,h);
  box(R[t],0,0,top+.082,w+.283,d+.271,.317);
  for(let j=0;j<N[t];j++){
   const y=top-[2.17,5.244,8.23,11.39][j];
   box(win,(x>0?-1:1)*w*.5,.124,y,.16,d*.724,1.216);
   box(win,.431,(z<0?-1:1)*d*.5,y,w*.716,.172,1.216);
  }
 }
 return [...layers.values()].map(check);
}

// Python's positive single-word seed and 53-bit random() sequence. The original
// grass generator draws from a local Random(190708) independent of other beds.
function plantRandom(seed){
 const mt=new Uint32Array(624);mt[0]=19650218;
 for(let j=1;j<624;j++)mt[j]=Math.imul(mt[j-1]^mt[j-1]>>>30,1812433253)+j;
 let i=1;
 for(let j=0;j<1247;j++){
  const t=mt[i-1];
  mt[i]=(mt[i]^Math.imul(t^t>>>30,j<624?1664525:1566083941))+(j<624?seed:-i);
  if(++i===624){mt[0]=mt[623];i=1}
 }
 mt[0]=0x80000000;i=624;
 function next(){
  if(i===624){
   for(let k=0;k<624;k++){
    const v=mt[k]&0x80000000|mt[(k+1)%624]&0x7fffffff;
    mt[k]=mt[(k+397)%624]^v>>>1^(v&1?0x9908b0df:0);
   }
   i=0;
  }
  let y=mt[i++];y^=y>>>11;y^=(y<<7)&0x9d2c5680;y^=(y<<15)&0xefc60000;
  return (y^y>>>18)>>>0;
 }
 return {rand:()=>((next()>>>5)*67108864+(next()>>>6))/9007199254740992,
         choice:()=>{let v;do{v=next()>>>29}while(v>=6);return v}};
}
export function meadow(layout) {
 const layers=layout.map(([m,n])=>surface(m,n)),{rand,choice}=plantRandom(190708);
 const {cos,sin}=Math,ct=cos(.12),st=sin(.12);
 for(let i=0;i<18;i++){rand();choice();rand();rand()}
 function blade(x,y,a,h,l,w,idx){
  const layer=layers[idx],{p,i,cursor}=layer;
  const c=cos(a),s=sin(a),u=cos(h),v=sin(h);
  const dx=c*u*l,dy=s*u*l,dz=v*l;
  const cx=x+dx*.438+(-c*v*ct+s*st)*l*.12,cy=y+dy*.438+(-s*v*ct-c*st)*l*.12,cz=-.046+dz*.438+u*ct*l*.12;
  const ex=(-s*ct-c*v*st)*w*.49,ey=(c*ct-s*v*st)*w*.49,ez=u*st*w*.49;
  let k=cursor*3;
  function pt(x,y,z){p[k++]=x;p[k++]=z;p[k++]=-y}
  pt(x,y,-.046);pt(cx-ex,cy-ey,cz-ez);pt(x+dx,y+dy,dz-.046);
  pt(x,y,-.046);pt(x+dx,y+dy,dz-.046);pt(cx+ex,cy+ey,cz+ez);
  for(let j=0;j<6;j++){i[cursor+j]=cursor+j}
  layer.cursor+=6;
 }
 for(let k=0;k<1441;k++){
  const y=286+179*rand(),x=73.53-(y-286.71)*(21.07/158.79)+5.831+70.169*rand();
  if(x>117)continue;
  for(let j=0;j<14;j++){
   const a=rand()*2*Math.PI,u=x+2.38*cos(a)*rand(),v=y+2.31*sin(a)*rand(),t=a+2*rand()-1;
   for(let d=0;d<3;d++)blade(u,v,t+2.09*d,.35+.77*rand(),.14+.38*rand(),.038+.099*rand(),choice());
  }
 }
 return layers.map(check);
}