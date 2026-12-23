import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as T from 'three'
import * as WebGPU from 'three/webgpu'
import * as TSL from 'three/tsl'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { setTslRuntime } from './renderer-backend.mjs'
import { upgradeGeometryForWebGPU } from './tsl-helpers.mjs'
import { suit, upgradeRigAssetForWebGPU } from './model.mjs'
import { districtWeather } from './survey-light.mjs'

const REAL_RUNTIME = { WebGPU, TSL, bloom }

function makeMinimalSuitAsset() {
  const links = [
    ['ZGMF-X20A', -1],
    ['Guard.L', 0],
    ['Halo.L', 1],
    ['Guard.R', 0],
    ['Halo.R', 3]
  ]
  const rest = links.map(() => ({ p: new T.Vector3(), q: new T.Quaternion(), s: new T.Vector3(1, 1, 1) }))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  geo.setAttribute('color', new T.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3))
  geo.setAttribute('finish', new T.Float32BufferAttribute([0, 0.5, 0, 0, 0.5, 0, 0, 0.5, 0], 3))
  geo.setAttribute('cavity', new T.Float32BufferAttribute([1, 1, 1], 1))
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4))
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  return {
    links,
    top: 3.424,
    bottom: -4.791,
    hasFinish: true,
    lod: [geo, geo, geo, geo],
    poses: { rest, bind: rest },
    motion: {}
  }
}

test('Item 4: upgradeGeometryForWebGPU packs normalized Int8/Uint8/Int16/Uint16 into 4-byte hardware formats (>50% smaller than Float32) and suit() shares LOD vertex buffers', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const vCount = 8
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.BufferAttribute(new Float32Array(vCount * 3), 3))
    g.setAttribute('normal', new T.BufferAttribute(new Int8Array(vCount * 3).fill(127), 3, true))
    g.setAttribute('color', new T.BufferAttribute(new Uint8Array(vCount * 3).fill(200), 3, true))
    g.setAttribute('finish', new T.BufferAttribute(new Uint8Array(vCount * 3).fill(100), 3, true))
    g.setAttribute('cavity', new T.BufferAttribute(new Uint8Array(vCount).fill(255), 1, true))
    g.setAttribute('studioPoint', new T.Float16BufferAttribute(new Uint16Array(vCount * 4), 4))
    g.setAttribute('studioFinish', new T.BufferAttribute(new Uint8Array(vCount * 3).fill(2), 3, true))
    g.setAttribute('skinIndex', new T.BufferAttribute(new Uint8Array(vCount * 4), 4, false))
    g.setAttribute('skinWeight', new T.BufferAttribute(new Uint8Array(vCount * 4).fill(255), 4, true))

    upgradeGeometryForWebGPU(g)

    // Verify compact hardware formats (ZERO Float32 inflation!)
    assert.ok(g.attributes.normal.array instanceof Int8Array, 'normal must stay Int8Array (snorm8x4)')
    assert.equal(g.attributes.normal.itemSize, 4)
    assert.equal(g.attributes.normal.normalized, true)
    assert.equal(g.attributes.color.data.array instanceof Uint8Array, true, 'color/finish/cavity/studioFinish/skinWeight pack into Uint8Array (unorm8x4)')
    assert.equal(g.attributes.color.itemSize, 4)
    assert.equal(g.attributes.color.normalized, true)
    assert.equal(g.attributes.color.data.array[3], 255, 'color 4th channel pads alpha to 255')
    assert.equal(g.attributes.cavity.itemSize, 4)
    assert.equal(g.attributes.cavity.normalized, true)
    assert.equal(g.attributes.studioPoint.constructor.name, 'Float16BufferAttribute', 'Float16BufferAttribute must never inflate to Float32')

    const uniq = new Set(Object.values(g.attributes).map(a => a.isInterleavedBufferAttribute ? a.data : a))
    assert.ok(uniq.size <= 5, `expected <=5 vertex buffer slots, got ${uniq.size}`)
    let bytesNoSkinIdx = 0
    for (const buf of uniq) {
      if (buf === g.attributes.skinIndex) continue
      bytesNoSkinIdx += buf.array.byteLength / vCount
    }
    assert.equal(bytesNoSkinIdx, 44, '44 B/v vs legacy 96 B/v Float32 (-54.2% VRAM & vertex bandwidth)')

    // Also test Int16/Uint16 normalized 3-component -> snorm16x4 / unorm16x4
    const g16 = new T.BufferGeometry()
    g16.setAttribute('position', new T.BufferAttribute(new Uint16Array([0, 32768, 65535, 100, 200, 300]), 3, true))
    g16.setAttribute('normal', new T.BufferAttribute(new Int16Array([0, 32767, -32767, 1, 2, 3]), 3, true))
    g16.setAttribute('uv', new T.BufferAttribute(new Uint16Array([0, 65535, 32768, 16384]), 2, true))
    upgradeGeometryForWebGPU(g16)
    const posArr = g16.attributes.position.isInterleavedBufferAttribute ? g16.attributes.position.data.array : g16.attributes.position.array
    const nrmArr = g16.attributes.normal.isInterleavedBufferAttribute ? g16.attributes.normal.data.array : g16.attributes.normal.array
    assert.ok(posArr instanceof Uint16Array && g16.attributes.position.itemSize === 4 && g16.attributes.position.normalized === true)
    assert.ok(nrmArr instanceof Int16Array && g16.attributes.normal.itemSize === 4 && g16.attributes.normal.normalized === true)
    assert.equal(g16.attributes.uv.itemSize, 2, 'Uint16 uv itemSize=2 stays unorm16x2 (4B)')

    // Verify suit() shares upgraded compact vertex buffers across sibling LODs (0 duplicate buffers)
    const asset = makeMinimalSuitAsset()
    const baseAttrs = {
      position: new T.BufferAttribute(new Float32Array(9), 3),
      normal: new T.BufferAttribute(new Int8Array(9).fill(127), 3, true),
      color: new T.BufferAttribute(new Uint8Array(9).fill(200), 3, true),
      finish: new T.BufferAttribute(new Uint8Array(9).fill(100), 3, true),
      cavity: new T.BufferAttribute(new Uint8Array(3).fill(255), 1, true),
      skinIndex: new T.BufferAttribute(new Uint8Array(12), 4, false),
      skinWeight: new T.BufferAttribute(new Uint8Array(12).fill(255), 4, true)
    }
    asset.lod = [0, 1, 2, 3].map(() => {
      const lg = new T.BufferGeometry()
      for (const [k, a] of Object.entries(baseAttrs)) lg.setAttribute(k, a)
      lg.setIndex(new T.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
      return lg
    })
    const rig = suit(asset, false)
    assert.equal(asset.lod[1].attributes.color, asset.lod[0].attributes.color, 'LODs share one upgraded compact color buffer')
    assert.equal(asset.lod[2].attributes.normal, asset.lod[0].attributes.normal, 'LODs share one upgraded compact normal buffer')
    assert.ok(asset.lod[0].boundingBox && asset.lod[0].boundingSphere, 'suit() precomputes shared rest boundingBox + boundingSphere')
    for (let i = 1; i < 4; i++) {
      assert.equal(asset.lod[i].boundingBox, asset.lod[0].boundingBox, `lod[${i}] shares lod[0].boundingBox`)
      assert.equal(asset.lod[i].boundingSphere, asset.lod[0].boundingSphere, `lod[${i}] shares lod[0].boundingSphere`)
    }
    assert.ok(Array.isArray(rig.root.userData.noReflectionChildren), 'suit() attaches noReflectionChildren for O(2) ocean-mirror hiding')
    assert.equal(rig.root.userData.noReflectionChildren.length, 2)
    assert.ok(rig.root.userData.noReflectionChildren.every(s => s.name === 'Optical layer' && s.userData.noReflection === true))
    assert.equal(rig.root.userData.noReflectionChildren[0].parent, rig.byName['Halo.L'])
    assert.equal(rig.root.userData.noReflectionChildren[1].parent, rig.byName['Halo.R'])
    rig.dispose()
    assert.equal(rig.root.userData.noReflectionChildren, undefined)

    // Regression (#42): Adding panelPosition (pushing bufCount 5->6) must NOT re-pack
    // an already-interleaved 5-attribute Uint8 InterleavedBuffer (uniqueGroupBufs === 1)
    const packedInterBefore = g.attributes.color.data
    g.setAttribute('panelPosition', new T.BufferAttribute(new Float32Array(vCount * 4), 4))
    upgradeGeometryForWebGPU(g)
    assert.equal(g.attributes.color.data, packedInterBefore, 'already-interleaved Uint8 buffer must NOT be re-allocated when panelPosition is added')
    assert.equal(g.attributes.finish.data, packedInterBefore)
    assert.equal(g.attributes.skinWeight.data, packedInterBefore)

    // Verify exported upgradeRigAssetForWebGPU(asset) upgrades lod[0] once and shares buffers + _wgUpgradedSig across lod[1..3]
    const asset2 = makeMinimalSuitAsset()
    const baseAttrs2 = {
      position: new T.BufferAttribute(new Float32Array(9), 3),
      normal: new T.BufferAttribute(new Int8Array(9).fill(127), 3, true),
      color: new T.BufferAttribute(new Uint8Array(9).fill(200), 3, true),
      finish: new T.BufferAttribute(new Uint8Array(9).fill(100), 3, true),
      cavity: new T.BufferAttribute(new Uint8Array(3).fill(255), 1, true),
      skinIndex: new T.BufferAttribute(new Uint8Array(12), 4, false),
      skinWeight: new T.BufferAttribute(new Uint8Array(12).fill(255), 4, true)
    }
    asset2.lod = [0, 1, 2, 3].map(() => {
      const lg = new T.BufferGeometry()
      for (const [k, a] of Object.entries(baseAttrs2)) lg.setAttribute(k, a)
      lg.setIndex(new T.BufferAttribute(new Uint16Array([0, 1, 2]), 1))
      return lg
    })
    upgradeRigAssetForWebGPU(asset2)
    for (let i = 1; i < 4; i++) {
      assert.equal(asset2.lod[i].attributes.color, asset2.lod[0].attributes.color)
      assert.equal(asset2.lod[i].userData._wgUpgraded, true)
      assert.equal(asset2.lod[i].userData._wgUpgradedSig, asset2.lod[0].userData._wgUpgradedSig)
    }
  } finally {
    restore()
  }
})

test('Item 8: buildEnamelTSL wraps exhibit/invAcesFilmic inside true WGSL If(isExhibit) (<=2048B var<private>) and survey-light applies coarseMobile ALU diet with 0 onUpdate polling', () => {
  const restore = setTslRuntime(REAL_RUNTIME, true)
  try {
    const WGSL_TYPE_BYTES = { f32: 4, i32: 4, u32: 4, bool: 4, vec2f: 8, vec3f: 12, vec4f: 16, mat2x2f: 16, mat3x3f: 48, mat4x4f: 64 }
    const SHARED_BACKEND = {
      isWebGPUBackend: true, coordinateSystem: WebGPU.WebGPUCoordinateSystem,
      utils: { hasReversedDepthBuffer: () => false, getTextureSampleData: () => ({ primarySamples: 1, samples: 1 }) },
      capabilities: { getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4 },
      getUniformBufferLimit: () => 65536, getMaxAnisotropy: () => 4, hasFeature: () => true
    }
    const buildWGSL = (mesh) => {
      const b = new WebGPU.WGSLNodeBuilder(mesh, {
        autoClear: true, xr: { enabled: false }, shadowMap: { enabled: false, type: T.PCFSoftShadowMap },
        backend: SHARED_BACKEND,
        library: { fromMaterial: m => m, fromLight: () => null, getOutputStructNode: () => null },
        lighting: { enabled: true }, contextNode: TSL.context({}),
        coordinateSystem: WebGPU.WebGPUCoordinateSystem, toneMapping: WebGPU.ACESFilmicToneMapping, outputColorSpace: WebGPU.SRGBColorSpace,
        getOutputColorSpace: () => WebGPU.SRGBColorSpace, getDrawingBufferSize: v => v.set(1280, 720), getPixelRatio: () => 1,
        hasFeature: () => true, getContext: () => ({}), nodes: { hasFog: () => false },
        getRenderTarget: () => null, getOutputRenderTarget: () => null, getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0, getMRT: () => null,
      })
      b.scene = new T.Scene(); b.camera = new T.PerspectiveCamera(); b.lightsNode = TSL.lights([]); b.build()
      const fs = b.fragmentShader || ''
      let privBytes = 0
      for (const m of fs.matchAll(/var<private>\s+\w+\s*:\s*([\w<>]+)/g)) {
        const t = m[1].replace(/vec(\d)<f32>/, 'vec$1f').replace(/mat(\d)x(\d)<f32>/, 'mat$1x$2f')
        privBytes += WGSL_TYPE_BYTES[t] || 16
      }
      return { vs: b.vertexShader, fs, privBytes }
    }

    // 1. Coated hero enamel: true WGSL if (...) inside enamelExhibit + single call + <= 2048B var<private>
    const asset = makeMinimalSuitAsset()
    asset.lod[0].setAttribute('studioPoint', new T.Float16BufferAttribute(new Uint16Array(12), 4))
    asset.lod[0].setAttribute('studioFinish', new T.BufferAttribute(new Uint8Array(12), 4, true))
    const rig = suit(asset, false)
    const { fs: enamelFs, privBytes: enamelPriv } = buildWGSL(rig.mesh)
    assert.ok(enamelPriv <= 2048, `enamel FS var<private> = ${enamelPriv}B > 2048B`)
    assert.match(enamelFs, /fn enamelExhibit\s*\([\s\S]*?if\s*\(/, 'enamelExhibit must short-circuit via real WGSL if (...)')
    assert.match(enamelFs, /fn enamelInvAces\s*\(/, 'invAcesFilmic must compile as dedicated WGSL helper')
    const callLines = enamelFs.split('\n').filter(l => l.includes('enamelExhibit(') && !l.startsWith('fn '))
    assert.equal(callLines.length, 1, 'enamelExhibit must be invoked once per fragment')
    rig.dispose()

    // 2. survey-light coarseMobile ALU diet: mobileDiet uniform switches cleanly via setQuality/update with <= 2048B var<private>
    const dummyTex = new WebGPU.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
    const shared = {
      rooms: { value: dummyTex }, district: { value: dummyTex },
      lots: { value: dummyTex }, aerial: { value: dummyTex }, aerialArea: { value: new T.Vector4() },
      neon: { value: dummyTex }, neonArea: { value: new T.Vector4() },
      detailLevel: { value: 1 }, drift: { value: 0 }
    }
    const mobileLight = districtWeather(shared, { coarseMobile: true })
    const mat = mobileLight.material(dummyTex)
    assert.equal(mat.userData.uniforms.mobileDiet.value, 1)
    shared.detailLevel.value = 2
    mobileLight.setQuality(2)
    assert.equal(mat.userData.uniforms.mobileDiet.value, 0)
    shared.detailLevel.value = 1
    mobileLight.update(new T.Scene(), { sun: new T.Vector3(0, 1, 0), night: 0, cloud: 0, wet: 0, lightning: 0 }, 5)
    assert.equal(mat.userData.uniforms.mobileDiet.value, 1)

    const sg = new T.BoxGeometry()
    sg.setAttribute('exposureSeed', new T.BufferAttribute(new Float32Array(sg.attributes.position.count), 1))
    sg.setAttribute('surfaceClass', new T.BufferAttribute(new Float32Array(sg.attributes.position.count), 1))
    const { fs: surveyFs, privBytes: surveyPriv } = buildWGSL(new T.Mesh(sg, mat))
    assert.ok(surveyPriv <= 2048, `survey-light FS var<private> = ${surveyPriv}B > 2048B`)
    assert.equal(/undefined|\[object Object\]/.test(surveyFs), false)
    mat.dispose()
    sg.dispose()
    dummyTex.dispose()
  } finally {
    restore()
  }
})
