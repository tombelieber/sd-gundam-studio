import {terrainHeight} from './terrain-height.mjs'
import {estates} from './terrain-estates.mjs'

// Secondary housing estates use measured height, bearing and dimensions.
// Split broad blocks into recessed wings and a stair core, keeping the pieces
// inside the surveyed envelope. Foundations descend to the uphill road cut.
export function housingPlan(add,shade,clip) {
  const records=Uint8Array.from(atob(estates),c=>c.charCodeAt(0))
  const data=new DataView(records.buffer)
  const facade=[0xbeb3a1,0xc5c3b8,0xbabfc2,0xc4a493,0xa2b3ab,0xd2c0a6,0x8f9ea9]
  for(let i=0;i<data.byteLength;i+=9) {
    const x=data.getInt16(i,true), z=data.getInt16(i+2,true)
    if(clip&&(Math.abs(x)>clip.x || Math.abs(z)>clip.z))continue
    // A small party-wall recess keeps the half-unit quantised footprints
    // of adjacent terraces from sharing the same wall plane.
    const w=records[i+4]*.5-.025, d=records[i+5]*.5-.025, angle=data.getInt8(i+6)/45
    const h=records[i+7]*.5, occupancy=records[i+8]
    const dx=Math.cos(angle), dz=Math.sin(angle)
    const ground=terrainHeight(x,z)
    const base=Math.max(-1.1,ground-Math.min(8,w*.55+d*.42))
    const top=ground+h
    shade?.roof(x,z,w*.46,d*.46,top)
    const seed=Math.abs(x*11+z*23)
    const color=facade[seed%facade.length]
    function block(u,v,width,depth,lo,hi,tint,trim=false) {
      add(x+u*dx-v*dz,z+u*dz+v*dx,width,depth,lo,hi,angle,tint,trim)
    }
    if(occupancy<=7 && h>7 && d>3) {
      block(0,0,w,d*.52,base,top,color)
      block(0,0,w*.46,d,base,top-.46,color)
    } else block(0,0,w,d,base,top,color)
    if (h>=4 || w>=5) block((seed%5-2)*w*.095,0,w*.28,d*.46,top,top+.43+seed%4*.08,0xaca799,true)
    // Recessed service shaft on the broad side of longer blocks.
    if(occupancy>7 && w>=4 && h>4) {
      block((seed%2-.5)*w*.52,d*.494,.18*w,.048*d,base,top+.13,0x76838b,true)
    }
  }
}
