/*! Covered connections derived from © OpenStreetMap contributors | ODbL 1.0.
 * https://www.openstreetmap.org/copyright
 */
import { quayClock } from './shore-clock.mjs'

// Curve along Central Pier Waterfront behind each of the ferry gates.
export const coveredRoutes = [
  [-209,67,-176,75.5], [-176,75.5,-157,81.3], [-157,81.3,-127,90.87],
  [-127,90.87,-106,98.3], [-106,98.3,-91.6,104.05], [-88.29,113.6,-84.1,126.1],
]

function roof(plan, x, z, a, b, width, top, paint, spacing) {
  const { at, part, tile, length } = plan.along(x,z,a,b)
  const { strip } = plan.stone
  const n = Math.max(1,Math.round(length / spacing))
  const lift = top > 1 ? .14 : .095
  tile(-.19,.24,length,width * 1.14,-.957,0x898884,.97)
  for (const sign of [-1,1]) {
    const d = width * .5 * sign, u = length * .5 + .044
    strip(at(-u,top,d),at(u,top,d),at(u,top + lift,0),at(-u,top + lift,0),
      length / 2.4,.28,paint,0xf0edde,5)
    part(0,top-.028,d,length+.088,.075,.064,0xeff1ed)
    part(0,top-.105,d*.67,length-.16,.032,.06,0xffd395,true)
    for (let i=0;i<n;i++) {
      const p = ((i+.5)/n-.5)*length
      strip(at(p-.024,top+.01,d),at(p+.024,top+.01,d),
        at(p+.024,top+lift+.01,0),at(p-.024,top+lift+.01,0),.05,.1,0xa0b7c0)
    }
  }
  return { at, part, tile, length, n }
}

function arcade(plan) {
  for (const [x,z,a,b] of coveredRoutes) {
    const { part, length, n } = roof(plan,x,z,a,b,1.29,.13,x < -91 ? 0xf5f4ec : 0x86c2c9,3.26)
    for (let i=0;i<=n;i++) {
      const u = (i/n-.5)*(length-.37)
      for (const sign of [-1,1]) part(u,-.424,sign*.519,.067,1.125,.071,0xe0dbcd)
      part(u,.026,0,.072,.141,1.15,0xa9b5b6)
    }
  }
  // Short boarding ramps drop from each upper concourse into the arcade.
  for (const [x,z,a,b,rise] of [
    [-205.64,65,-206.41,67.65,.01],[-186.8,70.43,-187.4,72.54,.01],
    [-167.84,75.5,-168.32,77.8,.12],[-148.9,80.88,-149.9,83.6,.12],
    [-130.46,87,-131.3,89.54,.12],[-112.09,93.96,-112.94,95.95,.17],
    [-94.04,101.8,-94.6,102.86,.24],
  ]) {
    const { part, at, length } = plan.along(x,z,a,b)
    const deck = -1 + rise
    const ramp = (offset,span,tint) => {
      const p = -length*.5-.04, q = length*.5+.08
      plan.stone.strip(at(p,deck,offset-span),at(p,deck,offset+span),
        at(q,-.941,offset+span),at(q,-.941,offset-span),.56,.62,tint)
    }
    ramp(0,.85,0xe2daca)
    for (const sign of [-1,1]) {
      ramp(.74*sign,.054,0xf7ce6e)
      part(0,-.665,sign*.855,length,.22,.05,0x689a9f)
      part(0,-.529,sign*.855,length,.047,.065,0xffd79a,true)
    }
    part(0,.273,0,length+.15,.1,1.958,0x70b1b3)
  }
  plan.bed(-162,85.5,-127.6,96.66,2.98,2.28)
  plan.bed(-210,68.95,-176,78.35,2.52,2.03)
  plan.bed(-157,83.2,-123,94.15,1.42,1.39,true)
}

// Two covered bridges span active streets. Their decks clear a double-decker
// bus and carry no columns over the carriageway.
function crossing(plan, x,z,a,b) {
  const { part, at, length, n } = roof(plan,x,z,a,b,1.46,1.28,0x9fb8be,2.61)
  part(0,.342,0,length,.17,1.44,0xf0ede6)
  for (const sign of [-1,1]) {
    part(0,.534,.66*sign,length,.23,.061,0x557e94)
    part(0,.688,.66*sign,length,.063,.071,0xcfb267)
    for (let i=0;i<n;i++) {
      const u = ((i+.5)/n-.5)*length
      part(u,.87,sign*.665,.054,.87,.076,0xc7d5d5)
      if (i%2===0) {
        const h = .58, v = sign*.716
        plan.stone.strip(at(u-.9,h,v),at(u+.9,h,v),at(u+.9,h+.33,v),at(u-.9,h+.33,v),
          .4,.12,i%3===0 ? 0xb23b28 : 0x337087)
      }
    }
  }
  part(length*.5-.08,-.36,0,.324,1.32,1.16,0x929990)
}

function descent(plan,x,z,a,b) {
  const ramp = plan.along(x,z,a,b)
  const { length, part, at } = ramp
  const u = length*.5
  for (const [y,color,width] of [[.36,0xadada3,.59],[1.332,0x8fc0c4,.75]]) {
    plan.stone.strip(at(-u,y,-width),at(-u,y,width),at(u,y-1.21,width),at(u,y-1.21,-width),
      .3,2.23,color)
  }
  for (let i=-3;i<=3;i++) {
    const y = .719 - i*.188
    for (const sign of [-1,1]) part(i*length/6.08,y-.483,.61*sign,.069,.956,.062,0xf2f2eb)
  }
  part(0,-.615,0,.37,.73,.99,0x8f9999)
}

function terminal(plan) {
  crossing(plan,-110.3,103.07,-114.48,112.55)
  crossing(plan,-179.25,79.6,-177.46,104.55)
  descent(plan,-114.48,112.55,-108.58,117.5)
  descent(plan,-177.46,104.55,-180.09,111.79)
  plan.landscape([-189.2,101.1,-185,102.6,-158.3,117.8,-157.8,119.4,
    -158.6,126.5,-168.6,123.2,-179.7,118.4,-183.8,111.5,-189,107.2])
  plan.landscape([-171.3,123.7,-157.9,127.37,-158.6,131.76,-170.9,128.5])
  plan.bed(-187.8,103.1,-161,117.2,2.7,2.51)
  plan.bed(-176,117.9,-157.6,125.8,3.07,2.87)
  plan.bed(-173.6,116.04,-156.86,123.47,1.26,1.48,true)
  plan.bed(-193.8,112.9,-167.2,123.23,3.1,2.4)
  const axis = plan.along(-179.87,112,-157,124.1)
  axis.tile(0,0,axis.length,1.48,-.982,0xc8b398)
  axis.tile(0,1.67,axis.length,.57,-.981,0xd2beac)
  // Slim shelters in the gaps between the bus bays.
  for (const [x,z,a,b] of [[-143.15,102.52,-131,110.45],[-143.69,104.35,-131.26,112.81],
    [-139,100.925,-130.24,105.106]]) {
    const { part, length } = roof(plan,x,z,a,b,.53,-.247,0xc8b59c,2.41)
    for (let i=-2;i<=2;i++) {
      const u = i * length / 4.4 + (i === 0 ? .079 * length : 0)
      part(u,-.604,0,.059,.734,.059,0x6b6862)
      if (i%2===0) part(u,-.435,-.033,.54,.191,.053,0xcc442d)
    }
  }
  // A planted median and traffic island at the bus turnaround.
  plan.landscape([-143.9,110,-140.8,111.7,-131.5,117.5,-132.45,119.4,-144.2,112.8])
  plan.bed(-144,111.38,-132.4,118.8,2.68,2.15)
  plan.bed(-144,112.04,-133.01,118.95,.98,1.24,true)
  const circle = []
  for (let i=0;i<24;i++) {
    const theta = i*Math.PI/12
    circle.push(-122.05+2.26*Math.cos(theta),104.2+2.26*Math.sin(theta))
  }
  plan.landscape(circle)
  plan.bed(-123.72,104.2,-120.4,104.2,1.25,1.57,true)
  plan.bed(-122.05,103.1,-122.05,105.2,2,2.14)
}

function waterfrontGardens(plan) {
  // The Wan Chai promenade follows the slight bend in the shoreline.
  for (const [x,z,a,b,w] of [[20,176.2,39.2,182.74,2.9],[40,182.83,44.05,183.16,2.67],
    [46.44,184.2,65.2,185.51,2.84],[65.73,185.8,73.7,187.53,2.06],
    [80.1,188.4,92.65,184.83,1.76]]) {
    const { at, part, length, shrubs } = plan.along(x,z,a,b)
    const points = []
    for (const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]) {
      const [px,,pz] = at(length*u/2,0,w*v/2)
      points.push(px,pz)
    }
    plan.landscape(points)
    plan.bed(x,z,a,b,2.93,2.26)
    shrubs(0,.56,length,1.34)
    part(0,-.86,-w*.42,length,.192,.22,0xccc3b3)
    part(0,-.742,-w*.42,length,.049,.283,0x8f6048)
  }
  for (const [x,z,a,b] of [[21.3,180.5,28.7,183.3],[35.2,185.65,43,186.15],
    [47.06,186.82,54.1,187.43],[62.82,187.75,69,188.36]]) {
    const { part, length } = roof(plan,x,z,a,b,1.29,.112,0xe1d4bc,2.81)
    for (const sign of [-1,1]) {
      part(sign * length * .426,-.444,0,.125,1.082,.347,0x688482)
      part(sign * length * .426,.005,0,.174,.099,1.19,0x486364)
    }
    part(0,-.91,.34,length*.65,.137,.291,0xbdb49b)
    part(0,-.837,.34,length*.67,.041,.309,0x966040)
  }
}

export function ferryWalk(plan) {
  arcade(plan)
  terminal(plan)
  waterfrontGardens(plan)
  concourse(plan)
  quayClock(plan)
}

// Wrap the two long faces of the existing concourse. The stepped CSDI
// footprint and its roof height are preserved under these thin mouldings.
function concourse({ along }) {
  for (const [x,z,a,b] of [
    [-116.3,96.9,-107.2,100.7],[-107,100.3,-101.8,102.4],[-102,102.9,-93,106.6],
    [-94.2,109.7,-108.6,104.2],[-108.4,103.7,-117.6,100],
  ]) {
    const { part, screen, length } = along(x,z,a,b)
    const n = Math.round(length / 1.03)
    screen(0,-.024,length,-.99,-.85,0xa99f8b)
    screen(0,-.024,length,.018,.376,0x42726b)
    screen(0,-.024,length,1.071,1.504,0x487768)
    part(0,.071,-.146,length,.082,.29,0xf3e6cc)
    part(0,1.396,-.127,length,.087,.206,0xede2c7)
    part(0,1.593,-.044,length,.11,.37,0x578780)
    part(0,.298,-.047,length-.1,.041,.034,0xffdc87,true)
    for (let j=0;j<=n;j++) {
      const p = (j/n-.5)*(length-.08)
      screen(p,-.061,.121,-.966,1.56,0xffedc8)
      screen(p,-.066,.274,.941,1.227,0xe7dbc4)
      screen(p,-.066,.274,-.129,.039,0xe7dbc4)
      if (j < n) {
        const mid = p+(length-.08)/n/2
        screen(mid,-.059,.042,-.915,.039,0xab9f91)
        screen(mid,-.059,.042,.42,1.213,0xab9f91)
      }
    }
  }
}
