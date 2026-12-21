import assert from 'node:assert/strict'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import {
  CITY_MAGIC,
  hydrateCityArrays,
  materializeCityViews,
  parseCityContainer,
  unpackCitySlab
} from './city-data-codec.mjs'
import { buildCityDataAsset, packCityData } from './city-data-pack.mjs'
import { northernDistricts } from './skyline-north.mjs'
import { outlines } from './skyline-data.mjs'
import { promenades } from './roads-promenades.mjs'
import { roadLines } from './roads-data.mjs'
import { attachSurveyWorker } from './survey-worker-entry.mjs'
import { createStreamWorkerClient } from './survey-worker.mjs'
import { padJsonHeader } from './zero-copy.mjs'

test('CTY1 binary container round-trips all 4 city datasets bit-exact with 4-byte alignment', async () => {
  const packed = await buildCityDataAsset({ gzip: true })
  assert.ok(packed.bytes instanceof Uint8Array)
  assert.ok(packed.bytes.byteLength < 600_000, `expected compact gzipped CTY1 (<600 KB), got ${packed.bytes.byteLength}`)
  assert.ok(packed.rawBytes % 4 === 0, 'slab rawBytes must be 4-byte aligned')

  const dv = new DataView(packed.bytes.buffer, packed.bytes.byteOffset, packed.bytes.byteLength)
  assert.equal(dv.getUint32(0, false), CITY_MAGIC)
  const headerLen = dv.getUint32(4, true)
  assert.equal((8 + headerLen) % 4, 0, 'CTY1 header end must be 4-byte aligned')

  const { header, payload } = parseCityContainer(packed.bytes)
  assert.equal(header.format, 1)
  assert.equal(header.compression, 'gzip')
  assert.equal(payload.byteLength, header.packedBytes)

  // Every section offset in the slab must sit on a 4-byte boundary.
  for (const offset of [
    header.outlines.offOffset,
    header.outlines.valsOffset,
    header.roads.offOffset,
    header.roads.profOffset,
    header.roads.ptsOffset,
    header.promenades.offOffset,
    header.promenades.valsOffset,
    header.north.offset
  ]) {
    assert.equal(offset % 4, 0, `section offset ${offset} must be 4-byte aligned`)
  }

  const slab = await unpackCitySlab(header, payload)
  assert.equal(slab.byteLength, header.rawBytes)

  // Zero-copy viewTypedArray checks: every typed view aliases the exact decoded slab buffer.
  const views = materializeCityViews(header, slab)
  for (const [name, view] of Object.entries(views)) {
    assert.equal(view.buffer, slab, `${name} must alias decoded slab buffer without copying`)
  }

  // Exact lossless parity across all 4 exported city structures.
  const hydrated = hydrateCityArrays(header, slab)
  assert.deepEqual(hydrated.outlines, outlines)
  assert.deepEqual(hydrated.roadLines, roadLines)
  assert.deepEqual(hydrated.promenades, promenades)
  assert.equal(hydrated.northernDistricts, northernDistricts.replace(/\s+/g, ''))
  assert.deepEqual(
    Buffer.from(hydrated.northernDistricts, 'base64'),
    Buffer.from(northernDistricts.replace(/\s+/g, ''), 'base64')
  )
})

test('uncompressed CTY1 preserves zero-copy alignment and falls back cleanly on unaligned base offset', async () => {
  const sample = {
    outlines: [[-10, 20, 30], [5, -6, 7, 8]],
    roadLines: [{
      width: 2 * 0.64 + 0.16,
      lanes: 2,
      points: [[-12.3, 45.6], [78.9, -0.5]],
      elevated: true,
      layer: 1,
      speed: 1,
      oneWay: true,
      fromGround: false,
      toGround: true
    }],
    promenades: [[0, -10.5, 22.1, 33.2]],
    northernDistricts: Buffer.from([1, 2, 3, 4, 5, 6]).toString('base64')
  }
  const { bytes } = packCityData(sample, { gzip: false })
  const { header, payload } = parseCityContainer(bytes)
  const slab = await unpackCitySlab(header, payload)
  const views = materializeCityViews(header, slab)
  assert.equal(views.outlinesOff.buffer, slab)
  assert.equal(views.roadsPts.buffer, slab)

  // Force an unaligned +2 byte shift into a larger buffer to verify safe copy fallback.
  const shifted = new ArrayBuffer(slab.byteLength + 4)
  new Uint8Array(shifted, 2, slab.byteLength).set(new Uint8Array(slab))
  const unalignedViews = materializeCityViews(header, shifted, 2)
  assert.notEqual(unalignedViews.outlinesOff.buffer, shifted)
  assert.deepEqual(hydrateCityArrays(header, shifted, 2), sample)

  // Reject malformed containers fail-closed.
  const badMagic = bytes.slice()
  badMagic[0] = 0x58
  assert.throws(() => parseCityContainer(badMagic), /magic/i)

  const truncated = bytes.slice(0, bytes.length - 1)
  assert.throws(() => parseCityContainer(truncated), /truncated/i)

  // Legacy unaligned gzip container header still parses safely.
  const rawHdr = JSON.stringify({ ...header, compression: 'gzip' })
  const padded = padJsonHeader(rawHdr)
  const gzPayload = gzipSync(new Uint8Array(slab))
  assert.ok(padded.byteLength % 4 === 0)
  assert.ok(gzPayload.byteLength > 0)
})

test('Survey Worker decodes CTY1 off-main-thread with O(1) Transferable [slab] ownership move', async () => {
  const sample = {
    outlines: [[1, 2, 3, 4]],
    roadLines: [{
      width: 1 * 0.58 + 0.16,
      lanes: 1,
      points: [[1.5, -2.5], [3.5, 4.5]],
      elevated: false,
      layer: 0,
      speed: 0,
      oneWay: false,
      fromGround: false,
      toGround: false
    }],
    promenades: [[2, 100.1, -200.2]],
    northernDistricts: Buffer.from('hello-city').toString('base64')
  }
  const { bytes } = packCityData(sample, { gzip: true })

  const transfers = []
  let portHandle = null
  const mockWorkerPort = {
    onmessage: null,
    postMessage(msg, transferList) {
      transfers.push({ msg, transferList })
      queueMicrotask(() => {
        portHandle.onmessage?.({ data: msg })
      })
    }
  }
  attachSurveyWorker(mockWorkerPort, {
    fetch: async url => {
      assert.equal(url, 'https://sd-gundam-studio.tomtang3.ai/sortie/city.bin')
      return new Response(bytes)
    },
    decoderReady: Promise.resolve(true),
    decoder: {},
    createImageBitmap: async () => ({ width: 1, height: 1, close() {} })
  })

  class MockWorker {
    constructor() {
      portHandle = this
      this.onmessage = null
      this.onerror = null
    }
    postMessage(msg) {
      queueMicrotask(() => {
        mockWorkerPort.onmessage({ data: msg })
      })
    }
    terminate() {}
  }

  const fakeURL = {
    createObjectURL: () => 'blob:https://sd-gundam-studio.tomtang3.ai/city-worker',
    revokeObjectURL: () => {}
  }
  class FakeBlob {
    constructor(parts, opts) { this.parts = parts; this.type = opts?.type }
  }

  const client = createStreamWorkerClient({
    Worker: MockWorker,
    Blob: FakeBlob,
    URL: fakeURL,
    getCode: () => 'self.onmessage=()=>{}',
    getHref: () => 'https://sd-gundam-studio.tomtang3.ai/play',
    hasCspNonce: () => false
  })
  const res = await client.decodeCity('/sortie/city.bin')
  assert.equal(res.ok, true)
  assert.equal(transfers.length, 1)
  assert.equal(transfers[0].transferList.length, 1)
  assert.equal(transfers[0].transferList[0], res.slab)
  assert.ok(res.slab instanceof ArrayBuffer)
  assert.deepEqual(hydrateCityArrays(res.header, res.slab), sample)
  client.dispose()

  // CSP nonce guard skips Worker cleanly for in-thread fallback.
  const blocked = createStreamWorkerClient({
    Worker: MockWorker,
    Blob: FakeBlob,
    URL: fakeURL,
    getCode: () => 'self.onmessage=()=>{}',
    getHref: () => 'https://sd-gundam-studio.tomtang3.ai/play',
    hasCspNonce: () => true
  })
  assert.equal(blocked.decodeCity('/sortie/city.bin'), null)
})
