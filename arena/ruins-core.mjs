import { chunkNeighbor } from './chunk-layout.mjs'
import { finish as f, frame } from './ruins-mesh.mjs'

// The neighbour across the opening is intact. Its foot can still be lost
// in a *diagonal* hit. A retained cantilever then shows a sheared end.
// The simulation alone decides whether the remaining storeys collapse.
export function bearingMask(id,mask,missing) {
  let bearing=0
  for (const side of [1,2,16,32]) {
    if (!(mask&side)) continue
    const below=chunkNeighbor(chunkNeighbor(id,side),8)
    if (!below || !missing.has(below)) bearing|=side
  }
  return bearing
}

function hash(a,b) {
  let n=Math.imul(a|0,374761393)^Math.imul(b|0,668265263)
  n=Math.imul(n^(n>>>13),1274126177)
  return ((n^(n>>>16))>>>0)/4294967296
}

function pier(m,w,p,u,k,supported) {
  const {low,high,pitch,base}=w
  const row=Math.round((low-base)/pitch)
  const key=Math.round((w.ux?w.z:w.x)*4)
  const cast=hash(k,key),damage=hash(k*3+row,key+31)
  const half=.13+cast*.018,foot=.16+cast*.04,head=.146+cast*.023
  const drop=Math.min((high-low)*.41,pitch*(.67+damage*.58))
  const tilt=(damage-.5)*Math.min(.39,drop*.68)
  const y=supported?low:high-drop
  const cut=supported?0:tilt
  const d=supported?foot:.121
  const a=p(u-half,y-cut,d),b=p(u+half,y+cut,d)
  const c=p(u+half*.91,high,head),e=p(u-half*.91,high,head)
  const l=p(u-half,y-cut),r=p(u+half,y+cut)
  m.face(f.concrete,1.26+damage*.28,a,b,c,e)
  m.face(f.concrete,.51+cast*.14,l,a,e,p(u-half*.91,high))
  m.face(f.concrete,.74+cast*.14,b,r,p(u+half*.91,high),c)
  if (supported) {
    // Blackened shoulder on the wall and an exposed steel compression band.
    m.face(f.carbon,.63,p(u-half-.053,low,.008),p(u+half+.045,low,.008),
      p(u+half,high,.008),p(u-half-.037,high,.008))
    const level=Math.min(high-.09,base+Math.ceil((low+.12-base)/pitch)*pitch)
    const z=foot+(head-foot)*(level-low)/(high-low)+.013
    m.face(f.steel,1.58,p(u-half,level-.064,z),p(u+half,level-.064,z),
      p(u+half,level,z),p(u-half,level,z))
    return
  }
  m.face(f.carbon,.72,l,r,b,a)
  for (const sign of [-1,1]) {
    const x=u+sign*half*.56,h=y+sign*cut*.56
    const sag=Math.min(h-low-.022,.29+.38*(sign>0?cast:damage))
    const x1=x+sign*.042,x2=x1-sign*.069
    const mid=h-sag*.63,kind=sign<0?f.rust:f.steel
    const ml=p(x1-.012,mid,.085),mr=p(x1+.012,mid,.112)
    m.face(kind,1.46,ml,mr,p(x+.011,h+.019,.08),p(x-.011,h+.019,.06))
    m.face(kind,1.06,p(x2-.006,h-sag,.147),p(x2+.006,h-sag,.166),mr,ml)
  }
}

// A lift section. Continuous steel guides hold the crossheads while a
// different number of the split doors survives on each landing.
function hoistway(m,w,p,u,start) {
  for (const offset of [-.524,.524,-.049,.049]) {
    const x=u+offset,r=Math.abs(offset)>.5?.028:.009
    m.face(f.steel,1.52,p(x-r,start,.112),p(x+r,start,.112),
      p(x+r,w.high,.112),p(x-r,w.high,.112))
  }
  const key=Math.round((w.x+w.z)*4)
  for (let i=Math.floor((start-w.base)/w.pitch);;i++) {
    const y=w.base+i*w.pitch
    if (y>=w.high) return
    const sample=hash(i,key)
    const bottom=Math.max(start,y+.04),top=Math.min(w.high,y+.73*w.pitch)
    if (top<=bottom) continue
    if (sample>.22) {
      for (const sign of [-1,1]) {
        if (sign===1 && sample<.56) continue
        const a=u+sign*.43,b=u+sign*(.037+sample*.18)
        m.face(f.steel,.66+.49*sample,p(a,bottom,.068),p(b,bottom,.068),
          p(b,top,.076),p(a,top,.076))
      }
    }
    if (top-bottom<.13 || top===w.high) continue
    m.face(f.plate,1.12,p(u-.64,top-.086,.128),p(u+.64,top-.086,.128),
      p(u+.64,top,.128),p(u-.64,top,.128))
    if (sample>.69) m.face(f.light,.57,p(u-.424,top-.066,.137),p(u-.314,top-.066,.137),
      p(u-.314,top-.026,.137),p(u-.424,top-.026,.137))
  }
}

// Stringer, steel handrail and projecting treads. Clip to the actual cell
// boundary, including a flight already in progress on the first storey.
function flight(m,p,a,b,y,pitch,start,end) {
  const along=h=>a+(b-a)*(h-y)/pitch
  function strip(offset,h,z,kind,tone) {
    const lo=Math.max(start,y+offset),hi=Math.min(end-h,y+pitch+offset)
    if (hi<=lo) return
    const x0=along(lo-offset),x1=along(hi-offset)
    m.face(kind,tone,p(x0,lo,z),p(x1,hi,z),p(x1,hi+h,z),p(x0,lo+h,z))
  }
  strip(0,.079,.147,f.concrete,1.04)
  strip(.237,.023,.178,f.steel,1.65)
  for (let j=0;j<10;j++) {
    const sill=y+j*pitch*.1,to=sill+.1*pitch
    const low=Math.max(start,sill+.074),high=Math.min(end,to+.078)
    if (high>low) {
      const x0=along(sill),x1=along(to)
      m.face(f.concrete,.76,p(x0,low,.15),p(x1,low,.15),p(x1,high,.15),p(x0,high,.15))
      m.face(f.plate,1.55,p(x0,high,.054),p(x1,high,.054),p(x1,high,.167),p(x0,high,.167))
    }
    if (j%3) continue
    const x=along(sill),lo=Math.max(start,sill+.052),hi=Math.min(end,sill+.252)
    if (hi>lo) m.face(f.steel,1.46,p(x-.009,lo,.173),p(x+.009,lo,.173),
      p(x+.009,hi,.173),p(x-.009,hi,.173))
  }
}

function shaft(m,w,p,u,supported,lift) {
  const {low,high,pitch,base}=w
  const left=u-.83,right=u+.83
  const start=supported?low:Math.min(low+1.72*pitch,high-.17)
  const panel=(x0,x1,z,tone,kind)=>{
    m.face(kind,tone,p(x0,start,z),p(x1,start,z),p(x1,high,z),p(x0,high,z))
  }
  panel(left,right,.037,.83,f.carbon)
  panel(left,left+.19,.143,1.28,f.concrete)
  panel(right-.19,right,.143,1.04,f.concrete)
  for (const x of [left+.19,right-.19]) {
    m.face(f.concrete,.52,p(x,start),p(x,start,.143),p(x,high,.143),p(x,high))
  }
  if (!supported) {
    // Crushed lower corners and snapped rods end in the void. Keep every
    // tip above this cut's lower bound, even on a short, split podium.
    const tear=Math.min(.69,(start-low)*.77)
    for (const x of [left,right-.19]) {
      m.face(f.concrete,.89,p(x,start,.143),p(x+.19,start,.143),
        p(x+.14,start-.23*tear,.154),p(x+.05,start-.51*tear,.132))
      for (const v of [x+.061,x+.12]) m.face(f.rust,1.65,p(v,start,.142),p(v+.016,start,.146),
        p(v+.066,start-tear,.175),p(v+.055,start-tear,.157))
    }
  }
  if (lift) return hoistway(m,w,p,u,start)
  // The riser on the fire stair stays in the same bay across all cuts.
  panel(left+.035,left+.104,.169,.51,f.cabin)
  panel(left+.104,left+.124,.169,1.27,f.rust)
  for (let i=Math.floor((start-base-.26)/pitch);base+i*pitch<high;i++) {
    const y=base+i*pitch
    const a=i%2?right-.28:left+.28,b=i%2?left+.28:right-.28
    flight(m,p,a,b,y,pitch,start,high)
    if (y<start || y+.094>high) continue
    m.face(f.plate,1.57,p(left+.13,y,.054),p(right-.13,y,.054),
      p(right-.13,y,.212),p(left+.13,y,.212))
    m.face(f.concrete,.94,p(left+.13,y,.212),p(right-.13,y,.212),
      p(right-.13,y+.092,.212),p(left+.13,y+.092,.212))
  }
}

export function core(m,{walls,site},bearing) {
  if (site.kind || site.lot[4]<0 || site.landmark?.key==='wheel') return
  for (const w of walls) {
    if (w.width<.44 || w.high-w.low<.45) continue
    const p=frame(w),first=m.used,supported=!!(bearing&w.bit)
    const start=w.ux?w.x:w.z
    const axis=w.ux?site.x:site.z
    const across=w.ux?site.z-w.z:site.x-w.x
    const center=axis-start
    const throat=center+(center<w.width/2?1.18:-1.18)
    const central=Math.abs(across)<.89 && Math.abs(center-w.width/2)<w.width/2+.23 &&
      throat>.92 && throat<w.width-.92 && site.h-site.ground>7
    if (central) shaft(m,w,p,throat,supported,w.uz || center>=w.width/2)
    // Register concrete columns to a world lattice, not to the changing
    // ends of a clipped, possibly concave wall span.
    const step=2.7
    let n=0
    for (let k=Math.ceil((start+.21)/step);n<2;k++) {
      const u=k*step-start
      if (u>w.width-.21) break
      if (central && Math.abs(u-throat)<1.06) continue
      pier(m,w,p,u,k,supported)
      n++
    }
    m.lightFrom(first,w)
  }
}
