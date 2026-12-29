import { BufferGeometry, Float32BufferAttribute, CanvasTexture, RepeatWrapping, MeshStandardMaterial, DoubleSide, InstancedMesh, Matrix4, Vector3, BufferAttribute } from 'three';
import { installLight } from './ambient.mjs';

// 用冠层现有三角面的位置和颜色，在近距离补上细梢。几何在相同品种与树形间复用。
// 每一小片方形网格上的小枝均有独立透明轮廓。图案仅在初始化时在内存绘制一次。
function random(seed) {
  return () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0)>>>8)/16777216;
}
// 三维投影所用的可平铺冠叶纹样。红色通道是朝向造成的亮度，绿通道给出遮盖，蓝色给出新老叶变化。
let tuft;
export function leafletField() {
  if(tuft) return tuft;
  const side=1024;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=side;
  const g=canvas.getContext('2d',{willReadFrequently:true}),r=random(1229304);
  g.fillStyle='rgb(30,0,98)';g.fillRect(0,0,side,side);
  function path(x,y,a,l,w,k,col,tone){
    g.save();g.translate(x,y);g.rotate(a);
    g.beginPath();g.moveTo(0,0);
    g.bezierCurveTo(w*.883,-l*.092,w*1.05,-l*.59,0,-l);
    g.bezierCurveTo(-w*1.286,-l*.496,-w*.751,-l*.272,0,0);
    g.fillStyle='rgb('+col+','+k+','+tone+')';g.fill();
    g.beginPath();g.moveTo(0,0);g.bezierCurveTo(w*.883,-l*.092,w*1.05,-l*.59,0,-l);
    g.fillStyle='rgba(241,233,186,.28)';g.fill();
    g.restore();
  }
  for(let k=0;k<2050;k++){
    const x=side*r(),y=side*r();
    const t=r()*Math.PI*2;
    const col=51+132*k/2050+53*r();
    for(let j=0;j<6;j++){
      const a=t+(j%2===1?-1:1)*(.45+r()*1.251);
      const l=12+r()*19,w=l*(.149+r()*.234);
      const dx=x+Math.sin(t)*j*4.05,dy=y+Math.cos(t)*j*4.05;
      const b=Math.round(119+r()*136),c=Math.round(Math.min(255,col*(.74+r()*.42))),tone=Math.round(255*r());
      for(const xx of [dx,...(dx<32?[dx+side]:dx>side-32?[dx-side]:[])])
        for(const yy of [dy,...(dy<32?[dy+side]:dy>side-32?[dy-side]:[])])path(xx,yy,a,l,w,b,c,tone);
    }
  }
  const tex=new CanvasTexture(canvas);tex.name='横塘 · 冠叶明暗';
  tex.wrapS=tex.wrapT=RepeatWrapping;
  tex.anisotropy=2;
  tuft=tex;return tex;
}

export function leafTexture() {
  const c=document.createElement('canvas');
  c.width=c.height=512;
  const g=c.getContext('2d',{willReadFrequently:true}),r=random(13282);
  function leaf(x,y,theta,h) {
    const w=h*(.182+r()*.151),col=Math.round(174+r()*80);
    g.save();g.translate(x,y);g.rotate(theta);
    g.beginPath();g.moveTo(0,0);
    g.bezierCurveTo(w*.776,-h*.118,w*1.24,-h*.592,0,-h);
    g.bezierCurveTo(-w*1.28,-h*.575,-w*.94,-h*.218,0,0);
    g.fillStyle='rgb('+col+','+Math.min(255,col+7)+','+Math.min(255,col+13)+')';g.fill();
    g.beginPath();g.moveTo(0,0);g.lineTo(0,-h);g.lineTo(-w*.312,-h*.49);g.closePath();
    g.fillStyle='rgba(255,254,203,.34)';g.fill();
    g.beginPath();g.moveTo(-1,0);g.lineTo(0,-h);g.lineTo(-1,-h*.251);g.closePath();
    g.fillStyle='rgba(86,125,64,.31)';g.fill();g.restore();
  }
  function branch(x,y,theta,h) {
    const u=Math.sin(theta),v=-Math.cos(theta);
    g.strokeStyle='rgb(122,117,91)';g.lineWidth=1.8;
    g.beginPath();g.moveTo(x,y);g.lineTo(x+h*u,y+h*v);g.stroke();
    for(let k=0;k<8;k++){
      const t=(k+r()*.45)*.108;
      leaf(x+h*t*u,y+h*t*v,theta+(k%2?1:-1)*(.712+r()*.705),39+21*r());
    }
    leaf(x+h*u,y+h*v,theta,51);
  }
  for(let k=0;k<4;k++){
    g.save();g.translate(256*(k%2),256*Math.floor(k*.5));
    g.beginPath();g.rect(3,3,250,250);g.clip();
    branch(122,228,r()*.38-.18,139+r()*22);
    branch(128,193,-.642-r()*.27,79+r()*18);
    branch(121,164,.626+r()*.28,76+r()*18);
    if(k%2)branch(135,125,-.497-r()*.15,56+r()*18);
    g.restore();
  }
  const tex=new CanvasTexture(c);
  tex.name='横塘 · 枝梢';
  return tex;
}

function crown(parent,shrub) {
  const pos=[],norm=[],tex=[],clr=[],ind=[];
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),p=new Vector3(),u=new Vector3(),v=new Vector3();
  const normal=new Vector3(),side=new Vector3(),tip=new Vector3(),pr=new Vector3(),buf=new Vector3();
  const seed=parent.children.find(n=>n.geometry)?.name||'树苗';
  const r=random(Array.from(seed).reduce((a,s)=>a*11+s.charCodeAt(0),113)>>>0);
  const density=shrub?18.24:2.093;
  for(const node of parent.children) {
    const g=node.geometry;
    if(!node.isMesh||!/^叶[0-9]+$/.test(node.material.name)||!g?.index||['叶23','叶21','叶17','叶24','叶22'].includes(node.material.name))continue;
    const att=g.attributes.position,I=g.index.array,color=node.material.color.clone();
    for(let j=0;j<I.length;j+=3){
      a.fromBufferAttribute(att,I[j]);b.fromBufferAttribute(att,I[j+1]);c.fromBufferAttribute(att,I[j+2]);
      u.subVectors(b,a);v.subVectors(c,a);
      normal.crossVectors(u,v);
      const area=.5*normal.length();
      if(area<.00075) continue;
      if(g.attributes.color)color.fromBufferAttribute(g.attributes.color,I[j]);
      const count=Math.floor(area*density+r());
      if(count<=0)continue;
      normal.normalize();
      for(let k=0;k<count;k++){
        let s=r(),t=r();if(s+t>1){s=1-s;t=1-t;}
        p.copy(a).addScaledVector(u,s).addScaledVector(v,t);
        // 斜生叶簇参考表面法线，在外缘有少量透光孔隙。低枝避免接触地面。
        const size=(shrub ? .318 : .589)*(.833+r()*.47);
        if(p.y<size*.49)continue;
        tip.set(r()-.5,r()-.52,r()-.5).addScaledVector(normal,.58).normalize();
        side.set(r()-.5,r()-.5,r()-.5).cross(tip).normalize();
        pr.crossVectors(side,tip).normalize();
        let tint=(shrub?1.325:1.307)*(.79+r()*.667);
        const i=pos.length/3;const q=Math.floor(4*r());
        const x=.5*(q%2),y=.5*Math.floor(q/2);
        for(let m=0;m<4;m++){
          const right=m===1||m===2,top=m>1;
          buf.copy(p).addScaledVector(tip,(top ? .597 : -.403)*size).addScaledVector(side,(right ? .5 : -.5)*size);
          pos.push(buf.x,buf.y,buf.z);
          // 沿小枝的轻微折转分散镜面高光。
          buf.copy(pr).addScaledVector(side,(right ? .35 : -.35)).normalize();
          norm.push(buf.x,buf.y,buf.z);
          tex.push(x+(right ? .496 : .004),y+(top ? .496 : .004));
          const f=tint*(top?1.196:.855);
          clr.push(color.r*f*.61+.003,color.g*f*.64+.006,color.b*f*.85+.003);
        }
        ind.push(i,i+1,i+2,i,i+2,i+3);
      }
    }
  }
  if(!pos.length)return null;
  const g=new BufferGeometry();
  g.setAttribute('position',new Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new Float32BufferAttribute(norm,3));
  g.setAttribute('color',new Float32BufferAttribute(clr,3));
  g.setAttribute('uv',new Float32BufferAttribute(tex,2));
  g.setIndex(ind);g.computeBoundingSphere();return g;
}
export function sprays(model,saved=null,textureFactory=leafTexture) {
  const baked=saved||{};
  const cache=new Map(),list=[];
  let m=null;
  const groups=[];
  model.updateMatrixWorld(true);
  model.traverse(o=>{
    if(o.isGroup && o.children.some(n=>n.geometry && /^(香樟|桂|榕|垂柳|新桂|池畔乔木|笔柏|杜鹃|冬青|灌木|石楠|山茶|金叶|篱|苗木圆冠|蔓生灌草)\d+.*简化树冠/.test(n.name)))groups.push(o);
  });
  for(const parent of groups) {
    const seed=parent.children.find(n=>n.geometry)?.geometry;
    if(!cache.has(seed)){
      const shrub=parent.children.some(n=>/^(杜鹃|冬青|灌木|石楠|山茶|金叶|篱|蔓生灌草)/.test(n.name));
      const record=baked[parent.name];
      let mesh;
      if(record){
        mesh=new BufferGeometry();
        for(const [key,[data,n]]of Object.entries(record.attrs))mesh.setAttribute(key,new BufferAttribute(data,n));
        mesh.setIndex(new BufferAttribute(record.index,1));
        mesh.computeBoundingSphere();
      }else{
        mesh=crown(parent,shrub);
        if(mesh)baked[parent.name]={attrs:Object.fromEntries(Object.entries(mesh.attributes).map(([k,a])=>[k,[a.array,a.itemSize]])),index:mesh.index.array};
      }
      cache.set(seed,mesh);
    }
    const g=cache.get(seed);if(!g)continue;
    if(!m){
      m=new MeshStandardMaterial({name:'细梢',map:textureFactory(),vertexColors:true,roughness:.85,metalness:0,
        side:DoubleSide,alphaTest:.411});
      m.onBeforeCompile=installLight;m.customProgramCacheKey=()=> 'ht-sprigs';
    }
    const placements=parent.userData.placements||parent.matrixWorld.elements;
    const o=new InstancedMesh(g,m,placements.length/16),matrix=new Matrix4();
    o.name=parent.name+' · 近距细梢';o.matrixAutoUpdate=false;o.receiveShadow=true;o.visible=false;
    const centers=[];
    for(let j=0;j<placements.length;j+=16){
      centers.push(g.boundingSphere.center.clone().applyMatrix4(matrix.fromArray(placements,j)));
    }
    const shrub=g.boundingSphere.radius<2;
    list.push({centers,shrub,o,placements});
  }
  function addTo(scene){for(const row of list)scene.add(row.o)}
  const last=new Vector3(Infinity,Infinity,Infinity);
  // Identical placement and distance rules on every screen and preset.
  function update(camera){
    if(last.distanceToSquared(camera.position)<.25)return;
    last.copy(camera.position);
    for(const {o,shrub,centers,placements}of list){
      const d=shrub?34:68;
      const buf=o.instanceMatrix.array;
      let count=0,changed=false;
      for(let i=0;i<centers.length;i++){
        if(camera.position.distanceToSquared(centers[i])>d*d)continue;
        const a=count*16,b=i*16;count++;
        if(buf[a+12]!==placements[b+12]||buf[a+14]!==placements[b+14]||
           buf[a+13]!==placements[b+13]||buf[a]!==placements[b]||buf[a+2]!==placements[b+2]){
          buf.set(placements.subarray(b,b+16),a);changed=true;
        }
      }
      o.visible=count>0;
      if(o.count!==count||changed){
        o.count=count;
        if(count){o.instanceMatrix.needsUpdate=true;o.computeBoundingSphere()}
      }
    }
  }
  return {addTo,update,baked,count:list.length,geometry:cache.size};
}
