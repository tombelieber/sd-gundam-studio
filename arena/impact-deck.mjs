// Clip in the deck's own station, cross-track and grade coordinates. Reuse
// the interval both when finding the impact and when measuring the material
// remaining along the bore. A tilted lane is thinner than its enclosing box.
export function clipDeck(range,s,x,y,z,dx,dy,dz,enter,exit) {
  x-=s.x
  z-=s.z
  const along=(x*s.dx+z*s.dz)*s.inv, speed=(dx*s.dx+dz*s.dz)*s.inv
  const across=x*s.dz-z*s.dx, cross=dx*s.dz-dz*s.dx
  const r=s.r/Math.sqrt(s.inv)
  if (speed) {
    enter=Math.max(enter,((speed>0?0:1)-along)/speed)
    exit=Math.min(exit,((speed>0?1:0)-along)/speed)
  } else if (along<0 || along>1) return false
  if (cross) {
    enter=Math.max(enter,((cross>0?-r:r)-across)/cross)
    exit=Math.min(exit,((cross>0?r:-r)-across)/cross)
  } else if (Math.abs(across)>r) return false
  if (enter>exit) return false
  const height=y-s.y-along*s.dy, rate=dy-speed*s.dy
  if (rate) {
    enter=Math.max(enter,((rate>0?-s.thickness:0)-height)/rate)
    exit=Math.min(exit,((rate>0?0:-s.thickness)-height)/rate)
  } else if (height< -s.thickness || height>0) return false
  if (enter>exit) return false
  range.enter=enter
  range.exit=exit
  return true
}

export function deckSpan(segments,x,y,z,dx,dy,dz,limit) {
  const range={}
  let far=0
  for (const s of segments) {
    if (clipDeck(range,s,x,y,z,dx,dy,dz,0,limit)) far=Math.max(range.exit,far)
  }
  return far || Math.min(.38,limit)
}
