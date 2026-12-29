import {$,actions,api,open,toast} from './ui.mjs';
import {icon} from './icons.mjs';

const clock=new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
export function chatRoom(net){
 const hud=$('hud'),feed=document.createElement('div'),deleted=new Set();
 feed.id='liveChat';feed.setAttribute('aria-live','polite');hud.append(feed);
 let draft='',last=0,opened=null;
 function receive(m,live=true){
  if(m.removed){
   deleted.add(m.id);$('bubble-'+m.id)?.remove();$('line-'+m.id)?.remove();
   if($('chatLog'))$('chatLog').classList.toggle('noChat',!$('chatLog').childElementCount);
   return;
  }
  if(deleted.has(m.id))return;
  const fresh=m.id>last;
  last=Math.max(last,m.id);
  const log=$('chatLog');
  if(log){
   if($('line-'+m.id))return;
   const nearEnd=log.scrollHeight-log.scrollTop-log.clientHeight<70;
   const line=document.createElement('article');
   line.id='line-'+m.id;line.dataset.id=m.id;
   const who=document.createElement('b'),time=document.createElement('time'),body=document.createElement('p');
   who.textContent=m.name;time.textContent=clock.format(m.created);time.title=new Date(m.created).toLocaleString('zh-CN');
   body.textContent=m.message;body.dir='auto';line.append(who,time,body);
   const next=Array.from(log.children).reverse().find(x=>Number(x.dataset.id)<m.id);
   if(next)next.after(line);else log.prepend(line);
   log.classList.remove('noChat');
   if(live&&nearEnd)log.scrollTop=log.scrollHeight;
  }else if(live&&fresh&&!$('bubble-'+m.id)){
   const row=document.createElement('button');row.id='bubble-'+m.id;row.dataset.do='chat';
   const name=document.createElement('b');name.textContent=m.name+'  ';
   row.append(name,document.createTextNode(m.message));feed.append(row);
   if(feed.children.length>3)feed.firstElementChild.remove();
   setTimeout(()=>row.remove(),7100);
  }
 }
 async function load(older=false){
  const log=$('chatLog'),earlier=$('chatOlder');
  if(!log||earlier.disabled)return;
  earlier.disabled=true;const first=log.firstElementChild?.dataset.id;
  try{
   const r=await api('chat'+(older&&first?'?before='+first:''));
   if(!log.isConnected)return;
   const delta=log.scrollHeight-log.scrollTop;
   for(const m of r.items)receive(m,false);
   if(!first||older)earlier.hidden=!r.more;
   if(!first||delta-log.clientHeight<70&&!older){
    log.scrollTop=log.scrollHeight;
    requestAnimationFrame(()=>{if(log.isConnected)log.scrollTop=log.scrollHeight});
   }else if(older)log.scrollTop=log.scrollHeight-delta;
  }catch(e){if(log.isConnected)toast(e.message)}
  finally{earlier.disabled=false}
 }
 function show(){
  feed.replaceChildren();
  open('公屏聊天','<button class="ghostlink" hidden id="chatOlder">查看更早消息</button>'+
   '<div id="chatLog" class="noChat" role="log" aria-live="polite"></div>'+
   '<form id="chatForm"><textarea id="chatInput" aria-label="公屏消息" rows="1" placeholder="发到公屏…"></textarea>'+
   '<button class="primary" aria-label="发送">'+icon('send')+'发送</button></form>','chatPanel');
  const input=$('chatInput'),form=$('chatForm'),log=$('chatLog');
  opened=log;input.value=draft;
  $('chatOlder').onclick=()=>load(true);
  input.oninput=()=>{draft=input.value;input.style.height='auto';input.style.height=Math.min(116,input.scrollHeight+2)+'px'};
  input.onkeydown=e=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();form.requestSubmit()}
  };
  form.onsubmit=async e=>{
   e.preventDefault();const message=input.value;
   if(!message.trim())return;
   input.value='';input.oninput();input.focus();
   try{
    const r=await api('chat',{message});receive(r.item);
    if(log.isConnected)log.scrollTop=log.scrollHeight;
   }catch(e){
    draft=message+(draft?'\n'+draft:'');
    if($('chatInput')){$('chatInput').value=draft;$('chatInput').oninput()}
    toast(e.message);
   }
  };
  input.focus();load();
 }
 actions.set('chat',show);
 document.addEventListener('chatmessage',e=>receive(e.detail));
 document.addEventListener('artsync',()=>{if(opened?.isConnected)load()});
 setInterval(()=>{if(!document.hidden&&!net.me&&opened?.isConnected)load()},3500);
}
