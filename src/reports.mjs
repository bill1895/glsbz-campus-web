import {$,api,esc,toast} from './ui.mjs';
import {icon} from './icons.mjs';

const dateFmt=new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const time=ms=>ms==null?'未记录':dateFmt.format(ms).replaceAll('/','-');
const short=ms=>{const d=new Date(ms+28800000);return (d.getUTCMonth()+1)+'/'+d.getUTCDate()};
const number=n=>n.toLocaleString('zh-CN');
function duration(ms){
 const s=Math.max(0,Math.floor(ms/1000)),m=Math.floor(s/60),h=Math.floor(m/60);
 return h?h+' 小时 '+(m%60)+' 分':m?m+' 分 '+s%60+' 秒':s+' 秒';
}
const card=(label,n,note,live=false)=>'<div class="metric"><div>'+(live?'<i class="liveDot"></i>':'')+label+'</div><strong>'+number(n)+'</strong>'+(note?'<small>'+note+'</small>':'')+'</div>';
const updated=now=>'更新于 '+time(now).slice(-5)+'　·　北京时间';
const loading='<div class="waiting" role="status">正在读取…</div>';
export function mountReports(tab,expired){
 const el=$('workspace'),isUsers=tab==='users';
 let alive=true,serial=0,timer,searchTimer,page=1,days=7,selected=null,busy=false;
 el.innerHTML='<section id="metrics" class="metrics '+(isUsers?'memberStats':'trafficStats')+'" aria-label="概览">'+loading+'</section>'+
  (isUsers?
   '<section class="reportBox"><div class="reportHead"><h2>注册账号<span id="matches"></span></h2><div class="peopleFilters"><label class="nameQuery">'+icon('search')+'<input id="userQuery" type="search" autocomplete="off" maxlength="32" placeholder="搜索昵称" aria-label="搜索昵称"></label>'+
   '<select id="userOrder" aria-label="用户排序"><option value="seen">最近在线</option><option value="created">最新注册</option><option value="duration">在线时长</option><option value="online">在线优先</option></select></div></div>'+
   '<div id="memberRows" aria-live="polite"></div><div class="pager" id="paging"></div></section>':
   '<section class="reportBox chartBox"><div class="reportHead"><h2>每日访客</h2><div class="ranges" role="group" aria-label="日期范围">'+[7,30,90].map(n=>'<button data-days="'+n+'" aria-pressed="'+(days===n)+'">近 '+n+' 天</button>').join('')+'</div></div>'+
   '<div id="chart"></div></section>')+
  '<div class="reportFoot"><span id="since"></span><span id="updated"></span></div>';
 function drawUsers(data){
  page=data.page;
  $('metrics').innerHTML=card('注册账号',data.total)+card('今日注册',data.today)+card('当前在线账号',data.online,'',true);
  $('matches').textContent=$('userQuery').value.trim()?' · '+number(data.matched)+' 个匹配':'';
  const row=u=>'<tr><td><div class="identity"><span class="monogram" aria-hidden="true">'+esc([...u.name][0])+'</span><div><b>'+esc(u.name)+'</b>'+(u.admin?'<em class="ownerFlag">站长</em>':'')+'</div></div></td>'+
   '<td class="userStatus"><span class="'+(u.online?'isHere':'isAway')+'">'+(u.online?'在线':'离线')+'</span></td>'+
   '<td data-name="注册时间">'+time(u.created)+'</td><td data-name="最近在线">'+time(u.lastOnline)+'</td><td data-name="累计在线">'+duration(u.duration)+'</td></tr>';
  $('memberRows').innerHTML=data.items.length?'<table class="memberTable"><thead><tr><th>昵称</th><th>状态</th><th>注册时间</th><th>最近在线</th><th>累计在线时长</th></tr></thead><tbody>'+data.items.map(row).join('')+'</tbody></table>':
   '<p class="waiting">'+(data.total?'未找到匹配的昵称':'暂无注册账号')+'</p>';
  $('paging').innerHTML='<span>共 '+number(data.matched)+' 个账号</span><div><button id="previous" '+(page<=1?'disabled':'')+'>上一页</button><span>'+page+' / '+data.pages+'</span><button id="next" '+(page>=data.pages?'disabled':'')+'>下一页</button></div>';
  for(const [id,delta] of [['previous',-1],['next',1]])$(id).onclick=()=>{page+=delta;load();el.querySelector('.reportHead').scrollIntoView({block:'start'})};
  $('since').textContent='自 '+time(data.since)+' 起统计校园前台活动。';
 }
 function drawStats(data){
  const x=data.trend;
  $('metrics').innerHTML=card('今日访客',data.today,'今日零点起')+card('累计访客',data.visitors,'跨日去重')+card('实时在线',data.online,'含单人模式',true)+card('历史在线峰值',data.peak,data.peakAt?time(data.peakAt):'暂无记录');
  const max=Math.max(4,...x.map(r=>r.visitors||0)),power=10**Math.floor(Math.log10(max/4));
  const top=Math.ceil(max/(4*power))*4*power;
  const axis=Array.from({length:5},(_,i)=>'<span class="gridTick" style="bottom:'+i*25+'%"><small>'+number(i*top/4)+'</small></span>').join('');
  const ticks=days===7?7:6;
  const labelSet=new Set(Array.from({length:ticks},(_,i)=>Math.round((days-1)*i/(ticks-1))));
  const label=r=>short(r.date)+(r.visitors===null?'　未统计':'　访客 '+number(r.visitors)+'　在线峰值 '+number(r.peak));
  const bars=x.map((r,i)=>{
   const today=i===x.length-1;
   return '<button type="button" class="colBar '+(r.visitors===null?'unknown':today?'currentDay':'')+'" data-i="'+i+'" aria-label="'+label(r)+'" title="'+label(r)+'">'+
    '<span class="barValue" style="height:'+(r.visitors*100/top)+'%"></span>'+
    (days===7&&r.visitors!=null?'<b style="bottom:'+(r.visitors*100/top)+'%">'+number(r.visitors)+'</b>':'')+
    (labelSet.has(i)?'<small>'+(today?'今天':short(r.date))+'</small>':'')+'</button>';
  }).join('');
  const focus=el.querySelector('#chart .colBar:focus')?.dataset.i;
  $('chart').innerHTML='<div class="chartTools"><span class="legend"><i></i>独立访客</span><span id="chartDetail"></span></div>'+
    '<div class="plot" role="group" aria-label="每日独立访客柱状图">'+axis+'<div class="columns">'+bars+'</div></div>';
  const list=Array.from(el.querySelectorAll('.colBar'));
  function select(i){
   selected=x[i].date;
   $('chartDetail').textContent=label(x[i]);
   list.forEach((b,j)=>{b.tabIndex=j===i?0:-1;b.setAttribute('aria-pressed',j===i?'true':'false')});
  }
  list.forEach((btn,i)=>{
   btn.onpointerenter=btn.onclick=btn.onfocus=()=>select(i);
   btn.onkeydown=e=>{
    const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:days-1}[e.key];
    if(next!=null){e.preventDefault();list[next]?.focus()}
   };
  });
  const index=x.findIndex(r=>r.date===selected);
  select(index<0?days-1:index);
  if(focus!=null)list[focus]?.focus({preventScroll:true});
  $('since').textContent='自 '+time(data.since)+' 起，进入校园后按浏览器去重。仅统计前台页面，灰色短线代表未统计。';
 }
 async function load(auto=false){
  if(!alive||!el.isConnected||(auto&&(document.hidden||busy||$('panel').open)))return;
  const id=++serial;busy=true;
  const query=isUsers?'users?'+new URLSearchParams({page,sort:$('userOrder').value,q:$('userQuery').value.trim()}):'stats?days='+days;
  try{
   const data=await api('admin/'+query);
   if(id!==serial||!alive||!el.isConnected)return;
   if(isUsers)drawUsers(data);else drawStats(data);
   $('updated').textContent=updated(data.now);
  }catch(e){
   if(id!==serial||!alive||!el.isConnected)return;
   if(e.status===401||e.status===403){expired();return}
   if(!auto)toast(e.message);
   $('updated').textContent='更新失败，请刷新重试';
   if($('metrics').querySelector('.waiting'))$('metrics').innerHTML='<div class="waiting">暂时无法读取</div>';
  }finally{if(id===serial)busy=false}
 }
 if(isUsers){
  $('userQuery').oninput=()=>{clearTimeout(searchTimer);serial++;page=1;searchTimer=setTimeout(()=>load(),240)};
  $('userOrder').onchange=()=>{clearTimeout(searchTimer);page=1;load()};
 }else for(const btn of el.querySelectorAll('[data-days]'))btn.onclick=()=>{
  const n=Number(btn.dataset.days);if(days===n)return;days=n;selected=null;
  for(const b of el.querySelectorAll('[data-days]'))b.setAttribute('aria-pressed',String(b===btn));
  load()
 };
 $('refresh').onclick=()=>{clearTimeout(searchTimer);load()};
 const resume=()=>{if(!document.hidden)load(true)};
 document.addEventListener('visibilitychange',resume);
 timer=setInterval(()=>load(true),isUsers?30000:15000);
 load();
 return ()=>{alive=false;serial++;clearTimeout(searchTimer);clearInterval(timer);document.removeEventListener('visibilitychange',resume)};
}