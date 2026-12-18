import { Section } from './skyline-structure-frame.mjs'
import { finish as f } from './skyline-structure-style.mjs'
import { surveyEdge } from './skyline-structure-layout.mjs'

// Miter the roof coping into a continuous polygon, including the inside
// return. Cap the miter at acute corners so it stays clear of alleys.
function parapet(batch,ring,y,height,seed,cut) {
  const count=ring.length
  const inside=[]
  for (let i=0; i<count; ++i) {
    const a=ring[(i+count-1)%count], p=ring[i], b=ring[(i+1)%count]
    const ka=1/p.distanceTo(a), kb=1/p.distanceTo(b)
    const ax=(p.x-a.x)*ka, az=(p.y-a.y)*ka, bx=(b.x-p.x)*kb, bz=(b.y-p.y)*kb
    const w=Math.min(.105,.066/Math.max(.04,1+ax*bx+az*bz))
    inside.push({x:p.x-(az+bz)*w,y:p.y+(ax+bx)*w})
  }
  const h=y+height
  for (let i=0; i<count; ++i) {
    const j=(i+1)%count
    const a=ring[i], b=ring[j], c=inside[j], d=inside[i]
    batch.panel(a.x,y,a.y, a.x,h,a.y, b.x,h,b.y, b.x,y,b.y, f.stone,seed,cut)
    batch.panel(c.x,y,c.y, c.x,h,c.y, d.x,h,d.y, d.x,y,d.y, f.steel,seed,cut)
    batch.panel(a.x,h,a.y, d.x,h,d.y, c.x,h,c.y, b.x,h,b.y, f.coping,seed,cut)
  }
}

function plantRoom(frame,r,h,seed,rich,tall) {
  const lift=.39+.43*seed
  const crown=h+lift
  if (rich) frame.box(-.727*r,.117*r,-.39*r,.499*r,h,h+.034,f.steel,f.plinth,true)
  frame.box(-.7*r,.09*r,-.36*r,.47*r,h,crown,f.louvre,f.alloy,true)
  if (r>1.1 && (rich || tall)) {
    const count=rich && r>2.45?3:2
    const side=Math.min(.56,r*.95/count)
    for (let i=0; i<count; ++i) {
      const v=(i-(count-1)*.5)*side*1.12
      const a=.49*r-side*.5, b=a+side
      if (rich) frame.box(a-.022,b+.022,v-side*.53,v+side*.53,h,h+.036,f.steel,f.plinth,true)
      frame.box(a,b,v-side*.5,v+side*.5,h,h+.26,f.louvre,f.fan,true)
    }
  }
  if (!rich) return
  if (r>1.12) {
    frame.box(-.65*r,.04*r,-.31*r,.42*r,crown,crown+.105,f.steel,f.coping,true)
    frame.box(-.58*r,-.11*r,.03*r,.37*r,crown+.105,crown+.29,f.stone,f.alloy,true)
    frame.box(-.54*r,.16*r,-.62*r,-.5*r,h,h+.16,f.steel,f.alloy,true)
  }
  if (tall && seed>.38) {
    const mast=-r*.35
    const foot=r>1.12?crown+.29:crown
    frame.box(mast-.092,mast+.092,.18*r-.09,.18*r+.09,
      foot,foot+.32,f.steel,f.alloy,true)
    frame.box(mast-.031,mast+.031,.18*r-.031,.18*r+.031,
      foot+.32,foot+.68+seed*.91,10,f.lamp,true)
  }
}

function exposedEdge(section,band,ground) {
  const {ring,low,high,kind}=band
  const {site,batch,cut,seed}=section
  const {a,ux,uz,length}=surveyEdge(ring,site)
  const y=Math.max(ground+2.25,low+.12)
  if (length<2.4 || high-y<4) return
  const frame=new Section(batch,a.x,a.y,ux,uz,seed,cut)
  if (kind<2 || kind===4 || seed>.7) {
    // Full-height blades give deep curtain walls an oblique silhouette.
    const repeat=Math.min(6,Math.max(2,Math.floor(length/1.46)))
    const gap=(length-.57)/(repeat-1)
    for (let i=0; i<repeat; ++i) {
      const u=.285+gap*i
      frame.box(u-.052,u+.052,-.16,.006,y,high-.12,
        kind===4?f.stone:f.alloy,f.coping)
    }
  } else {
    // An exposed ventilation floor and projecting concrete bands.
    const repeats=Math.min(4,Math.max(1,Math.floor((high-y)/6)))
    for (let i=0; i<repeats; ++i) {
      const mid=high-(high-y)*(i+.58)/repeats
      frame.box(.04,length-.04,-.125,.005,mid,mid+.235,f.louvre,f.coping)
      frame.box(.02,length-.02,-.185,.005,mid+.235,mid+.31,f.stone,f.coping)
    }
  }
}

export function equipment(batch,form,shade,id) {
  const {site,seed,roof,prominent,base,upper}=form
  const {x,z,h,ground}=site
  const cut=shade(x,z,id)
  const {r,ux,uz}=surveyEdge(roof,site)
  if (prominent) {
    parapet(batch,roof,h,.105+seed*.12,seed,cut)
    if (upper) parapet(batch,base.ring,base.high,.107,seed,cut)
    const shaft=upper && upper.high-upper.low>7 ? upper : base
    if (Math.abs(x)<410 && Math.abs(z)<300) {
      exposedEdge({site,batch,cut,seed},shaft,ground)
    }
  }
  if (r<.67) return
  const frame=new Section(batch,x,z,ux,uz,seed,cut)
  plantRoom(frame,r,h,seed,prominent,h-ground>18)
}

// Leave enough room for the close stream's 14/28/52-unit radii, with a
// buffer for camera shake and differing roof/ground elevations.
export function setRoofRange(mesh,camera,q) {
  const geometry=mesh.geometry
  const distance=geometry.boundingBox.distanceToPoint(camera.position)
  const prev=mesh.userData.roofTier??0
  const tier=distance<24+21*q+(prev===3?7:0)?3:
    distance<57+35*q+(prev>=2?8:0)?2:
    distance<95+53*q+(prev>=1?9:0)?1:0
  const count=geometry.userData.ranges[tier]
  mesh.userData.roofTier=tier
  mesh.visible=count>0
  geometry.setDrawRange(0,count)
}
