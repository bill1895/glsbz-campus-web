// Only compressed still images cross the network. A short in-memory cache
// shares decoded photos among nearby copies. The browser caches the bytes.
import {photoLimit} from '../server/ink-wire.mjs';
const photos=new Map(),pending=[];
let running=0;
function pump(){
 while(pending.length&&running<3){
  const {key,resolve,reject}=pending.shift();running++;
  const img=new Image();img.decoding='async';
  img.onload=()=>{
   running--;resolve(img);
   if(photos.size>9)photos.delete(photos.keys().next().value);
   pump();
  };
  img.onerror=()=>{running--;photos.delete(key);reject(Error('海报图片读取失败'));pump()};
  img.src='/api/art/photo/'+key;
 }
}
export function rememberPhoto(key,img){
 if(!key||!img||photos.has(key))return;
 photos.set(key,Promise.resolve(img));
 if(photos.size>9)photos.delete(photos.keys().next().value);
}
export function getPhoto(key){
 if(!photos.has(key))photos.set(key,new Promise((resolve,reject)=>{pending.push({key,resolve,reject});pump()}));
 return photos.get(key);
}
export function submission(art){
 if(!art._file)return art;
 const {_file,_image,...fields}=art;
 const form=new FormData();form.append('art',JSON.stringify(fields));form.append('image',_file,_file.type==='image/webp'?'poster.webp':'poster.jpg');return form;
}
export async function compressPhoto(file,width){
 if(!['image/jpeg','image/webp','image/png'].includes(file.type))throw Error('请选择 JPG、PNG 或 WebP 图片');
 let img;
 try{img=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{throw Error('图片无法读取')}
 try{
  const c=document.createElement('canvas'),g=c.getContext('2d',{alpha:false});
  const native=Math.max(img.width,img.height);
  let side=Math.min(native,768,Math.max(320,Math.round(width*480)));
  // Try the requested size first. Use the actual encoded size to pick the
  // next resolution. Always resample the source, never a previous JPEG.
  let format='image/webp';
  for(const quality of [.84,.76,.72,.68,.62,.56,.48,.42]){
   const s=Math.min(1,side/native);
   c.width=Math.max(1,Math.round(img.width*s));c.height=Math.max(1,Math.round(img.height*s));
   g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.imageSmoothingQuality='high';
   g.drawImage(img,0,0,c.width,c.height);
   const encode=type=>new Promise(r=>c.toBlob(r,type,quality));
   let blob=await encode(format);
   // Some browsers fall back to PNG for unsupported canvas encoders.
   if(format==='image/webp'&&blob?.type!==format)blob=await encode(format='image/jpeg');
   if(!blob)break;
   if(blob.size<=photoLimit)return {_file:blob,_image:await createImageBitmap(blob)};
   const factor=Math.min(.99,Math.max(.55,Math.sqrt(photoLimit/blob.size)*(quality>.8?1.18:1.04)));
   side=Math.max(112,Math.floor(side*factor));
  }
  throw Error('图片压缩失败，请换一张');
 }finally{img.close()}
}
