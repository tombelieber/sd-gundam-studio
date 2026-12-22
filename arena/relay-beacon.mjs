import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3
} from 'three'
import { relayAt, relayDelay, relayPeriod } from './relay.mjs'

// Each strip follows a small or great circle on the unit sphere. Extruding
// perpendicular to its projected tangent keeps a grazing equator legible.
function fieldGeometry() {
  const positions=[], tangents=[], bands=[], indices=[]
  const tau=Math.PI*2
  function strip(kind,count,point) {
    for(let i=0;i<=count;i++) {
      const u=i/count
      const [x,y,z,dx,dy,dz]=point(u)
      const base=positions.length/3
      for(const side of [-1,1]) {
        positions.push(x,y,z)
        tangents.push(dx,dy,dz)
        bands.push(side,u,kind)
      }
      if(i)indices.push(base-2,base-1,base,base,base-1,base+1)
    }
  }
  function circle(kind,height,segments=144) {
    const radius=Math.sqrt(1-height**2)
    strip(kind,segments,u=>{
      const s=Math.sin(u*tau),c=Math.cos(u*tau)
      return [radius*s,height,radius*c,c,0,-s]
    })
  }
  circle(0,0)
  circle(1,-.052)
  for(const sign of [-1,1]) {
    circle(2,sign*.975,48)
    circle(5,sign*.01)
    for(let i=0;i<8;i++){
      const x=Math.sin(tau*i/8),z=Math.cos(tau*i/8)
      strip(3,24,u=>{
        const a=sign*(.131+u*1.137)
        const s=Math.sin(a),c=Math.cos(a)
        return [x*c,s,z*c,-x*s,c,-z*s]
      })
    }
    // Exact top and bottom marks, between the two broken crown arcs.
    for(let i=0;i<2;i++)strip(4,8,u=>{
      const a=(u-.5)*.19
      const s=Math.sin(a),c=Math.cos(a)
      return [i?s:0,sign*c,i?0:s,i?c:0,-sign*s,i?0:c]
    })
  }
  for(let i=0;i<32;i++){
    const x=Math.sin(tau*i/32),z=Math.cos(tau*i/32)
    strip(4,4,u=>{
      const a=(u-.5)*(i%4?.050:.143)
      const c=Math.cos(a),s=Math.sin(a)
      return [c*x,s,c*z,-s*x,c,-s*z]
    })
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('axis',new Float32BufferAttribute(tangents,3))
  geometry.setAttribute('band',new Float32BufferAttribute(bands,3))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

const vertexShader=`
  attribute vec3 axis;
  attribute vec3 band;
  uniform vec3 eye;
  uniform float release;
  varying vec3 stroke;
  varying float strength;
  void main() {
    vec3 local=position;
    stroke=band;
    strength=1.;
    float type=band.z;
    float width=.22;
    if(type>4.5) {
      float angle=1.44*max(0.,release);
      local=vec3(normalize(position.xz)*cos(angle),sign(position.y)*sin(angle)).xzy;
      strength=max(0.,1.-release);
      width=.28;
    } else if(type>3.5) {
      width=.121;
    } else if(type>2.5) {
      // Show the side brackets. Suppress the arcs crossing the centreline
      // of a duel and the spokes that would otherwise crowd a top-down view.
      float side=abs(dot(normalize(position.xz),vec2(eye.z,-eye.x)));
      strength=.76*smoothstep(.62,.97,side);
      width=.151;
    } else if(type>1.5) {
      width=.185;
    } else if(type>.5) {
      width=.26;
    }
    vec3 p=(modelViewMatrix*vec4(local,1.)).xyz;
    vec3 n=cross(mat3(modelViewMatrix)*axis,-p);
    n=dot(n,n)>.000001?normalize(n):vec3(0.,1.,0.);
    // Keep the core fine at arm's length and clear a pilot's line of
    // fire when crossing the rim. The outline still reads at long range.
    float scale=max(0.,-p.z)/projectionMatrix[1][1];
    width=clamp(width,scale*.0068,scale*.023);
    float aim=smoothstep(.038,.155,length(p.xy)/max(1.,-p.z));
    strength*=smoothstep(2.,8.,-p.z)*mix(.42,1.,max(aim,smoothstep(12.,25.,-p.z)));
    gl_Position=projectionMatrix*vec4(p+n*band.x*width,1.);
  }
`

const fragmentShader=`
  varying vec3 stroke;
  varying float strength;
  uniform vec3 base, claim;
  uniform float clock, progress, locked, contested, ending, intensity;
  float tick(float u,float duty) {
    float d=abs(fract(u)-.5);
    float aa=clamp(fwidth(u),.004,.16);
    return 1.-smoothstep(.5*duty-aa,.5*duty+aa,d);
  }
  void main(){
    float u=stroke.y;
    float kind=stroke.z;
    float power=strength;
    float flare=0.;
    vec3 tint=base;
    vec3 warning=vec3(1.,.39,.021);
    if(kind<.5) {
      float gaps=tick(u*12.,mix(.968,.56,locked));
      float wave=tick(u*3.-clock*.40,.038);
      float accent=max(contested,ending)*tick(u*12.+clock*.84,.48);
      tint=mix(tint,warning,accent);
      power*=gaps*(.82+.15*wave);
      flare=.69*wave;
    } else if(kind<1.5) {
      // Repeat on both hemispheres so a pilot approaching from either
      // side sees a fill front, even when flying level with the beacon.
      float phase=fract(2.*u);
      float aa=clamp(fwidth(u)*2.,.001,.055);
      float fill=step(.001,progress)*(1.-smoothstep(progress-aa,progress+aa,phase));
      float tip=(1.-smoothstep(.002,.013+aa,abs(phase-progress)));
      flare=tip*step(.001,progress)*step(progress,.999);
      tint=claim;
      power*=(.074+.92*fill)*mix(1.,tick(u*24.,.8),locked);
    } else if(kind<2.5) {
      power*=tick(u*4.+clock*.142,.71);
      flare=.35;
    } else if(kind<3.5) {
      float tips=1.-smoothstep(.024,.065,min(u,1.-u));
      power*=.36+.58*tips+.21*tick(u*3.,.67);
      flare=.43*tips;
    } else if(kind<4.5) {
      flare=.36;
    } else {
      flare=.6;
    }
    if(power<.006)discard;
    float edge=abs(stroke.x);
    float aa=clamp(fwidth(stroke.x)*.43,.018,.46);
    float core=1.-smoothstep(.205-aa,.28+aa,edge);
    float light=exp(-5.2*edge*edge);
    // Dark translucent shoulders preserve edge contrast over sunlit haze.
    vec3 rgb=tint*(.025+light*.42+core*1.57+flare*(light+core*.5));
    rgb+=vec3(.022+flare*.35)*core;
    float alpha=clamp(power*(1.-smoothstep(.19,.95,edge))*(.67+.58*core),0.,.97);
    gl_FragColor=vec4(rgb*intensity,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function bindUniform(TSL, holder, fallback = 0) {
  if (!holder) return TSL.uniform(fallback)
  if (holder.isUniformNode) return holder
  const node = TSL.uniform(holder.value ?? fallback)
  node.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fallback))
  return node
}

function makeRelayNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Discard, vec2, vec3, vec4, float, mat3,
    abs, dot, cross, mix, clamp, smoothstep, step, fract, sign,
    min, max, exp, length, normalize, fwidth,
    attribute, positionGeometry, modelViewMatrix, cameraProjectionMatrix, varyingProperty,
  } = TSL
  const eye = bindUniform(TSL, uniforms.eye, new Vector3())
  const base = bindUniform(TSL, uniforms.base, new Color())
  const claim = bindUniform(TSL, uniforms.claim, new Color())
  const clock = bindUniform(TSL, uniforms.clock, 0)
  const progress = bindUniform(TSL, uniforms.progress, 0)
  const locked = bindUniform(TSL, uniforms.locked, 0)
  const release = bindUniform(TSL, uniforms.release, 1)
  const contested = bindUniform(TSL, uniforms.contested, 0)
  const ending = bindUniform(TSL, uniforms.ending, 0)
  const intensity = bindUniform(TSL, uniforms.intensity, 1)

  const vStroke = varyingProperty('vec3', 'vRelayStroke')
  const vStrength = varyingProperty('float', 'vRelayStrength')
  const tick = Fn(([u, duty]) => {
    const d = abs(fract(u).sub(0.5))
    const aa = clamp(fwidth(u), 0.004, 0.16)
    const half = duty.mul(0.5)
    return float(1.0).sub(smoothstep(half.sub(aa), half.add(aa), d))
  })
  const material = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, forceSinglePass: true, fog: false,
  })
  material.vertexNode = Fn(() => {
    const pos = positionGeometry
    const axis = attribute('axis', 'vec3')
    const band = attribute('band', 'vec3')
    const local = pos.toVar()
    vStroke.assign(band)
    const str = float(1.0).toVar()
    const type = band.z
    const width = float(0.22).toVar()
    If(type.greaterThan(4.5), () => {
      const angle = float(1.44).mul(max(0.0, release))
      const dirXZ = normalize(pos.xz)
      const cA = angle.cos()
      const sA = sign(pos.y).mul(angle.sin())
      local.assign(vec3(dirXZ.x.mul(cA), sA, dirXZ.y.mul(cA)))
      str.assign(max(0.0, float(1.0).sub(release)))
      width.assign(0.28)
    }).ElseIf(type.greaterThan(3.5), () => {
      width.assign(0.121)
    }).ElseIf(type.greaterThan(2.5), () => {
      const sideDot = abs(dot(normalize(pos.xz), vec2(eye.z, eye.x.negate())))
      str.assign(float(0.76).mul(smoothstep(0.62, 0.97, sideDot)))
      width.assign(0.151)
    }).ElseIf(type.greaterThan(1.5), () => {
      width.assign(0.185)
    }).ElseIf(type.greaterThan(0.5), () => {
      width.assign(0.26)
    })
    const p = modelViewMatrix.mul(vec4(local, 1.0)).xyz
    const mv3 = mat3(modelViewMatrix[0].xyz, modelViewMatrix[1].xyz, modelViewMatrix[2].xyz)
    const rawN = cross(mv3.mul(axis), p.negate())
    const n = dot(rawN, rawN).greaterThan(0.000001).select(normalize(rawN), vec3(0.0, 1.0, 0.0))
    const scale = max(0.0, p.z.negate()).div(cameraProjectionMatrix[1].y)
    width.assign(clamp(width, scale.mul(0.0068), scale.mul(0.023)))
    const aim = smoothstep(0.038, 0.155, length(p.xy).div(max(1.0, p.z.negate())))
    str.mulAssign(smoothstep(2.0, 8.0, p.z.negate()).mul(mix(0.42, 1.0, max(aim, smoothstep(12.0, 25.0, p.z.negate())))))
    vStrength.assign(str)
    return cameraProjectionMatrix.mul(vec4(p.add(n.mul(band.x.mul(width))), 1.0))
  })()
  const outCol = Fn(() => {
    const u = vStroke.y
    const fwU = fwidth(u).toVar()
    const kind = vStroke.z
    const power = vStrength.toVar()
    const flare = float(0.0).toVar()
    const tint = base.toVar()
    const warning = vec3(1.0, 0.39, 0.021)
    If(kind.lessThan(0.5), () => {
      const gaps = tick(u.mul(12.0), mix(0.968, 0.56, locked))
      const wave = tick(u.mul(3.0).sub(clock.mul(0.40)), float(0.038))
      const accent = max(contested, ending).mul(tick(u.mul(12.0).add(clock.mul(0.84)), float(0.48)))
      tint.assign(mix(tint, warning, accent))
      power.mulAssign(gaps.mul(float(0.82).add(wave.mul(0.15))))
      flare.assign(wave.mul(0.69))
    }).ElseIf(kind.lessThan(1.5), () => {
      const phase = fract(u.mul(2.0))
      const aa = clamp(fwU.mul(2.0), 0.001, 0.055)
      const fill = step(0.001, progress).mul(float(1.0).sub(smoothstep(progress.sub(aa), progress.add(aa), phase)))
      const tip = float(1.0).sub(smoothstep(0.002, float(0.013).add(aa), abs(phase.sub(progress))))
      flare.assign(tip.mul(step(0.001, progress)).mul(step(progress, 0.999)))
      tint.assign(claim)
      power.mulAssign(float(0.074).add(fill.mul(0.92)).mul(mix(1.0, tick(u.mul(24.0), float(0.8)), locked)))
    }).ElseIf(kind.lessThan(2.5), () => {
      power.mulAssign(tick(u.mul(4.0).add(clock.mul(0.142)), float(0.71)))
      flare.assign(0.35)
    }).ElseIf(kind.lessThan(3.5), () => {
      const tips = float(1.0).sub(smoothstep(0.024, 0.065, min(u, float(1.0).sub(u))))
      power.mulAssign(float(0.36).add(tips.mul(0.58)).add(tick(u.mul(3.0), float(0.67)).mul(0.21)))
      flare.assign(tips.mul(0.43))
    }).ElseIf(kind.lessThan(4.5), () => {
      flare.assign(0.36)
    }).Else(() => {
      flare.assign(0.6)
    })
    If(power.lessThan(0.006), () => { Discard() })
    const edge = abs(vStroke.x)
    const aa = clamp(fwidth(vStroke.x).mul(0.43), 0.018, 0.46)
    const core = float(1.0).sub(smoothstep(float(0.205).sub(aa), float(0.28).add(aa), edge))
    const light = exp(edge.mul(edge).mul(-5.2))
    const rgb = tint.mul(float(0.025).add(light.mul(0.42)).add(core.mul(1.57)).add(flare.mul(light.add(core.mul(0.5)))))
      .add(vec3(float(0.022).add(flare.mul(0.35))).mul(core))
    const alpha = clamp(power.mul(float(1.0).sub(smoothstep(0.19, 0.95, edge))).mul(float(0.67).add(core.mul(0.58))), 0.0, 0.97)
    return vec4(rgb.mul(intensity), alpha)
  })
  const evaluated = outCol()
  material.colorNode = evaluated.rgb
  material.opacityNode = evaluated.a
  material.userData.tslUniforms = uniforms
  return material
}

const neutral=0xd2e1ff, ally=0x00c7ff, enemy=0xff4e3a, hold=0xffad37
const teamColor=(team,own)=>team===-1?neutral:team===own?ally:enemy
const clamp=n=>Math.min(1,Math.max(0,n))

export function relayBeacon(scene) {
  const uniforms={
    eye:{value:new Vector3()}, base:{value:new Color()}, claim:{value:new Color()},
    clock:{value:0}, progress:{value:0}, locked:{value:0}, release:{value:1},
    contested:{value:0}, ending:{value:0}, intensity:{value:1},
  }
  const rt=tslRt()
  const material=rt
    ? makeRelayNodeMaterial(rt,uniforms)
    : new ShaderMaterial({
        uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,
        side:DoubleSide,forceSinglePass:true,
      })
  const marker=new Mesh(fieldGeometry(),material)
  marker.name='Sky Relay'
  marker.renderOrder=33
  marker.visible=false
  marker.userData.noReflection=true
  scene.add(marker)

  function update(t,dt,camera,weather,state,me) {
    marker.visible=!!state?.relay
    if(!marker.visible)return
    const {time}=state
    const {index,zone,opens,switchIn}=relayAt(time)
    marker.position.copy(zone)
    marker.scale.setScalar(zone.r)
    const eye=uniforms.eye.value.subVectors(camera.position,marker.position)
    const distance=eye.length()
    const approach=clamp((distance/zone.r-.66)*1.1)
    // Shorten this direction vector inside the zone. Brackets then fade
    // before the eye crosses the centre and flips the projected hemisphere.
    eye.divideScalar(Math.max(zone.r,distance))
    const locked=opens>0
    const own=me?.team??0
    const cap=state.capture??0
    uniforms.base.value.setHex(locked?hold:teamColor(state.owner??-1,own))
    uniforms.claim.value.setHex(locked?hold:teamColor(cap===0?-1:cap<0?0:1,own))
    uniforms.progress.value=locked?clamp(1-opens/relayDelay):clamp(Math.abs(cap))
    uniforms.locked.value=locked?1:0
    uniforms.contested.value=state.contested&&!locked?1:0
    uniforms.ending.value=clamp(1-switchIn/4)
    // Match time also drives the release wave for reconnecting pilots.
    const since=time-(index?index*relayPeriod+relayDelay:0)
    uniforms.release.value=locked?1:1-(1-clamp(since))**2
    uniforms.clock.value=time
    uniforms.intensity.value=(1-.21*(weather?.night??0))*(.68+.32*approach)
  }

  function dispose(){
    marker.removeFromParent()
    marker.geometry.dispose()
    material.dispose()
  }
  return {update,dispose}
}
