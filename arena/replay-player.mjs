import {freeAirspace} from './free-airspace.mjs'

export const REPLAY_SPEEDS = Object.freeze([0.1, 0.25, 0.5, 1, 1.5, 2, 4])

const mix = (a, b, k) => a + (b - a) * k
const turn = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x)

function sameLife(a, b) {
  return a && b && !a.vacant && !b.vacant && a.id === b.id && a.role === b.role &&
    a.deaths === b.deaths && a.hp > 0 && b.hp > 0 &&
    Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) <= 18
}

function interpolatePlayer(a, b, frac) {
  if (!a || a.vacant) return a
  if (!sameLife(a, b)) return {...a}
  return {
    ...a,
    x: mix(a.x, b.x, frac),
    y: mix(a.y, b.y, frac),
    z: mix(a.z, b.z, frac),
    vx: mix(a.vx ?? 0, b.vx ?? 0, frac),
    vy: mix(a.vy ?? 0, b.vy ?? 0, frac),
    vz: mix(a.vz ?? 0, b.vz ?? 0, frac),
    yaw: turn(a.yaw ?? 0, b.yaw ?? 0, frac),
    pitch: mix(a.pitch ?? 0, b.pitch ?? 0, frac)
  }
}

function firstAliveId(players) {
  if (!Array.isArray(players)) return 0
  for (const p of players) {
    if (p && !p.vacant && !p.bot) return p.id
  }
  for (const p of players) {
    if (p && !p.vacant) return p.id
  }
  return 0
}

export function createReplayPlayer(decoded, {startAt = 0} = {}) {
  const frames = decoded?.frames || []
  if (!frames.length) throw RangeError('Replay contains no frames')
  const tickHz = Math.max(1, Number(decoded.tickHz) || 20)
  const meta = decoded.meta || {}
  const baseTime = Number(frames[0].time) || 0
  const relTimes = frames.map((f, i) => {
    const t = Number(f.time)
    return Number.isFinite(t) ? Math.max(0, t - baseTime) : i / tickHz
  })
  const durationSec = Math.max(relTimes.at(-1) || 0, frames.length > 1 ? (frames.length - 1) / tickHz : 0)
  const shared = Boolean((decoded.flags & 1) || frames[0].shared)
  const airspace = shared ? freeAirspace() : null
  const highlights = Array.isArray(meta.highlights)
    ? meta.highlights.slice().sort((a, b) => (a.t || 0) - (b.t || 0))
    : []

  let cursor = clamp(Number(startAt) || 0, 0, durationSec)
  let playing = true
  let speed = 1
  let lastIndex = findFrameIndex(cursor)
  let focusId = firstAliveId(frames[lastIndex].players)
  let pendingEvents = []

  function findFrameIndex(t) {
    let lo = 0
    let hi = frames.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (relTimes[mid] <= t) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function activePlayers(idx = lastIndex) {
    const list = frames[idx]?.players || []
    return list.filter(p => p && !p.vacant)
  }

  function ensureFocus(idx) {
    const list = frames[idx]?.players || []
    const cur = list[focusId]
    if (cur && !cur.vacant) return cur
    focusId = firstAliveId(list)
    return list[focusId] || {id: 0, team: 0, role: 0, name: 'Pilot', x: 0, y: 12, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, hp: 100, maxHp: 100, weapon: 2}
  }

  function play() { playing = true }
  function pause() { playing = false }
  function togglePlay() {
    if (cursor >= durationSec - 0.001 && !playing) cursor = 0
    playing = !playing
    return playing
  }
  function setSpeed(next) {
    const n = Number(next)
    if (Number.isFinite(n) && n > 0) speed = clamp(n, 0.1, 4)
    return speed
  }
  function seek(sec) {
    const next = clamp(Number(sec) || 0, 0, durationSec)
    cursor = next
    lastIndex = findFrameIndex(next)
    pendingEvents = []
    return cursor
  }
  function stepFrames(delta) {
    pause()
    const nextIdx = clamp(lastIndex + (Math.trunc(delta) || 0), 0, frames.length - 1)
    lastIndex = nextIdx
    cursor = relTimes[nextIdx]
    pendingEvents = nextIdx > 0 && delta === 1 ? (frames[nextIdx].events || []).slice() : []
    return cursor
  }
  function selectPilot(id) {
    const list = frames[lastIndex]?.players || []
    if (list[id] && !list[id].vacant) {
      focusId = id
      return focusId
    }
    return focusId
  }
  function cyclePilot(dir = 1) {
    const list = activePlayers(lastIndex)
    if (!list.length) return focusId
    const curPos = Math.max(0, list.findIndex(p => p.id === focusId))
    const next = (curPos + (dir >= 0 ? 1 : -1) + list.length) % list.length
    focusId = list[next].id
    return focusId
  }
  function nextHighlight(dir = 1) {
    if (!highlights.length) return null
    const eps = 0.25
    if (dir >= 0) {
      const hit = highlights.find(h => (h.t || 0) > cursor + eps) || highlights[0]
      seek(Math.max(0, (hit.t || 0) - 1.2))
      return hit
    }
    let pick = null
    for (let i = highlights.length - 1; i >= 0; i--) {
      if ((highlights[i].t || 0) < cursor - 1.6) { pick = highlights[i]; break }
    }
    const target = pick || highlights.at(-1)
    seek(Math.max(0, (target.t || 0) - 1.2))
    return target
  }

  function sample(dt) {
    const prevIdx = lastIndex
    if (playing && dt > 0) {
      cursor += dt * speed
      if (cursor >= durationSec) {
        cursor = durationSec
        playing = false
      }
    }
    const idx = findFrameIndex(cursor)
    if (playing && idx > prevIdx) {
      const maxJump = idx - prevIdx <= 24 ? idx : prevIdx + 1
      for (let i = prevIdx + 1; i <= maxJump; i++) {
        const evs = frames[i].events
        if (Array.isArray(evs) && evs.length) {
          for (let j = 0; j < evs.length; j++) pendingEvents.push(evs[j])
        }
      }
    }
    lastIndex = idx

    const a = frames[idx]
    const b = frames[Math.min(idx + 1, frames.length - 1)]
    const span = relTimes[Math.min(idx + 1, frames.length - 1)] - relTimes[idx]
    const frac = span > 0.0001 ? clamp((cursor - relTimes[idx]) / span, 0, 1) : 0
    const players = a.players.map((p, i) => interpolatePlayer(p, b.players[i], frac))
    const events = pendingEvents
    pendingEvents = []

    const state = {
      ...a,
      players,
      winner: null, // Never prematurely kick player back to results screen during replay
      shared: shared || Boolean(a.shared),
      pvp: Boolean((decoded.flags & 2) || a.pvp),
      airspace: airspace || a.airspace || null,
      events
    }
    const me = ensureFocus(idx)
    const interpolatedMe = players[me.id] || me
    const input = {
      mx: 0, mz: 0, yaw: interpolatedMe.yaw ?? 0, pitch: interpolatedMe.pitch ?? 0,
      weapon: interpolatedMe.weapon ?? 2, stow: Boolean(interpolatedMe.stow),
      guard: interpolatedMe.guard ?? 0, lock: false, fire: false
    }
    return {
      state,
      me: interpolatedMe,
      input,
      events,
      simDt: playing ? dt * speed : 0,
      cursor,
      durationSec,
      frameIndex: idx,
      frameCount: frames.length,
      playing,
      speed,
      focusId: interpolatedMe.id,
      highlights,
      meta,
      activePlayers: players.filter(p => p && !p.vacant)
    }
  }

  return {
    play, pause, togglePlay, setSpeed, seek, stepFrames,
    selectPilot, cyclePilot, nextHighlight, sample,
    get playing() { return playing },
    get speed() { return speed },
    get cursor() { return cursor },
    get durationSec() { return durationSec },
    get focusId() { return focusId },
    get frameIndex() { return lastIndex },
    get frameCount() { return frames.length },
    get highlights() { return highlights },
    get meta() { return meta }
  }
}
