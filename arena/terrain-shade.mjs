import * as T from 'three'
import {sites} from './skyline-sites.mjs'
import {terrainHeight} from './terrain-height.mjs'

// Record the steepest angle toward the sunrise and sunset horizons. This
// part of the survey sits far beyond the local, pilot-centred shadow map.
export function reliefShade() {
  const stride=1024
  const heights=new Float32Array(stride*stride).fill(-1)
  const cell=v=>Math.floor(v*.25)+512
  function roof(x,z,halfWidth,halfDepth,h) {
    const right=Math.min(1023,cell(x+halfWidth)), end=Math.min(1023,cell(z+halfDepth))
    for(let j=Math.max(0,cell(z-halfDepth));j<=end;j++) {
      for(let i=Math.max(0,cell(x-halfWidth));i<=right;i++) {
        const k=i+j*stride
        heights[k]=Math.max(heights[k],h)
      }
    }
  }
  for(const {x,z,h,lot} of sites) {
    let w=0,d=0
    for(let i=5;i<lot.length;i+=2) {
      w=Math.max(w,Math.abs(lot[i]))
      d=Math.max(d,Math.abs(lot[i+1]))
    }
    roof(x,z,w*.087,d*.087,h)
  }
  function horizon(x,z,y,dx,dz) {
    let angle=0
    for(let distance=6;distance<260;distance*=1.85) {
      const u=x+dx*distance,v=z+dz*distance
      const i=cell(u), j=cell(v)
      const top=i>=0&&i<stride&&j>=0&&j<stride?heights[i+j*stride]:-1
      const obstruction=Math.max(top,terrainHeight(u,v))
      angle=Math.max(angle,(obstruction-y)/distance)
      if(angle>1.3) return 1.3
    }
    return angle
  }
  // Project overlapping crowns onto the forest floor for the two sun
  // bearings. The penumbra is wider than the trunk even in the dry season.
  const image=new Uint8Array(2048*1024*2)
  const canopy=new T.DataTexture(image,2048,1024,T.RGFormat)
  canopy.name='Canopy contact shadows'
  canopy.minFilter=T.LinearMipmapLinearFilter
  canopy.magFilter=T.LinearFilter
  canopy.generateMipmaps=true
  canopy.needsUpdate=true
  function stamp(x,z,r,channel) {
    const cx=x*1.11+1024,cz=(z-128)*1.11, radius=r*1.67
    for(let j=Math.max(0,Math.ceil(cz-radius));j<=Math.min(1023,cz+radius);j++) {
      for(let i=Math.max(0,Math.ceil(cx-radius));i<=Math.min(2047,cx+radius);i++) {
        const a=1-((i-cx)**2+(j-cz)**2)/(radius*radius)
        if(a<=0) continue
        const k=(j*2048+i)*2+channel
        image[k]+=(255-image[k])*a*.88
      }
    }
  }
  function shadow(x,z,r) {
    stamp(x-.74*r,z+.22*r,r,0)
    stamp(x+1.28*r,z-.55*r,r*1.13,1)
  }
  const routes=new Uint8Array(stride*stride)
  function road(x,z) {
    routes[cell(x)+stride*cell(z)]=1
  }
  function occupied(x,z,y) {
    const k=cell(x)+stride*cell(z)
    return routes[k] || heights[k]>y+1
  }
  return {roof,horizon,shadow,canopy,occupied,road}
}
