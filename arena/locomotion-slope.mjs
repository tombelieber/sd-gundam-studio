import { MathUtils } from 'three'
import { groundAt, DECK_X, DECK_Z } from './map.mjs'

const { lerp, smoothstep } = MathUtils
// Half-width, local Y, local Z. Include the flared midsole so a triangle
// seam between the heel and toe can't cut through the arch.
const pads = [
  .324,-.4474,-.448, .283,-.441,-.496, .151,-.4473,-.353,
  .32,-.445,.02, .412,-.4452,.397, .15,-.445,.36, .258,-.445,.51, .253,-.445,.99,
  .238,-.445,1.128, .22,-.4354,1.157, .22,-.333,1.244,
]

// Exclude the level arena, rooftops and bridges. The final height includes
// flight clearance, so the ankle can untwist while the pelvis rises.
export function onTerrain(p,m,airspace) {
  return m.hero&&m.height<.45&&(Math.abs(p.x)>DECK_X+1||Math.abs(p.z)>DECK_Z+1)&&
    Math.abs(groundAt(p.x,p.z,0,airspace)-(p.y-m.height))<.003
}

export function alignSole(f, scale, base, height, release, airspace) {
  const {x,z}=f.target
  const center=groundAt(x,z,0,airspace)
  if (Math.abs(center-base)>.86) return
  const r=.21
  const a=(groundAt(x+r,z,0,airspace)-groundAt(x-r,z,0,airspace))/(2*r)
  const b=(groundAt(x,z+r,0,airspace)-groundAt(x,z-r,0,airspace))/(2*r)
  const grade=Math.hypot(a,b)
  const weight=(1-smoothstep(grade,.80,1.1))*(1-smoothstep(height,.02,.45))*
    (1-smoothstep(Math.abs(center-base),.64,.86))
  if (grade<.0001||!weight) return

  // Express the slope in the boot's frame, retaining the authored toe roll.
  const cy=Math.cos(f.ankleYaw),sy=Math.sin(f.ankleYaw)
  const fore=a*sy+b*cy,across=a*cy-b*sy
  const pitch=f.pitch-Math.atan(fore)*weight
  const roll=Math.atan2(across,Math.hypot(1,fore))*weight
  const cp=Math.cos(pitch),sp=Math.sin(pitch),cr=Math.cos(roll),sr=Math.sin(roll)
  // Rotate support points with the same YXZ order as the ankle. Use the
  // highest required lift, rejecting discontinuities near the shoreline.
  let support=-Infinity
  for(let i=0;i<pads.length;i+=3){
    const py=pads[i+1]*scale,pz=pads[i+2]*scale
    for(let sign=-1;sign<=1;sign+=2){
      const px=pads[i]*scale*sign
      const side=cr*px-sr*py,h=sr*px+cr*py
      const along=sp*h+cp*pz
      const y=groundAt(x+cy*side+sy*along,z-sy*side+cy*along,0,airspace)
      if (Math.abs(y-center)>.57) return
      support=Math.max(support,y-cp*h+sp*pz)
    }
  }
  f.pitch=pitch
  f.roll=roll
  f.target.y=lerp(f.target.y,support+height+release+f.lift+.0015,weight)
}
