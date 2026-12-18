// Scenic sea lanes only. Positions are in harbour coordinates, distance in units
// of five metres. Double-ended ferries reverse without swinging their hulls.
export const hulls = {
  ferry: { length: 7.2, beam: 2.04 },
  junk: { length: 5.6, beam: 1.36 },
  tug: { length: 5.4, beam: 1.9 },
  barge: { length: 17, beam: 3.9 }
}

const mod = (a, n) => ((a % n) + n) % n

function crossing(x, z, endX, endZ, rate, start) {
  const length = Math.hypot(endX - x, endZ - z)
  const dx = (endX - x) / length, dz = (endZ - z) / length
  const ramp = 9, pierWait = 7
  const travel = length / rate + ramp
  const half = travel + pierWait
  function sample(t, out) {
    const time = mod(t + start, 2 * half)
    const leg = time < half ? time : time - half
    const sign = time < half ? 1 : -1
    const brake = Math.max(0, travel - leg)
    const distance = leg < ramp ? .5 * rate * leg * leg / ramp
      : brake < ramp ? length - .5 * rate * brake * brake / ramp
      : rate * (leg - ramp / 2)
    const along = sign === 1 ? distance : length - distance
    out.x = x + dx * along
    out.z = z + dz * along
    out.dx = dx
    out.dz = dz
    out.speed = sign * rate * Math.min(1, leg / ramp, brake / ramp)
  }
  return { type: 'ferry', period: 2 * half, sample }
}

// Tangent tracks and circular turns keep vessel speed constant in a bend.
function channel(type, x, z, endX, endZ, radius, rate, start) {
  const length = Math.hypot(endX - x, endZ - z)
  const dx = (endX - x) / length, dz = (endZ - z) / length
  const half = Math.PI * radius + length
  function sample(t, out) {
    const progress = mod(t * rate + start, 2 * half)
    const side = progress < half ? 1 : -1
    const leg = side === 1 ? progress : progress - half
    const angle = Math.max(0, leg - length) / radius
    const cos = Math.cos(angle), sin = Math.sin(angle)
    const along = Math.min(length, leg) + radius * sin, across = radius * cos
    out.x = (side === 1 ? x : endX) + side * (dx * along + dz * across)
    out.z = (side === 1 ? z : endZ) + side * (dz * along - dx * across)
    out.dx = side * (dx * cos - dz * sin)
    out.dz = side * (dz * cos + dx * sin)
    out.speed = rate
  }
  return { type, period: 2 * half / rate, sample }
}

export const lanes = [
  crossing(-110, 64, -65, -95, 1.17, 29),
  crossing(-139, 52, -87, -112, 1.11, 286),
  crossing(74, -28, 238, 142, 1.15, 63),
  crossing(106, -32, 267, 144, 1.12, 390),
  channel('junk', -36, 98, 56, 104, 18, .73, 104),
  channel('junk', -225, -67, -167, 8, 22, .78, 68),
  channel('junk', 174, -11, 307, 53, 14, .79, 82),
  channel('tug', -144, -144, -118, -183, 12, 1.33, 23),
  channel('tug', -392, -34, -307, -11, 15, 1.27, 167),
  channel('tug', 87, 61, 135, 105, 13, 1.31, 19),
  channel('tug', 291, 107, 376, 82, 12, 1.45, 185),
  channel('barge', -550, -114, -317, -105, 36, .98, 135),
  channel('barge', 312, -40, 474, -98, 28, .97, 458),
  channel('barge', -486, -225, -426, -341, 48, .87, 8)
]
