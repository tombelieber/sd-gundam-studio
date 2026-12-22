import * as T from 'three'
import {drops,currents,splashSide,splashes,mist} from './rain-streaks.mjs'
import {scud} from './rain-scud.mjs'
import {lightning} from './rain-strike.mjs'

function quad(){
  const geo=new T.InstancedBufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute([
    -1,-1,0,1,-1,0,1,1,0,-1,1,0,
  ],3))
  geo.setIndex([0,1,2,0,2,3])
  return geo
}

// A tileable turbulent density field. Sampling linear mip levels keeps
// distant spray smooth on low-resolution screens without extra shader octaves.
function vapourMap(random){
  const size=128
  const data=new Uint8Array(size*size)
  for(let cells=4;cells<=64;cells*=2){
    const noise=Float32Array.from({length:cells*cells},random)
    const at=(x,y)=>noise[(y%cells)*cells+(x%cells)]
    const smooth=x=>x*x*(3-2*x)
    for(let i=0;i<data.length;i++){
      const u=(i%size)*cells/size,v=Math.floor(i/size)*cells/size
      const x=Math.floor(u),y=Math.floor(v)
      const k=smooth(u-x),w=smooth(v-y)
      const top=at(x,y)*(1-k)+at(x+1,y)*k
      const bottom=at(x,y+1)*(1-k)+at(x+1,y+1)*k
      data[i]+=(top*(1-w)+bottom*w)*512/cells
    }
  }
  const texture=new T.DataTexture(data,size,size,T.RedFormat)
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.needsUpdate=true
  return texture
}

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeRainLayerNodeMaterial(rt, uniforms, kind) {
  const { TSL, WebGPU } = rt
  const {
    Fn, vec2, vec3, vec4, float, mat3,
    abs, dot, exp, floor, fract, instanceIndex, length, max, min, mix, mod,
    pow, sin, smoothstep, step,
    attribute, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    positionGeometry, texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const clock = bindU(uniforms.clock, 0)
  const rainAmount = bindU(uniforms.rainAmount, 0)
  const flash = bindU(uniforms.flash, 0)
  const night = bindU(uniforms.night, 0)
  const rush = bindU(uniforms.rush, 0)
  const wind = bindU(uniforms.wind, new T.Vector2())
  const drift = bindU(uniforms.drift, new T.Vector2())
  const velocity = bindU(uniforms.velocity, new T.Vector3())
  const fb = new T.DataTexture(new Uint8Array([128]), 1, 1, T.RedFormat)
  fb.needsUpdate = true
  const vapour = texture(uniforms.vapour?.value || fb)
  vapour.onRenderUpdate(() => uniforms.vapour?.value || fb)

  const vQ = varyingProperty('vec2', `vRainQ_${kind}`)
  const vPower = varyingProperty('float', `vRainP_${kind}`)
  const vExtra = varyingProperty(kind === 'mist' ? 'vec2' : 'float', `vRainE_${kind}`)

  // Three.js r185 TSL unwraps single-arg vec3(span) inside mod(), emitting invalid
  // WGSL `tsl_mod_vec3(vec3<f32>, f32)`. Compute x - floor(x / span) * span directly
  // so WGSL broadcasts scalar `span` natively across vec3 without tsl_mod_vec3.
  const wrap = (p, span) => {
    const u = p.sub(cameraPosition).add(span.mul(0.5))
    return u.sub(floor(u.div(span)).mul(span)).sub(span.mul(0.5))
  }
  const toEye = offset => mat3(cameraViewMatrix[0].xyz, cameraViewMatrix[1].xyz, cameraViewMatrix[2].xyz).mul(offset)
  const perp = (v, p) => {
    const axis = v.xy.sub(p.xy.mul(v.z.div(min(-0.1, p.z))))
    const len = length(axis)
    return len.greaterThan(0.0001).select(vec2(axis.y.negate(), axis.x).div(len), vec2(1.0, 0.0))
  }
  const deckHash = p => {
    const a = fract(p.xyx.mul(vec3(0.1031, 0.11369, 0.13787)))
    const b = a.add(dot(a, a.yzx.add(19.19)))
    return fract(b.x.add(b.y).mul(b.z))
  }

  const material = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide,
    forceSinglePass: true, toneMapped: false, fog: false,
  })

  if (kind === 'drops') {
    material.vertexNode = Fn(() => {
      const q = positionGeometry.xy
      const seed = attribute('seed', 'vec4')
      const grain = attribute('grain', 'vec3')
      vQ.assign(q)
      const span = seed.w.lessThan(0.28).select(float(19.0), seed.w.lessThan(0.73).select(float(42.0), float(97.0)))
      const depthLayer = seed.w.lessThan(0.28).select(float(1.0), seed.w.lessThan(0.73).select(float(0.5), float(0.0)))
      vExtra.assign(depthLayer)
      const fall = float(12.0).add(grain.y.mul(8.0))
      const drag = float(0.6).add(grain.z.mul(0.38))
      const offset = wrap(seed.xyz.mul(span).add(vec3(drift.x.mul(drag), clock.negate().mul(fall), drift.y.mul(drag))), span)
      const p = toEye(offset).toVar()
      const dist = length(offset)
      const v = toEye(vec3(wind.x.mul(drag), fall.negate(), wind.y.mul(drag)).sub(velocity))
      const baseExp = min(float(0.018).add(grain.x.mul(0.019)), dist.mul(0.055).div(max(0.1, length(v))))
      const tail = v.mul(baseExp.mul(mix(1.35, 1.0, step(0.25, depthLayer))).mul(0.5))
      const layerRad = depthLayer.greaterThan(0.75).select(float(0.74).add(grain.z.mul(0.45)),
        depthLayer.greaterThan(0.25).select(float(0.82).add(grain.z.mul(0.52)), float(1.65).add(grain.z.mul(1.15))))
      const radius = max(0.0035, p.z.negate().mul(0.00185).div(cameraProjectionMatrix[1].y)).mul(layerRad)
      const side = perp(v, p)
      p.addAssign(tail.mul(q.y))
      p.addAssign(vec3(side.mul(q.x.mul(radius)), 0.0))
      const vis = smoothstep(1.0, 3.8, dist).mul(float(1.0).sub(smoothstep(0.34, 0.5, dist.div(span))))
      const layerAlpha = depthLayer.greaterThan(0.25).select(float(1.0), float(0.46))
      vPower.assign(float(0.115).add(grain.z.mul(0.36)).mul(vis).mul(rainAmount).mul(layerAlpha))
      return cameraProjectionMatrix.mul(vec4(p, 1.0))
    })()
    const out = Fn(() => {
      const edge = pow(max(0.0, float(1.0).sub(abs(vQ.x))), mix(1.15, 1.85, vExtra))
      const trail = smoothstep(-1.0, 0.18, vQ.y).mul(smoothstep(1.0, 0.32, vQ.y)).mul(float(0.68).add(vQ.y.mul(0.32)))
      const tint = mix(vec3(0.50, 0.63, 0.75), vec3(0.75, 0.88, 0.99), vExtra)
      return vec4(tint.mul(float(1.0).sub(night.mul(0.31))).add(vec3(0.48, 0.47, 0.74).mul(flash)), edge.mul(trail).mul(vPower))
    })()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  } else if (kind === 'currents') {
    material.vertexNode = Fn(() => {
      const q = positionGeometry.xy
      const seed = attribute('seed', 'vec4')
      const grain = attribute('grain', 'vec3')
      vQ.assign(q)
      const offset = wrap(seed.xyz.mul(31.0).add(vec3(drift.x.mul(0.26), 0.0, drift.y.mul(0.26))), float(31.0))
      const p = toEye(offset).toVar()
      const flow = toEye(vec3(wind.x.mul(0.26), 0.0, wind.y.mul(0.26)).sub(velocity))
      const d = length(offset)
      const angular = length(p.xy).div(max(0.5, p.z.negate()))
      const lengthScale = min(float(0.055).add(grain.x.mul(0.032)), d.mul(0.34).div(max(1.0, length(flow))))
      const axis = perp(flow, p)
      vExtra.assign(sin(dot(offset.xz.add(cameraPosition.xz), vec2(0.37, 0.21)).add(seed.y.mul(18.0)).sub(clock.mul(2.0))))
      p.addAssign(flow.mul(q.y.mul(lengthScale).mul(0.5)))
      p.addAssign(vec3(axis.mul(q.x.mul(0.012).mul(d)), 0.0))
      const band = smoothstep(0.32, 0.73, angular).mul(smoothstep(1.3, 3.8, d)).mul(float(1.0).sub(smoothstep(10.0, 15.0, d)))
      vPower.assign(band.mul(rush).mul(float(0.135).add(seed.w.mul(0.31))).mul(float(0.6).add(sin(clock.mul(6.0).add(seed.y.mul(38.0))).mul(0.4))))
      return cameraProjectionMatrix.mul(vec4(p, 1.0))
    })()
    const out = Fn(() => {
      const taper = float(1.0).sub(vQ.y.mul(vQ.y))
      const filament = abs(vQ.x.add(vExtra.mul(0.48).mul(taper)))
      const f2 = filament.mul(filament)
      const intensity = exp(f2.mul(-88.0)).mul(0.77).add(exp(f2.mul(-5.0)).mul(0.16)).mul(taper)
      return vec4(vec3(0.63, 0.9, 1.0).mul(float(1.0).sub(night.mul(0.31))).add(vec3(0.48, 0.47, 0.74).mul(flash)), intensity.mul(vPower))
    })()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  } else if (kind === 'splashes') {
    material.vertexNode = Fn(() => {
      const q = positionGeometry.xy
      vQ.assign(q)
      const side = float(splashSide)
      const id = float(instanceIndex)
      const cell = vec2(mod(id, side), floor(id.div(side))).sub(side.mul(0.5))
      const group = floor(cameraPosition.xz.mul(1.68 * 0.5)).add(cell)
      const h = deckHash(group.add(31.0))
      const tile = group.mul(2.0).add(floor(fract(vec2(h, h.mul(19.0))).mul(2.0)))
      const th = deckHash(tile)
      const centre = vec2(0.34).add(vec2(th, fract(th.mul(9.31))).mul(0.32))
      const ground = tile.add(centre).div(1.68)
      const age = min(1.0, fract(clock.mul(1.62).add(th.mul(7.0))).mul(3.4))
      vExtra.assign(age)
      const rise = age.mul(4.0).mul(float(1.0).sub(age))
      const radius = float(0.052).add(h.mul(0.105)).mul(rise)
      const height = q.y.mul(0.5).add(0.5).mul(radius)
      const rightXZ = vec2(cameraViewMatrix[0].x, cameraViewMatrix[2].x)
      const xz = ground.add(wind.mul(height.mul(0.034).mul(age))).add(rightXZ.mul(q.x.mul(radius)))
      const p = vec3(xz.x, float(0.017).add(height), xz.y)
      const onDeck = step(abs(ground.x), 47.8).mul(step(abs(ground.y), 63.8))
      const dist = length(ground.sub(cameraPosition.xz))
      vPower.assign(onDeck.mul(rainAmount).mul(rise).mul(float(0.45).add(h.mul(0.38))).mul(float(1.0).sub(smoothstep(12.0, 21.0, dist))))
      return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(p, 1.0))
    })()
    const out = Fn(() => {
      const edge = abs(abs(vQ.x).sub(float(0.42).add(vQ.y.mul(0.22)).add(vExtra.mul(0.19))))
      const crown = float(1.0).sub(smoothstep(0.02, 0.28, edge)).mul(float(1.0).sub(smoothstep(-0.35, 0.42, vQ.y)))
      const bead = vec2(edge, vQ.y.sub(0.58).sub(vQ.x.mul(0.29)))
      const rim = exp(dot(bead, bead).mul(-33.0))
      return vec4(vec3(0.7, 0.86, 0.94).mul(float(1.0).sub(night.mul(0.31))).add(vec3(0.48, 0.47, 0.74).mul(flash)), crown.add(rim).mul(vPower))
    })()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  } else {
    material.vertexNode = Fn(() => {
      const q = positionGeometry.xy
      const seed = attribute('seed', 'vec4')
      const grain = attribute('grain', 'vec3')
      vQ.assign(q)
      const offset = wrap(seed.xyz.mul(170.0).add(vec3(drift.x.mul(0.77), 0.0, drift.y.mul(0.77))), float(170.0)).toVar()
      const baseY = float(-0.9).add(grain.y.mul(5.0))
      const y = seed.w.greaterThan(0.56).select(baseY.add(grain.x.mul(40.0)), baseY)
      offset.y.assign(y.sub(cameraPosition.y))
      const range = length(offset.xz)
      const p = toEye(offset).add(vec3(q.mul(vec2(float(12.0).add(grain.x.mul(27.0)), float(2.5).add(grain.z.mul(5.2)))), 0.0))
      vExtra.assign(vec2(q.x.mul(0.84).add(seed.w.mul(12.0)), q.y.mul(0.37).add(clock.mul(0.052))).add(seed.z.mul(35.0)))
      const band = smoothstep(13.0, 30.0, range).mul(float(1.0).sub(smoothstep(58.0, 84.0, range)))
      vPower.assign(band.mul(rainAmount).mul(float(0.19).add(grain.z.mul(0.23))))
      return cameraProjectionMatrix.mul(vec4(p, 1.0))
    })()
    const out = Fn(() => {
      const density = vapour.sample(vExtra).r
      const fogAmt = pow(max(0.0, float(1.0).sub(dot(vQ, vQ))), 2.0).mul(smoothstep(0.18, 0.86, density))
      return vec4(vec3(0.52, 0.64, 0.73).mul(float(1.0).sub(night.mul(0.31))).add(vec3(0.48, 0.47, 0.74).mul(flash)), fogAmt.mul(vPower))
    })()
    material.colorNode = out.rgb
    material.opacityNode = out.a
  }
  material.userData.tslUniforms = uniforms
  return material
}

export function rain(scene){
  let seed=863
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const wind=new T.Vector2(),drift=new T.Vector2(),velocity=new T.Vector3()
  const prev=new T.Vector3(),delta=new T.Vector3()
  const vapour=vapourMap(random)
  const u={
    clock:{value:0},rainAmount:{value:0},flash:{value:0},night:{value:0},rush:{value:0},
    wind:{value:wind},drift:{value:drift},velocity:{value:velocity},vapour:{value:vapour},
  }
  const rt=tslRt()
  function layer(name,count,[vertexShader,fragmentShader],order,kind){
    const geo=quad()
    geo.setAttribute('seed',new T.InstancedBufferAttribute(Float32Array.from({length:count*4},random),4))
    // Keep velocities independent of initial XYZ or the field collapses to
    // a sheet whenever the cell span equals elapsed time times fall speed.
    geo.setAttribute('grain',new T.InstancedBufferAttribute(Float32Array.from({length:count*3},random),3))
    geo.instanceCount=count
    const mat=rt
      ? makeRainLayerNodeMaterial(rt,u,kind)
      : new T.ShaderMaterial({
          vertexShader,fragmentShader,uniforms:u,transparent:true,depthWrite:false,
          side:T.DoubleSide,forceSinglePass:true,toneMapped:false,
        })
    const mesh=new T.Mesh(geo,mat)
    mesh.name=name
    mesh.renderOrder=order
    mesh.visible=false
    mesh.frustumCulled=false
    mesh.userData.noReflection=true
    scene.add(mesh)
    return mesh
  }
  const shower=layer('Rain curtains',6400,drops,35,'drops')
  const ripples=layer('Deck splashes',splashSide**2,splashes,32,'splashes')
  const windLines=layer('Airstreams',175,currents,36,'currents')
  const steam=layer('Salt mist',56,mist,33,'mist')
  const banks=scud(T,scene)
  const bolt=lightning(scene,u,random,quad)
  const counts=[1400,2200,6400]
  let ready=false,quality=2
  function update(t,dt,camera,weather,state,me){
    u.clock.value=t
    u.rainAmount.value=Math.sqrt(weather.rain)
    u.flash.value=weather.lightning
    u.night.value=weather.night
    wind.set(weather.windX,weather.windZ)
    drift.addScaledVector(wind,dt)
    if(ready&&dt>0&&dt<.25){
      delta.subVectors(camera.position,prev).divideScalar(dt)
      if(delta.lengthSq()<140**2)velocity.lerp(delta,1-Math.exp(-dt*17))
      else velocity.set(0,0,0)
    }else velocity.set(0,0,0)
    prev.copy(camera.position)
    ready=true
    const speed=me&&me.hp>0?Math.hypot(me.vx,me.vy,me.vz):0
    u.rush.value=T.MathUtils.smoothstep(speed,35,66)
    windLines.visible=u.rush.value>.005
    shower.visible=weather.rain>.01
    if(shower.visible){
      shower.geometry.instanceCount=Math.round(counts[quality]*(.35+.65*weather.rain))
    }
    steam.visible=quality>0&&weather.rain>.09&&camera.position.y<65
    ripples.visible=quality>0&&weather.rain>.06&&camera.position.y<25&&
      Math.abs(camera.position.x)<69&&Math.abs(camera.position.z)<85
    bolt.update(t,camera)
    weather.strike?.copy(bolt.strike)
    banks.update(t,weather,camera,quality,drift)
  }
  function setQuality(q){quality=T.MathUtils.clamp(Math.round(q),0,2)}
  function dispose(){
    for(const mesh of [shower,ripples,windLines,steam,bolt.mesh]){
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    banks.dispose()
    vapour.dispose()
  }
  return {update,dispose,setQuality,strike:bolt.strike}
}
