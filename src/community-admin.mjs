import {$,esc,api,toast,submit,open,close} from './ui.mjs';
import {mountArtwork} from './admin-art.mjs';

export function mountCommunity(tab,signOut){
 if(tab==='art')return mountArtwork(signOut);
 let serial=0,before=0;
 const name='公屏消息';
 $('workspace').innerHTML='<section id="historyList" aria-live="polite"></section><button hidden id="olderRecords" class="secondary">查看更多</button>';
 const list=$('historyList'),more=$('olderRecords');
 function record(r){
  const row=document.createElement('article');
  const label='公屏',author=r.name,content=r.message;
  const stamp=new Date(r.created).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
  row.innerHTML='<div class="recordDetail"><div class="recordMeta"><b>'+esc(author)+'</b><small>'+label+' #'+r.id+'</small><small>'+esc(stamp)+'</small></div>'+
   '<small class="recordOwner">'+(r.uid.startsWith('v:')?'访客':'账号')+' · '+esc(r.uid)+'</small>'+
   (content?'<p dir="auto" class="recordText">'+esc(content)+'</p>':'')+
   '</div><button class="dangerSoft" data-remove>删除</button>';
  row.querySelector('[data-remove]').onclick=()=>{
   open('删除'+name+' #'+r.id,'<p>确认删除「'+esc(author)+'」的这条'+name+'？删除后无法恢复。</p><div id="error" class="err"></div><div class="actions"><button class="secondary" data-do="close">取消</button><button class="danger" id="confirmDelete">确认删除</button></div>');
   $('confirmDelete').onclick=()=>submit($('confirmDelete'),async()=>{
    await api('admin/'+tab+'/'+r.id,null,'DELETE');close();row.remove();toast('已删除');
    if(list.isConnected&&!list.children.length)await load();
   });
  };
  return row;
 }
 async function load(append=false){
  const id=++serial;more.hidden=true;
  if(!append)list.innerHTML='<div class="panelNote">正在读取…</div>';
  try{
   const r=await api('admin/'+tab+(append?'?before='+before:''));
   if(id!==serial)return;
   if(!append)list.replaceChildren();
   for(const item of r.items)list.append(record(item));
   if(!list.children.length)list.innerHTML='<div class="empty"><h3>暂无'+name+'</h3></div>';
   before=r.items.at(-1)?.id;more.hidden=!r.more;
  }catch(e){
   if(id!==serial)return;
   if([401,403].includes(e.status))return signOut();
   list.textContent=e.message;
  }
 }
 $('refresh').onclick=()=>load();more.onclick=()=>load(true);load();
 return ()=>{serial++};
}
