import { finish as f } from './ruins-mesh.mjs'

// Span a tray only where a retained ceiling exists. Merge triangles into
// continuous runs, leaving recessed terraces and courtyards clear.
function ceilingRuns(cuts,z) {
  const ranges=[]
  for (const {a,b,c} of cuts) {
    const points=[a,b,c],hits=[]
    for (let i=0;i<3;i++) {
      const p=points[i],q=points[(i+1)%3]
      if ((p[1]>z)===(q[1]>z)) continue
      hits.push(p[0]+(q[0]-p[0])*(z-p[1])/(q[1]-p[1]))
    }
    if (hits.length===2) ranges.push([Math.min(...hits),Math.max(...hits)])
  }
  ranges.sort((a,b)=>a[0]-b[0])
  const runs=[]
  for (const interval of ranges) {
    const last=runs[runs.length-1]
    if (last && last[1]>=interval[0]-1e-5) last[1]=Math.max(last[1],interval[1])
    else runs.push(interval)
  }
  return runs
}

function sling(m,a,b,height,rng) {
  const sway=.08+rng()*.27
  let prior=a
  for (let j=1;j<=8;j++) {
    const t=j/8
    const sag=t*(1-t)*4
    const q=[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])-height*sag,a[2]+sway*sag]
    m.wire(prior,q,.014,f.carbon)
    prior=q
  }
}

export function ceiling(m,deck,cell,rng) {
  const {y,cuts}=deck
  const step=1.08
  for (let z=Math.ceil((cell.z-cell.d/2+.08)/step)*step;z<cell.z+cell.d/2-.04;z+=step) {
    for (const [x0,x1] of ceilingRuns(cuts,z)) {
      if (x1-x0<.32) continue
      const left=x0+.062,right=x1-.062,span=right-left
      const a=[left,y-.035,z],b=[right,y-.035,z]
      m.beam(a,b,.065,f.concrete,.64)
      if (span<.68) continue
      const k=.31+.35*rng(), split=left+span*k, deep=.13+.21*rng()
      const torn=[split,y-deep,z+.15],hanger=[left,y-.14,z+.17]
      m.beam(hanger,torn,.041,f.steel,.74,.64)
      if (span>1.2) {
        const tip=[split+.13,y-.21,z+.094]
        const bracket=[right,y-.13,z+.14]
        m.beam(bracket,tip,.032,f.rust,.82,1.53)
        if (rng()<.58) sling(m,torn,bracket,.23+.26*rng(),rng)
        if (rng()<.49) {
          // A fluorescent fitting hanging from its damaged cable tray.
          const low=[split-.12,y-deep-.18,z+.136]
          const high=[split+.48,y-.31,z+.18]
          m.wire(torn,low,.016,f.steel)
          m.beam(low,high,.035,f.steel,.69)
          low[1]-=.041;high[1]-=.041
          m.beam(low,high,.018,rng()>.52?f.light:f.plaster,.31)
        }
      }
      if (rng()<.7) {
        const x=left+span*.29
        m.face(f.plaster,.37,[x,y-.016,z],[x+.28,y-.016,z],
          [x+.26,y-.13,z-.23],[x-.035,y-.34,z-.31])
      }
    }
  }
}

export function workstation(m,p,y,width,rng) {
  const u=.42+(width-.84)*rng()
  const h=y+.16,d=.23+rng()*.19
  const tilt=(rng()-.5)*.15
  const a=p(u-.31,h,.075), b=p(u+.31,h+tilt,.068)
  const c=p(u+.31,h+tilt,d), e=p(u-.31,h,d)
  m.face(f.plaster,.64,a,b,c,e)
  m.beam(c,e,.015,f.steel,.66)
  // The wall fixings carry the rear of the bench when its supporting
  // slab has split. Leave one twisted leg and the broken front caster.
  m.beam(p(u-.29,h-.026,-.027),e,.021,f.steel)
  m.beam(p(u+.29,h-.026+tilt,-.027),c,.021,f.steel)
  m.beam(e,p(u-.34,y-.074,d-.12),.013,f.steel)
  m.beam(c,p(u+.23,y+.029,d+.058),.013,f.rust)
  // A buckled divider, an overturned monitor and a short trailing cord.
  const raise=.24+rng()*.2
  m.face(f.steel,.41,b,c,p(u+.27,h+raise-.12,.261),p(u+.27,h+raise,.043))
  const q=.16
  const base=p(u,h+.025+tilt*.5,q)
  const top=p(u-.031,h+.148+tilt*.5,q+.05)
  m.beam(base,top,.013)
  m.wire(top,p(u-.13,h+.05,q-.07),.005,f.carbon)
  m.face(f.carbon,.94,p(u-.14,h+.084,q+.033),p(u+.096,h+.077,q+.033),
    p(u+.103,h+.19,q+.074),p(u-.13,h+.204,q+.074))
}

export function serviceBay(m,w,p,rng) {
  const {width,low,high}=w
  const z=.17
  const a=.15+width*.17,b=width*.68
  const y=low+.55*(high-low)
  m.beam(p(a,low,z),p(a,high,z),.135,f.concrete,.73)
  m.beam(p(b,high,z),p(b+.31,y,.31),.112,f.concrete,.62)
  const end=p(b,y-.26,.26)
  m.beam(p(a,y,z),end,.081,f.warning)
  m.beam(p(b+.22,y+.14,z),p(width,high-.58,z),.054,f.steel)
  sling(m,p(a,y,.33),p(b+.21,y-.12,.33),.72,rng)
  m.wire(end,p(b+.24,y-.68,.54),.027,f.rust)
  for (let x=.66;x<width-.1;x+=1.29) {
    m.face(f.concrete,.59,p(x-.53,y-.28,.07),p(x+.14,y-.17,.078),
      p(x+.09,high-.08,.051),p(x-.53,high-.065,.04))
    m.beam(p(x,low+.14,.14),p(x+.182,y-.18,.24),.051,f.rust)
  }
}

// The observation wheel has open spokes. Place the cut rim and paired cables
// on the original steel circle.
export function cutRim(m,site,cell,mask) {
  const {x,z,ground,landmark}=site
  const height=site.h-ground
  const radius=Math.min(height*.438,landmark.w*.455)
  const center=site.h-radius*1.0095
  const side=cell.x>x?1:-1,top=cell.y>center?1:-1
  const depth=Math.min(landmark.d*.11,radius*.105)
  const rail=(ax,ay,dx,dy)=>{
    for (const dir of [-1,1]) {
      const a=[ax-dx*.34,ay-dy*.34,z+depth*dir]
      const b=[ax+dx*.21,ay+dy*.21,z+depth*dir]
      const c=[ax+dx*.64,ay+dy*.57-.19,z+depth*dir*.74]
      m.beam(a,b,.051,f.plaster,.96)
      m.beam(b,c,.041,f.steel,.77)
      m.wire(c,[c[0]+.09*side,c[1]-.34,c[2]],.013)
    }
    m.beam([ax,ay,z-depth],[ax,ay,z+depth],.038,f.rust)
  }
  if (mask&3) rail(x,center+top*radius,side,0)
  if (mask&12) {
    const y=cell.y-top*cell.h/2
    const run=Math.sqrt(Math.max(0,radius**2-(y-center)**2))
    rail(x+side*run,y,-side*top*(y-center)/radius,top*run/radius)
  }
}

// The ferry circulation decks have open balustrades and steel risers.
export function cutPier(m,w,p,site) {
  const levels=site.h>1.4?3:2
  const eave=site.h-(levels===3 ? .52:.21)
  const pitch=(eave+.916)/levels
  const n=Math.max(1,Math.ceil(w.width/1.61))
  for (let i=0;i<=n;i++) {
    const x=i*w.width/n
    m.beam(p(x,-1),p(x,eave,.067),.054,f.plaster,.81)
  }
  for (let j=1;j<=levels;j++) {
    const y=-.973+pitch*j
    m.beam(p(0,y),p(w.width,y,.032),.066,f.concrete,.83,1.3)
    if (j===levels) continue
    m.beam(p(0,y+.17,.041),p(w.width*.56,y+.12,.13),.025,f.steel)
    m.wire(p(w.width*.56,y+.12,.13),p(w.width*.66,y-.13,.28),.013,f.rust)
  }
}
