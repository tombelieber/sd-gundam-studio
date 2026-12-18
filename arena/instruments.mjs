import {relayAt} from './relay.mjs'

export const blue='#5de8ff', red='#ff6255', ink='#041521df', gold='#ffd464'
const white='#f6fdff'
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
  g.textAlign=align
  g.fillStyle=c
  g.font=fontStyle(n,heavy)
  g.fillText(s,x,y,max)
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
  const accent=low?red:p.shield>0?gold:blue
  const gradient=g.createLinearGradient(0,0,272,0)
  gradient.addColorStop(0,'#061521f5')
  gradient.addColorStop(1,'#092138ba')
  plate(g,0,-94,264,94,gradient,16)
  plate(g,1,-94,4,94,accent,16)
  type(g,p.hp,26,-70,36,low?red:white,'left',70,true)
  type(g,'/ '+p.maxHp,88,-67,18,'#cae1ef','left')
  const side=(zh?['','左','右','雙臂']:['','L','R','L + R'])[p.guard]
  const tag=p.invuln>0?(zh?'保護中':'PROTECTED'):
    p.guard?(zh?'防守  ':'GUARD  ')+side:
    p.shield>0?(zh?'護盾 ':'SHIELD ')+p.shield.toFixed(1):p.name
  type(g,tag,256,-69,16,accent,'right',111)
  const start=21,length=232
  plate(g,start,-49,length,13,'#385165',2)
  plate(g,start,-49,length*trail,13,'#ffad82',2)
  plate(g,start,-49,length*p.hp/p.maxHp,13,low?red:white,2)
  for(let i=1;i<10;i++)plate(g,start+i*length/10,-49,2,13,'#0d2334',2)
  const color=p.boost<20?gold:blue
  type(g,zh?'推進':'BOOST',17,-18,14,color,'left',35)
  plate(g,60,-22,149,8,'#365167',1)
  plate(g,60,-22,1.49*p.boost,8,color,1)
  type(g,Math.floor(p.boost)+'%',249,-18,14,color,'right')
  if(low){
    g.globalAlpha=opts.reduced?.8:.56+.28*Math.cos(t*6)
    plate(g,16,-94,264,2,red,0)
    g.globalAlpha=1
  }
}

// Key legends appear at deployment and then clear the center. The italic
// numeric face is reserved for readings, so key tips stay legible at speed.
export function hints(g,w,h,pad,y,age,scale,flight,zh,opts,stow,chart=false){
  if(!opts.hints||opts.cockpit||age>=14||h<420||w<670)return
  const later=age>=6.5
  const view=opts.cockpit?(zh?'第三身':'External'):(zh?'駕駛艙':'Cockpit')
  const row=later?
    [['Q',zh?'換組':'Bank'],['R',zh?'切換':'Swap'],['F',zh?'防守':'Guard'],['G',(zh?'盾 ':'Side ')+(zh?['','左','右','雙']:['','L','R','LR'])[opts.cover||1]],['X',stow?(zh?'拔槍':'Draw'):(zh?'收起':'Stow')]]:
    [['SHIFT',zh?'推進':'Boost'],['SPACE',zh?'上升':'Up'],['CTRL / C',zh?'下降':'Down'],['V',view]]
  const row2=later?
    [['V',view],['B',zh?'外部鏡頭':'Lens'],...(flight?[['H',zh?'隱藏介面':'Hide HUD']]:[['T',zh?'標記':'Ping']])]:
    [['WASD',zh?'移動':'Move'],...(flight?[['B',zh?'切鏡':'Lens'],['H',zh?'隱藏介面':'Hide HUD']]:
      [['RMB',zh?'鎖定':'Lock'],['LMB',zh?'攻擊':'Fire']])]
  if(opts.online)row2.push(['TAB',zh?'房間':'Room'])
  if(chart)row2.push(['M',zh?'地圖':'Map'])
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
    plate(g,at-6,top,span+6,27,'#081b2cde',4)
    for(const item of labels){
      plate(g,at,top+5,item.keyWidth,17,'#315267',2)
      type(g,item.key,at+item.keyWidth/2+1,top+14,13,blue)
      type(g,item.text,at+item.keyWidth+5,top+14,13,white,'left')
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
  plate(g,x,y,146,19,ink,3)
  type(g,fps,x+30,y+10,16,white,'right',24)
  type(g,'FPS',x+34,y+10,11,label,'left')
  type(g,tier,x+74,y+10,12,blue,'center',30)
  plate(g,x+94,y+4,1,11,'#69899f',1)
  type(g,zh?'接入':'EDGE',x+98,y+10,11,label,'left',20)
  type(g,edge,x+140,y+10,13,edge==='—'?label:white,'right',20)
  plate(g,x-2,y+21,146,31,detail,4)
  function column(cx,key,value,tint){
    type(g,key,x+cx+1,y+29,11,label,'center',42)
    type(g,value,x+cx-1,y+44,14,value==='—'?label:tint,'center',42)
  }
  column(25,'P95',tail,white)
  column(73,zh?'輸入確認':'INPUT ACK',ping,white)
  column(121,zh?'開火確認':'SHOT ACK',shot,blue)
  plate(g,x+48,y+25,1,22,'#54788c',2)
  plate(g,x+96,y+25,1,22,'#54788c',2)
}

// Input ACK measures a command round trip including server scheduling.
// Shot ACK ends at the matching authoritative local discharge event.
export function metrics(g,x,y,state,opts,zh){
  const data=readings(state,opts,zh)
  const {fps,ping,online,tail,tier}=data
  if(online&&opts.diagnostics){
    advanced(g,x,y,data,networkReadout(state,online),zh)
    return
  }
  plate(g,x,y,146,27,ink,4)
  type(g,fps,x+31,y+14,17,white,'right',25)
  type(g,'FPS',x+35,y+14,12,label,'left')
  plate(g,x+59,y+6,1,15,'#6e94a7',2)
  if(online){
    type(g,zh?'輸入確認':'INPUT ACK',x+66,y+14,11,label,'left',39)
    type(g,ping,x+140,y+14,15,white,'right',33)
  }else{
    plate(g,x+75,y+11,5,5,blue,1)
    type(g,zh?'本機':'LOCAL',x+107,y+14,14,blue)
  }
  if(opts.diagnostics){
    plate(g,x-2,y+29,146,23,detail,4)
    type(g,'P95',x+9,y+41,12,label,'left')
    type(g,tail,x+37,y+41,14,opts.hitches>0?gold:white,'left',52)
    if(opts.hitches>0)type(g,'×'+opts.hitches,x+107,y+41,12,red,'right',22)
    type(g,tier,x+138,y+41,13,blue,'right',28)
  }
}
