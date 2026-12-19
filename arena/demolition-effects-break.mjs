import { seed, east, up, tau, V } from './fx-shapes.mjs'
import { channels } from './impact-channel.mjs'
import { damageRow } from './impact-body.mjs'

const outward=V().set(0,0,1)

// Cues name the real point of contact, which can be at the recessed end of
// an earlier shot. Recover the closest channel, not the centre of its cell.
export function woundAt(c,e,rows) {
  const list=damageRow(rows,c.id)?.[2]
  if(!list || !e.amount) return
  let nearest=Infinity, found
  for(const a of channels(c,list)) {
    const x=e.x-a.x,y=e.y-a.y,z=e.z-a.z
    const h=Math.max(0,Math.min(a.depth,x*a.dx+y*a.dy+z*a.dz))
    const d=(x-h*a.dx)**2+(y-h*a.dy)**2+(z-h*a.dz)**2
    if(d<nearest) {nearest=d;found=a}
  }
  if(nearest<.5) return found
}

export function shear(walls,cut,key,first,normal,side,vertical,energy,weight,skin) {
  const rail=cut.weapon===7, r=Math.min(3.2,cut.radius)
  const pieces=Math.max(2,Math.round((rail?4:5+r*1.45)*weight))
  const angle=seed(key)*tau
  for(let i=0;i<pieces;i++){
    const k=key+i*91, phi=angle+(i+seed(k+1)*.61)*tau/pieces
    const u=Math.cos(phi),v=Math.sin(phi)
    const edge=r*(.34+.56*seed(k+2)),size=Math.min(1.48,r*(.19+.41*seed(k+3)))
    const b=walls.take(k,-.08*seed(k+4),4.8,skin)
    const rib=i%4===1
    b.size.set(rib?.075:size*(.61+seed(k+5)),size*(.73+seed(k+6)),rib?.05:.045+.105*seed(k+7))
    b.p.copy(first).addScaledVector(side,edge*u).addScaledVector(vertical,edge*v)
    b.face.copy(normal)
    const eject=(rail?1.65:1)*energy*(.67+seed(k+8)*1.6)
    b.v.copy(normal).multiplyScalar(eject).addScaledVector(side,u*eject).addScaledVector(vertical,v*eject)
    b.v.y+=.35+seed(k+9)
    b.rotation.setFromUnitVectors(outward,normal)
    b.rest.setFromAxisAngle(outward,phi)
    b.rotation.multiply(b.rest)
    b.axis.copy(side).multiplyScalar(-v).addScaledVector(vertical,u).normalize()
    b.spin=(2.1+seed(k+10)*6.9)*(i%2?1:-1)
    if(!rail && !rib) b.heat=energy*(.32+seed(k+11)*.37)
    b.defer=false
  }
}

// Break the shaft above and below the impact at different lengths. The
// shaft drops with the deck, sharing the finite debris pool and sea test.
export function splitPost(stones,c,e,key) {
  const low=c.y-c.h*.5,top=c.y+c.h*.5
  const joint=Math.max(low+.1,Math.min(top-.1,e.y))
  let i=0
  for(const [base,height] of [[low,joint-low],[joint,top-joint]]) {
    const n=Math.ceil(height/1.24)
    for(let j=0;j<n;j++) {
      const k=key+113*(++i)
      const b=stones.take(k,-.07*seed(k),4.6,-2)
      const yaw=tau*seed(k+1),sin=Math.sin(yaw),cos=Math.cos(yaw)
      const y=base+height*(j+.5)/n, power=1/(.7+Math.abs(y-joint))
      b.p.set(c.x,y,c.z)
      b.size.set(c.w*.97,height/n,c.d*.94)
      b.rotation.setFromAxisAngle(up,yaw)
      b.face.set(cos,0,sin)
      b.axis.set(sin,0,-cos)
      b.v.set(cos*power,-.48,sin*power)
      b.spin=(.48+seed(k+2)*2.4)*power
      b.defer=false
    }
  }
}

// Roadside fittings use the steel pieces of the aggregate pool. Keep the
// original pole height, sign span and road bearing through the first kick.
export function splitFixture(stones,c,key) {
  const {axisX:x,axisZ:z,subkind}=c
  if(!Number.isFinite(x+z))return
  const base=c.y-c.h/2
  function part(i,offset,h,w,height,thickness) {
    const k=key+29*i, sign=seed(k)>.5?1:-1
    const b=stones.take(k,0,3.8,-3)
    b.p.set(c.x+offset*x,base+h,c.z+offset*z)
    b.size.set(w,height,thickness)
    b.rotation.setFromAxisAngle(up,Math.atan2(-z,x))
    b.axis.set(z,0,-x).normalize()
    b.face.set(x,0,z)
    b.v.set(x*sign*.61,-.45-seed(k+2)*.47,z*sign*.61)
    b.spin=sign*(1.45+1.25*seed(k+1))
    b.defer=false
  }
  if(subkind==='lamp'||subkind==='signal') {
    const lamp=subkind==='lamp'
    part(0,0,lamp?.88:.43,.05,lamp?1.72:.86,.05)
    part(1,lamp?-.19:0,lamp?1.71:.76,lamp?.4:.19,lamp?.055:.32,.11)
  } else if(subkind==='gantry') {
    part(0,-c.span*.5,.86,.055,1.72,.055)
    part(1,0,1.57,c.span,.43,.066)
  } else {
    part(0,-.78,c.h*.5,.06,c.h,.067)
    part(1,.78,c.h*.5,.06,c.h,.067)
    part(2,0,c.h,2.04,.069,.54)
  }
}

// Thin slabs break at their real stations and roll about the surviving
// longitudinal reinforcement. Never fling a grid of cubes up off the deck.
export function splitSpan(stones,c,e,key,weight) {
  const path=c.segments
  if(!path?.length) return
  let total=0
  for(const s of path) total+=1/Math.sqrt(s.inv)
  const n=Math.max(3,Math.min(10,Math.ceil(total*(.57+.48*weight))))
  let start=0,j=0
  for(let i=0;i<n;i++) {
    const k=key+i*101
    // Share the tear between neighbours. Unequal lengths and offsets
    // follow the bend instead of a row of identical rectangular tiles.
    const begin=i ? i+.58*(seed(k-101)-.5) : 0
    const end=i===n-1 ? n : i+1+.58*(seed(k)-.5)
    const d=.5*(begin+end)*total/n
    while(j<path.length-1 && start+1/Math.sqrt(path[j].inv)<d) start+=1/Math.sqrt(path[j++].inv)
    const s=path[j],inv=Math.sqrt(s.inv),t=(d-start)*inv
    const x=s.x+t*s.dx,y=s.y+t*s.dy,z=s.z+t*s.dz
    const side=seed(k+7)>.5?1:-1, offset=side*s.r*(.025+seed(k+1)*.22)
    const away=Math.hypot(x-e.x,z-e.z)
    const b=stones.take(k,-Math.min(.23,.021*away+.042*seed(k+2)),5.2,-1)
    b.p.set(x+s.dz*inv*offset,y-.12,z-s.dx*inv*offset)
    b.size.set(s.r*(1.72+.25*seed(k+3)),(end-begin)*total/n*(1.04+.17*seed(k+4)),.13+.081*seed(k+5))
    b.axis.set(s.dx*inv,0,s.dz*inv)
    b.rotation.setFromAxisAngle(up,Math.atan2(s.dx,s.dz))
    b.rest.setFromAxisAngle(east,-Math.PI/2)
    b.rotation.multiply(b.rest)
    b.face.copy(up)
    b.v.set(.18*(x-e.x),-.28-1.75/(.5+away),.18*(z-e.z))
    b.spin=side*(.46+seed(k+6)*1.49)
    b.defer=false
  }
}
