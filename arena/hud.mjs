import {drawDebrief} from './debrief-card.mjs'
import { Vector3 } from 'three'
import { course, drawCourse } from './waypoint.mjs'
import {targeting} from './targeting.mjs'
import {flightWarning} from './flight-warning.mjs'
import {matchLimits} from './flight-limits.mjs'
import {radar} from './radar.mjs'
import {landmarks} from './landmarks.mjs'
import {plate,type,armor,clock,hints,metrics,blue,red,ink,gold} from './instruments.mjs'
import {weapons,compact} from './weapon-readout.mjs'
import {drawCompass,drawActionChips,drawKillFeed,drawLowHpVignette,drawUltCallout} from './hud-tactical.mjs'

const clamp=(v,a,b)=>Math.min(b,Math.max(a,v))
// Leave the lower central console unobstructed by hints or the touch strip.
const consoleTop=.778
const v=new Vector3()
const chosenScratch={x:0,y:0,b:null}
const labelWidthCache=new Map()
const titles={
  ifc:['Two IFC','國際金融中心二期'],icc:['ICC','環球貿易廣場'],bank:['Bank of China Tower','中銀大廈'],
  centre:['The Center','中環中心'],plaza:['Central Plaza','中環廣場'],convention:['HKCEC','香港會議展覽中心'],
  clock:['Clock Tower','尖沙咀鐘樓'],museum:['Space Museum','香港太空館'],hsbc:['HSBC Main Building','滙豐總行大廈'],
  k11:['Victoria Dockside','尖沙咀海濱'],wheel:['Observation Wheel','香港摩天輪'],hopewell:['Hopewell Centre','合和中心']
}
function bearing(g,w,h,p,cam,zh){
  let aim=.26,hasChosen=false
  for(const b of landmarks){
    v.set(b.x,b.h+1,b.z).project(cam)
    const r=Math.hypot(v.x,v.y*.63)
    if(v.z>0&&v.z<1&&r<aim){
      aim=r
      chosenScratch.x=v.x;chosenScratch.y=v.y;chosenScratch.b=b
      hasChosen=true
    }
  }
  if(!hasChosen)return
  const {x,y,b}=chosenScratch
  const d=Math.round(Math.hypot(p.x-b.x,p.y-b.h,p.z-b.z)*5)
  const cx=(x+1)*w/2,cy=(1-y)*h/2
  const offset=cy>h/2?55:-53
  g.save()
  g.globalAlpha=clamp((.26-aim)*14,0,1)
  g.strokeStyle=blue;g.lineWidth=1.5
  g.beginPath();g.moveTo(cx,cy);g.lineTo(cx,cy+offset);g.stroke()
  plate(g,cx-2,cy-2,4,4,blue,0)
  const label=titles[b.key][+zh]+'   '+d+' m'
  g.font='700 15px Drive, "PingFang HK", sans-serif'
  let measured=labelWidthCache.get(label)
  if(measured===undefined){
    measured=g.measureText(label).width
    if(labelWidthCache.size>=64)labelWidthCache.clear()
    labelWidthCache.set(label,measured)
  }
  const len=Math.min(w*.72,measured+23)
  plate(g,cx-len/2-2,cy+offset-14,len,27,ink)
  type(g,label,cx,cy+offset,15,blue,'center',len-14)
  g.restore()
}
function velocity(g,p,weather,zh){
  const km=Math.round(Math.hypot(p.vx,p.vy,p.vz)*18)
  const alt=Math.round(5*(p.y+3))
  const speed=Math.hypot(weather.windX,weather.windZ)
  plate(g,0,-73,235,73,ink,13)
  type(g,km,18,-48,32,blue,'left',68,true)
  type(g,'km/h',86,-45,15,'#cae5f5')
  type(g,alt+' m',225,-47,26,'white','right',80,true)
  type(g,zh?'高度':'ALT',137,-46,15,blue)
  const name=weather.rain>.45?(zh?'雷雨':'STORM'):weather.night>.85?(zh?'夜景':'NIGHT'):weather.night>.4?(zh?'黃昏':'SUNSET'):zh?'晴':'CLEAR'
  type(g,name,15,-16,15,'white','left')
  type(g,(zh?'風速 ':'WIND   ')+speed.toFixed(1)+' m/s',218,-16,15,'#cdeeff','right')
}
const fit=(g,x,y,s,draw)=>{
  g.save()
  g.translate(x,y)
  g.scale(s,s)
  draw()
  g.restore()
}
// Measure the live touch deck once per layout. Insets and the six controls
// both affect the gap available for instrumentation on iPads and phones.
function touchLayout(w,h,cockpit){
  const rect=name=>document.querySelector('.pilot-controls .pilot-'+name)?.getBoundingClientRect()
  const tools=rect('tools'), keys=rect('weapons'),fire=rect('actions'),guard=rect('defense')
  const left=tools?.top<55?tools.right+7:0
  if(!keys?.width||!fire?.width||!guard?.width)return {left,x:w/2,y:h-245,s:Math.min(1,(w-24)/300)}
  const middle=(guard.right+fire.left)/2, span=fire.left-guard.right-18
  const slim=span<190||w<553
  const s=slim?Math.min(1,(w-26)/296):Math.min(1.15,span/296)
  const bottom=Math.min(slim?fire.top-6:keys.top-10,cockpit?h*consoleTop:h)
  const x=slim?w/2:middle
  let y=bottom-41*s
  if(y<h*.56&&h<500)y=80
  return { left, x, y, s, tools, keys, fire, guard, stick: rect('stick') }
}
// In short portrait view the right thumb reaches the usual radar lane.
// Use the space beside the clock, using the measured button position.
export function radarLayout(w,h,pad,safe,touch,flight,guard){
  let radius=Math.round(clamp(Math.min(w*.052,h*.083),35,88))
  const below=(w<510||touch&&(w<640||h>w))&&!flight
  let top=Math.max(pad,below?80:0)+safe
  if(guard&&guard.width&&guard.right>w-pad-radius*2-5&&guard.top<top+radius*2+5){
    top=Math.max(safe,Math.min(safe+pad,guard.top-65))
    radius=Math.min(radius,Math.max(1,Math.floor((guard.top-5-top)*.5)))
  }
  const rX=w-pad-radius
  return {rX,rY:top+radius,radius,right:top-safe>65?w-8:rX-radius-8}
}

export function hud(canvas){
  const g=canvas.getContext('2d')
  const sights=targeting(),map=radar()
  const feed=[]
  let joined,layout,trail=1,viewW=0,viewH=0,prevSp=0,ultReadyAt=-Infinity
  let tracking = null
  function resize(){
    layout=undefined
    const d=Math.min(2,devicePixelRatio)
    const cw=Math.max(1,innerWidth||canvas.clientWidth||1),ch=Math.max(1,innerHeight||canvas.clientHeight||1)
    viewW=cw;viewH=ch
    const w=Math.round(cw*d),h=Math.round(ch*d)
    if(canvas.width!==w)canvas.width=w
    if(canvas.height!==h)canvas.height=h
    g.setTransform(d,0,0,d,0,0)
    g.textBaseline='middle'
  }
  function clear(){
    feed.length=0
    sights.clear()
    canvas.hidden=true
    trail=1
    joined=layout=undefined
    prevSp=0
    ultReadyAt=-Infinity
    tracking = null
  }
  resize()
  function draw(state,me,camera,events,dt,t,lang,weather,track,opts){
    const w=viewW||canvas.clientWidth,h=viewH||canvas.clientHeight
    const zh=lang==='zh-HK', flight=state.flight
    const touch=document.documentElement.classList.contains('pilot-touch')
    const small=w<670||h<460
    const scale=clamp(Math.min(w/1220,h/760),.76,1.25)
    const pad=Math.round(clamp(Math.min(h,w)*.037,12,52))
    const tall=w<640||h>w
    joined??=t
    const age=t-joined
    const cruising=flight&&!state.pvp
    if(!me.hp){ultReadyAt=-Infinity;prevSp=0}
    else{
      if(!cruising&&prevSp<100&&me.sp>=100)ultReadyAt=t
      else if(me.sp<100)ultReadyAt=-Infinity
      prevSp=me.sp
    }
    g.clearRect(0,0,w,h)
    if(opts.clean&&flight)return
    if(me.hp>0&&!cruising)drawLowHpVignette(g,w,h,me.hp,me.maxHp,t,opts.reduced)
    sights.draw(g,state,me,camera,events,dt,t,lang,opts)
    track.draw(g,lang)
    const stop = me.hp ? course(state, track.active) : null
    if (!stop && flight && !track.active && opts.markers) bearing(g, w, h, me, camera, zh)
    g.save()
    g.textBaseline='middle'
    const safe=opts.safe||0
    if(!touch)layout=null
    else if(!layout||layout.cockpit!==opts.cockpit||(!layout.keys&&me.hp)){
      layout={...touchLayout(w,h,opts.cockpit),cockpit:opts.cockpit}
    }
    const {rX,rY,radius,right}=radarLayout(w,h,pad,safe,touch,flight,layout?.guard)
    if (!track.active || w > 610) map.draw(g, state, me, rX, rY, radius, me.yaw, lang, stop)
    const left=touch?Math.max(8,layout.left):w<530?0:pad+106
    const gauge=Math.min(scale,(right-left)/328)
    const cx=clamp(w/2,left+164*gauge,right-164*gauge)
    const clockX=flight?right:cx-164*gauge
    let compassBox=null
    if(!flight){
      fit(g,cx,Math.min(22,h*.022)+safe,gauge,()=>clock(g,state,me,zh))
    }else if(!touch||right-left>=220){
      compassBox=drawCompass(g,cx,Math.min(18,h*.02)+safe,clamp(Math.min(w*.28,right-left-24),0,340),me.yaw,zh,stop,me)
    }
    const menuY=(clockX<pad+98?80:pad)+safe
    if(!touch){
      plate(g,pad,menuY,92,27,ink)
      type(g,'ESC',pad+20,menuY+14,14,blue)
      type(g,zh?'選單':'MENU',pad+65,menuY+14,14,'white')
    }
    const meterX=touch?Math.max(left+3,pad):pad+104
    const inline=clockX>=meterX+151
    const tools=layout?.tools
    const vertical=tools&&tools.height>100
    const x=vertical?tools.right+8:inline?meterX:pad
    const y=inline?pad+safe:touch?vertical?78+safe:tools?.bottom+6||90:menuY+32
    // The short landscape deck reserves a gap below the stick, beside the weapon row.
    const dock=layout?.keys&&w>h&&w<553?Math.min(.9,(layout.keys.left-pad-5)/150):0
    if(dock>0)fit(g,pad,layout.keys.bottom-(opts.diagnostics?52:27)*dock,dock,()=>metrics(g,0,0,state,opts,zh))
    else metrics(g,x,y,state,opts,zh)
    const chipY=inline?menuY+32:y+(opts.diagnostics?56:32)
    const chipH=!touch?drawActionChips(g,pad,chipY,opts,state,zh):0
    const feedY=Math.max(y+(opts.diagnostics?57:35),60+safe,chipH?chipY+chipH+4:0)
    for(const e of events){
      if(e.type!=='kill')continue
      const killer=state.players[e.id],victim=state.players[e.target]
      if(!killer||!victim)continue
      feed.unshift({name:killer.name,target:victim.name,team:killer.team,killerId:e.id,victimId:e.target,weapon:e.weapon||killer.weapon||2,killerRole:killer.role??0,t})
      feed.length=Math.min(4,feed.length)
    }
    while(feed.length&&feed.at(-1).t<t-4.5)feed.pop()
    if(!small&&!(touch&&tall))drawKillFeed(g,feed,pad,feedY,me,state,t,zh)
    if (!me.hp) {
      g.fillStyle = '#130e1c40'
      g.fillRect(0, 0, w, h)
      drawDebrief(g, w, h, me.respawn, opts.loss, zh, touch)
      g.restore()
      return
    }
    trail=Math.max(me.hp/me.maxHp,trail-.48*dt)
    const edge=Math.min(matchLimits.x-Math.abs(me.x),matchLimits.z-Math.abs(me.z),matchLimits.y-me.y)
    const stacked=touch&&vertical&&w<620&&h<712&&!track.active
    const compactY=y+(opts.diagnostics?56:31)
    if(state.airspace)flightWarning(g,w,h,me,camera,state.airspace,zh,stacked?compactY+104:0)
    else if(edge<10){
      plate(g,w/2-102,h*.29,200,28,ink)
      type(g,zh?'空域邊界，請轉向':'AIRSPACE LIMIT • TURN BACK',w/2,h*.29+14,15,gold)
    }
    const compactCockpit=opts.cockpit&&w<900
    const blocked = stop ? [layout?.tools, layout?.keys, layout?.fire, layout?.guard, layout?.stick].filter(Boolean) : null
    const reserve = stop ? (left, top, width, height) => blocked.push({ left, top, right: left + width, bottom: top + height }) : null
    if (reserve) {
      if (!track.active || w > 610) reserve(rX - radius - 4, rY - radius - 4, (radius + 4) * 2, (radius + 4) * 2)
      if (!touch) reserve(pad, menuY, 98, 27 + chipH)
      if (compassBox) blocked.push(compassBox)
      const netH = opts.diagnostics ? 52 : 27
      if (dock > 0) reserve(pad, layout.keys.bottom - netH * dock, 150 * dock, netH * dock)
      else reserve(x, y, 150, netH)
    }
    if(stacked){
      // The sight and the pilot overlap the thumb controls on short phones.
      // Stack readings under the network meter, clear of the model.
      fit(g,Math.max(x,tools.right+8)+146,compactY,1,()=>compact(g,me,zh,cruising,opts,true))
      reserve?.(Math.max(x, tools.right + 8), compactY, 152, 84)
    }else if(touch||w<550||compactCockpit){
      const box=layout||{x:w/2,y:compactCockpit?h*consoleTop-43:h-65,s:Math.min(1,(w-24)/296)}
      fit(g,box.x,box.y,box.s,()=>compact(g,me,zh,cruising,opts))
      reserve?.(box.x - 146 * box.s, box.y, 292 * box.s, 41 * box.s)
    }else{
      const size=opts.cockpit?Math.min(scale,(w*.30-pad)/332):scale
      fit(g,pad,h-pad,size,()=>cruising?velocity(g,me,weather,zh):armor(g,me,zh,t,trail,opts))
      fit(g,w-pad,h-pad,size,()=>weapons(g,me,zh,opts,t))
      reserve?.(0, h - pad - 104 * scale, w, pad + 104 * scale)
    }
    if(ultReadyAt>=0&&t-ultReadyAt<2.6&&!cruising)drawUltCallout(g,w,h,t-ultReadyAt,zh,opts.reduced)
    if (stop) drawCourse(g, stop, me, camera, w, h, { cockpit: opts.cockpit, safe, touch, blocked, tracking: (tracking ??= {}) })
    else tracking = null
    if(!touch&&!compactCockpit){
      hints(g,w,h,pad,opts.cockpit?h*consoleTop:h-pad,age,scale,flight,zh,opts,me.stow,flight&&!!state.airspace)
    }
    g.restore()
  }
  return {draw,resize,clear}
}
