import { ShapeUtils } from 'three'
import { buildingLayout, facadeGrid } from './skyline-structure-layout.mjs'
import { chunkBuilding, chunkNeighbor } from './chunk-layout.mjs'

// Face bits are shared with the damage grid. Expose only the border between
// retained and missing cells. This also opens long tunnels through several lots.
export const up=4, down=8
const horizontal=[1,2,16,32]

export function neighbors(id,missing) {
  let mask=0
  for (let bit=1; bit<=32; bit*=2) {
    const adjacent=chunkNeighbor(id,bit)
    if (adjacent && !missing.has(adjacent)) mask|=bit
  }
  return mask
}

export function envelope(cell) {
  const site=chunkBuilding(cell.building)
  const {base,upper,seed}=buildingLayout(site)
  const {kind,landmark,ground,h}=site
  const bands=kind || landmark ? [{...base,low:ground,high:h}] : upper ? [base,upper] : [base]
  for (const band of bands) {
    const {low,high,ring}=band
    const pitch={ifc:.886,convention:1.57,museum:1.24}
    band.pitch=pitch[landmark?.key]??facadeGrid(1,high,low,band.kind,seed).floor
    band.roomKind=landmark ? (['convention','museum'].includes(landmark.key)?3:0)
      :band.kind===2?1:band.kind===5?3:0
    band.triangles=ShapeUtils.triangulateShape(ring,[])
    band.outline=ring.map(p=>[p.x,p.y])
    // Quays stay in place during a collapse. Check resting fragments
    // against the whole quay, including edges just outside their own cell.
    if (site.lot[4]<0) {
      band.quay=edges(band.outline,[-Infinity,-Infinity],[Infinity,Infinity],0)
    }
  }
  return {site,bands}
}

// A cut through a re-entrant plan can expose several disconnected rooms.
// Intersect each scanline with the actual lot, pairing crossings by parity.
export function wallSpans(outline,axis,at,min,max) {
  const hits=[],spans=[]
  for (let i=0,j=outline.length-1;i<outline.length;j=i++) {
    const a=outline[j], b=outline[i]
    if ((a[axis]>at)===(b[axis]>at)) continue
    const t=(at-a[axis])/(b[axis]-a[axis])
    hits.push(a[1-axis]+(b[1-axis]-a[1-axis])*t)
  }
  hits.sort((a,b)=>a-b)
  for (let i=1;i<hits.length;i+=2) {
    const a=Math.max(min,hits[i-1]), b=Math.min(max,hits[i])
    if (b-a>1e-4) spans.push([a,b])
  }
  return spans
}

// Clip triangles rather than an entire concave polygon, so disconnected
// floor plates never acquire a bridge across empty air.
function crop(loop,axis,k,direction) {
  const out=[]
  for (let i=0,j=loop.length-1; i<loop.length; j=i++) {
    const a=loop[j], b=loop[i]
    const inside=direction*(b[axis]-k)>=0
    if ((direction*(a[axis]-k)>=0)!==inside) {
      const t=(k-a[axis])/(b[axis]-a[axis])
      out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t])
    }
    if (inside) out.push(b)
  }
  return out
}

function plates(band,lo,hi) {
  const out=[]
  for (const ids of band.triangles) {
    let loop=ids.map(i=>band.outline[i])
    for (let axis=0;axis<2;axis++) {
      loop=crop(crop(loop,axis,lo[axis],1),axis,hi[axis],-1)
    }
    for (let i=2;i<loop.length;++i) {
      const [a,b,c]=[loop[0],loop[i-1],loop[i]]
      const area=.5*Math.abs((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]))
      if (area>1e-6) out.push({a,b,c,area})
    }
  }
  return out
}

function edges(outline,lo,hi,mask) {
  function retained(x,z) {
    return !!((Math.abs(x-lo[0])<1e-5 && mask&2) || (Math.abs(x-hi[0])<1e-5 && mask&1) ||
      (Math.abs(z-lo[1])<1e-5 && mask&32) || (Math.abs(z-hi[1])<1e-5 && mask&16))
  }
  const result=[]
  for (let i=0,j=outline.length-1;i<outline.length;j=i++) {
    const a=outline[j], b=outline[i]
    let l=0,h=1
    for (let axis=0;axis<2;axis++) {
      const d=b[axis]-a[axis]
      if (Math.abs(d)<1e-8) {
        if (a[axis]<lo[axis]||a[axis]>hi[axis]) h=-1
        continue
      }
      const m=(lo[axis]-a[axis])/d,n=(hi[axis]-a[axis])/d
      l=Math.max(l,Math.min(m,n))
      h=Math.min(h,Math.max(m,n))
    }
    if (h<=l) continue
    const dx=b[0]-a[0], dz=b[1]-a[1]
    const len=Math.hypot(dx,dz), width=len*(h-l)
    if (width<.03) continue
    const ux=dx/len,uz=dz/len
    const x=a[0]+l*dx,z=a[1]+l*dz
    result.push({x,z,ux,uz,nx:uz,nz:-ux,width,
      start:retained(x,z),end:retained(x+ux*width,z+uz*width)})
  }
  return result
}

export function cutSurfaces(cell,mask,building) {
  const {x,y,z,w,h,d}=cell
  const lo=[x-w/2,z-d/2], hi=[x+w/2,z+d/2]
  const walls=[],decks=[],rims=[]
  const from=y-h/2,to=y+h/2
  for (const band of building.bands) {
    const low=Math.max(band.low,from),high=Math.min(band.high,to)
    if (high-low<1e-5) continue
    const perimeter=edges(band.outline,lo,hi,mask)
    for (const edge of perimeter) {
      if (edge.start || edge.end) rims.push({...edge,low,high,pitch:band.pitch})
    }
    for (const bit of horizontal) {
      if (!(mask&bit)) continue
      const axis=bit<16?0:1
      const normal=(bit===1||bit===16)?-1:1
      const at=normal<0?hi[axis]:lo[axis]
      const spans=wallSpans(band.outline,axis,at,lo[1-axis],hi[1-axis])
      for (const [a,b] of spans) {
        walls.push({
          bit,x:axis?a:at,z:axis?at:a,width:b-a,ux:axis,uz:1-axis,
          nx:axis?0:normal,nz:axis?normal:0,
          low,high,base:band.base??band.low,pitch:band.pitch,roomKind:band.roomKind,
          foundation:low===from?cell.plinth:undefined
        })
      }
    }
    for (const bit of [down,up]) {
      const ground=bit===down && !!(cell.faces&down)
      if (!ground && !(mask&bit)) continue
      const y0=bit===down?from:to
      if (Math.abs((bit===down?low:high)-y0)>1e-5) continue
      const cuts=plates(band,lo,hi)
      if (cuts.length) decks.push({floor:bit===down,ground,y:y0,
        cuts,edges:band.quay??perimeter})
    }
  }
  return {cell,site:building.site,walls,decks,rims,mask}
}
