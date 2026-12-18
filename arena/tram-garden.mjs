/*! Parapet sections adapted from the 3D Visualisation Map via CSDI,
 * Government of the Hong Kong SAR, Lands Department and relevant organisations.
 * https://portal.csdi.gov.hk/csdi-webpage/doc/TNC
 * Road centreline © OpenStreetMap contributors. https://www.openstreetmap.org/copyright */

// Median finishes on both sides of the Garden Road crossing, in linear RGB.
const tint = (r, g, b) => [r, g, b].map(c => Math.pow(c / 255, 2.2))
const cap = tint(152,151,135), lip = tint(216,229,246), ledge = tint(122,113,111)
const wall = tint(164,160,145), concrete = tint(167,161,152), shade = tint(141,137,135)
const soffit = tint(95,95,95), drip = tint(71,80,83)

// Use the two measured parapet profiles of 11-SW-13B I341871529502063A0.
// Follow the existing lane edge and grade. The elevated road surface,
// underside, traffic and collision keep their original coordinates.
export function gardenParapets(network, face) {
  const route = network.find(r => r.elevated && r.lanes === 3 && r.width === 2.08 &&
    r.path?.[0]?.x === -132.8 && r.path.at(-1)?.x === -173.4 && r.path.at(-1)?.z === 311.7)
  if (!route) return
  const span = route.path.filter(q => q.x <= -159.6)
  if (span.length < 4) return
  for (const side of [-1, 1]) {
    const [height, projection, depth] = side > 0 ? [.1953, .1206, .0641] : [.1873, .0819, .036]
    const colors = [wall, cap, cap, cap, side > 0 ? concrete : shade, ledge, lip, lip, shade, soffit, drip]
    let prev
    for (let i = 0; i < span.length; i++) {
      const p = span[i], mag = Math.hypot(p.dx, p.dz)
      const nx = p.dx / mag * side, nz = p.dz / mag * side
      const point = (w,y) => [p.x + nx * w, p.y + y, p.z + nz * w]
      // The final section on either end returns inside the original coping.
      const end = i === 0 || i === span.length - 1
      const edge = .95 * mag, outer = mag + (end ? -.009 : .004)
      const high = end ? .118 : height, far = end ? mag - .001 : edge + projection
      const loop = [
        point(edge,-.002), point(edge,high-.008), point(edge+.006,high),
        point(outer-.006,high), point(outer,high-.008), point(outer,.008),
        point(far-.004,.008), point(far,.002), point(far,-depth+.005),
        point(far-.005,-depth), point(outer,-depth), point(outer,-.086)
      ]
      if (prev) {
        for (let j = 0; j < colors.length; j++) {
          const a = prev[j], b = loop[j], c = loop[j+1], d = prev[j+1]
          if (side > 0) face(a,b,c,d,colors[j])
          else face(b,a,d,c,colors[j])
        }
      }
      prev = loop
    }
  }
}
