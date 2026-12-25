export const matchLimits = Object.freeze({x:560,y:155,z:440})
export const freeLimits = Object.freeze({...matchLimits,x:710,south:510})
// Full 15 x 12 km Hong Kong Metro (Stonecutters Bridge -> Full Kai Tak -> Kwun Tong -> Aberdeen).
export const metroLimits = Object.freeze({
  x:1500,y:220,z:1200,
  west:-1500,east:1500,north:-1200,south:1200
})

// The summit may be crossed from either side. The outer 224 units of
// each approach join the former limit with zero slope and curvature.
const summit=-340
export const shoulder=224, plateau=52
function position(x) {
  return Math.max(0,Math.min(1,1-(Math.abs(x-summit)-plateau)/shoulder))
}
export function southLimit(x,box) {
  if(!box?.south)return box?.z??matchLimits.z
  const t=position(x)
  return box.z+(box.south-box.z)*t*t*t*(10+t*(-15+6*t))
}
export function southSlope(x,box) {
  if(!box?.south)return 0
  const t=position(x)
  return -Math.sign(x-summit)*30*t*t*(1-t)*(1-t)*(box.south-box.z)/shoulder
}

// A conservative broad phase for roofs visible to a long-range shot.
export function nearSummit(x,z,hw,hd,range) {
  const dx=Math.abs(x-summit)-hw-range
  if(z+hd<matchLimits.z||dx>plateau+shoulder)return false
  return z-hd<=southLimit(summit+Math.max(0,dx),freeLimits)+range
}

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

// The city district is offset from the harbour origin. The signs of
// its wall coordinates need not match their outward normals.
function side(p,v,upper,dt,lower=-upper) {
  return v<0 ? -limit(p-lower,-v,dt) : limit(upper-p,v,dt)
}

export function nearBoundary(p,box,margin) {
  return p.x-(box.west??-box.x)<margin || box.x-p.x<margin ||
    p.z-(box.north??-box.z)<margin || southLimit(p.x,box)-p.z<margin ||
    box.y-p.y<margin
}

export function easeBoundary(p,box,dt,maxSpeed2=4900) {
  p.vx = side(p.x,p.vx,box.x,dt,box.west)
  p.vy = limit(box.y-p.y,p.vy,dt)
  if (!box.south||p.z<box.z-60) {
    p.vz = side(p.z,p.vz,box.z,dt,box.north)
    return
  }
  const edge=southLimit(p.x,box),m=southSlope(p.x,box)
  if(Math.abs(p.vx)<1e-9||!m){
    p.vz=limit(edge-p.z,p.vz,dt)
    return
  }
  // Brake normal to the bank. Keep tangential motion and follow an
  // inward bend without stepping over it when travelling at full boost.
  const norm=Math.sqrt(1+m*m)
  const vn=(p.vz-m*p.vx)/norm
  const cap=limit((edge-p.z)/norm,vn,dt)
  const remove=(vn-cap)/norm
  p.vx+=m*remove
  p.vz-=remove
  p.vz=Math.min(p.vz,(southLimit(p.x+p.vx*dt,box)-p.z)/dt)
  // Per-axis acceleration must not add free speed on a bank.
  const speed2=p.vx*p.vx+p.vz*p.vz
  if(speed2>maxSpeed2&&(remove>0||edge-p.z<1)){
    const scale=Math.sqrt(maxSpeed2/speed2)
    p.vx*=scale
    p.vz*=scale
  }
}

// Closest point on the smooth southern edge, for the warning distance
// and bearing. Solve the orthogonality condition in map coordinates.
export function southFoot(x,z,box) {
  let q=x
  for(let i=0;i<5;i++){
    const t=position(q)
    if(!t||t===1)break
    const m=southSlope(q,box),gap=southLimit(q,box)-z
    const k=(box.south-box.z)*60*t*(1-t)*(1-2*t)/(shoulder*shoulder)
    const delta=(q-x+gap*m)/Math.max(.35,1+m*m+gap*k)
    q-=Math.max(-64,Math.min(64,delta))
    if(Math.abs(delta)<.001)break
  }
  return q
}
