import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createMatch, join, step } from './sim.mjs'
import { encodeBinaryFrame } from './network-binary.mjs'
import {
  encodeReplayContainer,
  decodeReplayContainer,
  gzipReplayContainer
} from './replay-format.mjs'

async function gunzipBytes(bytes) {
  const ds = new DecompressionStream('gzip')
  const writer = ds.writable.getWriter()
  writer.write(bytes)
  writer.close()
  const reader = ds.readable.getReader()
  const chunks = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out
}

test('server simulation stays well under 96MB V8 heap cap and <=46MB live post-GC', () => {
  const script = `
    import { prewarmDynamicDestructibles } from './arena/dynamic-destructibles.mjs';
    import { prewarmStaticProps } from './arena/static-props.mjs';
    import { prewarmRoadCraters } from './arena/road-craters.mjs';
    import { createMatch, join, step } from './arena/sim.mjs';

    prewarmDynamicDestructibles();
    prewarmStaticProps();
    prewarmRoadCraters();

    const state = createMatch('pvp', 0.42, 16);
    for (let i = 0; i < 6; i++) join(state, i, i % 3, 'Pilot' + i);
    const inputs = Array(16).fill(null);
    inputs[0] = { moveX: 0.4, moveZ: 1, yaw: 0.2, pitch: 0.05, fire: 1, weapon: 2, boost: 1 };
    for (let t = 0; t < 600; t++) {
      step(state, inputs, 1 / 60);
      state.events.length = 0;
    }

    global.gc();
    global.gc();
    const m = process.memoryUsage();
    console.log(JSON.stringify({
      heapUsed: m.heapUsed,
      heapTotal: m.heapTotal,
      arrayBuffers: m.arrayBuffers
    }));
  `
  const raw = execFileSync(
    process.execPath,
    ['--max-old-space-size=96', '--expose-gc', '--input-type=module', '-e', script],
    { encoding: 'utf8', maxBuffer: 1024 * 1024 }
  )
  const lastLine = raw.trim().split('\n').pop()
  const stats = JSON.parse(lastLine)
  const mb = v => (v / (1024 * 1024)).toFixed(1) + 'MB'
  assert.ok(
    stats.heapUsed <= 46 * 1024 * 1024,
    `Expected post-GC heapUsed <= 46MB, got ${mb(stats.heapUsed)} (heapTotal=${mb(stats.heapTotal)})`
  )
  assert.ok(
    stats.arrayBuffers <= 8 * 1024 * 1024,
    `Expected arrayBuffers <= 8MB, got ${mb(stats.arrayBuffers)}`
  )
})

test('gzipReplayContainer produces byte-identical output to encodeReplayContainer', async () => {
  const meta = {
    code: 'ABCD1234',
    mode: 'pvp',
    roomLabel: 'HK-PVP-1',
    durationSec: 12,
    peakHumans: 4,
    totalKills: 3
  }
  const state = createMatch('pvp', 0.42, 16)
  join(state, 0, 0, 'PilotA')
  join(state, 1, 1, 'PilotB')
  const frames = []
  for (let i = 0; i < 6; i++) {
    step(state, Array(16).fill(null), 1 / 60)
    frames.push(encodeBinaryFrame(state, undefined, []))
    state.events.length = 0
  }
  const raw = encodeReplayContainer({ flags: 3, tickHz: 60, meta, frames })
  const gz = await gzipReplayContainer({ flags: 3, tickHz: 60, meta, frames })
  const inflated = await gunzipBytes(gz)
  assert.deepEqual(inflated, raw)

  const decoded = decodeReplayContainer(inflated)
  assert.equal(decoded.flags, 3)
  assert.equal(decoded.tickHz, 60)
  assert.deepEqual(decoded.meta, meta)
  assert.equal(decoded.frames.length, frames.length)
  for (let i = 0; i < frames.length; i++) {
    assert.equal(decoded.frames[i].shared, true)
    assert.equal(decoded.frames[i].pvp, true)
  }
})
