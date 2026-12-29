import {artworkOwner} from './admin-art.mjs';
import {mountCommunity} from './community-admin.mjs';
import {mountReports} from './reports.mjs';
import {manageNotices} from './notices.mjs';
import {$,esc,actions,open,close,accounts,api,toast,submit} from './ui.mjs';
import {icon} from './icons.mjs';

export function dashboard(){
 document.title='站长后台 · 桂林十八中';
 $('play').hidden=true;$('admin').hidden=false;
 const params=new URLSearchParams(location.hash.slice(1));let code=params.get('claim');
 if(code)history.replaceState(null,'',location.pathname);
 const desk=$('desk'),account=accounts(()=>render());
 const statuses=['待查看','处理中','已完成'];
 let filter='',kind='',before=0,serial=0,dispose=()=>{};
 const empty=(title,detail,button='')=>{desk.innerHTML='<div class="empty"><div class="badge">'+icon('lock')+'</div><h2>'+title+'</h2><p class="muted">'+detail+'</p>'+button+'<div id="deskErr" class="err" role="alert"></div></div>'};
 function render(){
  const u=account.user;serial++;dispose();dispose=()=>{};
  artworkOwner(u?.admin?u.id:null);
  if(!u){
   empty(code?'绑定站长账号':'站长后台',code?'先登录或创建你本人的账号。确认昵称后再开通，开通凭据仅可使用一次。':'请登录已经绑定的站长账号。','<button class="primary" data-do="account">登录 / 注册</button>');return;
  }
  if(!u.admin){
   if(!code){empty('仅站长可访问','当前登录为「'+esc(u.name)+'」。如果你是站长，请使用已绑定的账号。','<button data-do="account" class="secondary">管理账号</button>');return}
   empty('确认绑定「'+esc(u.name)+'」','确认后，这个账号可以查看所有反馈和图片、标记处理状态及删除建议。只有一个账号可以开通。','<button id="claim" class="primary">确认成为站长</button><button data-do="account" class="secondary">更换账号</button>');
   $('claim').onclick=()=>submit($('claim'),async()=>{
    const s=await api('admin/claim',{code});code=null;account.changedHere(s.user);toast('站长权限已开通');
   },$('deskErr'));return;
  }
  code=null;
  const route=location.hash.slice(1),tab=['users','stats','art','chat'].includes(route)?route:'feedback';
  const groups=[['feedback','pen','校友反馈'],['users','users','用户管理'],['stats','graph','访问统计'],['art','brush','涂鸦'],['chat','chat','公屏聊天']];
  desk.innerHTML='<header class="deskHeader"><h1>站长后台</h1><div class="group boardManage"><button id="manageNotices" class="pill">'+icon('bell')+'公告管理</button><button id="refresh" class="pill">'+icon('refresh')+'刷新</button></div></header>'+
   '<nav class="deskTabs" aria-label="后台栏目">'+groups.map(([id,glyph,name])=>'<a href="#'+id+'" '+(tab===id?'aria-current="page"':'')+'>'+icon(glyph)+name+'</a>').join('')+'</nav><div id="workspace"></div>';
  $('manageNotices').onclick=manageNotices;
  if(tab==='art'||tab==='chat'){dispose=mountCommunity(tab,()=>account.set(null));return}
  if(tab!=='feedback'){
   dispose=mountReports(tab,()=>account.set(null));
   return;
  }
  $('workspace').innerHTML=
  '<section class="stats" id="stats"></section><div class="filters"><select id="statusFilter" aria-label="按状态筛选"><option value="">全部状态</option>'+statuses.map(s=>'<option>'+s+'</option>').join('')+'</select>'+
  '<select id="categoryFilter" aria-label="按分类筛选"><option value="">所有类型</option><option>建模</option><option>玩法</option><option>其他</option></select><small>仅站长可见 · 按提交时间倒序</small></div><section id="inbox" aria-live="polite"></section><button id="more" hidden class="secondary">查看更多</button>';
  $('statusFilter').value=filter;$('categoryFilter').value=kind;
  $('refresh').onclick=()=>load();
  $('statusFilter').onchange=e=>{filter=e.target.value;load()};
  $('categoryFilter').onchange=e=>{kind=e.target.value;load()};
  $('more').onclick=()=>load(true);load();
 }
 async function load(more=false){
  const id=++serial,params=new URLSearchParams({status:filter,category:kind});
  if(more)params.set('before',String(before));
  $('more').hidden=true;
  if(!more)$('inbox').innerHTML='<div class="panelNote">正在读取…</div>';
  try{
   const data=await api('admin/feedback?'+params);if(id!==serial)return;
   $('stats').innerHTML=statuses.map(s=>'<span>'+s+'<b>'+(data.counts.find(c=>c.status===s)?.count||0)+'</b></span>').join('');
   if(!more)$('inbox').replaceChildren();
   for(const t of data.items){
    const row=document.createElement('article');row.className='ticket';
    const url='/api/admin/feedback/'+t.id;
    const photo=t.bytes?'<a target="_blank" href="'+url+'/image" rel="noreferrer"><img loading="lazy" alt="反馈图片" src="'+url+'/image"></a>':'';
    const pose=t.pose?'<a target="_blank" rel="noopener" href="/#location='+encodeURIComponent(t.pose)+'">'+icon('pin')+' 回到反馈机位 ↗</a>':'';
    row.innerHTML='<div class="split"><div class="group"><b>#'+t.id+'　'+esc(t.category)+'</b><span class="stamp '+(t.status==='待查看'?'new':'')+'">'+esc(t.status)+'</span></div><small>'+esc(t.author)+(t.guest?'（免登录）':'')+' · '+esc(new Date(t.created).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}))+'</small></div>'+
      '<p>'+esc(t.message)+'</p>'+photo+pose+'<div class="actions">'+statuses.filter(s=>s!==t.status).map(s=>'<button class="secondary" data-status="'+s+'">标为'+s+'</button>').join('')+'<button class="dangerSoft" data-remove>删除</button></div>';
    row.onclick=e=>{
     const btn=e.target.closest('button');if(!btn)return;
     if(btn.dataset.status)submit(btn,async()=>{await api('admin/feedback/'+t.id,{status:btn.dataset.status},'PATCH');await load();toast('状态已更新')});
     if(btn.hasAttribute('data-remove')){
      open('删除反馈 #'+t.id,'<p>将永久移除此条反馈及所附图片，删除后无法恢复。</p><div id="error" class="err"></div><div class="actions"><button class="secondary" data-do="close">取消</button><button class="danger" id="confirmDelete">确认删除</button></div>');
      $('confirmDelete').onclick=()=>submit($('confirmDelete'),async()=>{await api('admin/feedback/'+t.id,null,'DELETE');close();await load();toast('已删除')});
     }
    };
    $('inbox').append(row);
   }
   if(!data.items.length&&!more)$('inbox').innerHTML='<div class="empty"><h3>暂无反馈</h3><p>符合筛选条件的建议会显示在这里。</p></div>';
   before=data.items.at(-1)?.id||0;$('more').hidden=!data.more;
  }catch(e){if(id!==serial)return;if(e.status===401||e.status===403){account.set(null);return}toast(e.message);$('inbox').innerHTML='<p class="err">加载失败，请点击刷新</p>'}
 }
 account.refresh().catch(e=>empty('暂时无法访问',esc(e.message),'<button data-do="refreshDesk" class="secondary">重试</button>'));
 actions.set('refreshDesk',()=>location.reload());
 window.addEventListener('hashchange',()=>{if(account.user?.admin)render()});
 window.addEventListener('pageshow',e=>{if(e.persisted)account.refresh().catch(()=>account.set(null))});
}