import { ceiling, cutPier, cutRim, serviceBay, workstation } from './ruins-services.mjs'
import { finish as f,frame,paint,randomFor } from './ruins-mesh.mjs'

// Each floor breaks along a different contour. The soffit is smoke-stained,
// while the exposed aggregate and the ends of the bars catch directional light.
function brokenFloor(m,p,y,width,rng) {
  const count=Math.ceil(width/(.29+rng()*.19))
  const center=rng()*width,radius=.36+rng()*1.3
  const sag=rng()>.43 ? .12+rng()*.38:0
  let a=p(0,y,.07), b=p(0,y-.065,.052)
  for (let k=1;k<=count;k++) {
    const x=width*k/count
    const drop=sag*Math.max(0,1-Math.abs(x-center)/radius)
    const depth=.068+(.045+drop*.64+rng()**2*.38)*Math.min(1,x*4,(width-x)*4)
    const c=p(x,y-.069-rng()*.091-drop,depth-.044+rng()*.085)
    const d=p(x,y-.036+rng()*.07-drop,depth)
    const left=width*(k-1)/count
    m.face(f.concrete,.46+rng()*.65,a,b,c,d)
    m.face(f.ceiling,.7,b,p(left,y-.08),p(x,y-.08),c)
    m.face(f.plate,.71,p(left,y),a,d,p(x,y))
    if (rng()<.48) {
      const u=left+(x-left)*.62
      const bend=p(u-.026,y-.044,depth+.08)
      m.wire(p(u,y-.048,.045),bend,.007)
      m.wire(bend,p(u+.064*rng(),y-.03-rng()*.24,depth+.11+rng()*.16),.006)
    }
    if (rng()<.17 && x-left>.17) {
      m.face(f.plaster,.17+rng()*.48,b,c,
        p(x-.04,y-.153-rng()*.17-drop,.096),p(left+.075,y-.32-drop,.148))
    }
    a=d;b=c
  }
}

// A severed power conduit with slack below a broken mullion or beam.
function cable(m,p,x,y,rng) {
  const deep=.18+rng()*.37, sag=.38+rng()**2*1.15
  let a=p(x,y,.01)
  for (let i=1;i<=5;i++) {
    const t=i/5, b=p(x-.18*Math.sin(4*t),y-t*sag,deep*(t+.35*Math.sin(t*3.14)))
    m.wire(a,b,.009,f.carbon)
    a=b
  }
  if (rng()>.78) m.wire(a,[a[0]+.007,a[1]-.026,a[2]+.004],.014,f.light)
}

function jamb(m,p,u,w,rng,sign,glass) {
  const {low,high,width}=w
  const height=high-low
  const reach=Math.min(width*.45,1)
  const point=(x,y,d)=>p(u+sign*x,y,d)
  let y=low-.095
  let a=point(.22*reach,y,.024),b=point(.08*reach,y,-.18)
  let broken=.34
  while (y<high+.092) {
    const left=point(-.153,y,.014)
    y=Math.min(high+.095,y+.145+rng()*.31)
    const bias=Math.min(1,Math.abs(y-(low+high)/2)/height*2)
    broken=broken*.47+rng()*.43
    const protrusion=reach*(.043+broken*broken+.38*bias**4)
    const c=point(protrusion-.046*rng(),y,-.08-.14*rng())
    const d=point(protrusion,y,.12*rng()-.067)
    m.face(f.carbon,.62,left,point(-.14,y,.013),d,a)
    m.face(f.concrete,.31+rng()*.64,a,b,c,d)
    if (glass && rng()<.24) {
      m.face(f.glass,.37+rng()*.58,a,d,point(protrusion+.29*rng(),y-.038,.126))
    }
    if (rng()<.21) {
      const kink=point(protrusion+.031,y,-.034)
      m.wire(point(-.11,y,-.04),kink,.018)
      m.wire(kink,point(protrusion+.27*rng(),y-.314,-.18),.014)
    }
    a=d;b=c
  }
  m.beam(point(-.11,low,.01),point(.32*reach,low+.62,.11),.052)
  m.beam(point(-.14,high,-.05),point(.21*reach,high-.74,.12),.055,f.rust)
  // A loose curtain rail remains fastened to a single intact fitting.
  if (height>1.6) {
    const anchor=high-height*(.08+rng()*.48)
    const end=point(reach*(.21+rng()*.56),anchor-height*.32,.16)
    m.beam(point(-.098,anchor,.02),end,.032,f.steel,.82,1.45)
    m.wire(end,point(reach*.49,anchor-height*.33-.36,-.09),.012)
  }
}

// At a corner both surviving restraints pull on the curtain wall. The
// dragged glazing stays caught along a bent rail, losing panes towards
// its free end. Keep the central flight corridor clear of these remnants.
function curtain(m,edge,y,sx,sy,cell,rng) {
  const surface=frame(edge)
  const x=sx>0?0:edge.width
  const width=Math.min(edge.width*(edge.start && edge.end ? .5 : .91),1.24+rng()*1.16)
  if (width<.43 || cell.h<2.8) return
  const reach=Math.min(cell.h*.225,(sy<0?1.18:.69)+rng()*.76)
  const count=Math.ceil(width/.316)
  const p=(u,v,n)=>surface(x+sx*u,y+sy*v,n)
  let a=p(-.09,-.13,.047),b=p(-.04,reach,.068)
  const bend=.15+rng()*.44
  for (let i=1;i<=count;i++) {
    const t=i/count
    const u=t*width
    const drop=reach*((1.-t)**1.37+.18*rng())
    const offset=bend*(.25+1.3*t)*(1.23-t)
    const d=p(u,-.112+.16*rng(),.085)
    const c=p(u+.093*rng(),drop,offset)
    if (rng()>.18 || i===1) {
      const tip=p(u-.052,drop-.07-.26*rng(),offset)
      m.face(f.glass,.39+rng()*.94,a,b,tip,d)
      if (rng()>.43) m.face(f.glass,1.63,b,c,tip)
    }
    m.beam(a,d,.037,f.rust,.94)
    if (i<count) {
      const bent=p(u-.049,drop*.68,.057)
      m.beam(d,bent,.018,f.steel,1.12)
      m.beam(bent,c,.016,f.steel,.79)
      if (i<3) m.beam(b,c,.022,f.steel,.82)
    }
    a=d;b=c
  }
  const sheared=p(width*.42,reach*.72,.82*bend)
  m.beam(p(-.13,reach*.58,.062),sheared,.044,f.steel,.86)
  m.beam(sheared,p(width*.76,reach*.88,bend+.12),.039,f.steel,.74)
}

// Keep a curtain wall thickness around the broken horizontal edges, in the
// lot's own bearing. Shapes spill across the mask seam, never across a tunnel.
function spandrel(m,edge,y,sign,rng,glass) {
  const p=frame(edge)
  const n=Math.ceil(edge.width/.26)
  let h=.14
  for (let j=1;j<=n;j++) {
    const x=edge.width*(j-1)/n,q=edge.width*j/n
    const degree=1.-Math.min(1,Math.min(x,edge.width-x)*1.16)
    const height=.018+rng()**2.35*.32+.22*degree
    const a=p(x,y-.147*sign,.019),b=p(q,y-.147*sign,.019)
    const c=p(q,y+height*sign,.043),d=p(x,y+h*sign,.043)
    m.face(f.concrete,.28+rng()*.53,a,b,c,d)
    m.face(f.carbon,.64,d,c,p(q,y,-.116),p(x,y,-.116))
    h=height
    if (rng()>.69) {
      m.face(glass?f.glass:f.plaster,.25+rng()*.58,d,c,
        p(q-.027,y+sign*(height+rng()*.27),.14*rng()))
    }
    if (rng()<.36) {
      const start=p(x,y-.1*sign,.018),kink=p(x,y+sign*.115,-.042)
      m.wire(start,kink,.011)
      m.wire(kink,p(x+rng()*.14,y+sign*(.19+rng()*.31),-.17),.009)
    }
  }
  if (edge.width<.6) return
  const x=edge.width*(.17+rng()*.66),out=.27+rng()*.52
  m.beam(p(x,y-.08*sign),p(x-.12,y+sign*out,.075),.047,f.steel,.76)
  if (sign<0) {
    cable(m,p,x,y-.12,rng)
    if (edge.width>1.48) {
      const a=p(edge.width*.12,y,-.039)
      const b=p(edge.width*.41,y-.21,-.15)
      const c=p(edge.width*.68,y-.52-rng()*.36,.072)
      m.beam(a,b,.052,f.concrete,.72,1.46)
      m.beam(b,c,.033,f.rust,.66,1.61)
      m.wire(c,p(edge.width*.77,y-.086,-.048),.018,f.steel)
    }
  }
}

function frameWall(m,w,rng) {
  const p=frame(w),start=m.used
  const i=Math.ceil((w.low-w.base+.13)/w.pitch)
  for (let y=w.base+w.pitch*i;y<w.high-.06;y+=w.pitch) {
    brokenFloor(m,p,y,w.width,rng)
    if (w.width>1.3) {
      if (y<w.high-.54 && rng()<.62) workstation(m,p,y,w.width,rng)
      const x=.24+(w.width-.48)*rng()
      if (rng()<.55) cable(m,p,x,y-.07,rng)
      // A short sheared lintel has two flanges and a torn web.
      const d=.24+rng()*.35
      const broken=p(x+.084,y-.03-.4*rng(),d)
      m.beam(p(x,y-.038),broken,.021,f.rust,.74,2.26)
      m.beam(p(x,y+.015),[broken[0],broken[1]+.045,broken[2]],.008,f.steel,.82,2.4)
    }
  }
  for (let x=.34+rng()*.46;x<w.width-.16;x+=1.19+rng()*.74) {
    const low=w.low+.21+rng()*.69,high=w.high-.32-rng()*.82
    if (high<low) continue
    if (rng()>.26) {
      const a=p(x,w.low),b=p(x+.042,low,.105)
      m.beam(a,b,.092,f.concrete,.74)
      m.beam(p(x,w.high),p(x-.062,high,.113),.082,f.concrete,.69)
      m.wire(b,p(x+.082,low+.198,.194),.011)
    } else {
      m.beam(p(x,w.low,.017),p(x,w.high,.043),.068,f.concrete,.71)
    }
  }
  m.lightFrom(start,w)
}

function tornHull(m,w,cargo,rng) {
  const p=frame(w)
  const {width,low,high}=w
  if (!cargo) serviceBay(m,w,p,rng)
  // Fold torn sheet steel toward the open side. Small remnants of the
  // original coating and warning rails remain visible through the soot.
  for (const u of [0,width]) {
    const q=u ? .13:-.13
    for (let y=low;y<high-.07;y+=.51) {
      const h=Math.min(high-y,.529)
      m.face(cargo?f.container:f.concrete,.48+rng()*.56,
        p(u+q,y,-.084),p(u+q,y+h,-.084),p(u,y+h*.63,.53*rng()),p(u-q,y,.13))
    }
    m.beam(p(u,low),p(u-q,low+.8,.28),.052)
    m.beam(p(u,high,-.02),p(u+q,high-.26,.34),.043,f.warning)
  }
  for (let y=low+.17;y<high;y+=cargo?1.23:.71) {
    m.beam(p(0,y,.063),p(width,y,.063),.043,f.steel,.47)
    if (rng()>.52) cable(m,p,.3*width,y,rng)
  }
  for (let u=.16;u<width;u+=.64) m.beam(p(u,low),p(u,high),.037,f.steel,.77)
}

export function hull(m,{cell,walls,decks,site,mask}) {
  if (site.landmark?.key==='wheel') return cutRim(m,site,cell,mask)
  for (const w of walls) {
    const p=frame(w)
    if (site.lot[4]<0) {
      cutPier(m,w,p,site)
    } else if (site.kind) {
      for (let y=w.low;y<w.high;y+=4) {
        const top=Math.min(y+4,w.high)
        m.face(site.kind==='cargo'?paint(cell,y/4):f.concrete,.52,p(0,y),p(w.width,y),
          p(w.width,top),p(0,top))
      }
    } else {
      if (w.foundation!=null && w.foundation<w.low) {
        m.face(f.concrete,.47,p(0,w.low),p(w.width,w.low),
          p(w.width,w.foundation),p(0,w.foundation))
      }
      m.room(w,p,.61+((cell.building*71)%19)*.015)
    }
  }
  for (const {floor,ground,cuts,y} of decks) {
    if (ground) continue
    for (const {a,b,c} of cuts) {
      const v=([x,z])=>[x,y,z]
      m.face(floor?f.plate:f.ceiling,1,v(a),v(b),v(c))
    }
  }
}

export function detail(m,{cell,walls,decks,site,rims}) {
  if (site.landmark?.key==='wheel') return
  // Local seeds preserve undisturbed sections when a neighbouring wall goes.
  const sequence=(x,y,z)=>randomFor(cell.id ^ Math.imul(Math.round(x*117),19349663) ^
    Math.imul(Math.round(z*131),83492791) ^ Math.round(y*317))
  for (const w of walls) {
    const rng=sequence(w.x,w.low,w.z)
    if (site.lot[4]<0) continue
    if (site.kind) tornHull(m,w,site.kind==='cargo',rng)
    else frameWall(m,w,rng)
  }
  for (const edge of rims) {
    const rng=sequence(edge.x,edge.low,edge.z)
    const p=frame(edge)
    if (edge.start) jamb(m,p,0,edge,rng,1,cell.glass)
    if (edge.end) jamb(m,p,edge.width,edge,rng,-1,cell.glass)
  }
  for (const d of decks) {
    if (d.ground) continue
    if (!d.floor) ceiling(m,d,cell,sequence(cell.x,d.y,cell.z))
    for (const edge of d.edges) {
      const rng=sequence(edge.x,d.y,edge.z),sign=d.floor?1:-1
      spandrel(m,edge,d.y,sign,rng,cell.glass)
      if (cell.glass) {
        if (edge.start) curtain(m,edge,d.y,1,sign,cell,rng)
        if (edge.end) curtain(m,edge,d.y,-1,sign,cell,rng)
      }
    }
  }
}
