const $=id=>document.getElementById(id)
const sizeByCols={2:4,3:6,4:12}
const orientations=[[180,0],[-146,6],[-90,0],[-41,0],[0,0],[38,2],[90,0],[146,4],[180,89.6],[180,-89.6],[-154,27],[151,-22]]
const hints={down:'bare',full:'fold',ready:'release',lift:'release'}
const thrustViews=[1,2,10,7,6,11].map(i=>orientations[i])
export function gallery(setAngle,resize,choose){
 const {records,assets}=JSON.parse($('references').textContent)
 $('references').remove()
 if(!Object.keys(records).length){
   $('ref').remove()
   return ()=>{}
 }
 const area=$('compare'),sheet=$('sheet'),chart=$('refChart')
 const resolve=ref=>records[ref]?ref:hints[ref]
 let key='',source=0,tile=0,request='',current=''
 for(const [id,{title,cols}] of Object.entries(records))$('plate').add(new Option(title+' · '+sizeByCols[cols]+' 格',id))
 function align(){
   if(!key||!sheet.naturalWidth||area.hidden)return
   const {cols}=records[key],rows=sizeByCols[cols]/cols
   const col=tile?cols:1,row=tile?rows:1
   const aspect=sheet.naturalWidth/sheet.naturalHeight*row/col
   const h=area.clientHeight-$('sourcebar').offsetHeight-area.querySelector('figcaption').offsetHeight
   chart.style.aspectRatio=aspect
   chart.style.width=Math.min(area.clientWidth,Math.max(0,h*aspect))+'px'
   chart.style.height=Math.min(h,area.clientWidth/aspect)+'px'
   sheet.style.width=col*100+'%';sheet.style.height=row*100+'%'
   sheet.style.left=-(Math.max(0,tile-1)%col)*100+'%'
   sheet.style.top=-Math.floor(Math.max(0,tile-1)/col)*100+'%'
 }
 new ResizeObserver(align).observe(area)
 sheet.onload=align
 function show(){
   if(area.hidden)return
   const p=records[key],prompt=source>p.inputs.length,receipt=source===p.inputs.length+2
   const hash=source&&!prompt?p.inputs[source-1]:p.photo
   $('promptText').hidden=!prompt
   $('promptText').textContent=receipt?JSON.stringify(p.origin,null,2):prompt?p.prompt:''
   chart.hidden=prompt
   if(current!==hash){
     current=hash
     sheet.src='data:image/'+(assets[hash].startsWith('iVBOR')?'png':'jpeg')+';base64,'+assets[hash]
   }
   $('plate').value=key
   const labels=['Nano',...p.labels,'Prompt','憑據']
   const g=$('gold'),test=p.comparison
   g.hidden=!test||source>1
   if(!g.hidden){
      const warn=tile?test.review.includes(tile):test.review.length>0
      const mark=tile?test.tiles[tile-1]:test.summary
      const alert=tile?'用底圖為準':'第 '+test.review.join('、')+' 格用底圖'
      g.textContent='金色重疊 '+(mark===null?'未能核對':(mark*100).toFixed(1)+'%')+(warn?' · '+alert:'')
      g.dataset.warn=String(warn)
      g.title='原版 Studio 同 Nano 同角度嘅金色像素 Dice，未計全機相似度'
   }
   $('provenance').textContent=receipt?'ORIGIN':prompt?'BRIEF':source?'SOURCE 0'+source:p.study?'新研究':'NANO BANANA'
   const prefix=request==='down'&&key==='bare'?'空架基準 · ':request==='full'&&key==='fold'?'收翼掛載參考 · ':''
   $('refName').textContent=prefix+p.key+' / '+hash.slice(0,9)
   $('sources').replaceChildren(...labels.map((label,i)=>{
     const button=document.createElement('button')
     button.textContent=label
     button.setAttribute('aria-pressed',i===source)
     button.onclick=()=>{if(i>1||!p.comparison){tile=0;setAngle()}source=i;show()}
     return button
   }))
   $('tile').textContent=tile?'全圖 '+tile+'/'+sizeByCols[p.cols]:'逐格睇'
   for(const id of ['priorRef','nextRef','tile'])$(id).hidden=!!source&&!(source===1&&test)
   $('expand').textContent=area.classList.contains('full')?'縮細':'放大'
   align()
 }
 function select(next){
   key=next;tile=source=0
   show()
 }
 function pick(n){
    const cols=records[key].cols,total=sizeByCols[cols]
    tile=n===0?0:(n-1+total)%total+1
    const camera=key==='drive'?thrustViews:['full','fold','bare','empty'].includes(key)?orientations:null
    if(tile&&camera)setAngle(...camera[tile-1],true,key!=='drive')
    else setAngle()
    show()
 }
 $('tile').onclick=()=>pick(tile?0:1)
 $('priorRef').onclick=()=>pick(tile>1?tile-1:sizeByCols[records[key].cols])
 $('nextRef').onclick=()=>pick(tile+1)
 $('plate').onchange=e=>{
    const name=e.target.value
    choose(records[name].state)
    select(name)
 }
 $('expand').onclick=()=>{area.classList.toggle('full');show();resize()}
 sheet.onclick=e=>{
    if(source||tile){$('expand').click();return}
    const {cols}=records[key],b=chart.getBoundingClientRect()
    pick(1+Math.floor((e.clientX-b.x)*cols/b.width)+cols*Math.floor((e.clientY-b.y)*sizeByCols[cols]/cols/b.height))
 }
 $('ref').onclick=()=>{
    area.hidden=!area.hidden;area.classList.remove('full')
    if(area.hidden){tile=0;setAngle()}
    $('views').classList.toggle('both',!area.hidden)
    $('ref').setAttribute('aria-pressed',!area.hidden)
    show();resize()
 }
 addEventListener('keydown',e=>{
   if(e.key==='Escape'&&!area.hidden)$(area.classList.contains('full')?'expand':'ref').click()
 })
 return ref=>{
    if(ref===request&&key===resolve(ref))return
    request=ref
    select(resolve(ref))
 }
}
