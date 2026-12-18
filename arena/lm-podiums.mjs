import { Box3, ShapeUtils, Vector2, Vector3 } from 'three'
import { surveyRegistry } from './survey-registry.mjs'
import { podiumProfiles } from './lm-podium-profiles.mjs'

function profile({x,z},coords) {
  const ring=[]
  for(let j=0;j<coords.length;j+=2) ring.push(new Vector2(x+coords[j]*.02,z+coords[j+1]*.02))
  return ring
}

function buildPlate(district,site,rings,low,high) {
  const [outer,...courtyards]=rings
  const pts=rings.flat(), y=high+1
  const roof=pts.map(p=>[p.x,y,p.y])
  const tint=high>3.85 && high<4.16 ? 0x9caa81 : 0xaaa69e
  for (const [i,j,k] of ShapeUtils.triangulateShape(outer,courtyards)) {
    district.face(site,roof[i],roof[k],roof[j],null,tint)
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
      let low=-1
      for(const [high,polygons] of data.levels) {
        for(const rings of polygons) buildPlate(district,site,rings.map(r=>profile(data,r)),low,high)
        low=high
      }
    }
    for(let i=0;i<boxes.length;i++) {
      const [x,z,w,d,h]=boxes[i]
      const left=x-w/2,right=x+w/2,back=z-d/2,front=z+d/2
      bounds.expandByPoint(new Vector3(left-1,-h-4,back-1))
      bounds.expandByPoint(new Vector3(right+1,h+1,front+1))
      if(fitted.has(i)) continue
      const corners=[new Vector2(left,back),new Vector2(right,back),new Vector2(right,front),new Vector2(left,front)]
      buildPlate(district,site,[corners],-1,h)
    }
    district.sections.push({survey:id,bounds,start,end:district.indices.length})
  }
}
