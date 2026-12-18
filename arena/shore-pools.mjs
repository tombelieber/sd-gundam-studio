import * as T from 'three'
import { isLand } from './shore.mjs'
import { pierInstances } from './shore-breach.mjs'

// Soft pools on the promenade pavement. The same positions and lengths
// drive the lamp fixtures, avoiding a light or shadow pass per bollard.
export function pools(group, lamps, field) {
  const points = [], seen = new Set()
  for (const [x,y,z,w,,d,color,yaw,,,terminal] of lamps) {
    if (y < -.56 || y > 1.4 || Math.abs(x) > 420 || Math.abs(z) > 320) continue
    const n = Math.min(6, Math.ceil(w / 2.7))
    for (let i=0;i<n;i++) {
      const offset = ((i+.5)/n-.5)*w
      const u = x + offset * Math.cos(yaw), v = z - offset * Math.sin(yaw)
      const key = Math.round(u*.66) + Math.round(v*.66)*1024
      if (seen.has(key)) continue
      const r = Math.min(v < -40 && v > -81 && u > 60 && u < 200 ? 1.18 : 1.57, .89 + .57 * (1 + y))
      if (!isLand(u,v) || !isLand(u-r,v) || !isLand(u+r,v) || !isLand(u,v-r) || !isLand(u,v+r)) continue
      seen.add(key)
      points.push([u,v,r,color,d,yaw,terminal])
    }
  }
  const size = 48, data = new Uint8Array(size*size*4).fill(255)
  for (let i=0;i<size*size;i++) {
    const x = ((i%size)+.5) / size * 2 - 1
    const z = (Math.floor(i/size)+.5) / size * 2 - 1
    const dist = x*x + z*z
    data[i*4+3] = 255 * (.59*Math.max(0,1-dist)**2 + .41*Math.exp(-dist*12))
  }
  const map = new T.DataTexture(data,size,size)
  map.minFilter = map.magFilter = T.LinearFilter
  map.needsUpdate = true
  const mat = new T.MeshBasicMaterial({
    map, color: 0xffcb9c, blending: T.AdditiveBlending, transparent: true, depthWrite: false,
  })
  const floor = new T.PlaneGeometry(1,1).rotateX(-Math.PI/2)
  const glow = new T.InstancedMesh(floor, mat, points.length)
  glow.name = 'Promenade • pools of light'
  glow.userData.noReflection = true
  glow.visible = false
  const matrix = new T.Matrix4(), tint = new T.Color()
  for (const [i,[x,z,r,color,d,yaw]] of points.entries()) {
    matrix.makeRotationY(yaw).scale(new T.Vector3(2*r,1,Math.min(2*r,1.76*r+d)))
    matrix.setPosition(x,-.957,z)
    glow.setMatrixAt(i,matrix)
    glow.setColorAt(i,tint.setHex(color))
  }
  pierInstances(glow, Uint8Array.from(points,p=>p[6]), field)
  glow.computeBoundingSphere()
  group.add(glow)
  let active = true
  mat.opacity = 0
  return {
    setQuality(q) {
      active = q > 0
      glow.visible = active && mat.opacity > .025
    },
    update(night,wet) {
      mat.opacity = night*(.34+wet*.32)
      glow.visible = active && mat.opacity > .025
    },
  }
}
