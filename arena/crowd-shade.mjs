import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'

// Project each shoe separately. The local contact gets softer during toe
// lift while the directional shadow follows the moving heel and shoulders.
export function shadows(group,capacity) {
  const g = new T.InstancedBufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute([-1,0,-1, 1,0,-1, 1,0,1, -1,0,1],3))
  g.setIndex([0,2,1,0,3,2])
  function field(name) {
    const data=new T.InstancedBufferAttribute(new Float32Array(capacity*4),4)
    data.setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,data)
    return data
  }
  const stands=field('baseSpot'), soles=field('pavement'), step=field('gait')
  const sunVector = {value:new T.Vector3()}
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let m
  if (rt) {
    const { TSL, WebGPU } = rt
    const uSunVec = TSL.uniform(sunVector.value)
    uSunVec.onUpdate(() => { uSunVec.value = sunVector.value; return uSunVec.value }, TSL.NodeUpdateType.OBJECT)
    const baseSpot = TSL.attribute('baseSpot', 'vec4')
    const pavement = TSL.attribute('pavement', 'vec4')
    const gait = TSL.attribute('gait', 'vec4')
    const coverSize = TSL.abs(baseSpot.w).sub(1.0)
    const light = TSL.select(baseSpot.w.lessThan(0.0), TSL.vec3(0.0), uSunVec)
    const apron = TSL.vec2(coverSize.mul(0.071).add(0.124))
    const localXZ = light.xy.mul(0.5).add(TSL.positionGeometry.xz.mul(TSL.abs(light.xy).mul(0.5).add(apron)))
    const vLocal = localXZ.toVarying('vCsLocal')
    const vContact = pavement.toVarying('vCsContact')
    const vFeet = gait.toVarying('vCsFeet')
    const vLight = light.toVarying('vCsLight')
    const vCover = coverSize.toVarying('vCsCover')
    const seg = (a, b, w) => {
      const ab = b.sub(a), p = vLocal.sub(a)
      const q = p.sub(ab.mul(TSL.clamp(TSL.dot(ab, p).div(TSL.max(1e-6, TSL.dot(ab, ab))), 0, 1)))
      return TSL.float(1).sub(TSL.smoothstep(1e-5, w.mul(w), TSL.dot(q, q)))
    }
    const shoe = (foot, onGround) => seg(foot.sub(vFeet.xy.mul(0.007)), foot.add(vFeet.xy.mul(0.021)), TSL.float(0.035).sub(onGround.mul(0.015))).mul(TSL.float(0.09).add(onGround.mul(0.54)))
    m = new WebGPU.MeshBasicNodeMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetUnits: -1, polygonOffsetFactor: -1, fog: false
    })
    m.positionNode = baseSpot.xyz.add(TSL.vec3(localXZ.x, 0.002, localXZ.y))
    m.colorNode = TSL.vec3(0.009, 0.012, 0.019)
    m.opacityNode = TSL.Fn(() => {
      const dark = TSL.max(shoe(vContact.xy, vFeet.z), shoe(vContact.zw, vFeet.w))
        .add(TSL.float(0.17).mul(TSL.float(1).sub(TSL.smoothstep(1e-4, 0.0091, TSL.dot(vLocal, vLocal))))).toVar()
      TSL.If(vLight.z.greaterThan(0.001), () => {
        const ray = vLight.xy
        const waist = ray.mul(0.54)
        const legs = TSL.max(seg(vContact.xy, waist, TSL.float(0.031)), seg(vContact.zw, waist, TSL.float(0.031)))
        const body = TSL.max(legs, seg(waist, ray.mul(0.84), TSL.float(0.057)))
        const head = TSL.max(body, seg(ray.mul(0.91), ray, TSL.float(0.035)))
        const d = vLocal.sub(ray)
        const cap = TSL.max(head, vCover.mul(TSL.float(1).sub(TSL.smoothstep(0.0049, 0.023, TSL.dot(d, d)))))
        dark.addAssign(cap.mul(0.39).mul(vLight.z))
      })
      return TSL.min(0.82, dark)
    })()
    m.userData.uniforms = { sunVector }
  } else {
    m = new T.ShaderMaterial({
      uniforms:{sunVector}, transparent:true, depthWrite:false, polygonOffset:true,
      polygonOffsetUnits:-1, polygonOffsetFactor:-1,
      vertexShader: /* glsl */`
        uniform vec3 sunVector;
        attribute vec4 baseSpot;
        attribute vec4 pavement;
        attribute vec4 gait;
        varying vec2 local;
        varying vec4 contact;
        varying vec4 feet;
        varying vec3 light;
        varying float coverSize;
        void main(){
          coverSize=abs(baseSpot.w)-1.;
          light=baseSpot.w<0. ? vec3(0.) : sunVector;
          vec2 apron=vec2(.124+.071*coverSize);
          local=.5*light.xy + position.xz*(.5*abs(light.xy)+apron);
          contact=pavement;
          feet=gait;
          vec3 point=baseSpot.xyz+vec3(local.x,.002,local.y);
          gl_Position=projectionMatrix * viewMatrix * vec4(point,1.);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec2 local;
        varying vec4 contact;
        varying vec4 feet;
        varying vec3 light;
        varying float coverSize;
        float shadow(vec2 a, vec2 b, float width) {
          vec2 ab=b-a, p=local-a;
          p-=ab*clamp(dot(ab,p)/max(.000001,dot(ab,ab)),0.,1.);
          return 1.-smoothstep(.00001,width*width,dot(p,p));
        }
        float shoe(vec2 foot, float onGround){
          float d=shadow(foot-.007*feet.xy,foot+.021*feet.xy,.035-.015*onGround);
          return d*(.09+.54*onGround);
        }
        void main(){
          float dark=max(shoe(contact.xy,feet.z),shoe(contact.zw,feet.w));
          dark+=.17*(1.-smoothstep(.0001,.0091,dot(local,local)));
          vec2 ray=light.xy;
          if(light.z>.001){
            vec2 waist=ray*.54;
            float legs=max(shadow(contact.xy,waist,.031),shadow(contact.zw,waist,.031));
            float body=max(legs,shadow(waist,ray*.84,.057));
            body=max(body,shadow(ray*.91,ray,.035));
            vec2 d=local-ray;
            body=max(body,coverSize*(1.-smoothstep(.0049,.023,dot(d,d))));
            dark+=.39*body*light.z;
          }
          gl_FragColor=vec4(.009,.012,.019,min(.82,dark));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    })
  }
  const mesh = new T.Mesh(g,m)
  mesh.frustumCulled = false
  mesh.raycast=()=>{}
  mesh.name = 'Walkers · pavement'
  group.add(mesh)
  let n = 0
  return {
    add(walker,open,d,i) {
      const p = walker.at
      const floor = p.y + .079 * walker.scale * .2
      const l=1-T.MathUtils.smoothstep(d[i+7]-floor,.002,.021)
      const r=1-T.MathUtils.smoothstep(d[i+43]-floor,.002,.021)
      step.setXYZW(n,p.fx,p.fz,l,r)
      stands.setXYZW(n,p.x,p.y,p.z,walker.shelter ? -1 : 1+open)
      soles.setXYZW(n,d[i+3]-p.x,d[i+11]-p.z,d[i+39]-p.x,d[i+47]-p.z)
      n++
    },
    flush(weather) {
      mesh.visible = n>0
      g.instanceCount=n
      if (!n) return
      const span=n*4
      uploadRange(stands,span)
      uploadRange(soles,span)
      uploadRange(step,span)
      const {sun,cloud,night}=weather
      const factor=-.31/Math.max(.36,sun.y)
      sunVector.value.set(factor*sun.x,factor*sun.z,(1-cloud)*(1-night))
      n=0
    }
  }
}
