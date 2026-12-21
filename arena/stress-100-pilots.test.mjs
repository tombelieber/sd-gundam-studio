import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import { createMatch, join, leave, step } from './sim.mjs'
import { prewarmStaticProps } from './static-props.mjs'
import { prewarmDynamicDestructibles } from './dynamic-destructibles.mjs'
import { prewarmRoadCraters } from './road-craters.mjs'
import { createInterestManager } from './world-interest.mjs'
import { decodeOpenWorldFrame, encodeOpenWorldFrame } from './network-binary-ow.mjs'
import { prepareC2State } from './network-binary.mjs'
import { flightTick } from './network-wire.mjs'
import { effects } from './effects.mjs'
import { applyDamage, firstStructure } from './destruction.mjs'

// Load Studio-coupled runtime modules with esbuild while sharing this test's Three.js instance.
function loadBundled(relUrl) {
  const entry = import.meta.resolve(relUrl)
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        format: 'esm',
        write: false,
        external: ['three'],
        target: 'es2022',
      })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    },
  })
  return import(entry).finally(() => hook.deregister())
}

const { formation } = await loadBundled('./formation.mjs')
const { armamentOptics, setCombat2Frame } = await loadBundled('./armament-optics.mjs')

function stats(samples) {
  const sorted = samples.slice().sort((a, b) => a - b)
  const sum = samples.reduce((a, b) => a + b, 0)
  return {
    avg: Number((sum / samples.length).toFixed(2)),
    p50: Number(sorted[Math.floor(sorted.length * 0.5)].toFixed(2)),
    p95: Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2)),
    max: Number(sorted[sorted.length - 1].toFixed(2)),
  }
}

function makeRigAsset(hasFinish = false) {
  const mkGeo = (triCount) => {
    const vCount = 4
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(new Float32Array(vCount * 3), 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3))
    geo.setAttribute('color', new T.Float32BufferAttribute(new Float32Array(vCount * 3).fill(0.5), 3))
    geo.setAttribute('finish', new T.Float32BufferAttribute(new Float32Array(vCount * 3).fill(0.4), 3))
    geo.setAttribute('cavity', new T.Float32BufferAttribute(new Float32Array(vCount).fill(1), 1))
    geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(new Uint16Array(vCount * 4), 4))
    geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
    const idx = new Uint16Array(triCount * 3)
    for (let i = 0; i < triCount; i++) {
      idx[i * 3] = 0
      idx[i * 3 + 1] = 1
      idx[i * 3 + 2] = 2
    }
    geo.setIndex(new T.BufferAttribute(idx, 1))
    return geo
  }
  const restPose = [0, 1, 2].map(() => ({
    p: new T.Vector3(0, 0, 0),
    q: new T.Quaternion(),
    s: new T.Vector3(1, 1, 1),
  }))
  return {
    links: [['root', -1], ['Set.R', 0], ['Set.L', 0]],
    poses: { bind: restPose, rest: restPose, aim: restPose, fly: restPose },
    motion: {},
    lod: [mkGeo(12), mkGeo(8), mkGeo(4), mkGeo(2)],
    top: 3.22,
    bottom: 0,
    hasFinish,
  }
}

function build100PilotMatch(mode, clustered) {
  const state = createMatch(mode, 0.42, 100)
  for (let i = 0; i < 100; i++) {
    const p = join(state, i, i % 3, `Pilot ${i}`)
    if (clustered) {
      const a = i * 0.6283185
      Object.assign(p, {
        x: -151 + Math.cos(a) * (10 + (i % 6) * 3),
        y: 22 + (i % 5) * 3.5,
        z: 90 + Math.sin(a) * (10 + (i % 6) * 3),
        invuln: 0,
        yaw: a + Math.PI,
      })
    } else {
      Object.assign(p, {
        x: -280 + (i % 10) * 62,
        y: 20 + (i % 4) * 9,
        z: -180 + Math.floor(i / 10) * 40,
        invuln: 0,
        yaw: (i * 0.7) % (Math.PI * 2),
      })
    }
    p.target = (i + 1) % 100
  }
  return state
}

function buildCombatInputs(state, tick) {
  return state.players.map((p, i) => ({
    mx: Math.sin(tick * 0.15 + i) * 0.8,
    mz: Math.cos(tick * 0.12 + i * 0.3) * 0.8,
    yaw: p.yaw + 0.03,
    pitch: Math.sin(tick * 0.07 + i) * 0.25,
    boost: (tick + i) % 15 === 0,
    jump: (tick + i) % 25 === 0,
    fire: (tick + i) % 6 === 0,
    weapon: [2, 4, 5, 6, 7, 8][i % 6],
    guard: (tick + i) % 20 < 4 ? 1 : 0,
    mobilityMode: i % 5 === 0 ? 1 : 0,
    castUlt: tick % 30 === 10 && i % 10 === 0,
    dragoonMode: i % 2,
  }))
}

function assertFinitePlayers(players) {
  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw', 'pitch', 'hp', 'boost', 'ammo']) {
      assert.ok(Number.isFinite(p[k]), `player ${i}.${k} became non-finite: ${p[k]}`)
    }
  }
}

function countSceneObjects(scene) {
  let meshes = 0
  let geometries = 0
  let materials = 0
  const geoSet = new Set()
  const matSet = new Set()
  scene.traverse((obj) => {
    if (obj.isMesh || obj.isPoints || obj.isLine) {
      meshes++
      if (obj.geometry && !geoSet.has(obj.geometry)) {
        geoSet.add(obj.geometry)
        geometries++
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []
      for (const m of mats) {
        if (!matSet.has(m)) {
          matSet.add(m)
          materials++
        }
      }
    }
  })
  return { meshes, geometries, materials }
}

test('100-pilot sim combat stepping stays under 16.6ms tick budget with zero NaNs (spread & clustered)', () => {
  // Mirror main.mjs prewarm order so first-hit spatial indexing does not skew steady-state ticks.
  prewarmStaticProps()
  prewarmDynamicDestructibles()
  prewarmRoadCraters()

  for (const [label, mode, clustered] of [
    ['pvp-spread', 'pvp', false],
    ['pvp-clustered', 'pvp', true],
    ['shared-flight-spread', 'shared-flight', false],
  ]) {
    const state = build100PilotMatch(mode, clustered)
    const hit = firstStructure({ x: -151, y: 17.4, z: 90 }, { x: -151, y: 17.4, z: 143 }, state.damageChunks, 0, state.airspace)
    if (hit) applyDamage(state, hit.id, 40)

    for (let t = 0; t < 20; t++) {
      step(state, buildCombatInputs(state, t), flightTick)
      state.events.length = 0
    }

    const simSamples = []
    let maxPods = 0
    let maxProj = 0
    let maxEvents = 0
    for (let t = 0; t < 60; t++) {
      const inputs = buildCombatInputs(state, 20 + t)
      const t0 = performance.now()
      step(state, inputs, flightTick)
      simSamples.push(performance.now() - t0)
      maxPods = Math.max(maxPods, state.dragoonPods?.length ?? 0)
      maxProj = Math.max(maxProj, state.projectiles?.length ?? 0)
      maxEvents = Math.max(maxEvents, state.events.length)
      assertFinitePlayers(state.players)
      state.events.length = 0
    }

    // Leave/rejoin seat integrity under 100 active seats.
    leave(state, 73)
    assert.equal(state.players[73].vacant, true)
    assert.equal(state.dragoonPods.some(pod => pod.owner === 73), false)
    join(state, 73, 1, 'Pilot 73')
    assert.equal(state.players[73].vacant ?? false, false)

    const s = stats(simSamples)
    console.log(`[stress-sim:${label}]`, { ...s, maxPods, maxProj, maxEvents, damageChunks: state.damageChunks.length })
    assert.ok(s.avg < 16.6, `${label} avg sim tick ${s.avg}ms exceeded 16.6ms`)
    assert.ok(s.p95 < 16.6, `${label} P95 sim tick ${s.p95}ms exceeded 16.6ms`)
  }
})

test('100-pilot prepareC2State + encodeOpenWorldFrame allocate zero Sets and stay bounded', () => {
  for (const [label, mode, clustered] of [
    ['pvp-spread', 'pvp', false],
    ['pvp-clustered', 'pvp', true],
  ]) {
    const state = build100PilotMatch(mode, clustered)
    const mgr = createInterestManager(100)
    const views = Array.from({ length: 100 }, () => mgr.createView())
    const clients = new Array(100).fill(null)

    for (let t = 0; t < 4; t++) {
      step(state, buildCombatInputs(state, t), flightTick)
      mgr.prepare(state)
      for (let i = 0; i < 100; i++) {
        const raw = mgr.buildFrame(views[i], i, state)
        clients[i] = decodeOpenWorldFrame(raw, clients[i]?.damageChunks ?? [], clients[i])
      }
      state.events.length = 0
    }

    const OrigSet = globalThis.Set
    let setAllocs = 0
    globalThis.Set = class TrackedSet extends OrigSet {
      constructor(...args) {
        setAllocs++
        super(...args)
      }
    }

    const encodeSamples = []
    let totalBytes = 0
    let maxBytes = 0
    const ticks = 30
    try {
      for (let t = 0; t < ticks; t++) {
        step(state, buildCombatInputs(state, 10 + t), flightTick)
        const t0 = performance.now()
        mgr.prepare(state)
        const c2Prepared = prepareC2State(state.players)
        assert.ok(c2Prepared && Array.isArray(c2Prepared.c2Players))
        for (let i = 0; i < 100; i++) {
          const buf = mgr.buildFrame(views[i], i, state)
          totalBytes += buf.byteLength
          if (buf.byteLength > maxBytes) maxBytes = buf.byteLength
          if (i % 10 === 0) {
            clients[i] = decodeOpenWorldFrame(buf, clients[i].damageChunks, clients[i])
            assert.equal(clients[i].resync, undefined, `${label} observer ${i} unexpectedly required resync`)
            assert.equal(clients[i].activeCount, 100)
          }
        }
        encodeSamples.push(performance.now() - t0)
        state.events.length = 0
      }

      // Also verify direct encodeOpenWorldFrame path allocates zero Sets.
      const slices = []
      const mask = new Uint8Array(100)
      mask[0] = 1
      const c2Direct = prepareC2State(state.players)
      const directFrame = encodeOpenWorldFrame({
        state,
        seq: 99,
        baseSeq: 98,
        activeCount: 100,
        slices,
        vacated: [],
        distant: [],
        events: [],
        damagePatch: [],
        includedMask: mask,
        c2Prepared: c2Direct,
      })
      assert.ok(directFrame.byteLength >= 26)
    } finally {
      globalThis.Set = OrigSet
    }

    const avgBytes = Math.round(totalBytes / (ticks * 100))
    const kbPerSec = Number(((avgBytes * 60) / 1024).toFixed(1))
    const enc = stats(encodeSamples)
    console.log(`[stress-net:${label}]`, { encode100Ms: enc, avgBytes, maxBytes, kbPerSec, setAllocs })
    assert.equal(setAllocs, 0, `${label} allocated ${setAllocs} Set(s) on the 100-observer binary encode hot path`)
    assert.ok(enc.p95 < 16.6, `${label} P95 100-observer encode ${enc.p95}ms exceeded 16.6ms`)
    assert.ok(maxBytes < 16384, `${label} max packet size ${maxBytes}B exceeded 16 KB`)
  }
})

test('formation rig pool + distantProxies stay bounded under 100 visible FFA pilots across q=0..2', () => {
  const RIG_BUDGET = [12, 18, 24]
  const PROXY_CAP = 100

  for (const [q, expectedBudget] of RIG_BUDGET.entries()) {
    const scene = new T.Scene()
    let sceneAdds = 0
    let sceneRemoves = 0
    const origAdd = scene.add.bind(scene)
    const origRemove = scene.remove.bind(scene)
    scene.add = (...objs) => { sceneAdds += objs.length; return origAdd(...objs) }
    scene.remove = (...objs) => { sceneRemoves += objs.length; return origRemove(...objs) }

    const assets = [makeRigAsset(false), makeRigAsset(false), makeRigAsset(false)]
    const fleet = formation(scene, assets, { coarseMobile: q <= 1 })
    fleet.setQuality(q)
    fleet.prepare()

    const camera = new T.PerspectiveCamera(65, 16 / 9, 0.1, 2000)
    camera.position.set(0, 22, 85)
    camera.lookAt(0, 20, 0)
    camera.updateMatrixWorld()

    // Place all 100 FFA pilots (each on its own team -> 99 enemies + 1 hero) inside the frustum.
    const state = createMatch('pvp', 0.25, 100)
    for (let i = 0; i < 100; i++) {
      const p = join(state, i, i % 3, `Pilot ${i}`)
      const col = (i % 10) - 4.5
      const row = Math.floor(i / 10) - 4.5
      Object.assign(p, { x: col * 5.2, y: 18 + (i % 3) * 1.4, z: row * 5.2, invuln: 0, hp: 450 })
    }
    const me = state.players[0]
    me.target = 1

    const addsAfterPrepare = sceneAdds
    const removesAfterPrepare = sceneRemoves
    fleet.update(state, [], me, 1 / 60, 0.1, camera, false, false, { night: 0, cloud: 0 }, false)
    const addsAfterWarmFrame = sceneAdds
    const removesAfterWarmFrame = sceneRemoves

    // Rotate camera target & pilot distances for 30 frames to test pool churn & bounds.
    for (let f = 1; f <= 30; f++) {
      for (let i = 1; i < 100; i++) {
        state.players[i].z = ((i + f * 7) % 10 - 4.5) * 5.2
      }
      me.target = 1 + (f % 99)
      fleet.update(state, [], me, 1 / 60, 0.1 + f / 60, camera, false, false, { night: 0, cloud: 0 }, false)
    }

    const skinned = []
    let proxyMesh = null
    scene.traverse((obj) => {
      if (obj.isSkinnedMesh) skinned.push(obj)
      if (obj.name === 'Distant pilots') proxyMesh = obj
    })
    const visibleSkinned = skinned.filter(m => m.parent?.visible)

    assert.ok(proxyMesh && proxyMesh.isInstancedMesh, 'Distant pilots InstancedMesh missing')
    assert.ok(proxyMesh.instanceColor, 'Distant pilots instanceColor must be pre-allocated')
    assert.ok(skinned.length <= expectedBudget, `q=${q}: rig pool grew to ${skinned.length} > budget ${expectedBudget}`)
    assert.ok(visibleSkinned.length <= expectedBudget, `q=${q}: visible rigs ${visibleSkinned.length} > budget ${expectedBudget}`)
    assert.equal(proxyMesh.count, 100 - visibleSkinned.length, `q=${q}: overflow pilots must route to proxy InstancedMesh`)
    assert.ok(proxyMesh.count <= PROXY_CAP, `q=${q}: proxy count ${proxyMesh.count} exceeded PROXY_CAP ${PROXY_CAP}`)
    assert.equal(proxyMesh.visible, true)

    const heroRig = fleet.pilot(0)
    if (q <= 1) {
      assert.equal(heroRig.mesh.geometry, assets[0].lod[1], `q=${q} coarseMobile hero should use lod[1]`)
    } else {
      assert.equal(heroRig.mesh.geometry, assets[0].lod[0], 'q=2 desktop hero should use lod[0]')
    }

    // Pilot draw calls = active full rigs + 1 instanced proxy call (+ optional world calls outside formation).
    const pilotDrawCalls = visibleSkinned.length + (proxyMesh.visible ? 1 : 0)
    const warmFrameAdds = addsAfterWarmFrame - addsAfterPrepare
    const steadyAdds = sceneAdds - addsAfterWarmFrame
    const steadyRemoves = sceneRemoves - removesAfterWarmFrame
    console.log(`[stress-formation:q=${q}]`, {
      rigBudget: expectedBudget,
      poolSkinned: skinned.length,
      visibleRigs: visibleSkinned.length,
      proxyCount: proxyMesh.count,
      pilotDrawCalls,
      warmFrameAdds,
      steadyAdds,
      steadyRemoves,
      firstFrameRemoves: removesAfterWarmFrame - removesAfterPrepare,
    })

    fleet.clear()
  }
})

test('VFX pools and Studio volumetric optics stay strictly bounded with zero mesh growth during 100-pilot firing storm', () => {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(65, 16 / 9, 0.1, 2000)
  camera.position.set(0, 24, 90)
  camera.lookAt(0, 18, 0)
  camera.updateMatrixWorld()

  const state = createMatch('pvp', 0.77, 100)
  for (let i = 0; i < 100; i++) {
    const p = join(state, i, i % 3, `Pilot ${i}`)
    Object.assign(p, {
      x: ((i % 10) - 4.5) * 6,
      y: 18 + (i % 4) * 2,
      z: (Math.floor(i / 10) - 4.5) * 6,
      vx: 28,
      vy: 4,
      vz: -18,
      dashing: true,
      shield: i % 2 === 0 ? 1.5 : 0,
      guard: i % 4 === 0 ? 1 : 0,
      mobilityMode: i % 3 === 0 ? 1 : 0,
      overdrive: i % 5 === 0 ? 0.8 : 0,
      weapon: [2, 4, 5, 6, 7, 8][i % 6],
      invuln: 0,
      hp: 450,
    })
  }
  const me = state.players[0]
  me.target = 1

  const optics = armamentOptics(scene, () => null)
  const fx = effects(scene, () => null, optics)
  const baseline = countSceneObjects(scene)

  let peakLocalRibbons = 0
  let peakRemoteRibbons = 0
  let peakWingRibbons = 0
  let peakShields = 0
  let peakNozzles = 0
  let peakTrailSegs = 0
  let peakSprites = 0
  let peakFragmentIndices = 0

  for (let frame = 0; frame < 25; frame++) {
    const stormEvents = []
    for (let i = 0; i < 100; i++) {
      const target = (i + 1 + frame) % 100
      const tgt = state.players[target]
      const mod = (i + frame) % 6
      if (mod === 0) stormEvents.push({ type: 'shot', id: i, target, x: tgt.x, y: tgt.y + 1.6, z: tgt.z, weapon: 5, scoped: true })
      else if (mod === 1) stormEvents.push({ type: 'burst', id: i, target, x: tgt.x, y: tgt.y + 1.6, z: tgt.z, weapon: 4 })
      else if (mod === 2) stormEvents.push({ type: 'missile', id: i, target, x: tgt.x, y: tgt.y + 1.6, z: tgt.z, weapon: 6 })
      else if (mod === 3) stormEvents.push({ type: 'podFire', id: i, target, x: state.players[i].x, y: state.players[i].y + 2.4, z: state.players[i].z, weapon: 6, hand: i % 8 })
      else if (mod === 4) stormEvents.push({ type: 'hit', id: i, target, x: tgt.x, y: tgt.y + 1.6, z: tgt.z, weapon: 8, amount: 120 })
      else stormEvents.push({ type: 'kill', id: i, target, x: tgt.x, y: tgt.y + 1.6, z: tgt.z, weapon: 4, amount: 450 })
    }
    setCombat2Frame(state, stormEvents)
    fx.update(state, stormEvents, me, 1 / 60, frame / 60 + 0.016, camera, false, { night: 0, cloud: 0, rain: 0 }, false)

    let localRibbons = 0
    let remoteRibbons = 0
    let wingRibbons = 0
    scene.traverse((obj) => {
      if (obj.name === 'Colour ribbon' && obj.visible) {
        if (obj.parent?.name === 'Pilot light') localRibbons++
        else if (obj.parent?.name === 'Remote pilot light') remoteRibbons++
        else if (obj.parent?.name === 'Full burst wing light') wingRibbons++
      }
      if (obj.name === 'Vanguard fields') peakShields = Math.max(peakShields, obj.count)
      if (obj.name === 'Backpack nozzles') peakNozzles = Math.max(peakNozzles, obj.count)
      if (obj.name === 'Combat trails') peakTrailSegs = Math.max(peakTrailSegs, obj.geometry.drawRange.count / 6)
      if (obj.name === 'Combat embers') peakSprites = Math.max(peakSprites, obj.geometry.drawRange.count / 6)
      if (obj.name === 'Combat fragments') peakFragmentIndices = Math.max(peakFragmentIndices, obj.geometry.drawRange.count)
    })
    peakLocalRibbons = Math.max(peakLocalRibbons, localRibbons)
    peakRemoteRibbons = Math.max(peakRemoteRibbons, remoteRibbons)
    peakWingRibbons = Math.max(peakWingRibbons, wingRibbons)
  }

  const after = countSceneObjects(scene)
  console.log('[stress-vfx]', {
    baseline,
    after,
    peakLocalRibbons,
    peakRemoteRibbons,
    peakWingRibbons,
    peakShields,
    peakNozzles,
    peakTrailSegs,
    peakSprites,
    peakFragmentIndices,
  })

  assert.deepEqual(after, baseline, '100-pilot firing storm must not allocate new meshes/geometries/materials')
  assert.ok(peakLocalRibbons <= 10, `local ribbons ${peakLocalRibbons} > cap 10`)
  assert.ok(peakRemoteRibbons <= 16, `remote ribbons ${peakRemoteRibbons} > remoteCap 16`)
  assert.ok(peakWingRibbons <= 16, `wing ribbons ${peakWingRibbons} > wingCap 16`)
  assert.ok(peakShields <= 24, `Vanguard fields ${peakShields} > SHIELD_CAP 24`)
  assert.ok(peakNozzles <= 2, `Backpack nozzles ${peakNozzles} > MAX 2`)
  assert.ok(peakTrailSegs <= 5120, `Combat trails ${peakTrailSegs} > capacity 5120`)
  assert.ok(peakSprites <= 768, `Combat embers ${peakSprites} > capacity 768`)
  assert.ok(peakFragmentIndices <= 320 * 12, `Combat fragments indices ${peakFragmentIndices} > 3840`)

  setCombat2Frame(null, null)
  fx.dispose()
})
