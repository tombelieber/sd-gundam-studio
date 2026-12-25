// Parameterized Studio HDR VFX & D8 Damage Sparks/Smoke building blocks (D5 + D8).
// Zero unit bone names or hardcoded unit IDs: every block reads node names,
// colors, and radii purely from unit.spec.json vfxBindings & sockets.
import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'

export const VFX_BLOCK_TYPES = Object.freeze([
  'volumetricBeam',
  'slashArc',
  'hexShield',
  'wingEmission',
  'thrusterPlume',
  'damageSparks',
])

const MAX_DAMAGE_SPARKS = 96
const MAX_DAMAGE_SMOKE = 48

function parseHexColor(hex, fallback = 0xffba52) {
  if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) {
    return parseInt(hex.slice(1), 16)
  }
  return fallback
}

/**
 * Resolve a unit's parameterized VFX binding descriptor with safe defaults.
 */
export function resolveVfxBinding(spec, key) {
  const b = spec?.vfxBindings?.[key]
  if (!b || typeof b !== 'object') return null
  return {
    block: b.block || 'volumetricBeam',
    color: b.color || '#68e4ff',
    radius: Number.isFinite(b.radius) ? b.radius : 0.24,
    socket: b.socket || null,
    sockets: Array.isArray(b.sockets) ? b.sockets : (b.socket ? [b.socket] : []),
    style: b.style || 'mint',
    nodes: Array.isArray(b.nodes) ? b.nodes : [],
    palette: b.palette || 'cobalt-aurora',
  }
}

/**
 * Resolve wing emission bones directly from Cartridge capabilities.wingEmission
 * (never hardcodes Veil0..3 or Vane0..3).
 */
export function resolveWingEmissionNodes(byName, spec) {
  const cfg = spec?.capabilities?.wingEmission
  if (!cfg || !Array.isArray(cfg.nodes) || !byName) return []
  const out = []
  for (let i = 0; i < cfg.nodes.length; i++) {
    const name = cfg.nodes[i]
    const node = byName[name]
    if (node) out.push({ name, node, index: i })
  }
  return out
}

/**
 * Resolve thruster exhaust nozzle nodes from Cartridge sockets or rig attributes.
 */
export function resolveThrusterNodes(byName, spec) {
  if (!byName) return []
  const listed = spec?.sockets?.thrusters
  if (Array.isArray(listed) && listed.length) {
    return listed.map(n => byName[n]).filter(Boolean)
  }
  const out = []
  for (const key of Object.keys(byName)) {
    if (/^(?:Jet|Sole|Vernier|Calf)/.test(key) && byName[key]) out.push(byName[key])
  }
  return out
}

/**
 * Pre-allocated D8 Tier 2 (<35% HP) 3D electrical sparks & dark smoke particle pool.
 * Allocated once before lightRig.connect() / warmBoot() so maxProgramsDelta === 0
 * and zero mid-combat heap allocations occur.
 */
export function createDamageVfxPool(scene, { maxSparks = MAX_DAMAGE_SPARKS, maxSmoke = MAX_DAMAGE_SMOKE } = {}) {
  const sparkPos = new Float32Array(maxSparks * 3)
  const sparkCol = new Float32Array(maxSparks * 3)
  const sparkVel = new Float32Array(maxSparks * 3)
  const sparkAge = new Float32Array(maxSparks)
  const sparkLife = new Float32Array(maxSparks)
  const sparkGeo = new T.BufferGeometry()
  const sparkPosAttr = new T.BufferAttribute(sparkPos, 3).setUsage(T.DynamicDrawUsage)
  const sparkColAttr = new T.BufferAttribute(sparkCol, 3).setUsage(T.DynamicDrawUsage)
  sparkGeo.setAttribute('position', sparkPosAttr)
  sparkGeo.setAttribute('color', sparkColAttr)
  sparkGeo.setDrawRange(0, 0)
  const sparkMat = new T.PointsMaterial({
    size: 0.28,
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: T.AdditiveBlending,
    sizeAttenuation: true,
  })
  const sparkPoints = new T.Points(sparkGeo, sparkMat)
  sparkPoints.name = 'DamageSparksPool'
  sparkPoints.frustumCulled = false
  sparkPoints.visible = false
  sparkPoints.renderOrder = 28

  const smokePos = new Float32Array(maxSmoke * 3)
  const smokeCol = new Float32Array(maxSmoke * 3)
  const smokeVel = new Float32Array(maxSmoke * 3)
  const smokeAge = new Float32Array(maxSmoke)
  const smokeLife = new Float32Array(maxSmoke)
  const smokeGeo = new T.BufferGeometry()
  const smokePosAttr = new T.BufferAttribute(smokePos, 3).setUsage(T.DynamicDrawUsage)
  const smokeColAttr = new T.BufferAttribute(smokeCol, 3).setUsage(T.DynamicDrawUsage)
  smokeGeo.setAttribute('position', smokePosAttr)
  smokeGeo.setAttribute('color', smokeColAttr)
  smokeGeo.setDrawRange(0, 0)
  const smokeMat = new T.PointsMaterial({
    size: 1.15,
    vertexColors: true,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
    blending: T.NormalBlending,
    sizeAttenuation: true,
  })
  const smokePoints = new T.Points(smokeGeo, smokeMat)
  smokePoints.name = 'DamageSmokePool'
  smokePoints.frustumCulled = false
  smokePoints.visible = false
  smokePoints.renderOrder = 27

  if (scene) {
    scene.add(sparkPoints)
    scene.add(smokePoints)
  }

  let sparkCursor = 0
  let smokeCursor = 0
  let sparkCount = 0
  let smokeCount = 0
  let seed = 0x9e3779b9
  const tmpColor = new T.Color()
  const nextRand = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  function spawnSpark(x, y, z, colorHex = '#ffba52', burst = 1) {
    tmpColor.setHex(parseHexColor(colorHex, 0xffba52))
    for (let i = 0; i < burst; i++) {
      const idx = sparkCursor
      sparkCursor = (sparkCursor + 1) % maxSparks
      if (sparkCount < maxSparks) sparkCount++
      const o3 = idx * 3
      sparkPos[o3] = x + (nextRand() - 0.5) * 0.28
      sparkPos[o3 + 1] = y + (nextRand() - 0.5) * 0.28
      sparkPos[o3 + 2] = z + (nextRand() - 0.5) * 0.28
      sparkVel[o3] = (nextRand() - 0.5) * 7.2
      sparkVel[o3 + 1] = 1.8 + nextRand() * 4.8
      sparkVel[o3 + 2] = (nextRand() - 0.5) * 7.2
      sparkCol[o3] = tmpColor.r
      sparkCol[o3 + 1] = tmpColor.g
      sparkCol[o3 + 2] = tmpColor.b
      sparkAge[idx] = 0
      sparkLife[idx] = 0.16 + nextRand() * 0.24
    }
  }

  function spawnSmoke(x, y, z, shade = 0.08) {
    const idx = smokeCursor
    smokeCursor = (smokeCursor + 1) % maxSmoke
    if (smokeCount < maxSmoke) smokeCount++
    const o3 = idx * 3
    smokePos[o3] = x + (nextRand() - 0.5) * 0.42
    smokePos[o3 + 1] = y + (nextRand() - 0.5) * 0.25
    smokePos[o3 + 2] = z + (nextRand() - 0.5) * 0.42
    smokeVel[o3] = (nextRand() - 0.5) * 1.4
    smokeVel[o3 + 1] = 2.4 + nextRand() * 1.8
    smokeVel[o3 + 2] = (nextRand() - 0.5) * 1.4
    smokeCol[o3] = shade
    smokeCol[o3 + 1] = shade * 0.96
    smokeCol[o3 + 2] = shade * 0.92
    smokeAge[idx] = 0
    smokeLife[idx] = 0.65 + nextRand() * 0.55
  }

  function step(dt) {
    const h = Math.max(0, Math.min(0.05, Number.isFinite(dt) ? dt : 1 / 60))
    let aliveSparks = 0
    for (let i = 0; i < sparkCount; i++) {
      if (sparkAge[i] >= sparkLife[i]) continue
      sparkAge[i] += h
      if (sparkAge[i] >= sparkLife[i]) {
        sparkCol[i * 3] = sparkCol[i * 3 + 1] = sparkCol[i * 3 + 2] = 0
        continue
      }
      const o3 = i * 3
      sparkVel[o3 + 1] -= 9.8 * h
      sparkPos[o3] += sparkVel[o3] * h
      sparkPos[o3 + 1] += sparkVel[o3 + 1] * h
      sparkPos[o3 + 2] += sparkVel[o3 + 2] * h
      const fade = 1 - sparkAge[i] / sparkLife[i]
      sparkCol[o3] *= Math.max(0.82, fade)
      sparkCol[o3 + 1] *= Math.max(0.76, fade)
      sparkCol[o3 + 2] *= Math.max(0.62, fade)
      aliveSparks++
    }
    sparkPoints.visible = aliveSparks > 0
    if (sparkCount > 0 && aliveSparks > 0) {
      sparkGeo.setDrawRange(0, sparkCount)
      uploadRange(sparkPosAttr, sparkCount * 3)
      uploadRange(sparkColAttr, sparkCount * 3)
    }

    let aliveSmoke = 0
    for (let i = 0; i < smokeCount; i++) {
      if (smokeAge[i] >= smokeLife[i]) continue
      smokeAge[i] += h
      if (smokeAge[i] >= smokeLife[i]) {
        smokeCol[i * 3] = smokeCol[i * 3 + 1] = smokeCol[i * 3 + 2] = 0
        continue
      }
      const o3 = i * 3
      smokePos[o3] += smokeVel[o3] * h
      smokePos[o3 + 1] += smokeVel[o3 + 1] * h
      smokePos[o3 + 2] += smokeVel[o3 + 2] * h
      aliveSmoke++
    }
    smokePoints.visible = aliveSmoke > 0
    if (smokeCount > 0 && aliveSmoke > 0) {
      smokeGeo.setDrawRange(0, smokeCount)
      uploadRange(smokePosAttr, smokeCount * 3)
      uploadRange(smokeColAttr, smokeCount * 3)
    }
    return { aliveSparks, aliveSmoke }
  }

  function clear() {
    sparkAge.fill(99)
    smokeAge.fill(99)
    sparkCount = smokeCount = sparkCursor = smokeCursor = 0
    sparkPoints.visible = smokePoints.visible = false
    sparkGeo.setDrawRange(0, 0)
    smokeGeo.setDrawRange(0, 0)
  }

  function dispose() {
    sparkPoints.removeFromParent()
    smokePoints.removeFromParent()
    sparkGeo.dispose()
    smokeGeo.dispose()
    sparkMat.dispose()
    smokeMat.dispose()
  }

  return {
    sparkPoints,
    smokePoints,
    spawnSpark,
    spawnSmoke,
    step,
    clear,
    dispose,
    get alive() { return sparkPoints.visible || smokePoints.visible },
  }
}
