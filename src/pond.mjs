import { Reflector } from 'three/addons/objects/Reflector.js';
import { Box3, Vector3, BufferGeometry, BufferAttribute, Mesh, MeshStandardMaterial, DoubleSide } from 'three';
import { texture as grain } from './finishes.mjs';
import { installLight } from './ambient.mjs';

// One water draw for the preview, all mobile quality levels, and distant water.
// Use the same radiance data as the sky. No mirror render target or animation
// timer is needed. Ripples are fixed in world space so they move with parallax.
export function pondMaterial(sky) {
  const m=new MeshStandardMaterial({name:'水',side:DoubleSide,roughness:.315,metalness:.025});
  m.color.setRGB(.046,.083,.105);
  m.customProgramCacheKey=()=> 'ht-water-sky-1';
  m.onBeforeCompile=shader=>{
    installLight(shader);
    shader.uniforms.htCloud={value:sky};
    shader.uniforms.htRipples={value:grain()};
    shader.fragmentShader='uniform sampler2D htCloud;\nuniform sampler2D htRipples;\n'+shader.fragmentShader
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      vec3 htEye=(vec4(vViewPosition,0.)*viewMatrix).xyz;
      vec2 htPos=(cameraPosition-htEye).xz;
      vec2 htSlope=texture2D(htRipples,htPos*vec2(.005,.022)).xy-.5;
      htSlope+=.58*(texture2D(htRipples,mat2(.86,.51,-.51,.86)*htPos*vec2(.014,.047)).zw-.5);
      vec3 htN=normalize(vec3(htSlope.x*.072,1.,htSlope.y*.106));
      normal=normalize(mat3(viewMatrix)*htN);
    `)
    .replace('#include <opaque_fragment>',`
      vec3 htView=normalize(htEye);
      vec3 htR=reflect(-htView,htN);
      // Sky is the upper half of a linear equirectangular texture.
      float htU=.5+atan(htR.z,htR.x+1.e-7)*.159154943;
      float htV=1.-asin(clamp(abs(htR.y),.018,1.))*.636619772;
      vec3 htSkyTint=texture2D(htCloud,vec2(htU,htV),1.25).rgb;
      htSkyTint*=htSkyTint*vec3(3.04,3.18,3.34);
      float htFresnel=1.-clamp(dot(htView,htN),0.,1.);
      htFresnel*=htFresnel;
      float htShade=smoothstep(.012,.105,dot(outgoingLight,vec3(.2126,.7152,.0722)));
      float htBlend=(.085+.58*htFresnel*htFresnel)*(.52+.48*htShade);
      vec3 htReflection=mix(vec3(.138,.203,.235),htSkyTint,.81);
      outgoingLight=mix(outgoingLight,htReflection,htBlend);
      #include <opaque_fragment>
    `);
  };
  return m;
}

// All 307 pond and creek triangles are already in the map. The general
// area-based preview misses small triangles near the shore, so use this set
// until the bank packet replaces it. Keep the same height as the master mesh.
export function previewWater(terrain,material){
  const triangles=[...terrain.water,...terrain.creek];
  const vertices=new Float32Array(triangles.length*9);
  let i=0;
  for(const tri of triangles)for(const [x,y]of tri){
    vertices[i++]=x;vertices[i++]=-.371;vertices[i++]=-y;
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new BufferAttribute(vertices,3));
  geometry.computeVertexNormals();
  const mesh=new Mesh(geometry,material);
  mesh.name='未名池与南溪 · 预览';mesh.receiveShadow=true;
  return mesh;
}

// 使用导出模型里真实的水面三角形。镜像相机在靠近园池时启用，远处与俯视导览图使用天空反射。
const shader={
  name:'HengtangPond',
  uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null}},
  vertexShader:`
    uniform mat4 textureMatrix;
    varying vec4 mirror;
    varying vec3 point;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      mirror = textureMatrix*vec4(position,1.);
      point = (modelMatrix * vec4(position,1.)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader:`
    uniform sampler2D tDiffuse;

    varying vec4 mirror;
    varying vec3 point;
    #include <common>
    #include <logdepthbuf_pars_fragment>
    float roil(vec2 p) {
      vec2 q=mod(p,265.0);
      float a=sin(6.6*q.y+.81*sin(4.3*q.x))+cos(1.7*q.x+4.2*q.y);
      return .43*a+.22*sin(9.5*q.x-4.1*q.y+2.5*a)+.235*cos(21.8*q.y+4.9*q.x+a*2.);
    }
    void main(){
      #include <logdepthbuf_fragment>
      vec2 xy=point.xz;
      vec2 off=vec2(roil(xy),roil(xy*1.32+vec2(14.8,26.4)));
      vec2 uv=mirror.xy/mirror.w + off*vec2(.0021,.0057);
      vec3 ref=texture2D(tDiffuse,uv).rgb*.44;
      ref+=texture2D(tDiffuse,uv+vec2(.001,.0026)).rgb*.28;
      ref+=texture2D(tDiffuse,uv-vec2(.001,.0026)).rgb*.28;
      vec3 eye=normalize(cameraPosition-point);
      float f=pow(1.-max(0.,eye.y),3.);
      float k=.095+.053*off.y+.364*f;
      vec3 bed=vec3(.069,.118,.097)*(.94+.092*off.x);
      vec3 color=mix(bed,ref*vec3(.745,.86,.79),clamp(k,.028,.82));
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
};

export function createPond(root,scene){
  let target=null;
  root.updateMatrixWorld(true);
  const bb=new Box3(),center=new Vector3();
  root.traverse(o=>{
    if (!o.isMesh || o.material?.name!=='水' || o.isInstancedMesh) return;
    bb.setFromObject(o);bb.getCenter(center);
    if(Math.abs(center.y+.371)<.02 && Math.abs(center.x-16)<8 && Math.abs(center.z+127)<8) target=o;
  });
  if(!target) return ()=>{};
  const shape=target.geometry.clone().applyMatrix4(target.matrixWorld);
  shape.translate(-25,.371,128);
  shape.rotateX(Math.PI*.5);
  const sheet=new Reflector(shape,{textureWidth:880,textureHeight:536,shader,clipBias:.001,multisample:0});
  sheet.name='园池 · 近景反射';
  sheet.position.set(25,-.37,-128);
  sheet.rotation.x=-Math.PI*.5;
  sheet.visible=false;
  scene.add(sheet);
  const reflect=sheet.onBeforeRender;
  let last=-Infinity,interval=64,dirty=true,revision=-1;
  const eye=new Vector3(),rotation=sheet.quaternion.clone();
  // The reflector already keeps its render target and projection matrix.
  // Keep them as a pair. A still camera can re-use them without a second pass.
  sheet.onBeforeRender=function(renderer,world,camera,...args){
    const now=performance.now(),dx=eye.distanceToSquared(camera.position);
    const angle=1.-Math.abs(rotation.dot(camera.quaternion));
    if(!dirty&&dx<1e-8&&angle<1e-9&&now-last<650)return;
    if(!dirty&&dx<.64&&angle<.00034&&now-last<interval)return;
    reflect.call(this,renderer,world,camera,...args);
    last=now;dirty=false;eye.copy(camera.position);rotation.copy(camera.quaternion);
  };
  const update=(camera,quality,version=0,shot=false)=>{
    interval=quality===2?50:76;
    if(version!==revision||!sheet.visible||shot){dirty=true;revision=version}

    const dist=camera.position.distanceTo(sheet.position);
    const enabled=quality>0 && camera.isPerspectiveCamera && camera.position.y>-.31 &&
      dist<(quality===2?135:79);
    sheet.visible=enabled;
    target.visible=!enabled;
  };
  update.dispose=()=>{sheet.removeFromParent();sheet.dispose();shape.dispose()};
  return update;
}

