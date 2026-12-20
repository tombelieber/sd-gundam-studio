import {buttons, tick, flightTick} from './network-wire.mjs'

// Refresh held actions well inside the authority's 300 ms release window.
// A stationary pilot only needs to stay inside the 12 s session timeout.
const heldMs = 100, idleMs = 4000

// No background timers. The next sample after an idle interval carries
// fresh controls immediately. Never defer a release behind aim sampling.
export function inputStream(flight = false) {
  let aimMs = (flight ? flightTick : tick) * 1000
  let refill = flight ? .072 : .045
  let seq = 0, lastSend = -Infinity, nextAim = -Infinity
  let x = 0, z = 0, turn = 0, tilt = 0, flags = -1, slot = -1
  let budget = 24, budgetAt = 0

  function send(sample, now) {
    const input = sample.intent ?? sample
    const mx = input.mx ?? 0, mz = input.mz ?? 0
    const yaw = input.yaw ?? 0, pitch = input.pitch ?? 0
    const bits = buttons(input), weapon = input.weapon ?? 2
    const edge = bits !== flags || weapon !== slot ||
      Math.sign(mx) !== Math.sign(x) || Math.sign(mz) !== Math.sign(z)
    const changed = edge || mx !== x || mz !== z || yaw !== turn || pitch !== tilt
    if (!changed) {
      // Holstering is a persistent selection like the weapon itself.
      const held = mx || mz || (bits & 255)
      if (now - lastSend < (held ? heldMs : idleMs) - 1) return null
    } else if (!edge && now < nextAim - 1) return null

    // Keep two slots for a quick tap even during rapid weapon scrolling.
    // The authority independently allows 75/s with a 180-packet burst (48/s on legacy 30 Hz workers).
    budget = Math.min(24, budget + (now - budgetAt) * refill)
    budgetAt = now
    if (budget < (bits === flags ? 3 : 1)) return null
    budget--
    // Don't let a heartbeat delay aim. Preserve the cadence between
    // monitor refreshes, but never send a burst to catch up after a stall.
    if (changed) nextAim = (edge || now > nextAim + aimMs / 2 ? now : nextAim) + aimMs
    lastSend = now
    x = mx
    z = mz
    turn = yaw
    tilt = pitch
    flags = bits
    slot = weapon
    return [++seq, mx, mz, yaw, pitch, bits, weapon]
  }
  send.setRate = hz => {
    const high = hz >= 60
    aimMs = (high ? flightTick : tick) * 1000
    refill = high ? .072 : .045
  }
  return send
}
