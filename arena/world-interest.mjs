import { damageChanges } from './network-damage.mjs'
import { prepareC2State } from './network-binary.mjs'
import { encodeOpenWorldFrame, encodePilotName, encodePilotSlice } from './network-binary-ow.mjs'
import { SNIPER_INTEREST_RANGE, SNIPER_WEAPON, inSniperCone, sniperStateOf } from './sniper-scope.mjs'

// Spatial relevance tiers (world units; 1 unit = 5 m in HUD scale).
// Near pilots + active threats receive full 60 Hz updates; mid-range pilots
// receive 20 Hz; horizon pilots receive 6 Hz; beyond 520 units are marked
// distant (distinct from empty/vacant seats) with 30-unit approach hysteresis.
export const NEAR_RADIUS = 95
export const MID_RADIUS = 240
export const FAR_RADIUS = 520
export const REENTER_RADIUS = 490
export const EVENT_RADIUS = 220
export const FRACTURE_RADIUS = 260

const MAX_NEAR_60HZ = 14
const MAX_CLUSTER_ROTATE = 12
const MAX_MID_PER_TICK = 8
const MAX_FAR_PER_TICK = 5
const MAX_EVENTS_PER_TICK = 36

const STATE_VACANT = 0
const STATE_ACTIVE = 1
const STATE_DISTANT = 2

function dist2(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}

export function createInterestManager(seatCap) {
  const cap = Math.max(10, Math.min(100, seatCap))
  const cachedNames = new Array(cap).fill('')
  const cachedNameBytes = new Array(cap).fill(null)
  const sliceNoName = new Array(cap).fill(null)
  const sliceWithName = new Array(cap).fill(null)
  let tickCount = 0
  const activeIds = []
  let activeCount = 0
  const threatSet = new Set()
  const urgentBuf = []
  const nearbyBuf = []
  const slicesBuf = []
  const vacatedBuf = []
  const distantBuf = []
  const nearBuf = []
  const midBuf = []
  const farBuf = []
  const includedBuf = new Uint8Array(cap)
  let c2Prepared = null

  function createView() {
    return {
      seq: 0,
      known: new Uint8Array(cap),
      knownName: new Array(cap).fill(''),
      lastSent: new Int32Array(cap).fill(-1000),
      needsFullSync: true,
      lastDamage: []
    }
  }

  function requestResync(view) {
    if (view) view.needsFullSync = true
  }

  // Called once per 60 Hz server tick before building per-observer packets.
  function prepare(state) {
    tickCount++
    activeIds.length = 0
    const players = state.players
    for (let i = 0; i < players.length; i++) {
      const p = players[i]
      if (!p || p.vacant) {
        sliceNoName[i] = null
        sliceWithName[i] = null
        continue
      }
      activeIds.push(i)
      const name = String(p.name ?? 'Pilot')
      if (cachedNames[i] !== name || !cachedNameBytes[i]) {
        cachedNames[i] = name
        cachedNameBytes[i] = encodePilotName(name)
      }
      sliceNoName[i] = encodePilotSlice(p, cachedNameBytes[i], false)
      sliceWithName[i] = null // materialized lazily only when an observer needs the name
    }
    activeCount = activeIds.length
    c2Prepared = prepareC2State(players)
  }

  function getSlice(state, id, needName) {
    if (!needName) return sliceNoName[id]
    if (!sliceWithName[id]) {
      sliceWithName[id] = encodePilotSlice(state.players[id], cachedNameBytes[id], true)
    }
    return sliceWithName[id]
  }

  function filterEvents(me, state, rawEvents, threatSet, observerScoping = false) {
    if (!rawEvents.length) return []
    const urgent = urgentBuf
    const nearby = nearbyBuf
    urgent.length = 0
    nearby.length = 0
    const evR2 = EVENT_RADIUS * EVENT_RADIUS
    const fracR2 = FRACTURE_RADIUS * FRACTURE_RADIUS
    const sniperR2 = SNIPER_INTEREST_RANGE * SNIPER_INTEREST_RANGE
    for (let i = 0; i < rawEvents.length; i++) {
      const e = rawEvents[i]
      const isFracture = e.type === 'fracture'
      const touchesSelf = e.id === me.id || (!isFracture && e.target === me.id)
      if (touchesSelf) {
        urgent.push(e)
        if (e.id >= 0 && e.id !== me.id) threatSet.add(e.id)
        if (!isFracture && e.target >= 0 && e.target !== me.id) threatSet.add(e.target)
        continue
      }
      if (e.type === 'kill') {
        if (urgent.length < 16) urgent.push(e)
        continue
      }
      // Scoped long-range sniper beams broadcast across the harbour so victims
      // and observers can trace the luminous beam back to the sniper's perch.
      if (e.type === 'shot' && e.weapon === SNIPER_WEAPON && e.scoped) {
        if (urgent.length < 24) {
          urgent.push(e)
          if (e.id >= 0 && e.id !== me.id) threatSet.add(e.id)
        }
        continue
      }
      const dx = e.x - me.x, dz = e.z - me.z
      if (isFracture) {
        // Secondary collapse cues and fractures inside an active sniper optic
        // cone reach out to SNIPER_INTEREST_RANGE (horizontal XZ) so distant
        // skyscraper collapses animate cleanly across the harbour.
        const h2 = dx * dx + dz * dz
        const limit = (e.amount === 0 || (observerScoping && inSniperCone(me, e, 0.84))) ? sniperR2 : fracR2
        if (h2 <= limit) nearby.push({ e, d2: h2 })
      } else {
        const d2 = dx * dx + (e.y - me.y) ** 2 + dz * dz
        if (d2 <= evR2) nearby.push({ e, d2 })
      }
    }
    if (urgent.length >= MAX_EVENTS_PER_TICK) {
      if (urgent.length === MAX_EVENTS_PER_TICK) return urgent
      let keptFracture = null
      for (let i = urgent.length - 1; i >= MAX_EVENTS_PER_TICK; i--) {
        if (urgent[i].type === 'fracture' && urgent[i].amount === 0) {
          keptFracture = urgent[i]
          break
        }
      }
      urgent.length = MAX_EVENTS_PER_TICK
      if (keptFracture) urgent[MAX_EVENTS_PER_TICK - 1] = keptFracture
      return urgent
    }
    if (!nearby.length) return urgent
    if (urgent.length + nearby.length > MAX_EVENTS_PER_TICK) {
      nearby.sort((a, b) => a.d2 - b.d2)
      nearby.length = MAX_EVENTS_PER_TICK - urgent.length
    }
    for (let i = 0; i < nearby.length; i++) urgent.push(nearby[i].e)
    return urgent
  }

  function buildFrame(view, observerId, state) {
    const players = state.players
    const me = players[observerId]
    if (!me || me.vacant) return null

    const fullSync = view.needsFullSync
    const baseSeq = fullSync ? 0 : view.seq
    const seq = (view.seq + 1) >>> 0 || 1
    view.seq = seq
    view.needsFullSync = false

    threatSet.clear()
    if (me.target >= 0 && me.target < players.length) threatSet.add(me.target)
    const observerScoping = Boolean((sniperStateOf(me)?.scoping ?? me.scoping) && me.weapon === SNIPER_WEAPON)
    const events = filterEvents(me, state, state.events, threatSet, observerScoping)

    const nearR2 = NEAR_RADIUS * NEAR_RADIUS
    const midR2 = MID_RADIUS * MID_RADIUS
    const farR2 = FAR_RADIUS * FAR_RADIUS
    const reenterR2 = REENTER_RADIUS * REENTER_RADIUS
    const sniperR2 = SNIPER_INTEREST_RANGE * SNIPER_INTEREST_RANGE

    const slices = slicesBuf
    const vacated = vacatedBuf
    const distant = distantBuf
    slices.length = 0
    vacated.length = 0
    distant.length = 0
    const included = includedBuf.length === players.length ? includedBuf : new Uint8Array(players.length)
    included.fill(0)

    const emitPilot = (id, forceName = false) => {
      if (included[id]) return
      included[id] = 1
      const name = cachedNames[id]
      const needName = forceName || fullSync || view.known[id] !== STATE_ACTIVE || view.knownName[id] !== name
      slices.push(getSlice(state, id, needName))
      view.known[id] = STATE_ACTIVE
      view.knownName[id] = name
      view.lastSent[id] = tickCount
    }

    // 1. Always emit self at 60 Hz.
    emitPilot(observerId, fullSync)

    // 2. Detect newly vacated seats (only on delta frames; fullSync starts empty).
    if (!fullSync) {
      for (let id = 0; id < players.length; id++) {
        if (players[id].vacant && view.known[id] !== STATE_VACANT) {
          vacated.push(id)
          view.known[id] = STATE_VACANT
          view.knownName[id] = ''
        }
      }
    } else {
      view.known.fill(STATE_VACANT)
      view.known[observerId] = STATE_ACTIVE
    }

    // 3. Bucket other occupied pilots by spatial distance & threat status.
    const nearList = nearBuf
    const midList = midBuf
    const farList = farBuf
    nearList.length = 0
    midList.length = 0
    farList.length = 0

    for (let k = 0; k < activeIds.length; k++) {
      const id = activeIds[k]
      if (id === observerId) continue
      const p = players[id]
      const d2 = dist2(me, p)
      const isThreat = threatSet.has(id) || p.target === observerId
      const wasDistant = view.known[id] === STATE_DISTANT
      const inOptic = observerScoping && d2 <= sniperR2 && inSniperCone(me, p, 0.84)
      const inRange = isThreat || inOptic || d2 <= (wasDistant ? reenterR2 : farR2)

      if (!inRange) {
        if (fullSync || view.known[id] !== STATE_DISTANT) {
          distant.push(id)
          view.known[id] = STATE_DISTANT
          view.knownName[id] = cachedNames[id]
        }
        continue
      }

      // Immediate promotion on rapid approach, first sighting, or active threat.
      if (isThreat || wasDistant || view.known[id] === STATE_VACANT) {
        emitPilot(id, true)
        continue
      }

      if (d2 <= nearR2 || (inOptic && inSniperCone(me, p, 0.985))) nearList.push({ id, d2, stale: tickCount - view.lastSent[id] })
      else if (d2 <= midR2 || inOptic) midList.push({ id, d2, stale: tickCount - view.lastSent[id] })
      else farList.push({ id, d2, stale: tickCount - view.lastSent[id] })
    }

    // 4. Near tier (60 Hz for closest MAX_NEAR_60HZ, plus fair staleness rotation for mega-clusters).
    if (nearList.length <= MAX_NEAR_60HZ) {
      for (let i = 0; i < nearList.length; i++) emitPilot(nearList[i].id)
    } else {
      nearList.sort((a, b) => a.d2 - b.d2)
      for (let i = 0; i < MAX_NEAR_60HZ; i++) emitPilot(nearList[i].id)
      const rest = nearList.slice(MAX_NEAR_60HZ)
      rest.sort((a, b) => b.stale - a.stale || a.d2 - b.d2)
      const extra = Math.min(MAX_CLUSTER_ROTATE, rest.length)
      for (let i = 0; i < extra; i++) emitPilot(rest[i].id)
    }

    // 5. Mid tier (20 Hz staggered, bounded per tick).
    if (midList.length) {
      let sentMid = 0
      for (let i = 0; i < midList.length && sentMid < MAX_MID_PER_TICK; i++) {
        const item = midList[i]
        if (fullSync || item.stale >= 3 || (tickCount + item.id) % 3 === 0) {
          emitPilot(item.id)
          sentMid++
        }
      }
    }

    // 6. Far tier (6 Hz staggered, bounded per tick).
    if (farList.length) {
      let sentFar = 0
      for (let i = 0; i < farList.length && sentFar < MAX_FAR_PER_TICK; i++) {
        const item = farList[i]
        if (fullSync || item.stale >= 10 || (tickCount + item.id) % 10 === 0) {
          emitPilot(item.id)
          sentFar++
        }
      }
    }

    // World damage is always globally authoritative (never interest-filtered)
    // so collision and line-of-sight agree across every observer and late joiner.
    const damagePatch = fullSync
      ? damageChanges(state.damageChunks, [], true)
      : damageChanges(state.damageChunks, view.lastDamage, true)
    view.lastDamage = state.damageChunks

    return encodeOpenWorldFrame({
      state,
      seq,
      baseSeq,
      activeCount,
      slices,
      vacated,
      distant,
      events,
      damagePatch,
      includedMask: included,
      c2Prepared
    })
  }

  return {
    createView,
    requestResync,
    prepare,
    buildFrame,
    get activeCount() { return activeCount }
  }
}
