import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { DECK_X, DECK_Z, boxes } from './map.mjs'

const fog = '#e9e5d7', ochre = '#f3b243', ink = '#24313a'

function line(c, points, color, width, dash = []) {
  c.beginPath()
  for (const [x, z] of points) c.lineTo(x, z)
  c.strokeStyle = color
  c.lineWidth = width
  c.setLineDash(dash)
  c.stroke()
}

function label(c, text, x, z, size, color) {
  c.save()
  c.translate(x,z)
  c.scale(.78,1)
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillStyle = color
  c.font = '900 ' + Math.round(size*100) + 'px "Arial Narrow","Helvetica Neue",Arial,sans-serif'
  c.scale(.01,.01)
  c.fillText(text,0,0)
  c.restore()
}

function warning(c,x,z,length) {
  c.save()
  c.beginPath()
  c.rect(x,z,length,.58)
  c.clip()
  c.fillStyle = ink
  c.fillRect(x,z,length,.58)
  for (let i=0; i<length+1; i+=.93) {
    line(c,[[x+i-.58,z+.64],[x+i,z-.06]],ochre,.31)
  }
  c.restore()
}

function runway(c, number) {
  // Centre launch track, lane arrows and threshold markers.
  line(c,[[0,12],[0,59]],ink,.71)
  for (const side of [-1,1]) {
    const x = side*.23
    line(c,[[x,12],[x,59]],ochre,.14)
    line(c,[[side*6.1,12],[side*6.1,55]],fog,.15,[1.55,1.05])
    line(c,[[side*6.1,18],[side*11.5,23.4],[side*11.5,28.2],[side*6.1,33.6]],fog,.09)
    for (let z=20; z<48; z+=12) {
      for (let j=0; j<2; j++) {
        const y = z + j*.64
        line(c,[[side*1.36,y+.76],[side*2.28,y],[side*3.2,y+.76]],fog,.23)
      }
    }
    for (let j=0; j<6; j++) {
      const u = side*(1.26 + j*.84)
      line(c,[[u,55],[u,58.5]],fog,.42)
    }
    // Flank turning lane.
    const p = [[side*46,9],[side*41.4,13.6],[side*41.4,43.4],[side*36.7,48.1],[side*7.4,48.1]]
    line(c,p,ink,.43)
    line(c,p,ochre,.19)
    line(c,[[side*38.8,10.6],[side*38.8,20],[side*24,34.8]],fog,.11,[1,.7])
    label(c,number,side*11,53,4.3,fog)
    label(c,'V H   /   P I E R',side*11,55.2,.59,fog)
    line(c,[[side*15,50.5],[side*32,50.5]],fog,.18)
    for(let i=0; i<6; i++) {
      const u=side*(15.4+i*3.2)
      line(c,[[u,50.5],[u,56.6]],fog,.13)
      label(c,String(i+1),u+side*1.5,51.6,.76,ochre)
    }
    warning(c,side>0?6.2:-46,60.9,39.8)
  }
  warning(c,-5.25,60.9,10.5)
  label(c,'NO STEP',0,62.44,.8,fog)
  line(c,[[-46,59.6],[46,59.6]],ochre,.19)
  line(c,[[45.7,-60.5],[45.7,60.5]],ochre,.23)
  line(c,[[46.4,-60.5],[46.4,60.5]],fog,.12,[.55,.32])
}

function objective(c) {
  for (const [radius,width,color] of [[11,.75,ink],[11.57,.09,fog],[10.45,.11,fog],[4.4,.24,fog],[3.9,.13,ink]]) {
    c.beginPath()
    c.setLineDash([])
    c.lineWidth=width
    c.strokeStyle=color
    c.arc(0,0,radius,0,Math.PI*2)
    c.stroke()
  }
  for (let i=0;i<36;i++) {
    const major = i%3===0
    line(c,[[0,major?9.2:9.85],[0,10.3]],major?ochre:fog,major?.24:.095)
    c.rotate(Math.PI/18)
  }
  // Mirrored launch insignia reads from either approach.
  for(let i=0;i<2;i++) {
    line(c,[[-2.4,2.4],[0,.36],[2.4,2.4]],fog,.52)
    c.rotate(Math.PI)
  }
}

export function deckPaint() {
  const canvas = document.createElement('canvas')
  canvas.width=DECK_X*32
  canvas.height=DECK_Z*32
  const c=canvas.getContext('2d')
  c.translate(canvas.width/2,canvas.height/2)
  c.scale(16,16)
  runway(c,'07')
  c.rotate(Math.PI)
  runway(c,'08')
  c.rotate(Math.PI)
  for (const {x,z,w,d} of boxes) {
    for (const sx of [-1,1]) for (const sz of [-1,1]) {
      const a=x+sx*(w/2+.37), b=z+sz*(d/2+.37)
      line(c,[[a-sx*1.1,b],[a,b],[a,b-sz*1.1]],ochre,.17)
    }
  }
  objective(c)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return releaseImageOnUpload(texture)
}
