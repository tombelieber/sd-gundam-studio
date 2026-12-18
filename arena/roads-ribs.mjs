// Regular roof ribs, 8th white service ribs, and dark trailing reveals
export const crown = [-1, -.8, -.43, .43, .8, 1]
export const drop = [.36, .105, .025, .025, .105, .36]
const RIB = 0xe6e7e0, SVC = 0xeef1f5, SEAM = 0x1e2329
export function ribs(path, section, quad, roofY, longRun = false) {
  if (!path || path.length < 2) return
  const len = path.at(-1).s
  if (!(len > 1e-4)) return
  const n = Math.max(1, Math.round(len / .8))
  const pt = (p, j) => [p.x + p.dx * crown[j], roofY - drop[j] + .018, p.z + p.dz * crown[j]]
  const strip = (s0, s1, rgb) => {
    const a = Math.max(0, Math.min(len, s0))
    const b = Math.max(0, Math.min(len, s1))
    if (b - a <= 1e-4) return
    const p0 = section(path, a)
    const p1 = section(path, b)
    let j = 0
    while (j < crown.length - 1) {
      quad(pt(p0, j), pt(p0, j + 1), pt(p1, j + 1), pt(p1, j), rgb)
      j += 1
    }
  }
  for(let i=0;i<=n;i++) {
    const svc = i % 8 === 0
    const w = svc ? .105 : .041
    const c = i * len / n
    const s0 = i === 0 ? 0 : i === n ? Math.max(0, len - w) : Math.max(0, c - w * .5)
    const s1 = i === 0 ? Math.min(len, w) : i === n ? len : Math.min(len, c + w * .5)
    strip(s0, s1, svc ? SVC : RIB)
    if (longRun && !svc) continue
    strip(s1 < len ? s1 : s0 - .018, s1 < len ? s1 + .018 : s0, SEAM)
  }
}
