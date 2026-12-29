import {renderNotice,plainTitle,bindFormat} from './notice-format.mjs';
import {$,api,actions,open,close,panel,esc,submit,toast} from './ui.mjs';
import {icon} from './icons.mjs';
const when=n=>new Date(n).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const stampKey='ht-notice-seen-v1';
function article(n,editing,fresh=false){
 return '<article class="noticeItem"><div class="noticeStamp">'+(fresh?'<b>未读</b>':'')+'<time>'+when(n.updated)+'</time>'+(n.updated>n.created?' · 已更新':'')+'</div><h3>'+esc(plainTitle(n.title))+'</h3>'+renderNotice(n.content,n.title)+
  (editing?'<div class="actions"><button class="secondary" data-edit="'+n.id+'">编辑</button><button class="dangerSoft" data-delete="'+n.id+'">删除</button></div>':'')+'</article>';
}
const empty='<div class="boardEmpty">'+icon('bell')+'<b>暂无公告</b></div>';
export function campusBoard(){
 let seen=0,newest=0,pending=false,timer;
 try{seen=Number(localStorage.getItem(stampKey))||0}catch{}
 const badge=()=>{$('noticeDot').hidden=newest<=seen;$('noticeBell').title=newest>seen?'有未读公告':'校园公告'};
 const busy=()=>panel.open||document.hidden||!$('loading').hidden;
 function check(){
  clearTimeout(timer);badge();
  if(newest<=seen||pending||panel.open||document.hidden)return;
  if(!$('loading').hidden){timer=setTimeout(check,170);return}
  if(document.pointerLockElement)document.exitPointerLock();
  show(true);
 }
 async function show(automatic){
  if(pending)return;
  pending=true;
  try{
   const data=await api('notices');newest=data.stamp;badge();
   if(busy()||(automatic&&newest<=seen))return;
   const items=automatic?data.items.filter(n=>n.updated>seen):data.items;
   if(automatic&&!items.length)return;
   open('校园公告','<section class="boardList">'+(items.map(n=>article(n,false,n.updated>seen)).join('')||empty)+'</section>'+
     (automatic?'<button id="readNotices" class="primary" data-do="close">知道了</button>':''),'noticeBoard');
   seen=Math.max(seen,newest);try{localStorage.setItem(stampKey,String(seen))}catch{}
   badge();
  }catch(e){if(!automatic)toast(e.message)}
  finally{pending=false}
 }
 actions.set('notices',()=>show(false));
 document.addEventListener('gameclose',()=>{timer=setTimeout(check,150)});
 document.addEventListener('visibilitychange',check);
 window.addEventListener('storage',e=>{if(e.key===stampKey){seen=Number(e.newValue)||0;badge()}});
 return stamp=>{if(!Number.isFinite(stamp))return;newest=stamp;check()};
}
export async function manageNotices(){
 const name='公告管理';
 open(name,'<div id="loadingBoard" class="panelNote">正在读取公告…</div>','noticeBoard');
 const marker=$('loadingBoard');
 try{
  const data=await api('notices');if(!marker.isConnected||!panel.open)return;
  open(name,'<button class="primary" id="addNotice">'+icon('pen')+' 发布公告</button><section class="boardList" id="managed">'+(data.items.map(n=>article(n,true)).join('')||empty)+'</section>','noticeBoard');
  $('addNotice').onclick=()=>compose();
  $('managed').onclick=e=>{
   const btn=e.target.closest('button');if(!btn)return;
   const id=Number(btn.dataset.edit||btn.dataset.delete),n=data.items.find(v=>v.id===id);if(!n)return;
   if(btn.dataset.edit)return compose(n);
   open('删除公告','<p>确认删除「'+esc(n.title)+'」吗？</p><div class="err" id="error"></div><div class="actions"><button class="secondary" id="cancelDelete">取消</button><button class="danger" id="deleteNotice">确认删除</button></div>');
   $('cancelDelete').onclick=manageNotices;
   $('deleteNotice').onclick=()=>submit($('deleteNotice'),async()=>{await api('admin/notices/'+id,null,'DELETE');manageNotices()});
  };
 }catch(e){if(marker.isConnected)marker.textContent=e.message}
}
function compose(n){
 const controls=[['heading','小标题','小标题'],['bold','加粗','<strong>B</strong>'],['italic','斜体','<em>I</em>'],['bullet','项目列表','• 列表'],['number','编号列表','1. 编号'],['quote','引用','引用'],['rule','分隔线','—']];
 const buttons=controls.map(([id,name,html])=>'<button type="button" data-fmt="'+id+'" aria-label="'+name+'" title="'+name+'">'+html+'</button>').join('');
 open(n?'编辑公告':'发布公告','<form id="noticeForm">'+
  '<div id="noticeEdit" class="stack"><label>标题<input id="noticeTitle" required maxlength="60" placeholder="公告标题"></label>'+
  '<div class="noticeField"><div class="split"><label for="noticeBody">正文</label><small id="noticeCount"></small></div>'+
  '<div class="formatBox"><div id="formatBar" role="group" aria-label="正文格式">'+buttons+'</div>'+
  '<textarea id="noticeBody" maxlength="1800" rows="9" required placeholder="输入内容或粘贴 Markdown，选中文字设置格式"></textarea></div></div></div>'+
  '<section id="noticePreview" hidden aria-label="公告预览"></section>'+
  '<div class="err" id="error" role="alert"></div><div class="actions noticeBtns"><button type="button" id="previewNotice" class="secondary">预览</button><button type="submit" class="primary" id="saveNotice">'+(n?'更新并通知':'发布公告')+'</button></div></form>','noticeBoard');
 const form=$('noticeForm'),title=$('noticeTitle'),body=$('noticeBody'),preview=$('noticePreview'),toggle=$('previewNotice');
 title.value=n?.title||'';body.value=n?.content||'';title.focus();
 bindFormat(form);
 const draft=()=>({title:plainTitle(title.value),content:body.value.trim()});
 toggle.onclick=()=>{
  const show=preview.hidden;
  if(show){
   const post=draft();
   preview.innerHTML=article({title:post.title||'公告标题',content:post.content||'正文预览',updated:Date.now()},false);
  }
  preview.scrollTop=0;
  preview.hidden=!show;$('noticeEdit').hidden=show;
  title.readOnly=body.readOnly=show;
  toggle.textContent=show?'继续编辑':'预览';
  panel.scrollTop=0;
  if(!show)body.focus({preventScroll:true});
 };

 form.onsubmit=e=>{
  e.preventDefault();
  const data=draft();
  if(!data.title||!data.content){
   if(!preview.hidden)toggle.click();
   $('error').textContent='请填写公告标题和正文';(!data.title?title:body).focus();return;
  }
  submit($('saveNotice'),async()=>{await api(n?'admin/notices/'+n.id:'admin/notices',data,n?'PATCH':'POST');manageNotices()});
 };
}
