import {gunzipSync} from 'three/addons/libs/fflate.module.js';
import {decode} from './decode.mjs';
import {prepareScene} from './prepare.mjs';
import {readCache,saveCache} from './cache.mjs';
self.onmessage=async({data:{id,bytes,meta}})=>{
 const {length,name,separate}=meta;
 try{
  const start=performance.now();
  let msg;
  const hit=!bytes;
  if(hit){
   msg=await readCache(meta);
   if(!msg){self.postMessage({id,miss:true});return}
  }else{
  const raw=self.DecompressionStream?
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()):
    gunzipSync(new Uint8Array(bytes));
  if(raw.byteLength!==length)throw Error('Segment length mismatch');
  msg=prepareScene(decode(raw),name,separate,meta.tints);
  if(msg.triangles!==meta.faces)throw Error('Invalid face count');
  await saveCache(meta,msg);
  }
  const transfer=[];
  for(const o of msg.list){
   transfer.push(o.mats.buffer);
   for(const {p,i,n,uv,color}of o.parts){
    transfer.push(p.buffer,i.buffer,n.buffer);if(uv)transfer.push(uv.buffer);if(color)transfer.push(color.buffer);
   }
  }
  if(msg.texture)transfer.push(msg.texture.buffer);
  self.postMessage({id,...msg,hit,ms:performance.now()-start},transfer);
 }catch(e){self.postMessage({id,error:String(e.message)})}
};