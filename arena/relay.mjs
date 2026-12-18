// West to east over Victoria Harbour. Altitudes are measured to each
// sphere's centre, not the pilot's feet.
export const zones = [
  { x: -122, y: 39, z: 56, r: 14 },
  { x: 92, y: 44, z: -18, r: 14 },
  { x: 183, y: 39, z: 116, r: 14 }
]

export const relayPeriod = 60
export const relayDelay = 6

export function relayAt(time) {
  // 30 Hz accumulation can fall a few picoseconds short of a full minute.
  const t = Math.max(0, Math.round(time * 1e8) / 1e8)
  const index = Math.min(zones.length - 1, Math.floor(t / relayPeriod))
  const next = zones[index + 1] ?? null
  const opens = index ? index * relayPeriod + relayDelay - t : 0
  return {
    index, zone: zones[index], next,
    opens: Math.max(0, opens),
    switchIn: next ? (index + 1) * relayPeriod - t : Infinity
  }
}
