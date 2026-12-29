import {paintSurface} from './art-print.mjs';
import {locationLink} from './art-groups.mjs';
import {shotStore} from './admin-shots.mjs';
import {getPhoto} from './poster-photo.mjs';

// Each mark has its own local horizontal axis, particularly on the ground.
// Compose into the first mark's frame with the same brushes and stacking
// order as the game for author isolation and the delete confirmation.
export function composeWork(canvas,group,side,{selected,photo}={}){
 const {w,h,min,max,layers}=group;
 const scale=side/Math.max(w,h);
 const width=Math.max(2,Math.ceil(w*scale)),height=Math.max(2,Math.ceil(h*scale));
 if(canvas.width!==width)canvas.width=width;
 if(canvas.height!==height)canvas.height=height;
 const g=canvas.getContext('2d');
 g.clearRect(0,0,width,height);
 const piece=document.createElement('canvas');
 for(const {r,box:b,c,ux,uy,vx,vy} of layers){
  const px=b.w*scale,py=b.h*scale;
  piece.width=Math.max(6,Math.ceil(px));piece.height=Math.max(6,Math.ceil(py));
  paintSurface(piece,photo?{...r.art,_image:photo}:r.art,b);
  g.save();
  if(selected?.size&&!selected.has(r.id))g.globalAlpha=.16;
  g.translate((c[0]-min[0])*scale,(max[1]-c[1])*scale);
  g.transform(ux,-uy,-vx,vy,0,0);
  g.drawImage(piece,-px*.5,-py*.5,px,py);
  g.restore();
 }
}

const moduleURL=__ART_CAMERA__;
const idle=()=>new Promise(r=>requestAnimationFrame(r));

// Keep one renderer warm between visits. A disk or RAM hit should never
// need the renderer, the campus manifest, or a full history download.
export function previewDesk(owner,signOut){
 const controller=new AbortController(),{signal}=controller;
 const tasks=new WeakMap(),images=shotStore(owner),queue=[];
 let studio,renderer,releaseTimer,busy=false,edition=0,resizing,lane=0,active=false;
 window.addEventListener('resize',()=>{
  if(!active)return;
  clearTimeout(resizing);
  resizing=setTimeout(()=>{
   for(const c of document.querySelectorAll('#workList canvas[data-shot],dialog[open] #largeRecord')){
    if(c.dataset.shot==='original')continue;
    const rect=c.getBoundingClientRect();
    if(rect.top<innerHeight+100&&rect.bottom>-100)tasks.get(c)?.();
   }
  },180);
 },{signal});
 const watch=typeof IntersectionObserver!=='undefined'?new IntersectionObserver(entries=>{
  for(const entry of entries){
   if(!entry.isIntersecting)continue;
   const c=entry.target;
   watch.unobserve(c);tasks.get(c)?.();
  }
 },{rootMargin:'140px'}):null;
 function unwatch(root){
  for(const c of root.querySelectorAll('canvas')){tasks.delete(c);watch?.unobserve(c)}
 }
 function cool(){
  lane++;busy=false;
  renderer?.abort();renderer=null;studio=null;
 }
 function resume(){active=true;clearTimeout(releaseTimer)}
 function invalidate(){edition++;queue.length=0}
 function suspend(){
  active=false;invalidate();watch?.disconnect();clearTimeout(resizing);
  clearTimeout(releaseTimer);
  releaseTimer=setTimeout(cool,navigator.deviceMemory<=4?45000:120000);
 }
 function dispose(){
  suspend();clearTimeout(releaseTimer);cool();controller.abort();images.dispose();
 }
 function engine(){
  if(!studio){
   const ctl=renderer=new AbortController();
   studio=import(moduleURL).then(m=>m.createStudio(ctl.signal,getPhoto));
  }
  return studio;
 }
 async function drain(){
  if(busy||!active||signal.aborted)return;
  busy=true;
  const token=lane;
  try{
   while(queue.length&&active&&!signal.aborted&&token===lane){
    const job=queue.shift(),{key,current,reader}=job;
    if(!current())continue;
    try{
     const ready=images.peek(key,reader);
     if(ready){job.show(ready,'memory');continue}
     // Overlap cold mesh preparation with any outstanding page reads.
     // Wait for both before handing the single GL context to the next job.
     const [scene,snapshot]=await Promise.allSettled([
      engine().then(async camera=>({camera,incomplete:current()&&await camera.prepare(job.group)})),
      reader.all(current).then(rows=>({rows,revision:reader.cursor}))
     ]);
     if(!current())continue;
     if(snapshot.status==='rejected')throw snapshot.reason;
     if(scene.status==='rejected')throw scene.reason;
     const {camera,incomplete}=scene.value,{rows,revision}=snapshot.value;
     if(!rows)continue;
     if(revision!==reader.cursor){job.redraw();continue}
     const result=await camera.shoot(job.group,rows,job.width,job.height,job.wide,current,incomplete);
     if(!current()||!result)continue;
     if(revision!==reader.cursor){job.redraw();continue}
     images.save(key,result,rows,revision);
     job.show(result,'camera');
    }catch(error){
     if(!current())continue;
     if(error.status===401||error.status===403){signOut();return}
     job.fallback(error);
    }
    await idle();
   }
  }finally{if(token===lane)busy=false}
 }
 function retry(){
  // Failed previews can retry on an explicit refresh without losing good views.
  if(!busy)cool();
 }
 function picture(canvas,group,side,reader,mode='scene',selected=null){
  const box=canvas.parentElement,detail=canvas.id==='largeRecord',lazy=canvas.id==='';
  const version=edition;
  const current=()=>active&&!signal.aborted&&version===edition&&canvas.isConnected&&tasks.get(canvas)===draw&&
   (!detail||canvas.closest('dialog')?.open);
  function badge(text){
   if(text)box.dataset.badge=text;else delete box.dataset.badge;
  }
  function showSize({w,h}){
   if(detail)box.closest('.artSheet').querySelector('.workSize').textContent=w.toFixed(2)+' × '+h.toFixed(2)+' 米';
  }
  async function original(failed=false){
   if(!current())return;
   const photo=group.layers[0].r.art.photo;
   let image;
   if(photo){
    try{image=await getPhoto(photo)}
    catch{if(current())badge('图片暂时无法读取');return}
   }
   if(!current())return;
   composeWork(canvas,group,side,{selected,photo:image});
   showSize(group);canvas.dataset.shot='original';canvas.dataset.source=failed?'fallback':'original';badge(failed?'实景不可用 · 原稿':'');
   if(failed&&detail)for(const button of document.querySelectorAll('#workViews button'))button.setAttribute('aria-pressed',String(button.dataset.view==='original'));
  }
  let run=0;
  async function draw(){
   if(!current())return;
   const pending=++run,valid=()=>current()&&pending===run;
   if(mode==='original'){original();return}
   const aspect=lazy?(matchMedia('(max-width:595px)').matches?1.95:1.75):
    Math.max(.56,Math.min(3.2,(box.clientWidth||350)/(box.clientHeight||200)));
   const width=Math.round(Math.min(side,side*aspect)),height=Math.round(width/aspect);
   const wide=mode==='wide',key=[moduleURL,group.layers.map(l=>l.r.id+'-'+l.r.rev).join('.'),width,height,mode].join('/');
   function show({image,blocked,subject},source){
    if(!valid())return;
    canvas.dataset.source=source;
    canvas.width=image.width;canvas.height=image.height;
    canvas.getContext('2d').drawImage(image,0,0);
    showSize(subject);canvas.dataset.shot=mode;
    const link=box.closest('.workCard,.artSheet')?.querySelector('.workLink');
    if(link)link.href=locationLink({...group,...subject});
    badge(blocked?'可能有遮挡':'');
   }
   const hit=images.peek(key,reader);
   if(hit){show(hit,'memory');return}
   try{
    const cached=await images.find(key,reader,valid);
    if(!valid())return;
    if(cached){show(cached,'cache');return}
   }catch(error){
    if(!valid())return;
    if(error.status===401||error.status===403){signOut();return}
    original(true);return;
   }
   badge('正在取景…');
   const job={key,current:valid,redraw:draw,reader,group,width,height,wide,show,fallback:error=>{
    box.title=error.message;
    original(true);
   }};
   if(detail)queue.unshift(job);else queue.push(job);
   drain();
  }
  watch?.unobserve(canvas);
  tasks.set(canvas,draw);
  delete box.dataset.badge;box.removeAttribute('title');
  if(lazy&&watch)watch.observe(canvas);else draw();
 }
 return {picture,unwatch,invalidate,resume,suspend,retry,dispose};
}
