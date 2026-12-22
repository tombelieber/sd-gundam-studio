import { DataTexture, DynamicDrawUsage, FloatType, InstancedBufferAttribute, MeshDepthMaterial, NearestFilter, RGBAFormat, RGBADepthPacking } from 'three'
import { breachIndex, breachLookup } from './breach-index.mjs'
import { channelFinish } from './breach-channel.mjs'
import { chunkById } from './destruction.mjs'
import { fixtureDamage } from './static-props.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function bindDynamicTex(node, getTex, fallback) {
  node.setUpdateMatrix(false)
  Object.defineProperty(node, '_value', {
    configurable: true,
    enumerable: true,
    get() { return getTex() || fallback },
    set() {},
  })
  return node
}

function patchBreachNodeMaterial(rt, material, uniforms, position, trimFlag, deck, depth) {
  const { TSL } = rt
  const {
    Fn, If, Loop, Break, Continue, Discard,
    vec2, vec3, vec4, ivec2, ivec3, uvec3, float, int, uint,
    abs, atan, bitAnd, bitXor, clamp, cos, cross, distance, dot, exp, floor, fract,
    instanceIndex, inversesqrt, length, max, min, mix, mod, normalize, shiftRight, sin, smoothstep, sqrt, step,
    attribute, cameraPosition, frontFacing, materialColor, materialEmissive, modelWorldMatrix,
    positionGeometry, positionLocal, textureLoad, uniform, varyingProperty,
  } = TSL
  const fbData = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType)
  fbData.minFilter = NearestFilter
  fbData.magFilter = NearestFilter
  fbData.generateMipmaps = false
  fbData.flipY = false
  fbData.matrixAutoUpdate = false
  fbData.needsUpdate = true
  // TextureNode.load() clones with referenceNode = breachDataTex, and
  // TextureNode.setup() overwrites updateType to NONE/OBJECT, so expose the
  // live DataTexture through a getter on the base node's _value.
  const breachDataTex = bindDynamicTex(
    textureLoad(uniforms.breachData.value || fbData),
    () => uniforms.breachData.value,
    fbData,
  )
  const breachMask = uniform(uniforms.breachMask.value | 0, 'int')
  breachMask.onRenderUpdate(() => uniforms.breachMask.value | 0)
  const breachLow = uniform(uniforms.breachLow.value)
  breachLow.onRenderUpdate(() => uniforms.breachLow.value)
  const breachHigh = uniform(uniforms.breachHigh.value)
  breachHigh.onRenderUpdate(() => uniforms.breachHigh.value)
  const breachTime = uniform(uniforms.breachTime.value)
  breachTime.onRenderUpdate(() => uniforms.breachTime.value)

  const isInstance = position === 'vCutLocal'
  const isFixture = deck === 'fixture'
  const isDeck = !!deck
  const isSurvey = deck === 'survey'
  const isPiers = deck === 'viaduct'
  const isInterior = !!material.defines?.BREACH_INTERIOR
  const trimAlways = trimFlag === true || trimFlag === 'true'
  const trimMatch = !trimAlways && typeof trimFlag === 'string'
    ? trimFlag.trim().match(/^([A-Za-z_]\w*)(?:\.([xyzw]))?\s*(>=|<=|>|<)\s*(-?\d+(?:\.\d+)?)$/)
    : null
  const hasTrimExpr = !!trimMatch
  const trimOp = trimMatch?.[3] || null
  const trimThreshold = trimMatch ? Number(trimMatch[4]) : 0

  const vCutLocal = isInstance ? varyingProperty('vec3', 'vBreachCutLocal') : null
  const vCutEye = isInstance ? varyingProperty('vec3', 'vBreachCutEye') : null
  const vCutSlot = isInstance ? varyingProperty('float', 'vBreachCutSlot') : null
  const vPierAnchor = isPiers ? varyingProperty('vec2', 'vBreachPierAnchor') : null
  const vDeckClass = isSurvey ? varyingProperty('float', 'vBreachDeckClass') : null
  const vTrim = hasTrimExpr ? varyingProperty('float', 'vBreachTrim') : null
  const vPointWorld = !isInstance ? varyingProperty('vec3', 'vBreachPointWorld') : null

  const assignBreachVaryings = (builder, p) => {
    if (isPiers) vPierAnchor.assign(attribute('pierAnchor', 'vec2'))
    if (isSurvey) vDeckClass.assign(attribute('surfaceClass', 'float'))
    if (hasTrimExpr) {
      const [, rawName, comp] = trimMatch
      const attrName = rawName.length > 1 && rawName[0] === 'v' && rawName[1] >= 'A' && rawName[1] <= 'Z'
        ? rawName[1].toLowerCase() + rawName.slice(2)
        : rawName
      const geoAttr = builder.object?.geometry?.getAttribute?.(attrName)
      if (geoAttr) {
        const type = geoAttr.itemSize === 4 ? 'vec4' : geoAttr.itemSize === 3 ? 'vec3' : geoAttr.itemSize === 2 ? 'vec2' : 'float'
        const raw = attribute(attrName, type)
        vTrim.assign(comp && geoAttr.itemSize > 1 ? raw[comp] : raw)
      } else {
        vTrim.assign(float(0.0))
      }
    }
    if (isInstance) {
      const obj = builder.object
      if (obj?.isInstancedMesh && obj.geometry?.getAttribute('cutSlot')) {
        const slot = attribute('cutSlot', 'float')
        vCutSlot.assign(slot)
        vCutLocal.assign(vec3(0.0))
        vCutEye.assign(vec3(0.0))
        If(slot.greaterThan(0.5), () => {
          let instMat = null
          if (obj.instanceMatrix) {
            const attr = obj.userData._wgInstStorage ||
              (obj.userData._wgInstStorage = new rt.WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
            instMat = TSL.storage(attr, 'mat4', Math.max(1, obj.instanceMatrix.count)).toReadOnly().element(instanceIndex)
          }
          const cutTransform = instMat ? modelWorldMatrix.mul(instMat) : modelWorldMatrix
          const c0 = cutTransform[0].xyz
          const c1 = cutTransform[1].xyz
          const c2 = cutTransform[2].xyz
          const sc = max(0.0001, length(c0))
          // Local cut coordinates stay un-instanced (scaled to metres), while
          // the returned vertex position preserves instanceMatrix via p.
          vCutLocal.assign(positionGeometry.mul(sc))
          const rel = cameraPosition.sub(cutTransform[3].xyz)
          vCutEye.assign(vec3(dot(rel, c0), dot(rel, c1), dot(rel, c2)).div(sc))
        })
      } else {
        vCutSlot.assign(float(0.0))
        vCutLocal.assign(positionGeometry)
        vCutEye.assign(cameraPosition)
      }
    } else {
      vPointWorld.assign(modelWorldMatrix.mul(vec4(p, 1.0)).xyz)
    }
  }

  const prevPos = material.positionNode
  if (material.vertexNode) {
    const prevVert = material.vertexNode
    material.vertexNode = Fn((builder) => {
      const p = (prevPos ? prevPos : positionLocal).toVar()
      assignBreachVaryings(builder, p)
      return prevVert
    })()
  } else {
    material.positionNode = Fn((builder) => {
      const p = (prevPos ? prevPos : positionLocal).toVar()
      assignBreachVaryings(builder, p)
      return p
    })()
  }

  const breachCell = idx => {
    const uIdx = uint(idx)
    return breachDataTex.load(ivec2(int(bitAnd(uIdx, uint(255))), int(shiftRight(uIdx, uint(8))))).setUpdateMatrix(false)
  }
  const breachNoise = Fn(([p]) => {
    const q = fract(p.xyx.mul(vec3(0.1031, 0.103, 0.0973))).toVar()
    q.addAssign(dot(q, q.yzx.add(33.33)))
    return fract(q.xx.add(q.yz).mul(q.zy))
  }).setLayout({ name: 'brNoise2', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] })
  const cutHash = Fn(([p]) => {
    const q = fract(p.mul(vec3(0.1031, 0.1099, 0.1379))).toVar()
    q.addAssign(dot(q, q.yzx.add(19.19)))
    return fract(q.x.add(q.y).mul(q.z))
  }).setLayout({ name: 'brCutHash', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })
  const cutNoise = Fn(([p]) => {
    const c = floor(p)
    const f = fract(p)
    const k = step(f.yzx, f.xyz)
    const a = k.mul(vec3(1.0).sub(k.zxy))
    const b = vec3(1.0).sub(k.zxy.mul(vec3(1.0).sub(k)))
    const salt = vec3(1.0, 47.0, 113.0)
    const h0 = fract(vec4(dot(c, salt)).add(vec4(0.0, dot(a, salt), dot(b, salt), 161.0)).mul(0.1031)).toVar()
    h0.mulAssign(h0.add(33.33))
    const h = fract(h0.mul(h0.add(h0)))
    const high = max(max(f.x, f.y), f.z)
    const low = min(min(f.x, f.y), f.z)
    const mid = f.x.add(f.y).add(f.z).sub(high).sub(low)
    return dot(h, vec4(float(1.0).sub(high), high.sub(mid), mid.sub(low), low))
  }).setLayout({ name: 'brCutNoise', type: 'float', inputs: [{ name: 'p', type: 'vec3' }] })

  const skipFinish = depth || isInterior
  const hasOrigEmissive = !skipFinish && !!(material.emissiveNode || (material.emissive && !material.isMeshBasicMaterial))
  const breachGlowProp = skipFinish ? null : TSL.property('vec3', 'vBreachMoltenGlow')
  const breachEmScaleProp = hasOrigEmissive ? TSL.property('float', 'vBreachEmissiveScale') : null
  const point = isInstance ? vCutLocal : vPointWorld
  const boreEye = isInstance ? vCutEye : cameraPosition

  const brInputs = []
  if (!depth) brInputs.push({ name: 'baseCol', type: 'vec3' })
  brInputs.push({ name: 'ptIn', type: 'vec3' }, { name: 'eyeIn', type: 'vec3' })
  if (!isInterior) brInputs.push({ name: 'frontIn', type: 'float' })
  if (isInstance) brInputs.push({ name: 'slotIn', type: 'float' })
  if (isPiers) brInputs.push({ name: 'pierIn', type: 'vec2' })
  if (isSurvey) brInputs.push({ name: 'deckIn', type: 'float' })
  if (hasTrimExpr) brInputs.push({ name: 'trimIn', type: 'float' })

  const evalBreachFn = tslLocalFn(TSL, ({ baseCol, ptIn, eyeIn, frontIn, slotIn, pierIn, deckIn, trimIn }) => {
    const ptArg = ptIn
    const eyeArg = eyeIn
    const frontArg = frontIn
    const slotArg = slotIn
    const pierArg = pierIn
    const deckArg = deckIn
    const trimArg = trimIn

    const channelEdge = isInterior ? null : float(1e4).toVar()
    const channelLiner = isInterior ? null : float(0.0).toVar()
    const channelHeat = isInterior ? null : float(0.0).toVar()
    const channelOpen = isInterior ? null : float(0.0).toVar()
    const channelMouth = isInterior ? null : vec4(0.0).toVar()
    const channelVector = isInterior ? null : vec4(0.0).toVar()
    const mark = isInterior ? null : vec2(0.0).toVar()

    const readChannels = (pt, link) => {
      const start = int(float(-65536.0).sub(link.x))
      If(link.y.lessThan(0.0), () => {
        if (isDeck) {
          const nSeg = min(int(link.y.negate()), int(16))
          Loop(nSeg, ({ i }) => {
            const foot = breachCell(start.add(i.mul(2)))
            const dir = breachCell(start.add(i.mul(2)).add(1))
            const q = pt.sub(foot.xyz)
            const inv = inversesqrt(max(0.00001, dot(dir.xz, dir.xz)))
            const along = dot(q.xz, dir.xz).mul(inv)
            const side = abs(q.x.mul(dir.z).sub(q.z.mul(dir.x))).mul(inv)
            const height = q.y.sub(along.mul(inv).mul(dir.y))
            const outOfDeck = isSurvey
              ? deckArg.greaterThan(0.5).or(height.lessThan(-1.94)).or(height.greaterThan(0.42)).or(side.greaterThan(foot.w.add(0.53)))
              : height.lessThan(-0.58).or(height.greaterThan(0.37)).or(side.greaterThan(foot.w.add(0.23)))
            const d = float(1.0).div(inv).sub(along)
            If(outOfDeck.or(min(along, d).lessThan(-0.65)), () => { Continue() })
            const aEnd = mod(dir.w, 2.0).greaterThan(0.5).select(float(0.10).add(cutNoise(pt.mul(5.0)).mul(0.42)), float(0.21))
            const bEnd = dir.w.greaterThan(1.5).select(float(0.10).add(cutNoise(pt.mul(5.0)).mul(0.42)), float(0.21))
            const edge = isSurvey
              ? max(along.negate().sub(aEnd), d.negate().sub(bEnd))
              : max(max(along.negate().sub(aEnd), d.negate().sub(bEnd)), side.sub(foot.w).sub(0.16))
            If(edge.lessThan(0.0), () => { Discard() })
            if (!isInterior) mark.y.assign(max(mark.y, float(1.0).sub(smoothstep(0.01, 0.27, edge))))
          })
        }
      }).Else(() => {
        const nCh = min(int(link.y), int(16))
        Loop(nCh, ({ i }) => {
          const mouth = breachCell(start.add(i.mul(2)))
          const q = pt.sub(mouth.xyz)
          If(dot(q, q).greaterThan(490.0), () => { Continue() })
          const shaft = breachCell(start.add(i.mul(2)).add(1))
          const depthLen = max(length(shaft.xyz), 0.001)
          const axis = shaft.xyz.div(depthLen)
          const h = dot(q, axis)
          const span = floor(shaft.w.div(256.0)).div(16.0)
          const kind = int(mod(floor(shaft.w.div(32.0)), 8.0))
          const opened = mod(shaft.w, 32.0).greaterThanEqual(16.0)
          if (!isFixture) If(kind.equal(int(2)), () => { Continue() })
          if (isPiers) {
            If(kind.equal(int(5)).and(distance(pierArg, mouth.xz).greaterThan(0.45)), () => { Continue() })
          } else {
            If(kind.equal(int(5)), () => { Continue() })
          }
          if (!isDeck) If(kind.equal(int(4)), () => { Continue() })
          const effDepth = isSurvey
            ? kind.equal(int(4)).and(opened).select(depthLen.add(abs(axis.y).mul(1.56)), depthLen)
            : depthLen
          if (isSurvey) If(kind.equal(int(4)).and(deckArg.greaterThan(0.5)), () => { Continue() })
          if (isInterior) {
            If(kind.notEqual(int(0)).or(opened.not()).or(h.greaterThan(effDepth.add(0.18))).or(h.lessThan(-1.6)), () => { Continue() })
            const delta = q.sub(axis.mul(h))
            If(dot(delta, delta).lessThan(mouth.w.mul(mouth.w).mul(1.02)), () => { Discard() })
          } else {
            const inset = kind.equal(int(0)).select(min(4.9, span.mul(0.77)), float(0.26))
            const entryLip = kind.equal(int(0)).select(max(1.6, min(4.1, mouth.w.mul(1.27))), float(0.3))
            If(h.lessThan(entryLip.negate()).or(h.greaterThan(opened.select(effDepth.add(0.18), max(inset, effDepth.add(0.18))))), () => { Continue() })
            const delta = q.sub(axis.mul(h))
            const r = length(delta)
            const R = mouth.w
            const band = kind.equal(int(3)).select(min(0.47, float(0.08).add(R.mul(0.54))), min(1.66, float(0.43).add(R.mul(0.58))))
            If(r.greaterThan(R.add(band)), () => { Continue() })
            const w = mod(shaft.w, 16.0)
            const slug = w.equal(7.0).or(w.equal(3.0))
            const bite = min(R, 1.68).mul(slug.select(float(1.15), float(0.83)))
            const edge = r.sub(R).toVar()
            If(abs(edge).lessThan(bite.mul(0.51).add(0.27)), () => {
              const scale = clamp(float(1.08).div(R), 0.66, 5.7)
              const jag = cutNoise(pt.mul(scale.mul(2.14))).sub(0.5).mul(0.57).add(cutNoise(pt.mul(scale.mul(6.7))).sub(0.5).mul(0.21))
              const flake = cutHash(floor(pt.mul(24.0)))
              edge.addAssign(bite.mul(jag.add(flake.sub(0.5).mul(0.064))))
            })
            const bruised = float(1.0).sub(smoothstep(0.0, band, edge))
            mark.x.assign(max(mark.x, bruised.mul(slug.select(float(1.0), float(0.86)))))
            mark.y.assign(max(mark.y, float(1.0).sub(smoothstep(-0.1, band.mul(0.46), edge))))
            const openF = opened.select(float(1.0), float(0.0))
            If(channelOpen.greaterThan(0.5).and(channelEdge.lessThan(0.0)).and(opened.not()), () => { Continue() })
            If(edge.greaterThanEqual(channelEdge).and(opened.and(channelOpen.lessThan(0.5)).and(edge.lessThan(0.0)).not()), () => { Continue() })
            channelEdge.assign(edge)
            channelOpen.assign(openF)
            channelMouth.assign(mouth)
            channelVector.assign(shaft)
            const stampVec = breachCell(start.add(int(link.y).mul(2)))
            const stampLane = i.equal(int(0)).select(
              link.z,
              i.equal(int(1)).select(stampVec.y, i.equal(int(2)).select(stampVec.z, stampVec.w)),
            )
            const stamp = stampLane
            channelHeat.assign(exp(max(0.0, breachTime.sub(stamp)).negate().mul(slug.select(float(2.8), float(0.82)))))
            channelLiner.assign(0.0)
            If(edge.lessThan(0.0), () => {
              const ray = normalize(pt.sub(eyeArg))
              const slope = dot(ray, axis)
              const aa = max(float(1.0).sub(slope.mul(slope)), 0.00001)
              const b = dot(ray, delta)
              const travel = sqrt(max(0.0, b.mul(b).sub(aa.mul(edge).mul(r.add(R))))).sub(b).div(aa)
              If(opened.not(), () => {
                const cap = max(0.17, effDepth.sub(h)).div(max(0.06, slope))
                channelLiner.assign(max(0.001, min(cap, travel)))
              }).ElseIf(frontArg.greaterThan(0.5), () => {
                const endH = kind.equal(int(0)).select(min(effDepth, max(span, 0.55)), effDepth)
                const hHit = h.add(slope.mul(travel))
                If(
                  slope.greaterThanEqual(0.0).and(hHit.lessThanEqual(endH.add(0.08)))
                    .or(slope.lessThan(0.0).and(hHit.greaterThanEqual(-0.15)).and(h.greaterThan(0.0))),
                  () => {
                    channelLiner.assign(max(0.001, travel))
                  }
                )
              })
            })
          }
        })
      })
    }

    if (isInstance) {
      If(slotArg.greaterThan(0.5), () => {
        readChannels(ptArg, breachCell(int(slotArg.add(0.5))))
        if (!isInterior) If(channelEdge.lessThan(0.0).and(channelOpen.greaterThan(0.5)).and(channelLiner.lessThanEqual(0.0)), () => { Discard() })
      })
    } else {
      const inBox = breachMask.greaterThanEqual(int(0))
        .and(ptArg.x.greaterThanEqual(breachLow.x)).and(ptArg.y.greaterThanEqual(breachLow.y)).and(ptArg.z.greaterThanEqual(breachLow.z))
        .and(ptArg.x.lessThanEqual(breachHigh.x)).and(ptArg.y.lessThanEqual(breachHigh.y)).and(ptArg.z.lessThanEqual(breachHigh.z))
      If(inBox, () => {
        const cellV = uvec3(ivec3(floor(ptArg.div(vec3(12.0, 24.0, 12.0))))).toVar()
        const h1 = bitXor(cellV.x.mul(uint(73856093)), cellV.y.mul(uint(19349663)))
        const hash = bitXor(h1, cellV.z.mul(uint(83492791)))
        const head = uint(bitAnd(hash, uint(breachMask))).toVar()
        const headVec = breachCell(int(shiftRight(head, uint(2)))).toVar()
        const lane = bitAnd(head, uint(3))
        const firstIdx = lane.equal(uint(0)).select(headVec.x, lane.equal(uint(1)).select(headVec.y, lane.equal(uint(2)).select(headVec.z, headVec.w)))
        const index = int(firstIdx).toVar()
        Loop(int(32), () => {
          If(index.lessThanEqual(int(0)), () => { Break() })
          const lo = breachCell(index).toVar()
          If(lo.x.lessThan(-65536.0), () => {
            readChannels(ptArg, lo)
            index.assign(int(lo.w))
            Continue()
          })
          if (isInterior) {
            index.assign(int(lo.w))
            Continue()
          } else {
            const hi = breachCell(index.add(1)).toVar()
            If(hi.w.greaterThanEqual(129.0), () => {
              if (isPiers) {
                If(distance(pierArg, lo.xz.add(hi.xz).mul(0.5)).lessThan(0.015), () => { Discard() })
              }
              index.assign(int(lo.w))
              Continue()
            })
            If(hi.w.greaterThanEqual(65.0), () => {
              if (isFixture) {
                hi.w.subAssign(64.0)
              } else {
                index.assign(int(lo.w))
                Continue()
              }
            })
            if (trimAlways || hasTrimExpr) {
              const thr = float(trimThreshold)
              const trimCond = trimAlways ? hi.w.greaterThan(1.0)
                : (trimOp === '>' ? trimArg.greaterThan(thr)
                  : trimOp === '>=' ? trimArg.greaterThanEqual(thr)
                  : trimOp === '<' ? trimArg.lessThan(thr)
                  : trimArg.lessThanEqual(thr)).and(hi.w.greaterThan(1.0))
              If(trimCond, () => {
                const faces = uint(int(hi.w).sub(int(1)))
                If(bitAnd(faces, uint(1)).notEqual(uint(0)), () => { hi.x.addAssign(0.55) })
                If(bitAnd(faces, uint(2)).notEqual(uint(0)), () => { lo.x.subAssign(0.55) })
                If(bitAnd(faces, uint(4)).notEqual(uint(0)), () => { hi.y.addAssign(2.8) })
                If(bitAnd(faces, uint(16)).notEqual(uint(0)), () => { hi.z.addAssign(0.55) })
                If(bitAnd(faces, uint(32)).notEqual(uint(0)), () => { lo.z.subAssign(0.55) })
              })
            }
            const dist = max(lo.xyz.sub(ptArg), ptArg.sub(hi.xyz))
            const edge = max(max(dist.x, dist.y), dist.z)
            If(hi.w.greaterThanEqual(1.0), () => {
              If(edge.lessThanEqual(0.0), () => { Discard() })
              mark.y.assign(max(mark.y, float(1.0).sub(smoothstep(0.02, 0.55, edge))))
            }).ElseIf(hi.w.lessThan(0.0), () => {
              If(dist.y.lessThan(0.35), () => {
                const halfSpan = max(hi.xz.sub(lo.xz).mul(0.5), vec2(0.1))
                const rel = ptArg.xz.sub(hi.xz.add(lo.xz).mul(0.5)).div(halfSpan)
                const r = length(rel).add(sin(rel.x.mul(9.0).add(rel.y.mul(7.0))).mul(cos(rel.y.mul(11.0).sub(rel.x.mul(5.0)))).mul(0.06))
                const s = hi.w.negate()
                const yFade = float(1.0).sub(smoothstep(0.08, 0.35, dist.y))
                mark.x.assign(max(mark.x, float(1.0).sub(smoothstep(0.25, 0.98, r)).mul(s).mul(yFade)))
                mark.y.assign(max(mark.y, float(1.0).sub(smoothstep(0.16, float(0.62).add(s.mul(0.12)), r)).mul(smoothstep(0.2, 0.85, s)).mul(yFade).mul(1.4)))
              })
            }).ElseIf(edge.lessThan(0.28), () => {
              const u = abs(ptArg.mul(2.0).sub(hi.xyz).sub(lo.xyz).div(hi.xyz.sub(lo.xyz)))
              const axis = max(max(u.x, u.y), u.z)
              const radius = sqrt(max(0.0, dot(u, u).sub(axis.mul(axis))))
              const falloff = float(1.0).sub(smoothstep(0.13, float(0.68).add(hi.w.mul(0.71)), radius))
              mark.x.assign(max(mark.x, hi.w.mul(float(0.11).add(falloff.mul(0.89))).mul(float(1.0).sub(smoothstep(-0.2, 0.27, edge)))))
            })
            index.assign(int(lo.w))
          }
        })
        if (!isInterior) If(channelEdge.lessThan(0.0).and(channelOpen.greaterThan(0.5)).and(channelLiner.lessThanEqual(0.0)), () => { Discard() })
      })
    }

    if (depth) return vec3(1.0)
    if (isInterior) return baseCol
    const outCol = baseCol.toVar()
    const outGlow = vec3(0.0).toVar()
    const emScale = float(1.0).toVar()
    If(mark.x.add(mark.y).greaterThan(0.0), () => {
      const p = vec2(ptArg.x.add(ptArg.z.mul(0.83)), ptArg.y.sub(ptArg.z.mul(0.36)).add(ptArg.x.mul(0.29)))
      const grain = breachNoise(floor(p.mul(54.0))).x
      const chip = breachNoise(floor(p.mul(9.0))).y
      const cutBase = outCol.toVar()
      const cutEmScale = float(1.0).toVar()
      If(channelEdge.greaterThan(0.02), () => {
        const rim = smoothstep(0.09, 0.87, mark.y.add(chip.sub(0.5).mul(0.18)).add(grain.sub(0.5).mul(0.1)))
        const damage = mark.x
        const score = float(0.0).toVar()
        If(damage.greaterThan(0.01).and(distance(cameraPosition, ptArg).lessThan(95.0)), () => {
          const q = p.mul(1.7).add(sin(p.yx.mul(14.0)).mul(0.082)).add(sin(p.xy.mul(39.0)).mul(0.022))
          const nearest = vec2(9.0).toVar()
          Loop(int(9), ({ i }) => {
            const iy = i.div(int(3))
            const ix = i.sub(iy.mul(int(3)))
            const b = vec2(float(ix).sub(1.0), float(iy).sub(1.0))
            const delta = b.add(0.08).add(breachNoise(floor(q).add(b)).mul(0.84)).sub(fract(q))
            const d = dot(delta, delta)
            const n0 = min(d, nearest.x)
            nearest.assign(vec2(n0, min(max(d, nearest.x), nearest.y)))
          })
          score.assign(float(1.0).sub(smoothstep(0.012, float(0.049).add(damage.mul(0.087)), nearest.y.sub(nearest.x)))
            .mul(smoothstep(0.064, 0.77, damage.add(chip.sub(0.5).mul(0.24)))))
        })
        const burnt = max(rim, damage.mul(float(0.52).add(chip.mul(0.28))))
        const soot = mix(vec3(0.036, 0.032, 0.029), vec3(0.13, 0.105, 0.078), grain.mul(chip))
        const cracked = mix(mix(outCol, soot, burnt), vec3(0.026, 0.024, 0.021), score.mul(0.55))
        const pitCore = smoothstep(1.08, 1.32, mark.y.add(chip.sub(0.5).mul(0.08)))
        const burned = mix(cracked, vec3(0.011, 0.010, 0.010).mul(float(0.75).add(grain.mul(0.5))), pitCore)
        cutBase.assign(burned)
        outCol.assign(burned)
        const wallKeep = float(1.0).sub(burnt).mul(float(1.0).sub(score.mul(0.55))).mul(float(1.0).sub(pitCore))
        cutEmScale.assign(wallKeep)
        emScale.assign(wallKeep)
      })
      If(channelEdge.lessThan(2.0), () => {
        const R = channelMouth.w
        const w = mod(channelVector.w, 16.0)
        const slug = w.equal(7.0).or(w.equal(3.0))
        const axis = normalize(channelVector.xyz)
        const q = ptArg.sub(channelMouth.xyz)
        const rim = channelEdge
        const hot = channelHeat
        const n = normalize(q.sub(axis.mul(dot(q, axis))).add(vec3(0.0001)))
        const refUp = abs(axis.y).greaterThan(0.9).select(vec3(1, 0, 0), vec3(0, 1, 0))
        const u = normalize(cross(axis, refUp))
        const v = cross(axis, u)
        const a = atan(dot(n, v), dot(n, u))
        const split = abs(sin(a.mul(12.0).add(sin(a.mul(5.0)).mul(1.93)).add(rim.mul(0.77)).add(chip.sub(0.5).mul(0.34))))
        const flare = float(1.0).sub(smoothstep(0.0, 0.13, split)).mul(float(1.0).sub(smoothstep(0.0, float(0.29).add(R.mul(0.53)), rim)))
        const slag = cutNoise(ptArg.mul(4.1))
        const glow = exp(abs(rim).negate().mul(slug.select(float(22.0), float(13.0))).div(clamp(R, 0.19, 1.1))).mul(float(0.28).add(slag.mul(0.92)).add(grain.mul(0.39))).toVar()
        const fresh = float(1.0).sub(smoothstep(0.01, float(0.14).add(R.mul(0.07)), rim.add(chip.sub(0.5).mul(0.064))))
        const c = cutBase.toVar()
        const cEmScale = cutEmScale.toVar()
        If(rim.lessThan(0.0), () => {
          const innerP = ptArg.add(normalize(ptArg.sub(eyeArg)).mul(channelLiner))
          const inner = innerP.sub(channelMouth.xyz)
          const h = dot(inner, axis)
          const radial = inner.sub(axis.mul(h))
          const t = length(radial).div(max(0.01, R))
          const face = normalize(radial.add(u.mul(0.001)))
          const light = float(0.3).add(max(0.0, dot(face.negate(), normalize(vec3(-0.46, 0.83, 0.34)))).mul(0.7))
          const rock = cutNoise(innerP.mul(8.0))
          const layers = fract(h.mul(3.6).add(rock.mul(0.33)).add(slag.mul(0.14)))
          const steel = smoothstep(0.81, 0.96, layers).mul(smoothstep(0.68, 1.0, t))
          const grain2 = cutHash(floor(innerP.mul(48.0)))
          const rough = float(0.22).add(rock.mul(0.9)).add(grain2.mul(0.46))
          const isOpen = channelOpen.greaterThan(0.5)
          const fade = exp(channelLiner.negate().mul(isOpen.select(float(0.34), slug.select(float(0.86), float(0.74)))))
          const slabBand = isOpen.select(float(0.74).add(smoothstep(0.0, 0.10, abs(fract(innerP.y.div(0.88)).sub(0.5))).mul(0.26)), float(1.0))
          const matrix = mix(vec3(0.18, 0.165, 0.15), vec3(0.38, 0.45, 0.50), steel)
          const grooves = smoothstep(0.82, 0.98, cos(a.mul(11.0).add(rock.mul(4.41)).add(h.mul(0.44))))
          c.assign(matrix.mul(rough).mul(light).mul(slabBand).mul(isOpen.select(float(0.32), float(0.11)).add(fade.mul(isOpen.select(float(0.70), float(0.91)))))
            .add(vec3(0.084, 0.12, 0.14).mul(grooves).mul(light).mul(rough).mul(slug.select(float(0.77), float(0.32))).mul(smoothstep(0.42, 0.91, t)))
            .add(vec3(0.025, 0.036, 0.052).mul(float(0.11).add(steel.mul(0.61))).mul(rough)))
          cEmScale.assign(0.0)
          If(slug.not(), () => {
            glow.addAssign(float(0.16).add(smoothstep(0.38, 0.73, rock.add(grain2.mul(0.19))).mul(0.84)).mul(fade).mul(float(0.22).add(steel)).mul(float(0.35).add(t.mul(0.65))))
          })
        }).Else(() => {
          const chips = clamp(float(0.25).add(grain.mul(0.8)).add(chip.mul(0.4)), 0.0, 1.0)
          const freshW = fresh.mul(slug.select(float(0.93), float(0.4)))
          const flareKeep = float(1.0).sub(flare.mul(slug.select(float(0.89), float(0.61))))
          c.assign(mix(c, mix(vec3(0.028, 0.021, 0.018), vec3(0.29, 0.32, 0.31), chips.mul(chips)), freshW).mul(flareKeep))
          cEmScale.assign(cutEmScale.mul(float(1.0).sub(freshW)).mul(flareKeep))
        })
        const flux = hot.mul(glow.add(flare.mul(0.11))).mul(slug.select(float(0.21), float(1.0)))
        const rimFade = float(1.0).sub(smoothstep(0.02, float(0.27).add(R.mul(0.17)), rim))
        outCol.assign(mix(cutBase, c, rimFade))
        emScale.assign(mix(cutEmScale, cEmScale, rimFade))
        // Route molten HDR glow into emissiveNode so it stays self-lit
        // pre-tonemapping on lit PBR and Basic materials (matches WebGL2).
        outGlow.assign(vec3(2.65, 0.32, 0.035).mul(flux).add(vec3(2.14, 1.32, 0.48).mul(flux).mul(flux)).mul(rimFade))
      })
    })
    return TSL.mat3(outCol, outGlow, vec3(emScale, 0.0, 0.0))
  }, { name: 'brEval', type: skipFinish ? 'vec3' : 'mat3', inputs: brInputs })

  const callArgs = [point, boreEye]
  if (!isInterior) callArgs.push(TSL.select(frontFacing, float(1.0), float(0.0)))
  if (isInstance) callArgs.push(vCutSlot)
  if (isPiers) callArgs.push(vPierAnchor)
  if (isSurvey) callArgs.push(vDeckClass)
  if (hasTrimExpr) callArgs.push(vTrim)

  const origColor = material.colorNode || materialColor
  if (depth) {
    material.colorNode = evalBreachFn(...callArgs)
  } else if (isInterior) {
    material.colorNode = evalBreachFn(origColor.rgb, ...callArgs)
  } else {
    material.colorNode = Fn(() => {
      const res = evalBreachFn(origColor.rgb, ...callArgs).toVar()
      breachGlowProp.assign(res.element(1))
      if (breachEmScaleProp) breachEmScaleProp.assign(res.element(2).x)
      return res.element(0)
    })()
    if (breachEmScaleProp) {
      const origEmissive = material.emissiveNode || materialEmissive
      material.emissiveNode = origEmissive.mul(breachEmScaleProp).add(breachGlowProp)
    } else {
      material.emissiveNode = breachGlowProp
    }
  }
  material.userData.tslUniforms = { ...(material.userData.tslUniforms || {}), ...uniforms }
  material.needsUpdate = true
  return material
}

// A fracture stays anchored in world space when the survey replaces a
// procedural facade, the camera moves or the material drops to a lower LOD.
const fissures = /* glsl */`
  vec2 breachNoise(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
    q += dot(q,q.yzx+33.33);
    return fract((q.xx+q.yz)*q.zy);
  }

  ${channelFinish}
  vec3 breachFinish(vec3 base,vec3 point,vec2 mark) {
    if (mark.x+mark.y<=0.) return base;
    vec2 p = vec2(point.x+.83*point.z,point.y-.36*point.z+.29*point.x);
    float grain = breachNoise(floor(p*54.)).x;
    float chip = breachNoise(floor(p*9.)).y;
    // The inset and inner lip are opaque. Skip the wall crack search and
    // soot layer underneath the exposed steel and aggregate.
    if (channelEdge<=.02) return cutFinish(base,point,grain,chip);
    float rim = smoothstep(.09,.87,mark.y+.18*(chip-.5)+.1*(grain-.5));
    float damage = mark.x;
    float score = 0.;
    if (damage>.01 && distance(cameraPosition,point)<95.) {
      // The two closest cell centres describe a continuous branching seam.
      vec2 q = p*1.7+.082*sin(p.yx*14.)+.022*sin(p.xy*39.);
      vec2 nearest = vec2(9.);
      for (int j=-1;j<=1;j++) {
        for (int i=-1;i<=1;i++) {
          vec2 b = vec2(float(i),float(j));
          vec2 delta = b+.08+.84*breachNoise(floor(q)+b)-fract(q);
          float d = dot(delta,delta);
          nearest = vec2(min(d,nearest.x),min(max(d,nearest.x),nearest.y));
        }
      }
      score = (1.-smoothstep(.012,.049+.087*damage,nearest.y-nearest.x))
               *smoothstep(.064,.77,damage+.24*(chip-.5));
    }
    float burnt = max(rim,damage*(.52+.28*chip));
    vec3 soot = mix(vec3(.036,.032,.029),vec3(.13,.105,.078),grain*chip);
    vec3 stone = mix(base,soot,burnt);
    vec3 cracked = mix(stone,vec3(.026,.024,.021),.55*score);
    float pitCore = smoothstep(1.08,1.32,mark.y+.08*(chip-.5));
    vec3 burned = mix(cracked,vec3(.011,.010,.010)*(.75+.5*grain),pitCore);
    return channelEdge<2. ? cutFinish(burned,point,grain,chip) : burned;
  }
`

const projection = /* glsl */`
  #include <project_vertex>
  vec4 breachVertex = vec4(transformed,1.);
  #ifdef USE_BATCHING
    breachVertex = batchingMatrix * breachVertex;
  #endif
  #ifdef USE_INSTANCING
    breachVertex = instanceMatrix * breachVertex;
  #endif
  vBreachPoint = (modelMatrix * breachVertex).xyz;
`

function inject(shader,uniforms,position,trim,depth,deck) {
  Object.assign(shader.uniforms,uniforms)
  let prefix=deck==='fixture' ? '#define BREACH_FIXTURE\n' : deck ? '#define BREACH_DECK\n' : ''
  if (deck==='viaduct') {
    const varying='varying vec2 vPierAnchor;\n'
    prefix+='#define BREACH_PIERS\n'+varying
    shader.vertexShader=varying+'attribute vec2 pierAnchor;\n'+
      shader.vertexShader.replace('#include <project_vertex>', 'vPierAnchor=pierAnchor;\n#include <project_vertex>')
  }
  if (deck==='survey') {
    const varying='varying float vDeckClass;\n'
    prefix+='#define BREACH_SURVEY\n'+varying
    shader.vertexShader=varying+(depth?'attribute float surfaceClass;\n':'')+
      shader.vertexShader.replace('#include <project_vertex>', 'vDeckClass=surfaceClass;\n#include <project_vertex>')
  }
  if (position==='vCutLocal') {
    // The object can turn, pitch, sink or move between LOD batches without
    // re-uploading world coordinates for any of its holes.
    prefix='#define BREACH_INSTANCE\nvarying vec3 vCutLocal,vCutEye; varying float vCutSlot;\n'
    shader.vertexShader=prefix+'attribute float cutSlot;\n'+shader.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      #ifdef USE_INSTANCING
        vCutSlot=cutSlot;
        vCutLocal=vec3(0.);
        vCutEye=vec3(0.);
        if(cutSlot>.5) {
          mat4 cutTransform=modelMatrix*instanceMatrix;
          float cutScale=max(.0001,length(cutTransform[0].xyz));
          vCutLocal=transformed*cutScale;
          vCutEye=(cameraPosition-cutTransform[3].xyz)*mat3(cutTransform)/cutScale;
        }
      #else
        vCutSlot=0.;
        vCutLocal=position;
        vCutEye=cameraPosition;
      #endif
    `)
  } else if (!position) {
    position = 'vBreachPoint'
    const varying = 'varying vec3 vBreachPoint;\n'
    shader.vertexShader = varying+shader.vertexShader.replace('#include <project_vertex>',projection)
    shader.fragmentShader = varying+shader.fragmentShader
  }
  // Compute and consume the cut in one scope. A live mouth, direction,
  // heat and lining across the entire PBR pass can spill registers even
  // for pixels on the intact side of the city.
  const lookup=`vec2 surfaceDamage = breachAt(${position},${trim});`
  const tone='#include <tonemapping_fragment>'
  let source=shader.fragmentShader
  // The survey samples its UV derivatives before the cut. A missing pane
  // or opaque bore wall needs no interior, glass or reflection lighting.
  const facade='/* before facade lighting */'
  const early=deck==='survey' && !depth && source.includes(facade)
  if (early) source=source.replace(facade,`${lookup}
        if (channelEdge>=0.)`)
  shader.fragmentShader = prefix+breachLookup+(depth ? '' : fissures)+(
    depth || !source.includes(tone)
      ? source.replace(/void\s+main\s*\(\s*\)\s*\{/, `$&\n ${lookup}`)
      : source.replace(tone,`
          ${early ? '' : lookup}
          gl_FragColor.rgb = breachFinish(gl_FragColor.rgb,${position},surfaceDamage);
          ${tone}`))
}

// The simulation owns the chunks. A scene has a single index, shared by
// survey levels, decorative trim, actual shadows and the reflection pass.
export function createBreachField(scene) {
  if (scene.userData.breachField) return scene.userData.breachField
  const index = breachIndex(chunkById)
  const patched = new WeakSet()
  function patch(material,position,trim='false',deck=false,instObject=null) {
    if (patched.has(material)) return material
    patched.add(material)
    const rt = tslRt()
    if (rt && material?.isNodeMaterial) {
      return patchBreachNodeMaterial(rt, material, index.uniforms, position, trim, deck, !!material.userData?.isBreachDepth)
    }
    const original = material.onBeforeCompile
    const key = material.customProgramCacheKey()+'|breach-'+(position ?? 'world')+'-'+trim+'-'+deck
    material.onBeforeCompile = function(shader,renderer) {
      original.call(this,shader,renderer)
      inject(shader,index.uniforms,position,trim,this.isMeshDepthMaterial || this.defines?.BREACH_INTERIOR,deck)
    }
    material.customProgramCacheKey = () => key
    material.needsUpdate = true
    return material
  }
  function makeDepthMat() {
    const rt = tslRt()
    if (rt) {
      const m = new rt.WebGPU.MeshBasicNodeMaterial()
      m.userData.isBreachDepth = true
      return m
    }
    return new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  }
  function mesh(object,position,overhang=false,deck=false) {
    // Survey shells can include an antenna above the highest occupied slab.
    // Clip that overhang in the same way for lighting and visible geometry.
    patch(object.material,position,overhang,deck)
    // The mesh owns this depth material and disposes it with its surface.
    object.customDepthMaterial ??= makeDepthMat()
    patch(object.customDepthMaterial,undefined,overhang,deck)
    return object
  }
  function instances(object) {
    const slots = new InstancedBufferAttribute(new Float32Array(object.instanceMatrix.count),1)
      .setUsage(DynamicDrawUsage)
    object.geometry.setAttribute('cutSlot',slots)
    patch(object.material,'vCutLocal','false',false,object)
    if (object.castShadow) {
      object.customDepthMaterial ??= makeDepthMat()
      patch(object.customDepthMaterial,'vCutLocal','false',false,object)
      object.addEventListener('dispose',()=>object.customDepthMaterial.dispose())
    }
    object.userData.bindCut = (slot,id) => {
      const ptr = index.instances.get(id) ?? 0
      if (slots.array[slot]===ptr) return
      slots.array[slot]=ptr
      // A culled batch may not upload for many frames. Coalesce changes
      // in one range so offscreen instance reordering cannot grow a list.
      const range=slots.updateRanges[0]
      if (range) {
        const end=Math.max(range.start+range.count,slot+1)
        range.start=Math.min(slot,range.start)
        range.count=end-range.start
      } else slots.addUpdateRange(slot,1)
      slots.needsUpdate=true
    }
  }
  function dispose() {
    index.dispose()
    if (scene.userData.breachField===api) delete scene.userData.breachField
  }
  function update(state,events) {
    const rows=state?.damageChunks
    index.update(fixtureDamage(rows)?.display??rows,state?.time,events??state?.events)
  }
  const api = { patch,mesh,instances,update,dispose }
  scene.userData.breachField = api
  return api
}
