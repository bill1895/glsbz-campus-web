// Original jointed student. Metres, Y up, facing -Z. All visitors share the surface
// and material, but every player gets their own skeleton and animation clock.
import {Bone,Skeleton,SkinnedMesh,BufferGeometry,Float32BufferAttribute,Uint16BufferAttribute,MeshStandardMaterial,Vector3,Color,Mesh,Sphere,CircleGeometry,CanvasTexture,MeshBasicMaterial,SRGBColorSpace} from 'three';
const bind=[
 ['hip',null,0,.915,0],['waist','hip',0,1.038,.003],['chest','waist',0,1.238,0],['head','chest',0,1.475,-.014]
];
for(const s of [-1,1]){
 bind.push(['thigh'+s,'hip',s*.088,.911,0],['knee'+s,'thigh'+s,s*.098,.502,-.015],['ankle'+s,'knee'+s,s*.107,.105,.006],
 ['arm'+s,'chest',s*.176,1.364,.004],['elbow'+s,'arm'+s,s*.219,1.095,.025],['wrist'+s,'elbow'+s,s*.225,.862,-.046],
 ['knuckles'+s,'wrist'+s,s*.225,.776,-.068],['fingers'+s,'knuckles'+s,s*.222,.746,-.069],
 ['hem'+s,'hip',s*.081,.913,.006]);
}
const id=Object.fromEntries(bind.map((b,i)=>[b[0],i]));
const smooth=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)};
const blend=(a,b,y0,y1)=>y=>[a,b,smooth((y-y0)/(y1-y0))];
const {PI,sin,cos}=Math;
let shared,suit,patch,badgeMat;
function makeSurface(){
 const pos=[],normalColor=[],indices=[],skin=[],weight=[],col=new Color();
 function vert(x,y,z,tone,j,light=1){
  const [a,b,t,d=a,u=0]=typeof j==='string'?[j,j,0]:j(y,x,z);
  pos.push(x,y,z);skin.push(id[a],id[b],id[d],0);weight.push(1-t-u,t,u,0);
  col.set(tone).multiplyScalar(light);
  normalColor.push(col.r,col.g,col.b);
 }
 function rings(n,count,fn,cap=true){
  const start=pos.length/3;
  for(let i=0;i<count;i++)for(let k=0;k<n;k++)fn(i,2*PI*k/n,k);
  for(let i=1;i<count;i++)for(let k=0;k<n;k++){
   const a=start+(i-1)*n+k,b=start+(i-1)*n+(k+1)%n;
   indices.push(a,a+n,b,b,a+n,b+n);
  }
  if(cap){
   const end=start+n*(count-1);
   for(let k=1;k<n-1;k++)indices.push(start,start+k,start+k+1,end,end+k+1,end+k);
  }
 }
 // Rows run from bottom to top. Each gives height, half width, half depth,
 // centre Z, centre X, optional colour, and the amplitude of cloth folds.
 function shell(rows,n,c,j){
  rings(n,rows.length,(i,a)=>{
   const [y,w,d,z=0,x=0,tone=c,wr=0]=rows[i];
   const ripple=wr*(.63*sin(5*a+y*8)+.37*cos(8*a-y*10));
   vert(x+w*sin(a)*(1+ripple),y+.028*wr*sin(a*3),z-d*cos(a)*(1+ripple),tone,j,1+ripple*.52);
  });
 }
 function oval(x,y,z,w,h,d,c,j,n=12,r=7){
  rings(n,r+1,(i,a)=>{
   const v=(i/r-.5)*(PI-.012),u=cos(v);
   vert(x+w*sin(a)*u,y+h*sin(v),z-d*cos(a)*u,c,j);
  });
 }
 // Flexible round piping, hair locks and fingers. Each point is x, y, z, radius.
 function cord(points,c,j,n=7){
  const spine=points.map(p=>new Vector3(...p));
  let u;
  rings(n,points.length,(i,a,k)=>{
   if(!k){
    const t=spine[Math.min(i+1,points.length-1)].clone().sub(spine[Math.max(0,i-1)]).normalize();
    u??=Math.abs(t.x)>.9?new Vector3(0,1,0):new Vector3(1,0,0);
    u.addScaledVector(t,-u.dot(t)).normalize();
    u.basis=new Vector3().crossVectors(u,t);
   }
   const p=spine[i].clone().addScaledVector(u,points[i][3]*cos(a)).addScaledVector(u.basis,points[i][3]*sin(a));
   vert(p.x,p.y,p.z,c,j);
  });
 }
 const skinTone=0xf0bb96,shade=0xc98c6c,tan=0xdba07d,hair=0x302b2f;
 const jersey=0xd22d39,cardinal=0xb5232c,red=0xdf343d,dark=0x35363f,black=0x26272e,white=0xf7f6eb,trim=0xdededa;
 const hi='head',ch='chest';
 const trunk=(y,x,z)=>{
  if(y<1){
   const w=(1-smooth((y-.886)/.114))*(.25+.75*smooth((.082-z)/.145));
   const f=smooth((x+.1)/.2);
   return ['hip','hem1',f*w,'hem-1',(1-f)*w];
  }
  return y<1.116?blend('hip','waist',1,1.104)(y):blend('waist','chest',1.118,1.29)(y);
 };
 // Shared, deliberately neutral face. The rounded features are original.
 shell([[1.38,.059,.058,.003],[1.463,.047,.049,-.007,0,tan],[1.519,.046,.049,-.016,0,shade],[1.568,.046,.052,-.013]],18,skinTone,blend(ch,hi,1.455,1.528));
 shell([[1.493,.012,.023,-.064,0,tan],[1.498,.034,.044,-.046],[1.509,.053,.063,-.033],[1.528,.068,.077,-.025],
  [1.553,.082,.091,-.019],[1.574,.087,.096,-.016],[1.599,.089,.097,-.014],[1.627,.09,.098,-.013],
  [1.654,.088,.098,-.012],[1.685,.081,.09,-.01],[1.714,.058,.066,-.01],[1.73,.013,.022,-.008]],36,skinTone,hi);
 for(const s of [-1,1]){
  oval(s*.084,1.568,-.012,.013,.024,.014,skinTone,hi,12,8);
  oval(s*.091,1.569,-.017,.006,.014,.008,tan,hi,10,5);
  oval(s*.034,1.587,-.1045,.0077,.0104,.0037,0x332a29,hi,12,8);
  oval(s*.034-.0016,1.59,-.1082,.0019,.002,.0009,0xfff8ed,hi,8,5);
 }
 oval(0,1.562,-.1085,.006,.006,.0055,0xe5a47e,hi,10,6);
 cord([[-.016,1.543,-.104,.0009],[-.009,1.54,-.1059,.0016],[0,1.539,-.1064,.0019],[.009,1.54,-.1059,.0016],[.016,1.543,-.104,.0009]],0x945944,hi,10);
 // Curved ear-length cut. Interpolated lower boundary wraps around the nape.
 const crown=[[.0,.08,.093,-.011],[.12,.09,.102,-.007],[.32,.098,.111,-.005],[.53,.101,.118,-.004],
  [.7,.096,.11,-.005],[.85,.079,.091,-.007],[.94,.051,.062,-.009],[.99,.021,.025,-.01],[1,.003,.004,-.012]];
 const lineY=a=>1.554+.009*cos(a)+.061*smooth((cos(a)-.14)/.61)+.0055*sin(7*a+.4)+.0032*cos(13*a);
 rings(60,crown.length,(i,a)=>{
  const [f,w,d,z]=crown[i],wave=(.0018*sin(8*a+1.1*f)+.0013*cos(17*a+f)+.0014*cos(4*a))*(1-f);
  const y=lineY(a);
  vert((w+wave)*sin(a)-f*.004,y+(1.746-y)*f,z-(d+wave)*cos(a),i>4?0x373234:hair,hi,1+.16*cos(a*12+f*2));
 },false);
 // Swept fringe, wisps beside ears and layered back sections.
 for(let i=0;i<30;i++){
  const a=i*2*PI/30+.016*sin(i*3.2),front=cos(a)>.64;
  const tip=lineY(a)-.003-.005*sin(i*1.8);
  const pt=(angle,h,w,d,r)=>[w*sin(angle)-.002,h,-.007-d*cos(angle),r];
  cord([pt(a-.12,1.713,.062,.068,.009),
   pt(a-.088,1.683,.087,.101,.014),
   pt(a-.04,1.661,.092,.108,.014),
   pt(a,tip+.023,.086,.101,.0115),
   pt(a+(front?.082:.065),tip,front?.089:.078,front?.108:.095,.001)],i%4===0?0x352f31:hair,hi,9);
 }
 for(const s of [-1,1])for(let k=0;k<3;k++){
  const a=s*(.81+.109*k);
  cord([[.078*sin(a),1.69,-.099*cos(a),.01],[.095*sin(a),1.625,-.121*cos(a),.012],[.098*sin(a),1.58-.008*k,-.117*cos(a),.007],[.096*sin(a),1.578-.007*k,-.114*cos(a),.0008]],hair,hi);
 }
 // Loose unisex track jacket. The shoulder falls continuously into each sleeve.
 const coat=[
  [.873,.174,.129,.004,0,cardinal],[.888,.183,.137,.005,0,cardinal],[.917,.182,.135,.005,0,cardinal],
  [.927,.189,.132,.007,0,jersey,.031],[.944,.192,.142,.004,0,jersey,.039],[.96,.189,.134,.006,0,jersey,.044],
  [.987,.19,.138,.006,0,jersey,.048],[1.03,.183,.131,.004,0,jersey,.018],[1.077,.182,.126,.004,0,jersey,.022],
  [1.115,.18,.124,.003,0,jersey,.018],[1.165,.18,.122,.003,0,jersey,.019],[1.242,.18,.119,0,0,jersey,.016],
  [1.317,.183,.121,-.002],[1.353,.186,.115,.001],[1.382,.186,.103,.005],[1.4,.178,.093,.006],
  [1.418,.161,.083,.006],[1.432,.141,.079,.004],[1.443,.112,.073,.003],[1.459,.074,.062,-.001]];
 shell(coat,36,jersey,trunk);
 const line=coat.map(([y,w,d,z,x,tone,wr=0])=>[0,y,z-d*(1+wr*.37*cos(y*10))-.001,.004]);
 cord(line.map(([x,y,z])=>[x,y,z,.007]),cardinal,trunk);
 cord(line.map(([x,y,z])=>[x,y,z-.0045,.0041]),white,trunk);
 shell([[1.43,.087,.073,-.004],[1.451,.093,.08,-.004,0,red],[1.483,.087,.075,-.006,0,red],[1.489,.085,.072,-.006,0,cardinal],[1.488,.065,.056,-.006,0,cardinal]],24,cardinal,ch);
 cord([[0,1.427,-.096,.0041],[0,1.454,-.086,.0042],[0,1.485,-.079,.004]],white,ch);
 cord([[0,1.431,-.104,.0045],[0,1.451,-.088,.0045],[0,1.462,-.088,.006]],trim,ch);
 shell([[.81,.12,.082,.008],[.838,.157,.11,.008],[.888,.162,.108,.008],[.947,.155,.101,.008]],24,dark,'hip');
 for(const s of [-1,1]){
  cord([[s*.105,.981,-.112,.0024],[s*.122,1.037,-.096,.0035],[s*.148,1.11,-.071,.0032]],cardinal,trunk);
  cord([[s*.106,.982,-.114,.0014],[s*.122,1.037,-.098,.002],[s*.148,1.11,-.073,.0019]],0xf18b84,trunk);
  const thigh='thigh'+s,knee='knee'+s,ankle='ankle'+s,arm='arm'+s,elbow='elbow'+s,wrist='wrist'+s;
  const leg=y=>y<.22?blend(ankle,knee,.115,.18)(y):y>.762?blend(thigh,'hip',.807,.917)(y):blend(knee,thigh,.411,.59)(y);
  const sleeve=y=>y<.96?blend(wrist,elbow,.823,.896)(y):y>1.265?blend(arm,ch,1.325,1.458)(y):blend(elbow,arm,.995,1.198)(y);
  // Raglan seams and black sleeves with white tape running over each elbow.
  const sl=[
   [.843,.036,.039,-.05,s*.225,black],[.878,.041,.044,-.04,s*.226,black],
   [.887,.047,.053,-.038,s*.226,dark,.06],[.902,.056,.059,-.031,s*.226,dark,.053],
   [.924,.052,.057,-.028,s*.226,dark,.041],[.965,.056,.062,-.017,s*.227,dark,.045],
   [1.027,.057,.064,.009,s*.225,dark,.03],[1.063,.055,.063,.016,s*.225,black,.051],
   [1.085,.059,.067,.022,s*.222,dark,.056],[1.099,.061,.064,.021,s*.221,dark,.052],
   [1.119,.06,.064,.021,s*.218,dark,.043],[1.174,.06,.066,.015,s*.211,dark,.034],
   [1.245,.063,.074,.008,s*.196,dark,.024],[1.291,.066,.081,.005,s*.186,dark,.014],
   [1.33,.07,.085,.003,s*.177,black],[1.352,.069,.086,.003,s*.173,jersey],
   [1.372,.066,.082,.003,s*.17,red],[1.394,.062,.078,.005,s*.163,red],
   [1.413,.054,.07,.006,s*.151,jersey],[1.424,.047,.065,.005,s*.137,jersey],
   [1.437,.038,.051,.004,s*.119,jersey],[1.446,.022,.035,.003,s*.096,jersey]
  ];
  shell(sl,24,dark,sleeve);
  const tape=sl.slice(1,-1).map(([y,w,d,z,x,c,wr=0])=>[x+s*w*(1+wr*(.63*sin(2.5*PI*s+y*8)+.37*cos(y*10))),y,z,.0075]);
  tape.push([s*.125,1.446,.001,.0071],[s*.104,1.453,.001,.006],[s*.086,1.461,-.001,.005]);
  cord(tape,white,sleeve,9);
  const palm=s*.225;
  const grasp=y=>y>.758?blend('knuckles'+s,wrist,.764,.784)(y):blend('fingers'+s,'knuckles'+s,.737,.754)(y);
  shell([[.767,.017,.029,-.068,palm],[.783,.024,.037,-.062,palm],[.814,.025,.036,-.056,palm],
   [.84,.022,.027,-.048,palm],[.879,.024,.027,-.043,palm]],12,skinTone,wrist);
  for(let i=0;i<4;i++){
   const z=-.093+i*.017,h=[.716,.706,.712,.728][i],r=.0095-.00042*i;
   cord([[palm,.788,z+.006,r],[palm,.762,z,r],[palm-s*.005,h+.02,z-.004,r*.89],[palm-s*.015,h+.004,z-.007,r*.73],[palm-s*.018,h,z-.009,.003]],skinTone,grasp,7);
  }
  cord([[palm-s*.011,.821,-.071,.013],[palm-s*.023,.788,-.093,.013],[palm-s*.027,.763,-.105,.009],[palm-s*.026,.757,-.104,.003]],skinTone,wrist,8);
  // Tapered track pants with seams and cloth gathering above the sneakers.
  const track=[
   [.113,.054,.059,.009,s*.107,black],[.137,.059,.065,.009,s*.107,dark,.024],
   [.149,.066,.068,.002,s*.107,dark,.049],[.17,.063,.069,.006,s*.107,black,.05],
   [.194,.066,.071,.003,s*.106,dark,.052],[.222,.063,.07,.01,s*.106,dark,.024],
   [.319,.07,.081,.013,s*.104,dark,.021],[.404,.069,.08,0,s*.101,dark,.02],
   [.436,.069,.078,-.006,s*.1,dark,.032],[.46,.071,.079,-.011,s*.099,black,.046],[.471,.072,.081,-.015,s*.099,dark,.038],[.497,.074,.086,-.013,s*.098,dark,.027],
   [.524,.075,.088,-.012,s*.097,dark,.02],[.553,.076,.086,-.012,s*.097,dark,.037],[.572,.073,.089,-.009,s*.097,dark,.035],
   [.65,.078,.098,-.008,s*.095],[.763,.088,.112,-.003,s*.091],
   [.823,.091,.109,.001,s*.084],[.859,.082,.09,.002,s*.079],[.889,.074,.083,.002,s*.073],[.924,.069,.082,.003,s*.076]
  ];
  shell(track,22,dark,leg);
  cord(track.slice(1).map(([y,w,d,z,x])=>[x+s*(w+.0001),y,z,.003]),0x373a43,leg,6);
  const f=s*.107;
  shell([[.058,.044,.047,.003,f],[.16,.044,.048,.004,f]],12,trim,ankle);
  shell([[.002,.053,.125,-.054,f,0x424750],[.009,.061,.137,-.055,f,0x535762],
   [.015,.062,.139,-.055,f,trim],[.035,.063,.14,-.055,f,white],[.041,.061,.139,-.055,f,white]],24,white,ankle);
  shell([[.038,.061,.137,-.054,f],[.061,.058,.129,-.055,f],[.072,.057,.113,-.044,f],
   [.086,.054,.094,-.024,f],[.112,.051,.072,-.003,f],[.124,.049,.063,.007,f,trim]],24,0xe4e2dc,ankle);
  cord([[f+s*.059,.05,-.084,.004],[f+s*.059,.055,-.039,.007],[f+s*.048,.088,.039,.005]],dark,ankle);
  cord([[f-s*.028,.078,.061,.008],[f,.085,.069,.01],[f+s*.028,.078,.061,.008]],cardinal,ankle);
  for(let i=0;i<4;i++){
   const z=-.126+.014*i,y=.082+i*.008;
   cord([[f-.027,y-.005,z,.0031],[f,y+.001,z,.0033],[f+.027,y-.005,z,.0031]],white,ankle,6);
  }
 }
 const g=new BufferGeometry();
 g.setAttribute('position',new Float32BufferAttribute(pos,3));
 g.setAttribute('color',new Float32BufferAttribute(normalColor,3));
 g.setAttribute('skinIndex',new Uint16BufferAttribute(skin,4));
 g.setAttribute('skinWeight',new Float32BufferAttribute(weight,4));
 g.setIndex(indices);g.computeVertexNormals();
 return g;
}
function crest(){
 if(!patch){
  // Load an independent image for the patch. The loading screen can be hidden
  // or still visible when the first skinned mesh enters the WebGL render pass.
  const c=document.createElement('canvas');c.width=c.height=256;
  const g=c.getContext('2d');g.fillStyle='#2f92c0';g.fillRect(0,0,256,256);
  const tex=new CanvasTexture(c);tex.colorSpace=SRGBColorSpace;
  const image=new Image(683,683);
  image.onload=()=>{g.drawImage(image,0,0,256,256);tex.needsUpdate=true};
  image.src='/mark.svg?v=crest2';
  badgeMat=new MeshBasicMaterial({map:tex,color:0xeeeae7,toneMapped:false});
  patch=new CircleGeometry(.034,24);
 }
 const emblem=new Mesh(patch,badgeMat);
 emblem.position.set(-.078,.075,-.116);
 emblem.rotation.y=PI+.315;
 return emblem;
}
export function student(seed=0){
 shared??=makeSurface();
 suit??=new MeshStandardMaterial({vertexColors:true,roughness:.83});
 const mesh=new SkinnedMesh(shared,suit);
 mesh.name='红黑校服';mesh.receiveShadow=true;
 const bones=[],rig={};
 for(const [key,parent,x,y,z]of bind){
  const bone=new Bone(),base=bind[id[parent]]||[0,0,0,0,0];
  bone.name=key;bone.position.set(x-base[2],y-base[3],z-base[4]);
  (rig[parent]||mesh).add(bone);bones.push(bone);rig[key]=bone;
 }
 const skeleton=new Skeleton(bones);mesh.bind(skeleton);
 rig.chest.add(crest());
 mesh.boundingSphere=new Sphere(new Vector3(0,.91,0),1.24);
 // Solve the two-link leg in the direction of travel, accounting for the
 // small natural bend already built into the knee and ankle in bind pose.
 const femur=Math.hypot(.409,.015),calf=Math.hypot(.397,.021);
 const restUpper=Math.atan2(.015,.409),restLower=Math.atan2(-.021,.397);
 const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),mix=(a,b,t)=>a+(b-a)*t;
 const tau=PI*2;
 // Recovery keyframes: thigh, tibia and shoe angles in the sagittal plane.
 // The planted interval below uses distance, so the foot passes under the hip.
 const recovery=[
  [-18,-54,-46],[-23,-78,-57],[-14,-101,-65],[1,-111,-66],[19,-102,-55],
  [34,-79,-39],[43,-53,-23],[44,-31,-11],[40,-15,-2],[34,-7,5],[27,-6,6]
 ];
 function angleAt(t,i){
  const v=t*10,k=Math.min(9,Math.floor(v)),f=v-k;
  const a=recovery[Math.max(0,k-1)][i],b=recovery[k][i],c=recovery[k+1][i],d=recovery[Math.min(10,k+2)][i];
  return (b+.5*f*(c-a+f*(2*a-5*b+4*c-d+f*(3*(b-c)+d-a))))*PI/180;
 }
 function stepLeg(s,forward,down,cross,pitch,turn){
  const r=clamp(Math.hypot(forward,down,cross),.18,femur+calf-.00003);
  const alpha=Math.acos((r*r+femur*femur-calf*calf)/(2*femur*r));
  const beta=Math.acos((r*r+calf*calf-femur*femur)/(2*calf*r));
  const upper=Math.atan2(forward,down)+alpha-restUpper;
  const fold=-alpha-beta+restUpper-restLower;
  const side=Math.atan2(cross,down);
  rig['thigh'+s].rotation.set(upper,0,side,'ZXY');
  rig['knee'+s].rotation.x=fold;
  const stretch=Math.max(0,upper-.17);
  rig['hem'+s].rotation.x=Math.min(.485,stretch*.59);
  rig['hem'+s].position.y=-.002+.023*stretch;
  rig['ankle'+s].rotation.set(pitch-upper-fold,-.082*s-turn*.15,-side);
 }
 let phase=.04,pace=0,speed=0,crouch=0,hover=0,air=0,turn=0,fall=0;
 let lastX,lastY,lastH,lastYaw,wasAir=false,impact=0,landing=1;
 const offset=seed*.54+.32;
 function animate(dt,flags,pitch,x,y,h,yaw){
  const walk=flags&1,fly=flags&2,jump=flags&4,low=flags&8;
  const t=performance.now()*.001+offset;
  const easing=k=>1-Math.exp(-dt*k);
  const dx=x-(lastX??x),dy=y-(lastY??y),dh=h-(lastH??h),angle=yaw-(lastYaw??yaw);
  lastX=x;lastY=y;lastH=h;lastYaw=yaw;
  const delta=Math.hypot(dx,dy),sec=Math.max(.008,dt);
  const moving=walk&&!fly&&!jump;
  const velocity=delta<1.3?delta/sec:0;
  speed=mix(speed,moving?clamp(velocity,0,6.1):0,easing(9));
  pace=mix(pace,moving?1:0,easing(moving?11:14));
  crouch=mix(crouch,low&&!fly?1:0,easing(12));
  hover=mix(hover,fly?1:0,easing(7));
  air=mix(air,jump?1:0,easing(jump?14:16));
  turn=mix(turn,clamp(Math.atan2(sin(angle),cos(angle))/sec,-5,5)/5,easing(11));
  if(wasAir&&!jump&&!fly){landing=0;air*=.18;impact=clamp(.45-.055*fall,.4,1)}
  fall=mix(fall,clamp(dh/sec,-12,10),easing(17));
  wasAir=!!jump;landing+=dt;
  const compress=impact*Math.sin(Math.min(PI,landing*9.8))*Math.exp(-3*landing);
  const run=smooth((speed-1.6)/2.7),fast=smooth((speed-4.3)/1.8);
  const breath=sin(t*2.24),idle=(1-pace)*(1-air)*(1-hover);
  const load=sin(t*.85)*.44+.56;
  const carry=.034*load*idle;
  const rate=1.09+speed*.102;
  if(pace>.005)phase=(phase+dt*rate*pace)%1;
  const strength=run*pace;
  const support=clamp((.60+.042*run+.04*fast)*rate/Math.max(1.3,speed),.19,.56);
  const stride=cos(phase*tau+.69)*pace;
  const push=sin(phase*tau+.69)*pace;
  const dip=cos((phase-support*.46)*2*tau);
  const sway=cos(phase*tau-support*PI)*pace;
  const roll=.032*sway-.044*load*idle;
  const bob=.012+.018*run+.005*fast;
  const hips=.902+.002*breath*idle-.19*crouch-pace*(.022+.021*run+bob*dip)-.126*compress+.029*hover*sin(t*2.8);
  const shift=.013+.113*crouch+.037*compress-.034*pace;
  rig.hip.position.set(carry+.022*sway,hips,shift);
  rig.hip.rotation.set(0,-.074*stride,roll);
  rig.waist.rotation.set(-.043-.078*pace-.088*strength-.047*fast-.32*crouch-.126*hover-.178*compress-.09*air,.104*stride-.12*turn,.025*idle-.051*sway);
  rig.chest.rotation.set(.029+.018*breath-.09*crouch-.082*hover-.037*strength+.009*pace*dip,.106*stride-.084*turn-.034*idle,.012*sin(t*1.44)-.073*turn-.02*load*idle);
  rig.chest.position.y=.2+.004*breath*idle-.016*compress;
  rig.head.rotation.set(.47*pitch+.31*crouch+.085*pace+.099*strength+.086*hover+.067*air+.018*sin(t*1.38)*idle,-.132*stride-.114*turn+.114*idle*sin(t*.78),.026*sin(t*1.09)*idle+.034*turn-.022*roll);
  for(const s of [-1,1]){
   const f=(phase+(s<0?.5:0))%1;
   const stance=Math.min(1,f/support);
   const lift=clamp((f-support)/(1-support),0,1);
   // The heel rolls to the toes while in contact. The return path clears
   // the ground early, folds at the knee, then extends to the next footfall.
   const release=smooth((stance-.49)/.51);
   const drive=sin(PI*lift),rollOff=.10*(1-smooth(stance*3))-.24*release*(1-smooth(lift*1.6))+.10*smooth((lift-.68)/.32);
   const planted=.099*(1-smooth(stance*3))-.803*release;
   let shoe=pace*mix(rollOff,f<support?planted:angleAt(lift,2),run);
   const toe=cos(shoe)*.105+Math.max(.076*sin(shoe),-.19*sin(shoe));
   const walkZ=.272*(1-2*stance+2*smooth(lift))-.067*sin(tau*lift);
   const reach=.164+.018*fast,trail=.478+.022*fast;
   const thigh=angleAt(lift,0),shin=angleAt(lift,1)-.075*fast*drive;
   const swingZ=femur*sin(thigh)+calf*sin(shin);
   const swingY=femur*cos(thigh)+calf*cos(shin);
   // Toe-off and heel contact match the two ends of the free swing.
   const runZ=f<support?mix(reach,-trail,stance):swingZ+
    (-trail+.448)*(1-smooth(lift*5))+(reach-.144)*smooth((lift-.8)*5);
   const groundY=hips-.004+.088*s*roll-toe;
   const runY=f<support?groundY:mix(groundY,Math.min(groundY,swingY),smooth(lift*8)*smooth((1-lift)*8));
   let forward=mix(.094*s*(1-.56*crouch)+shift,mix(walkZ+.10*crouch,runZ,run),pace);
   let down=mix(groundY-.075*drive*pace,runY,strength);
   let cross=(.014*s-carry)*(1-pace)-.017*sway+.018*s*crouch-.79*roll;
   forward=mix(forward,.022+s*.19+.014*fall,air);
   down=mix(down,.591-s*.081+.025*clamp(-fall/5,-1,1),air);
   cross+=.035*s*air;
   shoe=mix(shoe,-.33+s*.125,air);
   forward=mix(forward,-.264+s*.096+.028*sin(t*2+s),hover);
   down=mix(down,.647+s*.052+.027*cos(t*2.2+s),hover);
   shoe=mix(shoe,-.62,hover);
   stepLeg(s,forward,down,cross,shoe,turn);
   // The shoulder leads the wrist. Opposite arm and leg swing together.
   const lead=s*stride,lag=s*push;
   // Swing the upper arm back from the shoulder. Elbows stay by the ribs
   // and the hand returns beside the hip instead of scooping up in front.
   const swing=-lead*(.31+.202*run+.047*fast);
   const relaxed=idle*(.089*s+.034*sin(t*1.48+s));
   const raised=.47*hover+.32*air+.19*compress;
   const armAngle=swing-.128+.043*pace-.012*strength+.19*crouch+.22*hover+relaxed+.16*s*air;
   rig['arm'+s].rotation.set(armAngle,-.04*s+.07*s*swing,
    s*(.029+.012*breath+.033*pace+raised+.014*sin(t*1.2+s)));
   rig['elbow'+s].rotation.set(.238+pace*(.104+.485*run)-.171*lead-.027*lag+.29*crouch+.32*air+.17*hover-.118*s*idle,
    s*(.067+.085*strength),-.052*s*strength);
   rig['wrist'+s].rotation.set(-.044-.058*pace-.033*lag,.157*s-.07*s*strength,-.05*s-.018*lead);
   const curl=.185+.66*pace+.48*strength+.21*air+.095*hover+.061*(1+s)*idle;
   rig['knuckles'+s].rotation.z=-s*curl;
   rig['fingers'+s].rotation.z=-s*(curl*.84+.08);
  }
 }
 return {mesh,animate,dispose:()=>skeleton.dispose()};
}
