const TAU = Math.PI * 2
const DAMAGE_WINDOW = 7

function shortestAngle(a) {
  return ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI
}

export function relativeBearing(me, x, y, z) {
  const dx = (x ?? 0) - (me?.x ?? 0)
  const dy = (y ?? 0) - (me?.y ?? 0)
  const dz = (z ?? 0) - (me?.z ?? 0)
  const xz = Math.hypot(dx, dz)
  const elev = Math.atan2(dy, Math.max(0.001, xz))
  if (elev > 0.42 && xz < Math.abs(dy) * 2.2) return 'ABOVE'
  if (elev < -0.42 && xz < Math.abs(dy) * 2.2) return 'BELOW'
  if (xz < 0.05) return 'FRONT'
  const rel = shortestAngle(Math.atan2(dx, -dz) - (me?.yaw || 0))
  const absRel = Math.abs(rel)
  if (absRel <= Math.PI * 0.30) return 'FRONT'
  if (absRel >= Math.PI * 0.70) return 'BEHIND'
  return rel > 0 ? 'RIGHT' : 'LEFT'
}

export function debrief() {
  let frozen = null
  let lastTime = -Infinity
  let lastId = null
  let wasDead = false
  const log = new Map()

  // The event and its pilot must come from the same authoritative tick.
  // Freeze the position on that tick, never follow a live enemy after death.
  const clear = () => {
    frozen = null
    log.clear()
    wasDead = false
  }

  function pruneLog(time) {
    for (const [k, row] of log) {
      if (time - row.lastAt > DAMAGE_WINDOW) log.delete(k)
    }
  }

  function recordHit(state, me, id, ev, time) {
    if (ev.id === id) return
    const src = state.players[ev.id]
    if (src && !state.pvp && src.team === me.team) return
    const amount = Number.isFinite(ev.amount) ? Math.round(ev.amount) : 0
    if (!(amount > 0)) return
    const prev = log.get(ev.id)
    const weapon = Number.isInteger(ev.weapon) && ev.weapon >= 1 && ev.weapon <= 10
      ? ev.weapon
      : (prev?.weapon ?? (Number.isInteger(src?.weapon) && src.weapon >= 1 && src.weapon <= 10 ? src.weapon : 2))
    const role = src && [0, 1, 2].includes(src.role) ? src.role : (prev?.role ?? 0)
    const name = src?.name || prev?.name || ''
    const bot = src ? Boolean(src.bot) : Boolean(prev?.bot)
    const x = Number.isFinite(src?.x) ? src.x : (Number.isFinite(ev.x) ? ev.x : (prev?.x ?? me.x ?? 0))
    const y = Number.isFinite(src?.y) ? src.y : (Number.isFinite(ev.y) ? ev.y : (prev?.y ?? me.y ?? 0))
    const z = Number.isFinite(src?.z) ? src.z : (Number.isFinite(ev.z) ? ev.z : (prev?.z ?? me.z ?? 0))
    const isBackCrit = Boolean(ev.backCrit && !ev.blocked)
    const isCrit = Boolean((ev.crit || isBackCrit) && !ev.blocked)
    if (prev) {
      prev.name = name || prev.name
      prev.bot = bot
      prev.role = role
      prev.weapon = weapon
      prev.totalDmg += amount
      prev.hits += 1
      prev.crit = prev.crit || isCrit
      prev.backCrit = prev.backCrit || isBackCrit
      prev.x = x
      prev.y = y
      prev.z = z
      prev.lastAt = time
      prev.lastAmount = amount
    } else {
      log.set(ev.id, {
        id: ev.id,
        name,
        bot,
        role,
        weapon,
        totalDmg: amount,
        hits: 1,
        crit: isCrit,
        backCrit: isBackCrit,
        x,
        y,
        z,
        lastAt: time,
        lastAmount: amount
      })
    }
  }

  function buildContributors(killerId, killerFallback) {
    const entries = [...log.values()]
    if (killerFallback && !log.has(killerId)) entries.push(killerFallback)
    entries.sort((a, b) => (b.totalDmg - a.totalDmg) || (b.lastAt - a.lastAt))
    return Object.freeze(entries.slice(0, 3).map(e => Object.freeze({
      id: e.id,
      name: e.name || 'Pilot',
      bot: Boolean(e.bot),
      role: [0, 1, 2].includes(e.role) ? e.role : 0,
      weapon: Number.isInteger(e.weapon) && e.weapon >= 1 && e.weapon <= 10 ? e.weapon : 2,
      totalDmg: Math.max(0, Math.round(e.totalDmg)),
      hits: Math.max(1, e.hits | 0),
      crit: Boolean(e.crit),
      backCrit: Boolean(e.backCrit)
    })))
  }

  const observe = (state, id) => {
    const time = state?.time
    if (!Number.isFinite(time) || id == null) return clear()
    const rollback = time < lastTime
    lastTime = time
    if (rollback || id !== lastId) {
      clear()
      lastId = id
      if (rollback) return
    }
    const me = state.players?.[id]
    if (!me || !Number.isFinite(me.deaths)) return clear()

    const events = state.events
    if (me.hp > 0) {
      if (wasDead || frozen) {
        frozen = null
        log.clear()
        wasDead = false
      }
      pruneLog(time)
      if (events?.length) {
        for (let i = 0; i < events.length; i++) {
          const ev = events[i]
          if (ev?.type === 'spawn' && ev.id === id) {
            frozen = null
            log.clear()
          } else if (ev?.type === 'hit' && ev.target === id) {
            recordHit(state, me, id, ev, time)
          }
        }
      }
      return
    }

    // me.hp === 0 (dead)
    wasDead = true
    if (frozen && me.deaths !== frozen.deaths) {
      frozen = null
    }
    if (events?.length) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i]
        if (ev?.type === 'spawn' && ev.id === id) {
          frozen = null
          log.clear()
        } else if (ev?.type === 'hit' && ev.target === id) {
          recordHit(state, me, id, ev, time)
        }
      }
    }
    if (frozen) return

    pruneLog(time)

    let sawInvalidKill = false
    if (events?.length) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i]
        if (ev?.type !== 'kill' || ev.target !== id) continue
        if (!Number.isInteger(ev.weapon) || ev.weapon < 1 || ev.weapon > 10) {
          sawInvalidKill = true
          continue
        }
        const k = state.players[ev.id]
        const logged = log.get(ev.id)
        if (k && k.id === ev.id && !state.pvp && k.team === me.team) {
          sawInvalidKill = true
          continue
        }
        const validLive = Boolean(k && k.id === ev.id && k.name && [0, 1, 2].includes(k.role))
        const validLogged = Boolean(!k && logged && logged.name)
        if (!validLive && !validLogged) {
          sawInvalidKill = true
          continue
        }

        // Scan ALL events in the tick for the matching fatal hit (immune to interleaved events).
        let fatalHit = null
        for (let j = i - 1; j >= 0; j--) {
          const h = events[j]
          if (h?.type === 'hit' && h.id === ev.id && h.target === id &&
              h.weapon === ev.weapon && Number.isInteger(h.amount) && h.amount > 0) {
            fatalHit = h
            break
          }
        }
        if (!fatalHit) {
          for (let j = i + 1; j < events.length; j++) {
            const h = events[j]
            if (h?.type === 'hit' && h.id === ev.id && h.target === id &&
                h.weapon === ev.weapon && Number.isInteger(h.amount) && h.amount > 0) {
              fatalHit = h
              break
            }
          }
        }

        const src = validLive ? k : logged
        const kx = src.x, ky = src.y, kz = src.z
        const finalDmg = fatalHit ? fatalHit.amount : 0
        const totalFromKiller = Math.max(logged?.totalDmg ?? 0, finalDmg)
        const hitsFromKiller = Math.max(logged?.hits ?? 0, finalDmg > 0 ? 1 : 0)
        const backCrit = Boolean((fatalHit?.backCrit && !fatalHit?.blocked) || logged?.backCrit)
        const crit = Boolean(((fatalHit?.crit || fatalHit?.backCrit) && !fatalHit?.blocked) || logged?.crit)
        const dist = Math.round(Math.hypot(kx - (me.x || 0), ky - (me.y || 0), kz - (me.z || 0)) * 5)
        const relBearing = relativeBearing(me, kx, ky, kz)
        const killerContrib = {
          id: ev.id, name: src.name, bot: Boolean(src.bot), role: src.role,
          weapon: ev.weapon, totalDmg: totalFromKiller, hits: Math.max(1, hitsFromKiller),
          crit, backCrit, lastAt: time
        }
        const contributors = buildContributors(ev.id, killerContrib)
        frozen = Object.freeze({
          name: src.name,
          bot: Boolean(src.bot),
          role: src.role,
          weapon: ev.weapon,
          final: finalDmg,
          x: kx,
          y: ky,
          z: kz,
          deaths: me.deaths,
          killerId: ev.id,
          totalFromKiller,
          hitsFromKiller,
          crit,
          backCrit,
          dist,
          relBearing,
          contributors
        })
        break
      }
    }

    // Fallback damage recap when killer disconnected / env / missing kill event,
    // provided we recorded real incoming enemy damage within the rolling 7s window.
    if (!frozen && !sawInvalidKill && log.size > 0) {
      let best = null
      for (const entry of log.values()) {
        if (!best || entry.lastAt > best.lastAt || (entry.lastAt === best.lastAt && entry.totalDmg > best.totalDmg)) {
          best = entry
        }
      }
      if (best) {
        const kx = best.x, ky = best.y, kz = best.z
        const dist = Math.round(Math.hypot(kx - (me.x || 0), ky - (me.y || 0), kz - (me.z || 0)) * 5)
        const relBearing = relativeBearing(me, kx, ky, kz)
        const contributors = buildContributors(best.id, null)
        frozen = Object.freeze({
          name: best.name || 'UNKNOWN',
          bot: Boolean(best.bot),
          role: [0, 1, 2].includes(best.role) ? best.role : 0,
          weapon: Number.isInteger(best.weapon) && best.weapon >= 1 && best.weapon <= 10 ? best.weapon : 2,
          final: best.lastAmount || best.totalDmg,
          x: kx,
          y: ky,
          z: kz,
          deaths: me.deaths,
          killerId: best.id,
          totalFromKiller: best.totalDmg,
          hitsFromKiller: best.hits,
          crit: Boolean(best.crit),
          backCrit: Boolean(best.backCrit),
          dist,
          relBearing,
          contributors,
          fallback: true
        })
      }
    }
  }

  return { read: () => frozen, clear, observe }
}
