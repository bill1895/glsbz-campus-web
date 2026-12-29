import {createHash} from 'node:crypto';
import {copyFile, mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {gzipSync, gunzipSync} from 'node:zlib';
import {build} from 'esbuild';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const sha = b => createHash('sha256').update(b).digest('hex');
const text = path => readFile(path, 'utf8');
const emit = (path, data) => writeFile('dist'+path, data);
for (const dir of ['r', 'admin', 'stream']) await mkdir('dist/'+dir, {recursive:true});

// Copy exactly the resources referenced by the browser's scene manifest.
const manifest = await readFile('assets/campus.json');
const {digest, stream} = JSON.parse(manifest);
const sceneHash = createHash('sha256');
for (const entry of [stream.base, stream.occlusion, ...stream.tiles]) {
  if (!/^\/stream\/[a-f0-9]{20}\.bin$/.test(entry.file)) throw Error('Invalid scene URL');
  const data = await readFile('assets'+entry.file);
  if (entry.file !== '/stream/'+sha(data).slice(0,20)+'.bin' ||
      data.length !== entry.bytes || gunzipSync(data).length !== entry.raw) {
    throw Error('Invalid scene data: '+entry.file);
  }
  sceneHash.update(data);
  await emit(entry.file, data);
}
if (stream.version !== 3 || digest !== stream.source || sceneHash.digest('hex') !== digest) {
  throw Error('Scene manifest mismatch');
}
const scene = '/r/campus-'+sha(manifest).slice(0,16)+'.json';
const packed = gzipSync(manifest, {level:8});
const mini = '/stream/'+sha(packed).slice(0,20)+'.bin';
await emit(scene, manifest);
await emit(mini, packed);
for (const name of ['gate.webp','mark.svg']) await copyFile('assets/'+name, 'dist/'+name);
await copyFile('src/_headers', 'dist/_headers');
const copyright = await text('LICENSE');
const licenses = (await Promise.all(['THREE_LICENSE.txt','FFLATE_LICENSE.txt'].map(n=>text('licenses/'+n)))).join('\n');
await emit('/credits.txt', await text('NOTICE.md')+'\n\n'+copyright+'\n'+licenses);

const common = {
  bundle:true, write:false, platform:'browser', target:'es2022',
  minify:true, charset:'utf8', legalComments:'inline',
};
// Only the player needs a spatial visibility index. The moderation camera
// uses the smaller decoder and loads on demand.
const mobileIndex = {
  name:'player-index',
  setup(builder) {
    builder.onResolve({filter:/^\.\/cache\.mjs$/}, args => {
      if (args.importer.endsWith('unpack.mjs')) {
        return {path:fileURLToPath(new URL('../src/mobile-index.mjs', import.meta.url))};
      }
    });
  }
};
async function decoder(player) {
  const result = await build({...common, entryPoints:['src/unpack.mjs'],
    format:'iife', plugins:player ? [mobileIndex] : []});
  return JSON.stringify(result.outputFiles[0].text);
}
async function bundle(name, define={}, folder='r') {
  const js = name.endsWith('.mjs');
  const output = js ? name.replace(/\.mjs$/,'.js') : name;
  const result = await build({
    ...common, entryPoints:['src/'+name], format:'esm', define,
    external:['/gate.webp','/admin/*'],
    banner:(folder==='admin' || name==='main.mjs')
      ? {js:'/* '+licenses.replaceAll('*/','* /')+' */'} : {},
  });
  const bytes = result.outputFiles[0].contents;
  const url = '/'+folder+'/'+output.replace(/(\.[^.]+)$/, '-'+sha(bytes).slice(0,16)+'$1');
  await emit(url, bytes);
  return url;
}
const main = await bundle('main.mjs',{
  __MOBILE_RENDER__:'true', __UNPACK__:await decoder(true), __MINI__:JSON.stringify(mini),
  __BOOT__:JSON.stringify(stream.base), __CAMPUS_MANIFEST__:JSON.stringify(scene),
});
const camera = await bundle('admin-camera.mjs',{
  __MOBILE_RENDER__:'undefined', __UNPACK__:await decoder(false), __SCENE__:JSON.stringify(scene),
},'admin');
const desk = await bundle('desk.mjs',{__ART_CAMERA__:JSON.stringify(camera)});
const style = await bundle('style.css');
const reports = await bundle('reports.css');
const shell = (await text('src/shell.html')).replace('"/style.css"','"'+style+'"');
const version = createHash('sha256').update([shell,main,desk,reports,scene].join('\n'));
for (const file of (await readdir('server')).sort()) {
  if (file.endsWith('.mjs') && file!=='release.mjs') version.update(await readFile('server/'+file));
}
const release = version.digest('hex').slice(0,20);
await writeFile('server/release.mjs',"export const release='"+release+"';\n");
const template = shell.replace('<head>','<head><meta name="campus-release" content="'+release+'">');
const preload = [mini,stream.base.file].map(url=>
  '<link rel="preload" as="fetch" crossorigin href="'+url+'">').join('');
await emit('/index.html', template.replace('"/main.js"','"'+main+'"').replace('</title>','</title>'+preload));
await emit('/admin/index.html', template.replace('"/main.js"','"'+desk+'"')
  .replace('<main id="play"','<main hidden id="play"')
  .replace(/<title>[^<]*<\/title>/,'<title>站长后台 · 桂林十八中</title>')
  .replace('</head>','<link rel="stylesheet" href="'+reports+'"></head>'));
console.log('Built campus '+release+' · '+stream.tiles.length+' scene tiles');
