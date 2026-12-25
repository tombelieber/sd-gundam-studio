// Weak-network benchmark: Real Rust `dedicated-server` HTTP/3 WebTransport QUIC
// Unreliable Datagrams vs TCP Binary SGF4 WebSocket under configurable packet loss,
// jitter, and RTT — plus live verification of `transport-quic.mjs` 1.5s fallback.
//
// Usage:
//   node scripts/bench-quic-weaknet.mjs --loss 0.02 --jitter-ms 40 --rtt-ms 60 --pilots 50

import { spawn, execFileSync } from 'node:child_process'
import dgram from 'node:dgram'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { QUIC_FALLBACK_TIMEOUT_MS, connectHybridTransport } from '../arena/transport-quic.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '..')

function parseArgs(argv) {
  const opts = { loss: 0.02, jitterMs: 40, rttMs: 60, pilots: 50, durationMs: 3500 }
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--loss' && i + 1 < argv.length) opts.loss = Number(argv[++i])
    else if (a === '--jitter-ms' && i + 1 < argv.length) opts.jitterMs = Number(argv[++i])
    else if (a === '--rtt-ms' && i + 1 < argv.length) opts.rttMs = Number(argv[++i])
    else if (a === '--pilots' && i + 1 < argv.length) opts.pilots = Math.max(1, Number(argv[++i]) | 0)
    else if (a === '--duration-ms' && i + 1 < argv.length) opts.durationMs = Math.max(1000, Number(argv[++i]) | 0)
  }
  return opts
}

function detRand(seed) {
  let s = (seed >>> 0) || 0x13572468
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.round((sorted.length - 1) * p))
  return sorted[idx]
}

async function freeUdpPort() {
  const s = dgram.createSocket('udp4')
  await new Promise(res => s.bind(0, '127.0.0.1', res))
  const port = s.address().port
  s.close()
  return port
}

async function freeTcpPort() {
  const s = net.createServer()
  await new Promise(res => s.listen(0, '127.0.0.1', res))
  const port = s.address().port
  await new Promise(res => s.close(res))
  return port
}

/**
 * Bidirectional UDP impairment proxy (per-packet independent drop + one-way delay/jitter).
 * Preserves true QUIC unreliable datagram semantics (dropped datagram never stalls later frames).
 */
async function createUdpProxy(targetPort, { loss, jitterMs, rttMs }) {
  const rand = detRand(0xabc123)
  const front = dgram.createSocket('udp4')
  const clients = new Map()

  const oneWayDelay = () => Math.max(0, rttMs * 0.5 + (rand() - 0.5) * jitterMs)

  front.on('message', (msg, rinfo) => {
    const key = `${rinfo.address}:${rinfo.port}`
    let back = clients.get(key)
    if (!back) {
      back = dgram.createSocket('udp4')
      back.on('message', reply => {
        if (rand() < loss) return
        const d = oneWayDelay()
        const copy = Buffer.from(reply)
        setTimeout(() => {
          try { front.send(copy, rinfo.port, rinfo.address) } catch {}
        }, d)
      })
      clients.set(key, back)
    }
    if (rand() < loss) return
    const d = oneWayDelay()
    const copy = Buffer.from(msg)
    setTimeout(() => {
      try { back.send(copy, targetPort, '127.0.0.1') } catch {}
    }, d)
  })

  await new Promise(res => front.bind(0, '127.0.0.1', res))
  const port = front.address().port
  return {
    port,
    close() {
      for (const s of clients.values()) { try { s.close() } catch {} }
      clients.clear()
      try { front.close() } catch {}
    }
  }
}

/**
 * Bidirectional TCP impairment proxy modeling real TCP Head-of-Line (HoL) blocking:
 * when a segment drops with probability `loss`, subsequent segments stall behind the
 * simulated TCP retransmission timeout (~1.5x RTT + jitter, min 180ms RFC 6298 floor / 200ms).
 */
async function createTcpHolProxy(targetPort, { loss, jitterMs, rttMs }) {
  const rand = detRand(0xdef456)
  const sockets = new Set()
  const server = net.createServer(client => {
    const upstream = net.connect(targetPort, '127.0.0.1')
    sockets.add(client)
    sockets.add(upstream)
    let upQueueAt = 0
    let downQueueAt = 0

    const forwardOrdered = (dst, data, isDown) => {
      const now = performance.now()
      let delay = Math.max(0, rttMs * 0.5 + (rand() - 0.5) * jitterMs)
      if (isDown && rand() < loss) {
        // TCP HoL retransmit stall blocks all trailing frames behind this segment.
        delay += Math.max(120, rttMs * 2 + jitterMs)
      }
      const base = Math.max(now, isDown ? downQueueAt : upQueueAt)
      const sendAt = base + delay
      if (isDown) downQueueAt = sendAt
      else upQueueAt = sendAt
      const wait = Math.max(0, sendAt - now)
      setTimeout(() => {
        if (!dst.destroyed) dst.write(data)
      }, wait)
    }

    client.on('data', d => forwardOrdered(upstream, d, false))
    upstream.on('data', d => forwardOrdered(client, d, true))
    const cleanup = () => {
      client.destroy()
      upstream.destroy()
      sockets.delete(client)
      sockets.delete(upstream)
    }
    client.on('close', cleanup)
    client.on('error', cleanup)
    upstream.on('close', cleanup)
    upstream.on('error', cleanup)
  })

  await new Promise(res => server.listen(0, '127.0.0.1', res))
  const port = server.address().port
  return {
    port,
    close() {
      for (const s of sockets) s.destroy()
      sockets.clear()
      server.close()
    }
  }
}

async function runWsSwarm(wsUrl, pilots, durationMs) {
  const cmd = new Uint8Array(16)
  cmd[0] = 0xb3
  cmd[1] = 2
  const tasks = []
  for (let p = 0; p < pilots; p++) {
    tasks.push((async () => {
      const ws = new WebSocket(wsUrl)
      ws.binaryType = 'arraybuffer'
      let frames = 0
      let stalls = 0
      let lastRx = null
      const gaps = []
      await new Promise((res, rej) => {
        const t = setTimeout(() => rej(new Error('ws open timeout')), 5000)
        ws.onopen = () => { clearTimeout(t); res() }
        ws.onerror = err => { clearTimeout(t); rej(err) }
      })
      ws.onmessage = () => {
        const now = performance.now()
        frames++
        if (lastRx !== null) {
          const ms = now - lastRx
          gaps.push(ms)
          if (ms > 50) stalls++
        }
        lastRx = now
      }
      const start = performance.now()
      let step = 0
      const timer = setInterval(() => {
        if (ws.readyState !== 1) return
        step++
        cmd[4] = step % 8 === 0 ? 1 : 0
        ws.send(cmd)
      }, 17)
      await new Promise(r => setTimeout(r, Math.max(0, durationMs - (performance.now() - start))))
      clearInterval(timer)
      ws.close()
      return { frames, gaps, stalls }
    })().catch(() => ({ frames: 0, gaps: [], stalls: 0 })))
  }
  const results = await Promise.all(tasks)
  let framesRecv = 0
  let holStallsOver50ms = 0
  let connected = 0
  const allGaps = []
  for (const r of results) {
    if (r.frames > 0) connected++
    framesRecv += r.frames
    holStallsOver50ms += r.stalls
    for (const g of r.gaps) allGaps.push(g)
  }
  allGaps.sort((a, b) => a - b)
  return {
    transport: 'tcp-ws-sgf4',
    pilots,
    connected,
    framesRecv,
    p50GapMs: Number(percentile(allGaps, 0.50).toFixed(2)),
    p95GapMs: Number(percentile(allGaps, 0.95).toFixed(2)),
    p99GapMs: Number(percentile(allGaps, 0.99).toFixed(2)),
    holStallsOver50ms
  }
}

async function runQuicSwarm(binPath, quicUrl, certHex, pilots, durationMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(binPath, ['--bench-quic-swarm', quicUrl, certHex, String(pilots), String(durationMs)], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let out = ''
    let err = ''
    child.stdout.on('data', d => { out += d.toString() })
    child.stderr.on('data', d => { err += d.toString() })
    child.on('exit', code => {
      if (code !== 0) return reject(new Error(`quic swarm exited ${code}: ${err}`))
      const line = out.trim().split('\n').pop()
      try {
        resolve(JSON.parse(line))
      } catch (e) {
        reject(new Error(`invalid quic swarm json: ${line} (${e.message})`))
      }
    })
  })
}

async function verifyFallback(wsPort) {
  let fallbackReason = null
  const t0 = performance.now()
  const conn = await connectHybridTransport({
    quicUrl: 'https://127.0.0.1:1/wt',
    wsUrl: `ws://127.0.0.1:${wsPort}/ws`,
    timeoutMs: QUIC_FALLBACK_TIMEOUT_MS,
    WebTransportImpl: class {
      constructor() { this.ready = new Promise(() => {}) }
      close() {}
    },
    onFallback: r => { fallbackReason = r }
  })
  const elapsedMs = Number((performance.now() - t0).toFixed(1))
  conn.close()
  return { mode: conn.mode, fallbackReason, elapsedMs }
}

async function main() {
  const opts = parseArgs(process.argv)
  const binPath = path.join(repoRoot, 'target', 'release', 'dedicated-server')
  if (!fs.existsSync(binPath)) {
    console.log('[bench-quic-weaknet] Building target/release/dedicated-server...')
    execFileSync('cargo', ['build', '-p', 'dedicated-server', '--release'], { cwd: repoRoot, stdio: 'inherit' })
  }

  const quicPort = await freeUdpPort()
  const wsPort = await freeTcpPort()
  const wpkPath = path.join(repoRoot, 'output', 'hk-victoria-harbour.worldpack')
  const untPath = path.join(repoRoot, 'arena', 'wasm', 'unit_table.bin')
  const serverArgs = ['--quic-port', String(quicPort), '--ws-port', String(wsPort)]
  if (fs.existsSync(wpkPath)) serverArgs.push('--worldpack', wpkPath)
  if (fs.existsSync(untPath)) serverArgs.push('--units', untPath)

  const server = spawn(binPath, serverArgs, { cwd: repoRoot, stdio: ['ignore', 'pipe', 'pipe'] })
  const rl = readline.createInterface({ input: server.stdout })
  const ready = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('dedicated-server ready timeout')), 10000)
    rl.on('line', line => {
      try {
        const msg = JSON.parse(line)
        if (msg.event === 'ready') { clearTimeout(timer); resolve(msg) }
      } catch {}
    })
    server.stderr.on('data', d => process.stderr.write(d))
    server.on('exit', code => { clearTimeout(timer); reject(new Error(`server exited early: ${code}`)) })
  })

  const udpProxy = await createUdpProxy(ready.quicPort, opts)
  const tcpProxy = await createTcpHolProxy(ready.wsPort, opts)

  try {
    console.log(`[bench-quic-weaknet] Server ready (slabs=${ready.slabs}, units=${ready.units}). Running ${opts.pilots} pilots (loss=${(opts.loss * 100).toFixed(1)}%, jitter=${opts.jitterMs}ms, rtt=${opts.rttMs}ms)...`)
    const quic = await runQuicSwarm(binPath, `https://127.0.0.1:${udpProxy.port}/wt`, ready.certSha256, opts.pilots, opts.durationMs)
    const ws = await runWsSwarm(`ws://127.0.0.1:${tcpProxy.port}/ws`, opts.pilots, opts.durationMs)
    const fallback = await verifyFallback(ready.wsPort)

    const summary = { config: opts, quic, ws, fallback }
    console.log(JSON.stringify(summary, null, 2))
    if (quic.connected === 0) throw new Error('QUIC swarm had 0 connected pilots')
    if (ws.connected === 0) throw new Error('WS swarm had 0 connected pilots')
    if (fallback.mode !== 'ws' || fallback.elapsedMs > QUIC_FALLBACK_TIMEOUT_MS + 600) {
      throw new Error(`Fallback check failed: ${JSON.stringify(fallback)}`)
    }
    if (quic.p99GapMs >= ws.p99GapMs && quic.holStallsOver50ms >= ws.holStallsOver50ms) {
      throw new Error(`Expected QUIC to beat TCP WS under loss+jitter (quic p99=${quic.p99GapMs}ms/stalls=${quic.holStallsOver50ms} vs ws p99=${ws.p99GapMs}ms/stalls=${ws.holStallsOver50ms})`)
    }
    console.log('[bench-quic-weaknet] PASS')
  } finally {
    udpProxy.close()
    tcpProxy.close()
    rl.close()
    server.kill('SIGTERM')
  }
}

main().catch(err => {
  console.error('[bench-quic-weaknet] FAIL:', err.message)
  process.exit(1)
})
