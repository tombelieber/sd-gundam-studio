import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {
  ecefToLonLatAlt,
  lonLatAltToGame,
  ecefToGame,
  gameToEcef,
  isInsideCoreDestructible,
  resolveTilesetRelUri,
  parseHk3dBinaryTile,
  createHk3dTilesStreamer,
  mat4Identity
} from './hk3d-tiles-streamer.mjs'
import { deriveHk3dRelightFactors } from './hk3d-relight-tsl.mjs'

function makeMinimalGlbTriangle(verts, uvs) {
  const posF32 = new Float32Array(verts)
  const uvF32 = new Float32Array(uvs)
  const posBytes = new Uint8Array(posF32.buffer)
  const uvBytes = new Uint8Array(uvF32.buffer)
  const binLen = posBytes.byteLength + uvBytes.byteLength
  const binPad = (4 - (binLen % 4)) % 4
  const binBuf = new Uint8Array(binLen + binPad)
  binBuf.set(posBytes, 0)
  binBuf.set(uvBytes, posBytes.byteLength)

  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{
      primitives: [{
        attributes: { POSITION: 0, TEXCOORD_0: 1 }
      }]
    }],
    buffers: [{ byteLength: binBuf.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength },
      { buffer: 0, byteOffset: posBytes.byteLength, byteLength: uvBytes.byteLength }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: verts.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: uvs.length / 2, type: 'VEC2' }
    ]
  }
  const rawJson = new TextEncoder().encode(JSON.stringify(gltf))
  const jsonPad = (4 - (rawJson.byteLength % 4)) % 4
  const jsonLen = rawJson.byteLength + jsonPad
  const totalLen = 12 + 8 + jsonLen + 8 + binBuf.byteLength
  const out = new Uint8Array(totalLen)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, totalLen, true)
  dv.setUint32(12, jsonLen, true)
  dv.setUint32(16, 0x4e4f534a, true)
  out.set(rawJson, 20)
  for (let i = 0; i < jsonPad; i++) out[20 + rawJson.byteLength + i] = 0x20
  const binOff = 20 + jsonLen
  dv.setUint32(binOff, binBuf.byteLength, true)
  dv.setUint32(binOff + 4, 0x004e4942, true)
  out.set(binBuf, binOff + 8)
  return out.buffer
}

test('ECEF <-> HK game space aligns Kai Tak Stadium (635.88, -691.64) and Cruise Terminal accurately', () => {
  // Kai Tak Stadium: 22.322225 N, 114.197368 E, 45m alt
  const ktGame = lonLatAltToGame(114.197368, 22.322225, 45)
  assert.ok(Math.abs(ktGame.x - 635.88) < 1.0, `Kai Tak X=${ktGame.x}`)
  assert.ok(Math.abs(ktGame.z - (-691.64)) < 1.0, `Kai Tak Z=${ktGame.z}`)
  assert.ok(Math.abs(ktGame.y - 7.72) < 0.2, `Kai Tak Y=${ktGame.y}`)

  // Round-trip gameToEcef -> ecefToGame preserves sub-centimeter accuracy
  const ecef = gameToEcef(ktGame.x, ktGame.y, ktGame.z)
  const back = ecefToGame(ecef[0], ecef[1], ecef[2])
  assert.ok(Math.abs(back.x - ktGame.x) < 1e-3)
  assert.ok(Math.abs(back.y - ktGame.y) < 1e-3)
  assert.ok(Math.abs(back.z - ktGame.z) < 1e-3)

  // Sea level 0m sits slightly below Victoria Harbour ocean (-1.0) to avoid z-fighting
  const sea = lonLatAltToGame(114.17, 22.29, 0)
  assert.ok(sea.y < -1.0, `sea.y=${sea.y} should sink cleanly under ocean -1.0`)

  // Kai Tak Stadium is outside the core destructible CBD exclusion box
  assert.equal(isInsideCoreDestructible(ktGame.x, ktGame.z), false)
  // Central IFC (0, 0) is inside the core destructible box by default
  assert.equal(isInsideCoreDestructible(0, 0), true)
})

test('resolveTilesetRelUri normalizes relative paths and rewrites legacy b3dm to bin', () => {
  assert.equal(resolveTilesetRelUri('11/tileset.json', 'Data/Tile_+001/Tile_+001.json'), '11/Data/Tile_+001/Tile_+001.json')
  assert.equal(resolveTilesetRelUri('11/Data/Tile_+001/Tile_+001.json', './Tile_+001_L15.b3dm'), '11/Data/Tile_+001/Tile_+001_L15.bin')
})

test('deriveHk3dRelightFactors maps weather presets to Day / Golden / Night / Typhoon', () => {
  const day = deriveHk3dRelightFactors({ night: 0, rain: 0, wet: 0.5 })
  assert.equal(day.nightFactor, 0)
  assert.equal(day.goldenFactor, 0)
  assert.equal(day.wetness, 0)

  const sunset = deriveHk3dRelightFactors({ night: 0.7, rain: 0, wet: 0.69 })
  assert.ok(sunset.goldenFactor > 0.85)
  assert.ok(sunset.nightFactor > 0.08 && sunset.nightFactor < 0.25)

  const night = deriveHk3dRelightFactors({ night: 1, rain: 0, wet: 0.73 })
  assert.equal(night.nightFactor, 1)

  const storm = deriveHk3dRelightFactors({ night: 0.12, rain: 1, wet: 1 })
  assert.equal(storm.wetness, 1)
})

test('parseHk3dBinaryTile computes crisp face normals and anchor-relative Float32 vertices', () => {
  const ktEcef = gameToEcef(636, 10, -692)
  const m = mat4Identity()
  m[12] = ktEcef[0]
  m[13] = ktEcef[1]
  m[14] = ktEcef[2]
  const buf = makeMinimalGlbTriangle([0, 0, 0, 10, 0, 0, 0, 0, 10], [0, 0, 1, 0, 0, 1])
  const parsed = parseHk3dBinaryTile(buf, m)
  assert.ok(parsed)
  assert.equal(parsed.triCount, 1)
  assert.ok(Math.abs(parsed.center.x - 636) < 1.5)
  assert.ok(Math.abs(parsed.center.z - (-692)) < 1.5)
  assert.equal(parsed.normals.length, 9)
  assert.ok(Math.abs(Math.hypot(parsed.normals[0], parsed.normals[1], parsed.normals[2]) - 1) < 1e-4)
})

test('createHk3dTilesStreamer streams SSE tiles, enforces core exclusion vs fullPhotoMode, and disposes cleanly', async () => {
  const ktEcef = gameToEcef(636, 10, -692)
  const centralEcef = gameToEcef(0, 10, 0)
  const sampleBin = makeMinimalGlbTriangle([0, 0, 0, 12, 0, 0, 0, 12, 0], [0, 0, 1, 0, 0, 1])

  const tileset11 = {
    asset: { version: '1.1' },
    root: {
      geometricError: 1000,
      boundingVolume: { box: [ktEcef[0], ktEcef[1], ktEcef[2], 2000, 0, 0, 0, 2000, 0, 0, 0, 500] },
      children: [
        {
          geometricError: 4,
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ktEcef[0], ktEcef[1], ktEcef[2], 1],
          boundingVolume: { box: [0, 0, 0, 80, 0, 0, 0, 80, 0, 0, 0, 80] },
          content: { uri: 'Data/KT/tile_kt.bin' }
        },
        {
          geometricError: 4,
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, centralEcef[0], centralEcef[1], centralEcef[2], 1],
          boundingVolume: { box: [0, 0, 0, 80, 0, 0, 0, 80, 0, 0, 0, 80] },
          content: { uri: 'Data/CEN/tile_cen.bin' }
        }
      ]
    }
  }

  const fetched = []
  const mockFetch = async url => {
    fetched.push(url)
    if (url.endsWith('11/tileset.json')) {
      return { ok: true, json: async () => tileset11 }
    }
    if (url.endsWith('.bin')) {
      return { ok: true, arrayBuffer: async () => sampleBin.slice(0) }
    }
    return { ok: false, status: 404 }
  }

  const scene = new THREE.Scene()
  const streamer = createHk3dTilesStreamer(scene, THREE, {
    baseUrl: '/api/hk3d/',
    fetchImpl: mockFetch,
    fullPhotoMode: false
  })

  assert.equal(streamer.prewarmRoots().length, 1)
  await streamer.ensureInit()
  // Camera at Kai Tak: should stream tile_kt.bin and skip central tile (inside core exclusion)
  streamer.update(636, 40, -692, { night: 0, rain: 0, wet: 0.5 }, 1.0)
  await new Promise(r => setTimeout(r, 20))
  // Mount 1 tile/frame and run visibility pass
  streamer.update(636, 40, -692, { night: 0, rain: 0, wet: 0.5 }, 1.1)
  streamer.update(636, 40, -692, { night: 0, rain: 0, wet: 0.5 }, 1.2)
  assert.ok(fetched.some(u => u.endsWith('tile_kt.bin')))
  assert.equal(fetched.some(u => u.endsWith('tile_cen.bin')), false)
  assert.equal(streamer.getStats().visibleCount, 1)

  // Enable fullPhotoMode and fly to Central -> tile_cen.bin streams cleanly
  streamer.setFullPhotoMode(true)
  streamer.update(0, 40, 0, { night: 1, rain: 0, wet: 0.7 }, 2.0)
  await new Promise(r => setTimeout(r, 20))
  streamer.update(0, 40, 0, { night: 1, rain: 0, wet: 0.7 }, 2.1)
  assert.ok(fetched.some(u => u.endsWith('tile_cen.bin')))
  assert.equal(streamer.getStats().night, 1)

  streamer.dispose()
  assert.equal(streamer.getStats().residentCount, 0)
})

test('parseHk3dBinaryTile handles multi-material KTX2 images and unaligned Float32 offsets without throwing', () => {
  // Craft a 2-primitive glTF binary whose second POSITION accessor starts at an odd 2-byte offset
  // and references distinct KHR_texture_basisu images (0 and 1).
  const p0 = new Float32Array([0, 20, 0, 12, 20, 0, 0, 20, 12])
  const p1 = new Float32Array([20, 25, 0, 32, 25, 0, 20, 25, 12])
  const uv = new Float32Array([0, 0, 1, 0, 0, 1])
  const pad2 = new Uint8Array([0xaa, 0xbb]) // forces odd +2 byte misalignment!
  const ktx0 = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 1, 2, 3, 4])
  const ktx1 = new Uint8Array([0xab, 0x4b, 0x54, 0x58, 9, 8, 7, 6])

  const b0Off = 0
  const uvOff = p0.byteLength
  const padOff = uvOff + uv.byteLength
  const p1Off = padOff + pad2.byteLength // intentionally NOT 4-byte aligned!
  const k0Off = p1Off + p1.byteLength
  const k1Off = k0Off + ktx0.byteLength
  const rawLen = k1Off + ktx1.byteLength
  const binPad = (4 - (rawLen % 4)) % 4
  const binBuf = new Uint8Array(rawLen + binPad)
  binBuf.set(new Uint8Array(p0.buffer), b0Off)
  binBuf.set(new Uint8Array(uv.buffer), uvOff)
  binBuf.set(pad2, padOff)
  binBuf.set(new Uint8Array(p1.buffer), p1Off)
  binBuf.set(ktx0, k0Off)
  binBuf.set(ktx1, k1Off)

  const gltf = {
    asset: { version: '2.0' },
    extensionsUsed: ['KHR_texture_basisu'],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    images: [
      { bufferView: 3, mimeType: 'image/ktx2' },
      { bufferView: 4, mimeType: 'image/ktx2' }
    ],
    textures: [
      { extensions: { KHR_texture_basisu: { source: 0 } } },
      { extensions: { KHR_texture_basisu: { source: 1 } } }
    ],
    materials: [
      { pbrMetallicRoughness: { baseColorTexture: { index: 0 } } },
      { pbrMetallicRoughness: { baseColorTexture: { index: 1 } } }
    ],
    meshes: [{
      primitives: [
        { attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 },
        { attributes: { POSITION: 2, TEXCOORD_0: 1 }, material: 1 }
      ]
    }],
    buffers: [{ byteLength: binBuf.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: b0Off, byteLength: p0.byteLength },
      { buffer: 0, byteOffset: uvOff, byteLength: uv.byteLength },
      { buffer: 0, byteOffset: p1Off, byteLength: p1.byteLength },
      { buffer: 0, byteOffset: k0Off, byteLength: ktx0.byteLength },
      { buffer: 0, byteOffset: k1Off, byteLength: ktx1.byteLength }
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5126, count: 3, type: 'VEC2' },
      { bufferView: 2, componentType: 5126, count: 3, type: 'VEC3' }
    ]
  }
  const rawJson = new TextEncoder().encode(JSON.stringify(gltf))
  const jsonPad = (4 - (rawJson.byteLength % 4)) % 4
  const jsonLen = rawJson.byteLength + jsonPad
  const totalLen = 12 + 8 + jsonLen + 8 + binBuf.byteLength
  const out = new Uint8Array(totalLen)
  const dv = new DataView(out.buffer)
  dv.setUint32(0, 0x46546c67, true)
  dv.setUint32(4, 2, true)
  dv.setUint32(8, totalLen, true)
  dv.setUint32(12, jsonLen, true)
  dv.setUint32(16, 0x4e4f534a, true)
  out.set(rawJson, 20)
  for (let i = 0; i < jsonPad; i++) out[20 + rawJson.byteLength + i] = 0x20
  const binOff = 20 + jsonLen
  dv.setUint32(binOff, binBuf.byteLength, true)
  dv.setUint32(binOff + 4, 0x004e4942, true)
  out.set(binBuf, binOff + 8)

  const ktEcef = gameToEcef(636, 10, -692)
  const m = mat4Identity()
  m[12] = ktEcef[0]; m[13] = ktEcef[1]; m[14] = ktEcef[2]
  const parsed = parseHk3dBinaryTile(out.buffer, m)
  assert.ok(parsed)
  assert.equal(parsed.parts.length, 2)
  assert.equal(parsed.triCount, 2)
  assert.equal(parsed.parts[0].ktx2Buffer.byteLength, 8)
  assert.equal(parsed.parts[1].ktx2Buffer.byteLength, 8)
})

test('createHk3dTilesStreamer skips distant low-error external JSONs so nearby bin tiles stream immediately on live CDN', async () => {
  const ktEcef = gameToEcef(636, 10, -692)
  const farEcef = gameToEcef(1050, 10, -692) // ~2.1 km east
  const sampleBin = makeMinimalGlbTriangle([0, 20, 0, 12, 20, 0, 0, 20, 12], [0, 0, 1, 0, 0, 1])

  const tileset11 = {
    asset: { version: '1.1' },
    root: {
      geometricError: 1000,
      boundingVolume: { box: [ktEcef[0], ktEcef[1], ktEcef[2], 3000, 0, 0, 0, 3000, 0, 0, 0, 500] },
      children: [
        {
          geometricError: 4,
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ktEcef[0], ktEcef[1], ktEcef[2], 1],
          boundingVolume: { box: [0, 0, 0, 60, 0, 0, 0, 60, 0, 0, 0, 60] },
          content: { uri: 'Data/KT/near_stadium.bin' }
        },
        {
          geometricError: 10, // SSE at 2100m is ~4.2 <= 13 -> must NOT waste CDN fetches opening this JSON
          transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, farEcef[0], farEcef[1], farEcef[2], 1],
          boundingVolume: { box: [0, 0, 0, 60, 0, 0, 0, 60, 0, 0, 0, 60] },
          content: { uri: 'Data/FAR/distant_l15.json' }
        }
      ]
    }
  }

  const fetched = []
  const mockFetch = async url => {
    fetched.push(url)
    if (url.endsWith('11/tileset.json')) return { ok: true, json: async () => tileset11 }
    if (url.endsWith('.bin')) return { ok: true, arrayBuffer: async () => sampleBin.slice(0) }
    return { ok: true, json: async () => ({ root: { geometricError: 0, boundingVolume: { box: [0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10] } } }) }
  }

  const scene = new THREE.Scene()
  const streamer = createHk3dTilesStreamer(scene, THREE, {
    baseUrl: '/api/hk3d/',
    fetchImpl: mockFetch,
    fullPhotoMode: false
  })
  await streamer.ensureInit()
  streamer.update(636, 28, -692, { night: 0, rain: 0, wet: 0.5 }, 1.0)
  await new Promise(r => setTimeout(r, 20))
  streamer.update(636, 28, -692, { night: 0, rain: 0, wet: 0.5 }, 1.1)
  assert.ok(fetched.some(u => u.endsWith('near_stadium.bin')))
  assert.equal(fetched.some(u => u.endsWith('distant_l15.json')), false)
  streamer.dispose()
})
