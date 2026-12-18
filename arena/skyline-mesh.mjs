import { BufferGeometry, InterleavedBuffer, InterleavedBufferAttribute, ShapeUtils, Vector2 } from 'three'
import { landmarks } from './landmarks.mjs'
import { equipment } from './skyline-service.mjs'
import { buildingLayout } from './skyline-structure-layout.mjs'
import { sites } from './skyline-sites.mjs'
import { surveyDistrictOf } from './survey-registry.mjs'
import { terrainHeight } from './terrain-height.mjs'
import { isLand } from './shore.mjs'
import { stadium } from './skyline-kaitak.mjs'
import { northernDistricts } from './skyline-north.mjs'

// An analytical daylight shadow per facade avoids extending the dynamic
// shadow map over eight kilometres of skyline. Sample a coarse roof field
// toward the sun and preserve the highest projected occluder.
function roofField() {
  const stride = 1024
  const heights = new Float32Array(stride * stride)
  const owners = new Int32Array(heights.length)
  const cell = x => Math.floor(x / 1.8) + 512
  function stamp(x, z, w, d, h, id) {
    const right = cell(x + w / 2), back = cell(z + d / 2)
    for (let j = cell(z - d / 2); j <= back; ++j) {
      for (let i = cell(x - w / 2); i <= right; ++i) {
        const k = j * stride + i
        if (heights[k] < h) {
          heights[k] = h
          owners[k] = id
        }
      }
    }
  }
  for (const {x,z,w,d,h} of landmarks) stamp(x,z,w,d,h,-1)
  for (let i = 0; i < sites.length; ++i) {
    const {x,z,h,lot} = sites[i]
    let w = 0, d = 0
    for (let j = 5; j < lot.length; j += 2) {
      w = Math.max(w, Math.abs(lot[j]))
      d = Math.max(d, Math.abs(lot[j + 1]))
    }
    stamp(x,z,w / 9,d / 9,h,i + 1)
  }
  const distances = [2.2,4,6.8,10,14,19,25,32,40,49,60,75,90]
  return function shade(x,z,id) {
    let cut = -4
    for (const r of distances) {
      const k = cell(z - .289 * r) * stride + cell(x + .957 * r)
      if (owners[k] !== id) cut = Math.max(cut, heights[k] - .757 * r)
    }
    return cut
  }
}

// The survey and distant infill are predominantly convex quadrilaterals.
// Avoid Earcut's allocations there. Retain the exact concave roof contour
// for setbacks, L-shaped streets and the handful of concave quads.
function convexQuad(ring) {
  if (ring.length !== 4) return false
  for (let i=0; i<4; i++) {
    const a=ring[i], b=ring[(i+1)&3], c=ring[(i+2)&3]
    if ((b.x-a.x)*(c.y-b.y) <= (b.y-a.y)*(c.x-b.x)) return false
  }
  return true
}

export const stride = 13
export class Batch {
  indices = []
  size = 0

  constructor(corners = 0, indexed = true) {
    // Four wall vertices and one roof vertex per exterior corner.
    this.points = new Float32Array(corners*5*stride)
    this.indexed = indexed
  }

  get vertexCount() { return this.size / stride }

  vertex(x,y,z, nx,ny,nz, u,v,w,h, kind,seed,cut) {
    const p = this.points
    let i = this.size
    p[i++]=x
    p[i++]=y
    p[i++]=z
    p[i++]=nx
    p[i++]=ny
    p[i++]=nz
    p[i++]=u
    p[i++]=v
    p[i++]=w
    p[i++]=h
    p[i++]=kind
    p[i++]=seed
    p[i++]=cut
    this.size=i
  }

  reserve(vertices) {
    const required = this.size + vertices*stride
    if (required <= this.points.length) return
    const more = new Float32Array(Math.max(this.points.length*2,required,2048))
    more.set(this.points)
    this.points = more
  }

  // Survey outlines, facade modules and rooftop assemblies all feed one
  // material. The two physical axes retain scale for grilles and coping.
  panel(ax,ay,az, bx,by,bz, cx,cy,cz, dx,dy,dz, kind,seed,cut) {
    const ux=dx-ax, uy=dy-ay, uz=dz-az
    const vx=bx-ax, vy=by-ay, vz=bz-az
    let nx=vy*uz-vz*uy, ny=vz*ux-vx*uz, nz=vx*uy-vy*ux
    const length=Math.sqrt(nx*nx+ny*ny+nz*nz)
    if (!(length>1e-7)) return
    nx/=length
    ny/=length
    nz/=length
    const w=Math.sqrt(ux*ux+uy*uy+uz*uz)
    const h=Math.sqrt(vx*vx+vy*vy+vz*vz)
    const j=this.size/stride
    this.reserve(4)
    this.vertex(ax,ay,az, nx,ny,nz, 0,h,w,h, kind,seed,cut)
    this.vertex(bx,by,bz, nx,ny,nz, 0,0,w,h, kind,seed,cut)
    this.vertex(cx,cy,cz, nx,ny,nz, w,0,w,h, kind,seed,cut)
    this.vertex(dx,dy,dz, nx,ny,nz, w,h,w,h, kind,seed,cut)
    if (this.indexed) this.indices.push(j,j+1,j+2, j,j+2,j+3)
  }

  prism(ring, low, high, kind, seed, shade, id) {
    const count = ring.length
    const height = high - low
    const start = this.size / stride
    this.reserve(count*5)
    // Small roof components share one sky-visibility sample across faces.
    const plantShade = kind >= 6 ? shade(ring[0].x,ring[0].y,id) : null
    for (let i = 0; i < count; ++i) {
      const a = ring[i], b = ring[(i + 1) % count]
      const dx = b.x - a.x, dz = b.y - a.y
      const width = Math.sqrt(dx * dx + dz * dz)
      const nx = dz / width, nz = -dx / width
      const cut = plantShade ?? shade((a.x + b.x) / 2, (a.y + b.y) / 2, id)
      this.vertex(a.x,low,a.y,  nx,0,nz,  0,height,width,height,      kind,seed,cut)
      this.vertex(a.x,high,a.y, nx,0,nz,  0,0,width,height,           kind,seed,cut)
      this.vertex(b.x,high,b.y, nx,0,nz,  width,0,width,height,       kind,seed,cut)
      this.vertex(b.x,low,b.y,  nx,0,nz,  width,height,width,height,  kind,seed,cut)
      const j = start + i * 4
      this.indices.push(j,j+1,j+2, j,j+2,j+3)
    }
    const first = start + count * 4
    if (kind >= 6) {
      // Rectangular roof plant carries its own UVs for curved fan covers.
      for (let i=0; i<4; i++) {
        const p = ring[i]
        this.vertex(p.x,high,p.y, 0,1,0, i===1||i===2 ? 1 : 0,i>1 ? 1 : 0,0,0, kind,seed,low-1)
      }
    } else {
      for (const p of ring) {
        this.vertex(p.x,high,p.y, 0,1,0, p.x,p.y,0,0, kind,seed,shade(p.x,p.y,id))
      }
      if (!convexQuad(ring)) {
        for (const [a,b,c] of ShapeUtils.triangulateShape(ring, [])) {
          this.indices.push(first+c,first+b,first+a)
        }
        return
      }
    }
    this.indices.push(first,first+2,first+1, first+2,first,first+3)
  }

  geometry() {
    if (!this.indices.length) return null
    const out = new BufferGeometry()
    const data = new InterleavedBuffer(this.points.subarray(0,this.size), stride)
    out.setAttribute('position', new InterleavedBufferAttribute(data, 3, 0))
    out.setAttribute('normal', new InterleavedBufferAttribute(data, 3, 3))
    out.setAttribute('wall', new InterleavedBufferAttribute(data, 4, 6))
    out.setAttribute('finish', new InterleavedBufferAttribute(data, 3, 10))
    out.setIndex(this.indices)
    out.computeBoundingSphere()
    return out
  }
}

// Geographical batches make frustum culling effective even at street level.
export function* districts() {
  const shade = roofField()
  const groups = new Map()
  for (let i = 0; i < sites.length; i++) {
    const { x, z, lot } = sites[i]
    if (lot[4] < 0) continue // custom ferry piers
    const district=surveyDistrictOf(lot)
    const tile = district ? -100000-district : Math.floor(x / 200) + Math.floor(z / 200) * 100
    if (!groups.has(tile)) groups.set(tile, [])
    groups.get(tile).push(i)
  }
  for (const ids of groups.values()) {
    const corners = ids.reduce((total,i)=>total+(sites[i].lot.length-5)/2,0)
    const shell = new Batch(corners), detail = new Batch()
    // Prominent silhouettes first. Distance LOD can then change one draw
    // range without rebuilding, uploading or splitting the district.
    ids.sort((a,b)=>(sites[b].h-sites[b].ground)-(sites[a].h-sites[a].ground))
    let crowns=0, towers=0
    for (const i of ids) {
      const form=buildingLayout(sites[i])
      const {base,upper,wide,seed,site}=form
      shell.prism(base.ring,base.low,base.high,base.kind,seed,shade,i+1)
      if (upper) shell.prism(upper.ring,upper.low,upper.high,upper.kind,seed,shade,i+1)
      if (wide || form.prominent || site.h-site.ground>11 || seed>.83) {
        equipment(detail,form,shade,i+1)
        if (site.h-site.ground>22) crowns=detail.indices.length
        if (site.h-site.ground>12) towers=detail.indices.length
      }
    }
    const district=surveyDistrictOf(sites[ids[0]].lot)
    const geometry=detail.geometry()
    if (geometry) {
      geometry.computeBoundingBox()
      geometry.userData.ranges=[0,crowns,towers,geometry.index.count]
    }
    yield {shell: shell.geometry(), detail:geometry, district}
  }
}

// Six-byte header: X and Z int16, rise in world units, then ring size.
// The high bit selects int16 instead of int8 offsets on large podiums.
export function* northernOutlines() {
  const packed = atob(northernDistricts)
  const bytes = new Uint8Array(packed.length)
  for (let i=0; i<bytes.length; i++) bytes[i] = packed.charCodeAt(i)
  const records = new DataView(bytes.buffer)
  for (let cursor=0; cursor<bytes.length;) {
    const x = records.getInt16(cursor,true), z = records.getInt16(cursor+2,true)
    const rise = bytes[cursor+4], corners = bytes[cursor+5]&127
    const wide = bytes[cursor+5]>127
    const offset = cursor+6
    cursor = offset + corners*(wide?4:2)
    const ring = []
    for (let i=offset; i<cursor; i+=wide?4:2) {
      const dx = wide ? records.getInt16(i,true) : records.getInt8(i)
      const dz = wide ? records.getInt16(i+2,true) : records.getInt8(i+1)
      ring.push(new Vector2(x+dx*.125,z+dz*.125))
    }
    yield { x,z,rise,ring }
  }
}

// Beyond the flight boundary, extend the view to the Kowloon foothills.
// This reduced, visual-only tier never enters the simulation or worker.
export function* outerKowloon() {
  const rows = new Map()
  const shade = () => 0
  for (const {x,z,rise,ring} of northernOutlines()) {
    const ground = terrainHeight(x,z)
    if (!isLand(x,z) && ground <= -1) continue
    const sector = Math.floor(x/340)
    if (!rows.has(sector)) rows.set(sector,new Batch())
    if (x===636 && z===-691) {
      stadium(rows.get(sector),x,z,ground,ground+rise,ring)
      continue
    }
    const seed = Math.abs((x * 1237 + z * 1619) % 1009) / 1009
    rows.get(sector).prism(ring, Math.max(-3,ground-6),ground+rise, seed>.8 ? 1 : 2, seed, shade,0)
  }
  for (const batch of rows.values()) yield batch.geometry()
}
