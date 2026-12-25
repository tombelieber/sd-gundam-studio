import { atPlantation, junctionGrade, plantationShoulder } from './findlay-junction.mjs'
import { nearCableRail } from "./tram-verge.mjs"
import { austinGrade } from './austin-grade.mjs'
import { buildTrunkGeometry } from './terrain-forks.mjs'
import * as T from 'three'
import { syncInstStorage, uploadRange } from './zero-copy.mjs'
import { boughs } from './terrain-boughs.mjs'
import { terrainHeight } from './terrain-height.mjs'

const MAX_TRUNKS_HIGH = 540
const MAX_TRUNKS_MED = 210
const MAX_BOUGHS_HIGH = 384
const MAX_BOUGHS_MED = 176
const MAX_D2 = 94 * 94
const FADE_NEAR2 = 53 * 53

const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

const byDist = (a, b) => a.d2 - b.d2

const writeMatrix = (arr, offset, x, y, z, ca, sa, sx, sy, sz) => {
  arr[offset] = ca * sx
  arr[offset + 1] = 0
  arr[offset + 2] = -sa * sx
  arr[offset + 3] = 0
  arr[offset + 4] = 0
  arr[offset + 5] = sy
  arr[offset + 6] = 0
  arr[offset + 7] = 0
  arr[offset + 8] = sa * sz
  arr[offset + 9] = 0
  arr[offset + 10] = ca * sz
  arr[offset + 11] = 0
  arr[offset + 12] = x
  arr[offset + 13] = y
  arr[offset + 14] = z
  arr[offset + 15] = 1
}


export function understorey(breeze, sunlight) {
  const eye = new T.Vector3(9999, 9999, 9999)
  const mesh = new T.Group()
  mesh.visible = false
  mesh.userData.noReflection = true

  const tmpColor = new T.Color()
  const trunks = new T.InstancedMesh(
    buildTrunkGeometry(),
    new T.MeshLambertMaterial({ color: 0xffffff }),
    MAX_TRUNKS_HIGH
  )
  trunks.name = 'Hardwood trunks and forks'
  // Pre-seed index 0 identity matrix & instanceColor so boot/Hangar compileAsync
  // compiles with USE_INSTANCING_COLOR matching the live runtime shader key.
  writeMatrix(trunks.instanceMatrix.array, 0, 0, 0, 0, 1, 0, 1, 1, 1)
  trunks.setColorAt(0, tmpColor.setRGB(1, 1, 1))
  trunks.count = 0
  trunks.visible = false
  trunks.frustumCulled = false
  trunks.userData.noReflection = true
  trunks.instanceMatrix.setUsage(T.DynamicDrawUsage)
  if (trunks.instanceColor) trunks.instanceColor.setUsage(T.DynamicDrawUsage)
  mesh.add(trunks)
  let trunkColorDynamic = Boolean(trunks.instanceColor)
  let leafColorDynamic = false

  let leaves = null
  const ensureLeaves = () => {
    if (!leaves) {
      leaves = boughs(MAX_BOUGHS_HIGH, breeze, sunlight)
      writeMatrix(leaves.instanceMatrix.array, 0, 0, 0, 0, 1, 0, 1, 1, 1)
      leaves.setColorAt(0, tmpColor.setRGB(1, 1, 1))
      leaves.count = 0
      leaves.visible = false
      leaves.frustumCulled = false
      leaves.userData.noReflection = true
      leaves.instanceMatrix.setUsage(T.DynamicDrawUsage)
      if (leaves.instanceColor) {
        leaves.instanceColor.setUsage(T.DynamicDrawUsage)
        leafColorDynamic = true
      }
      mesh.add(leaves)
    }
    return leaves
  }
  mesh.userData.ensureUnderstorey = ensureLeaves

  let graded = false
  let raised = false
  const pool = []
  const candidates = []
  let touchPosCap = 4096
  let touchPosDst = new Int32Array(touchPosCap)
  let touchPosSrc = new Int32Array(touchPosCap)
  let touchPosCount = 0
  let touchColCap = 1024
  let touchColDst = new Int32Array(touchColCap)
  let touchColSrc = new Int32Array(touchColCap)
  let touchColCount = 0
  const lastDirtyBounds = { minPos: Infinity, maxPos: -1, minCol: Infinity, maxCol: -1 }
  const restoredBounds = { minPos: Infinity, maxPos: -1, minCol: Infinity, maxCol: -1 }

  const recordPosTouch = (p, s) => {
    if (touchPosCount >= touchPosCap) {
      touchPosCap *= 2
      const nextDst = new Int32Array(touchPosCap)
      const nextSrc = new Int32Array(touchPosCap)
      nextDst.set(touchPosDst)
      nextSrc.set(touchPosSrc)
      touchPosDst = nextDst
      touchPosSrc = nextSrc
    }
    touchPosDst[touchPosCount] = p
    touchPosSrc[touchPosCount] = s
    touchPosCount++
    if (p < lastDirtyBounds.minPos) lastDirtyBounds.minPos = p
    if (p > lastDirtyBounds.maxPos) lastDirtyBounds.maxPos = p
  }

  const recordColTouch = (p, s) => {
    if (touchColCount >= touchColCap) {
      touchColCap *= 2
      const nextDst = new Int32Array(touchColCap)
      const nextSrc = new Int32Array(touchColCap)
      nextDst.set(touchColDst)
      nextSrc.set(touchColSrc)
      touchColDst = nextDst
      touchColSrc = nextSrc
    }
    touchColDst[touchColCount] = p
    touchColSrc[touchColCount] = s
    touchColCount++
    if (p < lastDirtyBounds.minCol) lastDirtyBounds.minCol = p
    if (p > lastDirtyBounds.maxCol) lastDirtyBounds.maxCol = p
  }

  const resetTouches = () => {
    touchPosCount = 0
    touchColCount = 0
    lastDirtyBounds.minPos = Infinity
    lastDirtyBounds.maxPos = -1
    lastDirtyBounds.minCol = Infinity
    lastDirtyBounds.maxCol = -1
  }

  const restoreTouches = (posArr, posSrc, colArr, colSrc) => {
    let minPos = Infinity, maxPos = -1, minCol = Infinity, maxCol = -1
    for (let i = 0; i < touchPosCount; i++) {
      const p = touchPosDst[i], s = touchPosSrc[i]
      const p4 = p * 4, s4 = s * 4
      posArr[p4] = posSrc[s4]
      posArr[p4 + 1] = posSrc[s4 + 1]
      posArr[p4 + 2] = posSrc[s4 + 2]
      posArr[p4 + 3] = posSrc[s4 + 3]
      if (p < minPos) minPos = p
      if (p > maxPos) maxPos = p
    }
    for (let i = 0; i < touchColCount; i++) {
      const p = touchColDst[i], s = touchColSrc[i]
      const p3 = p * 3, s3 = s * 3
      colArr[p3] = colSrc[s3]
      colArr[p3 + 1] = colSrc[s3 + 1]
      colArr[p3 + 2] = colSrc[s3 + 2]
      if (p < minCol) minCol = p
      if (p > maxCol) maxCol = p
    }
    touchPosCount = 0
    touchColCount = 0
    restoredBounds.minPos = minPos
    restoredBounds.maxPos = maxPos
    restoredBounds.minCol = minCol
    restoredBounds.maxCol = maxCol
    return restoredBounds
  }

  const hide = () => {
    trunks.count = 0
    trunks.visible = false
    if (leaves) {
      leaves.count = 0
      leaves.visible = false
    }
    mesh.visible = false
  }

  const surveyPeak = (active, id = 17) => {
    if (id === 19) raised = Boolean(active)
    else graded = Boolean(active)
  }

  const update = (layout, patches, camera, quality, n) => {
    eye.copy(camera.position)
    lastDirtyBounds.minPos = Infinity
    lastDirtyBounds.maxPos = -1
    lastDirtyBounds.minCol = Infinity
    lastDirtyBounds.maxCol = -1

    const posSrc = layout[0].src
    const posArr = layout[0].attr.array
    const colSrc = layout[1].src
    const colArr = layout[1].attr.array
    const shdSrc = layout[2].src
    const shdArr = layout[2].attr.array

    const active = quality > 0
    const ex = eye.x
    const ey = eye.y
    const ez = eye.z
    let cursor = 0
    let candCount = 0

    const tileList = Array.isArray(patches) ? patches : Array.from(patches.values())
    for (let t = 0; t < tileList.length; t++) {
      const tile = tileList[t]
      const vis = tile.visible | 0
      if (vis <= 0) continue
      const base = cursor
      cursor += vis

      const sphere = tile.sphere
      const nearTile = active && (!sphere || sphere.distanceToPoint(eye) < 96)
      const peakTile = graded && (
        !sphere ||
        (Math.abs(sphere.center.x + 340) <= 20 + sphere.radius &&
          Math.abs(sphere.center.z - 450) <= 26 + sphere.radius)
      )
      const austinTile = raised && (!sphere || (Math.abs(sphere.center.x + 415) <= 15 + sphere.radius && Math.abs(sphere.center.z - 414) <= 14 + sphere.radius))
      const railTile = graded && (!sphere || (Math.abs(sphere.center.x + 250) <= 96 + sphere.radius && Math.abs(sphere.center.z - 375) <= 79 + sphere.radius))
      if (!nearTile && !peakTile && !austinTile && !railTile) continue

      const from = tile.from
      for (let k = 0; k < vis; k++) {
        const s = from + k
        const p = base + k
        const s4 = s * 4
        let x = posSrc[s4]
        let y = posSrc[s4 + 1]
        let z = posSrc[s4 + 2]
        if (railTile && atPlantation(x,z,posSrc[s4 + 3])) {
          y -= terrainHeight(x,z)
          const place=plantationShoulder(x)
          recordPosTouch(p, s)
          x=posArr[p*4]=place[0]
          z=posArr[p*4+2]=place[1]
          y += terrainHeight(x,z)
        }
        if (railTile && nearCableRail(x, z, posSrc[s4 + 3])) {
          // The compacted crown buffer is restored per touch record or full rebuild.
          recordPosTouch(p, s)
          posArr[p * 4 + 3] = 0
          continue
        }

        if ((peakTile && x > -360 && x < -320 && z > 424 && z < 476) ||
            (railTile && x > -312 && x < -296 && z > 444 && z < 456)) {
          y += junctionGrade(x, z) - terrainHeight(x, z)
          recordPosTouch(p, s)
          posArr[p * 4 + 1] = y
        }

        if (austinTile && x > -430 && x < -400 && z > 400 && z < 428) {
          y += Math.max(0, austinGrade(x, z) - terrainHeight(x, z))
          recordPosTouch(p, s)
          posArr[p * 4 + 1] = y
        }
        if (nearTile) {
          const dx = x - ex
          const dy = y - ey
          const dz = z - ez
          const d2 = dx * dx + dy * dy + dz * dz
          if (d2 < MAX_D2) {
            let c = pool[candCount]
            if (!c) {
              c = { s: 0, p: 0, x: 0, y: 0, z: 0, r: 0, d2: 0 }
              pool[candCount] = c
            }
            c.s = s
            c.p = p
            c.x = x
            c.y = y
            c.z = z
            c.r = posSrc[s4 + 3]
            c.d2 = d2
            candidates[candCount++] = c
          }
        }
      }
    }

    if (!active || candCount === 0) {
      hide()
      return n
    }

    candidates.length = candCount
    if (candCount > 1) candidates.sort(byDist)

    const high = quality > 1
    const maxTrunks = high ? MAX_TRUNKS_HIGH : MAX_TRUNKS_MED
    const maxBoughs = high ? MAX_BOUGHS_HIGH : MAX_BOUGHS_MED
    const trunkLimit = candCount < maxTrunks ? candCount : maxTrunks
    const cap = Math.min(
      (posArr.length / 4) | 0,
      (colArr.length / 3) | 0,
      (shdArr.length / 2) | 0
    )

    const sv = sunlight && sunlight.value
    const sunX = sv ? sv.x : 0.6
    const sunY = sv ? sv.y : 0.6
    const sunZ = sv ? sv.z : 0.5
    const sunW = sv ? Math.max(0, Math.min(1, sv.w)) : 1
    const sunSlope = sunY / Math.max(Math.hypot(sunX, sunZ), 1e-4)

    const trunkMatArr = trunks.instanceMatrix.array
    let trunkCount = 0
    let boughCount = 0
    let out = n

    for (let i = 0; i < trunkLimit; i++) {
      const c = candidates[i]
      const s = c.s
      const p = c.p
      const x = c.x
      const y = c.y
      const z = c.z
      const r = c.r
      const d2 = c.d2

      const distFade = 1 - smoothstep(FADE_NEAR2, MAX_D2, d2)
      const trunkRank = 1 - smoothstep(maxTrunks * 0.75, maxTrunks, i)
      const trunkFade = distFade * trunkRank

      const angle = x * 1.81 - z * 0.328
      const seed = x * 0.73 + z * 1.37
      const ca = Math.cos(angle)
      const sa = Math.sin(angle)
      const h1 = Math.sin(seed * 1.9)
      const h2 = Math.cos(seed * 2.7)
      const h3 = Math.sin(seed * 3.7)

      const s2 = s * 2
      const s3 = s * 3
      const cr = colSrc[s3]
      const cg = colSrc[s3 + 1]
      const cb = colSrc[s3 + 2]
      const shdX = shdSrc[s2]
      const shdY = shdSrc[s2 + 1]

      const occ = sunX >= 0 ? shdX : shdY
      const visSun = smoothstep(occ - 0.08, occ + 0.14, sunSlope)
      const sunLit = 1 - (1 - visSun) * 0.48 * sunW

      writeMatrix(
        trunkMatArr,
        trunkCount * 16,
        x,
        y,
        z,
        ca,
        sa,
        r * (0.9 + 0.18 * h1) * trunkFade,
        r * (0.94 + 0.12 * h3),
        r * (0.9 + 0.18 * h2) * trunkFade
      )
      const bv = (0.9 + 0.14 * h2) * sunLit
      tmpColor.setRGB(0.048 * bv, 0.036 * bv, 0.025 * bv)
      trunks.setColorAt(trunkCount, tmpColor)
      trunkCount++

      const inRidge = x > -535 && x < -230 && z > 223 && z < 550
      if (inRidge) {
        if (r > 0.53 && boughCount < maxBoughs) {
          const dist = Math.sqrt(d2)
          const boughRank = 1 - smoothstep(maxBoughs * 0.75, maxBoughs, boughCount)
          const lod = (1 - smoothstep(35, 73, dist)) * boughRank
          const leafFade = distFade * boughRank

          if (leafFade > 0.005) {
            ensureLeaves()

            writeMatrix(
              leaves.instanceMatrix.array,
              boughCount * 16,
              x,
              y,
              z,
              ca,
              sa,
              r * (0.95 + 0.1 * h2) * leafFade,
              r * (0.94 + 0.12 * h1) * leafFade,
              r * (0.95 + 0.1 * h3) * leafFade
            )

            const fv1 = Math.sin(x * 0.173 + z * 0.219)
            const fv2 = Math.cos(x * 0.311 - z * 0.147)
            const baseR = cr > 0 ? cr : 0.055
            const baseG = cg > 0 ? cg : 0.095
            const baseB = cb > 0 ? cb : 0.028
            tmpColor.setRGB(
              Math.max(0.008, baseR * (1.34 + 0.18 * fv1 + 0.04 * fv2) * sunLit),
              Math.max(0.012, baseG * (1.04 + 0.11 * fv1 - 0.03 * fv2) * sunLit),
              Math.max(0.004, baseB * (1.04 - 0.13 * fv1 - 0.05 * fv2) * sunLit)
            )
            leaves.setColorAt(boughCount, tmpColor)

            if (lod > 0) {
              const shrink = 0.34 + 0.12 * (0.5 + 0.5 * h3)
              recordPosTouch(p, s)
              posArr[p * 4 + 3] = r * (1 - shrink * lod)
              const dark = 1 - 0.31 * lod
              const p3 = p * 3
              recordColTouch(p, s)
              colArr[p3] = cr * dark
              colArr[p3 + 1] = cg * dark
              colArr[p3 + 2] = cb * dark
            }
            boughCount++
          }
        }
      } else if (trunkFade > 0.01 && out + 6 <= cap) {
        for (let j = 0; j < 6; j++) {
          const az = angle + j * 2.4
          const sr = r * (0.33 + 0.14 * Math.sin(seed + j)) * trunkFade
          const reach = r * (0.60 + 0.16 * Math.sin(seed * 5 + j))
          const o4 = out * 4
          const o3 = out * 3
          const o2 = out * 2
          posArr[o4] = x + Math.cos(az) * reach
          posArr[o4 + 1] = y + r * (0.29 + 0.24 * Math.cos(angle - j))
          posArr[o4 + 2] = z + Math.sin(az) * reach
          posArr[o4 + 3] = sr
          const cv = 0.94 + 0.08 * Math.sin(seed * 2.3 + j * 1.7)
          colArr[o3] = cr * cv
          colArr[o3 + 1] = cg * (cv + 0.02)
          colArr[o3 + 2] = cb * (cv - 0.02)
          shdArr[o2] = shdX
          shdArr[o2 + 1] = shdY
          out++
        }
      }
    }

    trunks.count = trunkCount
    trunks.visible = trunkCount > 0
    if (trunkCount > 0) {
      uploadRange(trunks.instanceMatrix, trunkCount * 16)
      if (trunks.instanceColor) {
        if (!trunkColorDynamic) { trunks.instanceColor.setUsage(T.DynamicDrawUsage); trunkColorDynamic = true }
        uploadRange(trunks.instanceColor, trunkCount * 3)
      }
    }

    if (leaves) {
      leaves.count = boughCount
      leaves.visible = boughCount > 0
      if (boughCount > 0) {
        uploadRange(leaves.instanceMatrix, boughCount * 16)
        // WebGPU boughs sway from the read-only storage mirror (_wgInstStorage). Three.js
        // version-gates that attribute separately, so it must get its own ranged upload or
        // every Peak bough keeps the zero matrices baked in at Hangar prewarm.
        syncInstStorage(leaves, boughCount * 16)
        if (leaves.instanceColor) {
          if (!leafColorDynamic) { leaves.instanceColor.setUsage(T.DynamicDrawUsage); leafColorDynamic = true }
          uploadRange(leaves.instanceColor, boughCount * 3)
        }
      }
    }

    mesh.visible = trunkCount > 0 || boughCount > 0
    return out
  }

  return { mesh, eye, update, surveyPeak, resetTouches, restoreTouches, lastDirtyBounds }
}
