import { $,esc,open,actions,close,panel,feedback,toast } from './ui.mjs';
import {icon} from './icons.mjs';
export function gameTools({account,stage,state,net,pose,paint,changeQuality,reset,save,showArt}){
 let snapshot=false,url='';
 const clearPic=()=>{if(url){URL.revokeObjectURL(url);url=''}};
 const target=$('campus');
 // Use the same breakpoint as the on-screen joystick and flight buttons.
 const touchUI=matchMedia('(pointer:coarse), (max-width:720px)');
 const desktopLabel=target.getAttribute('aria-label');
 const hints=[...document.querySelectorAll('#hud [title]')].map(el=>[el,el.title]);
 function syncHints(){
  target.setAttribute('aria-label',touchUI.matches?'校园三维视图。拖动左侧摇杆移动，滑动画面环顾。':desktopLabel);
  for(const [el,title] of hints)el.title=touchUI.matches?title.split('  ')[0]:title;
  const help=$('controlHelp');
  if(help)help.innerHTML=guide();
 }
 touchUI.addEventListener('change',syncHints);syncHints();
 async function take(){
  if(snapshot||panel.open)return;snapshot=true;
  const pos=pose(),location=$('zone').textContent;
  if(document.pointerLockElement)document.exitPointerLock();
  try{
   const w=target.clientWidth,h=target.clientHeight;
   const ratio=Math.min(Math.max(1920/Math.max(w,h),target.width/w),Math.sqrt(8300000/(w*h)),4096/Math.max(w,h));
   let promise,dimensions;
   try{
    stage.renderer.setDrawingBufferSize(w,h,ratio);
    paint(true);
    dimensions=target.width+' × '+target.height;
    promise=new Promise(resolve=>target.toBlob(resolve,'image/png'));
   }finally{stage.resize();paint()}
   const image=await promise;if(!image)throw Error('无法生成图片');
   clearPic();url=URL.createObjectURL(image);
   const fileName='横塘·'+location+'-'+Date.now()+'.png';
   open('校园照片','<figure class="picture"><img id="photo" alt="刚刚拍摄的校园照片"></figure><div class="split"><span>'+esc(location)+'</span><small>'+dimensions+' · PNG</small></div>'+
    '<div class="actions"><a id="download" class="primary">'+icon('download')+'保存照片</a><button class="secondary" id="useShot">'+icon('pen')+'用于反馈</button><button class="secondary" data-do="close">继续拍照</button></div><p>照片仅保存在本机，提交反馈时才会上传。</p>','photo');
   $('photo').src=url;$('download').href=url;$('download').download=fileName;
   $('useShot').onclick=()=>{close();setTimeout(()=>feedback(account,()=>pos,image),120)};
   panel.addEventListener('close',clearPic,{once:true});
  }catch{toast('拍照失败，请降低画质重试')}
  finally{snapshot=false}
 }
 function peers(){
  const list=[...net.peers.values()].map(z=>z.info);
  open('在线校友','<div class="panelNote">'+(state.solo?'你已切至单人模式。可在设置中重新加入。':net.me?'你正在横塘校区。其他人可以看见你的虚拟角色和昵称。':'正在连接，仍可继续探索。')+'</div><div class="scrollList">'+[net.me,...list].filter(Boolean).map((u,i)=>'<div class="row"><div class="group"><div class="avatar">'+esc(Array.from(u.name)[0])+'</div><div class="peer"><b>'+esc(u.name)+(u.id===net.me?.id?' · 我':'')+'</b><small>'+(u.member?'已注册':'访客')+'</small></div></div><em class="dot"></em></div>').join('')+'</div>'+
   '<div class="actions"><button id="solo" class="secondary">'+(state.solo?'进入多人校园':'切换为单人')+'</button><button class="primary" data-do="close">完成</button></div>');
  $('solo').onclick=()=>{state.solo=!state.solo;net.solo(state.solo);save();close();toast(state.solo?'已进入单人模式':'正在加入校园')};
 }
 function guide(){
  if(touchUI.matches){
   const gestures=[
    ['行走','拖动左下角摇杆，推到底疾跑'],
    ['环顾','在画面上滑动'],
    ['跳跃','点一下右侧上箭头'],
    ['潜行','按住下箭头并移动摇杆'],
    ['开关飞行','连点两下上箭头'],
    ['飞行升降','按住上箭头或下箭头'],
    ['切换人称','点底部的「视角」'],
    ['地图','双指缩放，点选位置前往'],['放大场景','双指缩放或点右上角加减号'],['涂鸦','摇杆移动，另一指画画或转向'],['撤回 / 重做','点工具栏的左弯箭头 / 右弯箭头'],['聊天','点公屏发送消息'],
   ];
   return '<dl class="gestureHelp">'+gestures.map(([k,v])=>'<dt>'+k+'</dt><dd>'+v+'</dd>').join('')+'</dl>';
  }
  const shortcuts=[['行走','W A S D'],['疾跑','双击并按住W'],['潜行','按住Shift'],['跳跃 / 开关飞行','空格 双击空格'],['飞行时上升 / 下降','空格 Shift'],['切换人称','V F5'],['地图 / 拍照','M P'],['涂鸦 / 撤回','G Ctrl+Z'],['重做','Ctrl+Y Ctrl+Shift+Z'],['公屏聊天','T'],['场景放大 / 还原','Alt+滚轮 按下滚轮'],['场景段落缩放 / 复位','+ - 0'],['提交建议','B'],['显示或隐藏界面','H'],['全屏 / 回到校门','F R'],['释放鼠标 / 打开菜单 / 关闭面板','Esc']];
  return '<p>拖动环顾，第三人称可绕角色旋转，滚轮调节距离。</p><div class="stack" style="gap:7px;margin-top:10px">'+shortcuts.map(([k,v])=>'<div class="keyrow"><span>'+k+'</span><div>'+v.split(' ').map(a=>'<kbd>'+a+'</kbd>').join('')+'</div></div>').join('')+'</div>';
 }
 function menu(){
  open('设置',
   '<div><div class="split" style="margin-bottom:8px"><b>画质</b></div><div class="segments">'+['流畅','标准','精细'].map((s,i)=>'<button data-quality="'+i+'" aria-pressed="'+(i===state.quality)+'">'+s+'</button>').join('')+'</div></div>'+
   '<label>视角灵敏度<input type="range" min="35" max="200" step="5" id="sense" value="'+Math.round(state.sensitivity*100)+'"></label>'+
   '<div class="split"><label class="inline"><input type="checkbox" id="tags" '+(state.labels?'checked':'')+'>显示玩家昵称</label><label class="inline"><input type="checkbox" id="soloToggle" '+(state.solo?'checked':'')+'>单人模式</label></div>'+
   '<label class="inline"><input type="checkbox" id="artToggle" '+(state.showArt?'checked':'')+'>显示涂鸦</label>'+
   '<div class="actions"><button class="secondary" id="home">'+icon('refresh')+'回到校门</button><button class="secondary" data-do="full">'+icon('expand')+'全屏</button></div>'+
   '<details><summary>操作说明</summary><div id="controlHelp">'+guide()+'</div></details>'+
   '<button class="primary" data-do="close">返回校园</button>');
  for(const btn of document.querySelectorAll('[data-quality]'))btn.onclick=()=>{
   changeQuality(+btn.dataset.quality);for(const el of document.querySelectorAll('[data-quality]'))el.setAttribute('aria-pressed',el===btn);
  };
  $('sense').oninput=e=>{state.sensitivity=+e.target.value/100;save()};
  $('tags').onchange=e=>{state.labels=e.target.checked;save()};
  $('artToggle').onchange=e=>{state.showArt=e.target.checked;save();showArt(state.showArt)};
  $('soloToggle').onchange=e=>{state.solo=e.target.checked;save();net.solo(state.solo)};
  $('home').onclick=()=>{reset();close()};
 }
 actions.set('camera',take);actions.set('menu',menu);actions.set('peers',peers);
 actions.set('feedback',()=>feedback(account,pose));
 actions.set('full',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{toast('此浏览器暂不支持全屏')}});

}