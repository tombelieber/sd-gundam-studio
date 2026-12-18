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
  const material=new T.MeshLambertMaterial()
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
  const mesh=new T.Mesh(g,material)
  mesh.name='Outlying arterial roads'
  mesh.userData.noReflection=true
  return {mesh,clock}
}
