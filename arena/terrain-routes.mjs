import * as T from 'three'
import {fitRelief} from './terrain-fit.mjs'
import {approachLines} from './terrain-arteries.mjs'
import {terrainHeight} from './terrain-height.mjs'

// The local road model ends outside the flight boundary. Thin ribbons
// beyond it connect distant estates along the mapped hillside roads.
export function approaches(twilight,shade) {
  const data=new DataView(Uint8Array.from(atob(approachLines),c=>c.charCodeAt(0)).buffer)
  const vertices=[], coords=[], triangles=[]
  const laneWidth=[4.6,3.1,1.66]
  let offset=0
  while(offset<data.byteLength) {
    const header=data.getUint16(offset,true),rank=header>>14
    const count=header&0x3fff, width=laneWidth[rank]
    let distance=offset%211, x=0,z=0
    offset+=2
    for(let j=0;j<count;j++) {
      const x1=data.getInt16(offset,true),z1=data.getInt16(offset+2,true)
      offset+=4
      const dx=x1-x,dz=z1-z
      if(j&&(dx||dz)) {
        const len=Math.hypot(dx,dz)
        const nx=-dz/len*width*.5, nz=dx/len*width*.5
        const div=Math.ceil(len/7.8)
        for(let i=0;i<=div;i++) {
          const t=i/div
          const cx=x+dx*t,cz=z+dz*t
          shade.road(cx,cz)
          const first=vertices.length/3
          for(const sign of [-1,1]) {
            const a=cx+nx*sign, b=cz+nz*sign
            vertices.push(a,terrainHeight(a,b)+.118-rank*.026,b)
            coords.push(sign,distance+len*t,rank)
          }
          if(i) triangles.push(first-2,first-1,first,first,first-1,first+1)
        }
        distance+=len
      }
      x=x1;z=z1
    }
  }
  fitRelief(vertices,triangles,16,[[coords,3]])
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  g.setAttribute('lane',new T.Float32BufferAttribute(coords,3))
  g.setIndex(triangles)
  g.computeVertexNormals()
  const clock={value:0}
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const uClock = TSL.uniform(clock.value)
    uClock.onUpdate(() => { uClock.value = clock.value; return uClock.value }, TSL.NodeUpdateType.OBJECT)
    const uTwilight = TSL.uniform(twilight?.value ?? 0)
    if (twilight) uTwilight.onUpdate(() => { uTwilight.value = twilight.value ?? 0; return uTwilight.value }, TSL.NodeUpdateType.OBJECT)
    const traffic = TSL.attribute('lane', 'vec3').toVarying('traffic')
    const across = TSL.abs(traffic.x)
    const paint = TSL.float(1).sub(TSL.smoothstep(0.025, 0.18, across))
    const side = TSL.smoothstep(0.74, 0.94, across)
    material = new WebGPU.MeshLambertNodeMaterial()
    material.colorNode = TSL.vec3(0.088, 0.091, 0.097).mul(TSL.float(0.92).add(side.mul(0.86)).add(paint.mul(0.57)))
    const travel = traffic.y.add(uClock.mul(TSL.sign(traffic.x)).mul(TSL.float(3.98).sub(traffic.z.mul(0.73))))
    const vehicle = TSL.float(1).sub(TSL.smoothstep(0.015, 0.065, TSL.abs(TSL.fract(travel.mul(0.053)).sub(0.5))))
    const stream = TSL.float(1).sub(TSL.smoothstep(0.18, 0.44, TSL.abs(across.sub(0.41))))
    const lamp = TSL.float(1).sub(TSL.smoothstep(0.018, 0.14, TSL.abs(TSL.fract(traffic.y.mul(0.068)).sub(0.5))))
    const pair = TSL.select(traffic.x.lessThan(0), TSL.vec3(1.0, 0.19, 0.05), TSL.vec3(0.89, 0.88, 0.71))
    material.emissiveNode = uTwilight.mul(lamp.mul(side).mul(TSL.vec3(0.66, 0.39, 0.14)).add(vehicle.mul(stream).mul(pair).mul(0.64)))
    material.userData.uniforms = { routeClock: clock, twilight }
  } else {
    material=new T.MeshLambertMaterial()
    material.onBeforeCompile=shader=>{
      shader.uniforms.routeClock=clock
      shader.uniforms.twilight=twilight
      shader.vertexShader='attribute vec3 lane; varying vec3 traffic;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n traffic=lane;')
      shader.fragmentShader='uniform float twilight, routeClock; varying vec3 traffic;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          float across=abs(traffic.x);
          float paint=1.-smoothstep(.025,.18,across);
          float side=smoothstep(.74,.94,across);
          diffuseColor.rgb=vec3(.088,.091,.097)*(.92+side*.86+paint*.57);
          float travel=traffic.y+routeClock*sign(traffic.x)*(3.98-.73*traffic.z);
          float vehicle=1.-smoothstep(.015,.065,abs(fract(travel*.053)-.5));
          float stream=1.-smoothstep(.18,.44,abs(across-.41));
          float lamp=1.-smoothstep(.018,.14,abs(fract(traffic.y*.068)-.5));
        `).replace('#include <emissivemap_fragment>',`
          #include <emissivemap_fragment>
          vec3 pair=traffic.x<0.?vec3(1.,.19,.05):vec3(.89,.88,.71);
          totalEmissiveRadiance+=twilight*(lamp*side*vec3(.66,.39,.14)+vehicle*stream*pair*.64);
        `)
    }
  }
  const mesh=new T.Mesh(g,material)
  mesh.name='Outlying arterial roads'
  mesh.userData.noReflection=true
  return {mesh,clock}
}
