import * as T from 'three'

const ice='#74f7fa',white='#eaffff',amber='#ffbc53',emerald='#79ffad'
const clamp=T.MathUtils.clamp
const deg=T.MathUtils.radToDeg

export function readings(p, angles, locked=p.target>=0){
  const heading=Math.round(deg(-angles.y))%360
  return {
    speed: Math.round(Math.hypot(p.vx,p.vy,p.vz)*18),
    altitude: Math.round((p.y+3)*5),
    climb: Math.round(p.vy*5),
    heading: (heading+360)%360,
    boost: Math.round(p.boost),
    health: Math.round(100*p.hp/p.maxHp),
    hud: p.stow ? 'SAFE' : p.guard ? 'GRD' : locked ? 'LOCK' : 'NAV'
  }
}

function draw(g,f){
  function line(x,y,w,h,c){ g.fillStyle=c;g.fillRect(x,y,w,h) }
  function type(s,x,y,n,color=white,side='center'){
    g.font='700 '+n+'px Drive, sans-serif'
    g.fillStyle=color
    g.textAlign=side
    g.fillText(s,x,y)
  }
  function dial(x,y,r,v,color){
    g.lineWidth=r*.22
    const arc=(t,paint)=>{
      g.beginPath()
      g.arc(x,y,r,Math.PI*.78,Math.PI*(.78+1.44*Math.max(.001,t)))
      g.strokeStyle=paint
      g.stroke()
    }
    arc(1,'#313747')
    arc(v,color)
    g.save()
    g.translate(x,y)
    for(let i=0;i<=10;i++){
      g.save()
      g.rotate(Math.PI*(.78+i*.144))
      line(.64*r,-.54,(i%5?.10:.26)*r,1.08,'#94b6c8')
      g.restore()
    }
    g.rotate(Math.PI*(.78+1.44*v))
    line(-3,-.69,.74*r+3,1.38,white)
    g.restore()
  }
  const alert=f.hud==='LOCK'
  function panel(x,lhs){
    const sky=g.createLinearGradient(0,821,0,897)
    const c=alert?'#ddd3ff':lhs?amber:ice
    sky.addColorStop(0,alert?'#827ac1':lhs?'#562829':'#153b56')
    sky.addColorStop(.55,alert?'#403677':'#101827')
    sky.addColorStop(1,'#010818')
    line(x,820,114,78,sky)
    line(x,838,114,1,c)
    line(x,880,114,1,c)
    type(lhs?'SPD':'ALT',x+9,831,13,c,'left')
    type(lhs?'KM/H':'M',x+106,831,13,c,'right')
    type(lhs?f.speed:f.altitude,x+57,861,41)
    type(lhs?f.hud:'V/S',x+9,888,13,c,'left')
    type(lhs?String(f.heading).padStart(3,'0')+'°':(f.climb>0?'+':'')+f.climb,x+105,888,13,c,'right')
    for(let j=0;j<6;j++){
      const y=842+j*6.4
      line(x+2,y,4,2,c);line(x+108,y,4,2,c)
    }
  }
  g.textBaseline='middle'
  line(-332,812,664,96,'#040912')
  panel(-221,true)
  panel(107,false)
  // The left bed shows speed and boost reserve. A twin meter on the right reports
  // drive and hull, with a separate ladder for vertical speed.
  dial(-267,848,14,f.boost/100,f.boost>25?emerald:'#ff5c32')
  for(let i=0;i<3;i++)line(-314+i*9,833,6,23,i===0?ice:f.boost>i*27?'#ff465e':'#35131d')
  const v=clamp(f.speed/1300,0,1)
  for(let i=0;i<11;i++)line(-314+i*5.6,869,4,11,i<v*11?amber:'#412c29')
  dial(267,846,12,f.boost/100,ice)
  dial(300,846,12,f.health/100,f.health<24?'#ff5537':emerald)
  const height=clamp(f.climb/42,-4,4)
  for(let i=-4;i<=4;i++)line(254,874-i*2.75,22,1.95,
    i===0?white:i>0&&i<=height?emerald:i<0&&i>=height?amber:'#143142')
  for(let i=0;i<12;i++)line(285+i%4*7,865+Math.floor(i/4)*6.2,5,4.3,
    i*100<f.health*12?i<4?amber:ice:'#21364a')
}

// Four physical display faces sample this small atlas. All exposed readings
// are drawn from the current snapshot. A parked suit needs no GPU upload.
export function avionics(){
  const surface=document.createElement('canvas')
  surface.width=1328
  surface.height=192
  const g=surface.getContext('2d',{alpha:false})
  g.setTransform(2,0,0,2,664,-1624)
  // Prime the glyph cache and the backing surface during scene loading.
  draw(g,{speed:0,altitude:0,heading:0,climb:0,boost:0,health:0,hud:'SAFE'})
  const texture=new T.CanvasTexture(surface)
  texture.colorSpace=T.SRGBColorSpace
  texture.minFilter=T.LinearMipmapLinearFilter
  let previous
  function update(p,angles,force,locked){
    const f=readings(p,angles,locked),a=previous
    if(!force&&a&&f.speed===a.speed&&f.altitude===a.altitude&&f.climb===a.climb&&
      f.heading===a.heading&&f.boost===a.boost&&f.health===a.health&&f.hud===a.hud)return
    draw(g,f)
    previous=f
    texture.needsUpdate=true
  }
  return {texture,update,dispose:()=>texture.dispose()}
}
