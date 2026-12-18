// The server reports centre mass. Move only the artwork to the outward face
// of the armour, or the actual deployed shield that intercepted the round.
export function armor(e,target,getAnchor){
  const {to,body}=e
  if(e.blocked&&target?.guard){
    const lateral=(body.x-to.x)*Math.cos(target.yaw)+(body.z-to.z)*Math.sin(target.yaw)
    const side=target.guard===1?'L':target.guard===2?'R':lateral<0?'L':'R'
    const shield=getAnchor?.(e.target,'shield'+side)
    if(shield&&shield.distanceToSquared(to)<8){
      to.copy(shield)
      return
    }
  }
  const distance=body.distanceTo(to)
  if(distance>1.25)to.lerp(body,.96/distance)
}
