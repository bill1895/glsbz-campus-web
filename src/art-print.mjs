export const fonts=[
 ['黑体','"Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif'],
 ['宋体','"Songti SC","SimSun","STSong","Noto Serif CJK SC",serif'],
 ['楷体','"Kaiti SC","KaiTi","STKaiti","BiauKai",cursive'],
 ['圆体','"YouYuan","Yuanti SC","Hiragino Maru Gothic ProN","Arial Rounded MT Bold",sans-serif'],
 ['等宽','"Consolas","Sarasa Mono SC","Courier New",monospace']
];
export const toolNames={pen:'画笔',spray:'喷枪',poster:'海报'};
export const paperNames=['素笺','色带','双框'];
export function bounds(a){
 if(a.kind==='poster'){
  const rad=a.angle*Math.PI/180,s=Math.abs(Math.sin(rad)),c=Math.abs(Math.cos(rad));
  const w=a.width*(c+s/a.ratio),h=a.width*(s+c/a.ratio);
  return {x:0,y:0,w:w+.012,h:h+.012};
 }
 let l=Infinity,b=Infinity,r=-Infinity,t=-Infinity;
 for(const [x,y]of a.pts){l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,y);t=Math.max(t,y)}
 const pad=a.width*(a.kind==='pen'?.56:.69)+.008;
 return {x:(l+r)*.5,y:(t+b)*.5,w:r-l+2*pad,h:t-b+2*pad};
}

function lines(g,str,width){
 const rows=[];
 for(const raw of str.split('\n')){
  let line='';
  for(const char of Array.from(raw)){
   if(line&&g.measureText(line+char).width>width){rows.push(line);line=''}
   line+=char;
  }
  rows.push(line);
 }
 return rows;
}
// Typeset in a common design space. The preview, campus texture and
// moderation thumbnails share the same explicit line breaks and alignment.
export function poster(g,a,w,h){
 g.save();g.scale(w/800,h/(800/a.ratio));
 const W=800,H=W/a.ratio,m=a.layout===2?78:60,inner=W-m*2;
 g.fillStyle=a.paper;g.fillRect(0,0,W,H);
 g.fillStyle=a.accent;g.strokeStyle=a.accent;
 if(a.layout===1){
  g.fillRect(0,0,W,33);g.fillRect(0,H-17,W,17);
  for(let i=0;i<5;i++){g.beginPath();g.arc(W-62-i*23,H-49,6,0,Math.PI*2);g.fill()}
 }else if(a.layout===2){
  g.lineWidth=8;g.strokeRect(22,22,W-44,H-44);
  g.lineWidth=2;g.strokeRect(36,36,W-72,H-72);
  for(const x of [36,W-36])for(const y of [36,H-36])g.fillRect(x-7,y-7,14,14);
 }
 let top=0,space=H;
 if(a.photo||a._image){
  const words=!!(a.title||a.text),padding=a.layout===0&&!words?0:m;
  const x=padding,y=padding,width=W-padding*2,height=words?H*.48:H-padding*2;
  const img=a._image;
  if(img){
   const f=(a.fit===1?Math.max:Math.min)(width/img.width,height/img.height);
   const tw=img.width*f,th=img.height*f;
   g.save();g.beginPath();g.rect(x,y,width,height);g.clip();
   g.drawImage(img,x+(width-tw)/2,y+(height-th)/2,tw,th);g.restore();
  }else{
   g.save();g.globalAlpha=.13;g.fillStyle=a.accent;g.fillRect(x,y,width,height);g.restore();
  }
  if(!words){g.restore();return}
  top=y+height-20;space=H-top;
 }
 const family=fonts[a.font][1],weight=a.bold?'800':'500';
 const size=H<630?.88:1,align=a.align;
 const X=align==='left'?m:align==='right'?W-m:W/2;
 let title,body,fs,hs,hh,lh,block;
 for(let f=size*a.scale/100;f>.07;f*=.94){
  hs=f*89;fs=f*42;
  g.font=weight+' '+hs+'px '+family;
  title=a.title?lines(g,a.title,inner):[];
  g.font=(a.bold?600:400)+' '+fs+'px '+family;
  body=a.text?lines(g,a.text,inner):[];
  hh=hs*1.17;lh=fs*a.spacing/100;
  block=title.length*hh+body.length*lh+(title.length&&body.length?43:0);
  if(block<=space-Math.min(m*2,space*.24))break;
 }
 let y=top+(space-block)*.5;
 g.textAlign=align;g.textBaseline='middle';g.fillStyle=a.ink;
 g.font=weight+' '+hs+'px '+family;
 for(const t of title){g.fillText(t,X,y+hh*.5,inner);y+=hh}
 if(title.length&&body.length){
  if(a.layout!==0){
   g.fillStyle=a.accent;const line=a.layout===2?inner:122;
   g.fillRect(X-(align==='left'?0:align==='right'?line:line/2),y+17,line,a.layout===2?2:7);
  }
  y+=43;g.fillStyle=a.ink;
 }
 g.font=(a.bold?600:400)+' '+fs+'px '+family;
 for(const t of body){g.fillText(t,X,y+lh*.5,inner);y+=lh}
 g.restore();
}
function dots(g,a){
 let seed=a.seed|0;
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
 const radius=a.width*.5;
 let length=0;
 for(let i=1;i<a.pts.length;i++)length+=Math.hypot(a.pts[i][0]-a.pts[i-1][0],a.pts[i][1]-a.pts[i-1][1]);
 const step=Math.max(.002,radius*.14,length/1600);
 const per=Math.min(32,Math.max(6,Math.floor(18000/(length/step+a.pts.length+3))));
 function mist(x,y){
  for(let i=0;i<per;i++){
   const k=rand()*6.283185,dist=radius*Math.pow(rand(),.72);
   const size=radius*(.012+rand()*.082)*(1-.3*dist/radius);
   g.globalAlpha=.28+rand()*.54;
   g.beginPath();g.arc(x+Math.cos(k)*dist,y+Math.sin(k)*dist,size,0,Math.PI*2);g.fill();
  }
 }
 const [fx,fy]=a.pts[0];mist(fx,fy);mist(fx,fy);mist(fx,fy);
 for(let i=1;i<a.pts.length;i++){
  const [x,y]=a.pts[i],[ox,oy]=a.pts[i-1];
  const count=Math.ceil(Math.hypot(x-ox,y-oy)/step);
  for(let j=1;j<=count;j++)mist(ox+(x-ox)*j/count,oy+(y-oy)*j/count);
 }
}
export function paintSurface(canvas,a,region,triangles){
 const g=canvas.getContext('2d'),{x,y,w,h}=region;
 g.clearRect(0,0,canvas.width,canvas.height);g.save();
 g.scale(canvas.width/w,canvas.height/h);g.translate(w*.5-x,h*.5+y);
 if(triangles){
  g.beginPath();
  const x0=x-w*.5,x1=x+w*.5,y0=y-h*.5,y1=y+h*.5;
  for(const [A,B,C,D,E,F] of triangles){
   if(Math.min(A,C,E)>x1||Math.max(A,C,E)<x0||Math.min(B,D,F)>y1||Math.max(B,D,F)<y0)continue;
   g.moveTo(A,-B);g.lineTo(C,-D);g.lineTo(E,-F);g.closePath();
  }
  g.clip();
 }
 g.fillStyle=g.strokeStyle=a.ink;
 if(a.kind==='poster'){
  g.rotate(a.angle*Math.PI/180);g.translate(-a.width*.5,-a.width/a.ratio*.5);poster(g,a,a.width,a.width/a.ratio);
 }else{
  g.scale(1,-1);
  if(a.kind==='spray')dots(g,a);
  else{
   g.lineCap='round';g.lineJoin='round';g.lineWidth=a.width;g.beginPath();
   if(a.pts.length<2){g.arc(...a.pts[0],a.width*.5,0,Math.PI*2);g.fill()}
   else{
    g.moveTo(...a.pts[0]);
    for(let i=1;i<a.pts.length-1;i++){
     const [a0,b0]=a.pts[i],[a1,b1]=a.pts[i+1];
     g.quadraticCurveTo(a0,b0,(a0+a1)*.5,(b0+b1)*.5);
    }
    g.lineTo(...a.pts.at(-1));g.stroke();
   }
  }
 }
 g.restore();
}
export function thumbnail(canvas,a,side=156){
 const box=bounds(a),s=side/Math.max(box.w,box.h);
 canvas.width=Math.max(1,Math.round(box.w*s));canvas.height=Math.max(1,Math.round(box.h*s));
 paintSurface(canvas,a,box);
}
