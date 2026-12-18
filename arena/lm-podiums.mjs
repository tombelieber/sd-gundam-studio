import { Box3, ShapeUtils, Vector2, Vector3 } from 'three'
import { surveyRegistry } from './survey-registry.mjs'
import { podiumProfiles } from './lm-podium-profiles.mjs'

function profile({x,z},coords) {
  const ring=[]
  for(let j=0;j<coords.length;j+=2) ring.push(new Vector2(x+coords[j]*.02,z+coords[j+1]*.02))
  return ring
}

function buildPlate(district,site,rings,low,high,soffit=false) {
  const [outer,...courtyards]=rings
  const pts=rings.flat(), y=high+1
  const roof=pts.map(p=>[p.x,y,p.y])
  const tint=high>3.85 && high<4.16 ? 0x9caa81 : 0xaaa69e
  const underside=soffit ? pts.map(p=>[p.x,low+1,p.y]) : null
  for (const [i,j,k] of ShapeUtils.triangulateShape(outer,courtyards)) {
    district.face(site,roof[i],roof[k],roof[j],null,tint)
    if(underside)district.face(site,underside[i],underside[j],underside[k],null,0x505a62)
  }
  // Perimeter coordinates follow the survey. The enclosed courts are wound
  // in reverse so they receive light on their inward-facing glass.
  for(const ring of rings) {
    for(let i=0,j=ring.length-1;i<ring.length;j=i++) {
      const a=ring[j],b=ring[i]
      const wall=(bottom,top,color)=>district.face(site,[a.x,bottom,a.y],[a.x,top,a.y],
        [b.x,top,b.y],[b.x,bottom,b.y],color)
      if(high-low>1.5) {
        wall(low+1,y-.17,0x6b869b)
        wall(y-.17,y-.07,0x263747)
      } else {
        wall(low+1,y-.07,high>3 ? 0x788d98 : 0xaaa496)
      }
      wall(y-.07,y,0xb5bcc0)
    }
  }
}

// The entrance canopy is continuous across the stepped collision volumes.
// Each station spans a pair of surveyed roof edges. Its soffit stays at
// the registered clearance until the district's detailed mesh arrives.
function buildCanopy(district,site,{x,z,ribs},ground,bounds) {
  const point=(p,h)=>[p[0],h,p[2]]
  const face=(a,b,c,d,tint)=>district.face(site,a,b,c,d,tint)
  let prev
  for(const [ux,uy,uz,vx,vy,vz] of ribs) {
    const left=[x+ux*.02,1+uy*.02,z+uz*.02],right=[x+vx*.02,1+vy*.02,z+vz*.02]
    for(const p of [left,right])bounds.expandByPoint(new Vector3(p[0],p[1]-1,p[2]))
    const floorL=point(left,ground+1),floorR=point(right,ground+1)
    const rimL=point(left,left[1]-.079),rimR=point(right,right[1]-.079)
    if(prev) {
      const span=Math.hypot(left[0]-prev.left[0],left[2]-prev.left[2])
      const width=Math.min(.07,.048/span)
      const edge=(a,b)=>a.map((v,i)=>v+(b[i]-v)*width)
      const seamL=edge(prev.left,left),seamR=edge(prev.right,right)
      face(prev.left,prev.right,seamR,seamL,0x474e50)
      face(seamL,seamR,right,left,span>2 ? 0xdadad5 : 0x91a1a5)
      face(prev.rimL,prev.left,left,rimL,0x778995)
      face(prev.right,prev.rimR,rimR,right,0x778995)
      face(prev.floorL,prev.rimL,rimL,floorL,0x24384b)
      face(prev.rimR,prev.floorR,floorR,rimR,0x24384b)
      face(prev.floorL,floorL,floorR,prev.floorR,0x505a62)
    } else face(left,floorL,floorR,right,0x24384b)
    prev={left,right,rimL,rimR,floorL,floorR}
  }
  face(prev.floorL,prev.left,prev.right,prev.floorR,0x24384b)
}

// These sites have no original skyline footprint. Keep each district in
// the existing batched draw until its photographic replacement has loaded.
export function addPodiums(districts) {
  for (const {id,boxes,podiums} of surveyRegistry) {
    if (!boxes?.length) continue
    const [x,z]=boxes[0]
    const district=districts[z<0 ? 0 : x<0 ? 1 : 2]
    const start=district.indices.length
    const bounds=new Box3()
    district.bearing={cos:1,sin:0}
    const site={x:0,z:0,key:'podium',survey:id}
    const fitted=new Set()
    for(const [source,[first,end]] of Object.entries(podiums??{})) {
      const data=podiumProfiles[source]
      if(!data) continue
      for(let i=first;i<end;i++) fitted.add(i)
      let low=boxes[first][5]??-1
      if(data.ribs) {
        buildCanopy(district,site,data,low,bounds)
        continue
      }
      for(const [high,polygons] of data.levels) {
        for(const rings of polygons) buildPlate(district,site,rings.map(r=>profile(data,r)),low,high,low> -1 && low===boxes[first][5])
        low=high
      }
    }
    for(let i=0;i<boxes.length;i++) {
      const [x,z,w,d,h,ground=-1]=boxes[i]
      const left=x-w/2,right=x+w/2,back=z-d/2,front=z+d/2
      bounds.expandByPoint(new Vector3(left-1,-h-4,back-1))
      bounds.expandByPoint(new Vector3(right+1,h+1,front+1))
      if(fitted.has(i)) continue
      const corners=[new Vector2(left,back),new Vector2(right,back),new Vector2(right,front),new Vector2(left,front)]
      buildPlate(district,site,[corners],ground,h,ground> -1)
    }
    district.sections.push({survey:id,bounds,start,end:district.indices.length})
  }
}
