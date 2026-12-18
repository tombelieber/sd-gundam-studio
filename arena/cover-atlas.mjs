import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, SRGBColorSpace } from 'three'

// The four large tiles are the hangars. Everything else shares one sheet so
// that all opaque cover, including the recessed mechanical details, can batch.
export const tile = {
  steel:4, doors:5, back:6, ident:7, casting:8, shutter:9, hazard:10, hinge:11,
  roof:12, exhaust:13, control:14, barrier:15, grille:16, lid:17, side:18, trim:19
}

export function rect(i) {
  if (i<4) return [(i%2)*1024, (i>>1)*512, 1024, 512]
  return [(i%4)*512, 1024+((i-4)>>2)*256, 512, 256]
}

const ink = '#1f2c33', amber = '#eab04f'
const numbers = ['04','09','07','06']
function label(c, line, x, y, size, color=ink, align='left') {
  c.fillStyle = color
  c.textAlign = align
  c.font = `900 ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`
  c.fillText(line, x, y)
}

function bar(c, x, y, w, h, color) {
  c.fillStyle = color
  c.fillRect(x,y,w,h)
}

function bolt(c, x, y, radius=3) {
  for (const [offset,color] of [[1,'#ffffff9c'],[0,'#111a1cac']]) {
    c.beginPath()
    c.arc(x,y+offset,radius,0,2*Math.PI)
    c.fillStyle=color
    c.fill()
  }
}

function seam(c, x, y, w, h) {
  bar(c,x+1.6,y+1.7,w,h,'#ffffff90')
  bar(c,x,y,w,h,'#101a2077')
}

function warning(c, x, y, w, h) {
  c.save()
  c.beginPath()
  c.rect(x,y,w,h)
  c.clip()
  bar(c,x,y,w,h,ink)
  for (let u=0;u<w+h;u+=h*1.6) {
    c.beginPath()
    c.moveTo(x+u,y)
    c.lineTo(x+u+h*.8,y)
    c.lineTo(x+u-h*.2,y+h)
    c.lineTo(x+u-h,y+h)
    c.fillStyle = amber
    c.fill()
  }
  c.restore()
}

function hangar(c, index) {
  bar(c,0,0,512,256,'#dbdcd8')
  bar(c,0,0,512,10,'#a5a9a9')
  for(let x=12;x<504;x+=16) {
    bar(c,x,12,2,174,'#00000014')
    bar(c,x+2,12,2,174,'#ffffff26')
  }
  bar(c,0,188,512,9,['#cc9333','#c26132','#267989','#428ca1'][index])
  bar(c,0,198,512,58,'#778283')
  bar(c,176,94,160,156,'#3a464d')
  bar(c,180,98,152,10,'#1e272c')
  for(let y=112;y<246;y+=12) {
    bar(c,182,y,148,7,'#55636b')
    bar(c,182,y,148,2,'#96a3a8')
  }
  for (const x of [3,105,154,357,406,507]) {
    seam(c,x,0,1.1,256)
    for (const y of [14,84,176,211,247]) bolt(c,x+(x>400?-5:5),y,1.7)
  }
  for (const y of [11,90,184,216]) seam(c,0,y,512,.9)
  label(c,numbers[index],48,74,59,'#374148','center')
  label(c,'V H   /   P I E R',454,34,9,ink,'center')
  label(c,'貨 運 碼 頭',454,52,14,ink,'center')
  label(c,'VICTORIA',454,67,9,ink,'center')
  for(const x of [116,390]) {
    bar(c,x,20,8,47,'#7f7a6e')
    bar(c,x+2,21,6,42,'#bcc3c1')
    for(const y of [21,61]) bolt(c,x+4,y,1.3)
  }
  for (const x of [17,419]) {
    bar(c,x,114,72,14,'#233038')
    label(c,'KEEP  CLEAR',x+36,125,9,'#efe9cb','center')
    warning(c,x,129,72,6)
  }
}

function cargo(c,front) {
  for (const x of [10,258]) {
    bar(c,x,6,244,244,'#e7e7e7')
    for (let y=16;y<230;y+=48) {
      bar(c,x+6,y,232,32,'#c5c5c5')
      bar(c,x+6,y,232,4,'#888888')
      bar(c,x+6,y+31,232,2,'#ffffff')
    }
  }
  for(const x of [40,212,300,472]) {
    for(const offset of [-6,6]) bar(c,x+offset,7,5,242,'#00000019')
    bar(c,x-6,8,12,240,'#00000062')
    for(const y of [15,79,178,238]) bar(c,x-10,y,24,12,'#24140752')
  }
  seam(c,256,0,4,256)
  label(c,front?'VHXU 072418 9':'VHXU 069232 4',386,35,17,'#ffffff','center')
  label(c,'42G1',386,80,16,'#ffffff','center')
  bar(c,84,58,94,30,'#fae19d')
  label(c,'高 櫃',131,72,12,ink,'center')
  label(c,'HIGH CUBE',131,83,10,ink,'center')
  label(c,'MAX.  30480 KG',385,125,11,'#ffffff','center')
  label(c,'TARE    3680 KG',385,139,11,'#ffffff','center')
  label(c,'NET    26800 KG',385,153,11,'#ffffff','center')
  warning(c,7,10,42,12)
  warning(c,459,10,42,12)
}

function detail(c,i) {
  switch(i) {
    case tile.doors:
    case tile.back: cargo(c,i===tile.doors); break
    case tile.side:
      bar(c,0,0,512,18,'#00000040')
      bar(c,0,18,18,218,'#00000038')
      bar(c,494,18,18,218,'#00000038')
      bar(c,0,234,512,22,'#00000046')
      seam(c,18,17,476,2)
      seam(c,18,233,476,2)
      for(let i=0;i<19;i++) {
        const x=20+i*24.8
        bar(c,x,20,10,212,'#00000048')
        bar(c,x+10,20,4,212,'#0000001e')
        bar(c,x+14,20,6,212,'#ffffff36')
      }
      for(const x of [152,308]) {
        bar(c,x-2,237,56,16,'#ffffff26')
        bar(c,x,239,52,14,'#141c21')
      }
      bar(c,18,148,476,14,'#ffffffcc')
      bar(c,18,162,476,3,'#1f2c33aa')
      warning(c,4,10,14,14)
      warning(c,494,10,14,14)
      label(c,'VHXU  042139  1',366,36,16,'#ffffff')
      label(c,'45G1',366,58,14,'#ffffff')
      label(c,'HIGH CUBE',366,76,10,'#fae19d')
      break
    case tile.ident:
      bar(c,0,0,512,256,'#ffe7b1')
      label(c,'M.G.W. 30 T',256,101,79,ink,'center')
      label(c,'↟   HIGH CUBE   ↟',256,193,51,ink,'center')
      break
    case tile.casting:
      c.fillStyle = '#1a181b'
      c.beginPath()
      c.ellipse(256,128,145,61,0,0,2*Math.PI)
      c.fill()
      break
    case tile.shutter:
      bar(c,0,0,512,256,'#4c565c')
      for(let y=0;y<256;y+=10) seam(c,0,y,512,2)
      bar(c,0,20,512,7,'#cc8a32')
      label(c,'維 港   /   禁 止 進 入',256,143,16,'#d8dddd','center')
      label(c,'RESTRICTED ACCESS',256,167,12,'#f1f0df','center')
      break
    case tile.hazard:
      c.scale(1,5)
      warning(c,0,0,512,52)
      break
    case tile.hinge:
      for(const x of [19,70,122,386,439,489]) bolt(c,x,90,12)
      bar(c,173,0,167,256,'#858076')
      for(const x of [175,318]) bar(c,x,0,22,256,'#e8e6e0')
      break
    case tile.roof:
      bar(c,0,0,512,256,'#d4d7d6')
      for(let x=12;x<512;x+=24) {
        bar(c,x,8,3,240,'#00000024')
        bar(c,x+3,8,2,240,'#ffffff48')
      }
      bar(c,0,0,512,10,'#697276')
      bar(c,0,246,512,10,'#697276')
      bar(c,18,118,476,20,'#9fa6a8')
      bar(c,18,118,476,2,'#eab04f')
      bar(c,18,136,476,2,'#eab04f')
      for(const rx of [90,336]) {
        bar(c,rx,66,86,124,'#535d63')
        bar(c,rx+4,70,78,116,'#8d999e')
        for(let ly=76;ly<180;ly+=14) {
          bar(c,rx+8,ly,70,6,'#2a353b')
          bar(c,rx+8,ly+6,70,2,'#ffffff50')
        }
      }
      for(let x=18;x<512;x+=120) {
        seam(c,x,0,2,256)
        for(const y of [7,62,195,249]) bolt(c,x+9,y)
      }
      seam(c,0,128,512,2)
      break
    case tile.exhaust:
      bar(c,0,0,512,256,'#121e25')
      for(let y=10;y<252;y+=18) {
        bar(c,0,y,512,11,'#3b4b53')
        bar(c,0,y,512,2,'#94a19d')
      }
      for(let x=0;x<512;x+=84) bar(c,x,0,7,256,'#1e2830')
      break
    case tile.control:
      bar(c,0,0,512,256,'#a86536')
      bar(c,40,22,424,67,ink)
      label(c,'PWR    480 V',256,66,42,'#ffdeb9','center')
      for(const x of [119,256,393]) {
        bolt(c,x,164,49)
        bolt(c,x,164,32)
      }
      break
    case tile.grille:
      for(let y=9;y<253;y+=26) {
        bar(c,0,y,512,19,'#151f2b')
        bar(c,0,y+17,512,3,'#e9e9e5')
      }
      break
    case tile.trim:
      for (const x of [17,495]) for (const y of [40,214]) bolt(c,x,y,9)
      break
    case tile.barrier:
      bar(c,0,0,512,256,'#afad9d')
      warning(c,0,27,512,38)
      for(const x of [21,112,394,491]) for(const y of [90,222]) bolt(c,x,y,6)
      label(c,'CAUTION',256,170,36,ink,'center')
      break
    case tile.lid:
      for(let x=0;x<512;x+=16) {
        bar(c,x,8,9,240,'#bbbbbb')
        seam(c,x,8,2,240)
      }
      break
  }
}

function weather(c,random,grain,id) {
  // Fractal salt stains, sun-bleached patching and fine spray. One seeded
  // monochrome tile supplies different scales for every painted surface.
  c.globalCompositeOperation='multiply'
  for(const scale of [9,37,117]) {
    c.globalAlpha=scale===9?.18:.11
    c.drawImage(grain,random()*192,random()*96,scale*2,scale,0,0,512,256)
  }
  c.globalCompositeOperation='source-over'
  c.globalAlpha=1
  const edge=c.createLinearGradient(0,0,0,256)
  edge.addColorStop(0,'#2819115e')
  edge.addColorStop(.09,'#60331611')
  edge.addColorStop(.43,'#99999900')
  edge.addColorStop(.84,'#1b273528')
  edge.addColorStop(1,'#0e161aa8')
  bar(c,0,0,512,256,edge)
  c.globalAlpha = .089
  c.drawImage(grain,0,0,512,256)
  c.globalAlpha = 1
  if (id<4 || id===tile.side || id===tile.back || id===tile.doors) {
    for(let k=0;k<24;k++) {
      const x=random()*512, y=random()*6
      const length=20+random()**2*116
      const rusty=id<4?'#74422943':'#7223007a'
      const drip=c.createLinearGradient(x,y,x,y+length)
      drip.addColorStop(0,rusty)
      drip.addColorStop(1,'#72411f00')
      bar(c,x,y,random()*7+1,length,drip)
      bar(c,x+2,y,random()*3+.6,length*.7,drip)
    }
  }
  for (let j=0;j<136;j++) {
    const x=random()*512, y=random()>.5?0:256
    const h=(y?-1:1)*random()**3*84
    bar(c,x,y,random()**2*4+.4,h,'#58280a22')
    bar(c,x,y,random()*3+1,h*.18,'#73340831')
    bar(c,x,y?250:4,random()**2*18,random()*2+.8,'#fffffd80')
  }
}

export function coverAtlas() {
  const sheet=document.createElement('canvas')
  sheet.width=sheet.height=2048
  const c=sheet.getContext('2d',{alpha:false})
  let n=277
  const random=()=>((n = Math.imul(n,1664525)+1013904223 >>> 0)/4294967296)
  const grain=document.createElement('canvas')
  grain.width=512; grain.height=256
  const g=grain.getContext('2d')
  const noise=g.createImageData(512,256)
  for(let i=0;i<noise.data.length;i+=4) {
    noise.data[i]=noise.data[i+1]=noise.data[i+2]=random()*255
    noise.data[i+3]=255
  }
  g.putImageData(noise,0,0)
  for(let i=0;i<20;i++) {
    const [x,y,w,h]=rect(i)
    c.save()
    c.translate(x,y)
    c.scale(w/512,h/256)
    c.beginPath()
    c.rect(0,0,512,256)
    c.clip()
    bar(c,0,0,512,256,'#ffffff')
    if(i<4) hangar(c,i)
    else detail(c,i)
    weather(c,random,grain,i)
    c.restore()
  }
  grain.width = grain.height = 0
  const texture=new CanvasTexture(sheet)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return releaseImageOnUpload(texture)
}
