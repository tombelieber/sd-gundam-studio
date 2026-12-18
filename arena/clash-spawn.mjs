import { blocked } from './map.mjs'
import { center } from './sim-aim.mjs'
import { arsenal } from './arsenal.mjs'
import { clashSite as site } from './clash-site.mjs'

// A mirrored five-pilot launch and a higher second row for reinforcements.
// The outer lanes turn sooner to clear the office towers on a full boost.
const offsets = [
  ...[0, -1, 1, -2, 2].map(lane => [lane * 10, 52 + 3 * (Math.abs(lane) % 2), 0]),
  ...[-8, 8, -24, 24].map(x => [x, 66, 7]),
  [-42, 66, 7, 18], [42, 66, 7, 18],
  [-60, 66, 7, 24], [60, 66, 7, 24]
]

function makePad(side, [ox, oz, oy, turn = 0]) {
  const x = site.x + side * ox
  const z = site.z + side * oz
  const y = site.y + oy
  return Object.freeze({
    x, y, z,
    yaw: Math.atan2(site.x - x, z - site.z - side * turn),
    pitch: Math.atan2(site.y - y - 3, Math.hypot(ox, oz))
  })
}

const close2 = 27 ** 2
const launches = [1, -1].map(side => offsets.map(offset => makePad(side, offset)))

export function clashSpawn(p, state) {
  const teamPads = launches[p.team]
  const pad = state.time === 0 ? teamPads[p.id % 5] : choose(p, state, teamPads)
  Object.assign(p, pad)
}

function distance2(a, b) {
  const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z
  return dx * dx + dy * dy + dz * dz
}

// Thirteen same-side pads are >10 units apart. The nine other pilots can
// each exclude at most one pad within five units, so a pad always remains.
function evaluate(p, state, pad) {
  let nearest = Number.MAX_VALUE, allies = 0, snipers = 0
  const threats = []
  for (const q of state.players) {
    if (!q.hp || q.id === p.id) continue
    const d2 = distance2(pad, q)
    if (d2 <= 5 ** 2) return null
    if (q.team === p.team) {
      if (d2 < 25 ** 2) allies++
      continue
    }
    nearest = Math.min(nearest, d2)
    if (d2 <= arsenal[2].range ** 2) threats.push(q)
    else if (d2 <= arsenal[5].range ** 2) snipers++
  }
  const support = allies === 1 || allies === 2
  return {pad, near: Math.min(nearest, close2), threats, snipers, support, nearest}
}

function prefer(a, b) {
  // Keep out of close combat first. Then look for the least exposed route
  // with a nearby wingmate, breaking ties by the shorter flight to combat.
  return b.near - a.near || a.threats.length - b.threats.length ||
    b.support - a.support || a.snipers - b.snipers || a.nearest - b.nearest
}

function choose(p, state, pads) {
  const options = []
  for (let i = 0; i < pads.length; i++) {
    const candidate = evaluate(p, state, pads[(p.id % 5 + i) % pads.length])
    if (candidate) options.push(candidate)
  }
  options.sort(prefer)
  const first = options[0]
  if (!first.threats.length || first.near < close2) return first.pad

  // Check actual rifle cover on three finalists only. A broken wall can
  // expose a lane, so use the same damage state as the firing simulation.
  let winner = first.pad, least = Infinity
  for (const {pad, near, threats} of options.slice(0, 3)) {
    if (near < first.near) break
    const from = center(pad)
    let count = 0
    for (const q of threats) {
      if (!blocked(from, center(q), 0, state.damageChunks)) count++
      if (count >= least) break
    }
    if (count < least) {
      winner = pad
      least = count
    }
    if (least === 0) break
  }
  return winner
}
