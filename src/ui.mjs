import {icon,drawIcons} from './icons.mjs';
export const $=id=>document.getElementById(id), q=s=>document.querySelector(s);
export const actions=new Map();
export const panel=$('panel');
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let toastID;
export function toast(s,delay=2900){
 clearTimeout(toastID);$('toast').hidden=false;$('toast').textContent=s;
 toastID=setTimeout(()=>$('toast').hidden=true,delay);
}
export function close(){if(panel.open)panel.close()}
export function open(title,content,variant=''){
 if(document.pointerLockElement)document.exitPointerLock();
 document.dispatchEvent(new CustomEvent('gamepause'));
 panel.className=variant;$('title').textContent=title;
 $('content').innerHTML=content;panel.scrollTop=0;
 if(!panel.open)panel.showModal();
}
export function initUI(){
 watchRelease();
 drawIcons();actions.set('close',close);
 document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-do]');if(btn&&!btn.disabled)actions.get(btn.dataset.do)?.(btn);
 });
 const editing=()=>panel.querySelector('#accountForm,#feedback,#noticeForm,#posterForm');
 panel.addEventListener('cancel',e=>{if(editing())e.preventDefault()});
 panel.addEventListener('click',e=>{
  if(editing())return;
  if(e.target!==panel)return;
  const b=panel.getBoundingClientRect();
  if(e.clientX<b.left||e.clientY<b.top||e.clientX>b.right||e.clientY>b.bottom)close();
 });
 panel.addEventListener('close',()=>{if(panel.open)return;$('content').replaceChildren();document.dispatchEvent(new CustomEvent('gameclose'))});
}
export async function api(path,data,method){
 const multi=data instanceof FormData;
 const response=await fetch('/api/'+path,{method:method||(data?'POST':'GET'),credentials:'same-origin',cache:'no-store',headers:data&&!multi?{'Content-Type':'application/json'}:{},body:data?(multi?data:JSON.stringify(data)):undefined});
 let result;try{result=await response.json()}catch{}
 if(!response.ok||!result){const err=new Error(result?.error||'连接校园服务失败，请稍后重试');err.status=response.status;throw err}
 return result;
}
export async function submit(btn,fn,err=$('error')){
 if(btn.disabled)return;btn.disabled=true;const label=btn.textContent;btn.textContent='请稍候…';if(err)err.textContent='';
 try{await fn()}catch(e){const msg=e.message==='Failed to fetch'?'网络连接中断，请重试':e.message;
  if(err)err.textContent=msg;else toast(msg,4800)
 }finally{if(btn.isConnected){btn.disabled=false;btn.textContent=label}}
}
const hex=u=>Array.from(new Uint8Array(u),x=>x.toString(16).padStart(2,'0')).join('');
export async function passwordProof(name,password){
 const {salt,iterations}=await api('salt',{name});
 if(iterations!==600000||!/^[a-f0-9]{64}$/.test(salt))throw new Error('账号服务版本不兼容，请刷新');
 if(!crypto.subtle)throw new Error('登录需要在 HTTPS 下打开网站');
 const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
 const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:Uint8Array.from(salt.match(/../g),h=>parseInt(h,16)),iterations},material,256);
 return hex(bits);
}
export function accounts(changed){
 let user=null,guest='';
 const set=u=>{
  user=u;const label=user?.name||'登录 / 注册';
  $('username').textContent=label;$('login').title=user?'我的账号 · '+user.name:(guest?guest+' · ':'')+'登录或注册';
  $('adminName').textContent=label;
  changed?.(user);
 };
 const refresh=async()=>{const s=await api('session');guest=s.guest||guest;set(s.user);document.dispatchEvent(new CustomEvent('noticecheck',{detail:s.noticeStamp}));return s.user};
 // The signal contains no account data. Each tab must check the HttpOnly session for itself.
 let channel;
 try{
  channel=new BroadcastChannel('ht-account');
  channel.onmessage=()=>refresh().catch(()=>{});
 }catch{}
 function changedHere(u){set(u);channel?.postMessage('refresh')}
 function auth(register=false,after=null){
  open(register?'创建账号':'欢迎回来',
   '<div class="segments"><button id="signIn" aria-pressed="'+!register+'">登录</button><button id="signUp" aria-pressed="'+register+'">注册</button></div>'+
   '<form id="accountForm"><label>昵称<input id="handle" name="username" autocomplete="username" placeholder="2 至 16 个汉字、字母、数字或下划线" required maxlength="16" minlength="2"></label>'+
   '<label>密码<input type="password" id="secret" name="password" autocomplete="'+(register?'new-password':'current-password')+'" placeholder="至少 10 个字符" required minlength="10" maxlength="128"></label>'+
   (register?'<label>确认密码<input type="password" name="confirm" id="again" autocomplete="new-password" placeholder="再次输入密码" required minlength="10" maxlength="128"></label>':'')+
   '<div class="err" id="error" role="alert"></div><button class="primary" id="sendAuth">'+(register?'注册并登录':'登录')+'</button></form>');
  $('signUp').onclick=()=>{if(!register)auth(true,after)};
  $('signIn').onclick=()=>{if(register)auth(false,after)};
  $('accountForm').onsubmit=e=>{
   e.preventDefault();
   const btn=$('sendAuth'),name=$('handle').value.trim(),pass=$('secret').value,repeat=$('again')?.value;
   submit(btn,async()=>{
    if(register&&pass!==repeat)throw Error('两次输入的密码不同');
    if(register&&name.toLowerCase()===pass.toLowerCase())throw Error('请勿将昵称用作密码');
    const proof=await passwordProof(name,pass);
    const result=await api(register?'register':'login',{name,proof});
    changedHere(result.user);close();toast('你好，'+result.user.name);
    if(after)setTimeout(after,110);
   });
  };
 }
 function account(){
  if(!user)return auth();
  open('我的账号','<div class="group"><div class="avatar">'+esc(Array.from(user.name)[0])+'</div><div><h3>'+esc(user.name)+'</h3><small>'+(user.admin?'校园站长':'已登录')+'</small></div></div>'+
   (user.admin?'<a class="primary" href="/admin/">站长后台 '+icon('arrow')+'</a>':'')+
   '<div id="error" class="err"></div><button class="secondary" id="logout">退出登录</button>');
  $('logout').onclick=()=>submit($('logout'),async()=>{await api('logout',{});changedHere(null);close();toast('已退出账号')});
 }
 actions.set('account',account);
 return {get user(){return user},account,auth,refresh,set,changedHere};
}
export async function compress(file){
 if(!(file instanceof Blob)||!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('请使用 JPG、PNG 或 WebP 图片');
 if(file.size>12*1024*1024)throw Error('请选择小于 12 MB 的图片');
 let photo;try{photo=await createImageBitmap(file,{imageOrientation:'from-image'})}catch{throw Error('图片读取失败，请换一张')}
 try{
  if(!photo.width||!photo.height||photo.width*photo.height>46000000)throw Error('图片分辨率过高');
  const can=document.createElement('canvas');
  for(const [limit,quality]of [[1600,.85],[1440,.76],[1200,.68],[980,.6],[720,.52]]){
   const f=Math.min(1,limit/Math.max(photo.width,photo.height));
   can.width=Math.max(1,Math.round(photo.width*f));can.height=Math.max(1,Math.round(photo.height*f));
   const c=can.getContext('2d',{alpha:false});c.fillStyle='#fff';c.fillRect(0,0,can.width,can.height);
   c.imageSmoothingQuality='high';c.drawImage(photo,0,0,can.width,can.height);
   const image=await new Promise(resolve=>can.toBlob(resolve,'image/jpeg',quality));
   if(image&&image.size<=512*1024)return image;
  }throw Error('图片过大，请选择另一张');
 }finally{photo.close()}
}
export function feedback(account,pose,picture=null){
 let image=null,preview=null,revision=0;
 open('向站长提建议',
  '<form id="feedback"><div class="segments" id="types">'+['建模','玩法','其他'].map((t,i)=>'<button type="button" data-cat="'+t+'" aria-pressed="'+(i===0)+'">'+t+(i<2?'建议':'')+'</button>').join('')+'</div>'+
  '<label>描述问题或建议<textarea id="message" required minlength="2" maxlength="1200" placeholder="例如，未名池边的石桥还可以怎么改？"></textarea></label>'+
  '<div><label class="upload" id="uploadLabel" for="upload">'+icon('image')+'添加图片 · 可选</label><input type="file" accept="image/jpeg,image/png,image/webp" hidden id="upload"><div id="attached" hidden><img alt="上传预览" id="preview"><div class="split"><small id="imgSize"></small><button type="button" id="removePhoto" class="ghostlink">移除图片</button></div></div></div>'+
  '<label class="inline"><input type="checkbox" id="withPose" checked>附上当前游戏机位</label>'+
  '<p>只向站长展示。支持一张 JPG、PNG 或 WebP，原图上限 12 MB，将缩小并去除原始元数据。请勿上传个人信息或未经允许的可辨认人像。</p>'+
  '<div id="error" class="err" role="alert"></div><button id="sendTicket" class="primary">提交反馈</button></form>');
 const clear=()=>{if(preview)URL.revokeObjectURL(preview);preview=null;image=null;revision++};
 panel.addEventListener('close',clear,{once:true});
 $('types').onclick=e=>{const k=e.target.closest('[data-cat]');if(k)for(const b of $('types').children)b.setAttribute('aria-pressed',b===k)};
 const remove=()=>{clear();$('attached').hidden=true;$('uploadLabel').hidden=false;$('upload').value='';$('sendTicket').disabled=false};
 $('removePhoto').onclick=remove;
 async function choose(file){
  if(!file)return;
  clear();const seq=revision;
  const button=$('sendTicket'),error=$('error');
  button.disabled=true;error.textContent='';$('uploadLabel').textContent='正在处理图片…';
  try{
   const b=await compress(file);if(seq!==revision)return;image=b;
   preview=URL.createObjectURL(b);$('preview').src=preview;$('imgSize').textContent=Math.ceil(b.size/1024)+' KB · 已去除原图元数据';
   $('attached').hidden=false;$('uploadLabel').hidden=true;
  }catch(e){if(seq===revision){error.textContent=e.message;remove()}}
  finally{if(button.isConnected){button.disabled=false;$('uploadLabel').innerHTML=icon('image')+' 添加图片 · 可选'}}
 }
 $('upload').onchange=()=>choose($('upload').files[0]);if(picture)choose(picture);
 $('feedback').onsubmit=e=>{
  e.preventDefault();const btn=$('sendTicket');const form=new FormData();
  form.append('category',q('#types [aria-pressed="true"]').dataset.cat);form.append('message',$('message').value.trim());
  if($('withPose').checked)form.append('pose',JSON.stringify(pose()));
  if(image)form.append('image',image,'campus.jpg');
  submit(btn,async()=>{
   const rec=await api('feedback',form);
   close();toast('已交给站长 · 建议 #'+rec.id,3700);
  });
 };
}
const current=document.querySelector('meta[name="campus-release"]')?.content;
let reloading=false;
export function checkRelease(next){
 if(reloading||!current||!next||next===current||!/^[a-f0-9]{20}$/.test(next))return;
 const url=new URL(location.href);
 if(url.searchParams.get('update')===next)return;
 try{
  const prior=Number(sessionStorage.getItem('campus-auto-update'));
  if(prior&&Date.now()-prior<12000)return;
  sessionStorage.setItem('campus-auto-update',String(Date.now()));
 }catch{}
 reloading=true;url.searchParams.set('update',next);
 location.replace(url.href);
}
function watchRelease(){
 if(!current)return;
 const u=new URL(location.href);
 if(u.searchParams.get('update')===current){
  u.searchParams.delete('update');history.replaceState(history.state,'',u.href);
 }
 let busy=false;
 async function probe(){
  if(document.hidden||busy||reloading)return;
  busy=true;
  try{
   const r=await fetch('/api/health',{cache:'no-store',signal:AbortSignal.timeout(7000)});
   if(r.ok)checkRelease((await r.json()).release);
  }catch{}finally{busy=false}
 }
 setInterval(probe,45000+Math.floor(Math.random()*5000));
 document.addEventListener('visibilitychange',probe);
 window.addEventListener('online',probe);
 window.addEventListener('pageshow',e=>{if(e.persisted)probe()});
}
