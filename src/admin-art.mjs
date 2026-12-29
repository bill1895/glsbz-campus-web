import {$,esc,api,open,close,panel,toast} from './ui.mjs';
import {icon} from './icons.mjs';
import {toolNames} from './art-print.mjs';
import {areas,defaults,locationLink,place} from './art-groups.mjs';
import {workReader,timeRange,timeOf} from './admin-art-data.mjs';
import {forgetShots} from './admin-shots.mjs';
import {previewDesk} from './admin-art-preview.mjs';

const pageSize=12;
const minutes=[2,5,10,20,30,60],gaps=[.25,.5,.8,1.2,2,3];
const preference='ht-owner-group-rules';
const units=(values,suffix)=>values.map(v=>'<option value="'+v+'">'+v+' '+suffix+'</option>').join('');
const countLabel=g=>g.poster?'海报':g.layers.length+' 笔';
const title=g=>g.poster?g.layers[0].r.art.title.trim()||'海报 #'+g.id:'涂鸦 #'+g.id;
const link=g=>'<a class="workLink" href="'+locationLink(g)+'" rel="noopener" target="_blank">'+icon('pin')+'在校园查看</a>';
const author=g=>'<span class="workAvatar'+(g.uid.startsWith('v:')?' guestUser':'')+'">'+esc(Array.from(g.author)[0])+'</span><b>'+esc(g.author)+'</b>';
const widths=g=>g.w.toFixed(2)+' × '+g.h.toFixed(2)+' 米';
const helpText=g=>g.poster?[g.layers[0].r.art.title,g.layers[0].r.art.text].filter(Boolean).join('\n'):'';

function getRules(){
 try{
  const c=JSON.parse(localStorage.getItem(preference));
  if(minutes.includes(c?.minutes)&&gaps.includes(c?.gap))return {minutes:c.minutes,gap:c.gap};
 }catch{}
 return {...defaults};
}

// Scope the warm collection and camera to one authenticated administrator.
// Switching dashboard sections leaves them intact. Losing permission does not.
let owner=null,gallery=null;
export function artworkOwner(id){
 if(owner===id)return;
 gallery?.previews.dispose();gallery=null;
 if(owner)forgetShots();
 owner=id;
}
function session(signOut){
 const reader=workReader(
  before=>api('admin/art?batch=1'+(before?'&before='+before:'')),
  since=>api('admin/art?batch=1&since='+since)
 );
 return {reader,previews:previewDesk(owner,signOut),state:{}};
}

export function mountArtwork(signOut){
 const host=$('workspace');
 const {reader,previews,state}=gallery??=session(signOut);
 const {picture,unwatch,suspend,invalidate}=previews;
 previews.resume();
 let rules=getRules(),limit=state.limit||pageSize,serial=0,dead=false,timer,chosen=state.chosen||null,kind=state.kind||'';
 let checking=false;
 host.innerHTML='<section id="artCatalog">'+
  '<div class="workFilters"><div id="workKinds" role="group" aria-label="类型">'+
  [['','全部作品'],['drawing','涂鸦'],['poster','海报']].map(([value,label])=>'<button data-kind="'+value+'" aria-pressed="'+(value==='')+'">'+label+'</button>').join('')+
  '</div><div class="workSearch">'+icon('search')+'<input type="search" id="workQuery" placeholder="搜索作者、编号或海报文字" aria-label="搜索作者、编号或海报文字"></div>'+
  '<select id="workArea" aria-label="区域"><option value="">全部区域</option>'+Object.entries(areas).map(([v,n])=>'<option value="'+v+'">'+n+'</option>').join('')+'</select>'+
  '<button class="pill" id="workConfig" aria-expanded="false" aria-controls="workRules">'+icon('time')+'分组设置'+icon('down')+'</button></div>'+
  '<div id="workRules" hidden><label>相邻落笔间隔<select id="workMinutes">'+units(minutes,'分钟')+'</select></label>'+
  '<label>笔迹间距<select id="workGap">'+units(gaps,'米')+'</select></label><button class="ghostlink" id="resetRules">恢复默认</button>'+
  '<span>同一作者在同一表面连续画出的相邻笔迹合为一件，海报独立显示。</span></div>'+
  '<div class="workSummary"><div><strong id="workStats" aria-live="polite"></strong><button hidden id="clearAuthor"></button></div>'+
  '<label class="workDay"><span>创作日期</span><input id="workDate" type="date" aria-label="创作日期"></label><button class="ghostlink" id="clearFilters" hidden>清除筛选</button></div>'+
  '<div id="workList"></div><button hidden class="secondary" id="olderRecords">查看更多作品</button></section>';
 const list=$('workList'),more=$('olderRecords'),status=$('workStats'),reset=$('clearFilters');
 const current=(id)=>!dead&&host.isConnected&&id===serial;
 function filters(){
  return {kind,author:chosen?.uid,day:$('workDate').value,term:$('workQuery').value.trim(),area:$('workArea').value};
 }
 function card(g){
  const node=document.createElement('article');
  node.className='workCard';node.dataset.work=g.id;
  const colors=[...new Set(g.layers.map(l=>l.r.art.ink))];
  const info=g.poster?'<span class="workTitle">'+esc(title(g))+'</span>':
   '<span class="workColors" aria-label="'+colors.length+' 种颜色">'+colors.slice(0,7).map(color=>'<i style="background:'+color+'"></i>').join('')+'</span>';
  node.innerHTML='<button data-preview class="workThumb" aria-label="查看完整作品 '+esc(title(g))+'"><canvas></canvas><span class="zoomWork">'+icon('expand')+'</span></button>'+
   '<div class="workInfo"><div class="workWho"><button class="workAuthor" title="只看这位作者" data-owner>'+author(g)+'</button><span class="workCount">'+countLabel(g)+'</span></div>'+
   '<div class="workWhere"><span>'+esc(place(g))+'</span>'+info+'</div>'+
   '<time title="'+timeRange(g,true)+'">'+timeRange(g)+'</time><div class="workLinks">'+link(g)+'<button class="showWork">查看详情 '+icon('arrow')+'</button></div></div>';
  node.querySelector('[data-owner]').onclick=()=>{
   chosen={uid:g.uid,author:g.author};$('workQuery').value='';refilter();
  };
  node.querySelector('[data-preview]').onclick=node.querySelector('.showWork').onclick=()=>detail(g);
  return node;
 }
 async function load(){
  clearTimeout(timer);
  const id=++serial,q=filters(),active=reader;
  reset.hidden=!Object.values(q).some(Boolean);
  $('clearAuthor').hidden=!chosen;
  if(chosen)$('clearAuthor').innerHTML=esc(chosen.author)+icon('x');
  more.hidden=true;list.setAttribute('aria-busy','true');
  status.textContent='正在整理作品…';
  try{
   const result=await active.collect(rules,q,limit,()=>current(id),n=>{status.textContent='正在整理作品 · 已读取 '+n+' 条'});
   if(!current(id))return;
   const {shown,found,all}=result;
   unwatch(list);list.replaceChildren();
   const marks=shown.reduce((n,g)=>n+(g.poster?0:g.layers.length),0);
   const posters=shown.filter(g=>g.poster).length;
   status.textContent=(all&&found===shown.length?'共 ':'已显示 ')+shown.length+' 件作品'+(shown.length?' · '+marks+' 笔 · '+posters+' 张海报':'');
   if(!shown.length)list.innerHTML='<div class="workNone">'+icon('brush')+'<h3>'+(reset.hidden?'暂无作品':'没有符合条件的作品')+'</h3></div>';
   for(const g of shown){
    const row=card(g);list.append(row);
    picture(row.querySelector('canvas'),g,640,active);
   }
   more.hidden=!result.more;
  }catch(e){
   if(!current(id))return;
   unwatch(list);list.replaceChildren();
   if([401,403].includes(e.status))return signOut();
   status.textContent=e.message;more.hidden=false;more.textContent='重新读取';
  }finally{if(current(id))list.removeAttribute('aria-busy')}
 }
 function refilter(){limit=pageSize;more.textContent='查看更多作品';load()}
 function changeKind(value){
  kind=value;
  for(const el of $('workKinds').children)el.setAttribute('aria-pressed',String(el.dataset.kind===kind));
 }
 $('workKinds').onclick=e=>{const b=e.target.closest('[data-kind]');if(!b)return;changeKind(b.dataset.kind);refilter()};
 $('workQuery').oninput=()=>{clearTimeout(timer);serial++;timer=setTimeout(refilter,260)};
 $('workQuery').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)refilter()};
 $('workArea').onchange=$('workDate').onchange=refilter;
 $('clearAuthor').onclick=()=>{chosen=null;refilter()};
 reset.onclick=()=>{chosen=null;changeKind('');$('workQuery').value=$('workArea').value=$('workDate').value='';refilter()};
 function showRules(){
  $('workMinutes').value=String(rules.minutes);$('workGap').value=String(rules.gap);
  $('workConfig').title=rules.minutes+' 分钟内 · 笔迹间距 '+rules.gap+' 米以内';
 }
 $('workConfig').onclick=()=>{
  const el=$('workRules');el.hidden=!el.hidden;
  $('workConfig').setAttribute('aria-expanded',String(!el.hidden));
 };
 function setRules(r){
  rules=r;showRules();try{localStorage.setItem(preference,JSON.stringify(rules))}catch{}refilter();
 }
 $('workMinutes').onchange=$('workGap').onchange=()=>setRules({minutes:+$('workMinutes').value,gap:+$('workGap').value});
 $('resetRules').onclick=()=>setRules({...defaults});
 more.onclick=()=>{if(more.textContent==='重新读取'){more.textContent='查看更多作品';load()}else{limit+=pageSize;load()}};
 async function sync(manual=false){
  if(checking||dead)return;
  checking=true;
  const refresh=$('refresh');
  if(manual)refresh.disabled=true;
  try{
   const changed=await reader.sync();
   if(dead)return;
   if(changed){
    // Leave an open moderation dialog on its original set of explicit IDs.
    // Reconcile the list when the dialog is dismissed.
    if(panel.open&&panel.matches('.workDialog,.workConfirm')){
     panel.addEventListener('close',()=>{if(!dead)load()},{once:true});
    }else{invalidate();await load()}
   }else if(manual&&list.querySelector('[data-source="fallback"]')){
    previews.retry();await load();
   }
   if(!dead)more.textContent='查看更多作品';
  }catch(error){
   if(dead)return;
   if([401,403].includes(error.status))return signOut();
   toast('暂时无法同步，已保留上次的作品');
  }finally{if(!dead)refresh.disabled=false;checking=false}
 }
 $('refresh').onclick=()=>sync(true);

 function detail(g){
  const records=g.layers.map(l=>l.r),selected=new Set();
  const who=esc(g.author),text=helpText(g);
  const type=g.uid.startsWith('v:')?'访客':'账号';
  open('作品详情','<section id="workDetail"><div class="artSheet"><div class="fullWork" data-preview><canvas id="largeRecord"></canvas>'+
   '</div><div id="workViews" role="group" aria-label="预览方式">'+
   '<button data-view="scene" aria-pressed="true">实景</button><button data-view="wide" aria-pressed="false">看周边</button><button data-view="original" aria-pressed="false">作者原稿</button></div>'+
   '<div class="workLegend"><span>'+esc(place(g))+' · <span class="workSize">'+widths(g)+'</span></span>'+link(g)+'</div></div>'+
   '<div class="artData"><div class="workWho"><div class="workAuthor">'+author(g)+'</div><span class="workCount">'+countLabel(g)+'</span></div>'+
   '<small class="fullUid">'+type+' · '+esc(g.uid)+'</small><time>'+timeRange(g,true)+'</time>'+
   (text?'<p class="posterWords">'+esc(text)+'</p>':'')+
   '<div class="strokeChooser"><label class="inline"><input type="checkbox" id="allStrokes">全选</label><span id="selectionCount"></span></div>'+
   '<div id="strokeRows"></div><button id="removeMarked" class="dangerSoft" disabled>删除所选</button></div></section>','workDialog');
  const viewer=$('largeRecord'),rows=$('strokeRows'),markAll=$('allStrokes'),remove=$('removeMarked');
  $('workViews').onclick=e=>{
   const button=e.target.closest('[data-view]');if(!button)return;
   for(const option of button.parentElement.children)option.setAttribute('aria-pressed',String(option===button));
   picture(viewer,g,1440,reader,button.dataset.view,selected);
  };
  function update(){
   if($('workViews').querySelector('[data-view="original"][aria-pressed="true"]'))picture(viewer,g,1440,reader,'original',selected);
   markAll.checked=selected.size===records.length;
   markAll.indeterminate=selected.size>0&&!markAll.checked;
   remove.disabled=!selected.size;
   $('selectionCount').textContent='已选 '+selected.size+' / '+records.length;
   remove.textContent=selected.size===records.length?(g.poster?'删除海报':'删除整件作品'):'删除所选'+(selected.size?'（'+selected.size+' 笔）':'');
  }
  for(const r of [...records].reverse()){
   const row=document.createElement('label');
   row.innerHTML='<input type="checkbox" value="'+r.id+'"><i style="background:'+r.art.ink+'"></i><span>'+toolNames[r.art.kind]+' #'+r.id+'</span><time>'+timeOf(r.created)+'</time>';
   row.firstChild.onchange=e=>{if(e.target.checked)selected.add(r.id);else selected.delete(r.id);update()};
   rows.append(row);
  }
  markAll.onchange=()=>{
   selected.clear();
   for(const input of rows.querySelectorAll('input')){
    input.checked=markAll.checked;if(input.checked)selected.add(+input.value);
   }
   update();
  };
  update();
  picture(viewer,g,1440,reader,'scene',selected);
  remove.onclick=()=>{
   if(!selected.size)return;
   // Snapshot explicit IDs only. Never rerun clustering to choose deletion targets.
   const ids=[...selected],src=reader;
   const what=g.poster?'这张海报':'选中的 '+ids.length+' 笔涂鸦';
   open('确认删除','<p>确定删除「'+who+'」的'+what+'？校园中将同步移除这些内容，删除后无法恢复。</p>'+
    '<div class="confirmPreview" data-preview><canvas id="removeSample"></canvas></div>'+
    '<div class="actions"><button id="cancelMarked" class="secondary">取消</button><button id="confirmDelete" class="danger">确认删除</button></div>','workConfirm');
   picture($('removeSample'),g,650,reader,'original',selected);
   const yes=$('confirmDelete'),no=$('cancelMarked');
   no.onclick=()=>detail(g);
   yes.onclick=async()=>{
    if(yes.disabled||dead)return;
    yes.disabled=true;no.disabled=true;
    const complete=[];let failed=null;
    for(const id of ids){
     if(dead||!panel.open||!yes.isConnected)break;
     yes.textContent='删除中 '+(complete.length+1)+' / '+ids.length;
     try{await api('admin/art/'+id,null,'DELETE')}
     catch(err){if(err.status!==404){failed=err;break}}
     complete.push(id);
    }
    src.remove(complete);invalidate();
    if(dead)return;
    if(yes.isConnected)close();
    if([401,403].includes(failed?.status))return signOut();
    if(complete.length!==ids.length)toast('已移除 '+complete.length+' / '+ids.length+' 条'+(failed?'，'+failed.message:''),4500);
    else toast('已移除'+what);
    await load();
   };
  };
 }
 showRules();changeKind(kind);
 $('workQuery').value=state.term||'';$('workArea').value=state.area||'';$('workDate').value=state.day||'';
 if(state.settings)$('workConfig').click();
 const warm=reader.ready;
 load().then(()=>{
  if(dead)return;
  if(state.scroll>0)window.scrollTo(0,state.scroll);
  if(warm)sync();
 });
 return ()=>{
  Object.assign(state,filters(),{limit,chosen,kind,settings:!$('workRules').hidden,scroll:window.scrollY});
  dead=true;serial++;clearTimeout(timer);unwatch(list);suspend();
  if(panel.open&&panel.matches('.workDialog,.workConfirm'))close();
 };
}
