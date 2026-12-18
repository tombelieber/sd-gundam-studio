import * as T from 'three'
import { pierInstances } from './shore-breach.mjs'
import { quayLights } from './shore-signs.mjs'
import { dockFinish } from './shore-finish.mjs'
import { aggregate, masonry } from './shore-masonry.mjs'

export function stonework(ortho, field) {
  const texture = aggregate()
  const points = [], colors = [], uv = [], kinds = [], indices = []
  const paint = new T.Color()
  function vertex(x, y, z, u, v, color, kind = 0) {
    points.push(x, y, z)
    uv.push(u, v)
    kinds.push(+kind)
    paint.setHex(color).toArray(colors, colors.length)
  }
  function surface(ring, y, color, repeat, kind = 0) {
    const offset = points.length / 3, outline = []
    for (let i = 0; i < ring.length; i += 2) {
      const x = ring[i] / 10, z = ring[i + 1] / 10
      outline.push(new T.Vector2(x, -z))
      vertex(x, y, z, x / repeat, z / repeat, color, kind)
    }
    for (const [a, b, c] of T.ShapeUtils.triangulateShape(outline, [])) {
      indices.push(offset + a, offset + b, offset + c)
    }
  }
  function strip(a, b, c, d, u, v, lower, upper = lower, kind = 0) {
    const start = points.length / 3
    vertex(...a, 0, 0, lower, kind)
    vertex(...b, u, 0, lower, kind)
    vertex(...c, u, v, upper, kind)
    vertex(...d, 0, v, upper, kind)
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
  }
  function gable(a, b, c, color, terminal=false) {
    const start = points.length / 3
    const kind = terminal ? 6 : 0
    vertex(...a, 0, 0, color, kind)
    vertex(...b, 1, 0, color, kind)
    vertex(...c, .5, .1, color, kind)
    indices.push(start, start + 1, start + 2)
  }
  function finish() {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
    geo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
    geo.setAttribute('surface', new T.Uint8BufferAttribute(kinds, 1))
    geo.setIndex(indices)
    geo.computeVertexNormals()
    const mat = masonry(texture, ortho)
    // Only the four terminal pediments belong to a destructible lot.
    field?.patch(mat, 'quay.w>5.5 ? quay.xyz : breachHigh+vec3(1.)', true)
    const mesh = new T.Mesh(geo, mat)
    mesh.name = 'Victoria Harbour • land, seawalls, paving'
    mesh.receiveShadow = true
    return mesh
  }
  return { surface, strip, gable, finish, texture }
}

// All dock and promenade detail shares two unit-box batches.
export function fixtures(field) {
  const painted = [], luminous = []
  function box(x, y, z, w, h, d, color, yaw = 0, roll = 0, lit = false, glass = false, terminal = 0) {
    const list = lit ? luminous : painted
    list.push([x, y, z, w, h, d, color, yaw, roll, lit ? lit.gate ?? 0 : +glass, terminal])
  }
  function batch(parts, mat, name) {
    const mesh = new T.InstancedMesh(new T.BoxGeometry(), mat, parts.length)
    const shape = new T.Object3D(), tint = new T.Color()
    mesh.name = name
    const variant = new Uint8Array(parts.length), terminals = new Uint8Array(parts.length)
    for (let i = 0; i < parts.length; i++) {
      const [x, y, z, w, h, d, color, yaw, roll, code, gate] = parts[i]
      terminals[i] = gate
      variant[i] = code
      shape.position.set(x, y, z)
      shape.scale.set(w, h, d)
      shape.rotation.set(0, yaw, roll, 'YXZ')
      shape.updateMatrix()
      mesh.setMatrixAt(i, shape.matrix)
      mesh.setColorAt(i, tint.setHex(color))
    }
    const attribute = parts === painted ? 'glazing' : 'gate'
    mesh.geometry.setAttribute(attribute, new T.InstancedBufferAttribute(variant, 1))
    pierInstances(mesh, terminals, field)
    mesh.computeBoundingSphere()
    return mesh
  }
  function finish(group, texture) {
    const fittings = batch(painted, dockFinish(texture), 'Quay • fittings')
    const lamps = batch(luminous, quayLights(), 'Quay • lights')
    fittings.receiveShadow = true
    group.add(fittings, lamps)
    return { lamps: lamps.material, weather: fittings.material.userData.weather }
  }
  return { box, finish, luminous }
}
