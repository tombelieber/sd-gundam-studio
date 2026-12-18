import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, SRGBColorSpace } from 'three'

// Painted panels and lit cabin strips share one atlas. The operators and
// advertisements are fictional. Geometry stays usable without a browser.
export function vehicleAtlas() {
  if (typeof document==='undefined') return null
  const canvas=document.createElement('canvas')
  canvas.width=1024
  canvas.height=1024
  const c=canvas.getContext('2d')
  if (!c) return null
  c.scale(1,.5)
  function rect(x,y,w,h,tint) {
    c.fillStyle=tint
    c.fillRect(x,y,w,h)
  }
  function label(text,x,y,size,color,max=1000) {
    c.fillStyle=color
    c.textAlign='center'
    c.textBaseline='middle'
    c.font='800 '+size+'px "PingFang TC","Noto Sans CJK TC",Arial,sans-serif'
    c.fillText(text,x,y,max)
  }
  function stripe(tint,ink,title,subtitle) {
    rect(0,0,1024,128,tint)
    rect(0,1,1024,5,ink)
    rect(0,122,1024,5,ink)
    label(title,282,69,85,ink,510)
    label(subtitle,764,68,44,ink,438)
  }
  stripe('#165448','#ffd894','海 風 茶 室','HARBOUR TEA')
  c.translate(0,128)
  rect(0,0,1024,128,'#111311')
  label('港 灣 快 線',320,69,86,'#ffbd4d',588)
  label('H7',818,70,105,'#ffcf78',232)
  for (let k=0;k<1024;k+=6) rect(k,0,1,128,'#291d14')
  for (let k=0;k<128;k+=6) rect(0,k,1024,1,'#291d14')
  c.translate(0,128)
  rect(0,0,1024,128,'#ffcd52')
  label('H G   0 5',512,66,117,'#12222a')
  c.translate(0,128)
  rect(0,0,1024,128,'#fff6db')
  label('的 士   T A X I',512,69,114,'#ba2a1e',908)
  c.translate(0,128)
  // Interior ceiling, fluorescent strips, blinds, handrails and seats.
  const windowLight=c.createLinearGradient(0,0,0,128)
  windowLight.addColorStop(0,'#152c37')
  windowLight.addColorStop(.34,'#6e8793')
  windowLight.addColorStop(.88,'#212f43')
  windowLight.addColorStop(1,'#111728')
  rect(0,0,1024,128,windowLight)
  for(let j=0;j<17;j++) {
    const x=j*61
    if(j%3!==0) rect(x,12,57,4,'#ffe6ba')
    rect(x,18,59,5,'#3b4a49')
    rect(x+8,55+(j%4)*7,44,77,j%3?'#263641':'#763627')
    rect(x+11,60+(j%4)*7,38,4,'#87919a')
    if(j%4===1) rect(x+55,1,3,127,'#d69542')
    if(j%5===3) rect(x,0,60,45,'#153545')
  }
  c.translate(0,128)
  stripe('#82281c','#faca82','星 夜 冰 室','NIGHT CAFÉ')
  c.translate(0,128)
  rect(0,0,1024,128,'#333d41')
  for(let i=0;i<1024;i+=18) {
    rect(i,0,7,128,'#0d1518')
    rect(i+9,0,3,128,'#6e7374')
  }
  c.translate(0,128)
  rect(0,0,1024,128,'#8a1516')
  label('的 士    TAXI',512,68,101,'#fff9eb',947)
  // Through-glass views. Foreshortened ceiling lights and handrails
  // converge towards the rear of the bus, ahead of the muted silhouettes.
  function polygon(points,tint) {
    c.beginPath()
    for (const [x,y] of points) c.lineTo(x,y)
    c.closePath()
    c.fillStyle=tint
    c.fill()
  }
  function oval(x,y,w,h,tint) {
    c.beginPath()
    c.ellipse(x,y,w,h,0,0,Math.PI*2)
    c.fillStyle=tint
    c.fill()
  }
  function seat(x,y,w) {
    rect(x-w*.54,y,w*1.08,70,'#14212e')
    rect(x-w*.46,y+2,w*.92,64,'#613534')
    rect(x-w*.46,y+3,w*.92,6,'#ac7360')
    rect(x-w*.38,y+20,w*.76,36,'#372333')
  }
  for (let floor=0;floor<2;floor++) {
    c.translate(0,128)
    rect(0,0,1024,128,'#132530')
    polygon([[0,0],[1024,0],[741,48],[300,48]],'#776956')
    for (let j=0;j<3;j++) {
      const h=5+13*j
      rect(22+j*118,h,980-j*236,1,'#b19c75')
    }
    for(const x of [144,863]) {
      const end=512+(x-512)*.26
      polygon([[x,2],[x+55,2],[end+16,39],[end,39]],'#fff0c6')
      rect(x-69,0,13,128,'#b9965f')
    }
    for (let j=0;j<4;j++) seat(274+j*157,51+j%2*4,116)
    if (floor) {
      rect(0,39,550,84,'#203442')
      oval(279,55,57,20,'#2d2731')
      oval(279,46,57,12,'#0b1720')
      oval(273,101,144,36,'#15232f')
      oval(301,101,111,18,'#11161f')
      oval(301,101,99,15,'#354052')
      rect(267,98,76,20,'#13171e')
      rect(0,109,1024,19,'#151a21')
      for(let j=0;j<12;j++) rect(78+j*24,112,12,2,j%4?'#f0713f':'#49c56f')
      rect(633,13,16,115,'#deb25c')
      rect(667,90,301,4,'#dcaf57')
      rect(704,99,218,17,'#ece2b6')
    } else {
      for (const x of [133,346,676,889]) seat(x,74,187)
      oval(693,74,45,16,'#14212c')
      rect(0,101,1024,5,'#8c9296')
      rect(0,105,1024,4,'#3c4040')
    }
    rect(0,0,1024,5,'#101923')
  }
  c.translate(0,128)
  rect(0,0,1024,128,'#142026')
  for(let i=4;i<124;i+=12) {
    rect(9,i,1006,4,'#65747b')
    rect(9,i,1006,1,'#c2d0d5')
  }
  for(let i=22;i<1024;i+=315) rect(i,0,8,128,'#142026')
  c.translate(0,128)
  rect(0,0,1024,128,'#768088')
  oval(512,64,446,56,'#1f292d')
  oval(512,64,421,51,'#101922')
  for(let j=0;j<19;j++) {
    c.save()
    c.translate(512,64)
    c.scale(8,1)
    c.rotate(j*2*Math.PI/19)
    polygon([[0,4],[47,4],[50,10],[27,6]],'#596466')
    c.restore()
  }
  for(let i=1;i<6;i++) {
    c.beginPath()
    c.ellipse(512,64,i*78,i*10,0,0,Math.PI*2)
    c.strokeStyle='#5f6d73'
    c.lineWidth=1.6
    c.stroke()
  }
  oval(512,64,103,13,'#3a464b')
  c.translate(0,128)
  rect(0,0,1024,128,'#1c2a34')
  rect(133,18,762,74,'#4b6071')
  rect(403,9,220,7,'#121b23')
  for(const x of [223,807]) {
    oval(x,69,113,18,'#192831')
    oval(x,120,181,45,'#15232b')
  }
  rect(0,113,1024,15,'#111923')
  c.translate(0,128)
  rect(0,0,1024,128,'#151d23')
  label('中 環 碼 頭',320,69,86,'#ffbf52',582)
  label('C2',818,70,105,'#ffd784',232)
  c.translate(0,128)
  rect(0,0,1024,128,'#121818')
  label('九 龍 快 線',320,69,86,'#ffce55',582)
  label('K5',818,70,105,'#ffd16d',232)
  c.translate(0,128)
  stripe('#173863','#edd9a4','星 港 旅 店','STAR HOTEL')
  const map=new CanvasTexture(canvas)
  map.colorSpace=SRGBColorSpace
  map.anisotropy=4
  map.name='Harbour fleet • cabin and livery'
  return releaseImageOnUpload(map)
}
