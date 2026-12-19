import { clipDeck } from './impact-deck.mjs'
import { channels, strikeTime } from './impact-channel.mjs'
import { reaction } from './impact-support.mjs'

// World-space boxes and moving instances share the same ray subtraction.
// In a moving frame +Y is up, +Z is the bow / nose, and the origin is the
// waterline or the road. The packed coordinates survive turns and LOD swaps.
export function damageRow(rows,id) {
  if (!rows?.length || id < rows[0][0] || id > rows[rows.length-1][0]) return
  let lo=0, hi=rows.length
  while (lo<hi) {
    const mid=(lo+hi)>>>1
    if (rows[mid][0]<id) lo=mid+1
    else hi=mid
  }
  if (rows[lo]?.[0]===id) return rows[lo]
}

// A rotated span is not solid throughout its bounding rectangle. Clip to
// each sloping deck in station, cross-track and vertical coordinates before
// subtracting the same world-space cuts that the road supports use.
function deckRay(out,row,box,from,dx,dy,dz,lo,hi) {
  const range={}
  for (const s of box.segments) {
    if (!clipDeck(range,s,from.x,from.y,from.z,dx,dy,dz,lo,hi) || range.enter>=out.t) continue
    let {enter,exit}=range
    if(row?.[2]) enter=strikeTime(channels(box,row[2]),from,dx,dy,dz,enter,exit,0)
    if(enter<out.t) {out.box=box;out.t=enter}
  }
}

export function bodyRay(out, rows, box, from, dx,dy,dz, cx,cy,cz, fx,fz, hx,hy,hz, pitch=0,bank=0) {
  const row=damageRow(rows,box.id)
  if (row && row[1]>=box.hp) return
  const tilt=box.dynamic && row?.[2] ? reaction(box,row[2]) : null
  const roll=bank+(tilt?.list ?? 0)
  pitch+=tilt?.trim ?? 0
  const ox=from.x-cx, oy=from.y-cy+(tilt?.sink??0), oz=from.z-cz
  const cos=Math.cos(pitch), sin=Math.sin(pitch)
  const cr=Math.cos(roll), sr=Math.sin(roll)
  const ox1=ox*fz-oz*fx, oy1=(oy+box.h*.5)*cos+(ox*fx+oz*fz)*sin
  const ux=dx*fz-dz*fx, vy=dy*cos+(dx*fx+dz*fz)*sin
  const x=ox1*cr+oy1*sr, y=oy1*cr-ox1*sr-box.h*.5, z=(ox*fx+oz*fz)*cos-(oy+box.h*.5)*sin
  const u=ux*cr+vy*sr, v=vy*cr-ux*sr, w=(dx*fx+dz*fz)*cos-dy*sin
  let enter=0, exit=1
  if (!u) { if(Math.abs(x)>hx) return }
  else {
    const side=u>0?hx:-hx
    enter=Math.max(enter,(-side-x)/u)
    exit=Math.min(exit,(side-x)/u)
    if (enter>exit) return
  }
  if (!v) { if(Math.abs(y)>hy) return }
  else {
    const side=v>0?hy:-hy
    enter=Math.max(enter,(-side-y)/v)
    exit=Math.min(exit,(side-y)/v)
    if (enter>exit) return
  }
  if (!w) { if(Math.abs(z)>hz) return }
  else {
    const side=w>0?hz:-hz
    enter=Math.max(enter,(-side-z)/w)
    exit=Math.min(exit,(side-z)/w)
    if (enter>exit) return
  }
  if (enter>=out.t) return
  if (box.segments) return deckRay(out,row,box,from,dx,dy,dz,enter,exit)
  const local=box.dynamic
  const start=local ? {x,y:y+box.h*.5,z} : from
  if (row?.[2]) {
    enter=strikeTime(channels(box,row[2]),start,u,v,w,enter,exit,0)
    if (enter>=out.t) return
  }
  out.box=box
  out.t=enter
  if (local) {
    out.localFrom=start
    out.localHit={x:x+u*enter,y:start.y+v*enter,z:z+w*enter}
  }
}

export function bodyContact(out,from,dx,dy,dz) {
  if (!out.box) return null
  const {box,t,localHit,localFrom}=out
  return {
    id:box.id,t,x:from.x+dx*t,y:from.y+dy*t,z:from.z+dz*t,
    dynamic:!!box.dynamic,staticProp:!!box.staticProp,kind:box.kind,subkind:box.subkind,
    ...(box.dynamic && {localHit,localFrom})
  }
}
