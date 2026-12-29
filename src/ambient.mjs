import { RedFormat, Data3DTexture, DataTexture, LinearFilter } from 'three';

// Shared, initially empty textures keep one shader variant throughout streaming.
// Fill the same objects so that a late arrival also shades already visible packs.
let textures=null;
function field(tex){
 tex.generateMipmaps=false;tex.format=RedFormat;tex.minFilter=tex.magFilter=LinearFilter;
 tex.unpackAlignment=1;tex.needsUpdate=true;return tex;
}
export function prepareAmbient(renderer,[x,y,z,w,h]){
 const gl=renderer.getContext();
 if(gl.getParameter(gl.MAX_3D_TEXTURE_SIZE)<Math.max(x,y,z)||renderer.capabilities.maxTextureSize<Math.max(w,h))return null;
 const n=x*y*z;
 textures={volume:field(new Data3DTexture(new Uint8Array(n),x,y,z)),ground:field(new DataTexture(new Uint8Array(w*h),w,h))};
 return bytes=>{
  if(bytes.length!==n+w*h)throw Error('静态光照数据不完整');
  const {volume,ground}=textures;
  volume.image.data.set(bytes.subarray(0,n));ground.image.data.set(bytes.subarray(n));
  volume.needsUpdate=ground.needsUpdate=true;
 };
}

export function installLight(shader) {
  if(!textures) return;
  shader.uniforms.htField={value:textures.volume};
  shader.uniforms.htContact={value:textures.ground};
  shader.fragmentShader='uniform highp sampler3D htField;\nuniform sampler2D htContact;\n'+
  shader.fragmentShader.replace('#include <aomap_fragment>',`#include <aomap_fragment>
    {
      vec3 htWorld=cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz;
      vec3 htNormal=(vec4(normal,0.)*viewMatrix).xyz;
      vec3 p=vec3(htWorld.x+120.,41.-htWorld.z,htWorld.y);
      vec3 n=vec3(htNormal.x,-htNormal.z,htNormal.y);
      vec3 q=p/vec3(320.,560.,40.);
      vec2 edge=smoothstep(vec2(0.),vec2(5.),min(p.xy,vec2(320.,560.)-p.xy));
      float shadow=texture(htField,q+n*vec3(.0021,.0012,.0168)).r;
      float nearAO=texture2D(htContact,q.xy+.00012*n.xy).r;
      float g=smoothstep(.73,1.,n.z)*(1.-smoothstep(.12,.61,p.z));
      shadow=min(.99,shadow+.89*nearAO*g*(1.-shadow*.68))*edge.x*edge.y;
      reflectedLight.indirectDiffuse *= 1.-vec3(.89,.846,.762)*shadow;
      reflectedLight.indirectSpecular *= 1.-shadow*.67;
      reflectedLight.directDiffuse *= 1.-shadow*.19;
    }`);
}

