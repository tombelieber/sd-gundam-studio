import * as T from 'three'

// A sprint plus full descent reaches 1488 km/h at 70 horizontal and 44 vertical units/s.
const speedScale = 1500
const ice='#74f7fa',white='#eaffff',amber='#ffbc53',emerald='#79ffad'
const lilac='#e2d4ff',red='#ff3b2f',crimson='#ff3654',A0=Math.PI*.78,SPAN=Math.PI*1.44
const clamp=T.MathUtils.clamp
const deg=T.MathUtils.radToDeg

// One simulation unit is 5 m. Sea level is y = -3.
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

function bevelBox(g,x,y,w,h,fill,hi='#6e6258',lo='#03060c'){
  g.fillStyle=lo;g.fillRect(x-1.2,y-1.2,w+2.4,h+2.4)
  g.fillStyle=hi;g.fillRect(x-1.2,y-1.2,w+1.2,1.2);g.fillRect(x-1.2,y-1.2,1.2,h+1.2)
  g.fillStyle=fill;g.fillRect(x,y,w,h)
}

function machinedRing(g,x,y,r){
  const out=g.createLinearGradient(x+r+3,y-r-3,x-r-3,y+r+3)
  out.addColorStop(0,'#807060');out.addColorStop(.5,'#252d3b');out.addColorStop(1,'#293b50')
  g.beginPath();g.arc(x,y,r+2.6,0,Math.PI*2);g.fillStyle=out;g.fill()
  g.save();g.translate(x,y)
  for(let i=0;i<24;i++) {
    g.rotate(Math.PI/12)
    g.fillStyle=i%2?'rgba(215,225,235,.18)':'rgba(3,6,12,.55)'
    g.fillRect(r+1.2,-.35,1.3,.7)
  }
  g.restore()
  g.lineWidth=.75
  g.beginPath();g.arc(x,y,r+2.2,-Math.PI*.45,Math.PI*.05);g.strokeStyle='rgba(230,202,170,.42)';g.stroke()
  g.beginPath();g.arc(x,y,r+2.2,Math.PI*.55,Math.PI*1.05);g.strokeStyle='rgba(126,178,220,.36)';g.stroke()
  const step=g.createLinearGradient(x-r-1,y-r-1,x+r+1,y+r+1)
  step.addColorStop(0,'#06090f');step.addColorStop(.55,'#1d2430');step.addColorStop(1,'#4d4640')
  g.beginPath();g.arc(x,y,r+1.1,0,Math.PI*2);g.fillStyle=step;g.fill()
  const well=g.createRadialGradient(x-r*.25,y-r*.25,1,x,y,r)
  well.addColorStop(0,'#111926');well.addColorStop(1,'#04070d')
  g.beginPath();g.arc(x,y,r-.2,0,Math.PI*2);g.fillStyle=well;g.fill()
  g.lineWidth=r*.22;g.beginPath();g.arc(x,y,r*.78,A0,A0+SPAN);g.strokeStyle='#1d2636';g.stroke()
  dialTicks(g,x,y,r,'#8eb0c4')
}

function dialTicks(g,x,y,r,color){
  g.save();g.translate(x,y);g.fillStyle=color
  for(let i=0;i<=10;i++) {
    g.save()
    g.rotate(A0+i*(SPAN/10))
    g.fillRect(r*.48,-.6,(i%5?.11:.17)*r,1.2)
    g.restore()
  }
  g.restore()
}

// Paint the machined backing once for all four glass faces. The 3D enclosure masks their inboard corners.
function buildPlate(){
  const c=document.createElement('canvas')
  c.width=1328;c.height=192
  const g=c.getContext('2d',{alpha:false})
  g.setTransform(2,0,0,2,664,-1624)
  g.fillStyle='#05080f';g.fillRect(-332,812,664,96)
  for(const x of [-221,107])bevelBox(g,x-1,820,116,78,'#03060c','#6a5e54','#020408')
  for(const x of [-319,248]){
    bevelBox(g,x,826,71,62,'#0a1019','#6c5f53','#020409')
    const sheen=g.createLinearGradient(x+71,826,x,888)
    sheen.addColorStop(0,'rgba(255,224,186,.09)')
    sheen.addColorStop(.5,'rgba(0,0,0,0)')
    sheen.addColorStop(1,'rgba(120,170,215,.07)')
    g.fillStyle=sheen;g.fillRect(x,826,71,62)
    g.fillStyle='rgba(190,210,235,.04)'
    for(let sy=827;sy<888;sy+=2)g.fillRect(x+1,sy,69,.5)
    g.fillStyle='rgba(226,198,166,.34)';g.fillRect(x,826,71,.8);g.fillRect(x+70.2,826,.8,62)
    g.fillStyle='rgba(124,174,218,.28)';g.fillRect(x,887.2,71,.8);g.fillRect(x,826,.8,62)
  }
  for(const [sx,sw] of [[-284,30],[280,32]]){
    g.fillStyle='#03060c';g.fillRect(sx,831,sw,5)
    g.fillStyle='#242c38';g.fillRect(sx+.5,831.4,sw-1,4.1)
    g.fillStyle='rgba(220,196,170,.38)';g.fillRect(sx+.5,831.1,sw-1,.7);g.fillRect(sx+sw-1.1,831.1,.7,4.4)
    g.fillStyle='rgba(124,174,218,.26)';g.fillRect(sx+.5,835.1,sw-1,.7);g.fillRect(sx+.4,831.4,.6,4.2)
    g.fillStyle='#020408';g.fillRect(sx+2,832.5,sw-4,2)
    for(let k=1;k<=3;k++) {
      const nx=sx+2+(sw-4)*k/4
      g.fillStyle='#05080f'
      g.fillRect(nx-.9,832.2,.8,2.6)
      g.fillStyle='#a8b4c0'
      g.fillRect(nx-.1,832.2,.9,2.6)
    }
  }
  for(let i=0;i<3;i++)bevelBox(g,-315+i*9.5,834,6.5,28,'#060910','#544b44','#020408')
  bevelBox(g,-315.5,871,63,13,'#05080f','#4a433d','#010306')
  bevelBox(g,251.5,868,24,18,'#050910','#4a433d','#010306')
  bevelBox(g,281.5,868,34.5,18,'#050910','#4a433d','#010306')
  machinedRing(g,-272,853,12.5)
  machinedRing(g,272,853,11.5)
  machinedRing(g,302,853,11.5)
  return c
}

function initResources(g){
  const grad=(y0,y1,a,b,c)=>{
    const k=g.createLinearGradient(0,y0,0,y1)
    k.addColorStop(0,a);k.addColorStop(.52,b);k.addColorStop(1,c)
    return k
  }
  const well=(x,y,r)=>{
    const k=g.createRadialGradient(x,y,1,x,y,r)
    k.addColorStop(0,'#6e141a');k.addColorStop(.72,'#36090e');k.addColorStop(1,'#180407')
    return k
  }
  const sheen=x=>{
    const k=g.createLinearGradient(x,821,x+114,897)
    k.addColorStop(0,'rgba(255,236,214,.11)');k.addColorStop(.32,'rgba(255,255,255,.02)')
    k.addColorStop(.62,'rgba(0,0,0,0)');k.addColorStop(1,'rgba(0,0,0,.28)')
    return k
  }
  return {
    plate:buildPlate(),
    rust:grad(821,897,'#471d1d','#160c11','#06070d'),
    teal:grad(821,897,'#0e374e','#091726','#040810'),
    lock:grad(821,897,'#554294','#24194d','#0a061c'),
    sheenL:sheen(-221),
    sheenR:sheen(107),
    warnR:well(302,853,11.3)
  }
}

function drawRule(g,x,y,c){
  g.fillStyle='#03060c';g.fillRect(x+3,y,108,2.2)
  g.fillStyle='rgba(255,255,255,.08)';g.fillRect(x+3,y+2,108,.8)
  g.fillStyle=c
  g.fillRect(x+4,y+.3,24,1.5)
  g.fillRect(x+48,y+.3,18,1.5)
  g.fillRect(x+86,y+.3,24,1.5)
}

function drawPanel(g,x,lhs,f,res){
  const alert=f.hud==='LOCK'
  const c=alert?lilac:lhs?amber:ice
  g.fillStyle=alert?res.lock:lhs?res.rust:res.teal
  g.fillRect(x,821,114,76)
  g.fillStyle=lhs?res.sheenL:res.sheenR
  g.fillRect(x,821,114,76)
  drawRule(g,x,836,c)
  drawRule(g,x,879.5,c)
  g.fillStyle=c
  for(let j=0;j<5;j++){
    const y=843+j*7.6
    g.fillRect(x+2.5,y,3.5,2.2);g.fillRect(x+108,y,3.5,2.2)
  }
  g.font='700 14px Drive, sans-serif'
  g.fillStyle=c
  g.textAlign='left';g.fillText(lhs?'SPD':'ALT',x+7,829)
  g.textAlign='right';g.fillText(lhs?'km/h':'m',x+107,829)
  const val=String(lhs?f.speed:f.altitude)
  g.font='700 48px Drive, sans-serif'
  g.textAlign='center'
  g.fillStyle='rgba(0,0,0,.72)';g.fillText(val,x+57,861.2,93)
  g.fillStyle=alert?'#f7f2ff':lhs?'#fff6e8':white
  g.fillText(val,x+57,859.5,93)
  g.font='700 14px Drive, sans-serif'
  g.fillStyle=alert?'#f0e6ff':c
  g.textAlign='left';g.fillText(lhs?f.hud:'V/S',x+7,890)
  g.textAlign='right'
  const foot=lhs?String(f.heading).padStart(3,'0')+'°':(f.climb>0?'+':'')+f.climb+' m/s'
  g.fillText(foot,x+107,890,74)
}

function drawDial(g,x,y,r,val,color,warnWell){
  const v=clamp(val,0,1)
  g.lineWidth=r*.22
  if(warnWell){
    g.beginPath();g.arc(x,y,r-.2,0,Math.PI*2);g.fillStyle=warnWell;g.fill()
    g.lineWidth=1.4;g.strokeStyle=red;g.stroke();g.lineWidth=r*.22
    g.beginPath();g.arc(x,y,r*.78,A0,A0+SPAN);g.strokeStyle='#521820';g.stroke()
    dialTicks(g,x,y,r,'#ff9c8f')
  }
  if(v>.005){g.beginPath();g.arc(x,y,r*.78,A0,A0+SPAN*v);g.strokeStyle=color;g.stroke()}
  g.save();g.translate(x,y);g.rotate(A0+SPAN*v)
  g.beginPath()
  g.moveTo(-r*.22,-1.3);g.lineTo(r*.86,-.55);g.lineTo(r*.86,.55);g.lineTo(-r*.22,1.3)
  g.closePath()
  g.fillStyle='#05080f';g.fill()
  g.fillStyle=white;g.fillRect(-r*.16,-.9,r*.98,1.8)
  g.restore()
  g.beginPath();g.arc(x,y,r*.24,0,Math.PI*2);g.fillStyle='#2a3342';g.fill()
  g.beginPath();g.arc(x-r*.06,y-r*.06,r*.11,0,Math.PI*2);g.fillStyle='#c9beb4';g.fill()
}

function cautionMarks(g,x,y,w,h){
  g.fillStyle=red
  g.fillRect(x,y,4,1.6);g.fillRect(x,y,1.6,4)
  g.fillRect(x+w-4,y,4,1.6);g.fillRect(x+w-1.6,y,1.6,4)
  g.fillRect(x,y+h-1.6,4,1.6);g.fillRect(x,y+h-4,1.6,4)
  g.fillRect(x+w-4,y+h-1.6,4,1.6);g.fillRect(x+w-1.6,y+h-4,1.6,4)
}

function draw(g,f,res){
  g.setTransform(1,0,0,1,0,0)
  g.drawImage(res.plate,0,0)
  g.setTransform(2,0,0,2,664,-1624)
  g.textBaseline='middle'
  drawPanel(g,-221,true,f,res)
  drawPanel(g,107,false,f,res)
  const lowBoost=f.boost<25,lowHull=f.health<24
  for(let i=0;i<3;i++){
    // Each reserve interval equals one second of sustained sprint drain on deck.
    const lx=-315+i*9.5,on=f.boost>i*27
    g.fillStyle=on?(i===0?'#1590a8':'#a6152c'):(i===0?'#0a242c':'#240b12');g.fillRect(lx,834,6.5,28)
    g.fillStyle=on?(i===0?ice:crimson):(i===0?'#123640':'#38131d');g.fillRect(lx+1,835,4.5,26)
    if(on){g.fillStyle=i===0?'#e6ffff':'#ffd2d9';g.fillRect(lx+1.5,836,3.5,5)}
  }
  if(lowBoost)cautionMarks(g,-317,832,29,32)
  drawDial(g,-272,853,12.5,f.speed/speedScale,amber,null)
  const sp=clamp(f.speed/speedScale,0,1)*11
  for(let i=0;i<11;i++){
    const sx=-314.5+i*5.6,w=4.2*clamp(sp-i,0,1)
    g.fillStyle='#281d18';g.fillRect(sx,872.5,4.2,10)
    if(w>0){g.fillStyle=amber;g.fillRect(sx,872.5,w,10);g.fillStyle='#ffebb0';g.fillRect(sx,872.5,w,2.4)}
  }
  drawDial(g,272,853,11.5,f.boost/100,lowBoost?amber:ice,null)
  drawDial(g,302,853,11.5,f.health/100,lowHull?red:emerald,lowHull?res.warnR:null)
  // Small vertical speeds light the first rung. The numeric display shows the rate in m/s.
  const absClimb = Math.abs(f.climb)
  const climbTier = absClimb >= 175 ? 4 : absClimb >= 90 ? 3 : absClimb >= 30 ? 2 : absClimb >= 1 ? 1 : 0
  const climb = climbTier ? Math.sign(f.climb) * climbTier : 0
  for(let i=-4;i<=4;i++){
    const y=876.2-i*1.9
    g.fillStyle=i===0?white:i>0&&i<=climb?emerald:i<0&&i>=climb?amber:'#152c3b';g.fillRect(253,y,21,1.4)
  }
  const hp=clamp(f.health/100,0,1)*12
  for(let i=0;i<12;i++){
    const col=i%4,row=Math.floor(i/4),w=6.2*clamp(hp-i,0,1),lx=283+col*8.2,ly=869.5+row*5.6
    g.fillStyle=lowHull?'#361015':'#182a3a';g.fillRect(lx,ly,6.2,4.2)
    if(w>0) {
      g.fillStyle=lowHull&&row===0?red:row===0?amber:ice
      g.fillRect(lx,ly,w,4.2)
      g.fillStyle='rgba(255,255,255,.45)'
      g.fillRect(lx,ly,w,1.2)
    }
  }
  if(lowHull){
    cautionMarks(g,288.5,839.5,27,27)
    cautionMarks(g,281.5,868,34.5,18)
  }
}

export function avionics(){
  const surface=document.createElement('canvas')
  surface.width=1328
  surface.height=192
  const g=surface.getContext('2d',{alpha:false})
  g.setTransform(2,0,0,2,664,-1624)
  const res=initResources(g)
  draw(g,{speed:0,altitude:0,heading:0,climb:0,boost:0,health:0,hud:'SAFE'},res)
  const texture=new T.CanvasTexture(surface)
  texture.colorSpace=T.SRGBColorSpace
  texture.minFilter=T.LinearMipmapLinearFilter
  let previous
  function update(p,angles,force,locked){
    const f=readings(p,angles,locked),a=previous
    if(!force&&a&&f.speed===a.speed&&f.altitude===a.altitude&&f.climb===a.climb&&
      f.heading===a.heading&&f.boost===a.boost&&f.health===a.health&&f.hud===a.hud)return
    draw(g,f,res)
    previous=f
    texture.needsUpdate=true
  }
  return {texture,update,dispose:()=>texture.dispose()}
}
