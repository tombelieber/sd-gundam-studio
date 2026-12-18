import { ferryLots } from './shore-breach.mjs'
import { shipwright } from './shore-shipwright.mjs'

// CSDI structures marked as ferry terminals keep the same collision bounds.
// Align the long axis of each terminal to its measured waterfront footprint.
function dimensions(lot) {
  let dx = 0, dz = 0, length = 0
  for (let i = 5, j = lot.length - 2; i < lot.length; j = i, i += 2) {
    const a = lot[i] - lot[j], b = lot[i + 1] - lot[j + 1]
    if (a * a + b * b > length) {
      length = a * a + b * b
      dx = a
      dz = b
    }
  }
  const yaw = Math.atan2(dx * Math.sign(dz), Math.abs(dz))
  const c = Math.cos(yaw), s = Math.sin(yaw)
  const edges = [], ends = []
  for (let i = 5; i < lot.length; i += 2) {
    edges.push((lot[i] * c - lot[i + 1] * s) / 10)
    ends.push((lot[i] * s + lot[i + 1] * c) / 10)
  }
  const [l, r, a, b] = [Math.min(...edges), Math.max(...edges), Math.min(...ends), Math.max(...ends)]
  return { w: r - l, d: b - a, cx: (l + r) / 2, cz: (a + b) / 2, yaw, c, s }
}

export function terminals(box, gable, fittings) {
  const ivory = 0xd4cfc4, shadow = 0x1c292e
  for (const [index, { x, z, h, lot }] of ferryLots.entries()) {
    const { w, d, cx, cz, yaw, c, s } = dimensions(lot)
    const gate = index + 2, heritage = gate >= 7, levels = heritage ? 3 : 2
    const steel = heritage ? 0x365b57 : 0x345464
    const roof = heritage ? 0x598486 : [0x828d89,0x7a8584,0xa3adad,0xb4b2a5,0x9da9b0][index]
    const eaves = h - (heritage ? .52 : .21)
    const bay = (eaves + .916) / levels
    const at = (u,v,k) => [x+c*(u+cx)+s*(k+cz),v,z-s*(u+cx)+c*(k+cz)]
    function part(u,v,k,width,height,length,tint,kind=0,roll=0,lit=false) {
      box(...at(u,v,k), width,height,length,tint,yaw,roll,lit,kind,gate)
    }
    const front = -d/2
    // Recessed circulation floors, exposed outside gallery and tide wall.
    part(0,-1.03,0,w+.04,.21,d,0x5a605b)
    part(0,(eaves-.937)*.5,0,w*(heritage ? .45 : .64),eaves+.937,d*.87,shadow,1)
    part(0,-1.99,front+.039,w*.983,1.83,.215,0x373738,3)
    for (let j=0;j<levels;j++) {
      const y=-.973+j*bay
      part(0,y,0,w,.099,d, j===0?0x797a74:0xb6b1a2,5)
      for (const sign of [-1,1]) {
        part(sign*w*.424,y+bay-.067,0,.032,.019,d*.95,0xffdba1,0,0,true)
        const balustrade=(from,to)=>part(sign*(w/2-.09),y+.241,(to+from)/2,.037,.031,to-from,steel,4)
        if (j===0&&heritage) {
          const opening=(d-.48)*.15
          balustrade(-d/2+.08,opening-.39)
          balustrade(opening+.39,d/2-.08)
        } else balustrade(-d/2+.08,d/2-.08)
      }
    }
    // A slim fascia at the eaves and separate drip edge project past the colonnade.
    part(0,eaves-.04,0,w+.18,.105,d+.18,steel)
    part(0,eaves+.035,0,w+.26,.044,d+.23,0xadc3ba)
    for (const sign of [-1,1]) {
      const end=sign*(d*.5-.042)
      part(0,eaves-.32*bay,end,w*.51,bay*.502,.161,steel)
      part(0,eaves-.32*bay,end+sign*.087,w*.447,bay*.357,.034,
        0xffffff,0,0,{gate})
      part(sign*.68,-.49,front+.27,.97,.73,.136,0x41565d,1)
      part(sign*(w*.5-.07),-1.97,front,.21,1.99,.22,0x283337,3)
      part(sign*(w*.5-.06),-1.87,0,.103,1.668,d,0x3d413d,3)
      for (let i=-5;i<=5;i++) {
        const station = (d-.48)*i/10
        part(sign*(w/2-.114),-.91+(eaves+.91)/2,station,.11,eaves+.91,.11,ivory)
        part(sign*(w/2+.006),-1.96,station,.143,2.043,.178,0x2c3235,3)
      }
      if (heritage) {
        const angle = -sign*Math.atan(1.02/w)
        part(sign*w*.25,h-.242,0,w*.5+.18,.065,d+.19,roof,2,angle)
        part(sign*w*.25,h-.242,front-.098,w*.5+.19,.085,.06,ivory,0,angle)
        gable(at(-w/2,eaves,end),at(w/2,eaves,end),at(0,h,end),ivory,true)
      }
    }
    if (heritage) {
      // The raised central strip is louvred below a second roof plane.
      part(0,h-.101,0,w*.33,.195,d*.91,0x2f4342)
      part(0,h+.022,0,w*.362,.064,d*.917,0x668685,2)
      part(0,h+.058,0,.09,.041,d*.95,0x879995,4)
    } else {
      part(0,h-.13,0,w+.13,.09,d,roof,2)
      const z = -.17*d
      part(0,h-.064,z,w*.51,.09,d*.31,0x4a6169,4)
      for (let i=-2;i<=2;i++) part(0,h-.018,z+.97*i,w*.51,.023,.036,ivory)
      for (const k of [-1,1]) part(k*w*.432,h-.05,0,.07,.1,d,ivory)
    }
    shipwright(fittings, {at,w,d,h,gate,heritage,levels,eaves,bay})
  }
}

// Public landing stages 9 and 10. The central shelters sit on the narrow
// fingers of the surveyed coastline, east of the ferry concourse.
export function landings(box) {
  const angle = .337, c = Math.cos(angle), s = Math.sin(angle)
  for (const [x, z] of [[-80, 109.47], [-74.67, 125.26]]) {
    function part(u, y, v, w, h, d, color, lit = false) {
      box(x + c * u + s * v, y, z - s * u + c * v, w, h, d, color, angle, 0, lit)
    }
    part(-.2, -.154, 0, 13.52, .086, 1.32, 0xe0e8e3)
    part(-.2, -.086, 0, 13.36, .074, 1.13, 0x538587)
    part(0, -.207, -.674, 2.18, .285, .052, 0xffffff, { gate: x === -80 ? 9 : 10 })
    for (let i = -5; i <= 5; i++) {
      part(i * 1.21, -.57, 0, .071, .86, .125, 0x889b9d)
      part(i * 1.21, -.232, 0, .075, .055, 1.06, 0xf7d594, true)
    }
  }
}
