import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import * as T from 'three'
import { bakeRig, detectRigProfile, LEGACY_RIGID_RE } from './bake-rig.mjs'
const CARTRIDGE_SLUGS = ['destiny', 'infinite-justice', 'legend']
import { decodeMotion } from './articulation.mjs'

const BUFFER_TYPES = [
  Int16Array,
  Int8Array,
  Uint8Array,
  Uint8Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint32Array,
  Uint8Array
]

function parseAndValidateRigBin(packed) {
  const raw = gunzipSync(packed)
  const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  const dv = new DataView(buf)
  const headerLen = dv.getUint32(0, true)
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLen)))
  assert.equal(head.version, 3, 'Expected v3 rig binary')
  assert.equal(head.counts.length, BUFFER_TYPES.length, 'Expected 9 rig buffers')
  assert.ok(head.links.length >= 4 && head.links.length <= 254, `Link count out of bounds: ${head.links.length}`)
  assert.ok(Array.isArray(head.poses.rest) && head.poses.rest.length === head.links.length)
  assert.ok(Array.isArray(head.poses.bind) && head.poses.bind.length === head.links.length)
  assert.ok(head.motion && typeof head.motion.actions === 'object')

  let offset = 4 + headerLen
  const views = BUFFER_TYPES.map((Type, i) => {
    const start = offset
    const count = head.counts[i]
    assert.equal(start % Type.BYTES_PER_ELEMENT, 0, `Buffer ${i} must stay aligned`)
    offset += count * Type.BYTES_PER_ELEMENT
    return new Type(buf, start, count)
  })
  assert.equal(offset, buf.byteLength, 'Binary byteLength must match header counts exactly')

  const joints = views[3]
  const lods = views.slice(4, 8)
  const cavity = views[8]
  assert.equal(cavity.length, joints.length, 'Occlusion buffer must match vertex count')
  for (let tierIdx = 0; tierIdx < lods.length; tierIdx++) {
    const tier = lods[tierIdx]
    assert.ok(tier.length > 0 && tier.length % 3 === 0, `LOD${tierIdx} must be non-empty triangles`)
    for (let i = 0; i < tier.length; i += 3) {
      const j0 = joints[tier[i]]
      const j1 = joints[tier[i + 1]]
      const j2 = joints[tier[i + 2]]
      assert.ok(j0 === j1 && j0 === j2, `Cross-joint face detected in LOD${tierIdx} at ${i}`)
    }
  }
  return { head, views, tris: lods.map(l => l.length / 3) }
}

/** Build a minimal valid rigid-hierarchy glTF 2.0 binary (.glb) buffer in pure JS. */
function buildSyntheticGlb({ nodes, meshes, materials, scenes, animations = [] }) {
  const chunks = []
  let byteOffset = 0
  const pushBytes = typed => {
    const raw = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength)
    const pad = (4 - (raw.byteLength % 4)) % 4
    const start = byteOffset
    chunks.push(raw)
    if (pad) chunks.push(new Uint8Array(pad))
    byteOffset += raw.byteLength + pad
    return { byteOffset: start, byteLength: raw.byteLength }
  }

  const bufferViews = []
  const accessors = []
  const gltfMeshes = meshes.map(m => {
    const posSlice = pushBytes(new Float32Array(m.positions))
    const nrmSlice = pushBytes(new Float32Array(m.normals))
    const idxSlice = pushBytes(new Uint16Array(m.indices))
    const posView = bufferViews.push({ buffer: 0, ...posSlice, target: 34962 }) - 1
    const nrmView = bufferViews.push({ buffer: 0, ...nrmSlice, target: 34962 }) - 1
    const idxView = bufferViews.push({ buffer: 0, ...idxSlice, target: 34963 }) - 1
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    for (let i = 0; i < m.positions.length; i += 3) {
      minX = Math.min(minX, m.positions[i]); maxX = Math.max(maxX, m.positions[i])
      minY = Math.min(minY, m.positions[i + 1]); maxY = Math.max(maxY, m.positions[i + 1])
      minZ = Math.min(minZ, m.positions[i + 2]); maxZ = Math.max(maxZ, m.positions[i + 2])
    }
    const posAcc = accessors.push({
      bufferView: posView,
      componentType: 5126,
      count: m.positions.length / 3,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ]
    }) - 1
    const nrmAcc = accessors.push({
      bufferView: nrmView,
      componentType: 5126,
      count: m.normals.length / 3,
      type: 'VEC3'
    }) - 1
    const idxAcc = accessors.push({
      bufferView: idxView,
      componentType: 5123,
      count: m.indices.length,
      type: 'SCALAR'
    }) - 1
    return {
      name: m.name,
      primitives: [{ attributes: { POSITION: posAcc, NORMAL: nrmAcc }, indices: idxAcc, material: m.material }]
    }
  })

  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes,
    nodes,
    meshes: gltfMeshes,
    materials,
    bufferViews,
    accessors,
    buffers: [{ byteLength: byteOffset }],
    ...(animations.length ? { animations } : {})
  }

  const jsonRaw = new TextEncoder().encode(JSON.stringify(gltf))
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4
  const jsonChunkLen = jsonRaw.byteLength + jsonPad
  const totalLen = 12 + 8 + jsonChunkLen + 8 + byteOffset
  const out = new Uint8Array(totalLen)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true) // glTF
  dv.setUint32(4, 2, true)
  dv.setUint32(8, totalLen, true)
  dv.setUint32(12, jsonChunkLen, true)
  dv.setUint32(16, 0x4e4f534a, true) // JSON
  out.set(jsonRaw, 20)
  out.fill(0x20, 20 + jsonRaw.byteLength, 20 + jsonChunkLen)
  const binStart = 20 + jsonChunkLen
  dv.setUint32(binStart, byteOffset, true)
  dv.setUint32(binStart + 4, 0x004e4942, true) // BIN
  let cursor = binStart + 8
  for (const c of chunks) {
    out.set(c, cursor)
    cursor += c.byteLength
  }
  return out
}

function makeBoxGeometry(w = 0.5, h = 0.5, d = 0.5, segs = 2) {
  const geo = new T.BoxGeometry(w, h, d, segs, segs, segs)
  const positions = Array.from(geo.attributes.position.array)
  const normals = Array.from(geo.attributes.normal.array)
  const indices = Array.from(geo.index.array)
  geo.dispose()
  return { positions, normals, indices }
}

function buildSyntheticTrioGlb({ extraFingers = 0 } = {}) {
  const box = makeBoxGeometry(0.6, 0.8, 0.4, 2)
  const materials = [
    { name: 'Armor', pbrMetallicRoughness: { baseColorFactor: [0.85, 0.88, 0.92, 1], metallicFactor: 0.3, roughnessFactor: 0.35 } },
    { name: 'Light Glow', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.9, 1, 1], metallicFactor: 0.0, roughnessFactor: 0.1 } }
  ]
  const meshes = [
    { name: 'TorsoMesh', ...box, material: 0 },
    { name: 'HeadMesh', ...makeBoxGeometry(0.35, 0.35, 0.35, 2), material: 0 },
    { name: 'LightMesh', ...makeBoxGeometry(0.1, 0.1, 0.1, 1), material: 1 },
    { name: 'StowedMesh', ...makeBoxGeometry(0.2, 0.2, 0.2, 1), material: 0 }
  ]
  // Index layout: 0 Unit, 1 Torso, 2 Head, 3 RifleTip, 4 JetL, 5 HandL, 6 SubContainer(mesh-only), 7 TorsoMesh, 8 HeadMesh, 9 LightMesh, 10 StowedMesh
  const nodes = [
    { name: 'Unit', children: [1, 4, 5, 10] },
    { name: 'Torso', children: [2, 3, 6, 9] },
    { name: 'Head', children: [8] },
    { name: 'RifleTip', translation: [0.4, 0.2, 0.8] },
    { name: 'JetL', translation: [-0.3, 0.1, -0.5] },
    { name: 'HandL', children: [] },
    { name: 'SubContainer', children: [7] },
    { name: 'TorsoMesh', mesh: 0 },
    { name: 'HeadMesh', mesh: 1, translation: [0, 0.7, 0] },
    { name: 'LightMesh', mesh: 2 },
    { name: 'StowedMesh', mesh: 3, scale: [0, 0, 0] }
  ]
  for (let i = 0; i < extraFingers; i++) {
    const idx = nodes.length
    nodes.push({ name: `Finger${i}L`, translation: [i * 0.001, 0, 0] })
    nodes[5].children.push(idx)
  }
  return buildSyntheticGlb({ nodes, meshes, materials, scenes: [{ name: 'Scene', nodes: [0] }] })
}

test('legacy Strike Freedom rigid regex and profile detection remain untouched', () => {
  for (const name of ['ZGMF-X20A', 'Helmet', 'Pelvis', 'Backpack', 'Shoulder.L', 'Upper arm.R', 'Elbow.L', 'Fan0.L', 'Plume3.R', 'Halo.L', 'Guard.R']) {
    assert.ok(LEGACY_RIGID_RE.test(name), `Expected legacy rigid match for ${name}`)
  }
  assert.ok(!LEGACY_RIGID_RE.test('Torso'))
  assert.ok(!LEGACY_RIGID_RE.test('Unit'))

  const freedomScene = new T.Group()
  const sf = new T.Group()
  sf.name = 'ZGMF-X20A'
  freedomScene.add(sf)
  assert.equal(detectRigProfile(freedomScene), 'freedom')

  const trioScene = new T.Group()
  const unit = new T.Group()
  unit.name = 'Unit'
  trioScene.add(unit)
  assert.equal(detectRigProfile(trioScene), 'trio')
  assert.equal(detectRigProfile(trioScene, { profile: 'freedom' }), 'freedom')
})

test('synthetic trio GLB (zero animations) bakes cleanly with v3 header, 4 LODs, skipped Light mesh, and zero cross-joint faces', async () => {
  const glb = buildSyntheticTrioGlb()
  const packed = await bakeRig(glb, { quiet: true })
  const { head, views, tris } = parseAndValidateRigBin(packed)

  assert.equal(head.shellPaint, undefined, 'Trio rigs must omit Freedom shellPaint')
  assert.deepEqual(head.motion.actions, {}, 'Zero-animation GLB emits empty motion actions')
  assert.deepEqual(decodeMotion(head.motion), {}, 'decodeMotion must accept empty trio motion')
  assert.ok(head.links.some(([n]) => n === 'Unit'))
  assert.ok(head.links.some(([n]) => n === 'Torso'))
  assert.ok(head.links.some(([n]) => n === 'RifleTip'))
  assert.ok(head.links.some(([n]) => n === 'JetL'))
  assert.ok(!head.links.some(([n]) => n === 'SubContainer'), 'Mesh-only container should collapse into owning rigid parent')
  assert.ok(head.top > head.bottom, 'Bounding height must be positive')
  assert.equal(tris.length, 4)
  for (const t of tris) assert.ok(t > 0, 'Every LOD tier must be non-empty')

  // Confirm Light mesh (24 verts) was skipped while Torso (54) + Head (54) + Stowed (24) remain.
  const expectedVerts = 54 + 54 + 24
  assert.equal(views[3].length, expectedVerts, `Expected ${expectedVerts} verts after skipping Light mesh, got ${views[3].length}`)
})

test('synthetic trio GLB exceeding 254 non-mesh nodes caps links cleanly preserving core joints', async () => {
  const glb = buildSyntheticTrioGlb({ extraFingers: 280 })
  const packed = await bakeRig(glb, { profile: 'trio', quiet: true })
  const { head } = parseAndValidateRigBin(packed)

  assert.ok(head.links.length <= 254, `Expected <= 254 links, got ${head.links.length}`)
  assert.ok(head.links.some(([n]) => n === 'Unit'))
  assert.ok(head.links.some(([n]) => n === 'Torso'))
  assert.ok(head.links.some(([n]) => n === 'Head'))
  assert.ok(head.links.some(([n]) => n === 'RifleTip'))
  assert.ok(head.links.some(([n]) => n === 'JetL'))
})

test('TRIO_ROOT baked trio units validate v3 headers, link caps, and LOD budgets', {
  skip: !process.env.TRIO_ROOT && 'TRIO_ROOT not set'
}, async () => {
  const trioRoot = path.resolve(process.env.TRIO_ROOT)
  const bakedDir = path.resolve('output/trio-baked')
  for (const unit of CARTRIDGE_SLUGS) {
    const bakedPath = path.join(bakedDir, `${unit}.bin`)
    const packed = fs.existsSync(bakedPath)
      ? fs.readFileSync(bakedPath)
      : await bakeRig(path.join(trioRoot, unit, 'model.glb'), { profile: 'trio', quiet: true })
    const { head, tris } = parseAndValidateRigBin(packed)
    assert.ok(head.links.length <= 254 && head.links.length >= 4, `${unit} link count ${head.links.length}`)
    assert.ok(head.links.some(([n]) => n === 'Unit'), `${unit} must retain Unit root`)
    assert.ok(head.links.some(([n]) => n === 'Torso'), `${unit} must retain Torso`)
    assert.ok(head.links.some(([n]) => n === 'Head'), `${unit} must retain Head`)
    assert.ok(tris[3] >= 4000 && tris[3] <= 6000, `${unit} LOD3 silhouette out of 4-6k target range: ${tris[3]}`)
    assert.ok(tris[0] > tris[1] && tris[1] > tris[2] && tris[2] >= tris[3], `${unit} LODs must descend: ${tris}`)
    assert.ok(head.top - head.bottom > 1, `${unit} bounding height must be positive`)
  }
})
