import * as T from 'three'
import {fitRelief} from './terrain-fit.mjs'
import {terrainHeight} from './terrain-height.mjs'
import {nearBuildings} from './skyline-collision.mjs'

// Angular weathering follows the local fall line. Small shelves and their
// shaded flanks break up close, nearly vertical faces without lifting the
// walkable surface. The perimeter of each piece returns below the ground.
export function outcrops(shade,stone,sunlight,rain) {
  let seed=3161
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const positions=[],colors=[],angles=[],indices=[],covered=[]

  function face(x,z,dx,dz,grade,span,rise) {
    const y=terrainHeight(x,z)
    const sunrise=shade.horizon(x,z,y,.957,-.289)
    const sunset=shade.horizon(x,z,y,-.917,.399)
    const base=positions.length/3, count=5+Math.floor(random()*2)
    const light=(.74+random()*.49)*(.78+grade*.19)
    const hue=new T.Color(0x766a5c).lerp(new T.Color(0x54514b),T.MathUtils.smoothstep(y,18,97))
    function point(u,v,height,k) {
      const a=x+u*dz+v*dx, b=z-u*dx+v*dz
      positions.push(a,terrainHeight(a,b)+height,b)
      colors.push(hue.r*k*light,hue.g*k*light,hue.b*k*light)
      angles.push(sunrise,sunset)
    }
    // Two uneven rings give each joint a proud lower lip and a thin
    // line of accumulated moisture underneath it.
    const peak=.084+.101*random()
    const phase=random()*Math.PI
    for(let i=0;i<count;i++) {
      const angle=phase+(i+random()*.67)*Math.PI*2/count
      const r=.74+.28*random()
      const u=span*r*Math.cos(angle),v=rise*r*Math.sin(angle)
      point(u,v,-.038,.31)
      point(u*.79,v*.83-rise*.08,peak*(.62-.29*Math.sin(angle)),.62+random()*.42)
      const i0=base+2*i, i1=base+2*((i+1)%count)
      indices.push(i0,i0+1,i1,i0+1,i1+1,i1,i0+1,base+count*2,i1+1)
    }
    point(span*(random()-.5)*.5,-.23*rise,peak,.84+random()*.41)
  }
  for(let z=188;z<=472;z+=4) for(let x=-636;x<640;x+=4) {
    const y=terrainHeight(x,z)
    if(y<18) continue
    const gx=terrainHeight(x+1,z)-terrainHeight(x-1,z)
    const gz=terrainHeight(x,z+1)-terrainHeight(x,z-1)
    const g=Math.hypot(gx,gz)
    if(g<1.54 || nearBuildings(x,z,3.2).length) continue
    const tilt=Math.atan2(gz,gx)+.33*Math.sin(.079*x+.045*z)+.2*(random()-.5)
    const dx=Math.cos(tilt),dz=Math.sin(tilt)
    const joints=.5+.5*Math.cos(x*.38+z*.14+Math.sin(z*.7)*2.7)
    const n=Math.floor(random()*1.14+joints*1.49+(g-1.54)*2.13)
    const offset=(random()-.5)*2
    for(let i=0;i<n;i++) {
      const step=(i-.5*(n-1))*.64,shift=(random()-.5)*1.74+offset
      const a=x+dz*step+dx*shift,b=z-dx*step+dz*shift
      const start=indices.length
      face(a,b,dx,dz,g*.5,.29+random()*.61,.56+random()*1.58)
      if(a>-311 && a<-295 && b>443 && b<455) covered.push(...indices.splice(start))
    }
  }
  fitRelief(positions,indices,4,[[colors,3],[angles,2]])
  const openCount=indices.length
  fitRelief(positions,covered,4,[[colors,3],[angles,2]])
  indices.push(...covered)
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('obstruction',new T.Float32BufferAttribute(angles,2))
  g.setIndex(indices)
  g.computeVertexNormals()
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const uInc = TSL.uniform(sunlight.value)
    uInc.onUpdate(() => { uInc.value = sunlight.value; return uInc.value }, TSL.NodeUpdateType.OBJECT)
    const uSat = TSL.uniform(rain.value)
    uSat.onUpdate(() => { uSat.value = rain.value; return uSat.value }, TSL.NodeUpdateType.OBJECT)
    const uStone = TSL.texture(stone)
    const obs = TSL.attribute('obstruction', 'vec2')
    const grade = uInc.y.div(TSL.max(0.01, TSL.length(uInc.xz)))
    const slope = TSL.mix(obs.y, obs.x, TSL.smoothstep(-0.48, 0.48, uInc.x))
    const vExp = TSL.float(1).sub(TSL.smoothstep(grade.sub(0.12), grade.add(0.18), slope).mul(uInc.w).mul(0.58)).toVarying('outcropExp')
    const vCoord = TSL.positionGeometry.toVarying('mineralCoord')
    material = new WebGPU.MeshLambertNodeMaterial({ vertexColors: false })
    material.colorNode = TSL.Fn(() => {
      const uv = TSL.vec2(vCoord.x.mul(0.64).add(vCoord.z.mul(-0.77)), vCoord.x.mul(0.77).add(vCoord.z.mul(0.64)))
      const grit = uStone.sample(uv.mul(0.83))
      const face = TSL.vec2(vCoord.x.add(vCoord.z.mul(0.57)), vCoord.y)
      const striae = uStone.sample(face.mul(TSL.vec2(0.48, 0.36)).add(grit.rg.mul(0.069)))
      const moss = TSL.smoothstep(0.24, 0.60, grit.b.mul(0.64).add(striae.b.mul(0.36)))
      return TSL.vertexColor().rgb
        .mul(TSL.mix(TSL.vec3(0.34, 0.61, 0.29), TSL.vec3(1, 1, 1), moss))
        .mul(vExp)
        .mul(TSL.float(0.32).add(grit.b.mul(0.62)).add(striae.b.mul(0.87)))
        .mul(TSL.float(0.58).add(grit.a.mul(0.42)))
        .mul(TSL.float(0.72).add(striae.a.mul(0.28)))
        .mul(TSL.float(1).sub(uSat.mul(0.27)))
    })()
    material.userData.uniforms = { stone: { value: stone }, inclination: sunlight, saturation: rain }
  } else {
    material=new T.MeshLambertMaterial({vertexColors:true})
    material.onBeforeCompile=shader=>{
      shader.uniforms.stone={value:stone}
      shader.uniforms.inclination=sunlight
      shader.uniforms.saturation=rain
      const fields='varying vec3 mineralCoord; varying float exposure;\n'
      shader.vertexShader=fields+'attribute vec2 obstruction; uniform vec4 inclination;\n'+shader.vertexShader
        .replace('#include <begin_vertex>',`
          #include <begin_vertex>
          float grade=inclination.y/max(.01,length(inclination.xz));
          float slope=mix(obstruction.y,obstruction.x,smoothstep(-.48,.48,inclination.x));
          exposure=1.-.58*smoothstep(grade-.12,grade+.18,slope)*inclination.w;
          mineralCoord=position;
        `)
      shader.fragmentShader=fields+'uniform sampler2D stone; uniform float saturation;\n'+shader.fragmentShader
        .replace('#include <color_fragment>',`
          #include <color_fragment>
          vec2 uv=mat2(.64,.77,-.77,.64)*mineralCoord.xz;
          vec4 grit=texture2D(stone,uv*.83);
          vec2 face=vec2(mineralCoord.x+.57*mineralCoord.z,mineralCoord.y);
          vec4 striae=texture2D(stone,face*vec2(.48,.36)+grit.rg*.069);
          float moss=smoothstep(.24,.60,.64*grit.b+.36*striae.b);
          diffuseColor.rgb*=mix(vec3(.34,.61,.29),vec3(1.,1.,1.),moss);
          diffuseColor.rgb*=exposure*(.32+.62*grit.b+.87*striae.b)
            *(.58+.42*grit.a)*(.72+.28*striae.a)*(1.-saturation*.27);
        `)
    }
  }
  const mesh=new T.Mesh(g,material)
  mesh.name='Jointed volcanic outcrops'
  mesh.userData.surveyPeak=active=>g.setDrawRange(0,active ? openCount : indices.length)
  mesh.userData.noReflection=true
  return mesh
}
