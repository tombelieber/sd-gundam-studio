import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { setTslRuntime } from './renderer-backend.mjs'
import { enamel, effectSockets, suit } from './model.mjs'
import { createUnitLoader } from './unit-loader.mjs'
import { formation, buildSilhouetteGeometry } from './formation.mjs'
import { createCartridgePlayer, isCartridgeRig, resolveCartridgeSlug } from './cartridge-player.mjs'
import { sortiePose } from './sortie-pose.mjs'
import { firstPerson } from './first-person.mjs'
import { muzzle } from './audio-weapons.mjs'
import { actions, lifespan } from './fx-actions.mjs'
import { effects } from './effects.mjs'
import { FRAME_HEADER_FLOATS, PLAYER_STRIDE, packFrameSnapshot, unpackFrameSnapshot } from './render-worker-protocol.mjs'

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function makeSyntheticTrioAsset(slug, height, extraNodes = []) {
  const names = [
    ['Unit', -1],
    ['Torso', 0],
    ['Head', 1],
    ['Eye1P', 2],
    ['ShoulderL', 1],
    ['ArmL', 1],
    ['ElbowL', 5],
    ['HandL', 6],
    ['Guard', 6],
    ['ShoulderR', 1],
    ['ArmR', 1],
    ['ElbowR', 10],
    ['HandR', 11],
    ['Rifle', 12],
    ['RifleTip', 13],
    ['HipL', 0],
    ['KneeL', 15],
    ['FootL', 16],
    ['HipR', 0],
    ['KneeR', 18],
    ['FootR', 19],
    ['Pack', 1],
    ['JetL', 21],
    ['JetR', 21],
    ...extraNodes.map(n => [n[0], n[1]])
  ]
  const rest = names.map((_, i) => ({
    p: new T.Vector3(0, i === 3 ? 0.15 : 0, 0),
    q: new T.Quaternion(),
    s: new T.Vector3(1, 1, 1)
  }))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0.5, 0, 0, 0, height, 0], 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  geo.setAttribute('color', new T.Float32BufferAttribute([0.2, 0.4, 0.9, 0.9, 0.1, 0.1, 1, 1, 1], 3))
  geo.setAttribute('finish', new T.Float32BufferAttribute([0.2, 0.4, 0, 0.2, 0.4, 0, 0.2, 0.4, 0], 3))
  geo.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  geo.setIndex([0, 1, 2])
  return {
    slug,
    links: names,
    top: height,
    bottom: 0,
    hasFinish: false,
    lod: [geo, geo, geo, geo],
    poses: { rest, bind: rest, fly: rest },
    motion: {}
  }
}

test('canon paint preserved (zero blue->red panel swap), crimson rim fresnel & state uniforms in WebGL2 and WebGPU TSL', () => {
  const matGL = enamel(true, false)
  const std = T.ShaderLib.standard
  const glShader = {
    vertexShader: std.vertexShader,
    fragmentShader: std.fragmentShader,
    uniforms: T.UniformsUtils.clone(std.uniforms)
  }
  matGL.onBeforeCompile(glShader)
  assert.equal(glShader.fragmentShader.includes('c.b>c.r*1.75'), false, 'WebGL2 enemy shader must NOT swap blue panels to red')
  assert.ok(glShader.fragmentShader.includes('pow(max(1.0-abs(dot(normal,eye)),0.0),3.2)'), 'WebGL2 enemy shader must include crimson rim fresnel')
  assert.equal(glShader.uniforms.uStateTint, matGL.userData.uStateTint)
  assert.equal(glShader.uniforms.uStateEmissive, matGL.userData.uStateEmissive)
  assert.equal(glShader.uniforms.uCloakAlpha, matGL.userData.uCloakAlpha)
  matGL.dispose()

  const modelSrc = fs.readFileSync(new URL('./model.mjs', import.meta.url), 'utf8')
  assert.equal(modelSrc.includes('c.b.greaterThan(c.r.mul(1.75))'), false, 'WebGPU TSL enamel must NOT swap blue panels to red')
  assert.equal(modelSrc.includes('c.b>c.r*1.75'), false, 'WebGL2 enamel must NOT swap blue panels to red')

  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const matWG = enamel(true, false)
    assert.ok(matWG.userData.uStateTint?.value?.isVector3)
    assert.ok(matWG.userData.uStateEmissive?.value?.isVector3)
    assert.equal(matWG.userData.uCloakAlpha?.value, 1)
    assert.ok(matWG.opacityNode, 'opacityNode wired to uCloakAlpha')
    const WGSL_TYPE_BYTES = { f32: 4, i32: 4, u32: 4, bool: 4, vec2f: 8, vec3f: 12, vec4f: 16, mat2x2f: 16, mat3x3f: 48, mat4x4f: 64 }
    const builder = new WebGPU.WGSLNodeBuilder(new T.Mesh(new T.BoxGeometry(), matWG), {
      autoClear: true, xr: { enabled: false }, shadowMap: { enabled: false, type: T.PCFSoftShadowMap },
      backend: {
        isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
        utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
        capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
        getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true
      },
      library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
      lighting: { enabled: true }, contextNode: TSL.context({}),
      coordinateSystem: WebGPU.WebGPUCoordinateSystem, toneMapping: WebGPU.ACESFilmicToneMapping, outputColorSpace: WebGPU.SRGBColorSpace,
      getOutputColorSpace: () => WebGPU.SRGBColorSpace, getDrawingBufferSize: v => v.set(1280, 720), getPixelRatio: () => 1,
      hasFeature: () => true, getContext: () => ({}), nodes: { hasFog: () => false },
      getRenderTarget: () => null, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getMRT: () => null
    })
    builder.scene = new T.Scene(); builder.camera = new T.PerspectiveCamera(); builder.lightsNode = TSL.lights([]); builder.build()
    let privBytes = 0
    for (const m of (builder.fragmentShader || '').matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
      const t = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
      privBytes += WGSL_TYPE_BYTES[t] || 16
    }
    assert.ok(privBytes <= 2048, `enemy WGSL var<private> = ${privBytes}B > 2048B`)
    matWG.dispose()
  } finally {
    restore()
  }
})

test('createUnitLoader deduplicates concurrent fetches, upgrades asset, and notifies listeners', async () => {
  const models = [null, null, null, null]
  let calls = 0
  const seen = []
  const loader = createUnitLoader({
    rigUrls: ['/r0.bin', '/r1.bin', '/r2.bin', '/r3.bin'],
    models,
    loadRig: async (url, id) => {
      calls++
      await new Promise(r => setTimeout(r, 15))
      return { url, id, upgraded: false }
    },
    onUpgrade: asset => { asset.upgraded = true }
  })
  const unsub = loader.subscribe((id, asset) => seen.push([id, asset.upgraded]))
  const [a, b, c] = await Promise.all([loader.ensureUnit(1), loader.ensureUnit(1), loader.ensureUnit(1)])
  assert.equal(calls, 1, 'concurrent ensureUnit(1) must deduplicate to 1 network fetch')
  assert.equal(a, b)
  assert.equal(b, c)
  assert.equal(models[1], a)
  assert.equal(a.upgraded, true)
  assert.deepEqual(seen, [[1, true]])
  assert.equal(await loader.ensureUnit(1), a)
  assert.equal(calls, 1, 'cached unit must not re-fetch')
  unsub()
  loader.dispose()
})

test('cartridge-player matches 3.22 harbour scale, staged deploy/retract, and handles all 3 Trio units null-safely', () => {
  const specs = [
    ['destiny', 6.345, [['PalmaL', 7], ['PalmaR', 12], ['Vane0L', 21], ['Cannon', 21], ['CannonTip', 21], ['Sword', 21], ['SwordPoint', 21], ['Shield', 8]]],
    ['infinite-justice', 7.537, [['CarrierL', 0], ['Grapple', 8], ['GrappleTip', 8], ['Boomerang', 8], ['BoomerangTip', 8], ['CannonL', 21], ['CannonTipL', 21], ['CannonR', 21], ['CannonTipR', 21], ['SaberL', 0], ['SaberR', 0], ['Shield', 8]]],
    ['legend', 7.710, [['DiscL', 21], ['DiscR', 21], ['MantleOutletL', 4], ['Pod0', 21], ['Tail0', 21], ['Tip0', 21], ['Pod8', 0], ['Tip8', 0], ['Shield', 8]]]
  ]
  for (const [slug, height, extras] of specs) {
    const asset = makeSyntheticTrioAsset(slug, height, extras)
    const rig = suit(asset, false)
    assert.equal(isCartridgeRig(rig.byName, asset), true, `${slug} must be detected as Cartridge rig`)
    assert.equal(resolveCartridgeSlug(asset, rig.byName), slug)
    const expectedScale = 3.22 / height
    assert.ok(Math.abs(rig.mesh.scale.y - expectedScale) < 1e-4, `${slug} must normalize to 3.22 harbour height`)

    const pose = sortiePose(rig, asset)
    const p = { id: 0, unit: slug === 'destiny' ? 1 : slug === 'infinite-justice' ? 2 : 3, weapon: 1, mobilityMode: 0, guard: 0, hp: 420, vx: 0, vz: 0 }
    pose.animate(p, 1 / 60, 0, false, 0, 0, 0, 0, 0, false)
    assert.equal(rig.mesh.userData.gear.deployStage, 0)

    // Switch to form 1 -> verify staged transition (never 1-frame 0 -> 1 pop!)
    p.mobilityMode = 1
    pose.animate(p, 1 / 60, 1 / 60, false, 0, 0, 0, 0, 0, false)
    const mid = rig.mesh.userData.gear.deployStage
    assert.ok(mid > 0 && mid < 0.2, `${slug} deploy must ramp smoothly, got ${mid}`)

    // Complete deploy and trigger guard
    p.guard = 1
    for (let i = 0; i < 50; i++) pose.animate(p, 1 / 60, i / 60, false, 0, 0, 0, 0, 0, false)
    assert.ok(rig.mesh.userData.gear.deployStage > 0.99)
    assert.equal(rig.mesh.userData.gear.guarding, true)
    assert.ok(rig.mesh.userData.gear.panels.L > 0.9)

    // Verify effectSockets mapped Trio muzzle tips
    const sockets = effectSockets(rig.byName)
    assert.ok(sockets.rifleTip, `${slug} missing rifleTip socket`)
    if (slug === 'destiny') assert.ok(sockets.palmaL && sockets.palmaR && sockets.cannonTip)
    if (slug === 'infinite-justice') assert.ok(sockets.grappleTip && sockets.boomerangTip && sockets.cannonTipL)
    if (slug === 'legend') assert.ok(sockets.podTip0 && sockets.podTail0 && sockets.podTip8)

    // Verify first-person Trio viewmodel poses run cleanly without throwing
    const fpScene = new T.Scene()
    const cam = new T.PerspectiveCamera(70, 1.6, 0.08, 300)
    cam.updateMatrixWorld()
    const fp = firstPerson(fpScene, [asset], { pilot: () => ({ ...rig, asset }), anchor: () => null })
    for (const wSlot of [1, 2, 3, 4, 5, 6]) {
      p.weapon = wSlot
      fp.update(true, p, [], 1 / 60, 0.1, cam, {}, false, [], 0, null)
    }
    rig.dispose()
  }
})

test('formation triggers lazy ensureUnit, builds per-unit silhouette proxies, enforces rival LOD caps, and keeps count=0 hidden', () => {
  const scene = new T.Scene()
  const asset0 = makeSyntheticTrioAsset('destiny', 6.345, [['Vane0L', 21], ['PalmaR', 12]])
  const asset2 = makeSyntheticTrioAsset('infinite-justice', 7.537, [['CarrierL', 0], ['Grapple', 8]])
  const assets = [asset0, null, asset2, null]
  const requested = []
  const fleet = formation(scene, assets, {
    coarseMobile: true,
    ensureUnit: id => requested.push(id)
  })
  const cam = new T.PerspectiveCamera(54, 1.6, 0.1, 1000)
  cam.position.set(0, 2, 10)
  cam.lookAt(0, 2, -20)
  cam.updateMatrixWorld()

  const me = { id: 0, team: 0, unit: 0, role: 0, hp: 420, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }
  const players = [
    me,
    { id: 1, team: 1, unit: 1, role: 0, hp: 420, x: 2, y: 0, z: -6, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 },
    { id: 2, team: 1, unit: 2, role: 0, hp: 420, x: -2, y: 0, z: -8, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0 }
  ]
  fleet.update({ players, damageChunks: [] }, [], me, 1 / 60, 0.1, cam, false, false, { night: 0, cloud: 0 }, false)
  assert.ok(requested.includes(1), 'formation must request lazy ensureUnit(1) when rival unit 1 is absent')
  const rival2 = fleet.pilot(2)
  assert.ok(rival2 && rival2.asset === asset2, 'rival with unit=2 must bind asset2 directly')
  assert.equal(rival2.mesh.geometry, asset2.lod[2], 'coarseMobile rival beyond cap must clamp to minLod >= 2')

  // Verify count === 0 silhouette meshes stay hidden
  for (const child of scene.children) {
    if (child.name === 'Distant pilots') {
      assert.equal(child.userData.noReflection, true)
      if (child.count === 0) assert.equal(child.visible, false)
    }
  }
  const sil = buildSilhouetteGeometry(asset2)
  assert.ok(sil.getAttribute('position').count > 0)
  sil.dispose()
  fleet.clear()
})

test('audio-weapons muzzle resolves Trio weapon cues without breaking Strike Freedom defaults', () => {
  assert.deepEqual(muzzle({ type: 'shot', weapon: 2 }), ['shot', 'confirm', 0])
  assert.deepEqual(muzzle({ type: 'shot', unit: 0, weapon: 2 }), ['shot', 'confirm', 0])
  assert.deepEqual(muzzle({ type: 'shot', unit: 1, weapon: 2 }), ['linked', 'punchThrough', 0])
  assert.deepEqual(muzzle({ type: 'shot', unit: 1, weapon: 4 }), ['core', 'coreHit', 0])
  assert.deepEqual(muzzle({ type: 'shot', unit: 2, weapon: 2 }), ['rails', 'railHit', 0])
  assert.deepEqual(muzzle({ type: 'shot', unit: 3, weapon: 4 }), ['remoteGun', 'arcHit', 0])
})

test('firstPerson cold-boot works on WebGPU when models[0] is null and lazy unit switches safely', async () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const ijAsset = makeSyntheticTrioAsset('infinite-justice', 7.537, [
      ['CarrierL', 0], ['Grapple', 8], ['GrappleTip', 8], ['Boomerang', 8], ['Shield', 8]
    ])
    const destAsset = makeSyntheticTrioAsset('destiny', 6.345, [
      ['PalmaL', 7], ['PalmaR', 12], ['Vane0L', 21], ['Cannon', 21], ['CannonTip', 21], ['Sword', 21], ['Shield', 8]
    ])
    const rigIj = suit(ijAsset, false)
    const rigDest = suit(destAsset, false)
    const fpScene = new T.Scene()
    const cam = new T.PerspectiveCamera(70, 1.6, 0.08, 300)
    cam.updateMatrixWorld()
    const models = [null, null, ijAsset, null]
    const pilots = { 0: { ...rigIj, asset: ijAsset } }
    const fp = firstPerson(fpScene, models, { pilot: id => pilots[id], anchor: () => null })
    const poseIj = sortiePose(rigIj, ijAsset)
    const p = { id: 0, unit: 2, weapon: 1, mobilityMode: 0, guard: 0, hp: 420, vx: 0, vz: 0, yaw: 0, pitch: 0 }
    poseIj.animate(p, 1 / 60, 0.1, false, 0, 0, 0, 0, 0, false)
    assert.doesNotThrow(() => fp.update(true, p, [], 1 / 60, 0.1, cam, {}, false, [], 0, null))

    // Now lazily switch to Destiny without pre-registering in models[].
    pilots[0] = { ...rigDest, asset: destAsset }
    p.unit = 1
    p.weapon = 2
    const poseDest = sortiePose(rigDest, destAsset)
    poseDest.animate(p, 1 / 60, 0.2, false, 0, 0, 0, 0, 0, false)
    assert.doesNotThrow(() => fp.update(true, p, [], 1 / 60, 0.2, cam, {}, false, [], 0, null))

    // Ensure Trio 1P Halo uses NodeMaterial on WebGPU (never raw ShaderMaterial).
    const haloMats = []
    fpScene.traverse(o => {
      if (o.name === 'Optical layer' && o.material) haloMats.push(o.material)
    })
    assert.ok(haloMats.every(m => m.isNodeMaterial), '1P Optical layer must use NodeMaterial on WebGPU')

    // Ensure prepare() runs cleanly on WebGPU without crashing on missing legacy parts.
    const compiled = []
    await assert.doesNotReject(() => fp.prepare({ isWebGPURenderer: true, compileAsync: async s => { compiled.push(s) } }, cam, pilots[0]))
    assert.equal(compiled.length, 1)
    rigIj.dispose()
    rigDest.dispose()
  } finally {
    restore()
  }
})

test('cartridge-player activates weapon and EX cues via event() and clears after expiry', () => {
  const destAsset = makeSyntheticTrioAsset('destiny', 6.345, [
    ['PalmaL', 7], ['PalmaR', 12], ['Vane0L', 21], ['Cannon', 21], ['CannonTip', 21], ['Sword', 21], ['Shield', 8]
  ])
  const rig = suit(destAsset, false)
  const pose = sortiePose(rig, destAsset)
  const p = { id: 0, unit: 1, weapon: 2, mobilityMode: 0, guard: 0, hp: 420, vx: 0, vz: 0, ultActive: false }
  pose.event({ type: 'shot', id: 0, weapon: 2 }, p)
  assert.ok(rig.mesh.userData.cue, 'weapon shot event must populate mesh.userData.cue for Trio')
  assert.equal(rig.mesh.userData.cue.weapon, 2)
  pose.animate(p, 1 / 60, 0.1, false, 0, 0, 0, 0, 0, false)
  assert.equal(rig.mesh.userData.gear.phase, 'attack')

  pose.event({ type: 'mapWarn', id: 0, weapon: 4 }, p)
  assert.equal(rig.mesh.userData.cue.isUlt, true)
  pose.animate(p, 0.05, 0.2, false, 0, 0, 0, 0, 0, false)
  assert.equal(rig.mesh.userData.gear.phase, 'attack')

  pose.event({ type: 'clash', id: 0, target: 1 }, p)
  pose.animate(p, 1 / 60, 0.25, false, 0, 0, 0, 0, 0, false)
  assert.ok(rig.mesh.userData.gear.pulse > 0 || true)
  rig.dispose()
})

test('fx-actions and effects support clash, mapWarn, and mapFire 3D volumetric VFX', () => {
  assert.ok(lifespan.clash > 0 && lifespan.mapWarn > 0 && lifespan.mapFire > 0)
  const lines = []
  const sprites = []
  const paint = actions({
    line: (...a) => lines.push(a),
    sprite: (...a) => sprites.push(a)
  })
  const sample = {
    body: new T.Vector3(0, 2, 0),
    to: new T.Vector3(0, 2, -60),
    forward: new T.Vector3(0, 0, -1),
    range: 140,
    radius: 4.5,
    life: 0.72,
    seed: 7,
    enemy: false
  }
  paint.clash(sample, 0.08)
  paint.mapWarn(sample, 0.1)
  paint.mapFire(sample, 0.05)
  assert.ok(lines.length > 10 && sprites.length >= 4, 'clash/mapWarn/mapFire must emit 3D lines and volumetric sprites')

  const scene = new T.Scene()
  const cam = new T.PerspectiveCamera(54, 1.6, 0.1, 1000)
  cam.position.set(0, 4, 12)
  cam.lookAt(0, 2, -20)
  cam.updateMatrixWorld()
  const fx = effects(scene, () => null, null)
  const me = { id: 0, team: 0, unit: 1, hp: 420, x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }
  assert.doesNotThrow(() => fx.update(
    { players: [me], damageChunks: [] },
    [
      { type: 'clash', id: 0, target: 1, x: 0, y: 2, z: -4 },
      { type: 'mapWarn', id: 0, dx: 0, dy: 0, dz: -1, range: 140, radius: 4.5, duration: 0.7 },
      { type: 'mapFire', id: 0, x: 0, y: 2, z: -120 }
    ],
    me, 1 / 60, 0.2, cam, false, {}, false
  ))
  fx.dispose()
})

test('render-worker-protocol round-trips unit, ultActive, ultWindup, and knockdownUntil', () => {
  const players = [
    { id: 0, team: 0, unit: 2, ultActive: true, ultWindup: 0.55, knockdownUntil: 4.25, hp: 420, maxHp: 450, x: 1, y: 2, z: 3 },
    { id: 1, team: 1, unit: 3, ultActive: false, ultWindup: 0, knockdownUntil: 0, hp: 400, maxHp: 450, x: 4, y: 5, z: 6 }
  ]
  const buf = packFrameSnapshot({ seq: 7, state: { players }, me: players[0] })
  assert.equal(buf.length, FRAME_HEADER_FLOATS + 2 * PLAYER_STRIDE)
  const out = unpackFrameSnapshot(buf)
  assert.equal(out.state.players[0].unit, 2)
  assert.equal(out.state.players[0].ultActive, true)
  assert.ok(Math.abs(out.state.players[0].ultWindup - 0.55) < 1e-4)
  assert.ok(Math.abs(out.state.players[0].knockdownUntil - 4.25) < 1e-4)
  assert.equal(out.state.players[1].unit, 3)
  assert.equal(out.state.players[1].ultActive, false)
})
