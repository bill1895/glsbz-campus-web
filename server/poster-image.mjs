import {cleanJpeg,ensure} from './security.mjs';
import {photoLimit} from './ink-wire.mjs';

// The canvas produces one opaque VP8 key frame. Rebuild a minimal WebP from
// just this frame, excluding color profiles, EXIF, XMP, padding and extensions.
// No container bytes supplied by the poster are ever copied into the header.
function still(bytes){
 const check=ok=>ensure(ok,415,'海报图片格式无效，请重新选择');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const u32=i=>view.getUint32(i,true);
 const str=i=>String.fromCharCode(...bytes.subarray(i,i+4));
 const u24=i=>bytes[i]+256*bytes[i+1]+65536*bytes[i+2];
 check(bytes.length>=30&&str(0)==='RIFF'&&str(8)==='WEBP'&&u32(4)===bytes.length-8);
 let frame,w,h,p=12,chunks=0;
 while(p<bytes.length){
  check(++chunks<=8&&p+8<=bytes.length);
  const tag=str(p),size=u32(p+4),start=p+8;
  p=start+size+(size&1);check(p<=bytes.length);
  if(tag==='VP8X'){
   check(chunks===1&&size===10&&!(bytes[start]&~0x2c));
   w=u24(start+4)+1;h=u24(start+7)+1;
  }else if(tag==='VP8 '){
   check(!frame&&size>10&&u24(start+3)===0x2a019d);
   const bits=u24(start),x=view.getUint16(start+6,true),y=view.getUint16(start+8,true);
   check(!(bits&1)&&(bits&16)&&((bits>>1)&7)<4&&(bits>>5)>0&&(bits>>5)<size-10);
   check(x>=1&&y>=1&&x<=768&&y<=768&&(!w||(w===x&&h===y)));
   frame=bytes.subarray(start,start+size);
  }else check(w&&['ICCP','EXIF','XMP '].includes(tag));
 }
 check(frame);
 const result=new Uint8Array(20+frame.length+(frame.length&1)),header=new DataView(result.buffer);
 result.set([82,73,70,70]);header.setUint32(4,result.length-8,true);
 result.set([87,69,66,80,86,80,56,32],8);header.setUint32(16,frame.length,true);
 result.set(frame,20);
 return result.buffer;
}
export function cleanPoster(bytes,type){
 ensure(bytes.byteLength<=65536&&['image/webp','image/jpeg'].includes(type),415,'请重新选择海报图片');
 const photo=type==='image/webp'?still(bytes):cleanJpeg(bytes,768);
 ensure(photo.byteLength<=photoLimit,413,'海报图片过大，请重新选择图片后再试');
 return photo;
}
export function photoType(data){
 const head=ArrayBuffer.isView(data)?data[0]:new Uint8Array(data,0,1)[0];
 return head===82?'image/webp':'image/jpeg';
}