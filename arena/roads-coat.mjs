import * as T from 'three'
import { saloon, coach } from './roads-detail.mjs'
import { shopLight } from './roads-lighting.mjs'

const surface=/* glsl */ `
  float kind=floor(vPanel.z+.5);
  float label=floor(vPanel.w+.5);
  vec2 st=vPanel.xy;
  float key=vDrive.w;
  float brake=vDrive.y;
  float wet=smoothstep(.42,.97,uRoadWet);
  float night=uRoadNight;
  float glass=step(abs(kind-2.),.1)+step(abs(kind-10.),.1);
  float alloy=step(abs(kind-3.),.1)+step(abs(kind-5.),.1);
  float enamel=step(abs(kind-1.),.1)+step(abs(kind-6.),.1);

  if (label>-.5 && uDecals) {
    if (label==0. && key>.65) label=5.;
    if (label==0. && key<.29) label=15.;
    if (label==1. && key>.63) label=13.;
    if (label==1. && key<.35) label=14.;
    vec2 uv=vec2(mix(.009,.991,st.x),1.-(label+.976-.952*st.y)*.0625);
    diffuseColor.rgb*=texture2D(uLivery,uv).rgb;
  }
  if (kind==5.) {
    vec2 hub=st-.5;
    float a=atan(hub.y,hub.x)+vDrive.x;
    float radius=length(hub);
    float vents=step(.135,radius)*step(radius,.384)*smoothstep(-.2,.18,cos(7.*a));
    diffuseColor.rgb*=1.-.89*vents*(1.-smoothstep(.018,.1,fwidth(radius)));
  }
  // Small differences in the paint and the tint of the windscreens keep a
  // row of vehicles from reflecting every window with the same intensity.
  diffuseColor.rgb*=.86+.24*key;
  diffuseColor.rgb*=1.-enamel*.21*wet;
`

const response=/* glsl */ `
  vec3 surfaceNormal=inverseTransformDirection(normal,viewMatrix);
  vec3 ray=normalize(vPaintWorld-cameraPosition);
  vec3 bounce=reflect(ray,surfaceNormal);
  float edge=1.-clamp(-dot(ray,surfaceNormal),0.,1.);
  float glint=pow(edge,3.);
  vec3 spill=vec3(0.);
  if (uRoadShops>.5) {
    vec3 nearShop=streetIrradiance(vPaintWorld.xz);
    vec3 reflection=streetIrradiance(vPaintWorld.xz+bounce.xz*(1.2+2.9*edge));
    spill=nearShop*.23+reflection*(.31+.77*glint);
  }
  float pitch=dot(bounce.xz,vec2(.87,.68));
  float gap=fract(pitch*7.+key*1.7);
  float slat=smoothstep(.02,.16,gap)*(1.-smoothstep(.27,.49,gap));
  float gloss=(.23+.77*glint)*(enamel*.44+glass*.78+alloy*.46);
  vec3 city=mix(vec3(.19,.28,.36),vec3(.016,.032,.056),night);
  vec3 strip=vec3(.48,.72,.9)*slat*smoothstep(-.18,.64,bounce.y);
  city+=strip*(.12+.27*night);
  totalEmissiveRadiance+=city*gloss;
  totalEmissiveRadiance+=spill*(.047+night*1.28)*(.113+gloss*.72+.117*glass+.145*wet);
  if (kind==10.) {
    float coachGlow=label==12.?.35:1.19+.37*sin(6.28*key);
    float strips=abs(fract(st.x*3.17+st.y*.42+bounce.x+key)-.5);
    float panel=smoothstep(.27,.42,strips);
    totalEmissiveRadiance+=spill*panel*(.07+.28*night);
    totalEmissiveRadiance+=diffuseColor.rgb*vec3(1.04,.827,.66)*night*coachGlow;
  }
  if (kind==8.) totalEmissiveRadiance+=diffuseColor.rgb*(.13+night*4.9);
  if (kind==9.) totalEmissiveRadiance+=diffuseColor.rgb*(.18+night*2.1+brake*2.7);
  if (kind==12.) totalEmissiveRadiance+=diffuseColor.rgb*(.78+night*1.4);
  if (kind==7.) totalEmissiveRadiance+=diffuseColor.rgb*(.05+night*.75);
  if (kind==11. || kind==14.) totalEmissiveRadiance+=diffuseColor.rgb*night*.062;
`

export function closeVehicle(type,lighting,atlas) {
  const geo=type===0?saloon():coach(type===2)
  const capacity=[44,14,6][type]
  const drive=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
  drive.setUsage(T.DynamicDrawUsage)
  geo.setAttribute('drive',drive)
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let mat
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uWet = uSync(lighting.uniforms.uRoadWet, 0)
    const uNight = uSync(lighting.uniforms.uRoadNight, 0)
    const uShops = uSync(lighting.uniforms.uRoadShops, 0)
    const uNeon = texSync(lighting.uniforms.uRoadNeon)
    const uRect = uSync(lighting.uniforms.uRoadRect, new T.Vector4(0, 0, 1, 1))
    const uLivery = texSync({ value: atlas })
    const uDecals = TSL.uniform(atlas ? 1 : 0)
    const finish = TSL.attribute('finish', 'vec2')
    const driveAttr = TSL.attribute('drive', 'vec4')
    const vPanel = TSL.vec4(TSL.uv(), finish).toVarying('vRcPanel')
    const vDrive = driveAttr.toVarying('vRcDrive')
    const vWorld = TSL.varyingProperty('vec3', 'vRcWorld')
    const vPaint = TSL.varyingProperty('vec3', 'vRcPaint')
    const isSaloon = type === 0
    mat = new WebGPU.MeshStandardNodeMaterial({ vertexColors: false, side: T.DoubleSide })
    const origDiffuse = mat.setupDiffuseColor
    if (typeof origDiffuse === 'function') {
      mat.setupDiffuseColor = function setupDiffuseColorNoAutoInstance(builder) {
        const obj = builder.object, saved = obj?.instanceColor
        if (saved) obj.instanceColor = null
        try { return origDiffuse.call(this, builder) } finally { if (saved) obj.instanceColor = saved }
      }
    }
    mat.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const p = TSL.positionGeometry.toVar()
      const baseC = TSL.vertexColor().rgb.toVar()
      const kind = finish.x
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        let ic = TSL.vec3(1, 1, 1)
        if (obj.instanceColor) {
          const _cst = obj.userData._wgInstColorStorage || (obj.userData._wgInstColorStorage = new WebGPU.StorageBufferAttribute(obj.instanceColor.array, 1))
          const cb = TSL.storage(_cst, 'float', Math.max(obj.instanceColor.count * 3, 3)).toReadOnly()
          const bi = TSL.instanceIndex.mul(3)
          ic = TSL.vec3(cb.element(bi), cb.element(bi.add(1)), cb.element(bi.add(2)))
        }
        const taxi = ic.r.greaterThan(0.40).and(ic.g.lessThan(0.075))
        TSL.If(kind.equal(1).or(kind.equal(6).and(taxi.not())), () => { baseC.mulAssign(ic) })
        TSL.If(taxi.not().and(kind.equal(7)), () => { p.y.assign(0.108) })
        if (isSaloon) {
          TSL.If(taxi.not().and(driveAttr.w.greaterThan(0.61)), () => {
            const cabin = TSL.smoothstep(0.18, 0.28, p.y)
            const rear = TSL.smoothstep(0.02, 0.25, p.z.negate())
            p.y.addAssign(cabin.mul(0.073))
            p.z.addAssign(cabin.mul(TSL.float(0.014).sub(rear.mul(0.153))))
          })
        }
        TSL.If(taxi.not().and(kind.equal(14)), () => { p.x.mulAssign(0.7) })
        vPaint.assign(baseC)
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const wp = TSL.modelWorldMatrix.mul(im).mul(TSL.vec4(p, 1)).xyz
        vWorld.assign(wp)
        return im.mul(TSL.vec4(p, 1)).xyz
      }
      vPaint.assign(baseC)
      vWorld.assign(p)
      return p
    })()
    const streetIrr = (pt) => {
      const uv = pt.sub(uRect.xy).div(uRect.zw)
      const border = TSL.min(uv, TSL.vec2(1).sub(uv))
      const edge = TSL.smoothstep(0.0, 0.006, TSL.min(border.x, border.y))
      return TSL.select(edge.mul(uShops).lessThan(0.001), TSL.vec3(0), uNeon.sample(uv).level(0).rgb.mul(edge))
    }
    const CoatOut = TSL.struct({ col: 'vec3', em: 'vec3', rgh: 'float', met: 'float' })
    const res = TSL.Fn(() => {
      const kind = TSL.floor(vPanel.z.add(0.5))
      const label = TSL.floor(vPanel.w.add(0.5)).toVar()
      const st = vPanel.xy
      const key = vDrive.w, brake = vDrive.y
      const fwRadius = TSL.fwidth(TSL.length(st.sub(0.5))).toVar()
      const wet = TSL.smoothstep(0.42, 0.97, uWet)
      const night = uNight
      const glass = TSL.step(TSL.abs(kind.sub(2)), 0.1).add(TSL.step(TSL.abs(kind.sub(10)), 0.1))
      const alloy = TSL.step(TSL.abs(kind.sub(3)), 0.1).add(TSL.step(TSL.abs(kind.sub(5)), 0.1))
      const enamel = TSL.step(TSL.abs(kind.sub(1)), 0.1).add(TSL.step(TSL.abs(kind.sub(6)), 0.1))
      const col = vPaint.toVar()
      TSL.If(label.greaterThan(-0.5).and(uDecals.greaterThan(0.5)), () => {
        TSL.If(label.equal(0).and(key.greaterThan(0.65)), () => { label.assign(5) })
        TSL.If(label.equal(0).and(key.lessThan(0.29)), () => { label.assign(15) })
        TSL.If(label.equal(1).and(key.greaterThan(0.63)), () => { label.assign(13) })
        TSL.If(label.equal(1).and(key.lessThan(0.35)), () => { label.assign(14) })
        const luv = TSL.vec2(TSL.mix(0.009, 0.991, st.x), TSL.float(1).sub(label.add(0.976).sub(st.y.mul(0.952)).mul(0.0625)))
        col.mulAssign(uLivery.sample(luv).level(0).rgb)
      })
      TSL.If(kind.equal(5), () => {
        const hub = st.sub(0.5)
        const a = TSL.atan(hub.y, hub.x).add(vDrive.x)
        const radius = TSL.length(hub)
        const vents = TSL.step(0.135, radius).mul(TSL.step(radius, 0.384)).mul(TSL.smoothstep(-0.2, 0.18, TSL.cos(a.mul(7))))
        col.mulAssign(TSL.float(1).sub(vents.mul(0.89).mul(TSL.float(1).sub(TSL.smoothstep(0.018, 0.1, fwRadius)))))
      })
      col.mulAssign(TSL.float(0.86).add(key.mul(0.24)).mul(TSL.float(1).sub(enamel.mul(wet).mul(0.21))))
      const nrm = TSL.normalize(TSL.normalWorld)
      const ray = TSL.normalize(vWorld.sub(TSL.cameraPosition))
      const bounce = TSL.reflect(ray, nrm)
      const edge = TSL.float(1).sub(TSL.clamp(TSL.dot(ray, nrm).negate(), 0, 1))
      const glint = TSL.pow(edge, 3.0)
      const spill = TSL.vec3(0).toVar()
      TSL.If(uShops.greaterThan(0.5), () => {
        spill.assign(streetIrr(vWorld.xz).mul(0.23).add(streetIrr(vWorld.xz.add(bounce.xz.mul(TSL.float(1.2).add(edge.mul(2.9))))).mul(TSL.float(0.31).add(glint.mul(0.77)))))
      })
      const gap = TSL.fract(TSL.dot(bounce.xz, TSL.vec2(0.87, 0.68)).mul(7).add(key.mul(1.7)))
      const slat = TSL.smoothstep(0.02, 0.16, gap).mul(TSL.float(1).sub(TSL.smoothstep(0.27, 0.49, gap)))
      const gloss = TSL.float(0.23).add(glint.mul(0.77)).mul(enamel.mul(0.44).add(glass.mul(0.78)).add(alloy.mul(0.46)))
      const city = TSL.mix(TSL.vec3(0.19, 0.28, 0.36), TSL.vec3(0.016, 0.032, 0.056), night)
        .add(TSL.vec3(0.48, 0.72, 0.9).mul(slat).mul(TSL.smoothstep(-0.18, 0.64, bounce.y)).mul(TSL.float(0.12).add(night.mul(0.27))))
      const em = city.mul(gloss).add(spill.mul(TSL.float(0.047).add(night.mul(1.09))).mul(TSL.float(0.113).add(gloss.mul(0.68)).add(glass.mul(0.117)).add(wet.mul(0.068)))).toVar()
      TSL.If(kind.equal(10), () => {
        const cg = TSL.select(label.equal(12), TSL.float(0.35), TSL.float(1.19).add(TSL.sin(key.mul(6.28)).mul(0.37)))
        const panel = TSL.smoothstep(0.27, 0.42, TSL.abs(TSL.fract(st.x.mul(3.17).add(st.y.mul(0.42)).add(bounce.x).add(key)).sub(0.5)))
        em.addAssign(spill.mul(panel).mul(TSL.float(0.07).add(night.mul(0.28))))
        em.addAssign(col.mul(TSL.vec3(1.04, 0.827, 0.66)).mul(night).mul(cg))
      })
      TSL.If(kind.equal(8), () => { em.addAssign(col.mul(TSL.float(0.13).add(night.mul(4.9)))) })
      TSL.If(kind.equal(9), () => { em.addAssign(col.mul(TSL.float(0.18).add(night.mul(2.1)).add(brake.mul(2.7)))) })
      TSL.If(kind.equal(12), () => { em.addAssign(col.mul(TSL.float(0.78).add(night.mul(1.4)))) })
      TSL.If(kind.equal(7), () => { em.addAssign(col.mul(TSL.float(0.05).add(night.mul(0.75)))) })
      TSL.If(kind.equal(11).or(kind.equal(14)), () => { em.addAssign(col.mul(night).mul(0.062)) })
      const rgh = TSL.clamp(TSL.float(0.74).sub(enamel.mul(0.40)).sub(glass.mul(0.52)).sub(alloy.mul(0.32)).sub(wet.mul(0.115)), 0.125, 0.9)
      const met = TSL.float(0.026).add(enamel.mul(0.35)).add(alloy.mul(0.59)).add(glass.mul(0.25))
      return CoatOut(col, em, rgh, met)
    })().toVar()
    mat.colorNode = res.get('col')
    mat.emissiveNode = res.get('em')
    mat.roughnessNode = res.get('rgh')
    mat.metalnessNode = res.get('met')
    mat.userData.uniforms = { ...lighting.uniforms, uLivery: { value: atlas }, uDecals: { value: !!atlas } }
  } else {
    mat=new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide})
    if (type===0) mat.defines={SALOON:1}
    mat.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,lighting.uniforms,{uLivery:{value:atlas},uDecals:{value:!!atlas}})
      const vary='varying vec4 vPanel,vDrive; varying vec3 vPaintWorld;\n'
      shader.vertexShader=vary+'attribute vec2 finish; attribute vec4 drive;\n'+shader.vertexShader
        .replace('#include <color_vertex>',`
          vColor=vec4(color,1.);
          float kind=finish.x;
          bool taxi=instanceColor.r>.40 && instanceColor.g<.075;
          if (kind==1. || (kind==6. && !taxi)) vColor.rgb*=instanceColor;
          vPanel=vec4(uv,finish);
          vDrive=drive;
        `)
        .replace('#include <begin_vertex>',`
          #include <begin_vertex>
          if (!taxi && kind==7.) transformed.y=.108;
          #ifdef SALOON
            // Raise the D pillar and extend the roof behind the rear axle for
            // taller estate cars. Wheel centres and bumper lengths stay fixed.
            if (!taxi && drive.w>.61) {
              float cabin=smoothstep(.18,.28,transformed.y);
              float rear=smoothstep(.02,.25,-transformed.z);
              transformed.y+=cabin*.073;
              transformed.z+=cabin*(.014-.153*rear);
            }
          #endif
          if (!taxi && kind==14.) transformed.x*=.7;
          vPaintWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz;
        `)
      shader.fragmentShader=vary+`
        uniform float uRoadWet,uRoadNight;
        uniform sampler2D uLivery;
        uniform bool uDecals;
        ${shopLight}
      `+shader.fragmentShader
        .replace('#include <map_fragment>',surface)
        .replace('#include <roughnessmap_fragment>',`
          float roughnessFactor=clamp(.74-.40*enamel-.52*glass-.32*alloy-.115*wet,.125,.9);
        `)
        .replace('#include <metalnessmap_fragment>',`
          float metalnessFactor=.026+.35*enamel+.59*alloy+.25*glass;
        `)
        .replace('#include <emissivemap_fragment>',response)
    }
  }
  const batch=new T.InstancedMesh(geo,mat,capacity)
  batch.name=['Street detail · saloons','Street detail · buses','Street detail · trams'][type]
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  batch.setColorAt(0,new T.Color())
  batch.instanceColor.setUsage(T.DynamicDrawUsage)
  batch.receiveShadow=true
  batch.userData.noReflection=true
  batch.frustumCulled=false
  batch.count=0
  batch.visible=false
  return batch
}
