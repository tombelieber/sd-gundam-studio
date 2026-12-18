import { recoverGroves } from './terrain-groves.mjs'
import { peakRoutes } from './peak-routes.mjs'
import * as T from 'three'
import {canopyMesh} from './terrain-canopy.mjs'
import {sites} from './skyline-sites.mjs'
import {nearBuildings} from './skyline-collision.mjs'
import {roadLines} from './roads-data.mjs'
import {streetNetwork} from './roads-paths.mjs'
import {roadIndex} from './roads-index.mjs'
import {terrainHeight} from './terrain-height.mjs'

function generator(seed) {
  return () => {
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
}

// A wrapped stipple of compound leaf clusters. The understorey has a
// continuous cover. In the upper canopy, sky shows between branches.
export function forestMap(open=false) {
  const n=256, mask=n-1, size=n*n
  const random=generator(open?1217:502)
  const height=new Float32Array(size), hue=new Float32Array(size)
  const texels=new Uint8Array(size*4)
  const index=(x,z)=>(x & mask) + n*(z & mask)
  function clump(x,z,r,base,tone) {
    const inv=1/(r*r)
    for(let j=Math.ceil(z-r); j<=z+r; ++j) {
      for(let i=Math.ceil(x-r); i<=x+r; ++i) {
        const u=((i-x)**2 + (j-z)**2)*inv
        if (u>1) continue
        const k=index(i,j)
        const h=base+r*(Math.sqrt(1-u)+random()*.3)
        if (h>height[k]) {
          height[k]=h
          hue[k]=tone
        }
      }
    }
  }
  const count=open ? 431 : 940
  for (let i=0;i<count;i++) {
    const x=n*random(),z=n*random(),r=4+random()*10,tone=random()
    const lobes=open ? 13 : 6
    for(let j=0;j<lobes;++j) {
      const a=j*2.39996,d=open ? r*(.2+random()*.84) : r*.5
      clump(x+Math.sin(a)*d,z+Math.cos(a)*d,r*(open ? .13+random()*.33 : .32+random()*.45),
        r*(.22+random()*.28),tone)
    }
  }
  for (let z=0;z<n;z++) for(let x=0;x<n;x++) {
    const k=index(x,z), h=height[k]
    const slope=(height[index(x-1,z+1)]-height[index(x+1,z-1)])*.058
    const ambient=h/(open?15:22)
    const shade=height[index(x+5,z-6)]-h
    const light=T.MathUtils.clamp(.25+ambient*.49+slope+random()*.23-shade*.011, .135,1)
    texels[4*k]=255*light
    texels[4*k+1]=255*hue[k]
    texels[4*k+2]=255*random()
    texels[4*k+3]=Math.min(255,(open?24:14)*h)
  }
  const texture=new T.DataTexture(texels,n,n)
  texture.generateMipmaps=true
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.anisotropy=2
  texture.needsUpdate=true
  return texture
}

export function treetops(shade,sunlight) {
  const random=generator(7429)
  const crowns=[], colors=[]
  const hillRoad=roadIndex(streetNetwork(roadLines.filter(road=>
    road.points.some(([x,z])=>z>186&&terrainHeight(x,z)>13))))
  // A trunk clears both its road edge and the nearest surveyed foundation.
  const summitRoad = roadIndex(
    peakRoutes.map(([kind, points]) => ({
      width: kind === 'lane' ? 1.16 : kind === 'walk' ? 0.42 : 0.69,
      path: points.map(([x, z]) => ({ x, z, y: 0 })),
    }))
  )
  function crown(x,z,r,verge=false) {
    const y=terrainHeight(x,z)
    if (y<22 || (x+435)**2+(z-331)**2<94) return
    const tone=.63+random()*.73
    const warmth=.53+random()*.24+.21*Math.sin(x*.071+z*.041)+.13*Math.cos(z*.147)
    const dy=terrainHeight(x+1,z-1)-y
    if (Math.abs(dy)>(r<.96?2.15:1.4) || hillRoad(x,z,.63*r)>-Infinity) return
    if (!verge && shade.occupied(x,z,y)) return
    if (nearBuildings(x,z,.68*r).length) return
    if (x > -443 && x < -285 && z > 369 && z < 510 && summitRoad(x, z, 0.56 * r) > -Infinity) return
    // Leave the paved court open.
    if (x >= -349.8 && x <= -335 && z >= 439.0 && z <= 447) return
    shade.shadow(x,z,r)
    const exposure=T.MathUtils.clamp(.92-dy*.54,.41,1.42)
    const light=tone*exposure
    const height=r < .96 ? .31 : .48
    crowns.push(x,y+height*r,z,r)
    colors.push((.025+.031*warmth)*light,(.052+.038*warmth)*light,(.036-.012*warmth)*light)
  }
  for(let i=0;i<5000;++i) {
    const x=random()*1300-650,z=197+random()*315
    if (terrainHeight(x,z)<24) continue
    const count=5+Math.floor(random()*7)
    for(let j=0;j<count;j++) {
      const a=j*2.39996,d=Math.sqrt(j)*1.26
      crown(x+Math.cos(a)*d,z+Math.sin(a)*d,1.02+random()*1.22)
    }
  }
  // Keep the clustered silhouettes on every device. Interleave smaller
  // individual crowns between groups at the two higher detail levels.
  for(let i=0;i<13300;i++) {
    crown(random()*1172-586,220+random()*274,.83+random()*1.30)
  }
  // Keep the tree line irregular beyond the dense city survey instead
  // of ending the woodland at a rectangular boundary. Distant patches
  // resolve as groups of neighbouring crowns.
  for(let i=0;i<5400;i++) {
    const x=random()*1840-920,z=160+random()*713
    if(Math.abs(x)<625 && z<496 || terrainHeight(x,z)<19) continue
    const count=4+Math.floor(random()*4)
    for(let j=0;j<count;j++) {
      const a=j*2.39996,d=Math.sqrt(j)*2.19
      crown(x+Math.cos(a)*d,z+Math.sin(a)*d,1.41+random()*1.39)
    }
  }
  // Shorter shrubs occupy pockets of soil on steep rock faces.
  for(let z=236;z<460;z+=4) for(let x=-620;x<620;x+=4) {
    const g=Math.hypot(terrainHeight(x+1,z)-terrainHeight(x-1,z),terrainHeight(x,z+1)-terrainHeight(x,z-1))
    if(g<1.47 || g>2.57 || random()>.45) continue
    const a=x+3*(random()-.5),b=z+3*(random()-.5)
    for(let j=0;j<4;j++) {
      crown(a+Math.sin(j*2.4)*.72,b+Math.cos(j*2.4)*.67,.39+random()*.52)
    }
  }
  // Regrowth along steep, recessed garden edges. The coarse district
  // occupancy cells are larger than these verges, so retain the exact
  // foundation and road tests for individual shrubs.
  for(const {x,z,h,ground,lot} of sites) {
    if(ground<23 || h-ground>8 || z<180 || z>470) continue
    for(let k=5;k<lot.length;k+=2) {
      const dx=lot[k]*.1,dz=lot[k+1]*.1
      const r=Math.hypot(dx,dz)
      if(r<.6 || r>9) continue
      for(let i=0;i<3;i++) {
        const t=1+(.91+1.6*random())/r
        crown(x+t*dx+(random()-.5),z+t*dz+(random()-.5),.51+random()*.77,true)
      }
    }
  }
  // Deterministic local Peak fill tapering smoothly into the surrounding
  // treeline, prioritizing hilly/steep slopes (g 1.3..2.1) while covering
  // bare pockets down to light slopes around the summit and radio masts.
  const peakRandom=generator(9311)
  let accepted=0
  for(let attempt=0;attempt<3200 && accepted<940;attempt++) {
    const angle=peakRandom()*Math.PI*2
    const rad=Math.sqrt(peakRandom())
    if(peakRandom()>1-rad*rad) continue
    const x=-422+Math.cos(angle)*rad*72
    const z=318+Math.sin(angle)*rad*50
    const g=Math.hypot(terrainHeight(x+1,z)-terrainHeight(x-1,z),terrainHeight(x,z+1)-terrainHeight(x,z-1))
    if(g<.55 || g>2.65) continue
    const slopeWeight=g>=1.3 && g<=2.1 ? 1 : g<1.3 ? .38+.62*(g-.55)/.75 : .45+.55*(2.65-g)/.55
    if(peakRandom()>slopeWeight) continue
    const cluster=peakRandom()<.45 ? 2 : peakRandom()<.8 ? 3 : 4
    const base=peakRandom()*Math.PI*2
    for(let j=0;j<cluster && accepted<940;j++) {
      const a=base+j*(1.7+peakRandom()*1.2)
      const dist=j===0 ? peakRandom()*.4 : .75+peakRandom()*1.35
      const r=.60+peakRandom()*.60
      const before=crowns.length
      crown(x+Math.cos(a)*dist,z+Math.sin(a)*dist,r)
      if(crowns.length>before) accepted++
    }
  }
  // Infill dark canopy pockets measured on the 2025 orthophoto.
  recoverGroves(crowns, crown)
  return canopyMesh(crowns,colors,shade,forestMap(true),sunlight)
}
