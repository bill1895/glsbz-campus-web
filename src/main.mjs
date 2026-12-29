import {startStream,inflate,lean,bitmap} from './stream.mjs';
import {preview} from './decode.mjs';
import {clearLanes} from './track.mjs';
import {game} from './game.mjs';
import {initUI,$} from './ui.mjs';
import {createStage} from './stage.mjs';

initUI();
const tick=()=>new Promise(r=>setTimeout(r,8));
function progress(pct,msg){$('phase').textContent=msg;$('progress').value=pct;$('percent').textContent=Math.floor(pct)+'%'}
function fail(e){
 console.error('校园启动',e);
 $('hud').hidden=true;$('loading').hidden=false;$('progress').hidden=true;$('percent').hidden=true;
 $('phase').textContent=e?.friendly||'校园加载中断。请检查网络和浏览器硬件加速设置，再试一次。';
 $('retry').hidden=false;$('retry').onclick=()=>location.reload();
}
async function binary(url,expected=0,report=()=>{},priority="auto"){
 let error;
 for(let i=0;i<5;i++){
  const controller=new AbortController();
  let timer;
  function timeout(){clearTimeout(timer);timer=setTimeout(()=>controller.abort(),24000)}
  try{
   timeout();
   const res=await fetch('/'+url,{signal:controller.signal,priority,cache:i?'reload':'default'});
   if(!res.ok)throw Error('未读到资源 '+res.status);
   let bytes;
   if(expected&&res.body){
    const reader=res.body.getReader();
    bytes=new Uint8Array(expected);
    let used=0;
    for(;;){
     const {done,value}=await reader.read();if(done)break;
     bytes.set(value,used);used+=value.byteLength;report?.(used);timeout();
    }
    if(used!==expected)throw Error('模型分块未完整下载');
   }else bytes=new Uint8Array(await res.arrayBuffer());
   if(crypto.subtle){
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
    const short=Array.from(digest.subarray(0,10),a=>a.toString(16).padStart(2,'0')).join('');
    if(!url.includes(short))throw Error('资源校验失败');
   }
   return bytes.buffer;
  }catch(e){
   error=e;controller.abort();report?.(0);
   if(i<4)await new Promise(r=>setTimeout(r,350*2**i+Math.random()*240));
  }finally{clearTimeout(timer)}
 }
 const err=new Error('资源加载中断',{cause:error});
 err.friendly='网络不稳定，部分文件下载中断。点击重试可复用已缓存的分块。';throw err;
}
async function start(){
 const canvas=$('campus');
 progress(2,'准备三维校园');
 const base=__BOOT__;
 const [config,boot]=await Promise.all([
  binary(__MINI__.slice(1)).then(inflate).then(b=>JSON.parse(new TextDecoder().decode(b))).catch(async()=>await (await fetch(__CAMPUS_MANIFEST__)).json()),
  binary(base.file.slice(1),base.bytes,n=>progress(4+65*n/base.bytes,'载入校园主体')).then(inflate)
 ]);
 if(config.stream.version!==3||config.stream.source!==config.digest)throw Error('模型版本不一致');
 config.lean=lean;
 const {items,sky}=preview(new Uint8Array(boot),config.stream.palette);
 const skyImage=await bitmap(sky);
 let stage;
 try{stage=createStage(canvas,config,skyImage)}catch(e){e.friendly='需要支持 WebGL 2 的浏览器。请开启硬件加速后重试。';throw e}
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();fail({friendly:'显存或图形资源不足，请关闭占用较大的程序再重试。'})});
 clearLanes({traverse(){}},config);
 const begin=startStream(stage,config.stream,items,binary);
 progress(91,'生成天空与光影');await tick();
 game(stage,config);
 progress(100,'已到达横塘');await tick();
 if(stage.renderer.getContext().isContextLost())throw Error('WebGL unavailable');
 $('loading').hidden=true;$('hud').hidden=false;
 performance.mark('campus-ready');setTimeout(begin,120);
}
start().catch(fail);
