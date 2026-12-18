// A temporary outdoor market on the Central Harbourfront Event Space.
// The low awnings leave the exhibition apron and through routes clear.
export function market(stone, box) {
  const yaw = -.336
  const c = Math.cos(yaw), s = Math.sin(yaw)
  function point(x, y, z) {
    return [-79.5 + x * c + z * s, y, 157.6 - x * s + z * c]
  }
  function place(x, y, z, w, h, d, color, roll = 0, lit = false) {
    box(...point(x, y, z), w, h, d, color, yaw, roll, lit)
  }
  stone.strip(point(-19, -.986, -9.5), point(17, -.986, -9.5),
    point(17, -.986, 9.5), point(-19, -.986, 9.5), 9, 4.75, 0xbfa189, 0x967f71)
  for (let i = -3; i <= 3; i++) {
    const x = i * 4.8
    place(x - 2.4, -.977, 0, .14, .012, 19, 0x7b7367)
    for (const sign of [-1, 1]) {
      const z = sign * 6.25
      const color = [0x457885, 0xbf6035, 0x4a677c, 0xe3cd9f][(i + 5 + sign) % 4]
      place(x - .44, -.97, z + .5, 3.92, .011, 3.75, 0x605f5a)
      place(x, -.68, z, 3.2, .55, 2.35, color)
      place(x, -.53, z - 1.19 * sign, 3.18, .19, .08, 0x344651)
      place(x, -.415, z - 1.23 * sign, 3.24, .045, .12, 0xffdc97, 0, true)
      for (const k of [-1,1]) {
        place(x + .92 * k, -.293, z, 1.98, .045, 2.87, 0xe9e1cf, -k * .255)
        place(x + 1.84 * k, -.56, z, .08, .126, 2.84, color)
      }
      if (i % 2 === 0) {
        place(x, -.18, sign * 4.11, .046, 1.62, .046, 0x526174)
        place(x + .48, .308, sign * 4.11, .93, .38, .024, color)
      }
    }
  }
  for (const z of [-2.7, 2.7]) {
    for (let i = -2; i <= 2; i++) {
      place(i * 8, -.22, z, .047, 1.55, .047, 0x455363)
      if (i === 2) break
      for (const sign of [-1,1]) {
        place(i * 8 + 4 + sign * 2, .379, z, 4.04, .018, .018, 0x3f4949, sign * .075)
        for (const d of [1, 3]) {
          place(i * 8 + 4 + sign * d, .153 + d * .075, z, .13, .154, .13, 0xffae62, 0, true)
        }
      }
    }
  }
}
