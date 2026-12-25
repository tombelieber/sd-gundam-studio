import * as T from 'three'
import { vertexShader, fragmentShader } from './roads-headlights.mjs'
import { LAMP_ID_BASE, TRANSIT_ID_BASE, fixtureDamage } from './static-props.mjs'

export function streetGlow(group,lighting,lamps,signals,stops=0) {
  const capacity=1032
  const geo=new T.InstancedBufferGeometry()
  const data=[],index=[]
  // Contact, two beams, two pairs of lamps and reflections. Extra
  // tyre ribbons are submitted only on the top quality tier during rain.
  for (let k=0;k<11;k++) {
    const i=4*k
    data.push(-1,-1,k,1,-1,k,1,1,k,-1,1,k)
    index.push(i,i+1,i+2,i,i+2,i+3)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(data,3))
  geo.setIndex(index)
  function attribute(name) {
    const attr=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
    attr.setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,attr)
    return attr
  }
  const centres=attribute('lightCentre'),axes=attribute('lightAxis')
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let mat
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.magFilter = dummy.minFilter = WebGPU.LinearFilter; dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uNight = uSync(lighting.uniforms.uRoadNight, 0)
    const uWet = uSync(lighting.uniforms.uRoadWet, 0)
    const uQual = uSync(lighting.uniforms.uRoadQuality, 2)
    const uTime = uSync(lighting.uniforms.uRoadTime, 0)
    const uRain = uSync(lighting.uniforms.uRoadRain, 0)
    const uWind = uSync(lighting.uniforms.uRoadWind, new T.Vector2())
    const uSun = uSync(lighting.uniforms.uRoadSun, new T.Vector3(0.65, 0.65, -0.25))
    const uGrain = texSync(lighting.uniforms.uRoadGrain)
    const uPaved = TSL.uniform(lighting.uniforms.uPaved?.value ? 1 : 0)
    if (lighting.uniforms.uPaved) uPaved.onUpdate(() => { uPaved.value = lighting.uniforms.uPaved.value ? 1 : 0; return uPaved.value }, TSL.NodeUpdateType.OBJECT)

    const lCentre = TSL.attribute('lightCentre', 'vec4')
    const lAxis = TSL.attribute('lightAxis', 'vec4')
    const vSt = TSL.vec2(0).toVarying('vRgSt')
    const vWorld = TSL.vec2(0).toVarying('vRgWorld')
    const vEnergy = TSL.vec4(0).toVarying('vRgEnergy')
    const vShape = TSL.vec4(0).toVarying('vRgShape')
    const cullPos = TSL.vec3(1e5, 1e5, 1e5)

    mat = new WebGPU.MeshBasicNodeMaterial({
      blending: T.CustomBlending, blendEquation: T.AddEquation,
      blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor,
      depthWrite: false, transparent: true, side: T.DoubleSide, fog: false
    })
    mat.forceSinglePass = true
    mat.positionNode = TSL.Fn(() => {
      const lengthZ = lCentre.w
      const vehicle = lengthZ.greaterThan(0.01)
      const bulb = lengthZ.equal(0.0)
      const centre = lCentre.xyz, forward = lAxis.xyz
      const right = TSL.vec3(forward.z, 0, forward.x.negate())
      const eye = TSL.cameraPosition.sub(centre)
      const range = TSL.length(eye)
      const view = eye.div(TSL.max(0.01, range))
      const bus = lengthZ.greaterThan(1.0)
      const tram = lengthZ.greaterThan(0.8).and(bus.not())
      const beamGap = TSL.select(bus, 0.165, TSL.select(tram, 0.0, 0.106)).toVar()
      const halfWidth = TSL.select(bus, 0.251, 0.185)
      const second = TSL.positionGeometry.z.greaterThan(6.5)
      const role = TSL.select(second, TSL.positionGeometry.z.sub(4.0), TSL.positionGeometry.z)
      const rear = role.equal(2).or(role.equal(4)).or(role.equal(6))
      const signZ = TSL.select(rear, -1.0, 1.0)
      const fade = TSL.float(1).sub(TSL.smoothstep(48.0, 99.0, range))
      const front = TSL.max(0.0, signZ.mul(TSL.dot(forward, view))).toVar()
      const braking = TSL.select(lAxis.w.lessThan(0.0), 1.0, 0.0)
      const height = TSL.select(bus, 0.149, TSL.select(tram, 0.145, 0.121)).toVar()
      const lamp = centre.add(forward.mul(lengthZ.add(0.009)).mul(signZ)).add(TSL.vec3(0, height, 0)).toVar()
      const dim = TSL.select(rear, TSL.float(0.57).add(braking.mul(0.66)), TSL.select(bus, 0.84, 0.88)).toVar()
      const tint = TSL.select(rear, TSL.vec3(1.0, 0.018, 0.006), TSL.select(bus, TSL.vec3(1.0, 0.835, 0.61), TSL.vec3(0.96, 0.935, 0.865))).toVar()
      TSL.If(vehicle.not(), () => {
        lamp.assign(centre)
        const tp = lengthZ.negate()
        tint.assign(TSL.select(bulb, TSL.vec3(1.0, 0.605, 0.294), TSL.select(tp.lessThan(1.5), TSL.vec3(1.0, 0.029, 0.006), TSL.select(tp.lessThan(2.5), TSL.vec3(1.0, 0.43, 0.046), TSL.vec3(0.018, 1.0, 0.61)))))
        dim.assign(TSL.select(bulb, 0.91, 1.36)); beamGap.assign(0); front.assign(1); height.assign(lAxis.w)
      })
      const uv = TSL.positionGeometry.xy
      vSt.assign(uv); vWorld.assign(centre.xz); vShape.assign(TSL.vec4(0)); vEnergy.assign(TSL.vec4(tint, fade.mul(dim)))
      const outPos = cullPos.toVar()
      const low = uQual.lessThan(0.5)
      TSL.If(TSL.positionGeometry.z.greaterThan(8.5), () => {
        const speed = lAxis.w
        TSL.If(speed.greaterThanEqual(0.08).and(range.lessThanEqual(22.0)).and(vehicle).and(tram.not()), () => {
          const side = TSL.select(TSL.positionGeometry.z.greaterThan(9.5), 1.0, -1.0)
          const u = uv.y.mul(0.5).add(0.5)
          const jet = forward.negate().mul(TSL.float(0.52).add(speed.mul(0.82))).add(TSL.vec3(uWind.x.mul(0.013), 0.166, uWind.y.mul(0.013)))
          const strip0 = TSL.cross(view, jet)
          const strip = strip0.div(TSL.max(0.01, TSL.length(strip0)))
          const start = centre.sub(forward.mul(TSL.select(bus, 0.874, 0.303))).add(right.mul(side).mul(halfWidth.sub(0.01)))
          const v = start.add(jet.mul(u)).add(strip.mul(uv.x).mul(TSL.float(0.045).add(u.mul(0.215)))).add(TSL.vec3(0, 0.032, 0))
          vSt.assign(TSL.vec2(uv.x, u)); vWorld.assign(start.xz)
          vShape.assign(TSL.vec4(4, speed, side, 0))
          vEnergy.assign(TSL.vec4(0.66, 0.74, 0.83, uRain.mul(speed).mul(TSL.float(1).sub(TSL.smoothstep(15, 22, range)))))
          outPos.assign(v)
        })
      }).Else(() => {
        const skip = second.and(vehicle.not().or(tram))
          .or(vehicle.not().and(role.notEqual(3)).and(role.equal(5).and(bulb.not()).not()))
          .or(low.and(role.greaterThan(2)))
          .or(role.greaterThan(4.5).and(range.greaterThan(34)))
          .or(role.equal(0).and(range.greaterThan(52)))
          .or(role.greaterThan(0).and(uNight.lessThan(0.01)).and(role.lessThan(3).or(role.greaterThanEqual(5)).or(bulb)))
        TSL.If(skip.not(), () => {
          TSL.If(role.equal(0), () => {
            const sun = TSL.vec2(TSL.dot(right.xz, uSun.xz), TSL.dot(forward.xz, uSun.xz))
            const td = TSL.min(1.45, TSL.select(bus.or(tram), 0.65, 0.246).div(TSL.max(0.24, uSun.y)))
            const shift = sun.negate().mul(td).mul(TSL.float(1).sub(TSL.smoothstep(0.51, 0.98, uNight)))
            const st = uv.mul(TSL.vec2(halfWidth, lengthZ).add(TSL.abs(shift).mul(0.5)).add(0.199)).add(shift.mul(0.5))
            vSt.assign(st); vShape.assign(TSL.vec4(0, halfWidth, lengthZ, 1))
            vEnergy.assign(TSL.vec4(shift, 0, TSL.float(1).sub(TSL.smoothstep(28, 52, range))))
            outPos.assign(centre.add(right.mul(st.x)).add(forward.mul(st.y)).add(TSL.vec3(0, 0.014, 0)))
          }).ElseIf(role.lessThan(2.5), () => {
            const along = uv.y.mul(0.5).add(0.5)
            const d = along.mul(TSL.select(rear, 0.86, 2.05))
            const lateral = uv.x.mul(beamGap.add(0.145).add(along.mul(TSL.select(rear, 0.404, 0.651))))
            const v = lamp.add(right.mul(lateral)).add(forward.mul(d.sub(0.032)).mul(signZ)).add(TSL.vec3(0, TSL.float(0.018).sub(height), 0))
            vWorld.assign(v.xz); vSt.assign(TSL.vec2(lateral, along))
            vShape.assign(TSL.vec4(1, beamGap, TSL.select(rear, 1, 0), 0))
            vEnergy.w.mulAssign(uNight.mul(TSL.float(0.83).add(front.mul(0.17))))
            outPos.assign(v)
          }).ElseIf(role.lessThan(4.5), () => {
            const radius = TSL.select(bulb, 0.424, TSL.select(vehicle, 0.277, 0.256)).add(range.mul(0.0044))
            const socket = lamp.add(right.mul(beamGap).mul(TSL.select(second, 1, -1)))
            const vRight = TSL.vec3(TSL.cameraViewMatrix.element(0).x, TSL.cameraViewMatrix.element(1).x, TSL.cameraViewMatrix.element(2).x)
            const vUp = TSL.vec3(TSL.cameraViewMatrix.element(0).y, TSL.cameraViewMatrix.element(1).y, TSL.cameraViewMatrix.element(2).y)
            const vFwd = TSL.vec3(TSL.cameraViewMatrix.element(0).z, TSL.cameraViewMatrix.element(1).z, TSL.cameraViewMatrix.element(2).z)
            vShape.assign(TSL.vec4(2, 0, 0, TSL.select(bulb, 1, 0)))
            const pwr = TSL.select(vehicle, uNight.add(0.058).mul(TSL.float(0.36).add(front.mul(0.85))), TSL.select(bulb, uNight, TSL.float(0.31).add(uNight.mul(0.71))))
            vEnergy.w.mulAssign(pwr)
            outPos.assign(socket.add(vRight.mul(uv.x.mul(radius))).add(vUp.mul(uv.y.mul(radius))).add(vFwd.mul(TSL.min(0.078, range.mul(0.015)))))
          }).Else(() => {
            const rayXZ = TSL.cameraPosition.xz.sub(lamp.xz)
            const d = TSL.max(0.002, TSL.length(rayXZ))
            const tan = rayXZ.div(d), lat = TSL.vec2(tan.y, tan.x.negate())
            const proj = TSL.clamp(d.mul(height).div(TSL.max(0.45, eye.y.add(height))), 0.06, TSL.select(vehicle, 0.76, 1.64))
            const along = uv.y.mul(TSL.select(vehicle, 0.49, 1.03)).add(proj)
            const across = uv.x.mul(TSL.select(vehicle, 0.37, 0.46))
            const planar = tan.mul(along).add(lat.mul(across))
            const v = lamp.add(TSL.vec3(planar.x, TSL.float(0.019).sub(height).add(TSL.dot(planar, forward.xz).mul(forward.y)), planar.y))
            vWorld.assign(v.xz); vSt.assign(TSL.vec2(across, uv.y))
            vShape.assign(TSL.vec4(3, beamGap.mul(TSL.dot(right.xz, lat)), TSL.select(vehicle, 1, 0), TSL.select(rear, 1, 0)))
            vEnergy.w.mulAssign(uNight.mul(TSL.float(0.29).add(front.mul(0.81))).mul(TSL.float(1).sub(TSL.smoothstep(22, 34, range))))
            outPos.assign(v)
          })
        })
      })
      return outPos
    })()
    const footprint = (p) => {
      const e = TSL.abs(p).sub(vShape.yz).add(0.068)
      return TSL.length(TSL.max(e, TSL.vec2(0))).add(TSL.min(TSL.max(e.x, e.y), 0)).sub(0.068)
    }
    mat.colorNode = TSL.Fn(() => {
      const eScale = TSL.float(0).toVar(), shade = TSL.float(0).toVar()
      TSL.If(vShape.x.greaterThan(3.5), () => {
        const drift = uTime.mul(TSL.float(0.75).add(vShape.y.mul(0.46)))
        const gr = TSL.select(uPaved.greaterThan(0.5), uGrain.sample(TSL.vec2(vSt.x.mul(0.18), vSt.y.mul(0.83).sub(drift)).add(vWorld.mul(0.318))).level(0).g, TSL.float(0.218))
        const fog = TSL.exp(vSt.x.mul(vSt.x).mul(-3.1)).mul(TSL.smoothstep(0, 0.17, vSt.y)).mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.97, vSt.y)))
        eScale.assign(fog.mul(TSL.clamp(TSL.float(0.187).add(gr.sub(0.22).mul(0.84)), 0.04, 0.38)))
        shade.assign(eScale.mul(vEnergy.w).mul(0.54))
      }).ElseIf(vShape.x.lessThan(0.5), () => {
        const delta = vEnergy.xy
        const t = TSL.clamp(TSL.dot(vSt, delta).div(TSL.max(1e-5, TSL.dot(delta, delta))), 0, 1)
        const proj = TSL.float(1).sub(TSL.smoothstep(-0.109, 0.107, footprint(vSt.sub(delta.mul(t)))))
        const contact = TSL.float(1).sub(TSL.smoothstep(-0.072, 0.137, footprint(vSt)))
        const tyre = TSL.float(1).sub(TSL.smoothstep(-0.01, 0.059, footprint(vSt)))
        shade.assign(contact.mul(0.47).add(tyre.mul(0.26)).add(proj.mul(TSL.float(1).sub(uNight)).mul(0.27)).mul(vEnergy.w))
      }).ElseIf(vShape.x.greaterThan(1.5).and(vShape.x.lessThan(2.5)), () => {
        const r = TSL.length(vSt)
        eScale.assign(TSL.pow(TSL.max(0, TSL.float(1).sub(r)), 3.4).mul(0.34)
          .add(TSL.float(1).sub(TSL.smoothstep(0.014, 0.143, r)).mul(0.86))
          .add(TSL.exp(TSL.abs(vSt.y).mul(-40)).mul(TSL.max(0, TSL.float(1).sub(TSL.abs(vSt.x)))).mul(TSL.float(0.062).add(vShape.w.mul(0.13)))))
      }).Else(() => {
        const gr = TSL.select(uPaved.greaterThan(0.5).and(uQual.greaterThan(1.5)), TSL.vec2(uGrain.sample(vWorld.mul(0.89)).level(0).g, uGrain.sample(vWorld.mul(0.18)).level(0).g).sub(0.235), TSL.vec2(0))
        const damp = TSL.smoothstep(0.47, 0.94, uWet)
        TSL.If(vShape.x.lessThan(1.5), () => {
          const v = vSt.y, x = TSL.abs(vSt.x.add(gr.x.mul(0.14))), rear = vShape.z
          const curb = TSL.mix(1.0, 1.18, TSL.smoothstep(-0.05, 0.25, vSt.x.negate())).mul(TSL.float(1).sub(rear)).add(rear)
          const beam = TSL.float(1).sub(TSL.smoothstep(0.005, TSL.float(0.118).add(v.mul(0.42)).add(vShape.y).mul(curb), x))
          const pair = TSL.float(1).sub(TSL.smoothstep(0.005, TSL.float(0.056).add(v.mul(0.26)).mul(TSL.mix(1.0, 1.08, curb.sub(1))), TSL.abs(x.sub(vShape.y))))
          const spread = beam.mul(0.112).add(pair.mul(0.114)).mul(TSL.smoothstep(0, 0.27, v)).mul(TSL.float(1).sub(TSL.smoothstep(0.19, 0.98, v)))
          const scatter = TSL.clamp(TSL.float(0.88).add(gr.y.mul(4.2)).add(gr.x.mul(2.3)), 0.38, 1.55)
          eScale.assign(spread.mul(scatter).mul(TSL.float(0.78).add(damp.mul(0.58))).mul(TSL.float(1).sub(rear.mul(0.28))))
        }).Else(() => {
          const x = TSL.abs(TSL.abs(vSt.x.add(gr.x.mul(0.23))).sub(TSL.abs(vShape.y)))
          const w = TSL.float(0.102).sub(vShape.z.mul(0.041))
          const xw = x.div(w), xw2 = x.div(w.mul(2.15))
          const core = TSL.exp(xw.mul(xw).negate())
          const halo = TSL.exp(xw2.mul(xw2).negate())
          const brk = TSL.clamp(TSL.float(0.91).add(gr.x.mul(4.68)).add(gr.y.mul(5.0)), 0.11, 1.93)
          const tail = TSL.float(1).sub(TSL.smoothstep(0.03, 1.0, TSL.abs(vSt.y.add(gr.x.mul(0.53)))))
          eScale.assign(core.mul(0.62).add(halo.mul(0.24)).mul(tail).mul(brk).mul(TSL.float(0.055).add(damp.mul(0.98))))
        })
      })
      return TSL.vec4(vEnergy.rgb.mul(vEnergy.w.mul(eScale)), TSL.min(0.95, shade))
    })()
    mat.uniforms = lighting.uniforms
  } else {
    mat=new T.ShaderMaterial({
      vertexShader,fragmentShader,uniforms:lighting.uniforms,
      blending:T.CustomBlending,blendEquation:T.AddEquation,
      blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,
      blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor,
      depthWrite:false,transparent:true,side:T.DoubleSide
    })
    mat.forceSinglePass=true
  }
  const mesh=new T.Mesh(geo,mat)
  mesh.frustumCulled=false
  mesh.name='Street light · contact, beams, rain reflections'
  mesh.visible=false
  group.add(mesh)
  let n=0
  function add(x,y,z,type,dx,dy,dz,command) {
    if (n>=capacity) return
    centres.setXYZW(n,x,y,z,type)
    axes.setXYZW(n,dx,dy,dz,command)
    n++
  }
  const lampCount=lamps.length-stops
  return (camera,quality,fleet,frustum,sphere,rows)=>{
    n=0
    const {x,y,z}=camera
    const limit=quality===2 ? 99:quality===1 ? 57:27
    for (let i=0;i<fleet.length;i++) {
      const batch=fleet[i], data=batch.instanceMatrix.array
      const length=i%3===2 ? .878 : i%3===1 ? 1.152 : .46
      const drive=batch.geometry.attributes.drive
      for (let j=0;j<batch.count*16;j+=16) {
        const a=data[j+12],b=data[j+13],c=data[j+14]
        if ((a-x)**2+(b-y)**2+(c-z)**2>limit*limit) continue
        const brake=drive?.array[j/4+1]??0
        const speed=drive?.array[j/4+2]??0
        add(a,b,c,length,data[j+8],data[j+9],data[j+10],brake ? -1:speed)
      }
    }
    if (quality>0) {
      const gone=fixtureDamage(rows)?.gone
      const {uRoadNight,uRoadTime}=lighting.uniforms
      for (let i=0;i<signals.length;i++) {
        const p=signals[i]
        const a=p.x+p.dz*p.offset, c=p.z-p.dx*p.offset
        if ((a-x)**2+(p.y-y)**2+(c-z)**2>limit*limit) continue
        if (gone?.has(TRANSIT_ID_BASE+stops+i)) continue
        sphere.center.set(a,p.y,c)
        if (!frustum.intersectsSphere(sphere)) continue
        const cycle=(uRoadTime.value+p.phase)%18
        const state=cycle<8.4?3:cycle<10?2:1
        const height=.887-state*.081
        add(a-p.dx*p.direction*.016,p.y+height,c-p.dz*p.direction*.016,-state,p.dx,0,p.dz,height)
      }
      if (uRoadNight.value>.01) for (let i=0;i<lamps.length;++i) {
        const lamp=lamps[i]
        const a=lamp[0], b=lamp[1], c=lamp[2]
        if ((a-x)**2+(b-y)**2+(c-z)**2>limit*limit) continue
        if (gone?.has(i<lampCount ? LAMP_ID_BASE+i : TRANSIT_ID_BASE+i-lampCount)) continue
        sphere.center.set(a,b,c)
        if (frustum.intersectsSphere(sphere)) add(a,b,c,0,0,0,0,0)
      }
    }
    const spray=quality===2 && lighting.uniforms.uRoadRain.value>.09
    const low=lighting.uniforms.uRoadNight.value>.05?18:6
    geo.setDrawRange(0,quality===0?low:spray?66:54)
    geo.instanceCount=n
    mesh.visible=n>0
    if (mesh.visible) {
      const count=n*4
      centres.clearUpdateRanges()
      centres.addUpdateRange(0,count)
      centres.needsUpdate=true
      axes.clearUpdateRanges()
      axes.addUpdateRange(0,count)
      axes.needsUpdate=true
    }
  }
}
