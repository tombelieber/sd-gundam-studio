// Run with node publish/verify-wing-gaps.mjs <folder containing Kit.glb>.
// Kit and Wings share this mounted model. Rotate the viewer or partially fold
// the assembly and the other side can still be hidden by the nearer surfaces.
// Measure the silhouette of each pair from the actual mounted, triangulated leaves.
// A rear orthographic view and a front view have the same occupied intervals.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Matrix4, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

async function assembly(file) {
  const buffer = await readFile(file)
  const { scene } = await new GLTFLoader().parseAsync(
    buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength), '')
  scene.updateMatrixWorld(true)
  const nodes = new Map()
  scene.traverse(o => { if (o.userData.name) nodes.set(o.userData.name, o) })
  return name => {
    const o = nodes.get(name)
    assert(o, 'Missing ' + name)
    return o
  }
}

function surface(reference, part, accept = () => true) {
  const inv = reference.matrixWorld.clone().invert(), faces = []
  part.traverseVisible(o => {
    if (!o.isMesh || !accept(o.material.name)) return
    const map = new Matrix4().multiplyMatrices(inv, o.matrixWorld)
    const { index, attributes: { position } } = o.geometry
    const points = Array.from({ length: position.count }, (_, i) =>
      new Vector3().fromBufferAttribute(position, i).applyMatrix4(map))
    const indices = index ? index.array : points.keys()
    for (const i of indices) faces.push(points[i])
  })
  assert(faces.length && faces.length % 3 === 0, 'Missing triangles on ' + part.name)
  return faces
}

// Intersect triangle edges with the cut. Bounding boxes miss a triangular notch.
function slice(faces, along, across, station) {
  let lo = Infinity, hi = -Infinity
  for (let i = 0; i < faces.length; i++) {
    const a = faces[i], b = faces[i % 3 === 2 ? i - 2 : i + 1]
    const x = a.dot(along), y = b.dot(along)
    if ((x < station) === (y < station)) continue
    const t = (station - x) / (y - x)
    const v = (1 - t) * a.dot(across) + t * b.dot(across)
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  assert(hi > lo, 'No material at station ' + station)
  return { lo, hi }
}

function inspect(node, side) {
  const pack = node('Backpack'), origin = node('Dorsal.' + side)
  const invert = pack.matrixWorld.clone().invert()
  const pivot = origin.getWorldPosition(new Vector3()).applyMatrix4(invert)
  const leaf = i => {
    const key = i + '.' + side, fan = node('Fan' + key)
    const dark = node('Yoke' + key), blue = node('Airfoil' + key)
    const direction = new Vector3(0, 1, 0).transformDirection(fan.matrixWorld).transformDirection(invert)
    direction.z = 0
    const faces = [...surface(pack, dark), ...surface(pack, blue)]
    const midline = new Vector3(0, 1, 0)
    const across = new Vector3((side === 'L' ? 1 : -1) * (i % 2 ? 1 : -1), 0, 0)
    const graphite = surface(fan, dark, name => ['Midnight', 'Graphite', 'Ink'].includes(name))
    const enamel = surface(fan, blue)
    const extent = points => points.reduce((high, p) => Math.max(p.y, high), -Infinity)
    const edge = () => [1.83, 2.6, 3.55, 4.48].map(r => {
      const x = slice(enamel, midline, across, r)
      const y = slice(graphite, midline, across, r)
      return y.hi - x.hi
    })
    return { faces, direction: direction.normalize(), edge, tip: extent(graphite) - extent(enamel) }
  }
  const leaves = [0, 1, 2, 3].map(leaf)
  const clearances = leaves.slice(1).map((b, i) => {
    const a = leaves[i]
    const along = a.direction.clone().add(b.direction).normalize()
    const across = a.direction.clone().sub(b.direction).normalize()
    return [1.76, 1.95, 2.25, 2.8, 3.5, 4.2].map(r => {
      const d = along.dot(pivot) + r
      return slice(a.faces, along, across, d).lo - slice(b.faces, along, across, d).hi
    })
  })
  return { clearances, edge: leaves.map(x => x.edge), tip: leaves.map(x => x.tip) }
}

const input = process.argv[2]
assert(input, 'Pass a folder containing Kit.glb')
const node = await assembly(join(input, 'Kit.glb'))
for (const side of ['L', 'R']) {
  const report = inspect(node, side)
  const label = 'Kit ' + side
  for (const [i, gap] of report.clearances.entries()) {
    const pair = label + ' gap ' + i + '/' + (i + 1)
    // Measure background between complete silhouettes, including both the
    // graphite and blue surfaces. A recessed solid can still hide the sky.
    assert(gap.every(d => d > 0.08), pair + ' closed at ' + gap.join(', '))
    assert(gap.at(-1) > gap[0] + 0.3, pair + ' does not open towards tips')
  }
  const edges = report.edge.map(measure => measure())
  for (const [i, edge] of edges.entries()) {
    assert(edge.every(d => d > 0.02), label + ' missing dark return on leaf ' + i)
    const extra = report.tip[i]
    assert(extra > 0 && extra < 0.22, label + ' check graphite tip ' + i)
  }
  console.log(label, 'minimum clearances', report.clearances.map(g => Math.min(...g).toFixed(3)),
    'minimum graphite edge', Math.min(...edges.flat()).toFixed(3))
}
