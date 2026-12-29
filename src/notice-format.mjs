// The saved source stays plain text. Generate only our own small set of tags.
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const plainTitle=s=>s.trim().replace(/^#{1,6}\s+/,'').replace(/^\*\*(.+)\*\*$/,'$1').trim();
function inline(text){
 const token=/\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|~~([^~\n]+)~~|\[([^\]\n]+)\]\((https?:\/\/[^()\s<>]+)\)/gi;
 let out='',at=0;
 for(const m of text.matchAll(token)){
  out+=escapeText(text.slice(at,m.index));at=m.index+m[0].length;
  if(m[1])out+='<strong>'+escapeText(m[1])+'</strong>';
  else if(m[2])out+='<em>'+escapeText(m[2])+'</em>';
  else if(m[3])out+='<del>'+escapeText(m[3])+'</del>';
  else out+='<a target="_blank" rel="noopener noreferrer" href="'+escapeText(m[5])+'">'+escapeText(m[4])+'</a>';
 }
 return out+escapeText(text.slice(at));
}
export function renderNotice(text,title=''){
 const lines=text.replace(/\r\n?/g,'\n').trim().split('\n');
 let out='',block='',items=[];
 function flush(){
  if(!items.length)return;
  if(block==='ol'||block==='ul'){
   const start=block==='ol'&&items[0].n!==1?' start="'+items[0].n+'"':'';
   out+='<'+block+start+'>'+items.map(i=>'<li>'+inline(i.text)+'</li>').join('')+'</'+block+'>';
  }else out+='<'+block+'>'+items.map(i=>inline(i.text)).join('<br>')+'</'+block+'>';
  block='';items=[];
 }
 function add(kind,str,n=1){if(block!==kind)flush();block=kind;items.push({text:str,n})}
 for(const [i,raw] of lines.entries()){
  const line=raw.trim();
  if(!line){flush();continue}
  const head=line.match(/^(#{1,6})\s+(.+)$/);
  if(i===0&&head&&lines.length>1&&plainTitle(line)===plainTitle(title))continue;
  if(head){flush();const t=head[1].length<3?'h4':'h5';out+='<'+t+'>'+inline(head[2])+'</'+t+'>';continue}
  if(/^(-{3,}|\*{3,})$/.test(line)){flush();out+='<hr>';continue}
  const ol=line.match(/^(\d{1,4})[.、．)）]\s*(.+)$/);
  if(ol&&!/^\d+\.\d/.test(line)){add('ol',ol[2],Number(ol[1]));continue}
  const ul=line.match(/^[-*+•]\s+(.+)$/);
  if(ul){add('ul',ul[1]);continue}
  if(line.startsWith('>')){add('blockquote',line.slice(1).trim());continue}
  add('p',raw);
 }
 flush();return '<div class="noticeText">'+out+'</div>';
}
// Convert clipboard structure to text inside an inert template. No pasted nodes,
// attributes, inline styles, images or event handlers enter the live document.
function clipboardSource(data){
 const raw=data.getData('text/plain').replace(/\r\n?/g,'\n'),rich=data.getData('text/html');
 if(!rich||rich.length>500000||/^#{1,6}\s/m.test(raw)||/\*\*[^*\n]+\*\*/.test(raw))return raw;
 const t=document.createElement('template');t.innerHTML=rich;
 if(!t.content.querySelector('h1,h2,h3,h4,h5,h6,b,strong,em,i,ol,ul,blockquote,hr,a'))return raw;
 function read(node,depth=0){
  if(node.nodeType===3)return node.textContent.replace(/\u00a0/g,' ');
  if(depth>36||node.nodeType!==1)return '';
  const tag=node.tagName;
  if(/^(STYLE|SCRIPT|TEMPLATE|FORM|NOSCRIPT|SVG|IFRAME|IMG|BUTTON|VIDEO|AUDIO|OBJECT|INPUT)$/.test(tag))return '';
  if(tag==='BR')return '\n';
  if(tag==='HR')return '\n\n---\n\n';
  if(tag==='OL'||tag==='UL'){
   let i=parseInt(node.getAttribute('start'),10)||1;
   return '\n\n'+Array.from(node.children).filter(o=>o.tagName==='LI').map(o=>(tag==='OL'?(i++)+'. ':'- ')+read(o,depth+1).trim().replace(/\s*\n+\s*/g,' ')).join('\n')+'\n\n';
  }
  const body=Array.from(node.childNodes).map(c=>read(c,depth+1)).join('');
  if(!body.trim())return body;
  if(/^H[1-6]$/.test(tag))return '\n\n'+'#'.repeat(+tag[1])+' '+body.trim()+'\n\n';
  if(tag==='STRONG'||tag==='B'&&node.style.fontWeight!=='normal')return '**'+body.trim()+'**';
  if(tag==='I'||tag==='EM')return '*'+body.trim()+'*';
  if(tag==='BLOCKQUOTE')return '\n\n'+body.trim().split('\n').map(s=>'> '+s).join('\n')+'\n\n';
  if(tag==='P'||tag==='DIV'||tag==='SECTION')return '\n\n'+body.trim()+'\n\n';
  const href=node.getAttribute('href')||'';
  if(tag==='A'&&/^https?:\/\/[^()\s<>]+$/i.test(href))return '['+body.trim()+']('+href+')';
  return body;
 }
 return Array.from(t.content.childNodes).map(n=>read(n)).join('').replace(/\n[ \t]*\n(?:\s*\n)*/g,'\n\n').trim()||raw;
}
export function bindFormat(form){
 const box=form.querySelector('#noticeBody'),title=form.querySelector('#noticeTitle'),bar=form.querySelector('#formatBar');
 const counter=form.querySelector('#noticeCount'),err=form.querySelector('#error');
 function count(){counter.textContent=box.value.length+' / '+box.maxLength;err.textContent=''}
 function replace(a,b,str,start=0,end=str.length){
  if(box.value.length-(b-a)+str.length>box.maxLength){err.textContent='正文最多 1800 字，请精简后重试';return false}
  const scroll=box.scrollTop;
  box.focus({preventScroll:true});box.setRangeText(str,a,b,'end');box.setSelectionRange(a+start,a+end);box.scrollTop=scroll;count();return true;
 }
 function format(kind){
  const v=box.value,a=box.selectionStart,b=box.selectionEnd,sel=v.slice(a,b);
  if(kind==='bold'||kind==='italic'){
   const k=kind==='bold'?'**':'*',d=k.length;
   if(sel.length>d*2&&sel.startsWith(k)&&sel.endsWith(k))return replace(a,b,sel.slice(d,-d));
   if(a>=d&&v.slice(a-d,a)===k&&v.slice(b,b+d)===k)return replace(a-d,b+d,sel);
   const str=sel||(kind==='bold'?'重点文字':'斜体文字');
   const next=str.split('\n').map(line=>line?k+line+k:line).join('\n');
   return replace(a,b,next,d,next.length-d);
  }
  if(kind==='rule'){
   const s=(a?'\n\n':'')+'---\n\n';return replace(a,a,s,s.length,s.length);
  }
  const left=a===0?0:v.lastIndexOf('\n',a-1)+1,right=v.indexOf('\n',b>a&&v[b-1]==='\n'?b-1:b);
  const last=right<0?v.length:right,old=v.slice(left,last);
  const prefix={heading:'### ',bullet:'- ',number:'1. ',quote:'> '}[kind];
  const match={heading:/^#{1,6} +/,bullet:/^[-*+] +/,number:/^\d+[.、] +/,quote:/^> */}[kind];
  const lines=(old||(kind==='heading'?'小标题':'正文')).split('\n');
  const undo=lines.filter(Boolean).every(s=>match.test(s));let n=1;
  const res=lines.map(s=>s?(undo?'':kind==='number'?(n++)+'. ':prefix)+s.replace(/^(?:#{1,6} +|[-*+] +|\d+[.、] +|> *)/,''):'').join('\n');
  replace(left,last,res,old?0:prefix.length,res.length);
 }
 bar.onmousedown=e=>{if(e.target.closest('button'))e.preventDefault()};
 bar.onclick=e=>{const b=e.target.closest('[data-fmt]');if(b)format(b.dataset.fmt)};
 box.onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&!e.altKey&&['KeyB','KeyI'].includes(e.code)){e.preventDefault();format(e.code==='KeyB'?'bold':'italic')}};
 function paste(e){
  if(!e.clipboardData)return;
  let s=clipboardSource(e.clipboardData);
  if(!s)return;
  const m=s.trim().match(/^#{1,6}\s+([^\n]+)\n+([\s\S]+)$/);
  const all=!box.value||box.selectionEnd-box.selectionStart===box.value.length;
  if(e.target===title&&(!m||!all))return;
  if(!box.value&&m&&title.value&&plainTitle(m[1])!==plainTitle(title.value)&&e.target===title)return;
  e.preventDefault();
  if(m&&all&&plainTitle(m[1]).length<=60&&(!title.value.trim()||plainTitle(title.value)===plainTitle(m[1]))){
   title.value=plainTitle(m[1]);s=m[2].trim();
  }
  replace(box.selectionStart,box.selectionEnd,s,s.length,s.length);
 }
 title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();box.focus()}};
 title.onpaste=paste;box.onpaste=paste;box.oninput=count;count();
}
