// A sign maker bends a different carrier for each trade. The lit area
// excludes the reach of the bracket as well as the gap beside the wall.
export const shape={
  pawn:11, kirin:12,
  disc:new Set([1,8,9,20]),
  banner:new Set([2,3,13,14,21,22]),
  ceramic:new Set([4,5,7,10,16,17,19]),
  food:new Set([0,2,4,5,12,17,23])
}

export function mount(s,ceiling) {
  if(!s.projecting)return
  const {style:i,seed}=s
  const room=s.reach*.8
  const small=shape.disc.has(i)||shape.banner.has(i)
  let y=small ? 1.26+.75*seed : 1.38+1.08*seed
  let h=room*(2.28+.4*seed)
  if(i===shape.pawn)h=room*1.58
  else if(i===shape.kirin){
    h=room*2.13
    y=1.34+.56*seed
  }else if(shape.disc.has(i))h=room
  else if(shape.banner.has(i))h=room*.543
  else if(shape.ceramic.has(i))h=room*1.93
  s.lift=Math.min(y,ceiling-h-.14)
  if(s.lift<1.16){
    s.lift=1.16
    h=Math.min(h,ceiling-1.25)
  }
  s.height=h
  s.projecting=h>.31
}

function ring(c,x,y,rx,ry,color,w) {
  c.beginPath()
  c.ellipse(x,y,rx,ry,0,0,Math.PI*2)
  c.strokeStyle=color
  c.lineWidth=w
  c.stroke()
}

// Draw a tube emblem in a square work area. The disc stretches to the
// tall UV cell here, then returns to the right aspect ratio on the street.
export function disc(c,shop,i,title){
  const {name,paint,rim,gas}=shop
  c.scale(1,334/164)
  c.beginPath()
  c.arc(82,82,79,0,Math.PI*2)
  c.clip()
  c.fillStyle=paint
  c.fillRect(0,0,164,164)
  c.fillStyle='#120e1a8f'
  c.fillRect(0,0,164,164)
  ring(c,82,82,72,72,rim,2.1)
  ring(c,82,82,65,65,gas,1.1)
  if(i===1){
    c.strokeStyle=gas
    c.lineWidth=5
    c.beginPath()
    c.moveTo(60,84)
    c.lineTo(60,44);c.lineTo(98,38);c.lineTo(98,79);c.stroke()
    ring(c,51,85,10,6,gas,5);ring(c,90,80,10,6,gas,5)
  }else if(i===8){
    ring(c,82,68,34,34,rim,1.6)
    for(let j=0;j<12;j++){
      const a=j*Math.PI/6
      ring(c,82+27*Math.cos(a),68+27*Math.sin(a),1,1,gas,2.6)
    }
    c.beginPath();c.moveTo(68,58);c.lineTo(82,68);c.lineTo(99,51)
    c.strokeStyle=gas;c.lineWidth=3.4;c.stroke()
  }else if(i===9){
    c.strokeStyle=gas;c.lineWidth=3.7;c.strokeRect(41,48,82,48)
    c.strokeRect(57,38,21,9)
    ring(c,82,72,17,17,rim,2.6);ring(c,99,59,3,3,rim,1.4)
    ring(c,82,72,11,11,gas,2)
  }else{
    c.save()
    c.translate(82,69)
    for(let j=0;j<7;j++){
      c.rotate(Math.PI*2/7)
      ring(c,0,24,9,16,gas,2)
    }
    c.restore()
    ring(c,82,69,10,10,rim,3)
  }
  title(c,name,18,82,118,87,rim)
}

export function banner(c,shop,title,label){
  const {name,paint,english,rim,gas}=shop
  c.scale(1,334/88)
  c.beginPath()
  c.roundRect(2,1,160,86,7)
  c.clip()
  c.fillStyle=paint;c.fillRect(0,0,164,88)
  c.fillStyle='#1011169e';c.fillRect(0,0,164,88)
  c.strokeStyle=rim;c.lineWidth=1.1;c.strokeRect(7,6,150,76)
  c.strokeStyle=gas;c.lineWidth=.6;c.strokeRect(11,9,142,69)
  title(c,name,32,82,33,134,gas)
  title(c,english,12,82,64,126,rim,label)
}

export function lightbox(c,shop,i,title,label,brush) {
  const {name,paint,english,gas,rim}=shop
  c.fillStyle=i===10||i===19?'#b0e8ce':i===7?'#c6e7ee':'#f5e2b1'
  c.fillRect(3,3,158,328)
  c.strokeStyle=paint;c.lineWidth=6;c.strokeRect(6,6,152,322)
  c.lineWidth=1.3;c.strokeRect(13,12,138,308)
  c.fillStyle=paint;c.fillRect(15,264,134,56)
  c.fillRect(30,19,103,31)
  title(c,english,19,82,34,88,rim,label)
  for(const [j,char] of [...name].entries())title(c,char,52,82,77+j*53,85,paint,i%2?brush:undefined)
  title(c,shop.note.split(' • ')[0],27,82,292,103,gas)
}
