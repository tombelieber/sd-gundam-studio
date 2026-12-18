import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh,
  ShaderMaterial, UniformsLib, UniformsUtils, Vector2
} from 'three'
import { hulls } from './boats-routes.mjs'
import { waveGLSL } from './water-height.mjs'

// Sample the vessel's past course so the wash bends behind turning vessels.
// The strip is later displaced by the same spectrum as the water underneath.
const steps = 34, spans = 10

export function wash(paths) {
  const stride = (steps + 1) * (spans + 1)
  const positions = new Float32Array(paths.length * stride * 3)
  const coords = new Float32Array(paths.length * stride * 2)
  const faces = []
  for (let i=0;i<paths.length;i++) for (let j=0;j<=steps;j++) {
    for (let k=0;k<=spans;k++) {
      const v = i*stride + j*(spans+1) + k
      coords[2*v] = 2*k/spans-1
      coords[2*v+1] = j/steps
      if (j && k) faces.push(v-spans-2,v-spans-1,v, v,v-1,v-spans-2)
    }
  }
  const geometry = new BufferGeometry()
  const attribute = new BufferAttribute(positions,3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('position',attribute)
  geometry.setAttribute('uv',new BufferAttribute(coords,2))
  geometry.setIndex(faces)
  const uniforms = UniformsUtils.clone(UniformsLib.fog)
  uniforms.time = {value:0}
  uniforms.wind = {value:new Vector2()}
  uniforms.rain = {value:0}
  uniforms.night = {value:0}
  const material = new ShaderMaterial({
    uniforms, fog:true, transparent:true, depthWrite:false, side:DoubleSide,
    vertexShader: `
      #include <common>
      #include <fog_pars_vertex>
      uniform vec2 wind;
      uniform float time, rain;
      varying vec2 field;
      varying vec3 trail;
      ${waveGLSL}
      void main() {
        field = position.xz;
        float fade = harbourFade(field-cameraPosition.xz);
        float wave = harbourWave(field,time,wind,rain).x;
        float y = mix(-3., wave, fade) + mix(.054,.027,fade);
        vec4 mvPosition = modelViewMatrix * vec4(position.x,y,position.z,1.);
        gl_Position = projectionMatrix * mvPosition;
        trail = vec3(uv,position.y);
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      #include <common>
      #include <fog_pars_fragment>
      uniform float time, night, rain;
      varying vec3 trail;
      varying vec2 field;
      float hash(vec2 p) {
        vec3 v = fract(p.xyx * vec3(.1031,.103,.0973));
        v += dot(v,v.yzx+33.33);
        return fract((v.x+v.y)*v.z);
      }
      float fuzz(vec2 p) {
        vec2 f=fract(p), a=floor(p);
        f = f*f*(3.-2.*f);
        return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),
          mix(hash(a+vec2(0,1)),hash(a+1.),f.x), f.y);
      }
      void main() {
        float s = trail.y;
        float n = fuzz(field*3.6 + time*.55)*.66 + fuzz(field*11. - time)*.34;
        float edge = abs(trail.x)+(n-.5)*.29;
        float foam = 1.-smoothstep(.012,.22,abs(edge-.66+s*.16));
        float churn = (1.-smoothstep(.01,.42,edge))*smoothstep(.14,.31,s);
        float fade = smoothstep(0.,.08,s)*(1.-smoothstep(.07,1.,s));
        float alpha = fade*(foam+.6*churn+.08) * (.41+1.1*n) * trail.z;
        alpha *= 1.-smoothstep(.76,1.,abs(trail.x));
        vec3 colour = mix(vec3(.69,.94,.96),vec3(.21,.29,.39),night);
        gl_FragColor = vec4(colour*(1.-rain*.24),alpha*.85);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `
  })
  material.forceSinglePass = true
  const mesh = new Mesh(geometry,material)
  mesh.frustumCulled = false
  mesh.userData.noReflection = true
  mesh.name = 'Vessel wash'
  const here = {}, past = {}
  function update(t,weather,visible,simTime=t) {
    mesh.visible = visible.length > 0
    geometry.setDrawRange(0,visible.length * spans * steps * 6)
    if (!mesh.visible) return
    uniforms.time.value = t
    uniforms.wind.value.set(weather.windX,weather.windZ)
    uniforms.rain.value = weather.rain
    uniforms.night.value = weather.night
    let offset = 0
    for (const path of visible) {
      const { length, beam } = hulls[path.type]
      path.sample(simTime,here)
      const speed = Math.abs(here.speed)
      const direction = Math.sign(here.speed)
      const scale = Math.min(1, speed * .97)
      const tail = Math.min(18,14*speed)
      for (let j=0;j<=steps;j++) {
        const row = j/steps
        const d = (tail+length)*row
        const pastDist = Math.max(0,d-length/2)
        path.sample(simTime-pastDist/Math.max(.05,speed),past)
        const fwd = Math.max(0,length/2-d)*direction
        const w = beam*(.31+.58*Math.min(1,d/(length*.28))) + pastDist*.42
        for (let k=0;k<=spans;k++) {
          const across = w*(2*k/spans-1)
          positions[offset++] = past.x+past.dx*fwd+past.dz*across
          positions[offset++] = scale
          positions[offset++] = past.z+past.dz*fwd-past.dx*across
        }
      }
    }
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0,offset)
    attribute.needsUpdate = true
  }
  return { mesh, update }
}
