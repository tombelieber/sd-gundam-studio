import {encodeBinaryFrame} from './network-binary.mjs'
import {damageChanges} from './network-damage.mjs'
import {generateReplayCode, gzipReplayContainer} from './replay-format.mjs'

export const MAX_RAW_BYTES = 2.5 * 1024 * 1024
export const MAX_FRAMES = 9000
export const OPEN_WORLD_SEGMENT_SEC = 120
export const OPEN_WORLD_STRIDE = 3
export const MATCH_STRIDE = 1
export const CLIP_COOLDOWN_MS = 30_000
export const REPLAY_RETENTION_MS = 14 * 24 * 60 * 60 * 1000

const COMBAT_TYPES = new Set(['shot', 'hit', 'slash', 'missile', 'burst', 'fracture', 'kill'])
const HIGHLIGHT_TYPES = new Set(['kill', 'burst', 'fracture'])
const MAX_HIGHLIGHTS = 40
const MAX_PILOTS = 24

export function safeRoomLabel(mode, isPublic) {
  if (!isPublic) {
    if (mode === 'pvp') return 'Private PvP'
    if (mode === 'flight') return 'Private Flight'
    if (mode === 'clash') return 'Private City Clash'
    if (mode === 'relay') return 'Private Relay'
    return 'Private Room'
  }
  if (mode === 'pvp') return 'Victoria Harbour PvP'
  if (mode === 'flight') return 'Victoria Harbour Flight'
  if (mode === 'clash') return '5v5 City Clash'
  if (mode === 'relay') return '5v5 Relay'
  return '5v5 Launch Deck'
}

export function createReplayRecorder({
  room = '',
  mode = 'flight',
  isPublic = true,
  region = '',
  tickHz = 30,
  openWorld = false,
  pvp = false,
  onUploaded = null
} = {}) {
  const stride = Math.max(1, Math.round(tickHz / 20))
  const recordHz = Math.max(1, Math.round(tickHz / stride))
  const flags = (openWorld ? 1 : 0) | (pvp ? 2 : 0)
  const roomLabel = safeRoomLabel(mode, isPublic)

  let frames = []
  let rawBytes = 0
  let tickCount = 0
  let startedAt = 0
  let startTime = null
  let lastTime = 0
  let initialDamage = []
  let prevDamage = []
  let pendingEvents = []
  let peakHumans = 0
  let totalKills = 0
  let combatEvents = 0
  let burstCooldown = 0
  let fractureCooldown = 0
  let highlights = []
  let pilotStats = new Map()
  let lastClipAt = -Infinity
  let winner = null
  let score = [0, 0]

  function resetSegment(now = Date.now(), state = null) {
    frames = []
    rawBytes = 0
    tickCount = 0
    startedAt = now
    startTime = state ? (Number(state.time) || 0) : null
    lastTime = startTime ?? 0
    initialDamage = Array.isArray(state?.damageChunks) ? state.damageChunks.slice() : []
    prevDamage = initialDamage
    pendingEvents = []
    peakHumans = 0
    totalKills = 0
    combatEvents = 0
    burstCooldown = 0
    fractureCooldown = 0
    highlights = []
    pilotStats = new Map()
    winner = null
    score = [0, 0]
  }

  function notePilot(p, isHuman) {
    if (!p || p.vacant) return
    const key = p.bot ? `bot:${p.id}` : `id:${p.id}:${p.name || 'Pilot'}`
    const prev = pilotStats.get(key)
    if (!prev && pilotStats.size >= MAX_PILOTS && p.bot) return
    pilotStats.set(key, {
      id: p.id,
      name: String(p.name || 'Pilot').slice(0, 20),
      role: Number.isInteger(p.role) ? p.role : 0,
      team: Number.isInteger(p.team) ? p.team : 0,
      bot: Boolean(p.bot),
      human: isHuman || Boolean(prev?.human),
      kills: Math.max(prev?.kills ?? 0, Number(p.kills) || 0),
      deaths: Math.max(prev?.deaths ?? 0, Number(p.deaths) || 0),
      assists: Math.max(prev?.assists ?? 0, Number(p.assists) || 0),
      damage: Math.max(prev?.damage ?? 0, Math.round(Number(p.damage) || 0))
    })
  }

  function captureTick(state, slots = [], now = Date.now()) {
    if (!state) return {shouldRoll: false}
    if (startTime === null) {
      startedAt = now
      startTime = Number(state.time) || 0
      initialDamage = Array.isArray(state.damageChunks) ? state.damageChunks.slice() : []
      prevDamage = initialDamage
    }
    const simTime = Number(state.time) || 0
    lastTime = simTime
    const relT = Math.max(0, simTime - startTime)
    if (state.winner !== null && state.winner !== undefined) winner = state.winner
    if (Array.isArray(state.score)) score = [Number(state.score[0]) || 0, Number(state.score[1]) || 0]

    let humans = 0
    for (let i = 0; i < slots.length; i++) {
      if (slots[i] && slots[i].id !== -1) humans++
    }
    if (humans > peakHumans) peakHumans = humans

    const players = state.players || []
    for (let i = 0; i < players.length; i++) {
      const p = players[i]
      if (!p || p.vacant) continue
      const human = Boolean(slots[p.id] && slots[p.id].id !== -1)
      notePilot(p, human)
    }

    const events = state.events || []
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      pendingEvents.push(e)
      if (COMBAT_TYPES.has(e.type)) combatEvents++
      if (e.type === 'kill') {
        totalKills++
        if (highlights.length < MAX_HIGHLIGHTS) {
          const killer = players[e.id]
          const victim = players[e.target]
          highlights.push({
            t: Math.round(relT * 100) / 100,
            type: 'kill',
            pilot: String(killer?.name || '').slice(0, 20),
            target: String(victim?.name || '').slice(0, 20),
            weapon: Number.isInteger(e.weapon) ? e.weapon : 0,
            x: Number.isFinite(e.x) ? Math.round(e.x * 10) / 10 : undefined,
            y: Number.isFinite(e.y) ? Math.round(e.y * 10) / 10 : undefined,
            z: Number.isFinite(e.z) ? Math.round(e.z * 10) / 10 : undefined
          })
        }
      } else if (HIGHLIGHT_TYPES.has(e.type) && highlights.length < MAX_HIGHLIGHTS) {
        if (e.type === 'burst' && relT >= burstCooldown) {
          burstCooldown = relT + 4
          const shooter = players[e.id]
          highlights.push({
            t: Math.round(relT * 100) / 100,
            type: 'burst',
            pilot: String(shooter?.name || '').slice(0, 20),
            weapon: Number.isInteger(e.weapon) ? e.weapon : 0
          })
        } else if (e.type === 'fracture' && relT >= fractureCooldown) {
          fractureCooldown = relT + 6
          highlights.push({
            t: Math.round(relT * 100) / 100,
            type: 'fracture',
            pilot: String(players[e.id]?.name || '').slice(0, 20)
          })
        }
      }
    }

    const sampled = (tickCount % stride) === 0 || events.some(e => e.type === 'kill') || state.winner !== null
    tickCount++
    if (!sampled) return {shouldRoll: false}

    if (frames.length < MAX_FRAMES && rawBytes < MAX_RAW_BYTES) {
      const diff = damageChanges(state.damageChunks || [], prevDamage, openWorld)
      const frame = encodeBinaryFrame({...state, events: pendingEvents}, undefined, diff)
      frames.push(frame)
      rawBytes += frame.byteLength + 4
      prevDamage = Array.isArray(state.damageChunks) ? state.damageChunks.slice() : []
      pendingEvents = []
    }

    const durationSec = Math.max(0, lastTime - startTime)
    const shouldRoll = (openWorld && durationSec >= OPEN_WORLD_SEGMENT_SEC) ||
      frames.length >= MAX_FRAMES ||
      rawBytes >= MAX_RAW_BYTES - 512 * 1024
    return {shouldRoll}
  }

  function snapshotMetrics() {
    const durationSec = startTime === null ? 0 : Math.max(0, lastTime - startTime)
    const damageDelta = Math.max(0, prevDamage.length - initialDamage.length)
    return {durationSec, damageDelta, frameCount: frames.length, peakHumans, totalKills, combatEvents}
  }

  function shouldPersist(reason) {
    if (frames.length < 2) return false
    const {durationSec, damageDelta} = snapshotMetrics()
    if (reason === 'clip' || reason === 'gm_flush') return frames.length >= 10
    if (reason === 'match_end') return peakHumans >= 1 && durationSec >= 5
    return durationSec >= 15 && peakHumans >= 1 && (peakHumans >= 2 || totalKills >= 1 || combatEvents >= 8 || damageDelta >= 3)
  }

  function canClip(now = Date.now()) {
    return now - lastClipAt >= CLIP_COOLDOWN_MS
  }

  function flush(reason = 'segment', {env, origin, ctx, now = Date.now(), state = null, force = false, region: regionOverride} = {}) {
    if (!env?.REPLAYS || !env?.PILOTS) return null
    if (!force && !shouldPersist(reason)) {
      if (reason === 'segment' || reason === 'empty' || reason === 'match_end') resetSegment(now, state)
      return null
    }
    if (reason === 'clip') lastClipAt = now

    const code = generateReplayCode()
    const r2Key = `replays/${code}.sgrep.gz`
    const capturedFrames = frames
    const capturedInitialDamage = initialDamage
    const capturedHighlights = highlights.slice(0, MAX_HIGHLIGHTS)
    const capturedPilots = [...pilotStats.values()]
      .sort((a, b) => Number(b.human) - Number(a.human) || b.kills - a.kills || b.damage - a.damage)
      .slice(0, MAX_PILOTS)
    const durationSec = startTime === null
      ? capturedFrames.length / recordHz
      : Math.max(capturedFrames.length / recordHz, Math.round((lastTime - startTime) * 100) / 100)
    const damageChunks = Math.max(0, prevDamage.length - capturedInitialDamage.length)
    const resolvedRegion = String(regionOverride || region || '').slice(0, 16)
    const meta = {
      code,
      r2Key,
      mode,
      roomLabel,
      roomRaw: room,
      isPublic: Boolean(isPublic),
      region: resolvedRegion,
      createdAt: startedAt || now,
      endedAt: now,
      durationSec: Math.round(durationSec * 100) / 100,
      frameCount: capturedFrames.length,
      peakHumans,
      totalKills,
      damageChunks,
      winner,
      score,
      pilots: capturedPilots,
      highlights: capturedHighlights,
      reason,
      initialDamageChunks: capturedInitialDamage
    }

    // Clear live segment immediately so the next tick never double-writes frames.
    resetSegment(now, state)

    const publicInfo = {
      code,
      mode,
      roomLabel,
      durationSec: meta.durationSec,
      peakHumans: meta.peakHumans,
      totalKills: meta.totalKills,
      reason
    }

    const uploadPromise = (async () => {
      try {
        // Yield out of the live 60Hz BattleRoom tick before gzipping 120s segments.
        if (reason === 'segment') {
          await new Promise(resolve => setTimeout(resolve, 0))
        }
        const gz = await gzipReplayContainer({
          flags,
          tickHz: recordHz,
          meta: {
            code: meta.code,
            mode: meta.mode,
            roomLabel: meta.roomLabel,
            isPublic: meta.isPublic,
            region: meta.region,
            createdAt: meta.createdAt,
            endedAt: meta.endedAt,
            durationSec: meta.durationSec,
            peakHumans: meta.peakHumans,
            totalKills: meta.totalKills,
            damageChunks: meta.damageChunks,
            winner: meta.winner,
            score: meta.score,
            pilots: meta.pilots,
            highlights: meta.highlights,
            initialDamageChunks: capturedInitialDamage
          },
          frames: capturedFrames
        })
        capturedFrames.length = 0
        await env.REPLAYS.put(r2Key, gz, {
          httpMetadata: {
            contentType: 'application/octet-stream',
            cacheControl: 'public, max-age=3600, immutable'
          }
        })
        const {initialDamageChunks: _drop, ...indexMeta} = meta
        indexMeta.byteSize = gz.byteLength
        indexMeta.expiresAt = now + REPLAY_RETENTION_MS
        const accounts = env.PILOTS.get(env.PILOTS.idFromName('accounts/' + origin), {locationHint: 'apac'})
        await accounts.recordReplay(indexMeta)
        onUploaded?.(indexMeta)
        return {ok: true, ...publicInfo, byteSize: gz.byteLength}
      } catch (err) {
        console.warn({
          event: 'replay_upload_failed',
          code,
          reason: String(err?.message || err).slice(0, 120)
        })
        return {ok: false, error: 'upload_failed', code}
      }
    })()

    if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(uploadPromise)
    return {...publicInfo, uploadPromise}
  }

  return {captureTick, flush, canClip, snapshotMetrics, resetSegment, recordHz}
}
