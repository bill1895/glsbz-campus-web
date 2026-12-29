// Authentication, sessions, access control and upload validation. No passwords or sessions are logged.
export const utf8 = new TextEncoder();
export const DAY = 86400000;
export class Problem extends Error { constructor(status,message){super(message);this.status=status;} }
export function ensure(test,status,message){if(!test)throw new Problem(status,message)}
export const hex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('');
export const rand=(length=32)=>hex(crypto.getRandomValues(new Uint8Array(length)));
export const hash=async text=>hex(await crypto.subtle.digest('SHA-256',utf8.encode(text)));
export const keyOf=secret=>crypto.subtle.importKey('raw',utf8.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
export const mac=async(key,text)=>hex(await crypto.subtle.sign('HMAC',await key,utf8.encode(text)));
export async function checkMac(key,expected,text){
 return crypto.subtle.verify('HMAC',await key,Uint8Array.from(expected.match(/../g),v=>parseInt(v,16)),utf8.encode(text));
}
export const responseHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; sandbox",'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'same-origin'};
export function json(value,status=200,headers={}){return Response.json(value,{status,headers:{...responseHeaders,...headers}})}
export function fail(e){
 if(e instanceof Problem)return json({error:e.message},e.status);
 console.error('campus.api',e?.name||'unknown');return json({error:'校园服务暂时不可用，请稍后重试'},503)
}
export function security(req,host) {
 const url=new URL(req.url), local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 ensure(local || (url.protocol==='https:'&&url.hostname===host),403,'域名不匹配');
 if(req.method!=='GET'||req.headers.get('Upgrade')||url.pathname==='/api/live')ensure(req.headers.get('Origin')===url.origin,403,'请求来源不匹配');
 ensure(!['cross-site'].includes(req.headers.get('Sec-Fetch-Site')),403,'请在站点内操作');
}
export function sessionCookie(req,token=''){
 const https=new URL(req.url).protocol==='https:';
 const name=https?'__Host-htc':'htc-local';
 return {value:(req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'',
 header:{'Set-Cookie':name+'='+token+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+(token?14*86400:0)+(https?'; Secure':'')}};
}
// A browser-local visitor key is independent of all registered sessions. It
// cannot sign in to an account and is never included in a roster or ticket.
export function visitorCookie(req){
 const https=new URL(req.url).protocol==='https:',name=https?'__Host-htguest':'htguest-local';
 const current=(req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
 const value=/^[0-9a-f]{48}$/.test(current||'')?current:rand(24);
 return {value,known:value===current,header:{'Set-Cookie':name+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000'+(https?'; Secure':'')}};
}
export function username(name){
 ensure(typeof name==='string',400,'请输入昵称');
 const label=name.normalize('NFKC').trim();
 ensure(/^[\p{Script=Han}a-zA-Z0-9_]{2,16}$/u.test(label),400,'昵称需为 2 至 16 个汉字、字母、数字或下划线');
 // Names identify accounts. Only the database role grants access to the dashboard.
 return {label,canonical:label.toLowerCase()};
}
export async function bytes(req,max){
 const n=req.headers.get('Content-Length');
 ensure(!n||Number(n)<=max,413,'内容超过大小限制');
 const reader=req.body?.getReader();ensure(reader,400,'缺少内容');
 const blocks=[];let size=0;
 while(true){const {value,done}=await reader.read();if(done)break;size+=value.length;
  if(size>max){await reader.cancel();throw new Problem(413,'内容超过大小限制')}blocks.push(value);}
 const out=new Uint8Array(size);let offset=0;
 for(const block of blocks){out.set(block,offset);offset+=block.length}return out;
}
export async function body(req){
 ensure(req.headers.get('content-type')?.split(';')[0].toLowerCase()==='application/json',415,'请选择 JSON 格式');
 const b=await bytes(req,9000);let data;
 try{data=JSON.parse(new TextDecoder().decode(b))}catch{}
 ensure(data&&typeof data==='object'&&!Array.isArray(data),400,'格式不正确');return data;
}
// Only single-frame JPEG raster uploads are served for feedback and public posters.
// Drop APPn metadata and comments. Reject unknown containers, oversized dimensions and trailing data.
export function cleanJpeg(b,maxSide=1920){
 const no=()=>{throw new Problem(415,'图片不符合要求，请重新选择 JPG、PNG 或 WebP')};
 if(b.length<40||b.length>512*1024||b[0]!==255||b[1]!==216||b.at(-2)!==255||b.at(-1)!==217)no();
 const out=new Uint8Array(b.length);out.set(b.subarray(0,2));let i=2,k=2,found=false,segments=0;
 while(i<b.length-4&&++segments<256){
  let start=i;if(b[i++]!==255)no();const m=b[i++];const size=b[i]*256+b[i+1];if(size<2||i+size>b.length-2)no();
  if(m===192||m===194){if(size<11||found)no();
   const h=b[i+3]*256+b[i+4],w=b[i+5]*256+b[i+6];
   if(w<1||h<1||w>maxSide||h>maxSide||w*h>3200000||b[i+2]!==8)no();found=true;
  }else if(m===218){
   if(!found||size<6||i+size>=b.length-2)no();
   out.set(b.subarray(start),k);return out.slice(0,k+b.length-start).buffer;
  }else if((m>=224&&m<=239)||m===254){i+=size;continue}
  else if(![196,219,221].includes(m))no();
  out.set(b.subarray(start,i+size),k);k+=i+size-start;i+=size;
 }
 no();
}
export async function parseFeedback(req){
 ensure(req.headers.get('Content-Type')?.toLowerCase().startsWith('multipart/form-data;'),415,'仅接收表单');
 const data=await bytes(req,540*1024);let form;
 try{form=await new Response(data,{headers:{'Content-Type':req.headers.get('Content-Type')}}).formData()}catch{throw new Problem(400,'表单不完整')}
 const category=form.get('category'),message=form.get('message'),image=form.get('image');
 ensure(['建模','玩法','其他'].includes(category),400,'请选择建议类型');
 ensure(typeof message==='string'&&message.trim().length>=2&&message.length<=1200,400,'反馈需为 2 至 1200 字');
 ensure(form.getAll('image').length<=1,400,'每次支持附一张图片');
 let photo=null;
 if(image){ensure(typeof image!=='string'&&image.type==='image/jpeg',415,'图片格式不正确');photo=cleanJpeg(new Uint8Array(await image.arrayBuffer()))}
 let pose=null;try{const p=JSON.parse(form.get('pose'));if(Array.isArray(p)&&[5,6].includes(p.length)&&p.every(x=>typeof x==='number'&&Number.isFinite(x))&&Math.abs(p[0])<230&&p[1]>-100&&p[1]<540&&p[2]>=-2&&p[2]<245&&Math.abs(p[3])<7&&Math.abs(p[4])<1.6)pose=JSON.stringify(p.slice(0,5).map(x=>+x.toFixed(3)))}catch{}
 return {category,message:message.trim(),photo,pose};
}
