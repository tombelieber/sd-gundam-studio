import { relayAt, relayDelay, relayPeriod } from './relay.mjs'

export const duration = 180

function claim(state, team, pilots, dt, zone) {
  const direction = team === 0 ? -1 : 1
  // Faster airborne approaches leave shorter uncontested windows.
  const solo = zone ? 1.18 : .86
  const rate = (solo + .21 * Math.min(2, pilots.length - 1)) * dt
  state.capture = Math.max(-1, Math.min(1, state.capture + direction * rate))
  if (state.owner === team) return
  if (state.capture * direction >= 0) state.owner = -1
  if (state.capture !== direction) return
  state.owner = team
  const { x, y, z } = zone ?? { x: 0, y: 0, z: 0 }
  state.events.push({ type: 'capture', id: pilots[0].id, target: -1, x, y, z })
}

function inside(p, zone) {
  if (!zone) return p.y <= 6 && p.x ** 2 + p.z ** 2 <= 121
  return (p.x - zone.x) ** 2 + (p.y + 1.6 - zone.y) ** 2 + (p.z - zone.z) ** 2 <= zone.r ** 2
}

export function control(state, dt) {
  state.remaining = state.time < duration - 1e-7 ? duration - state.time : 0
  // All hits, including trades, have resolved before the clock is checked.
  if (state.clash) return finish(state)
  const relay = state.relay ? relayAt(state.time) : null
  if (relay?.opens) {
    state.owner = -1
    state.capture = 0
    state.contested = false
    return
  }
  if (relay?.index) {
    // A tick ending at the opening bell still represents closed time.
    const openTime = state.time - relay.index * relayPeriod - relayDelay
    dt = openTime < 1e-8 ? 0 : Math.min(dt, openTime)
  }
  const onPoint = [[], []]
  for (const p of state.players) {
    if (p.hp > 0 && inside(p, relay?.zone)) onPoint[p.team].push(p)
  }
  state.contested = !!(onPoint[0].length && onPoint[1].length)
  const active = onPoint[0].length ? 0 : onPoint[1].length ? 1 : -1
  if (!state.contested && active !== -1) claim(state, active, onPoint[active], dt, relay?.zone)
  // Holding a contested zone still rewards its defenders at a slower rate.
  // Only an uncontested point can earn the final percent or change hands.
  const owner = state.owner
  if (owner !== -1 && state.contested && !state.overtime) {
    state.score[owner] = Math.max(state.score[owner], Math.min(99, state.score[owner] + dt * .72))
  } else if (owner !== -1 && !onPoint[1 - owner].length) {
    state.score[owner] = Math.min(100, state.score[owner] + dt * 1.25)
    if (state.score[owner] >= 100) state.winner = owner
  }
  finish(state, onPoint)
}

function finish(state, onPoint) {
  if (state.remaining > 0 || state.winner !== null) return
  const difference = state.score[0] - state.score[1]
  const leader = Math.abs(difference) < 1e-7 ? -1 : difference > 0 ? 0 : 1
  if (state.time < duration + 25 - 1e-7 && (leader === -1 || onPoint?.[1 - leader].length)) {
    state.overtime = true
  } else {
    state.overtime = false
    state.winner = leader
  }
}
