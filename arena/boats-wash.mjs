import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh,
  ShaderMaterial, UniformsLib, UniformsUtils, Vector2
} from 'three'
import { hulls } from './boats-routes.mjs'
import { waveGLSL } from './water-height.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

const WASH_SPECTRUM = [
  [8.62, 0.36, 0.079, 0.13], [6.34, 3.94, 0.061, 3.52],
  [5.37, 2.12, 0.051, 4.32], [4.53, 5.44, 0.046, 1.72],
  [3.75, 1.08, 0.033, 5.86], [2.83, 2.89, 0.028, 2.51],
  [2.13, 4.81, 0.021, 0.65], [1.67, 6.14, 0.014, 3.95],
].map(([len, theta, amp, phase]) => {
  const k = 2 * Math.PI / len
  return { dx: Math.cos(theta), dz: Math.sin(theta), k, amp, phase, omega: Math.sqrt(9.81 / 5 * k) }
})

function makeWashNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, vec2, vec3, vec4, float, abs, cos, dot, floor, fract, length, max, min, mix,
    sin, smoothstep, cameraPosition, modelViewMatrix, cameraProjectionMatrix,
    positionGeometry, uv, varyingProperty, uniform,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const time = bindU(uniforms.time, 0)
  const wind = bindU(uniforms.wind, new Vector2())
  const rain = bindU(uniforms.rain, 0)
  const night = bindU(uniforms.night, 0)
  const vField = varyingProperty('vec2', 'vWashField')
  const vTrail = varyingProperty('vec3', 'vWashTrail')

  const hash2 = Fn(([p]) => {
    const v = fract(vec3(p.x, p.y, p.x).mul(vec3(0.1031, 0.103, 0.0973))).toVar()
    v.addAssign(dot(v, v.yzx.add(33.33)))
    return fract(v.x.add(v.y).mul(v.z))
  })
  const fuzz = Fn(([p]) => {
    const f = fract(p)
    const a = floor(p)
    const su = f.mul(f).mul(float(3.0).sub(f.mul(2.0)))
    return mix(
      mix(hash2(a), hash2(a.add(vec2(1.0, 0.0))), su.x),
      mix(hash2(a.add(vec2(0.0, 1.0))), hash2(a.add(1.0)), su.x),
      su.y,
    )
  })
  const material = new WebGPU.MeshBasicNodeMaterial({
    fog: true, transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true,
  })
  material.vertexNode = Fn(() => {
    const pos = positionGeometry
    const field = pos.xz
    vField.assign(field)
    const fade = float(1.0).sub(smoothstep(7.0, 34.0, length(field.sub(cameraPosition.xz))))
    const speed = max(0.001, length(wind))
    const energy = float(0.47).add(min(1.0, speed.div(15.0)).mul(0.77)).add(rain.mul(0.32))
    const dir = wind.div(speed)
    const waveAcc = float(0.0).toVar()
    for (const b of WASH_SPECTRUM) {
      const bDir = vec2(b.dx, b.dz)
      const travel = max(0.0, dot(bDir, dir))
      const amp = float(b.amp).mul(float(0.35).add(travel.mul(travel).mul(0.88)))
      const ang = dot(bDir, field).mul(b.k).add(b.phase).sub(time.mul(b.omega))
      const s = sin(ang)
      waveAcc.addAssign(amp.mul(s.add(s.mul(s).mul(2.0).sub(1.0).mul(0.12))))
    }
    const wave = float(-3.0).add(waveAcc.mul(energy))
    const y = mix(-3.0, wave, fade).add(mix(0.054, 0.027, fade))
    vTrail.assign(vec3(uv(), pos.y))
    return cameraProjectionMatrix.mul(modelViewMatrix).mul(vec4(pos.x, y, pos.z, 1.0))
  })()
  const out = Fn(() => {
    const s = vTrail.y
    const n = fuzz(vField.mul(3.6).add(time.mul(0.55))).mul(0.66).add(fuzz(vField.mul(11.0).sub(time)).mul(0.34))
    const edge = abs(vTrail.x).add(n.sub(0.5).mul(0.29))
    const foam = float(1.0).sub(smoothstep(0.012, 0.22, abs(edge.sub(0.66).add(s.mul(0.16)))))
    const churn = float(1.0).sub(smoothstep(0.01, 0.42, edge)).mul(smoothstep(0.14, 0.31, s))
    const fade = smoothstep(0.0, 0.08, s).mul(float(1.0).sub(smoothstep(0.07, 1.0, s)))
    const alpha = fade.mul(foam.add(churn.mul(0.6)).add(0.08)).mul(float(0.41).add(n.mul(1.1))).mul(vTrail.z)
      .mul(float(1.0).sub(smoothstep(0.76, 1.0, abs(vTrail.x))))
    const col = mix(vec3(0.69, 0.94, 0.96), vec3(0.21, 0.29, 0.39), night).mul(float(1.0).sub(rain.mul(0.24)))
    return vec4(col, alpha.mul(0.85))
  })()
  material.colorNode = out.rgb
  material.opacityNode = out.a
  material.userData.tslUniforms = uniforms
  return material
}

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
  const rt = tslRt()
  const material = rt ? makeWashNodeMaterial(rt, uniforms) : new ShaderMaterial({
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
