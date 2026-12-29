import { leafletField } from './sprays.mjs';
import { installLight } from './ambient.mjs';
import {
  ShaderChunk, DataTexture, RepeatWrapping, RGBAFormat, UnsignedByteType, LinearMipmapLinearFilter,
  LinearFilter
} from 'three';

// 只对当前场景用到的单个太阳方向光调整 PCF 柔影。用接收面的平面求每个采样位置的比较深度。
// 静态阴影、单次深度写入。斜看地面和朝阳的墙时，无需把整个阴影从墙脚推开。
export function receiverPlane(chunk) {
  if (chunk.includes('campusCompare')) return chunk;
  const f=chunk.indexOf('float getShadow(');
  const start=chunk.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )',f);
  const end=chunk.indexOf('#elif defined( SHADOWMAP_TYPE_VSM )',start);
  if(f<0||start<f||end<start)return chunk;
  let n=0;
  let sampled=chunk.slice(start,end).replace(/texture2DCompare\( shadowMap, (uv[^\n]*?), shadowCoord\.z \)/g,(_,position)=>{
    n++;
    return 'campusCompare(shadowMap, '+position+', shadowCoord.xyz, htPlane)';
  });
  if(n!==16) return chunk;
  // Reuse the four central PCF comparisons. Only penumbrae need the outer
  // twelve. Keep the original receiver-plane correction and edge weights.
  const begin=sampled.indexOf('shadow = (');
  const ring=sampled.indexOf('mix( campusCompare',begin);
  if(begin<0||ring<0)return chunk;
  const core=sampled.slice(begin+'shadow = ('.length,ring).trim().replace(/\+\s*$/,'');
  sampled=sampled.slice(0,begin)+'float htCore = '+core+
   ';\n if(htCore==0.0||htCore==4.0){shadow=.25*htCore;}else{ shadow=( htCore + '+
   sampled.slice(ring)+'\n }\n';
  const helper= /* glsl */`
    float campusCompare(sampler2D dataTex, vec2 atUV, vec3 ref, vec2 slope) {
      return texture2DCompare(dataTex,atUV,ref.z + dot(atUV-ref.xy,slope));
    }
  `;
  const before=chunk.slice(f,start).replace('shadowCoord.z += shadowBias;', /* glsl */`
    vec3 htRay = cross(dFdx(shadowCoord.xyz),dFdy(shadowCoord.xyz));
    vec2 htPlane = abs(htRay.z)>1.e-20 ? clamp(-htRay.xy/htRay.z,vec2(-1.45),vec2(1.45)) : vec2(0.);
    shadowCoord.z += shadowBias;
  `);
  return chunk.slice(0,f)+helper+before+sampled+chunk.slice(end);
}
export function prepareSun() {
  ShaderChunk.shadowmap_pars_fragment=receiverPlane(ShaderChunk.shadowmap_pars_fragment);
  // Approximate a medium-high contrast look after AgX.
  // Shape luminance while keeping pale masonry out of channel clipping.
  const code=ShaderChunk.tonemapping_pars_fragment;
  if(!code.includes('htLuma'))ShaderChunk.tonemapping_pars_fragment=code.replace(
   'color = LINEAR_REC2020_TO_LINEAR_SRGB * color;',`
    color = LINEAR_REC2020_TO_LINEAR_SRGB * color;
    float htLuma=max(.00001,dot(color,vec3(.2126,.7152,.0722)));
    vec3 htChroma=mix(vec3(htLuma),color,1.125);
    float htContrast=pow(htLuma,.285)*(1.41-.41*smoothstep(.30,1.,htLuma));
    color=max(vec3(0.),htChroma*htContrast-.004);
   `);

}

let grain;
export function texture() {
  if(grain)return grain;
  const side=512,data=new Uint8Array(side*side*4);
  let seed=7216883;
  for (let j=0;j<data.length;j++) {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    data[j]=seed>>>24;
  }
  const tex=new DataTexture(data,side,side,RGBAFormat,UnsignedByteType);
  tex.name='校园 · 程序颗粒';
  tex.wrapS=tex.wrapT=RepeatWrapping;
  tex.magFilter=LinearFilter;
  tex.minFilter=LinearMipmapLinearFilter;
  tex.generateMipmaps=true;
  tex.needsUpdate=true;
  grain=tex;
  return tex;
}
const surfaces=[
  /^(老路|沥青|混凝土|石广场|砖灰|板砖|路沿|广场瓷砖|灰瓦|红砖|台阶|跑蓝|胶青|淡绿|胶蓝|胶红|胶跑|石脚|青石|大理石|砂坑)$/,
  /^(球草|园草|草带|田|苗圃|原野|泥|茶)$/,
  /^(葵黄|红花岗|灰粉砖|粉墙|新屋面|面花岗|暖白|桃花石|陶红|漆白|砖红带|桃砖|豆沙|桔红|石雕|桥石|石纹|湖石|岩青|树皮|白灰|竹|枝)$/,
  /^叶(?:[0-9]|1[0-6]|18|19|20|25)$/,
  /^(玻天|玻青|玻暗|玻浅|玻明|玻深|玻蓝|玻翠|馆蓝|车窗)$/
];
const patterns=[
  `vec2 uv = pt.xz + pt.y*vec2(.635,-.884);
    float s = (texture2D(htNoise,uv/3.42).x-.5)*.192 + (texture2D(htNoise,uv/54.).y-.5)*.052;
    s += (texture2D(htNoise,uv/901.).z-.5)*.062;
    diffuseColor.rgb *= vec3(.93,.975,1.07)*(1.+s);`,
  `vec2 uv = pt.xz + pt.y*vec2(.841,.651);
    vec4 a = texture2D(htNoise,uv/2529.)-.5;
    vec4 b = texture2D(htNoise,uv/534.)-.5;
    vec4 c = texture2D(htNoise,uv/46.)-.5;
    vec4 d = texture2D(htNoise,uv/5.23)-.5;
    diffuseColor.rgb *= 1.+(a.z*.23+b.x*.185+c.z*.243+d.y*.358);
    diffuseColor.rgb += (b.y+c.w*.54)*vec3(.039,.018,.002);`,
  `vec2 uv = vec2(pt.x+pt.z*.918,pt.y);
    float s = (texture2D(htNoise,uv/9.1).x-.5)*.063;
    s += (texture2D(htNoise,uv/862.).y-.5)*.066;
    s += (texture2D(htNoise,uv/vec2(71.,1465.)).z-.5)*.046;
    diffuseColor.rgb *= 1.+s-.12*(1.-smoothstep(.04,1.141,pt.y));`,
  `float dis=length(vViewPosition);
    float nearFade=1.-smoothstep(23.,91.,dis);
    vec2 uv=pt.xz + pt.y*vec2(.296,.524);
    vec2 front=vec2(pt.x+.281*pt.z,pt.y-.496*pt.z);
    vec2 side=vec2(pt.z-.384*pt.x,pt.y+.176*pt.x);
    vec3 leafA=texture2D(htBuds,front/5.12).rgb;
    vec3 leafB=texture2D(htBuds,side/4.782).rgb;
    vec3 leafC=texture2D(htBuds,uv/4.297).rgb;
    vec3 htSpray=mix(leafA,leafB,.415);
    htSpray=mix(htSpray,leafC,.382);
    float shade=(texture2D(htNoise,uv/113.).x-.5)*.432+(texture2D(htNoise,uv/22.).y-.5)*.353;
    float light=nearFade*(htSpray.r-.513);
    if(htSpray.g+(.2*(htSpray.r-.5))<.392*nearFade)discard;
    diffuseColor.rgb*=vec3(.482,.573,.636)*(.942+shade*.83+light*2.256);
    diffuseColor.rgb+=vec3(.002,.005,.002)*clamp((pt.y-1.)*.41,0.,1.)+vec3(.026,.017,.002)*(htSpray.b-.488)*nearFade;
    diffuseColor.rgb=max(diffuseColor.rgb,vec3(.002));`,
  `float s=clamp(dot(normalize(vViewPosition),vec3(0.,1.,.16)),-.4,.7);
    diffuseColor.rgb *= vec3(.886,.988,1.087) * (1.03-s*.24);
    diffuseColor.rgb += vec3(.040,.058,.071)*smoothstep(0.,13.,pt.y);`
];
// 模型没有重复地表 UV，直接从观察点还原到以米为单位的世界位置。批绘与实例化共享同一取样位置。
const active=new WeakSet();
export function finishMaterial(m) {
  if(!m||active.has(m)||!m.isMeshStandardMaterial||m.map)return;
  active.add(m);
  const group=surfaces.findIndex(x=>x.test(m.name));
  if(group<0){m.onBeforeCompile=installLight;m.customProgramCacheKey=()=> "ht-shade";return;}
  m.customProgramCacheKey=()=> 'ht-surface-'+group;
  m.onBeforeCompile=(shader)=>{
    installLight(shader);
    if(group===3)shader.uniforms.htBuds={value:leafletField()};
    if(group!==4)shader.uniforms.htNoise={value:texture()};
    shader.fragmentShader=(group===3?'uniform sampler2D htBuds;\n':'')+(group===4?'':'uniform sampler2D htNoise;\n')+
     shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        {
          vec3 pt=cameraPosition - (vec4(vViewPosition,0.) * viewMatrix).xyz;
          ${patterns[group]}
        }`);
  };
}

