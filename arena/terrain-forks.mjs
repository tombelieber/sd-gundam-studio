import * as T from 'three'
export function buildTrunkGeometry() {
  const verts = []
  const idx = []
  const sides = 4

  const addBranch = (pts, radii) => {
    const startRing = verts.length / 3
    let ux = 0
    let uy = 0
    let uz = 0
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[i > 0 ? i - 1 : 0]
      const next = pts[i < pts.length - 1 ? i + 1 : pts.length - 1]
      let tx = next[0] - prev[0]
      let ty = next[1] - prev[1]
      let tz = next[2] - prev[2]
      const tl = Math.hypot(tx, ty, tz) || 1
      tx /= tl
      ty /= tl
      tz /= tl

      if (i === 0) {
        const rx = Math.abs(ty) < 0.9 ? 0 : 1
        const ry = Math.abs(ty) < 0.9 ? 1 : 0
        ux = ry * tz
        uy = -rx * tz
        uz = rx * ty - ry * tx
      } else {
        const dot = ux * tx + uy * ty + uz * tz
        ux -= tx * dot
        uy -= ty * dot
        uz -= tz * dot
      }
      const ul = Math.hypot(ux, uy, uz) || 1
      ux /= ul
      uy /= ul
      uz /= ul

      const vx = ty * uz - tz * uy
      const vy = tz * ux - tx * uz
      const vz = tx * uy - ty * ux
      const p = pts[i]
      const rad = radii[i]

      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2
        const ca = Math.cos(a)
        const sa = Math.sin(a)
        verts.push(
          p[0] + (ux * ca + vx * sa) * rad,
          p[1] + (uy * ca + vy * sa) * rad,
          p[2] + (uz * ca + vz * sa) * rad
        )
      }
    }

    for (let i = 0; i < pts.length - 1; i++) {
      const r0 = startRing + i * sides
      const r1 = r0 + sides
      for (let k = 0; k < sides; k++) {
        const kn = (k + 1) % sides
        const a = r0 + k
        const b = r0 + kn
        const c = r1 + k
        const d = r1 + kn
        idx.push(a, b, d, a, d, c)
      }
    }
  }

  addBranch(
    [
      [0.000, -1.200, 0.000],
      [0.015, -0.300, 0.008],
      [0.028, -0.140, 0.014],
      [0.014, 0.160, 0.008]
    ],
    [0.046, 0.030, 0.027, 0.022]
  )
  addBranch(
    [
      [0.028, -0.140, 0.014],
      [0.256, -0.048, 0.082],
      [0.470, 0.150, 0.095]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.019, -0.250, 0.010],
      [0.062, -0.162, 0.254],
      [0.053, 0.010, 0.477]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.025, -0.085, 0.013],
      [-0.174, 0.044, 0.184],
      [-0.351, 0.250, 0.297]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.024, -0.195, 0.012],
      [-0.158, -0.112, -0.132],
      [-0.348, 0.050, -0.217]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.023, -0.035, 0.012],
      [0.132, 0.096, -0.204],
      [0.187, 0.300, -0.409]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.015, 0.130, 0.009],
      [-0.078, 0.282, -0.036],
      [-0.140, 0.460, -0.100]
    ],
    [0.018, 0.012, 0.007]
  )
  addBranch(
    [
      [0.014, 0.160, 0.008],
      [0.108, 0.292, 0.058],
      [0.180, 0.440, 0.140]
    ],
    [0.020, 0.013, 0.007]
  )
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}
