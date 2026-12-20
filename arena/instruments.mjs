import {relayAt} from './relay.mjs'
import {translate} from './locale-translate.mjs'

export const blue='#5de8ff', red='#ff6255', ink='#041521df', gold='#ffd464'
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
// 2026 iOS Liquid Glass surface: translucent smoked fill + Fresnel top sheen + specular rim.
export function glass(g,x,y,w,h,r=10,fill=null,rim='rgba(255,255,255,0.18)',sheen=true){
  if(w<=0||h<=0)return
  if(g.save)g.save()
  traceRoundRect(g,x,y,w,h,r)
  if(fill){
    g.fillStyle=fill
  }else if(g.createLinearGradient){
    const grad=g.createLinearGradient(x,y,x,y+h)
    grad.addColorStop(0,'rgba(14,34,54,0.44)')
    grad.addColorStop(1,'rgba(5,15,26,0.32)')
    g.fillStyle=grad
  }else{
    g.fillStyle='rgba(8,22,36,0.42)'
  }
  g.fill()
  if(sheen&&g.createLinearGradient&&g.clip&&g.fillRect){
    g.save()
    traceRoundRect(g,x,y,w,h,r)
    g.clip()
    const light=g.createLinearGradient(x,y,x,y+h*0.42)
    light.addColorStop(0,'rgba(255,255,255,0.14)')
    light.addColorStop(1,'rgba(255,255,255,0)')
    g.fillStyle=light
    g.fillRect(x,y,w,h*0.42)
    g.restore()
  }
  if(rim&&g.stroke){
    traceRoundRect(g,x+0.5,y+0.5,w-1,h-1,Math.max(0,r-0.5))
    g.strokeStyle=rim
    g.lineWidth=1
    g.stroke()
  }
  if(g.restore)g.restore()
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
  if(g.save&&glow){
    g.save()
    g.shadowColor=color
    g.shadowBlur=8
  }
  traceRoundRect(g,x,y,Math.max(h,Math.min(w,fw)),h,r)
  g.fillStyle=color
  g.fill()
  if(g.restore&&glow)g.restore()
}
export function plate(g,x,y,w,h,c,k=5){
  if(w<=0)return
  g.beginPath()
  g.moveTo(x+k,y);g.lineTo(x+w+k,y);g.lineTo(x+w,y+h);g.lineTo(x,y+h)
  g.closePath()
  g.fillStyle=c
  g.fill()
}
export function fontStyle(n,heavy=false){
  return (heavy?'italic 900 ':'700 ')+n+'px Drive, "PingFang HK", sans-serif'
}
export function type(g,s,x,y,n,c=white,align='center',max=600,heavy=false){
  if(g.save){
    g.save()
    g.shadowColor='rgba(2,10,20,0.72)'
    g.shadowBlur=6
    g.shadowOffsetX=0
    g.shadowOffsetY=1
  }
  g.textAlign=align
  g.fillStyle=c
  g.font=fontStyle(n,heavy)
  g.fillText(s,x,y,max)
  if(g.restore)g.restore()
}

function clashStrip(g, state, self, zh) {
  const diff = state.score[self.team] - state.score[1-self.team]
  const lead = Math.abs(diff)
  const ot = state.overtime
  const intro = state.time < 5
  const span = intro ? 116 : ot ? 96 : 76
  plate(g,-span,42,span*2,25,ink,4)
  if(diff)plate(g,diff>0?-span:span-4,42,4,25,diff>0?blue:red,1)
  const gap = !diff
    ? (zh ? '平手' : 'TIED')
    : diff > 0
      ? (zh ? `領先 ${lead}` : `LEAD ${lead}`)
      : (zh ? `落後 ${lead}` : `DOWN ${lead}`)
  const text = intro
    ? (zh ? '尖沙咀  /  擊破最多敵機就贏' : 'TSIM SHA TSUI  /  TEAM KOs')
    : ot
      ? (zh ? `下一隊領先就贏` : `NEXT LEAD WINS`)
      : (zh ? `九龍激戰 · ${gap}` : `CLASH · ${gap}`)
  type(g, text, 0, 55, 15, white, 'center', span*2-16, ot)
}

export function clock(g,s,p,zh){
  const secs=Math.ceil(s.remaining)
  for(let i=0;i<2;i++){
    const team=i?1-p.team:p.team
    const x=i?43:-161
    const fill=i?red:blue
    const own=s.owner===team
    const value=Math.floor(s.score[team])
    const flank=g.createLinearGradient(x+(i?115:0),0,x+(i?0:115),0)
    flank.addColorStop(0,i?'#913824c9':'#104a65c9')
    flank.addColorStop(.74,ink)
    plate(g,x,0,115,35,flank)
    if(s.clash)plate(g,x+2,34,113,3,fill,1)
    else{
      plate(g,x+2,34,113,4,'#163044',1)
      plate(g,x+2+(i?0:113*(1-s.score[team]/100)),34,113*s.score[team]/100,4,fill,1)
    }
    type(g,s.clash?String(value):value+'%',x+(i?32:89),18,25,fill,'center',56,true)
    for(const a of s.players){
      if(a.team!==team)continue
      const id=a.id%5
      plate(g,x+(i?62+9*id:13+9*id),13,6,9,!a.hp?'#597182':a.id===p.id?white:fill,2)
    }
    if(own)plate(g,x+4,0,115,2,fill,1)
  }
  plate(g,-40,0,80,38,s.overtime?'#b33425':ink)
  type(g,s.overtime?(zh?'加時':'OVERTIME'):Math.floor(secs/60)+':'+String(secs%60).padStart(2,'0'),2,19,s.overtime?17:28,white,'center',73,true)
  if(s.clash)return clashStrip(g,s,p,zh)
  const defend=s.owner===p.team
  const relay=s.relay?relayAt(s.time):null
  const zone=relay?.zone
  const here=p.hp&&(zone?Math.hypot(p.x-zone.x,p.y+1.6-zone.y,p.z-zone.z)<=zone.r:p.y<=6&&Math.hypot(p.x,p.z)<=11)
  const label='ABC'[relay?.index??0]
  const places=zh?['中環','尖沙咀','灣仔']:['CENTRAL','TSIM SHA TSUI','WAN CHAI']
  const title=relay?.opens?(zh?'開放倒數 ':'OPENS IN ')+Math.ceil(relay.opens)+'s':
    s.contested?(zh?'爭奪中':'CONTESTED'):defend?(zh?'防守 '+label+' 點':'DEFEND '+label):
    here?(zh?'佔領中':'CAPTURING'):zh?'佔領 '+label+' 點':'CAPTURE '+label
  const size=zone?194:124
  plate(g,-size/2-2,44,size,24,ink)
  type(g,title,zone?-40:1,56,15,s.contested||relay?.opens?gold:defend?blue:white,'center',100)
  if(zone)type(g,places[relay.index],53,56,13,'#add9e5','center',79)
  if(s.capture){
    const width=Math.abs(s.capture)*124
    const ally=(s.capture<0)===(p.team===0)
    plate(g,-63+(124-width)/2,68,width,3,ally?blue:red,1)
  }
}

export function armor(g,p,zh,t,trail,opts){
  const low=p.hp<.27*p.maxHp
  const healing=Boolean(p.autoHealing)&&p.hp>0&&p.hp<p.maxHp
  const healPulse=healing?(opts?.reduced?0.85:0.6+0.4*(0.5+0.5*Math.sin(t*5.4))):0
  const emerald='#5ef2a6'
  const accent=low?red:healing?emerald:p.shield>0?gold:blue
  const width=248
  const hpColor=low?red:healing?'#c6ffe2':white
  const boostColor=p.boost<20?gold:blue
  const side=(zh?['','左','右','雙臂']:['','L','R','L + R'])[p.guard]
  const tag=p.invuln>0?(zh?'保護中':'PROTECTED'):
    p.guard?(zh?'防守 ':'GUARD ')+side:
    p.shield>0?(zh?'護盾 ':'SHIELD ')+p.shield.toFixed(1):
    healing?(zh?'+ 自動修復':'+ AUTO-HEAL'):p.name
  // Overwatch 2 / Marvel Rivals box-free hero HP anchored over sleek rounded glass bars.
  type(g,Math.round(p.hp),2,-52,40,low?red:healing?'#d8ffea':white,'left',84,true)
  type(g,'/ '+p.maxHp,width>100?74:70,-48,16,'rgba(226,242,252,0.78)','left')
  const tagText=String(tag||'')
  if(tagText){
    if(low||p.guard||p.shield>0||p.invuln>0||healing){
      const fill=low?'rgba(255,98,85,0.22)':healing?`rgba(24,116,74,${(0.24+0.14*healPulse).toFixed(2)})`:'rgba(93,232,255,0.18)'
      const rim=low?'rgba(255,130,120,0.52)':healing?`rgba(94,242,166,${(0.45+0.35*healPulse).toFixed(2)})`:'rgba(140,240,255,0.42)'
      glass(g,width-96,-61,96,20,10,fill,rim,false)
      type(g,tagText,width-48,-51,11,low?'#ffd8d4':healing?'#b8ffda':accent,'center',88,false)
    }else{
      type(g,tagText,width,-50,14,'rgba(232,246,255,0.88)','right',120,false)
    }
  }
  const barY=-29, barH=9
  hairBar(g,0,barY,width,barH,trail,'rgba(255,188,142,0.68)','rgba(8,22,36,0.42)',false)
  hairBar(g,0,barY,width,barH,p.hp/p.maxHp,hpColor,null,low||healing)
  if(healing){
    if(g.save){g.save();g.globalAlpha=0.35+0.4*healPulse}
    hairBar(g,0,barY,width,barH,p.hp/p.maxHp,emerald,null,true)
    if(g.restore)g.restore()
  }
  if(g.fillRect){
    g.fillStyle='rgba(4,14,24,0.45)'
    for(let i=1;i<10;i++)g.fillRect(Math.round(width*i/10),barY+1,1,barH-2)
  }
  hairBar(g,0,barY,width,barH,0,'transparent',null,false)
  // Soft specular edge over HP bar
  if(g.stroke){
    traceRoundRect(g,0.5,barY+0.5,width-1,barH-1,barH/2)
    g.strokeStyle=low?'rgba(255,112,96,0.55)':healing?`rgba(94,242,166,${(0.45+0.35*healPulse).toFixed(2)})`:'rgba(255,255,255,0.24)'
    g.lineWidth=1
    g.stroke()
  }
  const by=-11
  type(g,zh?'推進':'BOOST',2,by+2,11,boostColor,'left',38)
  hairBar(g,44,by-1,width-82,5,p.boost/100,boostColor,'rgba(255,255,255,0.16)',p.boost<20)
  type(g,Math.floor(p.boost)+'%',width,by+2,12,boostColor,'right',34)
  if(low){
    const pulse=opts?.reduced?0.85:0.55+0.45*Math.cos(t*6)
    if(g.save){g.save(); g.globalAlpha=pulse}
    hairBar(g,0,barY-4,width,2,1,red,null,true)
    if(g.restore)g.restore()
  }else if(healing){
    if(g.save){g.save(); g.globalAlpha=0.5+0.45*healPulse}
    hairBar(g,0,barY-4,width,2,p.hp/p.maxHp,emerald,null,true)
    if(g.restore)g.restore()
  }
}

// Key legends appear at deployment and then clear the center. The italic
// numeric face is reserved for readings, so key tips stay legible at speed.
export function hints(g,w,h,pad,y,age,scale,flight,zh,opts,stow,chart=false){
  if(!opts.hints||opts.cockpit||opts.scope?.open>.2||age>=14||h<420||w<670)return
  const later=age>=6.5
  const view=opts.cockpit?(zh?'第三身':'External'):(zh?'駕駛艙':'Cockpit')
  const row=later?
    [['Q',zh?'全彈':'Ult'],['R',zh?'換裝':'Bank'],['E',zh?'舉盾擋':'Guard'],['F',zh?'光束盾':'Shield'],['C',zh?'動作輪':'Comm']]:
    [['SHIFT',zh?'推進':'Boost'],['SPACE',zh?'上升':'Up'],['CTRL',zh?'下降':'Down'],['V',view]]
  const rmbLabel=opts.weapon===5?(zh?'狙擊鏡':'Scope'):(zh?'鎖定':'Lock')
  const row2=later?
    [['ENTER',zh?'對話':'Chat'],['M',zh?'雷達圖':'Map'],['B',zh?'切鏡':'Lens'],...(flight?[['H',zh?'隱藏介面':'Hide HUD']]:[['T',zh?'標記':'Ping']])]:
    [['WASD',zh?'移動':'Move'],...(flight?[['C',zh?'動作':'Comm'],['M',zh?'地圖':'Map']]:
      [['RMB',rmbLabel],['LMB',zh?'攻擊':'Fire'],['M',zh?'地圖':'Map']])]
  if(opts.online)row2.push(['TAB',zh?'房間':'Room'])
  const room=opts.cockpit?w*.6:w-676*scale-2*pad
  const size=Math.min(scale,room/340)
  if(size<.7)return
  g.save()
  g.translate(w/2,y)
  g.scale(size,size)
  g.globalAlpha=Math.min(1,14-age)
  for(const [i,items] of [row,row2].entries()){
    const labels=items.map(([key,text])=>{
      g.font='700 13px Drive, "PingFang HK", sans-serif'
      const keyWidth=g.measureText(key).width+11
      const width=keyWidth+g.measureText(text).width+18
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
  const online=opts.online??(state.rtt!=null)
  const ping=online&&state.rtt>0?delay(state.rtt):'—'
  const fps=Number.isFinite(opts.fps)&&opts.fps>0?Math.round(opts.fps):'—'
  const tail=Number.isFinite(opts.p95)&&opts.p95>0?opts.p95.toFixed(1)+' ms':'—'
  const tier=(zh?['低','中','高']:['LOW','MED','HIGH'])[opts.quality]??'—'
  return {fps,ping,online,tail,tier}
}

const label='#b5d0df'
const detail='#081b2be9'

// Preserve the same footprint on narrow touch screens and in the cockpit.
function advanced(g,x,y,{fps,ping,tail,tier},{edge,shot},zh){
  glass(g,x,y,152,54,12)
  type(g,fps,x+30,y+11,15,white,'right',24)
  type(g,'FPS',x+34,y+11,10,label,'left')
  type(g,tier,x+75,y+11,11,blue,'center',30)
  if(g.fillRect){
    g.fillStyle='rgba(255,255,255,0.18)'
    g.fillRect(x+95,y+5,1,11)
    g.fillRect(x+10,y+21,132,1)
  }
  type(g,zh?'接入':'EDGE',x+100,y+11,10,label,'left',22)
  type(g,edge,x+144,y+11,12,edge==='—'?label:white,'right',22)
  function column(cx,key,value,tint){
    type(g,key,x+cx,y+30,10,label,'center',44)
    type(g,value,x+cx,y+44,13,value==='—'?label:tint,'center',44)
  }
  column(27,'P95',tail,white)
  column(76,zh?'輸入確認':'INPUT ACK',ping,white)
  column(125,zh?'開火確認':'SHOT ACK',shot,blue)
  if(g.fillRect){
    g.fillStyle='rgba(255,255,255,0.16)'
    g.fillRect(x+51,y+26,1,21)
    g.fillRect(x+101,y+26,1,21)
  }
}

// Input ACK measures a command round trip including server scheduling.
// Shot ACK ends at the matching authoritative local discharge event.
// Default telemetry floats box-free with subtle text shadow (Overwatch 2 style).
export function metrics(g,x,y,state,opts,zh,lang=zh?'zh-HK':'en'){
  const data=readings(state,opts,zh)
  const {fps,ping,online,tail,tier}=data
  const reconnecting=Boolean(opts.reconnecting)
  if(online&&!reconnecting&&opts.diagnostics){
    advanced(g,x,y,data,networkReadout(state,online),zh)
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
    const statusLabel=translate('RECONNECTING','重新連線中',lang)
    type(g,statusLabel,x+80,y+14,12,gold,'left',68)
  }else if(online){
    type(g,zh?'輸入確認':'INPUT ACK',x+64,y+14,10,'rgba(216,236,248,0.78)','left',42)
    type(g,ping,x+142,y+14,14,white,'right',36)
  }else{
    traceRoundRect(g,x+68,y+11,6,6,3)
    g.fillStyle=blue
    g.fill()
    type(g,zh?'本機':'LOCAL',x+104,y+14,13,blue)
  }
  if(opts.diagnostics){
    glass(g,x,y+28,148,22,11)
    type(g,'P95',x+10,y+39,11,label,'left')
    type(g,tail,x+38,y+39,13,opts.hitches>0?gold:white,'left',52)
    if(opts.hitches>0)type(g,'×'+opts.hitches,x+109,y+39,11,red,'right',22)
    type(g,tier,x+138,y+39,12,blue,'right',28)
  }
}
