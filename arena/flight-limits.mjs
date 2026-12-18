export const matchLimits = Object.freeze({x:560,y:155,z:440})
export const freeLimits = Object.freeze({...matchLimits,x:710})

// Cap only the outward component. A stepped brake covers
// d = v² / (2a) + v·dt / 2. Leave at most one short tick at the wall,
// where travel() clears the remaining motion on contact.
function limit(distance,speed,dt) {
  if (speed <= 0 || distance > 48) return speed
  if (distance <= 0) return 0
  const a = 58
  const h = .5 * a * dt
  return Math.min(speed, Math.sqrt(h*h + 2*a*distance) - h, distance/dt)
}

function side(p,v,bound,dt) {
  return v<0 ? -limit(bound+p,-v,dt) : limit(bound-p,v,dt)
}

export function easeBoundary(p,box,dt) {
  p.vx = side(p.x,p.vx,box.x,dt)
  p.vz = side(p.z,p.vz,box.z,dt)
  p.vy = limit(box.y-p.y,p.vy,dt)
}
