// A flying lap at five metres per world unit. Each plane bisects the turn,
// so both the approach and the exit visibly pass through the same opening.
import { Vector3 } from 'three'

const launch = new Vector3(0, 1.6, 53)
const points = [
  [0, 18, -32, 'Launch deck', '起飛甲板'],
  [51, 28, -96, 'Star Ferry', '天星碼頭'],
  [-98, 85, -329, 'ICC', '環球貿易廣場'],
  [-238, 63, -269, 'West Kowloon', '西九龍'],
  [-258, 16, -56, 'Victoria Harbour', '維多利亞港'],
  [-176, 58, 131, 'Two IFC', '國際金融中心二期'],
  [-112, 61, 233, 'Central', '中環'],
  [88, 52, 257, 'Wan Chai', '灣仔'],
  [274, 31, 125, 'Causeway Bay', '銅鑼灣'],
  [249, 22, -17, 'East Tsim Sha Tsui', '尖沙咀東'],
  [126, 13, -35, 'Avenue of Stars', '星光大道'],
  [0, 15, 0, 'Finish', '終點'],
].map(([x, y, z, en, zh]) => ({ center: new Vector3(x, y, z), en, zh }))

export const radius = 12
export const gates = points.map((point, i) => {
  const previous = points[i - 1]?.center ?? launch
  const next = points[i + 1]?.center
  const normal = point.center.clone().sub(previous).normalize()
  if (next) normal.add(next.clone().sub(point.center).normalize()).normalize()
  return { ...point, normal }
})

// Test the segment traced by the centre of the suit, not the sampled endpoint.
// Return a time fraction for the finish clock. Either direction allows recovery
// after a missed approach without having to fly a second circuit.
export function crossing(a, b, gate) {
  const { center, normal } = gate
  const start = a.dot(normal) - center.dot(normal)
  const end = b.dot(normal) - center.dot(normal)
  if (start * end > 0 || start === end) return null
  const u = start / (start - end)
  const x = a.x + (b.x - a.x) * u - center.x
  const y = a.y + (b.y - a.y) * u - center.y
  const z = a.z + (b.z - a.z) * u - center.z
  return x * x + y * y + z * z <= radius * radius ? u : null
}

const key = 'harbour-lap.v1'
const anchor = (v, me) => v.set(me.x, me.y + 1.6, me.z)

function readBest() {
  try {
    const n = Number(globalThis.window?.localStorage?.getItem(key))
    return n > 0 && Number.isFinite(n) ? n : null
  } catch {
    return null
  }
}

export class Circuit {
  from = new Vector3()
  to = new Vector3()
  best = null
  active = false

  start(me) {
    anchor(this.from, me)
    this.to.copy(this.from)
    this.refresh()
    this.active = true
    this.index = 0
    this.time = 0
    this.moving = false
    this.record = false
    this.flash = 0
    this.finish = 0
  }

  refresh() {
    const value = readBest()
    if (value && (!this.best || value < this.best)) this.best = value
  }

  step(me, dt) {
    if (!this.active) return
    this.flash = Math.max(0, this.flash - dt)
    if (this.finish) {
      this.finish = Math.max(0, this.finish - dt)
      if (!this.finish) this.active = false
      return
    }
    anchor(this.to, me)
    if (!this.moving && this.to.distanceToSquared(this.from) < .000001) return
    this.moving = true
    const u = crossing(this.from, this.to, gates[this.index])
    this.from.copy(this.to)
    if (u !== null) {
      this.flash = .65
      this.index++
      if (this.index === gates.length) {
        this.time += u * dt
        this.finish = 8
        this.refresh()
        if (this.time > 0 && (this.best === null || this.time < this.best)) {
          this.record = true
          this.best = this.time
          try { globalThis.window?.localStorage?.setItem(key, String(this.time)) } catch {
            // A blocked storage area still permits session records.
          }
        }
        return
      }
    }
    this.time += dt
  }
}

export function elapsed(seconds) {
  const ticks = Math.round(seconds * 100)
  const pad = value => String(value).padStart(2, '0')
  return pad(Math.floor(ticks / 6000)) + ':' + pad(Math.floor(ticks / 100) % 60) + '.' + pad(ticks % 100)
}
