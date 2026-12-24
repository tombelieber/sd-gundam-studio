import {relayAt} from './relay.mjs'
import {normalizeLocale} from './locale.mjs'
import {translate} from './locale-translate.mjs'

const resolveInstLang = (zhOrLang) => typeof zhOrLang === 'string' ? (normalizeLocale(zhOrLang) || 'en') : (zhOrLang ? 'zh-HK' : 'en')

export const blue='#5de8ff', red='#ff6255', ink='#041521cc', gold='#ffd464'
const white='#f6fdff'
export function traceRoundRect(g,x,y,w,h,r=10){
  const rad=Math.max(0,Math.min(r,w/2,h/2))
  g.beginPath()
  if(g.quadraticCurveTo&&rad>0){
    g.moveTo(x+rad,y)
    g.lineTo(x+w-rad,y); g.quadraticCurveTo(x+w,y,x+w,y+rad)
    g.lineTo(x+w,y+h-rad); g.quadraticCurveTo(x+w,y+h,x+w-rad,y+h)
    g.lineTo(x+rad,y+h); g.quadraticCurveTo(x,y+h,x,y+h-rad)
    g.lineTo(x,y+rad); g.quadraticCurveTo(x,y,x+rad,y)
  }else{
    g.moveTo(x,y); g.lineTo(x+w,y); g.lineTo(x+w,y+h); g.lineTo(x,y+h)
  }
  g.closePath()
}
// 2026 iOS Liquid Glass surface: translucent smoked fill + Fresnel top rim.
// Zero clip() / nested save() / per-frame LinearGradient churn for 120 Hz HUD speed.
export function glass(g,x,y,w,h,r=10,fill=null,rim='rgba(255,255,255,0.18)',sheen=true){
  if(w<=0||h<=0)return
  traceRoundRect(g,x,y,w,h,r)
  g.fillStyle=fill||'rgba(7,20,34,0.52)'
  g.fill()
  if(rim&&g.stroke){
    g.strokeStyle=rim
    g.lineWidth=1
    g.stroke()
  }
  if(sheen&&h>=12&&g.beginPath&&g.stroke){
    const inset=Math.max(4,Math.min(r*0.72,w*0.22))
    g.beginPath()
    g.moveTo(x+inset,y+1.25)
    g.lineTo(x+w-inset,y+1.25)
    g.strokeStyle='rgba(255,255,255,0.22)'
    g.lineWidth=1
    g.stroke()
  }
}
export function hairBar(g,x,y,w,h,frac,color,track='rgba(255,255,255,0.15)',glow=false){
  if(w<=0||h<=0)return
  const r=h/2
  if(track){
    traceRoundRect(g,x,y,w,h,r)
    g.fillStyle=track
    g.fill()
  }
  const f=Math.max(0,Math.min(1,frac))
  const fw=w*f
  if(fw<=0.5)return
  const bw=Math.max(h,Math.min(w,fw))
  traceRoundRect(g,x,y,bw,h,r)
  if(glow&&g.stroke){
    const prevAlpha=g.globalAlpha
    g.globalAlpha=prevAlpha*0.32
    g.strokeStyle=color
    g.lineWidth=3
    g.stroke()
    g.globalAlpha=prevAlpha
  }
  g.fillStyle=color
  g.fill()
}
export function plate(g,x,y,w,h,c,k=5){
  if(w<=0)return
  g.beginPath()
  g.moveTo(x+k,y);g.lineTo(x+w+k,y);g.lineTo(x+w,y+h);g.lineTo(x,y+h)
  g.closePath()
  g.fillStyle=c
  g.fill()
}
const WIDE_SCRIPT_RE=/[\u3040-\u30ff\uac00-\ud7af\u0e00-\u0e7f]/
const fontCacheBase=new Map(),fontCacheWide=new Map()
export function fontStyle(n,heavy=false,text=''){
  const wide=typeof text==='string'&&WIDE_SCRIPT_RE.test(text)
  const cache=wide?fontCacheWide:fontCacheBase
  const key=heavy?-n:n
  let cached=cache.get(key)
  if(!cached){
    cached=(heavy?'italic 900 ':'700 ')+n+'px Drive, "PingFang HK", '+(wide?'"Hiragino Sans", "Apple SD Gothic Neo", "Thonburi", ':'')+'sans-serif'
    if(cache.size<256)cache.set(key,cached)
  }
  return cached
}
export function type(g,s,x,y,n,c=white,align='center',max=600,heavy=false){
  if(g.textAlign!==align)g.textAlign=align
  const f=fontStyle(n,heavy,s)
  if(g.font!==f)g.font=f
  g.fillStyle=c
  g.fillText(s,x,y,max)
}

function clashStrip(g, state, self, zh) {
  const code = resolveInstLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const diff = state.score[self.team] - state.score[1-self.team]
  const lead = Math.abs(diff)
  const ot = state.overtime
  const intro = state.time < 5
  const span = intro ? 120 : ot ? 100 : 82
  glass(g,-span,43,span*2,24,12,'rgba(8,22,36,0.58)','rgba(255,255,255,0.22)',true)
  if(diff){
    g.fillStyle=diff>0?blue:red
    g.fillRect(diff>0?-span+6:span-9,48,3,14)
  }
  const gap = !diff
    ? tr('TIED', '平手')
    : diff > 0
      ? tr('LEAD', '領先') + ' ' + lead
      : tr('DOWN', '落後') + ' ' + lead
  const text = intro
    ? tr('TSIM SHA TSUI  /  TEAM KOs', '尖沙咀  /  擊破最多敵機就贏')
    : ot
      ? tr('NEXT LEAD WINS', '下一隊領先就贏')
      : `${tr('CLASH', '九龍激戰')} · ${gap}`
  type(g, text, 0, 55.5, 13.5, white, 'center', span*2-18, ot)
}

export function clock(g,s,p,zh){
  const code = resolveInstLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const secs=Math.ceil(s.remaining)
  for(let i=0;i<2;i++){
    const team=i?1-p.team:p.team
    const x=i?44:-159
    const fill=i?red:blue
    const own=s.owner===team
    const value=Math.floor(s.score[team])
    const tint=i?'rgba(128,36,28,0.44)':'rgba(14,72,102,0.44)'
    glass(g,x,0,115,35,12,tint,own?fill:'rgba(255,255,255,0.22)',true)
    if(s.clash){
      hairBar(g,x+6,30,103,2.5,1,fill,null,own)
    }else{
      hairBar(g,x+6,30,103,3,s.score[team]/100,fill,'rgba(255,255,255,0.16)',own)
    }
    type(g,s.clash?String(value):value+'%',x+(i?32:86),16.5,24,fill,'center',56,true)
    for(const a of s.players){
      if(a.team!==team)continue
      const id=a.id%5
      g.fillStyle=!a.hp?'rgba(120,145,165,0.45)':a.id===p.id?white:fill
      g.fillRect(x+(i?62+9*id:12+9*id),12,6,8)
    }
  }
  glass(g,-40,0,80,38,14,s.overtime?'rgba(179,52,37,0.78)':'rgba(6,20,34,0.68)',s.overtime?'rgba(255,156,140,0.68)':'rgba(255,255,255,0.28)',true)
  type(g,s.overtime?tr('OVERTIME','加時'):Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0'),0,19.5,s.overtime?15:26,white,'center',72,true)
  if(s.clash)return clashStrip(g,s,p,code)
  const defend=s.owner===p.team
  const relay=s.relay?relayAt(s.time):null
  const zone=relay?.zone
  const here=p.hp&&(zone?Math.hypot(p.x-zone.x,p.y+1.6-zone.y,p.z-zone.z)<=zone.r:p.y<=6&&Math.hypot(p.x,p.z)<=11)
  const label='ABC'[relay?.index??0]
  const places=tr(['CENTRAL','TSIM SHA TSUI','WAN CHAI'],['中環','尖沙咀','灣仔'])
  const title=relay?.opens?tr('OPENS IN ','開放倒數 ')+Math.ceil(relay.opens)+'s':
    s.contested?tr('CONTESTED','爭奪中'):defend?tr('DEFEND ','防守 ')+label:
    here?tr('CAPTURING','佔領中'):tr('CAPTURE ','佔領 ')+label
  const size=zone?198:128
  glass(g,-size/2,44,size,24,12,'rgba(8,22,36,0.58)','rgba(255,255,255,0.22)',true)
  type(g,title,zone?-40:0,56.5,14,s.contested||relay?.opens?gold:defend?blue:white,'center',102)
  if(zone)type(g,places[relay.index],54,56.5,12.5,'#add9e5','center',78)
  if(s.capture){
    const width=Math.abs(s.capture)*120
    const ally=(s.capture<0)===(p.team===0)
    hairBar(g,-width/2,69,width,2.5,1,ally?blue:red,null,true)
  }
}

export function armor(g,p,zh,t,trail,opts,hitFx=null){
  const code = resolveInstLang(zh)
  const tr = (en, zhText) => translate(en, zhText, code)
  const low=p.hp<.27*p.maxHp
  const healing=Boolean(p.autoHealing)&&p.hp>0&&p.hp<p.maxHp
  const healPulse=healing?(opts?.reduced?0.85:0.6+0.4*(0.5+0.5*Math.sin(t*5.4))):0
  const hitFlash=hitFx&&hitFx.hitFlash>0.02?hitFx.hitFlash:0
  const shakeX=hitFx&&Number.isFinite(hitFx.shakeX)?hitFx.shakeX:0
  const holding=Boolean(hitFx?.holding)
  const emerald='#5ef2a6'
  const accent=low?red:healing?emerald:p.shield>0?gold:blue
  const width=248
  const hpColor=hitFlash>0.35?'#ff988c':low?red:healing?'#c6ffe2':white
  const boostColor=p.boost<20?gold:blue
  const side=tr(['','L','R','L + R'],['','左','右','雙臂'])[p.guard]
  const tag=p.invuln>0?tr('PROTECTED','保護中'):
    p.guard?tr('GUARD ','防守 ')+side:
    p.shield>0?tr('SHIELD ','護盾 ')+p.shield.toFixed(1):
    healing?tr('+ AUTO-HEAL','+ 自動修復'):p.name
  // Soft smoked backing scrim behind hero HP readout; flashes crimson border + micro-shakes on hit.
  const cardFill=hitFlash>0.04?`rgba(${Math.round(4+62*hitFlash)},16,28,${(0.36+0.2*hitFlash).toFixed(2)})`:'rgba(4,16,28,0.34)'
  const cardRim=hitFlash>0.04?`rgba(255,92,82,${(0.24+0.68*hitFlash).toFixed(2)})`:'rgba(255,255,255,0.12)'
  glass(g,-10+shakeX,-72,width+20,82,16,cardFill,cardRim,false)
  type(g,Math.round(p.hp),2+shakeX,-52,40,hitFlash>0.35?'#ffb4aa':low?red:healing?'#d8ffea':white,'left',84,true)
  type(g,'/ '+p.maxHp,(width>100?74:70)+shakeX,-48,16,'rgba(226,242,252,0.78)','left')
  // Floating -dmg chunk callout right beside HP numbers on incoming hit.
  if(hitFx&&hitFx.lastDmg>0&&hitFx.hitAge>=0&&hitFx.hitAge<0.78){
    const alpha=Math.max(0,Math.min(1,(0.78-hitFx.hitAge)/0.36))
    const rise=opts?.reduced?0:Math.min(14,hitFx.hitAge*24)
    if(g.save){g.save();g.globalAlpha=alpha}
    type(g,`-${hitFx.lastDmg}`,134+shakeX,-54-rise,16,'#ff7c70','left',68,true)
    if(g.restore)g.restore()
  }
  const tagText=String(tag||'')
  if(tagText){
    if(low||p.guard||p.shield>0||p.invuln>0||healing){
      const fill=low?'rgba(255,98,85,0.22)':healing?`rgba(24,116,74,${(0.24+0.14*healPulse).toFixed(2)})`:'rgba(93,232,255,0.18)'
      const rim=low?'rgba(255,130,120,0.52)':healing?`rgba(94,242,166,${(0.45+0.35*healPulse).toFixed(2)})`:'rgba(140,240,255,0.42)'
      glass(g,width-96+shakeX,-61,96,20,10,fill,rim,false)
      type(g,tagText,width-48+shakeX,-51,11,low?'#ffd8d4':healing?'#b8ffda':accent,'center',88,false)
    }else{
      type(g,tagText,width+shakeX,-50,14,'rgba(232,246,255,0.88)','right',120,false)
    }
  }
  const barY=-29, barH=10
  const trailColor=holding?'rgba(255,255,255,0.95)':'rgba(255,172,130,0.76)'
  hairBar(g,shakeX,barY,width,barH,trail,trailColor,'rgba(8,22,36,0.46)',holding)
  hairBar(g,shakeX,barY,width,barH,p.hp/Math.max(1,p.maxHp),hpColor,null,low||healing||hitFlash>0.25)
  if(healing){
    if(g.save){g.save();g.globalAlpha=0.35+0.4*healPulse}
    hairBar(g,shakeX,barY,width,barH,p.hp/Math.max(1,p.maxHp),emerald,null,true)
    if(g.restore)g.restore()
  }
  if(g.fillRect){
    g.fillStyle='rgba(4,14,24,0.45)'
    for(let i=1;i<10;i++)g.fillRect(Math.round(width*i/10)+shakeX,barY+1,1,barH-2)
  }
  // Soft specular edge over HP bar (flashes sharp crimson on damage)
  if(g.stroke){
    traceRoundRect(g,0.5+shakeX,barY+0.5,width-1,barH-1,barH/2)
    g.strokeStyle=hitFlash>0.04?`rgba(255,92,82,${(0.45+0.52*hitFlash).toFixed(2)})`:low?'rgba(255,112,96,0.55)':healing?`rgba(94,242,166,${(0.45+0.35*healPulse).toFixed(2)})`:'rgba(255,255,255,0.24)'
    g.lineWidth=hitFlash>0.2?1.8:1
    g.stroke()
  }
  const by=-11
  type(g,tr('BOOST','推進'),2+shakeX,by+2,11,boostColor,'left',42)
  hairBar(g,44+shakeX,by-1,width-82,5,p.boost/100,boostColor,'rgba(255,255,255,0.16)',p.boost<20)
  type(g,Math.floor(p.boost)+'%',width+shakeX,by+2,12,boostColor,'right',34)
  if(low||hitFlash>0.12){
    const pulse=hitFlash>0.12?hitFlash:(opts?.reduced?0.85:0.55+0.45*Math.cos(t*6))
    if(g.save){g.save(); g.globalAlpha=pulse}
    hairBar(g,shakeX,barY-4,width,2,1,red,null,true)
    if(g.restore)g.restore()
  }else if(healing){
    if(g.save){g.save(); g.globalAlpha=0.5+0.45*healPulse}
    hairBar(g,shakeX,barY-4,width,2,p.hp/Math.max(1,p.maxHp),emerald,null,true)
    if(g.restore)g.restore()
  }
}

const hintTextWidthCache=new Map()
function measureHintText(g,str){
  const key=`${g.font}|${str}`
  let w=hintTextWidthCache.get(key)
  if(w!==undefined)return w
  w=g.measureText(str).width
  if(hintTextWidthCache.size<256)hintTextWidthCache.set(key,w)
  return w
}

// Key legends appear at deployment and then clear the center. The italic
// numeric face is reserved for readings, so key tips stay legible at speed.
export function hints(g,w,h,pad,y,age,scale,flight,zh,opts,stow,chart=false){
  if(!opts.hints||opts.cockpit||opts.scope?.open>.2||age>=14||h<420||w<670)return
  const code=resolveInstLang(zh)
  const tr=(en,zhText)=>translate(en,zhText,code)
  const later=age>=6.5
  const view=opts.cockpit?tr('3P View','切第三身'):tr('1P Cockpit','第一身')
  const shieldTip=code==='en'?'Shield':tr('SHIELD','被動盾')
  const row=later?
    [['Q',tr('Ult','全彈')],['R',tr('Bank','換裝')],['E',tr('Guard','開關舉盾')],['F',tr('Skill','角色技能')],['G',shieldTip]]:
    [['SHIFT',tr('Boost','推進')],['SPACE',tr('Up','上升')],['CTRL',tr('Down','下降')],['V',view]]
  const rmbLabel=opts.weapon===5?tr('Scope','狙擊鏡'):tr('Soft Aim','輔助自瞄')
  const row2=later?
    [['ENTER',tr('Chat','對話')],['M',tr('Map','雷達圖')],['B',tr('Lens','切鏡')],...(flight?[['H',tr('Hide HUD','隱藏介面')]]:[['T',tr('Ping','標記')]])]:
    [['WASD',tr('Move','移動')],...(flight?[['C',tr('Comm','動作')],['M',tr('Map','地圖')]]:
      [['RMB',rmbLabel],['LMB',tr('Fire','攻擊')],['M',tr('Map','地圖')]])]
  if(opts.online)row2.push(['TAB',tr('Room','房間')])
  const room=opts.cockpit?w*.6:w-676*scale-2*pad
  const size=Math.min(scale,room/340)
  if(size<.7)return
  g.save()
  g.translate(w/2,y)
  g.scale(size,size)
  g.globalAlpha=Math.min(1,14-age)
  g.font='700 13px Drive, "PingFang HK", sans-serif'
  for(const [i,items] of [row,row2].entries()){
    const labels=items.map(([key,text])=>{
      const keyWidth=measureHintText(g,key)+11
      const width=keyWidth+measureHintText(g,text)+18
      return {key,text,keyWidth,width}
    })
    const span=labels.reduce((sum,item)=>sum+item.width,0)
    let at=-span/2
    const top=-60+i*30
    glass(g,at-6,top,span+12,26,13)
    for(const item of labels){
      glass(g,at,top+4,item.keyWidth,18,6,'rgba(255,255,255,0.12)','rgba(255,255,255,0.2)',false)
      type(g,item.key,at+item.keyWidth/2,top+13,12,blue)
      type(g,item.text,at+item.keyWidth+5,top+13,12,white,'left')
      at+=item.width
    }
  }
  g.restore()
}

function delay(ms){
  if(!Number.isFinite(ms)||ms<0)return '—'
  return ms<1?'<1 ms':Math.round(ms)+' ms'
}

// Only the transport knows which local trigger produced an authoritative shot.
// Never substitute a command acknowledgement or an assumed network location.
export function networkReadout(state,online){
  const code=state.edgeColo
  const edge=online&&typeof code==='string'&&/^[A-Z]{3}$/.test(code)?code:'—'
  return {edge,shot:online?delay(state.shotMs):'—'}
}

export function readings(state,opts,zh){
  const code=resolveInstLang(zh)
  const online=opts.online??(state.rtt!=null)
  const ping=online&&state.rtt>0?delay(state.rtt):'—'
  const fps=Number.isFinite(opts.fps)&&opts.fps>0?Math.round(opts.fps):'—'
  const tail=Number.isFinite(opts.p95)&&opts.p95>0?opts.p95.toFixed(1)+' ms':'—'
  const tier=translate(['LOW','MED','HIGH'],['低','中','高'],code)[opts.quality]??'—'
  return {fps,ping,online,tail,tier}
}

const label='#b5d0df'
const detail='#081b2be9'

// Preserve the same footprint on narrow touch screens and in the cockpit.
function advanced(g,x,y,{fps,ping,tail,tier},{edge,shot},zh){
  const code=resolveInstLang(zh)
  const tr=(en,zhText)=>translate(en,zhText,code)
  glass(g,x,y,152,54,12)
  type(g,fps,x+30,y+11,15,white,'right',24)
  type(g,'FPS',x+34,y+11,10,label,'left')
  type(g,tier,x+75,y+11,11,blue,'center',30)
  if(g.fillRect){
    g.fillStyle='rgba(255,255,255,0.18)'
    g.fillRect(x+95,y+5,1,11)
    g.fillRect(x+10,y+21,132,1)
  }
  type(g,tr('EDGE','接入'),x+100,y+11,10,label,'left',22)
  type(g,edge,x+144,y+11,12,edge==='—'?label:white,'right',22)
  function column(cx,key,value,tint){
    type(g,key,x+cx,y+30,10,label,'center',44)
    type(g,value,x+cx,y+44,13,value==='—'?label:tint,'center',44)
  }
  column(27,'P95',tail,white)
  column(76,tr('INPUT ACK','輸入確認'),ping,white)
  column(125,tr('SHOT ACK','開火確認'),shot,blue)
  if(g.fillRect){
    g.fillStyle='rgba(255,255,255,0.16)'
    g.fillRect(x+51,y+26,1,21)
    g.fillRect(x+101,y+26,1,21)
  }
}

// Input ACK measures a command round trip including server scheduling.
// Shot ACK ends at the matching authoritative local discharge event.
// Default telemetry floats box-free with subtle text shadow (Overwatch 2 style).
export function metrics(g,x,y,state,opts,zh,lang){
  const code=lang?normalizeLocale(lang):resolveInstLang(zh)
  const tr=(en,zhText)=>translate(en,zhText,code)
  const data=readings(state,opts,code)
  const {fps,ping,online,tail,tier}=data
  const reconnecting=Boolean(opts.reconnecting)
  if(online&&!reconnecting&&opts.diagnostics){
    advanced(g,x,y,data,networkReadout(state,online),code)
    return
  }
  type(g,fps,x+24,y+14,15,white,'right',28)
  type(g,'FPS',x+28,y+14,11,'rgba(220,238,248,0.78)','left')
  if(g.fillRect){
    g.fillStyle='rgba(255,255,255,0.28)'
    g.fillRect(x+56,y+7,1,13)
  }
  if(reconnecting){
    traceRoundRect(g,x+68,y+11,6,6,3)
    g.fillStyle=gold
    g.fill()
    const statusLabel=translate('RECONNECTING','重新連線中',code)
    type(g,statusLabel,x+80,y+14,12,gold,'left',68)
  }else if(online){
    type(g,tr('INPUT ACK','輸入確認'),x+64,y+14,10,'rgba(216,236,248,0.78)','left',42)
    type(g,ping,x+142,y+14,14,white,'right',36)
  }else{
    traceRoundRect(g,x+68,y+11,6,6,3)
    g.fillStyle=blue
    g.fill()
    type(g,tr('LOCAL','本機'),x+104,y+14,13,blue)
  }
  if(opts.diagnostics){
    glass(g,x,y+28,148,22,11)
    type(g,'P95',x+10,y+39,11,label,'left')
    type(g,tail,x+38,y+39,13,opts.hitches>0?gold:white,'left',52)
    if(opts.hitches>0)type(g,'×'+opts.hitches,x+109,y+39,11,red,'right',22)
    type(g,tier,x+138,y+39,12,blue,'right',28)
  }
}
