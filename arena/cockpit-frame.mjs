import { BufferGeometry, Float32BufferAttribute, ShapeUtils, Vector2, Vector3, Matrix4, Euler } from 'three'

// Millimetres at the pilot's design eye point. +Z is aft, Y is measured down
// from the overhead datum on the fabrication drawings.
export const cabin = { halfWidth: 836, halfHeight: 470.5, eye: 815 }
// Fit the pedestal between projected side HUDs. When a touch deck sits
// below it the sight stays in the free band above the six command keys.
export function consoleLayout(w,h,dock){
  const pixels=h/(2*cabin.halfHeight)
  const desktop=Math.min(1,.378*w/(630*pixels))
  if(!dock?.width)return {scale:desktop,y:desktop*400-393,compact:false}
  const room=dock.top-h*.778-10
  const scale=Math.min(1,Math.max(.28,room/(190*pixels)),w*.69/(675*pixels))
  const bottom=dock.top-5
  const center=bottom-pixels*91*scale
  const sight=(2*center/h-1)*cabin.halfHeight
  return {scale,y:scale*376-sight,compact:w<620&&h>w}
}

const origin = new Vector3(cabin.halfWidth, cabin.halfHeight, 0)
const up = new Vector3(0, 1, 0), aft = new Vector3(0, 0, 1)
const point = p => new Vector3(...p)

// Consolidate even sub-millimetre fittings in a single indexed surface.
export function casting() {
  const positions = [], normals = [], indices = [], surfaces = []
  const at = new Vector3(), normal = new Vector3()
  let frame
  // Fold the monitor cradles around their hinges. Retain coordinates on
  // the flat machining pattern for the shared LCD atlas and optical lens.
  function fold(x,y,z,pitch,yaw,draw){
    const previous=frame
    frame=new Matrix4().makeRotationFromEuler(new Euler(pitch,yaw,0,'YXZ'))
    frame.setPosition(x,y,z).multiply(new Matrix4().makeTranslation(-x,-y,-z))
    if(previous)frame.premultiply(previous)
    draw()
    frame=previous
  }
  function vertex(v, n, metal, wear) {
    at.copy(v)
    normal.copy(n)
    if(frame){
      at.applyMatrix4(frame)
      normal.transformDirection(frame)
    }
    positions.push(at.x - origin.x, origin.y - at.y, at.z)
    normals.push(normal.x, -normal.y, normal.z)
    surfaces.push(metal, wear, v.x-origin.x, v.y)
    return surfaces.length / 4 - 1
  }
  function panel(id, points, edge = 0) {
    const p = points.map(point)
    const n = p[1].clone().sub(p[0]).cross(p[2].clone().sub(p[0])).normalize()
    const first = positions.length / 3
    for (const a of p) vertex(a, n, id, edge)
    for (let i = 2; i < p.length; i++) indices.push(first, first + i - 1, first + i)
  }
  function plate(id, polygon, back, face, bevel = 1.5) {
    const outer = polygon.map(p => new Vector2(...p))
    if (ShapeUtils.isClockWise(outer)) outer.reverse()
    const count = outer.length
    const inner = outer.map((v, i) => {
      const prev = v.clone().sub(outer[(i + count - 1) % count]).normalize()
      const next = outer[(i + 1) % count].clone().sub(v).normalize()
      const factor = bevel / Math.max(.43, prev.dot(next) + 1)
      return v.clone().addScaledVector(new Vector2(-prev.y - next.y, prev.x + next.x), factor)
    })
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count
      const a = outer[i].toArray(), b = outer[j].toArray()
      const rim = face - bevel
      panel(id, [[...a, back], [...b, back], [...b, rim], [...a, rim]])
      if (bevel > 2) {
        const m = outer[i].clone().lerp(inner[i], .293)
        const n = outer[j].clone().lerp(inner[j], .293)
        const curve = face - bevel*.293
        panel(id, [[...a, rim], [...b, rim], [...n, curve], [...m, curve]], .72)
        panel(id, [[...m, curve], [...n, curve], [...inner[j], face], [...inner[i], face]], 1)
      } else if (bevel) {
        panel(id, [[...a, rim], [...b, rim], [...inner[j], face], [...inner[i], face]], 1)
      }
    }
    const first = positions.length / 3
    for (const v of inner) vertex(new Vector3(v.x, v.y, face), aft, id, 0)
    for (const tri of ShapeUtils.triangulateShape(inner, [])) {
      indices.push(first + tri[0], first + tri[1], first + tri[2])
    }
  }
  function rect(id, x, y, w, h, z, depth, bevel = 1.5) {
    const r = Math.min(5 + bevel * .8, w * .24, h * .24)
    plate(id, [[x+r,y],[x+w-r,y],[x+w,y+r],[x+w,y+h-r],[x+w-r,y+h],
      [x+r,y+h],[x,y+h-r],[x,y+r]], z, z+depth, bevel)
  }
  function cylinder(id, a, b, r, end = r, n = 16, lid = true) {
    const start = point(a), finish = point(b)
    const axis = finish.clone().sub(start)
    const slope = (r - end) / axis.length()
    axis.normalize()
    const u = axis.clone().cross(Math.abs(axis.z) > .85 ? up : aft).normalize()
    const v = axis.clone().cross(u).normalize()
    const offset = positions.length / 3
    for (let i = 0; i < n; i++) {
      const phi = Math.PI * 2 * i / n
      const radial = u.clone().multiplyScalar(Math.cos(phi)).addScaledVector(v, Math.sin(phi))
      const normal = radial.clone().addScaledVector(axis, slope).normalize()
      vertex(start.clone().addScaledVector(radial, r), normal, id, .3)
      vertex(finish.clone().addScaledVector(radial, end), normal, id, .3)
      const s = offset + i * 2, f = offset + (i+1)%n * 2
      indices.push(s, f, f+1, s, f+1, s+1)
    }
    if (!lid) return
    const base = positions.length / 3
    for (let i=0; i<n; i++) {
      const phi = Math.PI*2*i/n
      const p = finish.clone().addScaledVector(u, Math.cos(phi)*end).addScaledVector(v, Math.sin(phi)*end)
      vertex(p, axis, id, 0)
      if (i >= 2) indices.push(base, base+i-1, base+i)
    }
  }
  function dome(id,x,y,z,r,h,steps=56,rings=12){
    const radius=(r*r+h*h)/(2*h)
    const cap=Math.asin(r/radius), peak=positions.length/3
    const center=new Vector3(x,y,z+h-radius)
    vertex(new Vector3(x,y,z+h),aft,id,0)
    for(let j=1;j<=rings;j++){
      const tilt=cap*j/rings, radial=Math.sin(tilt), rise=Math.cos(tilt)
      for(let i=0;i<steps;i++){
        const a=i*Math.PI*2/steps
        const n=new Vector3(radial*Math.cos(a),radial*Math.sin(a),rise)
        const from=vertex(center.clone().addScaledVector(n,radius),n,id,0)
        const to=from+1-(i===steps-1?steps:0)
        if(j===1)indices.push(peak,from,to)
        else indices.push(from-steps,from,to,to,to-steps,from-steps)
      }
    }
  }
  function geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(positions, 3))
    g.setAttribute('normal', new Float32BufferAttribute(normals, 3))
    g.setAttribute('finish', new Float32BufferAttribute(surfaces, 4))
    g.setIndex(indices)
    return g
  }
  return { panel, plate, rect, cylinder, fold, dome, geometry }
}
