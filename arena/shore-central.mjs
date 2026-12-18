import { wanChai } from './shore-wanchai.mjs'
/*! © OpenStreetMap contributors | ODbL 1.0. https://www.openstreetmap.org/copyright */
// The Central waterfront is a sequence of distinct public spaces. Local
// coordinates follow each parcel's long edge and the neighbouring roads.
import { reclamation } from './shore-works.mjs'
import { ferryWalk } from './shore-walk.mjs'

function plan(stone, box) {
  const foliage = []
  function area(points, color, height = -.988, turf = false) {
    stone.surface(points.map(v => v * 10), height, color, turf ? 38 : 8, turf)
  }
  function landscape(points) {
    area(points, 0x708758, -.987, true)
  }
  function bed(x, z, a, b, spacing, size, bush = false) {
    const n = Math.max(1, Math.round(Math.hypot(a - x, b - z) / spacing))
    for (let i = 0; i < n; i++) {
      const k = (i + .5) / n
      foliage.push({ x: x + (a - x) * k, z: z + (b - z) * k, size, bush })
    }
  }
  function site(x, z, heading = 0) {
    const c = Math.cos(heading), s = Math.sin(heading)
    function at(u, y, v) {
      return [x + u * c + v * s, y, z + v * c - u * s]
    }
    function part(u, y, v, w, h, d, color, lit = false, roll = 0) {
      box(...at(u, y, v), w, h, d, color, heading, roll, lit)
    }
    function tile(u, v, w, d, y, color, repeat = 4) {
      stone.strip(at(u - w / 2, y, v - d / 2), at(u - w / 2, y, v + d / 2),
        at(u + w / 2, y, v + d / 2), at(u + w / 2, y, v - d / 2),
        d / repeat, w / repeat, color)
    }
    function screen(u, v, w, bottom, top, color) {
      stone.strip(at(u - w / 2, bottom, v), at(u + w / 2, bottom, v),
        at(u + w / 2, top, v), at(u - w / 2, top, v),
        w / 3, (top - bottom) / 3, color, color)
    }
    function shrubs(u, v, w, size = 1.34) {
      const [ax, , az] = at(u - w / 2, 0, v), [bx, , bz] = at(u + w / 2, 0, v)
      bed(ax, az, bx, bz, size * .76, size, true)
    }
    return { at, part, tile, screen, shrubs }
  }
  function along(x, z, a, b) {
    return { ...site((x + a) / 2, (z + b) / 2, Math.atan2(z - b, a - x)), length: Math.hypot(a - x, b - z) }
  }
  return { stone, area, landscape, bed, site, along, foliage }
}

function wheelPark({ stone, area, landscape, bed, site, along }) {
  // Lawns either side of the wheel are separated by its north-south queue.
  area([-109,119,-104,119,-96,116,-90,132,-104.5,135.5], 0xc5b297)
  landscape([-108.9,120.5,-104,120.5,-102.7,123.4,-106.4,125])
  landscape([-105.2,128.6,-102.8,128.3,-99.9,132.2,-104,133.7])
  landscape([-96,116.5,-92.4,127.2,-91,131.5,-95,132.8,-97.2,129.6,-94.3,128,-94.4,121.8,-96.6,120.6])
  landscape([-91.4,113.1,-89.4,112.4,-85.3,125,-88.6,125.8])
  landscape([-101,138.8,-99.4,138.5,-102.4,145.4,-103.4,144.8])
  bed(-107,120.7,-103.6,133.4,2.4,2.45)
  bed(-95.2,130.6,-92.2,129.9,1.7,1.85)
  bed(-96.1,117.4,-94.2,121.6,1.8,1.88)
  bed(-105,132.8,-100.5,130.7,1,1.48,true)
  bed(-93.8,119.7,-89.9,130.3,1.1,1.34,true)
  bed(-91.2,113.4,-87.4,126,2.4,2.38)
  // A stepped seating bowl and small stage occupy the event apron.
  const stage = site(-53.7,171.7,-.336)
  stage.tile(0,0,11.4,14.2,-.985,0xbfa58d)
  stage.tile(2.3,.4,5.05,10.3,-.975,0x625f62)
  stage.part(2, -.84, 0, 4.7,.32,9.6,0x434e53)
  stage.part(3.83,-.16,0,.14,1.34,9.64,0x305466)
  for (const sign of [-1,1]) {
    stage.part(.14,-.135,4.48*sign,.169,1.68,.169,0xbab6a9)
    stage.part(.21,.045,3.97*sign,.38,.88,.55,0x222734)
    stage.part(.053,.45,3.97*sign,.072,.048,.52,0x66ecff,true)
    const tip = stage.at(1.43,1.05,0)
    stone.gable(stage.at(-.62,.75,4.94*sign),stage.at(4.51,.67,4.94*sign),tip,0xe5ddc4)
    const u = sign === 1 ? 4.51 : -.62
    stone.gable(stage.at(u,sign>0 ? .67 : .75,-4.94),stage.at(u,sign>0 ? .67 : .75,4.94),tip,0xf6f1e1)
  }
  for (let i = 0; i < 5; i++) {
    const h = .115 + .087 * i
    stage.part(-2.36 - i * .55, -.987 + h / 2, 0, .52,h,7.4,0xa89176)
    if (i % 2 === 0) stage.tile(-2.36-i*.55,0,.4,7.34,-.975+h,0xcdab78)
  }
  // Fabric shade sails mark the entrances to the ticket office and fair.
  for (const [x,z,n] of [[-91.5,139.3,2],[-102.85,118.8,1],[-100,154.75,1]]) {
    const canopy = site(x,z,.336)
    for (let i=0;i<n;i++) {
      const u = i * 3.5 - 1.75 * (n - 1), v = i * .93
      const peak = canopy.at(u,1.39,v)
      for (let k=0;k<6;k++) {
        const a = k * Math.PI / 3, b = (k+1) * Math.PI / 3
        const px = u + Math.cos(a) * 2.18, pz = v + Math.sin(a) * 2.18
        const height = k%2 ? .49 : .81
        stone.gable(canopy.at(px,height,pz), canopy.at(u + Math.cos(b)*2.18,1.3-height,v + Math.sin(b)*2.18),
          peak,k%2 ? 0xe4d4b0 : 0xfff5dc)
        if (k%2===0) canopy.part(px,-.105,pz,.074,1.89,.074,0x78818a)
      }
      canopy.part(u,.85,v,.31,.078,.32,0xffcd72,true)
      canopy.part(u,-.692,v,1.91,.58,1.15,0x277c7e)
      canopy.part(u,-.369,v,2.1,.083,1.31,0xf1e6d2)
    }
  }
  // Strings of festival pennants and warm light at the two market gates.
  const fair = site(-79.5,157.6,-.336)
  for (const u of [-16.5,16.5]) {
    for (const side of [-1,1]) {
      fair.part(u,.04,side*3.42,.086,2.1,.086,0x3c5461)
      fair.part(u,1.1,side*3.42,.179,.103,.158,0xffc87d,true)
      fair.part(u,.518,side*3.51,.055,.85,.69,side===1 ? 0xc65e36 : 0x147788)
    }
    fair.part(u,1,0,.061,.08,6.847,0xd5c7a8)
    for (let j=-7;j<=7;j++) {
      const a = j*.448
      stone.gable(fair.at(u,.982,a-.216),fair.at(u,.982,a+.216),fair.at(u,.493,a),
        [0xe1563b,0x3e9792,0xffcf73,0xe5e7d5][(j+8)%4])
    }
  }
  // Brick promenade and planted buffer along the event-space perimeter.
  const east = along(-96.7,163.7,-50.5,180.8)
  east.tile(0,0,east.length,1.68,-.984,0xc8b59b)
  east.shrubs(3, -.42, east.length - 9)
  bed(-93.6,164.4,-50,180.4,3.75,2.51)
  bed(-85.8,141.3,-69.5,149.6,3.6,2.27)
  bed(-96.2,146.2,-89.6,133.8,2.8,2.19)
  bed(-61,158.5,-46,165.7,3.1,2.42)
  for (const [x,z,a,b] of [[-100,150,-94,134],[-97.2,140,-83,135],[-79,142.6,-67,149.9],[-66,148.7,-60.2,157.5]]) {
    const line = along(x,z,a,b)
    line.tile(0,0,line.length,1.14,-.98,0xcea891)
    line.shrubs(0,.71,line.length-.55)
  }
}

export function central(stone, box) {
  const parcels = plan(stone, box)
  wheelPark(parcels)
  reclamation(parcels)
  ferryWalk(parcels)
  wanChai(parcels)
  return parcels.foliage
}
