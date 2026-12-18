import {webgl2UnavailableMessage} from '../arena/webgl-context.mjs'
import {studio,defaultView} from './stage'
import {actions,duration,poses,rows,titles,frame,interpolate,lightStill,frameDelta} from './score'
import {gallery} from './gallery'
const $=id=>document.getElementById(id)
const pressed=(id,on)=>$(id).setAttribute('aria-pressed',on)
const params=new URLSearchParams(location.search)
const reduced=matchMedia('(prefers-reduced-motion:reduce)')
const options={context:false,space:false,seed:Math.floor(Math.random()*10000)}
let active=Object.hasOwn(titles,params.get('mode'))?params.get('mode'):'spread'
let base=poses[active]?active:'spread',t=Math.min(duration(active),Math.max(0,Number(params.get('t'))||0))
if(reduced.matches&&!params.has('t'))t=lightStill(active,options.seed)??0
let playing=!params.has('t')&&!reduced.matches,loop=true,spin=false,speed=1
let stage,request=0,last=0,sample,old,transition=1,laps=0,chapter='',refer
const hints={
 launch:'八枚先沿各自翼葉直飛，清出整段翼架後先轉向。用 ¼× 或逐格檢視。',
 down:'窄 Y 收貼翼架。揀「闊 Y」可以同一角度比較光翼輪廓。',
 wide:'外翼向外多開 13°，內翼多開 5°。背包同上方翼片保持原位。',
 yShift:'保持收翼，由窄 Y 緩緩張開，再回到原來角度。',
 open:'空架沿用原本 Studio。金色止於內側，翼尖維持深色。',
 bare:'保留原本 Studio 嘅收翼輪廓同短金色內襯。',
 cruise:'兩翼輕輕向後掠。切到側面睇翼尖同主噴口方向。',
 boost:'翼根隨推力向後轉，氣流同兩股主尾流一齊加強。',
 ready:'八枚沿翼架滑出一小段，懸停並保持原來嘅角度。',
 recall:'收光、歸位、停定，再沿翼架滑入扣實。',
 ignite:'每組光翼由翼根開始，逐對伸展到翼尖。',
 swarm:'八條獨立軌跡。循環時繼續移位，重新選取會變換路徑。',
 twin:'兩枚靠攏，粉紅光刃合一。動作參考 Eternal 116.1–116.7 秒。',
 pierce:'四對輪流合刃穿過光晶，再分開繞行。',
 cooling:'近看翼根散熱槽。氣流用流線同微粒演繹。',
 reel:'由收翼、待發、離架、光翼，到雙機合刃同回收。',
}
function requestDraw(){
 if(!request&&stage&&!document.hidden)request=requestAnimationFrame(tick)
}
function playback(run){
 playing=run;last=0
 $('icon').setAttribute('d',run?'M6 5h4v14H6zm8 0h4v14h-4z':'M6 4l13 8-13 8z')
 $('play').setAttribute('aria-label',run?'暫停':'播放')
 requestDraw()
}
function angle(yaw,pitch,reset=false,match=false){
 stage.setAngle(yaw,pitch,reset,match)
 requestDraw()
}
function resize(){stage.resize();requestDraw()}
function refreshCaption(s,initial){
 if(chapter===s.id&&!initial)return
 chapter=s.id
 if(active==='reel'&&!initial)stage.setAngle(...defaultView(s),true)
 $('title').textContent=titles[s.id]
 const index=Object.keys(poses).indexOf(s.id)
 $('code').textContent=(active==='reel'?'REEL  /  ':'')+(index>=0?'STATE  0'+(index+1):s.shot==='pack'?'BACKPACK':'DRAGOON')
 $('hull').disabled=s.shot!=='pack'
 $('description').textContent=hints[s.id]||'拖動旋轉，捲動或雙指縮放。開啟 Nano 對照可以檢視原圖、來源同個別角度。'
 const guide=s.id==='hinges'?base==='bare'||base==='open'?'empty':base==='down'||base==='wide'||base==='light'?'light':'full':s.ref
 refer(['boost','cruise'].includes(s.id)?'drive':guide)
}
function choose(id){
 if(!Object.hasOwn(titles,id))return
 stage.release()
 const moving=!!poses[id]&&sample?.shot==='pack'&&!reduced.matches&&playing&&sample.id!=='cooling'
 old=moving?sample:null;transition=moving?0:1
 active=id;t=0;laps=0
 if(poses[id])base=id
 if(id==='reel')base='spread'
 if(id==='swarm')options.seed=Math.floor(Math.random()*10000)
 const cover=reduced.matches?lightStill(id,options.seed):undefined
 if(cover!==undefined)t=cover
 const s=frame(active,t,base)
 if(!moving||!poses[sample.id])angle(...defaultView(s),true)
 refreshCaption(s,true)
 sync()
 playback(cover===undefined&&(!poses[id]||playing))
}
function sync(){
 for(const item of document.querySelectorAll('[data-id]'))item.setAttribute('aria-pressed',item.dataset.id===active)
 $('seek').max=duration(active)
}
function tick(now){
 request=0
 const dt=frameDelta(last,now)
 last=now
 const end=duration(active)
 if(playing){
   t+=dt*speed
   if(t>=end){
     if(loop){t%=end;laps++}
     else{t=end;playback(false)}
   }
   transition=Math.min(1,transition+dt*speed/1.17)
 }
 if(spin){
   const [yaw,pitch]=stage.readAngle()
   if(!Number.isFinite(spin))spin=yaw||360
   spin+=dt*21
   stage.setAngle(spin,pitch)
 }
 const next=frame(active,t,base)
 refreshCaption(next)
 sample=interpolate(old,next,transition)
 const clock=active==='reel'?sample.t:t+(poses[active]||active==='swarm'||active==='pierce'||active==='ready'?laps*end:0)
 stage.draw(sample,clock,options)
 const [x,y]=stage.readAngle()
 $('angles').textContent='AZ '+x+'°  /  EL '+y+'°'
 for(const [id,num] of [['yaw',x],['pitch',y]]){
    const sel=$(id)
    if(!sel.querySelector('[value="'+num+'"]')){
      sel.querySelector('[data-live]')?.remove()
      const opt=new Option(num+'°',num);opt.dataset.live='';sel.add(opt)
    }
    sel.value=num
 }
 $('seek').value=t
 $('time').textContent=t.toFixed(2)+' / '+end.toFixed(2)
 document.body.dataset.frame=String(Math.round(t*60))
 document.body.dataset.chapter=sample.id
 if(playing||spin)requestDraw()
 else last=0
}
function seek(time){
 playback(false);transition=1;t=Math.max(0,Math.min(duration(active),time));requestDraw()
}
function button(label,parent,fn,id){
 const el=document.createElement('button')
 el.textContent=label;el.onclick=fn
 if(id)el.dataset.id=id
 $(parent).append(el)
 return el
}
function setup(){
 const layout=[['spread','fold'],['open','bare'],['light','yShift'],['down','wide']]
 for(const [i,ids] of layout.entries()){
   const el=document.createElement('span');el.textContent=rows[i];$('poses').append(el)
   for(const id of ids)button((poses[id]||actions[id])[0],'poses',()=>choose(id),id).setAttribute('aria-label',titles[id])
 }
 for(const [i,id] of Object.keys(actions).entries()){
   if(id!=='yShift')button(titles[id],i<8?'pack':'free',()=>choose(id),id)
 }
 for(const [title,a,b] of [['後',180,0],['側',270,0],['前',0,0],['俯',180,90],['仰',180,-90]])button(title,'preset',()=>{stopSpin();angle(a,b,true)})
 for(let a=0;a<360;a+=5)$('yaw').add(new Option(a+'°',a))
 for(let b=90;b>=-90;b-=5)$('pitch').add(new Option(b+'°',b))
 const stopSpin=()=>{pressed('spin',false);spin=false}
 $('spin').onclick=()=>{spin=spin?false:true;pressed('spin',!!spin);requestDraw()}
 const home=()=>{stopSpin();angle(...defaultView(frame(active,t,base)),true)}
 $('reset').onclick=home
 $('yaw').onchange=$('pitch').onchange=()=>{stopSpin();angle(+$('yaw').value,+$('pitch').value)}
 $('reel').onclick=()=>choose('reel')
 $('runtime').textContent=Math.round(duration('reel'))+' s'
 $('hull').onclick=()=>{pressed('hull',options.context=!options.context);requestDraw()}
 $('space').onclick=()=>{pressed('space',options.space=!options.space);requestDraw()}
 $('play').onclick=()=>{if(t>=duration(active)){t=0;laps=0}playback(!playing)}
 $('restart').onclick=()=>{t=0;laps=0;transition=1;playback(true)}
 $('seek').oninput=e=>seek(+e.target.value)
 $('speed').onchange=e=>speed=+e.target.value
 $('next').onclick=()=>seek(t+1/60)
 $('prev').onclick=()=>seek(t-1/60)
 $('loop').onclick=()=>pressed('loop',loop=!loop)
 addEventListener('keydown',e=>{
   if(e.altKey||e.metaKey||e.ctrlKey||e.target.matches('input,select'))return
   if(e.code==='Space'&&!e.target.matches('button,a')){e.preventDefault();$('play').click()}
   if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();seek(t+(e.key==='ArrowLeft'?-1:1)/60)}
 })
 document.querySelector('canvas').addEventListener('pointerdown',stopSpin)
 document.addEventListener('visibilitychange',()=>{last=0;if(!document.hidden)requestDraw()})
 reduced.addEventListener('change',()=>{if(reduced.matches){stopSpin();playback(false)}})
 sync();home()
}
async function boot(){
 const from=params.get('from')
 if(['I','J','O'].includes(from))$('back').href='Kit.html?plate='+from
 const canvas=document.querySelector('canvas')
 const bytes=Uint8Array.from(atob($('geometry').textContent),c=>c.charCodeAt(0))
 $('geometry').remove()
 stage=await studio(canvas,bytes,JSON.parse($('catalog').textContent),requestDraw)
 refer=gallery((yaw,el,reset,match,seconds)=>{
   if(yaw===undefined){stage.release();return}
   spin=false;pressed('spin',false)
   seek(seconds??t);angle(yaw,el,reset,match)
 },resize,(id,preset='spread')=>{
   base=preset
   if(options.context){pressed('hull',false);options.context=false}
   choose(id)
   seek(({cruise:0,launch:1.04,cooling:1.8,dash:1.6,shoot:1.1,twin:2.35,ignite:1.35,down:1.5,wide:1.5})[id]??0)
 })
 setup()
 new ResizeObserver(resize).observe(canvas)
 playback(playing)
 if(request)cancelAnimationFrame(request)
 tick(0)
 if(params.has('compare')){
    $('ref').click()
    const plate=params.get('compare')
    if([...$('plate').options].some(opt=>opt.value===plate)){
       $('plate').value=plate;$('plate').dispatchEvent(new Event('change'))
       const cell=Number(params.get('cell'))
       if(Number.isInteger(cell)&&cell>0&&cell<=12)for(let i=0;i<cell;i++)$('nextRef').click()
    }
 }
 $('loading').hidden=true;document.body.setAttribute('aria-busy','false')
}
boot().catch(err=>{
 console.error(err)
 $('loading').textContent=err?.code==='WEBGL2_UNAVAILABLE'?webgl2UnavailableMessage:'未能載入模型，請用支援 WebGL 2 嘅瀏覽器。'
 document.body.setAttribute('aria-busy','false')
})
