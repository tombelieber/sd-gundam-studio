import * as T from 'three'
import { pierFinish } from './shore-breach.mjs'
import { waterlinePaint } from './shore-wear.mjs'

export const stone = 0, steel = 1, teak = 2, iron = 3, bronze = 4, porcelain = 5
export const lamp = 6, grille = 7, shutter = 8, window = 9, enamel = 10, leaf = 11
const sub = (a,b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]]
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]
const add = (a,b,k) => [a[0]+k*b[0], a[1]+k*b[1], a[2]+k*b[2]]
const norm = a => {
  const r = 1 / Math.max(1e-8, Math.hypot(...a))
  return [a[0]*r,a[1]*r,a[2]*r]
}
const up = [0,1,0], east = [1,0,0]
const QUALITY_SCALE = [.18,.58,1]

// Sweep narrow sections instead of scaling boxes. The same paths create
// stepped timber seats, the rolled canopy, curved bronze rails and hoops.
export function fabrication() {
  const pts = [], rgb = [], indices = [], uv = [], style = []
  const tint = new T.Color()
  function vertex(p,u,v,finish,shade) {
    pts.push(...p)
    uv.push(u,v)
    style.push(finish)
    rgb.push(tint.r * shade, tint.g * shade, tint.b * shade)
  }
  function quad(a,b,c,d,color,finish=stone,shade=1) {
    const i = style.length
    const width = Math.hypot(...sub(b,a)), height = Math.hypot(...sub(d,a))
    tint.setHex(color)
    vertex(a,0,0,finish,shade)
    vertex(b,width,0,finish,shade)
    vertex(c,width,height,finish,1)
    indices.push(i,i+1,i+2)
    if(c===d)return
    vertex(d,0,height,finish,1)
    indices.push(i,i+2,i+3)
  }
  function axes(a,b) {
    const axis = norm(sub(b,a))
    const right = norm(cross(Math.abs(axis[1])>.998 ? east : up,axis))
    return [right,cross(axis,right)]
  }
  function beam(a,b,w,h,color,finish=steel,seal=true) {
    const [u,v] = axes(a,b)
    const ring = p => [
      add(add(p,u,-w/2),v,-h/2), add(add(p,u,w/2),v,-h/2),
      add(add(p,u,w/2),v,h/2), add(add(p,u,-w/2),v,h/2),
    ]
    const p = ring(a), q = ring(b)
    for (let i=0;i<4;i++) {
      const j=(i+1)%4
      quad(p[i],p[j],q[j],q[i],color,finish)
    }
    if (seal) {
      quad(p[3],p[2],p[1],p[0],color,finish)
      quad(...q,color,finish)
    }
  }
  function tube(a,b,r,color,finish=steel,sides=7,top=r,shade=1) {
    const [u,v] = axes(a,b)
    const h = Math.hypot(...sub(b,a)), offset = style.length
    tint.setHex(color)
    for (let i=0;i<sides;i++) {
      const t = 2*Math.PI*i/sides
      const radial=add(add([0,0,0],u,Math.cos(t)),v,Math.sin(t))
      vertex(add(a,radial,r),r*t,0,finish,shade)
      vertex(add(b,radial,top),top*t,h,finish,1)
      const j=offset+2*i,k=offset+2*((i+1)%sides)
      indices.push(j,k,k+1,j,k+1,j+1)
    }
  }
  function finish() {
    const mesh = new T.BufferGeometry()
    mesh.setAttribute('position', new T.Float32BufferAttribute(pts,3))
    mesh.setAttribute('color', new T.Float32BufferAttribute(rgb,3))
    mesh.setAttribute('uv', new T.Float32BufferAttribute(uv,2))
    mesh.setAttribute('alloy', new T.Uint8BufferAttribute(style,1))
    mesh.setIndex(indices)
    mesh.computeVertexNormals()
    mesh.computeBoundingSphere()
    return mesh
  }
  return {quad,beam,tube,finish}
}

// Position each district's workshop in the same coordinate frame as the
// coarser shoreline. Keep small fittings out of distant and mirror passes.
export function quayDetails(group, texture, field) {
  const coatings = waterlinePaint(texture)
  // Destructible boarding halls and surveyed outer piers share the same
  // material. Promenade furniture must never inherit a building's fractures.
  const halls = waterlinePaint(texture)
  const depth = field && new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  if(field) {
    // Keep the same support projection for camera, reflection and light.
    pierFinish(halls.material,field)
    pierFinish(depth,field)
  }
  const chunks = []
  let quality = 2
  function mount(label, builder, range, reflect=false, gate=0) {
    if(gate==='district') gate=255
    const mesh = new T.Mesh(builder.finish(), gate ? halls.material : coatings.material)
    if (gate && field) {
      const flags=new Uint8Array(mesh.geometry.getAttribute('position').count).fill(gate)
      mesh.geometry.setAttribute('terminal',new T.Uint8BufferAttribute(flags,1))
      mesh.customDepthMaterial=depth
    }
    mesh.name = label
    mesh.receiveShadow = true
    mesh.visible = false
    mesh.userData.noReflection = !reflect
    chunks.push({mesh,range,reflect})
    group.add(mesh)
    return mesh
  }
  function update(camera, weather) {
    coatings.update(weather)
    halls.update(weather)
    const scale = QUALITY_SCALE[quality]
    const pos = camera?.position
    for (let i = 0; i < chunks.length; ++i) {
      const {mesh,range,reflect} = chunks[i]
      const {center,radius} = mesh.geometry.boundingSphere
      const reach = radius + (mesh.visible ? 5 : 0) + range * scale
      mesh.visible = !!pos && pos.distanceToSquared(center) < reach * reach
      const castChunk = mesh.visible && quality === 2
      if (mesh.castShadow !== castChunk) {
        mesh.castShadow = castChunk
        if (castChunk) {
          let cur = mesh
          while (cur && !cur.isScene) { cur.layers?.enable?.(1); cur = cur.parent }
        } else mesh.layers?.disable?.(1)
      }
      mesh.userData.noReflection = !reflect || quality !== 2
    }
  }
  return {mount,update,setQuality(q){quality=q}}
}
