/*! True Digital Orthophoto 2025 via CSDI Portal, Lands Department. © Government of the Hong Kong Special Administrative Region and relevant organisations. https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1701762716904_4826 */
// Estimated canopy infill sites derived from orthophoto suitability mask, not measured individual trees
const CELL = 1.5
const MARGIN = 8
const EDGE = 7
const LIMIT = 3200
const CLEAR = 0.66
const BUCKET = 4
const TOTAL = 16618
const STEPS = [10271, 4867]
const STARTS = [137, 5119]
const TILES = [
  [-437, 386, 98, 80, 0],
  [-490, 276, 133, 66, 7840]
]
const PACKED = 'vvr//////////0+rqqqqqqqqquv///+///v9/////////7/hqqqqqqqqqqqu+r+/+urn//////////8LqKqqqqqqqqq6rr+v/7/2//////////+/gKuqqqqqqqr6/v///7+7///////////vAu6qqqqqqqquvvv+v7/v/////////y8aEuCqqqqqpqqqqr/+77/7/+///////69gkAC+qqqqqqqqqq+6vv/7r/7//////78ARAL5qqqqqqqqqqrqr+///oD///+/+G8BABBAv6qqqqqqqqqqqv6/v5/+//+/hr8AAAAA4Kuqqqqqqqqqqrv6/7/+////gqgIAAAAAP6qqqqqqqqqqq6q/u//////ovgHAAAAAICvqqqqqqqqvuuquvr/////R75/AQAAAAD0qqqqqqqq6qq/q/6/////L+CPLwAAAACAr6qqqqqqqququrr/6///mwD4vwkAAAAA4Kuqqqqqqqqq+rv+u///P0CB/38AAQAAAP6qqqqqquqrqqqq7u///0ZA0P8bAAAAAICvqqqqqqruq6qqqu7//z8gGvi/AgQAAADwq6uqqqrq66qqq/r///8LgoL/LyAAAgCqv66qqqqq/6qqqurq///7qhS4/ZsBqgAg+Luurrqq6r6qqqr6r/v/v6Si+f8K0AsAgOL/+/qr6q+qqqqq/7//vwsIAf6vAPgBAAD+/7//qq6qqqqqqqr//78AQOD/C4AvAAD4//+//6uqqqqqqqr6//+vAkD//wH4CwDQ//+//6uqqqqqqqqq////bwD+7x8AvgCE////+qqqqqqqqqqq+v+/7h/5/+oCQGoU/uL/7/qrqqqqqqqqqv//qv/3v769AoAA5Av+/7/qq6qqqqqqqvr//////0O+LwAAgB7g//+/qqqqu6qqqqr//y/9/2/6vwkAAGoA/v//r6qq+qu6qqr6/79C6///v68AAKgA+qu+666q6v++qqqq//+/PuL//7kvVaVD+CuA//+qqr6vqqqq+v///x/8////f6C/+P8BqPq/ru+7qqqqqv////+a/////y/+mf9rAQCmrr7/q6qqqvr//+/////////77+//HwAAgP/6/66mpqr///////////+//76/vwQAAOD/v7Oqqlb5//+//v////////+vS6oCAAD+r++vqmqp/////+//////////X3h4AADoq+6rqqqp9v/////7////////r/+CBwDkv6qqeoCqpv///////////////+crKQAA6fqqqiqoqvr///////////////86qAAAAPy/qu7rqqr//////7///7////+qqgIAAOD/v6quqmX5/////////////////wcAAKD7/q66amap/////////v///////6kAQACt+quq+qqZ+v////+//////////z8AAABgAKrqqquauf////////////////8HAAAACgCrrqqqmfv/////9/////////v/BgBQgAK0qquqpWn/////////////////vwAAACioq6qqWqn2////////7////////x8AAJBQ+Kqrqpqa//////////////////8CAEALAb76u6um9f////////////8//v+/AACYUYD//6aqVv//////////////////LwCALQGg/6+7pvX//////7///////////wEA6K8A/uf/qlr/////////////+///9y8AgP+v+j+o7qv1////////+//7//////8CgP7/v6oKQL5a/////////////////2+9AFj/+wOQAOCr9v///////////////+/nrwDg/28AEBC4av/////////3/////////y8A5P8DAACKq/b///////+//v////////8BAPi/AAAltKr/////////////////v78vAAD6r6AAgOb6/////7/////////v////GwAA+q8LEGiu//////+//////////////6oGAPm/gOqi+v////////////////////2/AlT0G+H+uv//////////9///////f///K0TiLxbo7/b////////////////////7/wKB/xeE/xv////////////////////v/78Cav+A/6/6//////////////////////9PIuAr+L+A//////////////////////+/5Qba2f8L8P////////////////////////8C/K+/AP////////////////f///////+7UvqgH/D//////+////////////+v/v/vKYCq0gb//////////////////////8/v7UvoJz75/////////////////7///6///78IuODq///////////////////////7/v8rgAou+r++/////////////v////////+/FvSqAK/q///////////////9////////L4G/AfCq/v/////////////+//v//////xLwC0Cv+v////////////////7////7/y+B/gLwr//////////////////+//+///8W4L8A/+///7////////////////////9fAKgL8P/+//////////+/////////////CoDrAf//q+v///+/q6qqqqqqqqqqqqq66q++v7//+0+/5Cs9APz/767u//+/q6qqmqqqqqqqqqqq6u/v//v6//7iAvr/GvD//77+////v6qqqqpmqqqqqqqquv6r//vh7+8rH8D/f8D//7/q+////6uqZpplmqqqqqqqqu6r6r8L6vv//2L//wL//6ur/////7/qqqpWqZqqqqqqqq6qqv4uAP77v////6/+77+qv///n/+6r6VWpaqqqqqqqqqqqrr7KeD/rv//////7+uquv//v///v2pllaqpqqqqqqqqqq+v6wXq/vG//v//v7+rqu7//6//+qtVlamaqqqqqqqqvu7//5sB/mS+4P7//6+uqrr+///n/rpVVZWqqqqqqqqqqrr6r/4D+P+/Qv///7qqqqr///+//u9WVVmmmqqqaaqqqvr67/ov9vv/APj//6qqqqqq/////7+qVWWlpaqqqaqqqqqq6r//////R4D6//qvqqqq/v/+//u/VVllaqqqqmqqqqrqqv//////+wbqv6uraqqq/v57/e+/WmlVqWmaqqqmqaqqqv7/r/9f+a8A/r6qqqqa6vu/+67vr1VVaapqqqqqqqqquqr7r/9fgr8A+P/qqpaqqr7/v//rrmpVaZmqqqqmqqqqqqr7//9fL/iC+v//qlaZqvr/v//v76pVpamqqqqqqqqqqqr7/v+v/tKv////v1pmqfq7/v+/+6qWVaXqqq6qqqqqqqr+6///6l/////+/6plqaaq/+/vumuaVmWqrv6qqqqqqqr//+//r33/////r6pmVarq67r++69mWpWqqqCrqqqqqqr+////v1v+////v7uWlaqqv+ur+/+mqpWmqmK4rqqqqqrr+//////+//r//+9aVWqqqqr/6qtapVqZqrqgqqqqqqqqqv///+r//////++vmpqpqqqqqquqlpqlquoH6qqqqqqqqv7/////7////+//qlVpqqmq+rqqWpqVqqorqKqqqqqqqqr++ur//v+v////q6qaqpaqqvqqqqqWpaW+oqqqqqqqqqrqqur////7////u2paqqqqqqqqqqpWZaqq76uqqqqqqqrq6++/////////r6qqlaqqlqqrpqZVqVmpqqqqqqqqqqqqqr/v/////////6qqmq6mqqquqVVaWWWqqqqqqqqqqqqqqr//+/+//v///6uqq6qrvqqqqlmVlZapqqqqqqaqqqqqqqq6//+/6v///7+prqqr6qq6qlaVlWlZaqqqqamqqqqqqvr7v////67+/7+q+qr6/7//qmpValaqaaqqqqaqqqqqqqr+v/7///v6//+r66reka6/qqtaWWWZqqWqqaqWaqqqqqquu7v7uu7v//+rvu+/BPzru7pqVaVWlZaqplVWqqqqqqr67/r//6/+///v6v+vAvSmu2pqVlWlplmpVpZWqqqqqqqq/7u///qr/v//rv//Bvnnr66CmlVqqmaZpVpZpaqqqqqqqvvu/74u8P//r6r+L5qfu68aqKqpqqqppmlWqaqqqqpqqr7u/r6+wP////r+vxg4/KqCkaqqqquqaqWqpaqqqqqqqvr676/uAqf+/6u6vxDg2QIAFmCr6paqmqmqqaqaqqqqqqr+/7vqH5z//6+qvhCA/wIACoCvurqqaqlqlaqqqqqqqqq66v+vr/Dv/7+q6kIA2gsAJKj/v6j6qqpqlqqqqqqqqqq6//+7L9X///67qgIACL4C4Pr/r0KAq6pplaqqpqqqqqrq/7+vvlD///u/qgpQAPgKQP//vwcAuKqqqqqqqqqqqqqq+/uurwD9L/6/4H8AAKACKv7/vx5A4Kqqqvrrqqqqqqqq/7+//gL0v/j/QqUBAKAA+P///78AAK6aquoL/qqqqqqqrr/++wvQ////S58KAIAC4P///78CAOCrlqYu8O+vqqqqvv/+/6pC///+H2UAAAAegP///78AAECvqqq+pP+vqqqquur/v68L/P/T/yoQBAD0Av3//6sAABC4qqqq/+//qqqq6q///78v8P///yulAgCAL/Du/w8CEEDgqqqq/mr/q6qqqr+6////wv///wf+CgBA/+b/669AAAGAr6qq/gP+r6qqqu7/vv//C////ZL+uxKg////6v+oAgAA/q6q+hv4r6qqqqr+//7/L/z/+eP//6/q//////7/LwCg/rqq6y+Av6+qqvr6/+/vu/D7w9//////v/L/v7v6/4Lqf0G6/j8A/quqrqqqv7//vsKfa3v//////+7//7+qeq///wfgr/8C+L+r/r7q//v7ugH/7l/87/////////qr6v7//y+A//uv4P+v/7/+/////we8+v////////9a/e+7qu///78A/uvv6v+//rv/7//+/y/wq//3v/6/qv9/+f9H//////8A9K/7////+r+77/+//+/Cv/+b////APj///8f+P7///8LhK/u/+q/7////////+8L+f+/9P//F+D/7/+/oP7//78vQKyq/v+/r6u/v/7///8v/q+p7///P9D//7/oW/r/////Aviq7v//u/7v//////7//z8A/f///4b7//8Cvun+///+b+irqqr+v7u//////+v///8CoP////+///+v+N///////4D/qqrq//////////+v+G+ugOb//7v/9///7//v+////wa+q7qr///+//7///8rQL64AAD//6/4/++v/v/7/////wf0r6qq/v///////+++APDiAoBa/69a/54r+L/u/////y+QqKq66r///7//+v/+AtACCgAu+J8i/Hto0P////+v/7+AoKq66vv+////uv7/H0ALGAC4gOqL+i4p6P/r//8vlH4G6qqquqr+rr//v/v/vwQsAACgEL2/vrogoP6///8/BHC/8Kuqrqrqq+r//////1cA'

const h01 = (n) => {
  let z = Math.imul((n + 1) | 0, 0x9e3779b9)
  z = Math.imul(z ^ (z >>> 16), 0x85ebca6b)
  z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35)
  return ((z ^ (z >>> 16)) >>> 0) / 4294967296
}

const bKey = (bx, bz) => (bx + 65536) * 131072 + (bz + 65536)

export function recoverGroves(crowns, crown) {
  if (!Array.isArray(crowns) || typeof crown !== 'function') return 0
  const raw = atob(PACKED)
  const buckets = new Map()
  let maxR = 1.92
  const addCrown = (x, z, r) => {
    const k = bKey(Math.floor(x / BUCKET), Math.floor(z / BUCKET))
    let list = buckets.get(k)
    if (!list) {
      list = []
      buckets.set(k, list)
    }
    list.push(x, z, r)
    if (r > maxR) maxR = r
  }
  const inSurvey = (x, z) => {
    let t = 0
    while (t < TILES.length) {
      const [w, n, c, r] = TILES[t]
      if (x >= w - MARGIN && x <= w + c * CELL + MARGIN && z >= n - MARGIN && z <= n + r * CELL + MARGIN) return true
      t += 1
    }
    return false
  }
  let i = 0
  while (i + 3 < crowns.length) {
    const cx = crowns[i]
    const cz = crowns[i + 2]
    const cr = crowns[i + 3]
    if (cr > 0 && Number.isFinite(cx) && Number.isFinite(cz) && Number.isFinite(cr) && inSurvey(cx, cz)) addCrown(cx, cz, cr)
    i += 4
  }
  const hits = (x, z, r) => {
    const bx = Math.floor(x / BUCKET)
    const bz = Math.floor(z / BUCKET)
    const span = Math.min(4, Math.max(1, Math.ceil((CLEAR * (r + maxR)) / BUCKET)))
    let dz = -span
    while (dz <= span) {
      let dx = -span
      while (dx <= span) {
        const list = buckets.get(bKey(bx + dx, bz + dz))
        if (list) {
          let j = 0
          while (j < list.length) {
            const ddx = x - list[j]
            const ddz = z - list[j + 1]
            const minD = CLEAR * (r + list[j + 2])
            if (ddx * ddx + ddz * ddz < minD * minD) return true
            j += 3
          }
        }
        dx += 1
      }
      dz += 1
    }
    return false
  }
  const used = new Uint8Array(TOTAL)
  const split = TILES[1][4]
  let added = 0
  let pass = 0
  while (pass < 2 && added < LIMIT) {
    const step = STEPS[pass]
    let idx = STARTS[pass]
    let k = 0
    while (k < TOTAL && added < LIMIT) {
      if (!used[idx]) {
        const cls = (raw.charCodeAt(idx >> 2) >> ((idx & 3) << 1)) & 3
        if (cls >= 2) {
          const tile = idx < split ? TILES[0] : TILES[1]
          const local = idx - tile[4]
          const row = (local / tile[2]) | 0
          const col = local - row * tile[2]
          const seed = (pass * TOTAL + idx) * 4
          const x = tile[0] + (col + 0.06 + 0.88 * h01(seed)) * CELL
          const z = tile[1] + (row + 0.06 + 0.88 * h01(seed + 1)) * CELL
          const edge = Math.min(x - tile[0], tile[0] + tile[2] * CELL - x, z - tile[1], tile[1] + tile[3] * CELL - z)
          const t = edge / EDGE
          const keep = edge >= EDGE ? 1 : t * t * (3 - 2 * t)
          if (h01(seed + 2) <= keep) {
            const u = h01(seed + 3)
            const r = cls === 3
              ? (pass === 0 ? 1.12 + 0.8 * Math.sqrt(u) : 0.94 + 0.66 * u)
              : (pass === 0 ? 0.82 + 0.68 * u : 0.82 + 0.44 * u)
            if (!hits(x, z, r)) {
              const prev = crowns.length
              crown(x, z, r)
              if (crowns.length >= prev + 4) {
                addCrown(crowns[prev], crowns[prev + 2], crowns[prev + 3])
                used[idx] = 1
                added += 1
              }
            }
          }
        }
      }
      idx += step
      if (idx >= TOTAL) idx -= TOTAL
      k += 1
    }
    pass += 1
  }
  return added
}
