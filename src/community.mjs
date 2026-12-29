import {$,actions,toast,panel} from './ui.mjs';
import {icon} from './icons.mjs';
import {gallery} from './art-scene.mjs';
import {frame,project} from './art-surfaces.mjs';
import {chatRoom} from './chat.mjs';
import {editPaper,newPaper} from './poster-editor.mjs';
import {clamp} from './navigation.mjs';

export function community({stage,config,net,state,clear,look}){
 const target=$('campus'),hud=$('hud'),camera=stage.camera,wall=gallery(stage,config,net,state.showArt);
 chatRoom(net);
 const buttons=[['pen','brush','画笔'],['spray','spray','喷枪'],['poster','poster','海报'],['hand','hand','转向']];
 const palettes=['#183338','#fffaf0','#ed533b','#ffc64d','#40cb97','#3986ee','#ac63dd'];
 const button=(id,label,i)=>'<button id="'+id+'" aria-label="'+label+'" title="'+label+'">'+icon(i)+'</button>';
 hud.insertAdjacentHTML('beforeend','<div id="zoomBar" class="glass">'+button('zoomOut','缩小','minus')+
  '<button id="zoomLevel" title="还原视角">1×</button>'+button('zoomIn','放大','plus')+'</div>'+
  '<section id="artBar" class="glass" hidden aria-label="涂鸦工具"><div class="artTools">'+buttons.map(([id,i,t])=>
   '<button data-brush="'+id+'">'+icon(i)+'<span>'+t+'</span></button>').join('')+
  '<i></i>'+button('undoArt','撤回上一笔','undo')+button('redoArt','重做','redo')+button('quitArt','结束涂鸦','x')+'</div>'+
  '<div class="artSet" id="paintSettings"><div id="palette">'+palettes.map(c=>'<button data-ink="'+c+'" style="background:'+c+'" aria-label="选择 '+c+'"></button>').join('')+
  '<input type="color" id="ink" aria-label="自选颜色" title="自选颜色" value="#ed533b"></div>'+
  '<button id="composePaper" hidden>'+icon('poster')+'编辑排版</button>'+
  '<input type="range" min="1" max="120" id="strokeSize" aria-label="笔触粗细或海报宽度"><output id="strokeValue"></output></div></section>');
 const bar=$('artBar'),size=$('strokeSize'),ink=$('ink'),zoomLabel=$('zoomLevel');
 let moving=0,drawing=false,tool='pen',paper=newPaper(),gesture=null,pinch=null;
 const widths={pen:8,spray:33},fingers=new Map();
 const touch=matchMedia('(pointer:coarse)').matches;
 let previewX=innerWidth*.5,previewY=innerHeight*.62,ghostFrame=0,aim=false,view='',seed=Math.floor(Math.random()*2147483647);
 hud.insertAdjacentHTML('beforeend','<div id="touchInk" hidden><button class="glass" id="aimInk">定位</button><button class="glass" id="stampInk">落笔</button></div>');
 function at(hit){
  return tool==='poster'?{...hit,...paper}:{...hit,kind:tool,width:widths[tool]/100,ink:ink.value,seed,pts:[[0,0]]};
 }
 function hover(){
  ghostFrame=0;
  if(!drawing||panel.open||pinch||gesture&&!gesture.aiming||tool==='hand')return;
  const hit=wall.index.pick(previewX,previewY);
  if(hit)wall.preview(at(hit),true);else wall.cancel();
  target.style.cursor=hit?'crosshair':'not-allowed';
 }
 function guide(x=previewX,y=previewY){
  previewX=x;previewY=y;
  if(drawing&&!ghostFrame)ghostFrame=requestAnimationFrame(hover);
 }
 function tick(){
  wall.tick();
  if(!drawing||panel.open||pinch||tool==='hand')return;
  if(gesture&&!gesture.aiming){
   if(gesture.a&&!gesture.poster&&!gesture.hand)stroke(gesture.pointerX??gesture.x,gesture.pointerY??gesture.y);
   return;
  }
  const {position:p,rotation:r}=camera;
  const next=[p.x,p.y,p.z,r.x,r.y,camera.zoom,wall.index.loaded.size,innerWidth,innerHeight].join('/');
  if(view!==next){view=next;guide()}
 }
 $('aimInk').onclick=()=>{aim=!aim;display()};
 $('stampInk').onclick=()=>{
  const hit=wall.index.pick(previewX,previewY);
  if(!hit){toast('请移动到墙面或地面',1300);return}
  wall.preview(at(hit));wall.post();seed=Math.floor(Math.random()*2147483647);
 };
 document.addEventListener('gameclose',()=>guide());
 window.addEventListener('resize',()=>guide(Math.min(previewX,innerWidth-15),Math.min(previewY,innerHeight*.74)));

 function zoom(z){
  camera.zoom=clamp(z,1,8);camera.updateProjectionMatrix();stage.invalidate();
  zoomLabel.textContent=Number(camera.zoom.toFixed(1))+'×';
 }
 $('zoomIn').onclick=()=>zoom(camera.zoom*1.5);$('zoomOut').onclick=()=>zoom(camera.zoom/1.5);zoomLabel.onclick=()=>zoom(1);
 target.addEventListener('wheel',e=>{
  if(panel.open||e.ctrlKey||!e.altKey)return;
  e.stopImmediatePropagation();e.preventDefault();
  zoom(camera.zoom*Math.exp(-e.deltaY*(e.deltaMode?.046:.0018)));
 },{capture:true,passive:false});
 target.addEventListener('mousedown',e=>{
  if(panel.open||e.button!==1)return;
  e.preventDefault();zoom(1);
 });
 target.addEventListener('auxclick',e=>{if(!panel.open&&e.button===1)e.preventDefault()});
 function reset(){
  cancelAnimationFrame(ghostFrame);ghostFrame=0;cancelAnimationFrame(moving);moving=0;gesture=null;wall.cancel();pinch=null;fingers.clear();
 }
 function display(){
  bar.hidden=!drawing;hud.classList.toggle('drawing',drawing);
  const poster=tool==='poster';
  $('touchInk').hidden=!touch||!drawing||tool==='hand';$('aimInk').hidden=poster;
  $('aimInk').textContent=aim?'自由画':'定位';
  $('stampInk').textContent=poster?'张贴':'落笔';$('stampInk').hidden=!poster&&!aim;
  if(tool==='hand'||!drawing)wall.cancel();else guide();
  $('palette').hidden=poster;$('composePaper').hidden=!poster;$('paintSettings').hidden=tool==='hand';
  target.style.cursor=!drawing?'':tool==='hand'?'grab':'crosshair';
  for(const b of bar.querySelectorAll('[data-brush]'))b.setAttribute('aria-pressed',String(b.dataset.brush===tool));
  for(const b of bar.querySelectorAll('[data-ink]'))b.setAttribute('aria-pressed',String(b.dataset.ink===ink.value));
  size.min=poster?25:1;size.max=poster?500:120;
  size.value=poster?Math.round(paper.width*100):widths[tool]||1;
  $('strokeValue').textContent=poster?(size.value/100).toFixed(2)+' m':size.value+' cm';
 }
 function toggle(){
  if(document.pointerLockElement)document.exitPointerLock();
  hud.hidden=false;drawing=!drawing;clear();reset();wall.setVisible(drawing||state.showArt);display();target.focus({preventScroll:true});
  if(drawing)toast(!state.showArt?'绘画期间临时显示涂鸦':touch?'摇杆移动，另一指画画或转向':'拖动画笔，选择「转向」调整视角',1800);
 }
 function compose(){
  editPaper(paper,value=>{
   paper=value;tool='poster';display();toast(touch?'拖动预览，点「张贴」确认':'移动鼠标预览，单击张贴',1800);
  });
 }
 actions.set('paint',toggle);$('quitArt').onclick=toggle;
 $('undoArt').onclick=()=>{reset();wall.post('undo')};
 $('redoArt').onclick=()=>{reset();wall.post('redo')};
 $('composePaper').onclick=compose;
 bar.onclick=e=>{
  const b=e.target.closest('button');
  if(b?.dataset.brush){
   const next=b.dataset.brush;
   if(next==='poster'&&(tool===next||!paper.title&&!paper.text&&!paper._file)){compose();return}
   tool=next;aim=false;display();
  }else if(b?.dataset.ink){ink.value=b.dataset.ink;display()}
 };
 size.oninput=()=>{
  if(tool==='poster')paper.width=Number(size.value)/100;
  else widths[tool]=Number(size.value);
  display();
 };
 ink.oninput=display;
 bar.onchange=e=>{if(e.target.matches('input'))e.target.blur()};
 function consume(e){e.stopImmediatePropagation();e.preventDefault()}
 function span(){const [a,b]=fingers.values();return Math.max(12,Math.hypot(a[0]-b[0],a[1]-b[1]))}
 target.addEventListener('pointerdown',e=>{
  if(panel.open||document.pointerLockElement)return;
  const x=e.clientX,y=e.clientY;
  if(e.pointerType==='touch'){
   fingers.set(e.pointerId,[x,y]);
   if(fingers.size>1){
    if(!drawing)clear();cancelAnimationFrame(moving);moving=0;gesture=null;wall.cancel();target.setPointerCapture(e.pointerId);consume(e);
    pinch={zoom:camera.zoom,span:span()};return;
   }
  }
  if(!drawing)return;
  consume(e);target.focus({preventScroll:true});
  if(gesture)return;
  target.setPointerCapture(e.pointerId);
  const hand=tool==='hand'||e.button!==0||e.altKey;
  gesture={id:e.pointerId,x,y,hand,length:0};
  if(hand){wall.cancel();return}
  if(e.pointerType==='touch'&&(tool==='poster'||aim)){
   gesture.aiming=true;guide(x,y);return;
  }
  previewX=x;previewY=y;
  const hit=wall.index.pick(x,y);
  gesture.poster=tool==='poster';
  if(!hit){
   wall.cancel();toast(wall.index.loaded.size<2?'正在载入校园表面，请稍候':'请靠近可作画的墙面或地面',1600);
   return;
  }
  gesture.frame=frame(hit);
  gesture.a=at(hit);seed=Math.floor(Math.random()*2147483647);
  wall.preview(gesture.a);
 },true);
 function stroke(x,y){
  const g=gesture,a=g.a;
  if(g.poster){
   if(Math.hypot(x-g.x,y-g.y)<3)return;
   g.x=x;g.y=y;
   const hit=wall.index.pick(x,y);
   if(hit){g.a={...hit,...paper};wall.preview(g.a)}
   else{g.a=null;wall.cancel()}
   return;
  }
  if(!a||g.full)return;
  const pos=project(g.frame,wall.index.screen(x,y));if(!pos)return;
  const prev=a.pts.at(-1),d=Math.hypot(pos[0]-prev[0],pos[1]-prev[1]);
  if(d<Math.min(.018,a.width*.052))return;
  if(g.length+d>64.9||a.pts.length>=420||Math.max(...pos.map(Math.abs))>12){
   g.full=true;toast('这一笔已画满，松开后可继续',1600);return;
  }
  a.pts.push(pos);g.length+=d;wall.preview(a);
 }
 target.addEventListener('pointermove',e=>{
  if(fingers.has(e.pointerId))fingers.set(e.pointerId,[e.clientX,e.clientY]);
  if(pinch){consume(e);if(fingers.size>=2)zoom(pinch.zoom*span()/pinch.span);return}
  if(!drawing)return;
  if(!gesture&&e.pointerType!=='touch'){guide(e.clientX,e.clientY);return}
  if(gesture?.id!==e.pointerId)return;
  consume(e);
  if(gesture.aiming){guide(e.clientX,e.clientY);return}
  if(gesture.hand){
   look(e.clientX-gesture.x,e.clientY-gesture.y,1.65);gesture.x=e.clientX;gesture.y=e.clientY;
  }else if(gesture.poster){
   const g=gesture;
   g.pendingX=e.clientX;g.pendingY=e.clientY;
   if(!moving)moving=requestAnimationFrame(()=>{moving=0;if(gesture===g)stroke(g.pendingX,g.pendingY)});
  }else{gesture.pointerX=e.clientX;gesture.pointerY=e.clientY;stroke(e.clientX,e.clientY)}
 },true);
 function end(e){
  fingers.delete(e.pointerId);
  if(pinch){consume(e);if(!fingers.size){pinch=null;guide()}return}
  if(!drawing||gesture?.id!==e.pointerId)return;
  consume(e);
  cancelAnimationFrame(moving);moving=0;
  if(gesture.aiming){gesture=null;guide(e.clientX,e.clientY);return}
  previewX=e.clientX;previewY=e.clientY;
  if(e.type==='pointerup'&&(gesture.a||gesture.poster)){
   stroke(e.clientX,e.clientY);
   if(gesture.a)wall.post();
  }else wall.cancel();
  gesture=null;
 }
 for(const evt of ['pointerup','pointercancel','lostpointercapture'])target.addEventListener(evt,end,true);
 target.addEventListener('contextmenu',e=>{if(drawing)e.preventDefault()});
 document.addEventListener('gamepause',reset);window.addEventListener('blur',reset);
 function key(e){
  const k=e.code;
  if(e.ctrlKey||e.metaKey){
   if(!drawing||!['KeyZ','KeyY'].includes(k))return false;
   e.preventDefault();if(!e.repeat)$(k==='KeyY'||e.shiftKey?'redoArt':'undoArt').click();return true;
  }
  if(drawing&&k==='Escape'){toggle();e.preventDefault();return true}
  if((k==='KeyT'||k==='Enter')&&!e.isComposing){
   if(k==='Enter'&&e.target.closest('button'))return false;
   e.preventDefault();if(!e.repeat)actions.get('chat')();return true;
  }
  if(k==='KeyG'){e.preventDefault();if(!e.repeat)toggle();return true}
  if(['Equal','NumpadAdd','Minus','NumpadSubtract','Digit0'].includes(k)){
   e.preventDefault();zoom(k==='Digit0'?1:camera.zoom*(['Equal','NumpadAdd'].includes(k)?1.35:1/1.35));return true;
  }
  return false;
 }
 function setVisible(visible){
  if(drawing&&!visible)toggle();
  wall.setVisible(visible);
 }
 return {tick,sync:wall.sync,key,setVisible};
}
