import {
  Box3, BufferGeometry, Color, DynamicDrawUsage, Euler, Frustum, InterleavedBuffer,
  InterleavedBufferAttribute, Matrix4, Mesh, Quaternion, Vector3,
} from 'three'
import { gridOf } from './chunk-layout.mjs'
import { chunkDamage } from './destruction.mjs'
import { buildings, structures } from './skyline-collision.mjs'
import { facadeMaterial, finishOf } from './lm-materials.mjs'
import { landmarks } from './landmarks.mjs'
import { orientation } from './lm-survey.mjs'
import { addPodiums } from './lm-podiums.mjs'
import { surveyLandmarkOf } from './survey-registry.mjs'

// One draw per shore district. Faces keep their own normals and panel axes,
// including the creases along folded glass and tapered tower sections.
const stride = 14
class District {
  data = new Float32Array(stride*8192)
  count = 0
  indices = []
  sections = []
  curved = new Map()
  colors = new Map()
  axle = null
  pivot = null

  face(site, a, b, c, d, color, light = false) {
    const ax = b[0]-a[0], ay = b[1]-a[1], az = b[2]-a[2]
    const bx = c[0]-a[0], by = c[1]-a[1], bz = c[2]-a[2]
    let nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx
    const length = Math.sqrt(nx*nx + ny*ny + nz*nz)
    if (length < 1e-10) {
      if (d) this.face(site, a, c, d, null, color, light)
      return
    }
    nx /= length
    ny /= length
    nz /= length

    let rgb = this.colors.get(color)
    if (!rgb) {
      rgb = new Color().setHex(color)
      this.colors.set(color,rgb)
    }
    const { r,g,b:blue } = rgb
    const finish = finishOf(site.key,color,rgb,ny,length,light)
    const siteIndex = site.survey ? -site.survey : landmarks.indexOf(site)
    const roof = Math.abs(ny)>.72 || finish===4
    const tangent = 1/Math.max(.01,Math.sqrt(nx*nx+nz*nz))
    const {cos,sin} = this.bearing
    const wx = cos*nx+sin*nz, wz = cos*nz-sin*nx
    const sign = Math.abs(wz)>Math.abs(wx) ? Math.sign(wz) : Math.sign(wx)
    const first = this.count
    if ((first+4)*stride > this.data.length) {
      const larger = new Float32Array(this.data.length*2)
      larger.set(this.data)
      this.data = larger
    }
    const data = this.data
    // Moving wheel parts use the two panel coordinates as an offset
    // from the axle. A whole cabin shares its attachment point.
    const mode = this.axle == null ? 0 : this.pivot ? 2 : 1
    for (let i = 0; i < (d ? 4 : 3); ++i) {
      const v = i === 0 ? a : i === 1 ? b : i === 2 ? c : d
      const x = v[0], y = v[1], z = v[2]
      let j = this.count++ * stride
      data[j++] = cos*x + sin*z + site.x
      data[j++] = y - 1
      data[j++] = cos*z - sin*x + site.z
      data[j++] = wx
      data[j++] = ny
      data[j++] = wz
      data[j++] = r
      data[j++] = g
      data[j++] = blue
      data[j++] = mode ? (this.pivot ?? v)[0] : roof ? x : sign * (nz*x - nx*z)*tangent
      data[j++] = mode ? (this.pivot ?? v)[1] - this.axle : roof ? z : y
      data[j++] = finish
      data[j++] = mode
      data[j] = siteIndex
      // Smooth only continuous roof sheets. Parapets, glazing and beams
      // retain a hard crease even when they share a vertex with a sheet.
      if (finish===4 || finish===5) {
        const tag = siteIndex+'|'+x+'|'+y+'|'+z
        let joint = this.curved.get(tag)
        if (!joint) {
          joint = {sum:new Vector3(),offsets:[]}
          this.curved.set(tag,joint)
        }
        joint.sum.x+=wx
        joint.sum.y+=ny
        joint.sum.z+=wz
        joint.offsets.push(j-10)
      }
    }
    this.indices.push(first, first+1, first+2)
    if (d) this.indices.push(first, first+2, first+3)
  }

  geometry() {
    for (const {sum,offsets} of this.curved.values()) {
      if (sum.lengthSq()<.00001) continue
      sum.normalize()
      for (const offset of offsets) sum.toArray(this.data,offset)
    }
    const geometry = new BufferGeometry()
    const buffer = new InterleavedBuffer(this.data.subarray(0,this.count*stride), stride)
    for (const [i,name] of ['position','normal','color','panel'].entries()) {
      geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, i === 3 ? 4 : 3, 3*i))
    }
    geometry.setAttribute('landmark',new InterleavedBufferAttribute(buffer,1,13))
    geometry.setIndex(this.indices)
    geometry.computeBoundingSphere()
    return geometry
  }
}

const faces = [[0,3,2,1], [4,5,6,7], [0,1,5,4], [1,2,6,5], [2,3,7,6], [3,0,4,7]]
const up = new Vector3(0,1,0)

function tools(site, district) {
  const rotation = new Matrix4(), angles = new Euler(), quaternion = new Quaternion()
  const direction = new Vector3(), point = new Vector3()
  const transform = (x,y,z) => point.set(x,y,z).applyMatrix4(rotation).toArray()
  const tri = (a,b,c,tint,lamp=false) => district.face(site,a,b,c,null,tint,lamp===true)
  const quad = (a,b,c,d,tint,lamp=false) => district.face(site,a,b,c,d,tint,lamp===true)
  function orient(x,y,z,ry,rx,rz) {
    rotation.makeRotationFromEuler(angles.set(rx,ry,rz)).setPosition(x,y,z)
  }
  function block(w,h,d,tint,light) {
    const x = w*.5, y = h*.5, z = d*.5
    const points = [
      transform(-x,-y,-z),transform(x,-y,-z),transform(x,y,-z),transform(-x,y,-z),
      transform(-x,-y,z),transform(x,-y,z),transform(x,y,z),transform(-x,y,z),
    ]
    for (const [i,j,k,l] of faces) district.face(site, points[i],points[j],points[k],points[l],tint,light)
  }
  function box(x,y,z,w,h,d,tint,ry=0,rx=0,rz=0) {
    orient(x,y,z,ry,rx,rz)
    block(w,h,d,tint,false)
  }
  function glow(x,y,z,w,h,d,tint,ry=0,rx=0,rz=0) {
    orient(x,y,z,ry,rx,rz)
    block(w,h,d,tint,true)
  }
  function beam(a,b,width,tint) {
    direction.set(b[0]-a[0], b[1]-a[1], b[2]-a[2])
    const length = direction.length()
    if (length < 1e-8) return
    quaternion.setFromUnitVectors(up, direction.divideScalar(length))
    rotation.makeRotationFromQuaternion(quaternion).setPosition(
      (a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5)
    block(width,length,width,tint,false)
  }
  function cylinder(x,y,z,top,bottom,height,tint,sides=16,ry=0,rx=0,rz=0) {
    orient(x,y,z,ry,rx,rz)
    const count = Math.max(3, Math.floor(sides)), half = height*.5
    const hi = transform(0,half,0), lo = transform(0,-half,0)
    let a = transform(0,half,top), b = transform(0,-half,bottom)
    for (let i = 1; i <= count; ++i) {
      const angle = 2*Math.PI*i/count, s = Math.sin(angle), c = Math.cos(angle)
      const nextA = transform(s*top,half,c*top), nextB = transform(s*bottom,-half,c*bottom)
      if (top) tri(hi,a,nextA,tint)
      if (bottom) tri(lo,nextB,b,tint)
      if (!top) tri(b,nextB,hi,tint)
      else if (!bottom) tri(lo,nextA,a,tint)
      else quad(b,nextB,nextA,a,tint)
      a = nextA
      b = nextB
    }
  }
  function rotor(centerY, pivot = null) {
    district.axle = centerY
    district.pivot = pivot
  }
  return { w:site.w, h:site.h+1, d:site.d, box, glow, beam, cylinder, tri, quad, rotor }
}

// Compact the draw list only when a landmark crosses the camera boundary
// or its surveyed replacement arrives. Positions and normals stay on the GPU.
function batch(mesh, sections) {
  const geometry = mesh.geometry
  const index = geometry.index.setUsage(DynamicDrawUsage)
  const source = index.array.slice()
  for (const section of sections) {
    section.indices = source.subarray(section.start,section.end)
    section.survey ??= surveyLandmarkOf(section.key)
    section.visible = true
    section.retired = false
  }
  function sync() {
    let n=0
    for (const section of sections) {
      if (!section.visible || section.retired) continue
      index.array.set(section.indices,n)
      n+=section.indices.length
    }
    geometry.setDrawRange(0,n)
    mesh.visible = n>0
    if (!n) return
    index.clearUpdateRanges()
    index.addUpdateRange(0,n)
    index.needsUpdate=true
  }
  return {
    mesh,
    cull(frustum) {
      let changed=false
      for (const section of sections) {
        if (section.retired) continue
        const visible=frustum.intersectsBox(section.bounds)
        if (section.visible===visible) continue
        section.visible=visible
        changed=true
      }
      if (changed) sync()
    },
    replace(id) {
      let changed=false
      for (const section of sections) {
        if (section.survey!==id || section.retired) continue
        section.retired=true
        changed=true
      }
      if (changed) sync()
    },
    restore(id) {
      let changed=false
      for (const section of sections) {
        if (section.survey!==id || !section.retired) continue
        section.retired=false
        section.visible=true
        changed=true
      }
      if (changed) sync()
    },
  }
}

export function architecture(scene, builders) {
  const districts = [new District(),new District(),new District()]
  for (const site of landmarks) {
    const builder = builders[site.key]
    if (!builder) continue
    const district = districts[site.z < 0 ? 0 : site.x < 0 ? 1 : 2]
    const start = district.indices.length
    district.bearing = orientation(site)
    const b = tools(site,district)
    builder.build(b)
    b.rotor(null)
    // Include the reflected silhouette beneath the sea and the full arc
    // of the cabins, avoiding holes in both planar mirrors while flying.
    const {x,z,h,w,d,key}=site
    const {cos,sin}=district.bearing
    const halfWidth = .5*(Math.abs(w*cos)+Math.abs(d*sin))
    const halfDepth = .5*(Math.abs(w*sin)+Math.abs(d*cos))
    const bounds = new Box3(
      new Vector3(x-halfWidth-.15,-h-4,z-halfDepth-.15),
      new Vector3(x+halfWidth+.15,h+1,z+halfDepth+.15))
    district.sections.push({key,bounds,start,end:district.indices.length})
  }
  // Keep single-building previews isolated from the surrounding city.
  if (landmarks.every(site=>builders[site.key])) addPodiums(districts)
  // The field cuts the deformed mesh in world space. Keep the angle of
  // the first breach so surviving cabins cannot rotate through a severed rim.
  const site = builders.wheel && structures.find(b=>b.landmark?.key==='wheel')
  const wheel = site && gridOf(buildings[site.start])
  let previousDamage, stoppedAt
  function wheelBroken(rows) {
    if (!rows?.length || !wheel) return false
    for (let id=wheel.base;id<wheel.end;id++) {
      if (chunkDamage(rows,id)>=wheel.hp) return true
    }
    return false
  }
  const facade = facadeMaterial(scene)
  scene.userData.breachField?.patch(facade.material,'vLmWorld')
  const frustum = new Frustum(), clip = new Matrix4()
  const draws = []
  for (const district of districts) {
    if (!district.indices.length) continue
    const mesh = new Mesh(district.geometry(), facade.material)
    mesh.name = 'Harbour landmarks'
    mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    mesh.userData.staticFrozen = true
    scene.add(mesh)
    mesh.updateMatrixWorld(true)
    draws.push(batch(mesh,district.sections))
  }
  return {
    update(t,dt,camera,weather,state) {
      if (state?.damageChunks !== previousDamage) {
        previousDamage=state?.damageChunks
        stoppedAt=wheelBroken(previousDamage) ? (stoppedAt ?? t) : undefined
      }
      facade.update(t,dt,camera,weather,stoppedAt)
      if (!camera?.isPerspectiveCamera) return
      clip.copy(camera.projectionMatrix)
      // Slightly more overscan than the harbour reflection pass.
      clip.elements[0]*=.82
      clip.elements[5]*=.82
      frustum.setFromProjectionMatrix(clip.multiply(camera.matrixWorldInverse), camera.coordinateSystem)
      for (const draw of draws) draw.cull(frustum)
    },
    onReady(id, visible = true) {
      if (!id) return
      if (!visible) {
        for (const draw of draws) draw.restore(id)
        return
      }
      for (const draw of draws) draw.replace(id)
    },
    setQuality:facade.setQuality,
    dispose() {
      for (const {mesh} of draws) {
        mesh.removeFromParent()
        mesh.geometry.dispose()
      }
      draws.length=0
      facade.dispose()
    },
  }
}
