// The game calls this only after the first playable frame and the session check.
// A random per-document nonce orders keepalives, including bfcache restores.
export function activity(){
 const tab=Array.from(crypto.getRandomValues(new Uint8Array(12)),b=>b.toString(16).padStart(2,'0')).join('');
 let active=false,seq=0,exited=false;
 async function emit(visible,retry=true){
  if(!visible&&!active)return;
  active=visible;
  const current=++seq;
  try{
   const response=await fetch('/api/visit',{method:'POST',credentials:'same-origin',cache:'no-store',keepalive:!visible,
    headers:{'Content-Type':'application/json'},body:JSON.stringify({tab,seq:current,visible})});
   if(response.ok&&retry&&visible&&(await response.json()).retry&&current===seq)emit(true,false);
  }catch{/* A lost connection expires at the server. The next pulse resumes it. */}
 }
 const sync=()=>emit(!document.hidden&&!exited);
 document.addEventListener('visibilitychange',sync);
 window.addEventListener('pagehide',()=>{exited=true;sync()});
 window.addEventListener('pageshow',()=>{exited=false;sync()});
 window.addEventListener('online',sync);
 document.getElementById('campus').addEventListener('webglcontextlost',()=>{exited=true;sync()});
 setInterval(()=>{if(!document.hidden&&!exited)sync()},45000);
 sync();
 return sync;
}