import {Pattern} from './neon-mesh.mjs'
import {carrierStencil} from './neon-lettering.mjs'

// Turn the local sign maker's own letter shapes into lengths of raised
// glass. Follow only changes in ink coverage and simplify the stepped
// outline before bending. No fonts, strokes or glyph data are shipped.
function corners(loop,index,end,out) {
  const [ax,ay]=loop[index],[bx,by]=loop[end]
  const dx=bx-ax,dy=by-ay
  let value=.8*.8, pivot=-1
  const den=dx*dx+dy*dy
  for(let i=index+1;i<end;i++) {
    const x=loop[i][0]-ax,y=loop[i][1]-ay
    const a=den?Math.max(0,Math.min(1,(dx*x+dy*y)/den)):0
    const score=(x-a*dx)**2+(y-a*dy)**2
    if(score>value){pivot=i;value=score}
  }
  if(pivot<0)out.push(loop[index])
  else {
    corners(loop,index,pivot,out)
    corners(loop,pivot,end,out)
  }
}

export function outlines(mask,width,height) {
  const row=width+1
  const edges=new Map()
  function push(i,j) {
    let e=edges.get(i)
    if(!e)edges.set(i,e=[])
    e.push(j)
  }
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const k=x+y*width
    if(!mask[k])continue
    const p=x+y*row
    if(!y||!mask[k-width])push(p,p+1)
    if(x===width-1||!mask[k+1])push(p+1,p+1+row)
    if(y===height-1||!mask[k+width])push(p+row+1,p+row)
    if(!x||!mask[k-1])push(p+row,p)
  }
  const result=[]
  while(edges.size){
    const start=edges.keys().next().value
    const raw=[]
    let at=start
    do{
      raw.push([at%row,Math.floor(at/row)])
      const list=edges.get(at)
      if(!list)break
      const next=list.pop()
      if(!list.length)edges.delete(at)
      at=next
    }while(at!==start)
    if(raw.length<7)continue
    // Counter-clockwise holes can start midway across the top edge.
    // Start both windings at a corner to avoid a redundant lamp joint.
    let first=0
    for(let i=1;i<raw.length;i++){
      if(raw[i][1]<raw[first][1] || (raw[i][1]===raw[first][1]&&raw[i][0]<raw[first][0]))first=i
    }
    if(first)raw.push(...raw.splice(0,first))
    raw.push(raw[0])
    const line=[]
    corners(raw,0,raw.length-1,line)
    if(line.length>=3){
      line.push(line[0])
      result.push(line)
    }
  }
  return result
}

export function script(c=carrierStencil()){
  const p=new Pattern()
  if(!c)return p
  const x0=19,y0=24,w=60,h=249
  let data
  try {
    data=c.getImageData(x0,y0,w,h).data
  } catch(error) {
    // Browsers may deny canvas readback. Keep the full painted sign.
    if(error?.name==='SecurityError')return p
    throw error
  }
  const ink=new Uint8Array(w*h)
  for(let i=0;i<w*h;i++){
    ink[i]=Math.max(data[i*4],data[i*4+1])>=141 ? 1:0
  }
  for(const line of outlines(ink,w,h)){
    const kind=line[0][1]+y0<148 ? 25 : 26
    for(const x of [-.033,.033]){
      const bent=line.map(([u,v])=>[.59-Math.sign(x)*.8*((u+x0-1)/161-.5),1.-(v+y0-1)/331])
      p.tube(bent,kind,.0029,[x])
    }
  }
  return p
}
