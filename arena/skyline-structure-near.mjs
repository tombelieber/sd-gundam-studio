import { waterTank, accessLadder } from './skyline-structure-plant.mjs'
import { Section } from './skyline-structure-frame.mjs'
import { facadeGrid, surveyEdge } from './skyline-structure-layout.mjs'
import { finish as f } from './skyline-structure-style.mjs'

const sectionScratch=new Section(null,0,0,0,0,0,0)
const gridScratch={columns:0,rows:0,pitch:0,floor:0}
const edgeScratch={a:null,b:null,length:0,r:0,ux:0,uz:0}

function returnWall(a,p,ux,uz) {
  const x=p.x-a.x, z=p.y-a.y
  return x*uz-z*ux>.52 && Math.abs(x*ux+z*uz)<.33
}

function riser(s,u,d,r,y,h,style) {
  const sides=6
  let a=u+r,b=d
  for (let i=1; i<=sides; ++i) {
    const t=i*(Math.PI*2/sides)
    const x=u+r*Math.cos(t), z=d+r*Math.sin(t)
    s.quad(a,y,b, a,h,b, x,h,z, x,y,z, style)
    a=x
    b=z
  }
}

function serviceStack(s,u,lo,high,d=0) {
  // Drain, refrigerant risers and paired hose clamps.
  riser(s,u,d-.065,.043,lo,high,f.steel)
  riser(s,u+.098,d-.055,.023,lo+.03,high-.085,f.coping)
  for (let y=lo+.32; y<high-.05; y+=2.48) {
    s.box(u-.065,u+.14,d-.119,d+.004,y,y+.04,f.alloy,f.coping,false,f.steel)
  }
}

function rail(s,a,b,d,y,rise,count) {
  // Thin, backed handrail with individual posts and a second horizontal bar.
  s.box(a,b,d,d+.022,y+rise-.027,y+rise,f.coping,f.coping,true,f.steel)
  s.front(a,b,d+.009,y+rise*.49,y+rise*.49+.018,f.alloy)
  for (let j=0; j<=count; ++j) {
    const u=a+.011+(b-a-.022)*j/count
    s.box(u-.012,u+.012,d+.004,d+.023,y,y+rise-.027,f.steel,0)
  }
}

function condenser(s,u,y,w) {
  // The wall bracket extends beyond the fan box. The live panel shader
  // resolves the circular fan, guard, corner seam and separate side louvers.
  const top=y+.158
  s.box(u-.019,u+w+.019,-.163,.002,y-.031,y,f.steel,f.alloy,false,f.soffit)
  s.box(u,u+w,-.143,-.014,y,top,f.louvre,f.coping,true)
  s.front(u+.006,u+w-.006,-.145,y+.004,top-.004,f.condenser)
  s.quad(u,y-.03,-.14, u,y-.15,.001, u+.034,y-.15,.001, u+.034,y-.03,-.14, f.steel)
}

function apartments(s,span,band,grid,low,variant) {
  const {floor,pitch,rows,columns}=grid
  const {high}=band
  const core=columns>3
  const u0=core?pitch+.055:.075
  const u1=Math.min(span-.087,u0+pitch*(columns>5?2.8:1.8))
  const deep=variant>.48
  if (core) serviceStack(s,.058,low,high-.12)
  if (columns>7) {
    serviceStack(s,span-pitch*2.16,low,high-.15)
    riser(s,span-.119,-.06,.035,low,high-.12,f.brass)
  }
  if (u1-u0>.76) {
    const uL=u0-.042
    s.box(uL,uL+.042,-.166,.003,low,high-.2,f.stone,f.coping)
    s.box(u1,u1+.042,-.166,.003,low,high-.2,f.stone,f.coping)
  }
  for (let i=1; i<rows; ++i) {
    const y=high-i*floor
    if (y<low+.025) break
    if (u1-u0>.76) {
      // Offset bay glazing, solid spandrels and open drying balconies.
      if (deep || i%4===1) {
        s.box(u0-.025,u1+.025,-.255,.005,y-.06,y+.02,f.stone,f.coping,false,f.soffit)
        if (deep && i%3!==0) {
          s.box(u0,u1,-.242,-.219,y+.02,y+.186,f.glazing,f.coping,true)
        } else {
          rail(s,u0,u1,-.239,y+.02,.187,3)
        }
      } else {
        s.bay(u0,u1,.19,y-.045,y+.172,f.stone,f.coping,.144)
      }
    }
    const hash=(variant*83+i*.618033989)%1
    if (core && hash>.22) {
      condenser(s,.214,y+.013,.196+.072*hash)
    }
    if (columns>=7) {
      const a=span-pitch*1.84, b=span-.21
      if (hash>.24) {
        s.bay(a,b,.183,y+.056,y+.42,f.glazing,f.alloy,.116)
        s.box(a-.04,b+.04,-.225,.002,y-.012,y+.061,f.stone,f.coping,false,f.soffit)
      } else condenser(s,a,y+.029,.224)
      if (columns>=10 && hash>.36) condenser(s,u1+.29,y+.05,.233)
    }
  }
}

function gallery(s,width,y,depth) {
  // A recessed service gallery on the mechanical storey stays tight to
  // the wall. No visual-only crossings are placed across flight lanes.
  const a=.14,b=width-.14
  s.box(a,b,-depth,.002,y-.087,y,f.steel,f.alloy,false,f.soffit)
  rail(s,a,b,-depth+.018,y,.202,Math.ceil((b-a)/.68))
  for (let u=a+.025; u<b-.16; u+=1.12) {
    s.box(u,u+.052,-depth+.04,.002,y-.157,y-.086,f.alloy,f.steel,false,f.soffit)
    s.quad(u,y-.15,-depth+.06, u,y-.49,.001, u+.042,y-.49,.001, u+.042,y-.15,-depth+.06, f.alloy)
  }
  s.front(a,b,-.012,y,y+.34,f.louvre)
  s.box(a,b,-.225,.002,y+.427,y+.5,f.alloy,f.coping,false,f.soffit)
  s.deck(a+.08,b-.08,-.118,-.144,y+.425,f.lamp)
}

function office(s,width,band,grid,lo,variant) {
  const {pitch,floor,rows,columns}=grid
  const {high,kind}=band
  const horizontal=kind===1 || (kind===4 && variant<.5)
  const repeat=horizontal?5:kind===0?3:2
  const metal=kind<2?f.alloy:f.stone
  const depth=.075+.075*variant
  for (let i=1; i<columns; i+=repeat) {
    const u=i*pitch
    const w=kind===4?.044:.022
    s.box(u-w,u+w,-depth,.001,lo,high-.2,metal,f.coping)
  }
  for (let i=1; i<rows; i+=horizontal?1:3) {
    const y=high-i*floor
    if (y<lo+.025) break
    s.box(.018,width-.018,-(horizontal?.111:.061),.003,y-.042,y+.026,
      metal,f.coping,false,f.soffit)
  }
  if (width>3.25 && high-lo>4 && variant>.48) {
    gallery(s,width,high-floor*Math.max(3,Math.floor((high-lo)/floor*.52)),.37)
  }
}

function terraces(s,width,high,lo,seed) {
  const depth=.225+.13*seed
  s.box(.02,width-.02,-depth,.003,high-.18,high-.089,f.stone,f.coping,false,f.soffit)
  s.deck(.055,width-.055,-depth+.122,-depth+.078,high-.185,f.lamp)
  rail(s,.04,width-.04,-depth+.021,high-.088,.193,Math.ceil(width/.54))
  for (let i=.2; i<width-.19; i+=1.415) {
    s.box(i-.061,i+.061,-depth+.046,.003,lo,high-.181,f.stone,f.alloy)
  }
  if (width>3.8 && seed>.34) {
    s.box(.37,width*.54,-depth+.08,-.05,high-.087,high+.082,f.steel,f.foliage,true)
  }
}

// A glazed transfer gallery spans only shallow returns between two wings of
// the same surveyed block. Keep all public roads and alley flight paths clear.
function skybridge(s,ring,i,width,lo,high) {
  if (width>5 || high-lo<3) return
  const a=ring[i], b=ring[(i+1)%ring.length]
  const p=ring[(i+ring.length-1)%ring.length], q=ring[(i+2)%ring.length]
  const {ux,uz}=s
  if (!returnWall(a,p,ux,uz) || !returnWall(b,q,ux,uz)) return
  const y=lo+Math.min((high-lo)*.3,3.05)
  const h=y+.54
  // Open-sided covered walk. Real openings retain a view through to the
  // service stair wall and reveal the light fixtures when flying below.
  s.box(-.065,width+.065,-.469,-.443,y,y+.144,f.glazing,f.alloy,true,f.soffit)
  rail(s,.04,width-.04,-.454,y,.207,Math.ceil(width/.54))
  s.box(-.03,width+.03,-.123,-.102,y,y+.188,f.glazing,f.alloy,true)
  const v0=y-.074, v1=h-.024
  s.box(-.097,width+.097,-.496,-.019,v0,v0+.074,f.steel,f.coping,true,f.soffit)
  s.box(-.097,width+.097,-.496,-.019,v1,v1+.074,f.steel,f.coping,true,f.soffit)
  s.box(-.028,width+.028,-.49,-.427,h-.083,h-.024,f.alloy,f.steel,true,f.soffit)
  for (let u=.056; u<width-.3; u+=.58) {
    s.box(u,u+.287,-.42,-.3,h-.068,h-.024,f.lamp,f.steel,true,f.lamp)
  }
  const count=Math.ceil(width/.51)
  for (let j=0;j<count;j++) {
    const u=j*width/count, v=(j+1)*width/count
    const first=j%2?y:h-.024, last=j%2?h-.024:y
    if (j%2) s.quad(v,last,-.487, v+.035,last,-.487, u+.035,first,-.487, u,first,-.487, f.coping)
    else s.quad(u,first,-.487, u+.035,first,-.487, v+.035,last,-.487, v,last,-.487, f.coping)
    s.box(u-.014,u+.014,-.486,-.44,y,h-.024,f.alloy,f.steel,true)
  }
  s.deck(.096,width-.096,-.286,-.319,y-.078,f.lamp)
  s.front(.054,width-.054,-.497,y-.054,y-.034,f.lamp)
}

export function closeFacades(batch,layout,band,cut,edge) {
  const {site,seed}=layout
  const {ring,low,high,kind}=band
  const lo=Math.max(site.ground+2.22,low+.025)
  if (high<lo+.51) return
  for (let i=edge??0; i<(edge==null?ring.length:edge+1); ++i) {
    const a=ring[i], b=ring[(i+1)%ring.length]
    const width=a.distanceTo(b)
    if (width<1.25) continue
    const s=sectionScratch.set(batch,a.x,a.y,(b.x-a.x)/width,(b.y-a.y)/width,seed,cut)
    const variant=(seed+i*.41421356)%1
    const grid=facadeGrid(width,high,low,kind,seed,gridScratch)
    if (kind===5) terraces(s,width,high,lo,variant)
    else if (kind===2 || (kind===3 && variant>.44)) {
      apartments(s,width,band,grid,lo,variant)
    } else office(s,width,band,grid,lo,variant)
    skybridge(s,ring,i,width,lo,high)
  }
  sectionScratch.batch=null
}

export function closeRoof(batch,layout,cut) {
  const {site,seed,roof,prominent}=layout
  const {x,z,h}=site
  const {ux,uz,r}=surveyEdge(roof,site,edgeScratch)
  edgeScratch.a=edgeScratch.b=null
  if (!prominent || r<1.12) return
  const s=sectionScratch.set(batch,x,z,ux,uz,seed,cut)
  // Thin contact masks continue the same roof texture into the plant base.
  s.deck(-.72*r-.13,.12*r+.13,-.39*r-.13,.49*r+.13,h+.006,f.contact)
  const units=r>2.45?3:2
  const side=Math.min(.56,r*.95/units)
  const half=(units-1)*side*.56+side*.53+.13
  s.deck(.49*r-side*.5-.135,.49*r+side*.5+.135,-half,half,h+.005,f.contact)
  const cap=h+.495+.43*seed
  const a=-.635*r,b=.026*r
  rail(s,a,b,-.298*r,cap,.185,Math.ceil(r*1.22))
  // Louvre cabinet service door, drain pipe and elevated exhaust duct.
  s.front(-.51*r,-.51*r+.196,-.365*r,h+.011,h+.38,f.steel)
  s.front(-.51*r+.012,-.51*r+.18,-.368*r,h+.055,h+.332,f.alloy)
  serviceStack(s,-.245*r,h+.015,cap-.115,-.36*r)
  accessLadder(s,r,h,cap)
  // Telecommunication masts and tanks use the same reinforced roof pad.
  const mast=h-site.ground>18 && seed>.38
  if (!mast && (seed>.28 || r>2.18)) waterTank(s,r,cap)
  s.box(-.12*r,.156*r,-.58*r,-.465*r,h+.166,h+.27,f.alloy,f.coping,true,f.steel)
  s.box(.156*r,.225*r,-.58*r,.384*r,h,h+.27,f.steel,f.alloy,true)
  for (let v=-.4*r; v<.38*r; v+=.315) {
    s.box(.144*r,.235*r,v-.018,v+.018,h,h+.296,f.coping,f.coping,true)
  }
  // Vent shrouds and angled photovoltaic collectors on the free side.
  if (r>1.46) {
    s.box(a,b,-.206*r,-.045*r,cap,cap+.123,f.louvre,f.alloy,true)
    for (let u=a+.044; u+.18<b; u+=.202) {
      s.deck(u,u+.18,-.205*r,-.205*r+.18,cap+.127,f.fan)
    }
    const edge=.541*r
    for (let u=-.58*r; u+.365<.28*r; u+=.39) {
      s.quad(u,h+.11,edge, u,h+.245,edge+.31, u+.366,h+.245,edge+.31, u+.366,h+.11,edge, f.solar)
      s.box(u+.118,u+.237,edge+.09,edge+.211,h,h+.174,f.steel,f.alloy,true)
    }
  }
  sectionScratch.batch=null
}
