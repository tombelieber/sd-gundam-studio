import test from 'node:test'
import assert from 'node:assert/strict'
import { parseHk3dPath, patchB3dmToKtx2Binary, handleHk3dRequest } from './hk3d-proxy.mjs'

function makeFakeB3dm() {
  const gltf = {
    asset: { version: '2.0' },
    textures: [{ sampler: 0, source: 0 }],
    images: [{ bufferView: 0, mimeType: 'image/ktx2' }]
  }
  let jbuf = Buffer.from(JSON.stringify(gltf), 'utf8')
  const pad = (4 - (jbuf.length % 4)) % 4
  if (pad) jbuf = Buffer.concat([jbuf, Buffer.alloc(pad, 0x20)])
  const binChunk = Buffer.from([0x04, 0, 0, 0, 0x42, 0x49, 0x4e, 0x00, 1, 2, 3, 4])
  const glbHdr = Buffer.alloc(20)
  glbHdr.writeUInt32LE(0x46546c67, 0)
  glbHdr.writeUInt32LE(2, 4)
  glbHdr.writeUInt32LE(20 + jbuf.length + binChunk.length, 8)
  glbHdr.writeUInt32LE(jbuf.length, 12)
  glbHdr.writeUInt32LE(0x4e4f534a, 16)
  const glb = Buffer.concat([glbHdr, jbuf, binChunk])
  const b3dmHdr = Buffer.alloc(28)
  b3dmHdr.write('b3dm', 0, 'ascii')
  b3dmHdr.writeUInt32LE(1, 4)
  b3dmHdr.writeUInt32LE(28 + glb.length, 8)
  return Buffer.concat([b3dmHdr, glb])
}

test('parseHk3dPath enforces strict allowlist and blocks traversal', () => {
  assert.equal(parseHk3dPath('/api/hk3d/tileset.json')?.r2Key, 'f2/tileset.json')
  assert.equal(parseHk3dPath('/api/hk3d/11/tileset.json')?.r2Key, 'f2/11/tileset.json')
  const bin = parseHk3dPath('/api/hk3d/11/Data/Tile_+256_+136/Tile_+256_+136_L17_00.bin')
  assert.equal(bin?.upstreamRel, '11/Data/Tile_+256_+136/Tile_+256_+136_L17_00.b3dm')
  assert.equal(parseHk3dPath('/api/hk3d/../secret'), null)
  assert.equal(parseHk3dPath('/api/hk3d/11/Data/foo.html'), null)
  assert.equal(parseHk3dPath('/api/hk3d/11/Data/../../etc/passwd.json'), null)
})

test('patchB3dmToKtx2Binary strips b3dm header and patches KHR_texture_basisu', () => {
  const b3dm = makeFakeB3dm()
  const out = patchB3dmToKtx2Binary(b3dm)
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength)
  assert.equal(dv.getUint32(0, true), 0x46546c67)
  const jlen = dv.getUint32(12, true)
  const g = JSON.parse(new TextDecoder().decode(out.subarray(20, 20 + jlen)))
  assert.ok(g.extensionsUsed.includes('KHR_texture_basisu'))
  assert.equal(g.textures[0].extensions.KHR_texture_basisu.source, 0)
  assert.equal(g.textures[0].source, undefined)
})

test('handleHk3dRequest short-circuits on R2 hit and writes through without leaking key', async () => {
  const store = new Map()
  const waitPromises = []
  const env = {
    CSDI_3D_KEY: 'super-secret-key-do-not-leak',
    HK3D: {
      async get(k) {
        const v = store.get(k)
        return v ? { arrayBuffer: async () => v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) } : null
      },
      async put(k, v) { store.set(k, v) }
    }
  }
  const ctx = { waitUntil: p => waitPromises.push(p) }
  let upstreamCalls = 0
  const fakeFetch = async url => {
    upstreamCalls++
    assert.ok(url.includes('super-secret-key-do-not-leak'))
    return new Response(makeFakeB3dm(), { status: 200 })
  }

  const req = new Request('https://sd-gundam-studio.tomtang3.ai/api/hk3d/11/Data/Tile_+256_+136/Tile_+256_+136_L17_00.bin')
  const res1 = await handleHk3dRequest(req, env, ctx, fakeFetch)
  assert.equal(res1.status, 200)
  assert.equal(res1.headers.get('X-HK3D-Source'), 'origin-fill')
  for (const [, v] of res1.headers) assert.ok(!v.includes('super-secret-key'))
  await Promise.all(waitPromises)
  assert.equal(upstreamCalls, 1)

  const res2 = await handleHk3dRequest(req, env, ctx, fakeFetch)
  assert.equal(res2.status, 200)
  assert.equal(res2.headers.get('X-HK3D-Source'), 'r2')
  assert.equal(upstreamCalls, 1, 'R2 cache hit must not call upstream again')
})
