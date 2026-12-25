import assert from 'node:assert/strict'
import fs from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { buildSync } from 'esbuild'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { setTslRuntime } from './renderer-backend.mjs'
import { copyBlendProps, lightRig } from './armament-optics-material.mjs'
import { edgeOptics } from './armament-optics-trim.mjs'
import { coatLights } from './armament-optics-coat.mjs'
import { enamel, suit } from './model.mjs'
import { markPanels } from './panel-paint.mjs'
import { batchedPalette, palette } from '../stage/effects.js'

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function loadBundled(relPath) {
  const entry = import.meta.resolve(relPath)
  const hook = registerHooks({
    load(url, context, next) {
      if (url !== entry) return next(url, context)
      const result = buildSync({
        entryPoints: [fileURLToPath(entry)],
        bundle: true,
        format: 'esm',
        write: false,
        external: ['three', 'three/webgpu', 'three/tsl', 'three/addons/*'],
        target: 'es2022'
      })
      return { shortCircuit: true, format: 'module', source: result.outputFiles[0].text }
    }
  })
  return import(entry).finally(() => hook.deregister())
}

const { radiators, radiatorBatch } = await loadBundled('../photons.js')
const { armamentOptics } = await loadBundled('./armament-optics.mjs')
const { air } = await loadBundled('../wing/flow.js')
const { makePrism } = await loadBundled('../wing/choreography.js')
const { spectrum } = await loadBundled('../stage/spectrum.js')
const { calligraphy } = await loadBundled('../stage/spectrum-pen.js')
const { pen } = await loadBundled('../stage/pulse-trails.js')

function withWebGPU(fn) {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    return fn()
  } finally {
    restore()
  }
}

function assertNodeGraphOnly(root, label) {
  let count = 0
  root.traverse(obj => {
    if (!obj.material) return
    count++
    assert.equal(obj.material.isShaderMaterial, undefined, `${label}: ${obj.name || obj.type} must not use raw ShaderMaterial`)
    assert.equal(obj.material.isRawShaderMaterial, undefined, `${label}: ${obj.name || obj.type} must not use RawShaderMaterial`)
    const isBuiltinBasic = obj.material.isLineBasicMaterial || obj.material.isMeshBasicMaterial
    assert.ok(obj.material.isNodeMaterial === true || isBuiltinBasic, `${label}: ${obj.name || obj.type} must use TSL NodeMaterial or WebGPU-native built-in`)
  })
  assert.ok(count > 0, `${label}: expected at least one mesh material`)
}

test('copyBlendProps remaps ConstantAlphaFactor/OneMinusConstantAlphaFactor off dead WebGPU ConstantColorFactor and keeps blendAlpha synced', () => {
  withWebGPU(() => {
    for (const factor of [T.ConstantAlphaFactor, 213, T.OneMinusConstantAlphaFactor, 214]) {
      const expectedFactor = (factor === T.ConstantAlphaFactor || factor === 213)
        ? WebGPU.OneFactor
        : WebGPU.OneMinusSrcAlphaFactor
      const src = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        blendSrcAlpha: factor,
        blendDstAlpha: T.OneMinusSrcAlphaFactor,
        blendAlpha: 0.5
      })
      const dst = new WebGPU.NodeMaterial()
      copyBlendProps(src, dst)
      assert.equal(dst.blendSrcAlpha, expectedFactor)
      assert.ok(dst.blendColor?.isColor, 'blendColor must be a Color instance')
      assert.equal(dst.blendColor.r, 0.5)
      assert.equal(dst.blendColor.g, 0.5)
      assert.equal(dst.blendColor.b, 0.5)
      assert.equal(dst.blendAlpha, 0.5)
      assert.equal(dst.toneMapped, false)

      // Mutating blendAlpha must keep blendColor synced in lockstep.
      dst.blendAlpha = 0.72
      assert.equal(dst.blendColor.r, 0.72)
      assert.equal(dst.blendColor.g, 0.72)
      assert.equal(dst.blendColor.b, 0.72)
      assert.equal(dst.blendAlpha, 0.72)
    }

    // Missing/non-finite blendAlpha falls back to 1 (never black 0,0,0).
    const dstDefault = new WebGPU.NodeMaterial()
    copyBlendProps({ blending: T.CustomBlending, blendSrcAlpha: T.ConstantAlphaFactor, blendAlpha: NaN }, dstDefault)
    assert.equal(dstDefault.blendColor.r, 1)
    assert.equal(dstDefault.blendColor.g, 1)
    assert.equal(dstDefault.blendColor.b, 1)
  })
})

test('photons.js radiatorBatch and radiators share full Studio WOL shader, set blendColor(0.5,0.5,0.5), and sync _wgInstStorage on sample()', () => {
  const photonsSrc = fs.readFileSync(new URL('../photons.js', import.meta.url), 'utf8')
  // Verify exact Studio Wings of Light shader layers live inside the shared TSL port.
  for (const token of [
    'buildRadiatorSheetFragment',
    '0.473,0.205,0.172', // nucleus
    '0.463,0.783,0.953', // cyan edge lift
    '0.704',             // edge lift factor
    '0.398,0.584,0.657', // vapour
    '0.536,0.661,0.807', // edge/tip
    '0.098,0.187,0.221', // feather
    '0.845,0.968,1',     // glint
    '0.215,0.187,0.207', // vein
    '0.092,0.223,0.321', // spark
    '0.027,0.383,0.62',  // glimmer low
    '0.207,0.087,0.458', // glimmer high
    '0.39,0.716,1',      // crest strand
    '0.055,0.056,0.32',  // spread wash
    '0.075,0.277,0.485', // vapour energy
    '0.167,0.256,0.387', // glint energy
    '1.128',             // opacity power scale
    '0.991',             // alpha clamp
    '0.948',             // opacity clamp
    '0.684',             // fieldMask weight
    '0.386',             // feather opacity weight
    '7.43',              // sin(tt + 7.43*t)
    '0.65',              // paper energy attenuation
    '1.417',             // secondary ray endpoint
    '0.518',             // secondary ray start
    '0.084',             // secondary ray start y
    '0.437',             // secondary ray end y
    '0.683',             // thin ray start x
    '1.443',             // thin ray end x
    '0.394',             // thin ray end y
  ]) {
    assert.ok(photonsSrc.includes(token), `photons.js shared TSL WOL shader missing constant ${token}`)
  }

  // Also verify WebGPU never relies on dead material.onBeforeRender inside photons.js or armament-optics-material.mjs.
  assert.equal(/\.\s*onBeforeRender\s*=/.test(photonsSrc), false, 'photons.js must not assign dead material.onBeforeRender')
  const opticsMatSrc = fs.readFileSync(new URL('./armament-optics-material.mjs', import.meta.url), 'utf8')
  assert.equal(/\b(?:mat|ptsMat)\.onBeforeRender\s*=/.test(opticsMatSrc), false, 'armament-optics-material.mjs must not assign dead material.onBeforeRender')

  withWebGPU(() => {
    const wings = []
    const nodes = {}
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const name = 'Veil' + i + (side > 0 ? '.L' : '.R')
        const veil = new T.Group()
        veil.name = name
        veil.scale.setScalar(1)
        veil.updateMatrixWorld(true)
        nodes[name] = veil
        wings.push({ name, node: veil, veil, i, side })
      }
    }

    const cam = new T.PerspectiveCamera(45, 16 / 9, 0.1, 100)
    const batch = radiatorBatch(wings, cam, { includeParticles: true })
    const sheetMesh = batch.meshes[0]
    const keelMesh = batch.meshes[1]
    assert.equal(sheetMesh.material.isNodeMaterial, true)
    assert.equal(sheetMesh.material.blendSrcAlpha, WebGPU.OneFactor)
    assert.equal(sheetMesh.material.blendColor.r, 0.5)
    assert.equal(sheetMesh.material.blendColor.g, 0.5)
    assert.equal(sheetMesh.material.blendColor.b, 0.5)
    assert.equal(sheetMesh.material.blendAlpha, 0.5)
    sheetMesh.material.blendAlpha = 0.65
    assert.equal(sheetMesh.material.blendColor.r, 0.65)
    sheetMesh.material.blendAlpha = 0.5

    // Mock _wgInstStorage attributes and verify sample() uploads active range ONLY to
    // _wgInstStorage (skipping duplicate instanceMatrix upload on WebGPU).
    const makeStorageMock = () => ({
      needsUpdate: false,
      updateRanges: [],
      clearUpdateRanges() { this.updateRanges.length = 0 },
      addUpdateRange(start, count) { this.updateRanges.push({ start, count }) },
    })
    sheetMesh.userData._wgInstStorage = makeStorageMock()
    keelMesh.userData._wgInstStorage = makeStorageMock()
    const sheetMatVerBefore = sheetMesh.instanceMatrix.version
    const keelMatVerBefore = keelMesh.instanceMatrix.version
    const avg = batch.sample(1.25, nodes, 0.4, true, false)
    assert.ok(avg > 0.99)
    assert.equal(sheetMesh.userData._wgInstStorage.needsUpdate, true)
    assert.equal(keelMesh.userData._wgInstStorage.needsUpdate, true)
    assert.deepEqual(sheetMesh.userData._wgInstStorage.updateRanges, [{ start: 0, count: 8 * 16 }])
    assert.deepEqual(keelMesh.userData._wgInstStorage.updateRanges, [{ start: 0, count: 8 * 16 }])
    assert.equal(sheetMesh.instanceMatrix.version, sheetMatVerBefore, 'WebGPU must skip duplicate sheetMesh.instanceMatrix upload')
    assert.equal(keelMesh.instanceMatrix.version, keelMatVerBefore, 'WebGPU must skip duplicate keelMesh.instanceMatrix upload')
    assert.equal(sheetMesh.count, 8)
    assert.equal(keelMesh.count, 8)

    // Verify Stardust & Fragments _wgBeforeRender hooks are wired (not dead material.onBeforeRender).
    const dustMesh = batch.meshes[2]
    const fragMesh = batch.meshes[3]
    assert.equal(typeof dustMesh.material.userData._wgBeforeRender, 'function')
    assert.equal(typeof fragMesh.material.userData._wgBeforeRender, 'function')
    assert.equal(dustMesh.material.isNodeMaterial, true)
    assert.equal(fragMesh.material.isNodeMaterial, true)

    // Single-wing radiators() path must also set blendColor(0.5,0.5,0.5) and build 4 TSL NodeMaterials cleanly.
    const singleCam = new T.PerspectiveCamera(45, 16 / 9, 0.1, 100)
    const singleWings = wings.map(w => ({ ...w, veil: new T.Group() }))
    for (const w of singleWings) w.veil.scale.setScalar(1)
    const single = radiators(singleWings, singleCam)
    const sAvg = single.sample(0.8, 1, 0.3, true)
    assert.ok(sAvg > 0.99)
    for (const w of singleWings) {
      assert.equal(w.effects.length, 4)
      for (const eff of w.effects) {
        assert.equal(eff.material.isNodeMaterial, true)
        assert.ok(eff.material.fragmentNode, `${eff.name} must have fragmentNode`)
        assert.ok(eff.material.vertexNode, `${eff.name} must have vertexNode`)
      }
      const sm = w.effects[0].material
      assert.equal(sm.blendSrcAlpha, WebGPU.OneFactor)
      assert.equal(sm.blendColor.r, 0.5)
      assert.equal(sm.blendColor.g, 0.5)
      assert.equal(sm.blendColor.b, 0.5)
      assert.equal(sm.blendAlpha, 0.5)
    }
  })
})

test('edgeOptics, batchedPalette, palette, stage/*, wing/*, and armamentOptics run on WebGPU with zero raw ShaderMaterials', () => {
  withWebGPU(() => {
    const cam = new T.PerspectiveCamera(45, 16 / 9, 0.1, 500)
    cam.position.set(0, 5, 15)
    cam.updateMatrixWorld(true)

    // 1. edgeOptics + batchedPalette
    const edgeScene = new T.Scene()
    const edges = edgeOptics(edgeScene)
    assertNodeGraphOnly(edgeScene, 'edgeOptics')
    edges.dispose()

    // 2. Standalone batchedPalette & palette
    const fxScene = new T.Scene()
    const bp = batchedPalette(fxScene, cam, 4, 4)
    bp.glow(new T.Vector3(0, 0, 0), 1, [1, 1, 1], 1, 0.2)
    bp.stroke(new T.Vector3(0, 0, 0), new T.Vector3(1, 0, 0), 0.2, [0, 1, 1], 1, 0.2)
    bp.flush()
    const sp = palette(fxScene, cam)
    sp.glow(new T.Vector3(0, 1, 0), 1, [1, 0.5, 0.2], 1, 0.3)
    sp.stroke(new T.Vector3(0, 1, 0), new T.Vector3(2, 1, 0), 0.2, [0.2, 0.8, 1], 1, 0.3)
    assertNodeGraphOnly(fxScene, 'stage/effects')

    // 3. stage/pulse-trails pen()
    const penScene = new T.Scene()
    const p = pen(penScene, cam)
    assert.ok(p)
    assertNodeGraphOnly(penScene, 'stage/pulse-trails')

    // 4. stage/spectrum + stage/spectrum-pen upgraded through lightRig.connect() with blendColor(0.5,0.5,0.5)
    const specScene = new T.Scene()
    const specRig = lightRig(specScene, 'SpecTest')
    const specData = {
      lightCount: { value: 0 }, opticalCover: { value: 0 },
      lightPoint: { value: [new T.Vector4()] }, lightColor: { value: [new T.Vector4()] }
    }
    const spec = spectrum(specRig.group, specData)
    spec.emit('mint', new T.Vector3(), new T.Vector3(0, 0, 1), 0.1, 0.4, 0, 1, 10)
    const cal = calligraphy(specRig.group)
    assert.ok(cal)
    specRig.connect()
    assertNodeGraphOnly(specRig.group, 'stage/spectrum + spectrum-pen')
    for (const child of specRig.group.children) {
      if (['Colour ribbon', 'Corona', 'Light filaments'].includes(child.name)) {
        assert.equal(child.material.blendSrcAlpha, WebGPU.OneFactor)
        assert.equal(child.material.blendColor.r, 0.5)
        assert.equal(child.material.blendColor.g, 0.5)
        assert.equal(child.material.blendColor.b, 0.5)
      }
    }
    specRig.dispose()

    // 5. wing/flow & wing/choreography direct TSL
    const wingScene = new T.Scene()
    const airflow = air(wingScene, cam)
    assert.ok(airflow)
    const prism = makePrism(wingScene)
    assert.ok(prism)
    assertNodeGraphOnly(wingScene, 'wing/flow + wing/choreography')

    // 6. Full armamentOptics WebGPU rig (all pools + Full Burst + DRAGOON + MX2200 shields)
    const armScene = new T.Scene()
    const ao = armamentOptics(armScene, () => null)
    assertNodeGraphOnly(armScene, 'armamentOptics')
    ao.dispose()
  })
})

test('model.mjs buildEnamelTSL preserves specular/ao/exhibit/paintHero/enemy parity and coatLights/markPanels integration', () => {
  const modelSrc = fs.readFileSync(new URL('./model.mjs', import.meta.url), 'utf8')
  for (const token of [
    'invAcesFilmic',
    '0.64304,0.31119,0.04578', // INV_ACES_OUT
    '1.76474,-0.67578,-0.08896', // INV_ACES_IN
    '0.355,0.154,0.023',       // gold shadow alloy
    '0.88,0.764,0.51',         // gold knee roll-off
    '0.991,0.714,0.063',       // amber visor lens
    '0.024,0.052,0.241',       // coatUltramarine
    '0.146,0.260,0.532',       // coatGlacier
    '0.082,0.196,0.570',       // coatReflex
    '0.073,0.117,0.103',       // wing cobalt ramp
    '0.59,0.79,0.953',         // wing cobalt clamp
    '0.205,0.053,0.036',       // helmet ruby branch
    'mat.aoNode=occlusionNode',
    'const crimsonRim=pow(max(float(1).sub(abs(dot(nViewShared,vDirShared))),0),3.2)', // enemy crimson rim fresnel (preserves canon paint)
    'mat.userData.uStateTint=uStateTint',
    'mat.userData.uStateEmissive=uStateEmissive',
    'mat.userData.uCloakAlpha=uCloakAlpha',
    'mat.colorNode=exhibitBlendWeight?baseColor.mul(float(1).sub(exhibitBlendWeight)):baseColor'
  ]) {
    assert.ok(modelSrc.includes(token), `model.mjs buildEnamelTSL missing ${token}`)
  }

  withWebGPU(() => {
    const heroMat = enamel(false, true)
    assert.equal(heroMat.isNodeMaterial, true)
    assert.equal(heroMat.customProgramCacheKey(), 'regalia-tsl')
    assert.ok(heroMat.aoNode, 'aoNode must be wired')
    assert.ok(heroMat.colorNode, 'colorNode must be wired')
    assert.ok(heroMat.roughnessNode, 'roughnessNode must be wired')
    assert.ok(heroMat.metalnessNode, 'metalnessNode must be wired')
    assert.ok(heroMat.emissiveNode, 'emissiveNode must be wired')
    assert.equal(heroMat.userData.paintHero.value, false)
    heroMat.userData.paintHero.value = true
    assert.equal(heroMat.userData.paintHeroNode.value, 1)
    heroMat.userData.paintHero.value = false
    assert.equal(heroMat.userData.paintHeroNode.value, 0)

    const enemyMat = enamel(true, false)
    assert.equal(enemyMat.customProgramCacheKey(), 'crimson-tsl')
    assert.equal(enemyMat.userData.paintHero, undefined)

    // Verify coatLights + markPanels layer cleanly onto buildEnamelTSL without throwing.
    const lightData = {
      lightCount: { value: 0 },
      strength: { value: 0 },
      scale: { value: 0.392 },
      pulseLight: { value: [new T.Vector4(), new T.Vector4()] },
      lightPoint: { value: Array.from({ length: 10 }, () => new T.Vector4()) },
      lightColor: { value: Array.from({ length: 10 }, () => new T.Vector4()) }
    }
    coatLights(heroMat, lightData)
    markPanels(heroMat)
    assert.equal(heroMat.userData.armamentLit, true)
    assert.equal(heroMat.customProgramCacheKey(), 'regalia-tsl-panels-tsl')
    lightData.strength.value = 0.5
    assert.equal(heroMat.userData.armamentLit, true)

    // Verify suit() with Halo.L/R creates authentic TSL MX2200 beam shields.
    const links = [['ZGMF-X20A', -1], ['Guard.L', 0], ['Halo.L', 1], ['Guard.R', 0], ['Halo.R', 3]]
    const rest = links.map(() => ({ p: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3(1, 1, 1) }))
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
    geo.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3))
    geo.setAttribute('finish', new T.Float32BufferAttribute([0, 0.5, 0, 0, 0.5, 0, 0, 0.5, 0], 3))
    geo.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
    geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
    geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
    const rig = suit({ links, top: 3.424, bottom: -4.791, hasFinish: true, lod: [geo, geo, geo, geo], poses: { rest, bind: rest }, motion: {} }, false)
    for (const side of ['L', 'R']) {
      const opt = rig.byName['Halo.' + side].getObjectByName('Optical layer')
      assert.equal(opt.material.isNodeMaterial, true)
      assert.equal(opt.material.userData.isIrisTSL, true)
    }
    rig.dispose()
  })
})
