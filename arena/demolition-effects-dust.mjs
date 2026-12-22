import * as T from 'three'
import { clamp,seed } from './fx-shapes.mjs'
import { waveHeight } from './water-height.mjs'
import { impactShader } from './demolition-effects-foam.mjs'
import { batch } from './demolition-effects-mesh.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

// A small repeating field supplies independent turbulent scales. The rolling
// flows stay in lobe coordinates, so there is no swimming across the skyline.
function turbulence(){
  const data=new Uint8Array(128*128)
  for(let i=0;i<data.length;i++)data[i]=seed(173+i)*256
  const map=new T.DataTexture(data,128,128,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.magFilter=map.minFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

const vertexShader=`
  attribute vec4 center,extent,phase;
  varying vec2 point;
  varying vec4 layer;
  varying vec3 incident;
  varying float density;
  uniform vec3 sun;
  void main(){
    point=position.xy;
    layer=phase;
    incident=mat3(viewMatrix)*sun;
    vec4 eye=viewMatrix*vec4(center.xyz,1.);
    if(phase.x< -2.5){
      // Vertical, camera-facing spray with its base fixed on the water.
      eye=viewMatrix*vec4(center.xyz+vec3(0.,(point.y+1.)*extent.y,0.),1.);
      eye.x+=point.x*extent.x;
    }else if(phase.x<0.){
      vec2 offset=point*extent.xy;
      if(phase.x> -1.5)offset=mat2(phase.y,phase.z,-phase.z,phase.y)*offset;
      eye=viewMatrix*vec4(center.xyz+vec3(offset.x,0.,offset.y),1.);
    }else{
      eye.xy+=point*extent.xy;
      // Pull the core toward the eye very slightly on large bursts.
      eye.z+=extent.z;
    }
    density=center.w;
    gl_Position=projectionMatrix*eye;
  }
`

const fragmentShader=`
  varying vec2 point;
  varying vec4 layer;
  varying vec3 incident;
  varying float density;
  uniform sampler2D field;
  uniform vec4 climate;
  float noise(vec2 uv){return texture2D(field,uv).r;}
  ${impactShader}
  void main(){
    if(layer.x< -1.5){
      vec4 water=layer.x< -2.5
        ? crown(point,layer.y,layer.z,climate.x,climate.y)
        : wash(point,layer.y,layer.z,climate.x,climate.y);
      gl_FragColor=vec4(water.rgb,water.a*density);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }
    float r2=dot(point,point);
    if(layer.x<0.){
      r2=mix(r2,max(point.x*point.x,point.y*point.y),.73);
      if(r2>1.)discard;
      gl_FragColor=vec4(.011,.009,.008,density*(1.-r2)*(1.-r2));
      return;
    }
    if(r2>1.)discard;
    float t=layer.x,seed=layer.y;
    vec2 uv=point*.018+vec2(seed,fract(27.*seed));
    vec2 push=vec2(.0042*seed,.012)*t;
    vec2 curl=vec2(noise(uv-push),noise(uv.yx+push))-.5;
    uv+=curl*.012-push;
    float a=noise(uv*1.81);
    float b=noise(uv*4.33+push);
    float c=noise(uv*9.17+2.*push);
    float d=noise(uv*19.8+push);
    float f=a*.49+b*.28+c*.15+d*.08;
    float depth=1.-r2+(f-.5)*1.42;
    float alpha=smoothstep(.07,.72,depth)*(1.-smoothstep(.67,.99,r2))
      *density*clamp(1.07+f*1.6-t*1.21,.0,1.);
    vec3 normal=normalize(vec3(point+curl*.38,sqrt(max(.001,depth))));
    float key=clamp(.51+.57*dot(normal,incident)+.38*(a-.5),0.,1.);
    float rim=pow(1.-normal.z,2.)*(.8+.6*f);
    float shade=smoothstep(-1.,.9,point.y-.42*(1.-f));
    vec3 fill=mix(vec3(.085,.076,.069),vec3(.31,.28,.24),shade);
    vec3 light=climate.x*fill+climate.y*(key*.34+rim*.36)*vec3(.97,.84,.69);
    light*=mix(.68,1.38,f)*layer.w;
    // Short-lived secondary illumination dies long before the dust disperses.
    light+=vec3(2.35,.72,.14)*layer.z*(.72+f);
    gl_FragColor=vec4(light,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeDustNodeMaterial(rt, shared, fieldTex) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Discard, vec2, vec3, vec4, float, mat2, mat3,
    abs, clamp, cos, dot, fract, length, max, mix, normalize, pow, sin, smoothstep, sqrt,
    attribute, cameraViewMatrix, cameraProjectionMatrix, positionGeometry,
    texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder?.value ?? fb)
    n.onRenderUpdate(() => (holder?.value !== undefined && holder?.value !== null ? holder.value : fb))
    return n
  }
  const sun = bindU(shared.sun, new T.Vector3(0, 1, 0))
  const climate = bindU(shared.climate, new T.Vector4(1, 1, 0, 0))
  const field = texture(fieldTex)
  // Explicit LOD 0 makes turbulence lookups legal inside fragment-varying If branches on Apple WebKit WGSL.
  const noise = uv => field.sample(uv).level(0).r
  const foamNoise = p => noise(p.mul(0.028))

  const vPoint = varyingProperty('vec2', 'vDustPoint')
  const vLayer = varyingProperty('vec4', 'vDustLayer')
  const vIncident = varyingProperty('vec3', 'vDustIncident')
  const vDensity = varyingProperty('float', 'vDustDensity')

  const crown = tslLocalFn(TSL, ({ p, t, sd, skyLight, sunLight }) => {
    const h = p.y.mul(0.5).add(0.5)
    const s = vec2(sd.mul(13.7), fract(sd.mul(7.31)).mul(19.3))
    const ax = p.x.add(sd.sub(0.5).mul(0.14).mul(h))
    const ray = ax.div(h.add(0.28))
    const om = float(1.0).sub(t)
    const rise = float(1.0).sub(om.mul(om))
    const arc = max(0.0, t.mul(float(3.1).sub(t.mul(2.6))))
    const grav = t.mul(1.35).sub(t.mul(t).mul(0.95))
    const n1 = foamNoise(vec2(ray.mul(2.4).add(s.x), h.mul(1.6).sub(grav.mul(1.4)).add(s.y)))
    const n2 = foamNoise(vec2(ray.mul(6.2).sub(s.y), h.mul(3.8).sub(grav.mul(2.5)).add(s.x)))
    const n3 = foamNoise(vec2(p.x.mul(7.5).add(s.x), h.sub(grav.mul(0.85)).mul(7.5).add(s.y)))
    const spread = float(0.24).add(rise.mul(0.62))
    const wingW = spread.mul(float(0.38).add(h.mul(0.72))).mul(float(0.68).add(n1.mul(0.65)))
    const xMask = float(1.0).sub(smoothstep(wingW.sub(0.14), wingW.add(0.06), abs(ax)))
    const crest = arc.mul(float(0.62).add(n1.mul(0.36)).add(n2.mul(0.18))).mul(float(1.0).sub(ax.mul(ax).mul(0.38)))
    const yMask = smoothstep(0.0, 0.06, h).mul(float(1.0).sub(smoothstep(crest.sub(0.12), crest.add(0.04), h)))
    const cut = float(0.28).add(t.mul(0.34))
    const streaks = smoothstep(cut, cut.add(0.24), n1.mul(0.52).add(n2.mul(0.48))).mul(xMask).mul(yMask)
    const wings = streaks.mul(float(0.55).add(smoothstep(0.12, 0.52, abs(ray)).mul(float(1.0).sub(smoothstep(0.08, 0.45, t))).mul(0.9)))
    const beadZone = xMask.mul(smoothstep(0.12, 0.45, h)).mul(float(1.0).sub(smoothstep(crest.sub(0.02), crest.add(0.16), h)))
    const beads = smoothstep(0.64, 0.74, n3.mul(float(0.65).add(n2.mul(0.35)))).mul(beadZone).mul(float(1.0).sub(smoothstep(0.65, 0.98, t)))
    const mistEnv = float(1.0).sub(smoothstep(0.15, spread.add(0.28), abs(ax))).mul(smoothstep(0.0, 0.12, h)).mul(float(1.0).sub(smoothstep(crest.mul(0.65), crest.add(0.24), h)))
    const mist = mistEnv.mul(float(0.28).add(n1.mul(0.42))).mul(smoothstep(0.08, 0.32, t)).mul(float(1.0).sub(smoothstep(0.42, 1.0, t)))
    const edge = float(1.0).sub(smoothstep(0.84, 1.0, abs(p.x))).mul(float(1.0).sub(smoothstep(0.86, 1.0, h))).mul(smoothstep(0.0, 0.05, h))
    const fade = smoothstep(0.0, 0.12, t).mul(float(1.0).sub(smoothstep(0.68, 1.0, t)))
    const alpha = clamp(wings.mul(0.92).add(beads.mul(0.85)).add(mist.mul(0.42)).mul(fade).mul(edge), 0.0, 1.0)
    const foam = mix(vec3(0.24, 0.44, 0.42), vec3(0.76, 0.88, 0.84), smoothstep(0.05, 0.65, h))
    const backLit = float(0.35).add(smoothstep(0.25, 0.85, h).mul(0.65)).mul(float(0.45).add(float(1.0).sub(streaks.mul(0.5)).mul(0.55)))
    const glint = smoothstep(0.72, 0.78, n3.mul(0.65).add(n2.mul(0.35))).mul(beads.add(wings.mul(0.6))).mul(sunLight)
    const rgb = foam.mul(skyLight.mul(0.58).add(sunLight.mul(backLit).mul(0.48))).add(vec3(0.95, 0.98, 0.92).mul(glint).mul(1.15))
    return vec4(rgb, alpha)
  }, {
    name: 'dustCrown',
    type: 'vec4',
    inputs: [
      { name: 'p', type: 'vec2' }, { name: 't', type: 'float' }, { name: 'sd', type: 'float' },
      { name: 'skyLight', type: 'float' }, { name: 'sunLight', type: 'float' }
    ]
  })
  const wash = tslLocalFn(TSL, ({ p, t, sd, skyLight, sunLight }) => {
    const r = length(p)
    const s = vec2(sd.mul(17.3), fract(sd.mul(9.17)).mul(23.1))
    const dir = p.div(r.add(0.04))
    const n1 = foamNoise(p.mul(3.1).add(s))
    const n2 = foamNoise(dir.mul(2.2).add(p.mul(3.8)).sub(dir.mul(t.mul(1.6))).add(s.yx))
    const n3 = foamNoise(p.mul(11.5).sub(dir.mul(t.mul(2.4))).add(s))
    const om = float(1.0).sub(t)
    const expand = float(0.12).add(float(1.0).sub(om.mul(om)).mul(0.78))
    const rw = r.add(n1.sub(0.5).mul(0.11)).add(n2.sub(0.5).mul(0.045))
    const w1 = float(0.035).add(t.mul(0.045))
    const ring1 = float(1.0).sub(smoothstep(0.0, w1, abs(rw.sub(expand)))).mul(smoothstep(0.32, 0.62, n2.mul(0.7).add(n3.mul(0.3))))
    const ring2 = float(1.0).sub(smoothstep(0.0, w1.mul(1.15), abs(rw.sub(expand.mul(0.64))))).mul(smoothstep(0.42, 0.72, n1.mul(0.55).add(n2.mul(0.45)))).mul(0.58).mul(smoothstep(0.12, 0.38, t))
    const tBand = smoothstep(expand.sub(0.24).sub(t.mul(0.10)), expand.sub(0.07), rw).mul(float(1.0).sub(smoothstep(expand.sub(0.03), expand.add(0.02), rw)))
    const trough = tBand.mul(float(0.45).add(n1.mul(0.55))).mul(float(1.0).sub(smoothstep(0.35, 0.96, t)))
    const rings = clamp(ring1.add(ring2), 0.0, 1.0)
    const glint = smoothstep(0.70, 0.77, n3.mul(0.68).add(n2.mul(0.32))).mul(rings).mul(sunLight)
    const edge = float(1.0).sub(smoothstep(0.80, 0.98, r))
    const life = smoothstep(0.0, 0.08, t).mul(float(1.0).sub(smoothstep(0.62, 1.0, t)))
    const troughCol = vec3(0.016, 0.042, 0.052).mul(skyLight)
    const ringCol = vec3(0.56, 0.72, 0.70).mul(skyLight).add(vec3(0.34, 0.36, 0.32).mul(sunLight))
    const rgb = mix(troughCol, ringCol, rings.div(rings.add(trough.mul(0.75)).add(0.001))).add(vec3(1.0, 0.98, 0.90).mul(glint).mul(1.25))
    const alpha = clamp(rings.mul(0.82).add(trough.mul(0.52)).mul(life).mul(edge), 0.0, 1.0)
    return vec4(rgb, alpha)
  }, {
    name: 'dustWash',
    type: 'vec4',
    inputs: [
      { name: 'p', type: 'vec2' }, { name: 't', type: 'float' }, { name: 'sd', type: 'float' },
      { name: 'skyLight', type: 'float' }, { name: 'sunLight', type: 'float' }
    ]
  })

  const material = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, fog: false,
  })
  material.vertexNode = Fn(() => {
    const center = attribute('center', 'vec4')
    const extent = attribute('extent', 'vec4')
    const phase = attribute('phase', 'vec4')
    const pt = positionGeometry.xy
    vPoint.assign(pt)
    vLayer.assign(phase)
    const vm3 = mat3(cameraViewMatrix[0].xyz, cameraViewMatrix[1].xyz, cameraViewMatrix[2].xyz)
    vIncident.assign(vm3.mul(sun))
    vDensity.assign(center.w)
    const eye = cameraViewMatrix.mul(vec4(center.xyz, 1.0)).toVar()
    If(phase.x.lessThan(-2.5), () => {
      const e = cameraViewMatrix.mul(vec4(center.xyz.add(vec3(0.0, pt.y.add(1.0).mul(extent.y), 0.0)), 1.0))
      eye.assign(vec4(e.x.add(pt.x.mul(extent.x)), e.y, e.z, e.w))
    }).ElseIf(phase.x.lessThan(0.0), () => {
      const off = pt.mul(extent.xy).toVar()
      If(phase.x.greaterThan(-1.5), () => {
        off.assign(mat2(phase.y, phase.z, phase.z.negate(), phase.y).mul(off))
      })
      eye.assign(cameraViewMatrix.mul(vec4(center.xyz.add(vec3(off.x, 0.0, off.y)), 1.0)))
    }).Else(() => {
      eye.assign(vec4(eye.xy.add(pt.mul(extent.xy)), eye.z.add(extent.z), eye.w))
    })
    return cameraProjectionMatrix.mul(eye)
  })()
  const evalDust = tslLocalFn(TSL, ({ pt, layer, incident, density }) => {
    const res = vec4(0.0).toVar()
    If(layer.x.lessThan(-1.5), () => {
      const w = vec4(0.0).toVar()
      If(layer.x.lessThan(-2.5), () => {
        w.assign(crown(pt, layer.y, layer.z, climate.x, climate.y))
      }).Else(() => {
        w.assign(wash(pt, layer.y, layer.z, climate.x, climate.y))
      })
      res.assign(vec4(w.rgb, w.a.mul(density)))
    }).Else(() => {
      const r2 = dot(pt, pt).toVar()
      If(layer.x.lessThan(0.0), () => {
        r2.assign(mix(r2, max(pt.x.mul(pt.x), pt.y.mul(pt.y)), 0.73))
        If(r2.greaterThan(1.0), () => { Discard() })
        const om = float(1.0).sub(r2)
        res.assign(vec4(0.011, 0.009, 0.008, density.mul(om).mul(om)))
      }).Else(() => {
        If(r2.greaterThan(1.0), () => { Discard() })
        const t = layer.x
        const sd = layer.y
        const baseUv = pt.mul(0.018).add(vec2(sd, fract(sd.mul(27.0))))
        const push = vec2(sd.mul(0.0042), 0.012).mul(t)
        const curl = vec2(noise(baseUv.sub(push)), noise(baseUv.yx.add(push))).sub(0.5)
        const uv = baseUv.add(curl.mul(0.012)).sub(push)
        const a = noise(uv.mul(1.81))
        const b = noise(uv.mul(4.33).add(push))
        const c = noise(uv.mul(9.17).add(push.mul(2.0)))
        const d = noise(uv.mul(19.8).add(push))
        const f = a.mul(0.49).add(b.mul(0.28)).add(c.mul(0.15)).add(d.mul(0.08))
        const depth = float(1.0).sub(r2).add(f.sub(0.5).mul(1.42))
        const alpha = smoothstep(0.07, 0.72, depth).mul(float(1.0).sub(smoothstep(0.67, 0.99, r2)))
          .mul(density).mul(clamp(float(1.07).add(f.mul(1.6)).sub(t.mul(1.21)), 0.0, 1.0))
        const n = normalize(vec3(pt.add(curl.mul(0.38)), sqrt(max(0.001, depth))))
        const key = clamp(float(0.51).add(dot(n, incident).mul(0.57)).add(a.sub(0.5).mul(0.38)), 0.0, 1.0)
        const rim = pow(float(1.0).sub(n.z), 2.0).mul(float(0.8).add(f.mul(0.6)))
        const shade = smoothstep(-1.0, 0.9, pt.y.sub(float(1.0).sub(f).mul(0.42)))
        const fill = mix(vec3(0.085, 0.076, 0.069), vec3(0.31, 0.28, 0.24), shade)
        const light = climate.x.mul(fill).add(climate.y.mul(key.mul(0.34).add(rim.mul(0.36))).mul(vec3(0.97, 0.84, 0.69)))
          .mul(mix(0.68, 1.38, f)).mul(layer.w)
          .add(vec3(2.35, 0.72, 0.14).mul(layer.z).mul(float(0.72).add(f)))
        res.assign(vec4(light, alpha))
      })
    })
    return res
  }, {
    name: 'dustEval',
    type: 'vec4',
    inputs: [
      { name: 'pt', type: 'vec2' }, { name: 'layer', type: 'vec4' },
      { name: 'incident', type: 'vec3' }, { name: 'density', type: 'float' }
    ]
  })
  const out = evalDust(vPoint, vLayer, vIncident, vDensity).toVar()
  material.colorNode = out.rgb
  material.opacityNode = out.a
  material.userData.tslUniforms = { ...shared, field: { value: fieldTex } }
  return material
}

const cap=100,shadows=40
export function dustClouds(scene,shared){
  const shape=new T.InstancedBufferGeometry()
  shape.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  shape.setIndex([0,1,2,2,1,3])
  shape.instanceCount=0
  const field=turbulence()
  const rt=tslRt()
  const material=rt
    ? makeDustNodeMaterial(rt,shared,field)
    : new T.ShaderMaterial({
        uniforms:{...shared,field:{value:field}},vertexShader,fragmentShader,
        transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true
      })
  const group=batch(scene,'Masonry dust',shape,material,cap+shadows,['center','extent','phase'])
  group.mesh.renderOrder=31
  group.mesh.userData.noReflection=true
  const pool=Array.from({length:cap},()=>({life:0,age:0}))
  let cursor=0,count=0
  function puff(key,x,y,z,dx,dy,dz,radius,life,alpha,delay,heat,flat=1,mode=0){
    const b=pool[cursor]
    cursor=(cursor+1)%cap
    b.mode=mode
    b.age=-delay
    b.life=life
    b.key=seed(key+5)
    b.light=.67+.44*seed(key+42)
    b.x=x;b.y=y;b.z=z
    b.dx=dx;b.dy=dy;b.dz=dz
    b.radius=radius
    b.flat=flat
    b.alpha=alpha
    b.heat=heat
  }
  function splash(key,x,y,z,r,alpha,quality){
    const life=.39+.095*Math.min(5,r)
    if(quality)puff(key,x,y,z,0,0,0,1.56*r,life*1.69,.61*alpha,0,0,1,-2)
    puff(key,x,y,z,0,0,0,1.21*r,life,.87*alpha,0,0,.57,-3)
  }
  function write(x,y,z,alpha,w,h,offset,t,key,heat,light){
    const data=group.data
    let i=count++*12
    data[i++]=x;data[i++]=y;data[i++]=z;data[i++]=alpha
    data[i++]=w;data[i++]=h;data[i++]=offset;data[i++]=0
    data[i++]=t;data[i++]=key;data[i++]=heat;data[i++]=light
  }
  function shadow(b,fade){
    const h=b.p.y-b.floor
    if(count>=shadows||h>=3||h<0||b.floor< -2.5)return
    // Project the panel footprint instead of leaving a circular shadow
    // under the empty air on either side of an upright sheet.
    const {x,y,z,w}=b.rotation
    const dx=1-2*(y*y+z*z),dz=2*(z*x-y*w)
    const span=Math.sqrt(dx*dx+dz*dz)
    const c=span>.001?dx/span:1,s=span>.001?dz/span:0
    const vx=2*(x*y-z*w),vz=2*(y*z+x*w)
    const blur=.19+b.size.z*.46+.19*h
    const width=blur+.7*(b.size.x*span+b.size.y*Math.abs(vx*c+vz*s))
    const depth=blur+.7*b.size.y*Math.abs(vz*c-vx*s)
    write(b.p.x,b.floor+.028,b.p.z,.44*fade*(1-h/3),width,depth,0,-1,c,s,0)
  }
  function update(dt,camera,inside,weather,reduced,quality,clock){
    const windX=weather?.windX??2,windZ=weather?.windZ??-1
    const opacity=(reduced?.38:1)*(1-.38*(weather?.rain??0))
    // Budget projected coverage separately from instance count. Several
    // close impacts should not cost dozens of fullscreen smoke passes.
    let budget=(inside?.68:1)*(reduced?.71:quality===2?4.4:quality===1?2.8:1.6)
    const lens=camera.projectionMatrix.elements[5]**2/camera.aspect
    for(let i=0;i<cap;i++){
      const b=pool[(cursor+cap-i-1)%cap]
      if(b.age>=b.life)continue
      const a=b.age+=dt
      if(a<=0||a>=b.life||budget<.004)continue
      const t=a/b.life
      if(b.mode){
        const eye=camera.position,r=b.radius
        const d=Math.hypot(b.x-eye.x,b.y-eye.y,b.z-eye.z)
        const fade=clamp((d-r-(inside?3:1))/(r+1))
        if(fade<.01)continue
        const cost=lens*b.flat*(r/d)**2
        const gain=clamp(budget/cost)
        const y=Number.isFinite(weather?.windX+weather?.windZ+weather?.rain)
          ?waveHeight(b.x,b.z,clock,weather):b.y
        const size=r*Math.sqrt(gain)
        write(b.x,y+.036,b.z,fade*b.alpha*gain,size,size*b.flat,0,b.mode,t,b.key,0)
        budget-=cost
        continue
      }
      const growth=.12+.51*(1-Math.exp(-a*6.2))+.37*t
      const r=b.radius*growth
      const blow=1-Math.exp(-a*3.4)
      const breeze=.14*a*blow
      const x=b.x+b.dx*blow+breeze*windX
      const z=b.z+b.dz*blow+breeze*windZ
      const y=b.y+b.dy*blow+.44*a
      const eye=camera.position
      const distance=Math.hypot(x-eye.x,y-eye.y,z-eye.z)
      const near=clamp((distance-r-(inside?3:1.5))/(r+2.1))
      const alpha=opacity*near*b.alpha*clamp(a*23)*clamp((.99-t)*1.34)**1.4
      if(alpha<.009)continue
      const cost=lens*1.17*b.flat*(r/distance)**2
      const gain=clamp(budget/cost)
      const size=r*Math.sqrt(gain)
      write(x,y,z,alpha*gain,size*1.17,size*b.flat,.09*r,t,b.key,b.heat*Math.exp(-a*14),b.light)
      budget-=cost
    }
    group.upload(count)
    count=0
  }
  function clear(){
    for(const b of pool)b.life=b.age=0
    cursor=count=0
    group.upload(0)
  }
  function dispose(){
    field.dispose()
    material.dispose()
    group.dispose()
  }
  return {clear,update,puff,shadow,splash,dispose}
}
