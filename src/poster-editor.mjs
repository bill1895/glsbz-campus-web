import {open,close,$,esc} from './ui.mjs';
import {icon} from './icons.mjs';
import {paperNames,fonts,thumbnail} from './art-print.mjs';
import {compressPhoto} from './poster-photo.mjs';

export const newPaper=()=>({kind:'poster',title:'',text:'',width:1.35,ink:'#143e3d',paper:'#fff8e4',accent:'#e26643',
 font:0,ratio:.75,scale:100,layout:0,align:'center',angle:0,bold:true,spacing:135,fit:0});
export function editPaper(initial,place){
 const a={...initial};
 const select=(key,label,names,values=names.map((v,i)=>i))=>'<label>'+label+'<select name="'+key+'">'+
  names.map((x,i)=>'<option value="'+values[i]+'" '+(a[key]===values[i]?'selected':'')+'>'+x+'</option>').join('')+'</select></label>';
 const slider=(key,label,min,max)=>'<label>'+label+'<input type="range" min="'+min+'" max="'+max+'" name="'+key+'" value="'+a[key]+'"></label>';
 const color=(key,label)=>'<label>'+label+'<input type="color" name="'+key+'" value="'+a[key]+'"></label>';
 open('海报排版','<form id="posterForm"><div class="paperLeft"><div class="paperPreview"><canvas id="paperSample"></canvas></div>'+
  '<div class="paperUpload"><label for="paperFile" class="pill">'+icon('image')+'<span id="fileName">添加图片</span></label>'+
  '<input type="file" id="paperFile" hidden accept="image/jpeg,image/png,image/webp"><button class="ghostlink" type="button" id="clearFile">移除</button></div>'+
  '<small id="fileSize"></small></div><div class="paperRight">'+
  '<input name="title" maxlength="44" placeholder="标题" aria-label="海报标题" value="'+esc(a.title)+'">'+
  '<textarea aria-label="海报正文" name="text" rows="3" maxlength="360" placeholder="输入正文，可换行">'+esc(a.text)+'</textarea>'+
  '<div class="grid3">'+select('layout','版式',paperNames)+select('ratio','画幅',['竖版','方形','横版'],[.75,1,1.5])+select('fit','图片',['完整','铺满'])+'</div>'+
  '<div class="grid3">'+select('font','字体',fonts.map(f=>f[0]))+select('align','对齐',['左对齐','居中','右对齐'],['left','center','right'])+
  '<label class="paperBold"><input type="checkbox" name="bold" '+(a.bold?'checked':'')+'>加粗</label></div>'+
  '<div class="grid3 paperColors">'+color('ink','文字')+color('paper','底色')+color('accent','装饰')+'</div>'+
  '<div class="grid3">'+slider('scale','字号',60,155)+slider('spacing','行距',95,180)+slider('angle','旋转',-180,180)+'</div>'+
  '<div class="err" role="alert" id="paperError"></div><button id="readyPaper" class="primary">准备张贴</button></div></form>','paperPanel');
 const form=$('posterForm'),err=$('paperError'),btn=$('readyPaper'),file=$('paperFile');
 function update(){
  for(const field of form.elements){
   if(!field.name)continue;
   const key=field.name;
   a[key]=key==='bold'?field.checked:typeof a[key]==='number'?Number(field.value):field.value;
  }
  $('clearFile').hidden=!a._file;$('fileName').textContent=a._file?'更换图片':'添加图片';
  $('fileSize').textContent=a._file?a._image.width+' × '+a._image.height+' · '+Math.ceil(a._file.size/1024)+' KB':'';
  thumbnail($('paperSample'),a,520);
 }
 let seq=0;
 file.onchange=async()=>{
  if(!file.files[0])return;
  const id=++seq;btn.disabled=true;err.textContent='正在压缩图片…';
  try{
   const result=await compressPhoto(file.files[0],a.width);
   if(id!==seq||!form.isConnected)return;
   Object.assign(a,result);err.textContent='';
   const r=a._image.width/a._image.height;
   form.elements.ratio.value=r>1.17?'1.5':r<.88?'.75':'1';update();
  }catch(e){if(id===seq)err.textContent=e.message}
  finally{if(id===seq)btn.disabled=false;file.value=''}
 };
 $('clearFile').onclick=()=>{seq++;delete a._file;delete a._image;err.textContent='';btn.disabled=false;update()};
 form.oninput=update;update();
 form.onsubmit=e=>{
  e.preventDefault();update();
  if(!a.title.trim()&&!a.text.trim()&&!a._file){err.textContent='请写下文字或添加图片';return}
  if(a.text.split('\n').length>16){err.textContent='正文最多 16 行';return}
  close();place(a);
 };
}
