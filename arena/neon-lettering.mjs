import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, SRGBColorSpace } from 'three'
import { shape,lightbox,banner,disc } from './neon-trade.mjs'
import { shops } from './neon-signs.mjs'

// Signboards and fascia photographed head-on would look very different.
// Paint each independently. The backs of illuminated cabinets sit behind
// their own layer of display cases, mullions, hanging lights and grilles.
const face='"PingFang HK","PingFang TC","Noto Sans CJK TC","Microsoft JhengHei",sans-serif'
const brush='"Kaiti TC","STKaiti","BiauKai","Noto Serif CJK TC",'+face
const label='Arial,sans-serif'

function title(c,text,px,x,y,w,color,family=face,weight=700) {
  c.font=weight+' '+px+'px '+family
  c.fillStyle=color
  c.fillText(text,x,y,w)
}
function rule(c,x,y,w,h,paint) {
  c.fillStyle=paint
  c.fillRect(x,y,w,h)
}
function line(c,points,color,width) {
  c.strokeStyle=color
  c.lineWidth=width
  c.beginPath()
  c.moveTo(...points[0])
  for(let i=1;i<points.length;i++)c.lineTo(...points[i])
  c.stroke()
}

function overhead(c,shop,i) {
  const {name,english,note,gas,rim,paint}=shop
  rule(c,0,0,340,84,paint)
  // Mottled enamel and brass pinstripes through several decades of paint.
  for(let x=2;x<340;x+=6)rule(c,x,1,1,82,'#060c132e')
  for(const y of [4,78])rule(c,3,y,334,1,rim)
  const high=i%4===2
  if(high){
    rule(c,4,5,332,73,rim)
    rule(c,6,7,328,69,'#fffcda66')
  }
  title(c,name.split('').join(' '),43,170,32,220,high?paint:(i%2?gas:rim),i%3===1?face:brush,800)
  title(c,english,14,170,65,220,high?paint:'#ffecd0',label)
  for(const x of [31,309]){
    c.save()
    c.translate(x,42)
    c.rotate((x<150?-1:1)*Math.PI*.5)
    title(c,note.replaceAll(' • ',' '),9,0,0,60,high?paint:rim)
    c.restore()
    for(const d of [-10,10])rule(c,x+d,11,1.2,61,high?paint:rim)
  }
}

function vertical(c,shop,i) {
  const {name,english,gas,rim,paint}=shop
  const pawn=i===11,kirin=i===12
  c.save()
  if(shape.disc.has(i))disc(c,shop,i,title)
  else if(shape.banner.has(i))banner(c,shop,title,label)
  else if(shape.ceramic.has(i))lightbox(c,shop,i,title,label,brush)
  else if(pawn){
    c.beginPath()
    c.ellipse(82,192,74,108,0,0,Math.PI*2)
    c.moveTo(13,60)
    c.lineTo(27,11);c.lineTo(82,46);c.lineTo(138,11)
    c.lineTo(151,60);c.lineTo(107,128);c.lineTo(57,128);c.closePath()
    c.clip()
  }else{
    c.beginPath()
    c.roundRect(3,3,158,328,[i%3===0?27:4,i%3===0?27:4,7,7])
    c.clip()
  }
  if(shape.disc.has(i)||shape.banner.has(i)||shape.ceramic.has(i)){
    c.restore()
    return
  }
  rule(c,0,0,164,334,paint)
  rule(c,1,1,162,332,'#060e1ca5')
  for(let y=8;y<336;y+=7)rule(c,3,y,158,1,'#e9daca14')
  const accent=i%2 ? rim : gas
  if(pawn){
    for(const [r,color,width] of [[66,rim,3.1],[57,gas,2.4]]){
      c.beginPath()
      c.ellipse(82,192,r,r*1.47,0,0,Math.PI*2)
      c.strokeStyle=color
      c.lineWidth=width
      c.stroke()
    }
    line(c,[[31,22],[81,55],[134,22],[144,60],[108,93],[81,78],[57,93],[20,60],[31,22]],rim,3)
    line(c,[[42,57],[51,48],[76,65],[60,76],[42,57]],gas,2.5)
    line(c,[[124,57],[116,48],[89,65],[103,76],[124,57]],gas,2.5)
    c.save()
    c.translate(82,192)
    c.scale(1,1.45)
    title(c,'押',92,0,0,89,gas,brush,600)
    c.restore()
  }else{
    c.lineWidth=2.4
    c.strokeStyle=rim
    c.beginPath()
    c.roundRect(10,10,144,313,[i%3===0?22:4,i%3===0?22:4,5,5])
    c.stroke()
    if(i%4===0)line(c,[[16,315],[16,25],[148,25],[148,315]],accent,1.1)
    if(i%3===2){
      for(const x of [22,142])for(let y=23;y<309;y+=12)rule(c,x,y,3.6,4.1,'#ffe699')
    }
    for(const [j,char] of [...name].entries()){
      const x=kirin?48:82
      const y=50+j*65
      c.font=(i%3===1?'600 59px '+face:'600 63px '+brush)
      c.lineWidth=2.6
      c.strokeStyle='#0f1219'
      c.strokeText(char,x+1,y+2,92)
      c.fillStyle=j<2||i%4?gas:rim
      c.fillText(char,x,y,kirin?57:92)
    }
    // A bent-glass seahorse in profile. The glass tube banks are raised
    // off this painted carrier on their own clips when seen from close up.
    if(kirin){
      line(c,[[97,58],[86,39],[104,44],[121,29],[120,45],[139,51],[130,69],
        [111,71],[109,93],[132,123],[133,151],[116,196],[93,211],[90,245],
        [115,260],[136,246],[134,224],[119,229],[123,242]],gas,3.4)
      line(c,[[137,61],[115,57],[107,76],[95,88],[93,110],[119,135],[122,156],[108,183],[90,194]],rim,2.6)
      line(c,[[96,133],[110,148],[97,160]],gas,2.1)
      rule(c,113,46,4,4,'#fff6cc')
    }
    rule(c,22,278,120,1.3,rim)
    title(c,english,14,82,298,126,'#fff8da',label)
    if(i%4===1)for(const x of [23,140])rule(c,x,31,1.8,231,gas)
  }
  c.restore()
}

function interior(c,shop,i) {
  const {inside,paint,rim,name,note}=shop
  let state=i+21
  const rand=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
  const rectangular=(x,y,w,h,t)=>rule(c,x,y,w,h,t)
  const r=rectangular
  const gradient=c.createLinearGradient(0,0,0,238)
  gradient.addColorStop(0,paint)
  gradient.addColorStop(.32,inside)
  gradient.addColorStop(1,'#1a1714')
  r(0,0,340,240,gradient)
  // Small fields of glazed wall tile on the upper return.
  for(let x=0;x<340;x+=19)r(x,0,1,225,'#120d1355')
  for(let y=0;y<219;y+=12)r(0,y,340,1,'#231b1766')
  const dining=shape.food.has(i)
  const cabinet=dining?2:4
  for(let j=0;j<cabinet;j++){
    const w=dining?72:78,x=dining?6+256*j:8+j*82
    r(x,36,w,185,paint)
    r(x+3,40,w-6,174,'#1d1518')
    const rows=dining?4:5
    for(let k=0;k<rows;k++){
      const y=44+k*(166/rows)
      r(x+5,y,w-10,164/rows-3,inside+'4f')
      let s=x+6
      while(s<x+w-10){
        const width=3+rand()*7,h=6+rand()*22
        const base=y+166/rows-4
        r(s,base-h,width,h,['#a22b24','#c48c33','#2c5235','#e4dbc7','#422720','#868589'][Math.floor(rand()*6)])
        r(s+.4,base-h,width*.3,h,inside+'55')
        r(s+1,base-h*.6,width-2,h*.33,inside+'a4')
        s+=width+1+rand()
      }
      r(x+4,y,w-8,2.6,inside)
      r(x+4,y+3,w-8,2,inside+'6e')
    }
  }
  if(dining){
    r(85,44,170,54,'#4c3531')
    for(let j=0;j<3;j++){
      r(88+j*56,47,52,47,'#f1e1bb')
      const line=note.split(' • ')[j]
      title(c,line||name,12,114+j*56,58,44,paint)
      for(let k=0;k<4;k++)r(94+56*j,68+5*k,36+rand()*7,1.7,'#684831')
    }
    r(92,111,159,64,'#725240')
    r(97,115,149,58,'#2c1912')
    r(97,115,149,6,rim)
    for(let j=0;j<11;j++){
      r(106+j*13,122,2,27,'#9f9186')
      r(104+j*13,138,7,13,j%2?'#ae361f':'#be6026')
    }
    r(76,167,190,52,paint)
    r(76,166,190,6,inside)
  }
  // A framed board inside the window also supplies the printed menu
  // for the projecting cases outside each business.
  r(3,86,81,145,paint)
  r(6,89,75,139,'#f6e7c8')
  r(9,92,69,22,paint)
  title(c,name,14,43,103,65,inside,brush,700)
  for(const [k,item] of note.split(' • ').entries()){
    const y=124+29*k
    title(c,item,13,39,y+4,51,paint,face,600)
    r(13,y+15,53,1,paint)
    for(let j=0;j<9;j++)r(13+6*j,y+18,2+2*rand(),2,'#715847')
  }
  r(7,208,73,16,paint)
  title(c,shop.english,8,43,216,66,'#ffecca',label)
  for(let k=0;k<3;k++){
    r(16+k*110,22+rand()*3,87,5,'#fff7d5')
    r(17+k*110,27,84,7,inside+'66')
  }
  const falloff=c.createLinearGradient(0,0,340,0)
  for(const [k,t] of [[0,'#01031399'],[.25,'#0c0b1612'],[.6,'#15111224'],[1,'#02031697']])falloff.addColorStop(k,t)
  r(0,0,340,240,falloff)
}

// Render the small stencil separately so the GPU never has to read the
// entire storefront atlas back from memory to bend a single set of tubes.
export function carrierStencil() {
  if(typeof document==='undefined')return null
  const canvas=document.createElement('canvas')
  canvas.width=164
  canvas.height=334
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  if(!ctx)return null
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  ctx.lineJoin=ctx.lineCap='round'
  vertical(ctx,shops[shape.kirin],shape.kirin)
  return ctx
}

export function lettering() {
  if(typeof document==='undefined')return null
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=2048
  const c=canvas.getContext('2d')
  if(!c)return null
  c.textAlign='center'
  c.textBaseline='middle'
  c.lineJoin=c.lineCap='round'
  for(const [i,shop] of shops.entries()){
    c.save()
    c.translate(i%4*512+3,Math.floor(i/4)*340+3)
    vertical(c,shop,i)
    c.translate(166,0)
    overhead(c,shop,i)
    c.translate(0,90)
    interior(c,shop,i)
    c.restore()
  }
  const texture=new CanvasTexture(canvas)
  texture.name='Kowloon · baked enamel, handbent tubing and shop windows'
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return releaseImageOnUpload(texture)
}
