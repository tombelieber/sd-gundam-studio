import { Vector2 } from 'three'

export function seedFor(lot) {
  return ((Math.imul(lot[0],19349663)^Math.imul(lot[1],83492791))>>>0)/4294967296
}

// Keep the measured ground footprint and absolute survey height. Small
// inward offsets split roof crowns from the shaft or expose a podium terrace.
// Only inset outlines whose interior point sees every edge.
export function buildingLayout(site) {
  const {x,z,lot,h,ground} = site
  const kind=lot[4], seed=seedFor(lot), height=h-ground
  const ring=[]
  let span=0
  for (let j=5; j<lot.length; j+=2) {
    span=Math.max(span,Math.abs(lot[j]),Math.abs(lot[j+1]))
    ring.push(new Vector2(x+lot[j]/10,z+lot[j+1]/10))
  }
  const central=Math.abs(x)<365 && Math.abs(z)<278
  const prominent=height>25 || (central && (height>10 || (height>2 && span>59)))
  const wide=span>45 && Math.abs(x)<350 && Math.abs(z)<260 && height>1.3
  const low=Math.max(-3,ground-9)
  const base={ring,low,high:h,kind}
  const layout={site,seed,span,prominent,wide,base,upper:null,roof:ring}
  if (!prominent || height<9 || kind===5 || span<15) return layout

  let maxRadius=0
  for (let i=0; i<ring.length; ++i) {
    const a=ring[i], b=ring[(i+1)%ring.length]
    const dx=b.x-a.x, dz=b.y-a.y
    const side=dx*(z-a.y)-dz*(x-a.x)
    if (side<=0 || side*side < .54*(dx*dx+dz*dz)) return layout
    maxRadius=Math.max(maxRadius,(a.x-x)**2+(a.y-z)**2)
  }
  const terrace=seed>.41 && seed<.78
  const inset=terrace?.24:.26+.15*seed
  const k=1-inset/Math.sqrt(maxRadius)
  const profile=ring.map(p=>new Vector2(x+(p.x-x)*k,z+(p.y-z)*k))
  let top=profile
  if (ring.length===4 && kind!==2 && seed>.37) {
    // Chamfer the shaft corners only above the podium.
    top=[]
    for (let i=0; i<4; ++i) {
      const p=profile[i]
      const r0=profile[(i+3)&3]
      top.push(p.clone().lerp(r0,Math.min(.11,.245/p.distanceTo(r0))))
      const r1=profile[(i+1)&3]
      top.push(p.clone().lerp(r1,Math.min(.11,.245/p.distanceTo(r1))))
    }
  }
  base.high=terrace ? ground+2.65+seed*1.75 : h-1.25-seed*2.65
  base.kind=terrace?5:kind
  layout.upper={ring:top,low:base.high,high:h,kind:terrace?kind:1}
  layout.roof=top
  return layout
}

export function facadeGrid(width,high,low,kind,seed,out={}) {
  const x=kind<2?.28+.19*seed:kind===2?.62+.24*seed:kind===5?1.36:.53+.21*seed
  const y=kind<2?.78:kind===2?.61:kind===5?1:.71
  const columns=Math.max(1,Math.round(width/x))
  const rows=Math.max(1,Math.round((high-low)/y))
  out.columns=columns
  out.rows=rows
  out.pitch=width/columns
  out.floor=(high-low)/rows
  return out
}

export function surveyEdge(ring,site,out={}) {
  let clearance=18, longest=0, edge=0, priority=0
  const {x,z}=site
  for (let i=0; i<ring.length; ++i) {
    const a=ring[i], b=ring[(i+1)%ring.length]
    const dx=b.x-a.x, dz=b.y-a.y
    const span=dx*dx+dz*dz
    const score=span*(dx*z-dz*x*.4>0?2.1:1)
    if (score>priority) {
      priority=score
      longest=span
      edge=i
    }
    const t=Math.max(0,Math.min(1,((x-a.x)*dx+(z-a.y)*dz)/span))
    clearance=Math.min(clearance,(a.x+t*dx-x)**2+(a.y+t*dz-z)**2)
  }
  const a=ring[edge], b=ring[(edge+1)%ring.length]
  const length=Math.sqrt(longest)
  out.a=a
  out.b=b
  out.length=length
  out.r=Math.sqrt(clearance)
  out.ux=(b.x-a.x)/length
  out.uz=(b.y-a.y)/length
  return out
}
