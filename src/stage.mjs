import {
  Color, BackSide, DirectionalLight, FogExp2, HemisphereLight, Mesh, AgXToneMapping,
  OrthographicCamera, PCFSoftShadowMap, PMREMGenerator, PerspectiveCamera, Scene,
  ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector3, WebGLRenderer
} from 'three';
import { createPond, pondMaterial, previewWater } from './pond.mjs';
import { xyz } from './navigation.mjs';
import { prepareSun } from './finishes.mjs';

const sunDirection = new Vector3(-.4027,.7431,.5344).normalize();
const skyVertex = /* glsl */`
  varying vec3 direction;
  void main() {
    direction = position;
    vec4 pos = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
    gl_Position = pos.xyww;
  }
`;
const skyFragment = /* glsl */`
  varying vec3 direction;
  uniform sampler2D htSky;
  void main() {
    vec3 d=normalize(direction);
    // Z-up to Three.js Y-up. The sky map stores sqrt(radiance/5).
    // in the upper hemisphere. No display gamma is applied to this texture.
    vec2 uv=vec2(.5+atan(d.z,d.x)*.159154943,1.-asin(clamp(d.y,0.,1.))*.636619772);
    vec3 cloud=texture2D(htSky,uv).rgb;
    vec3 color=cloud*cloud*vec3(3.04,3.18,3.34);
    color=mix(vec3(.16,.226,.145),color,smoothstep(-.14,.0,d.y));
    gl_FragColor = vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export const qualities = [
  { name: '流畅', shadow: 1024, ratio: 1, maxPixels: 1350000 },
  { name: '标准', shadow: 3072, ratio: 1.5, maxPixels: 3000000 },
  { name: '精细', shadow: 4096, ratio: 2, maxPixels: 5800000 }
];

export function createStage(canvas, config, skyImage) {
  prepareSun();
  const scene = new Scene();
  const camera = new PerspectiveCamera(48, 1, .075, 7800);
  const renderer = new WebGLRenderer({
    canvas, antialias: !config.lean, powerPreference: 'high-performance',
    logarithmicDepthBuffer: true, alpha: false, preserveDrawingBuffer: false
  });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = config.exposure * 1.48;
  renderer.setClearColor(0xd4e4ed, 1);
  const [x0, y0, x1, y1] = config.bounds;
  const campusCenter = new Vector3(...xyz([(x0+x1)/2, (y0+y1)/2, config.ground+5]));
  const span = Math.hypot(x1-x0, y1-y0) + 75;
  const sky = new Mesh(new SphereGeometry(1, 32, 18), new ShaderMaterial({
    side: BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: { htSky: { value: skyImage } },
    vertexShader: skyVertex, fragmentShader: skyFragment
  }));
  sky.frustumCulled = false;
  sky.renderOrder = 10000;
  scene.fog = new FogExp2(0xabc2d6, .000218);
  const hdr = !config.lean && (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float'));
  let environment = null;
  if (hdr) {
    const probes = new Scene();
    probes.add(sky);
    const generator = new PMREMGenerator(renderer);
    environment = generator.fromScene(probes, 0, .1, 10, { size: 128 });
    scene.environment = environment.texture;
    scene.environmentIntensity = .34;
    generator.dispose();
  }
  scene.add(sky);

  const sun = new DirectionalLight(0xfff6ee, 4.32);
  scene.add(sun, sun.target);
  const hemi=new HemisphereLight(0xb3d6ff, 0xbec9d5, hdr ? 1.4 : 1.99);
  scene.add(hemi);
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.type = PCFSoftShadowMap;
  sun.shadow.camera.near = 8;
  sun.shadow.camera.far = 2200;
  sun.shadow.radius = 1.6;
  let level = 1, activeSpan = -1;
  let revision=1;
  function invalidate(){revision++}
  const waterMaterial=pondMaterial(skyImage);
  const quickWater=previewWater(config.terrain,waterMaterial);
  scene.add(quickWater);
  let pond=()=>{};
  let smallLeaves=()=>{};
  function leaves(layer){layer.addTo(scene);smallLeaves=layer.update;}
  function water(model) {
    pond.dispose?.();pond=()=>{};
    let ready=false;
    model?.traverse(o=>{
      if(!o.isMesh||o.material?.name!=='水')return;
      o.material=waterMaterial;o.castShadow=false;o.receiveShadow=true;ready=true;
    });
    quickWater.visible=!ready;
    if(hdr&&ready)pond=createPond(model,scene);
  }

  function resize() {
    invalidate();
    const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
    const { ratio, maxPixels } = config.lean ? {ratio:[1,1.2,1.45][level],maxPixels:[680000,900000,1250000][level]} : qualities[level];
    const dpr = Math.min(window.devicePixelRatio || 1, ratio, Math.sqrt(maxPixels / (w * h)));
    renderer.setDrawingBufferSize(w, h, dpr);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function quality(nextLevel) {
    level = nextLevel;
    const shadow = config.lean ? [768,1024,1536][level] : qualities[level].shadow;
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
    sun.shadow.mapSize.set(shadow || 1, shadow || 1);
    sun.castShadow = renderer.shadowMap.enabled = !!shadow;
    activeSpan = -1;
    resize();
  }

  // 阴影由静态场景投射。近景时缩小正交范围，仅在移出当前范围后再更新。
  function updateLight(focus, orbitDistance) {
    const local = orbitDistance < 105, width = local ? Math.min(span, config.lean||level===0?105:211) : span;
    const center = local ? focus : campusCenter;
    let dx = sun.target.position.x - center.x, dz = sun.target.position.z - center.z;
    if (activeSpan === width && dx * dx + dz * dz < width * width * .032) return;
    activeSpan = width;
    sun.target.position.set(center.x, campusCenter.y, center.z);
    sun.position.copy(sun.target.position).addScaledVector(sunDirection,sunDirection.y<0?-1050:1050);
    sun.position.y=Math.max(sun.position.y,sun.target.position.y+77);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -.5 * width;
    cam.right = cam.top = .5 * width;
    cam.updateProjectionMatrix();
    const scale = width / Math.max(1024, sun.shadow.mapSize.x);
    sun.shadow.bias = -Math.min(.00006, scale * .000114);
    sun.shadow.normalBias = Math.min(.14, scale * .414);
    renderer.shadowMap.needsUpdate = true;
  }

  function render(focus, orbitDistance,shot=false) {
    updateLight(focus, orbitDistance);
    scene.fog.density = .000218 * Math.min(1, 800 / Math.max(orbitDistance, 1));
    smallLeaves(camera);
    pond(camera,level,revision,shot);
    renderer.render(scene, camera);
  }

  // 正上方缩略图来自当前工程的实时三维网格。独立相机不改变主视角。
  function drawPlan(canvas2d, center, width, height) {
    const top = new OrthographicCamera(-width/2, width/2, height/2, -height/2, .3, 1800);
    top.position.set(center[0], config.ground+460, -center[1]);
    top.up.set(0, 0, -1);
    top.lookAt(center[0], config.ground, -center[1]);
    const density = scene.fog.density;
    scene.fog.density = 0;
    sky.visible = false;
    try {
      updateLight(campusCenter, 500);
      smallLeaves(top);
      pond(top,0);
      renderer.render(scene, top);
      const ctx = canvas2d.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(canvas, 0, 0, canvas2d.width, canvas2d.height);
    } finally {
      scene.fog.density = density;
      sky.visible = true;
      activeSpan = -1;
    }
  }

  quality(config.lean?0:1);
  return { renderer, scene, camera, invalidate,get revision(){return revision}, leaves, water, resize, quality, render, drawPlan, environment };
}
