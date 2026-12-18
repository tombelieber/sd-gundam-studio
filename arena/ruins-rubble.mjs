import { finish as f, paint, randomFor } from './ruins-mesh.mjs'
import { isLand } from './shore.mjs'
import { up } from './ruins-cut.mjs'
import { terrainHeight } from './terrain-height.mjs'

// Sample by the area of the clipped floor triangles. A thin, rotated corner
// cannot receive the same heap of material as an entire collapsed tower.
function scatter(cuts,area,rng) {
  let choice=rng()*area
  for (const {a,b,c,area:size} of cuts) {
    if ((choice-=size)>0) continue
    const w=Math.sqrt(rng()),v=rng()*w,u=w-v
    return [a[0]*(1-w)+b[0]*u+c[0]*v,a[1]*(1-w)+b[1]*u+c[1]*v]
  }
  return cuts[0].a
}

function margin(edges,x,z) {
  let nearest=Infinity
  for (const e of edges) {
    const dx=x-e.x,dz=z-e.z
    const projection=Math.max(0,Math.min(e.width,dx*e.ux+dz*e.uz))
    nearest=Math.min(nearest,(dx-projection*e.ux)**2+(dz-projection*e.uz)**2)
  }
  return Math.sqrt(nearest)
}

function stone(m,rng,x,y,z,r,h,kind,tone,flat) {
  const sides=flat?4:4+Math.floor(rng()*3)
  const angle=rng()*Math.PI,ratio=flat ? .33+rng()*.39:.64+rng()*.44
  const dx=Math.cos(angle),dz=Math.sin(angle)
  if (kind===f.glass) {
    // Thin shards still carry part of a glazing bead along the old edge.
    const a=[x-dx*r,y,z-dz*r],b=[x+dx*r,y+.37*h,z+dz*r]
    const c=[x+.63*dz*r,y+.12*h,z-.63*dx*r]
    m.face(kind,tone,a,b,c)
    m.wire(a,b,.009,f.steel,.82)
    return
  }
  const l=h*(rng()-.5),k=h*(rng()-.5)
  const center=[x,y+h,z]
  let a,b,first,second
  for (let i=0;i<=sides;i++) {
    let c,d
    if (i<sides) {
      const theta=(i+.39+rng()*.2)*Math.PI*2/sides
      const u=Math.cos(theta),v=Math.sin(theta)
      const q=r*(.82+rng()*.3)
      const ex=q*(dx*u-dz*v*ratio),ez=q*(dz*u+dx*v*ratio)
      const shrink=flat ? .91:.56+.4*rng()
      c=[x+ex,y-.022,z+ez]
      d=[x+ex*shrink,y+h*(.53+rng()*.4)+l*u+k*v,z+ez*shrink]
      if (!i) { first=c;second=d }
    } else { c=first;d=second }
    if (i) {
      m.face(kind,tone*.68,a,c,d,b)
      m.face(kind,tone,b,d,center)
    }
    a=c;b=d
  }
}

function sheet(m,p,rng,kind) {
  const w=.41+.8*rng(), h=.43+rng()*.33
  let a=p(-w,.025,-h), b=p(-w,.044,h)
  for (let i=1;i<=7;i++) {
    const x=w*(i/3.5-1)
    const y=.025+.16*(1-x*x/(w*w))+.017*(i%2)
    const c=p(x,y,-h), d=p(x,y+.15*rng(),h*(.49+rng()*.51))
    m.face(kind,.62+rng()*.44,a,b,d,c)
    if (i%2) m.wire(c,d,.015,f.steel)
    a=c;b=d
  }
  m.beam(p(-w,.038,-h),p(w,.078,-h),.022,f.warning)
}

function spill(m,rng,x,y,z,r,kind,cell) {
  const angle=rng()*Math.PI*2
  const u=Math.cos(angle),v=Math.sin(angle)
  const p=(a,b,c)=>[x+r*(a*u-c*v),y+b*r,z+r*(a*v+c*u)]
  if (kind==='cargo') sheet(m,p,rng,paint(cell))
  else {
    const tilt=p(.09,.16,.11)
    m.beam(p(-.56,.024,-.17),tilt,.046,f.steel,.85)
    m.beam(tilt,p(.82,.072,.081),.045,f.rust,.76)
    for (let j=0;j<4;j++) {
      const a=rng()*.6-.31,b=p(a,.16,.095)
      m.wire(p(a,.018,-.16),b,.009)
      m.wire(b,p(a+.09,rng()*.24,.36),.008)
    }
  }
}

// A collapsed stack leaves one low bed, continuous across the individual
// cell boundaries. Derive the relief in world space for matching edge heights.
function blanket(m,floor,at,base) {
  function split(a,b,c,level) {
    const midpoint=(p,q)=>[(p[0]+q[0])*.5,(p[1]+q[1])*.5]
    if (level>0) {
      const d=midpoint(a,b),e=midpoint(b,c),f=midpoint(c,a)
      split(a,d,f,level-1)
      split(b,e,d,level-1)
      split(c,f,e,level-1)
      split(d,e,f,level-1)
    } else {
      const point=([x,z])=>[x,at(x,z),z]
      m.face(f.dust,.69+.13*Math.sin(a[0]*21+b[1]*8),point(a),point(b),point(c))
    }
  }
  for (const {a,b,c,area} of floor.cuts) split(a,b,c,area>2?2:1)
  for (const {x,z,width,ux,uz} of floor.edges) {
    const x2=x+ux*width,z2=z+uz*width
    m.face(f.dust,.49,[x,at(x,z),z],[x2,at(x2,z2),z2],[x2,base(x2,z2)-.036,z2],[x,base(x,z)-.036,z])
  }
}

function truss(m,rng,x,y,z,r) {
  const angle=rng()*Math.PI
  const u=Math.cos(angle)*r,v=Math.sin(angle)*r
  const at=(a,b,c)=>[x+u*a-v*c,y+.11+r*(b-.062*a),z+v*a+u*c]
  for (const cross of [-.27,.27]) {
    m.beam(at(-1,.02,cross),at(.81,.02,cross),.027,f.steel,.89,1.47)
    m.beam(at(.81,.02,cross),at(1.1,-.086,cross+.04),.025,f.rust,.8)
  }
  for (let k=-.92;k<.81;k+=.44) {
    m.beam(at(k,.016,-.27),at(k,.016,.27),.022,f.steel,.97)
    if (rng()<.55) {
      m.face(f.glass,.61,at(k,.018,-.25),at(k+.36,.018,-.25),at(k+.06,.018,.21))
    }
  }
}

function gondola(m,rng,x,y,z) {
  const angle=rng()*Math.PI
  const a=Math.cos(angle),b=Math.sin(angle)
  const p=(u,v,w)=>[x+u*a-w*b,y+v+u*.15,z+u*b+w*a]
  for (const side of [-.17,.17]) {
    const start=p(-.24,.084,side),end=p(.24,.078,side)
    const left=p(-.27,.267,side),right=p(.15,.38,side)
    m.beam(start,end,.049,f.cabin,.68)
    m.beam(left,right,.031,f.cabin,.97)
    m.beam(start,left,.017,f.steel)
    m.beam(end,right,.016,f.rust)
    m.face(f.glass,.63,start,end,right,p(-.109,.165,side))
  }
  m.face(f.cabin,.82,p(-.27,.267,-.17),p(.15,.38,-.17),p(.15,.38,.17),p(-.27,.267,.17))
  m.wire(p(.13,.38,.11),p(-.23,.19,.41),.012)
}

// A frame from the upper facade folds around a concrete spandrel as it
// settles. Bury its ends and let the twisted centre bridge the loose chips.
function remnant(m,cell,floor,area,weight,at,fine) {
  if (area<6 || weight<.25) return
  const rng=randomFor(23876+cell.id*83)
  const run=()=>scatter(floor.cuts,area,rng)
  let [x,z]=run(),space=margin(floor.edges,x,z)
  for (let i=1;i<5 && space<1.52;i++) {
    const [u,v]=run(),limit=margin(floor.edges,u,v)
    if (limit>space) {x=u;z=v;space=limit}
  }
  const size=Math.min(.76*space,(1.21+1.08*rng())*(.72+.28*weight))
  if (size<.61 || (floor.ground&&!isLand(x,z))) return
  const y=at(x,z),angle=rng()*Math.PI
  const c=Math.cos(angle),s=Math.sin(angle)
  const roll=.31+.48*rng(),sag=.11+rng()*.113
  // Even the loose ties stay below the pilot's 1.6-unit sight line.
  const rise=Math.min(1.18,size)
  const p=(u,h,v)=>[x+size*(u*c+v*s),y+rise*(h+.215+v*roll-sag*u*u),z+size*(v*c-u*s)]
  const glass=cell.glass && cell.id%4!==1
  const slots=glass?4:3
  const edge=.34
  for (let i=0;i<slots;i++) {
    const a=2*i/slots-1,b=a+2/slots
    const top=p(a,.04,edge),right=p(b,.04,edge)
    const left=p(a,.04,-edge),base=p(b,.04,-edge)
    const snapped=rng()<.46,tone=.63+rng()*.54
    if (!fine) {
      m.face(f.concrete,.73,top,right,p(b,-.051,edge),p(a,-.051,edge))
      m.face(f.steel,.56,base,left,p(a,-.032,-edge),p(b,-.032,-edge))
      m.face(glass?f.panel:f.plate,tone,top,right,base,snapped?p(a+.22,.08,.019):left)
      if (glass) m.beam(p(a,.062,edge),p(b,.062,edge),.019,f.plaster,.92)
    } else {
      m.beam(left,top,.014,f.steel,1.3)
      m.beam(left,base,.017,f.steel,.76)
      if (i%2===0) {
        const tip=p(a+.087,.12,.47)
        m.wire(top,tip,.009)
        m.wire(tip,p(a+.11,.013,.55),.009)
      }
      if (snapped) {
        m.face(glass?f.glass:f.plaster,.87,left,p(a+.15,.18,.036),p(a+.19,.14,-.18))
        m.wire(top,p(a-.06,.24,.45),.008)
      }
    }
  }
  if (fine) {
    const kink=p(1.06,.09,.34)
    m.beam(p(1,.037,-edge),kink,.021)
    m.wire(kink,p(1.19,-.02,.47),.011,f.rust)
  }
}

export function rubble(m,{cell,site,decks,mask},fine) {
  const floor=decks.find(d=>d.floor)
  if (!floor) return
  const {cuts,ground,y}=floor
  const area=cuts.reduce((s,q)=>s+q.area,0)
  if (area<.028) return
  const base=(x,z)=>ground && !site.kind?terrainHeight(x,z):y
  const wheel=site.landmark?.key==='wheel'
  if (wheel && !ground) return
  const stack=!(mask&up) && !(cell.faces&up) && !site.kind && !wheel
  const weight=stack?Math.min(1,(site.h-y)*.027):0
  const at=stack?(x,z)=>base(x,z)+(.072+.221*weight)*
    (.73+.24*Math.sin(x*1.85-z*.38)+.17*Math.cos(z*2.84+x*.79)):base
  if (stack&&!fine) blanket(m,floor,at,base)
  if (stack) remnant(m,cell,floor,area,weight,at,fine)
  const scatterSeed=cell.id+17623
  const cargo=site.kind==='cargo'
  const reach=Math.min(1,Math.sqrt(area)*.5)
  const sites=Math.ceil(Math.min(stack?17:10,area/(stack?2.3:4)))
  for (let i=0;i<sites;i++) {
    const rng=randomFor(scatterSeed+Math.imul(911609,i))
    const [x,z]=scatter(cuts,area,rng)
    if (ground && !site.kind && !isLand(x,z)) continue
    const surface=at(x,z)+.009
    // Only ground on dry land can support debris beyond the old facade.
    // Elevated slabs and ferry quays must retain all pieces on deck.
    const limit=ground && site.lot[4]>=0?Infinity:margin(floor.edges,x,z)
    const r=Math.min(reach*(.52+.61*rng())*(1+.31*weight),.73*limit)
    if (r<.042) continue
    const extent=Math.max(Math.abs(x-cell.x)/cell.w,Math.abs(z-cell.z)/cell.d)
    const height=(ground ? .13:.088)*r*(.63+extent*3.8)+.087*weight
    if (!fine) {
      const kind=cargo?f.carbon:stack && i%4===2?f.concrete:f.dust
      stone(m,rng,x,surface,z,r*1.1,height,kind,.52+rng()*.39,i%3===0)
      continue
    }
    // A small fan at each impact grounds the silhouettes in powder and soot.
    const center=[x,surface,z]
    let last=[x+r,surface,z]
    for (let j=1;j<=8;j++) {
      const a=j*Math.PI/4,w=Math.min(r*(1.21+rng()*.57),limit*.94)
      const u=x+Math.cos(a)*w,v=z+Math.sin(a)*w
      const tip=[u,at(u,v)+.007+rng()*.006,v]
      m.stain(center,last,tip)
      last=tip
    }
    const count=5+Math.floor(r*8)
    for (let k=0;k<count;k++) {
      const a=rng()*2*Math.PI,d=(.24+rng()*.88)*r
      const u=x+Math.sin(a)*d,v=z+Math.cos(a)*d
      const radius=Math.min(r*(k<3 ? .26+rng()*.37:.063+rng()*.22),.74*(limit-d))
      if (radius<.024) continue
      const material=cargo?(rng()>.49?f.steel:f.carbon):cell.glass&&rng()<.16?f.glass:rng()<.8?f.concrete:f.plaster
      stone(m,rng,u,at(u,v)+.008,v,radius,radius*(.22+rng()*.57),
        material,.43+rng()*.8,k<3)
    }
    if (wheel && i%2===0) gondola(m,rng,x,surface+.033,z)
    if ((stack && i%5===0 && cell.glass)||wheel) truss(m,rng,x,surface,z,r)
    if (i%3===0 || cargo) spill(m,rng,x,surface,z,r,site.kind,cell)
  }
}
