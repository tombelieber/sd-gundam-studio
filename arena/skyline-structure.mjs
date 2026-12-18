import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, InterleavedBuffer,
  InterleavedBufferAttribute, Mesh, Vector3
} from 'three'
import { sites } from './skyline-sites.mjs'
import { surveyDistrictOf } from './survey-registry.mjs'
import { Batch, stride } from './skyline-mesh.mjs'
import { buildingLayout } from './skyline-structure-layout.mjs'
import { closeRoof, closeFacades } from './skyline-structure-near.mjs'

const limits=[9216,28672,65536]
const page=128*2*stride
const radii=[14,28,52]
const maxCache=18*1024*1024
const cell=n=>Math.floor(n/26)
const key=(i,j)=>i+j*4096

// A lot occupies one bucket. Expand lookups by the largest footprint radius,
// then measure the true distance to each wall. Only outward-facing walls and
// accessible roof decks receive fine geometry. Looking around never rebuilds it.
function nearby(survey,hidden) {
  const bins=new Map()
  let margin=0
  for (let id=0; id<survey.length; ++id) {
    const site=survey[id]
    if (site.lot[4]<0 || site.h-site.ground<1.31) continue
    let r2=0
    for (let j=5; j<site.lot.length; j+=2) {
      r2=Math.max(r2,site.lot[j]**2+site.lot[j+1]**2)
    }
    const r=Math.sqrt(r2)*.1
    const k=key(cell(site.x),cell(site.z))
    if (!bins.has(k)) bins.set(k,[])
    bins.get(k).push({site,id,r,district:surveyDistrictOf(site.lot)})
    margin=Math.max(margin,r)
  }

  return function query({x,y,z},radius) {
    const out=[]
    const range=radius+margin
    function walls(layout,band,base) {
      const {ring,low,high}=band
      const dy=Math.max(y-high,low-y,0)
      if (dy>radius || high-Math.max(layout.site.ground+2.22,low)<.51) return
      for (let i=0; i<ring.length; ++i) {
        const a=ring[i], b=ring[(i+1)%ring.length]
        const dx=b.x-a.x, dz=b.y-a.y
        const l2=dx*dx+dz*dz
        if (l2<1.25*1.25) continue
        const u=x-a.x, v=z-a.y
        if (u*dz-v*dx < -Math.sqrt(l2)*2.1) continue
        const t=Math.max(0,Math.min(1,(u*dx+v*dz)/l2))
        const dist=(u-t*dx)**2+(v-t*dz)**2+dy*dy
        if (dist<radius*radius) out.push({key:base+i,dist,layout,band,edge:i})
      }
    }
    for (let j=cell(z-range); j<=cell(z+range); ++j) {
      for (let i=cell(x-range); i<=cell(x+range); ++i) {
        const bin=bins.get(key(i,j))
        if (!bin) continue
        for (const {site,id,r,district} of bin) {
          if (district && hidden.has(district)) continue
          const dx=site.x-x, dz=site.z-z
          const horizontal=dx*dx+dz*dz
          if (horizontal>(radius+r)**2 || site.h<y-radius) continue
          const layout=buildingLayout(site)
          const base=id*64
          if (layout.prominent && y>site.h-3) {
            const dist=horizontal+(site.h-y)**2
            if (dist<radius*radius) out.push({key:base+63,dist,layout})
          }
          walls(layout,layout.base,base)
          if (layout.upper) walls(layout,layout.upper,base+24)
        }
      }
    }
    return out.sort((a,b)=>a.dist-b.dist)
  }
}

function stream(group,material) {
  // Every detail is a quad. Reuse a fixed index topology across the city.
  const capacity=limits[2]
  const array=new Float32Array(capacity*2*stride)
  const data=new InterleavedBuffer(array,stride).setUsage(DynamicDrawUsage)
  const index=new Uint32Array(capacity*3)
  for (let i=0,j=0; i<index.length; i+=6,j+=4) {
    index[i]=index[i+3]=j
    index[i+1]=j+1
    index[i+2]=index[i+4]=j+2
    index[i+5]=j+3
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new InterleavedBufferAttribute(data,3,0))
  geometry.setAttribute('normal',new InterleavedBufferAttribute(data,3,3))
  geometry.setAttribute('wall',new InterleavedBufferAttribute(data,4,6))
  geometry.setAttribute('finish',new InterleavedBufferAttribute(data,3,10))
  geometry.setIndex(new BufferAttribute(index,1))
  const mesh=new Mesh(geometry,material)
  mesh.frustumCulled=false
  mesh.name='Close architecture'
  mesh.userData.noReflection=true
  group.add(mesh)
  // Keep existing walls in fixed pages as distance ordering changes.
  // Only entering panels and the few pages that fill holes cross the bus.
  const pages=[], live=new Map()
  return {
    write(parts) {
      const keep=new Set(parts), free=[]
      let changed=false
      for (const [vertices,slots] of live) {
        if (keep.has(vertices)) continue
        for (const i of slots) {
          pages[i]=null
          free.push(i)
        }
        live.delete(vertices)
      }
      for (const vertices of parts) {
        if (live.has(vertices)) continue
        const slots=[]
        live.set(vertices,slots)
        for (let k=0; k<vertices.length; k+=page) {
          const i=free.length?free.pop():pages.length
          pages[i]={slots,slot:slots.length}
          slots.push(i)
          const stop=Math.min(k+page,vertices.length)
          array.set(vertices.subarray(k,stop),i*page)
          if (stop<k+page) array.fill(0,i*page+stop-k,(i+1)*page)
          data.addUpdateRange(i*page,page)
          changed=true
        }
      }
      for (const i of free) {
        while (pages.length && !pages[pages.length-1]) pages.pop()
        if (i>=pages.length) continue
        const tail=pages.pop()
        array.copyWithin(i*page,pages.length*page,(pages.length+1)*page)
        pages[i]=tail
        tail.slots[tail.slot]=i
        data.addUpdateRange(i*page,page)
        changed=true
      }
      if (changed) data.needsUpdate=true
      mesh.visible=!!pages.length
      geometry.setDrawRange(0,pages.length*page/(stride*4)*6)
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
    }
  }
}

export function closeStructures(group,material,survey=sites) {
  const hidden=new Set(), districtOf=new WeakMap()
  const query=nearby(survey,hidden)
  const cache=new Map()
  const last=new Vector3()
  let resident=0, quality=-1, cursor=0, used=0, gpu=null, queue=[], parts=[]
  const scratch=new Batch()
  function generate(item) {
    const {layout,band,edge,key}=item
    let vertices=cache.get(key)
    if (vertices) {
      cache.delete(key)
      cache.set(key,vertices)
      return vertices
    }
    scratch.size=0
    scratch.indices.length=0
    const cut=layout.site.ground
    if (band) closeFacades(scratch,layout,band,cut,edge)
    else closeRoof(scratch,layout,cut)
    vertices=scratch.points.slice(0,scratch.size)
    const district=surveyDistrictOf(layout.site.lot)
    if (district) districtOf.set(vertices,district)
    resident+=vertices.byteLength
    cache.set(key,vertices)
    while (resident>maxCache || cache.size>768) {
      const first=cache.keys().next().value
      resident-=cache.get(first).byteLength
      cache.delete(first)
    }
    return vertices
  }

  return {
    restore(id) {
      // Force structure rebuild when a hidden district proxy returns
      if (hidden.delete(id)) quality = -1
    },
    onReady(id) {
      if (!id || hidden.has(id)) return
      hidden.add(id)
      parts=parts.filter(vertices=>districtOf.get(vertices)!==id)
      gpu?.write(parts)
      quality=-1
    },
    update(camera,q) {
      const p=camera.position
      const changed=q!==quality || p.distanceToSquared(last)>6.25
      if (changed) {
        quality=q
        last.copy(p)
        queue=query(p,radii[q])
        parts=[]
        cursor=used=0
      } else if (cursor>=queue.length) return
      // Spread a teleport into a dense neighbourhood over a few frames.
      // On normal flight nearly all panels come from the bounded cache.
      const deadline=performance.now()+.89
      const limit=limits[q]*2*stride
      while (cursor<queue.length) {
        const points=generate(queue[cursor++])
        const padded=Math.ceil(points.length/page)*page
        if (used+padded>limit) {
          cursor=queue.length
          break
        }
        if (points.length) parts.push(points)
        used+=padded
        if (performance.now()>deadline) break
      }
      if (!gpu && parts.length) gpu=stream(group,material)
      gpu?.write(parts)
    },
    dispose() {
      gpu?.dispose()
      cache.clear()
      parts=[]
      queue=[]
      gpu=null
    }
  }
}
