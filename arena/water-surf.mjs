import {
  BufferGeometry, DataTexture, DynamicDrawUsage, Float32BufferAttribute,
  InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBuffer,
  InterleavedBufferAttribute, LinearFilter, Mesh, Points, ShaderMaterial, Vector2,
} from 'three'
import {waveGLSL} from './water-height.mjs'
import {seaWalls} from './water-textures.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

const SURF_SPECTRUM = [
  [8.62, 0.36, 0.079, 0.13], [6.34, 3.94, 0.061, 3.52],
  [5.37, 2.12, 0.051, 4.32], [4.53, 5.44, 0.046, 1.72],
  [3.75, 1.08, 0.033, 5.86], [2.83, 2.89, 0.028, 2.51],
  [2.13, 4.81, 0.021, 0.65], [1.67, 6.14, 0.014, 3.95],
].map(([len, theta, amp, phase]) => {
  const k = 2 * Math.PI / len
  return { dx: Math.cos(theta), dz: Math.sin(theta), k, amp, phase, omega: Math.sqrt(9.81 / 5 * k) }
})

function bindUniform(TSL, holder, fallback = 0) {
  if (!holder) return TSL.uniform(fallback)
  if (holder.isUniformNode) return holder
  const node = TSL.uniform(holder.value ?? fallback)
  node.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fallback))
  return node
}

// Static shore stations keep spray coherent as the camera passes. One sample
// per half metre, packed in a single buffer. All rings face seaward on the
// left, including the four edges of the central platform.
function stations() {
  const buckets = new Map(), budgets = new Map()
  const offsets = []
  const key = (x,z) => Math.floor(x/32) + 64*Math.floor(z/32)
  for(let row=-2; row<=2; row++) for(let col=-2; col<=2; col++) offsets.push(col+64*row)
  let seed = 1977
  const random = () => ((seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296)
  for (const ring of seaWalls) {
    for (let i=0,j=ring.length-2; i<ring.length; j=i,i+=2) {
      const x=ring[j]*.1,z=ring[j+1]*.1
      const dx=ring[i]*.1-x,dz=ring[i+1]*.1-z
      const length=Math.hypot(dx,dz)
      const count=Math.ceil(length*10)
      for (let k=0; k<count; k++) {
        const t=(k+random())/count, u=x+t*dx, v=z+t*dz
        if (Math.abs(u)>670 || Math.abs(v)>540) continue
        const cell=key(u,v)
        let bucket=buckets.get(cell)
        if (!bucket) buckets.set(cell,bucket=[])
        bucket.push(u,random(),v,-dz/length,dx/length,random())
      }
    }
  }
  // Only upload a neighbourhood of shoreline when crossing a 32-unit cell.
  // Allocate to the exact busiest neighbourhood so a fast dash never resizes.
  for (const [cell,data] of buckets) {
    buckets.set(cell,new Float32Array(data))
    for (const i of offsets) budgets.set(cell+i,(budgets.get(cell+i)??0)+data.length)
  }
  const geometry=new BufferGeometry()
  const buffer=new InterleavedBuffer(new Float32Array(Math.max(...budgets.values())),6)
  buffer.setUsage(DynamicDrawUsage)
  geometry.setAttribute('position',new InterleavedBufferAttribute(buffer,3,0))
  geometry.setAttribute('wall',new InterleavedBufferAttribute(buffer,3,3))
  geometry.setDrawRange(0,0)
  let centre
  function select(position) {
    const next=key(position.x,position.z)
    if (next===centre) return geometry.drawRange.count>0
    centre=next
    let length=0
    for (const i of offsets) {
      const data=buckets.get(centre+i)
      if (!data) continue
      buffer.array.set(data,length)
      length+=data.length
    }
    geometry.setDrawRange(0,length/6)
    if (length) {
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,length)
      buffer.needsUpdate=true
    }
    return length>0
  }
  return {geometry,select}
}

const vertexShader=`
${waveGLSL}
uniform float uTime, uRain, screenHeight;
uniform vec2 uWind;
attribute vec3 wall;
varying vec3 plume;
void main() {
  gl_Position=vec4(2.,2.,2.,1.);
  gl_PointSize=1.;
  float range=distance(position.xz,cameraPosition.xz);
  if (range>=64.) return;

  // Test the incident wave at launch time. Spray does not rise from troughs.
  float age=mod(uTime + position.y*2.,1.12+.71*wall.z);
  if (age>1.24) return;
  vec2 origin=position.xz+wall.xy*.088;
  vec4 wave=harbourWave(origin,uTime-age,uWind,uRain);
  float energy=smoothstep(.016,.155,wave.x+3.+wave.w*.33);
  float fetch=clamp(.78-.042*dot(wall.xy,uWind),.4,1.);
  float launch=energy*fetch*(.49+.87*wall.z+.28*uRain);
  if (launch<.145) return;

  // Water is five metres per world unit. Gravity acts vertically, spray loses
  // normal velocity to drag and gains lateral drift from the surrounding air.
  float speed= (1.-exp(-3.1*age))/3.1;
  vec2 p=origin+wall.xy*((.24+.67*position.y)*speed) + uWind*(age-speed)*.082;
  float h=mix(-3.,wave.x,harbourFade(origin-cameraPosition.xz))+age*(launch-.981*age);
  vec4 v=viewMatrix*vec4(p.x,h,p.y,1.);
  if (v.z>-.12 || h< -3.17) return;
  float mist=step(.54,wall.z);
  float radius=mix(.022,.113,mist)*(.74+position.y*.74)*(.49+.63*energy+age*.92);
  gl_PointSize=clamp(screenHeight*projectionMatrix[1][1]*radius/-v.z,1.,84.);
  float opacity=energy*smoothstep(.02,.18,age)*(1.-smoothstep(.24,1.2,age));
  plume=vec3(opacity*(1.-smoothstep(33.,64.,range)),mist,position.y);
  gl_Position=projectionMatrix*v;
}
`

const fragmentShader=`
uniform sampler2D uBubbles;
uniform float uCloud, uNight, uFlash;
varying vec3 plume;
void main() {
  vec2 q=gl_PointCoord-.5;
  vec3 noise=texture2D(uBubbles,q*.49+plume.z).rgb;
  float core=1.-smoothstep(.01,.25,dot(q,q)+plume.y*.10*(noise.g-.5));
  float mist=smoothstep(.21,.87,noise.x*.34+noise.y*.38+noise.z*.44);
  float alpha=core*plume.x*mix(.88,mist*.63,plume.y);
  vec3 tint=mix(vec3(.91,.95,.97),vec3(.59,.76,.86),plume.y);
  gl_FragColor=vec4(tint*max(.09,.96-.56*uCloud-.72*uNight+uFlash),alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`

function makeSurfNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Discard, vec2, vec3, vec4, float,
    clamp, distance, dot, exp, max, min, mix, mod, sin, smoothstep, step,
    attribute, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    positionGeometry, texture, varyingProperty,
  } = TSL
  const uTime = bindUniform(TSL, uniforms.uTime, 0)
  const uRain = bindUniform(TSL, uniforms.uRain, 0)
  const uCloud = bindUniform(TSL, uniforms.uCloud, 0)
  const uNight = bindUniform(TSL, uniforms.uNight, 0)
  const uFlash = bindUniform(TSL, uniforms.uFlash, 0)
  const screenHeight = bindUniform(TSL, uniforms.screenHeight, 720)
  const uWind = bindUniform(TSL, uniforms.uWind, new Vector2())
  const fb = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  fb.minFilter = LinearFilter
  fb.magFilter = LinearFilter
  fb.generateMipmaps = false
  fb.matrixAutoUpdate = false
  fb.needsUpdate = true
  const uBubbles = texture(uniforms.uBubbles?.value || fb)
  uBubbles.setUpdateMatrix(false)
  Object.defineProperty(uBubbles, '_value', {
    configurable: true,
    enumerable: true,
    get() { return uniforms.uBubbles?.value || fb },
    set() {},
  })
  const vPlume = varyingProperty('vec3', 'vSurfPlume')
  const vQuad = varyingProperty('vec2', 'vSurfQuad')
  const material = new WebGPU.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false,
  })
  material.vertexNode = Fn(() => {
    const corner = positionGeometry.xy
    const station = attribute('surfPos', 'vec3')
    const wall = attribute('surfWall', 'vec3')
    vQuad.assign(corner)
    const outClip = vec4(2.0, 2.0, 2.0, 1.0).toVar()
    vPlume.assign(vec3(0.0))
    const range = distance(station.xz, cameraPosition.xz)
    If(range.lessThan(64.0), () => {
      const age = mod(uTime.add(station.y.mul(2.0)), float(1.12).add(wall.z.mul(0.71)))
      If(age.lessThanEqual(1.24), () => {
        const origin = station.xz.add(wall.xy.mul(0.088))
        const tLaunch = uTime.sub(age)
        const speedW = max(0.001, uWind.length())
        const energyW = float(0.47).add(min(1.0, speedW.div(15.0)).mul(0.77)).add(uRain.mul(0.32))
        const wDir = uWind.div(speedW)
        const wh = float(0.0).toVar()
        const ww = float(0.0).toVar()
        for (const b of SURF_SPECTRUM) {
          const bDir = vec2(b.dx, b.dz)
          const travel = max(0.0, dot(bDir, wDir))
          const amp = float(b.amp).mul(float(0.35).add(travel.mul(travel).mul(0.88)))
          const ang = dot(bDir, origin).mul(b.k).add(b.phase).sub(tLaunch.mul(b.omega))
          const s = sin(ang)
          wh.addAssign(amp.mul(s.add(s.mul(s).mul(2.0).sub(1.0).mul(0.12))))
          ww.addAssign(amp.mul(b.k).mul(s))
        }
        const waveX = float(-3.0).add(wh.mul(energyW))
        const waveW = ww.mul(energyW)
        const energy = smoothstep(0.016, 0.155, waveX.add(3.0).add(waveW.mul(0.33)))
        const fetch = clamp(float(0.78).sub(dot(wall.xy, uWind).mul(0.042)), 0.4, 1.0)
        const launch = energy.mul(fetch).mul(float(0.49).add(wall.z.mul(0.87)).add(uRain.mul(0.28)))
        If(launch.greaterThanEqual(0.145), () => {
          const drag = float(1.0).sub(exp(age.mul(-3.1))).div(3.1)
          const p = origin.add(wall.xy.mul(float(0.24).add(station.y.mul(0.67)).mul(drag))).add(uWind.mul(age.sub(drag).mul(0.082)))
          const fade = float(1.0).sub(smoothstep(7.0, 34.0, origin.sub(cameraPosition.xz).length()))
          const h = mix(-3.0, waveX, fade).add(age.mul(launch.sub(age.mul(0.981))))
          const v = cameraViewMatrix.mul(vec4(p.x, h, p.y, 1.0))
          If(v.z.lessThanEqual(-0.12).and(h.greaterThanEqual(-3.17)), () => {
            const mist = step(0.54, wall.z)
            const radius = mix(0.022, 0.113, mist).mul(float(0.74).add(station.y.mul(0.74))).mul(float(0.49).add(energy.mul(0.63)).add(age.mul(0.92)))
            const pxSize = clamp(screenHeight.mul(cameraProjectionMatrix[1].y).mul(radius).div(v.z.negate()), 1.0, 84.0)
            const opacity = energy.mul(smoothstep(0.02, 0.18, age)).mul(float(1.0).sub(smoothstep(0.24, 1.2, age)))
            vPlume.assign(vec3(opacity.mul(float(1.0).sub(smoothstep(33.0, 64.0, range))), mist, station.y))
            const clip = cameraProjectionMatrix.mul(v)
            const ndcOffset = corner.mul(pxSize.div(max(screenHeight, 1.0)))
            // Convert pixel half-size to NDC X/Y (aspect accounted via projectionMatrix ratio).
            const aspect = cameraProjectionMatrix[1].y.div(max(0.0001, cameraProjectionMatrix[0].x))
            outClip.assign(vec4(clip.xy.add(vec2(ndcOffset.x.div(aspect), ndcOffset.y).mul(clip.w)), clip.zw))
          })
        })
      })
    })
    return outClip
  })()
  const out = Fn(() => {
    const q = vQuad.mul(0.5)
    If(vPlume.x.lessThanEqual(0.001), () => { Discard() })
    const noise = uBubbles.sample(q.mul(0.49).add(vPlume.z)).setUpdateMatrix(false).rgb
    const core = float(1.0).sub(smoothstep(0.01, 0.25, dot(q, q).add(vPlume.y.mul(0.10).mul(noise.g.sub(0.5)))))
    const mist = smoothstep(0.21, 0.87, noise.x.mul(0.34).add(noise.y.mul(0.38)).add(noise.z.mul(0.44)))
    const alpha = core.mul(vPlume.x).mul(mix(0.88, mist.mul(0.63), vPlume.y))
    const tint = mix(vec3(0.91, 0.95, 0.97), vec3(0.59, 0.76, 0.86), vPlume.y)
    return vec4(tint.mul(max(0.09, float(0.96).sub(uCloud.mul(0.56)).sub(uNight.mul(0.72)).add(uFlash))), alpha)
  })()
  material.colorNode = out.rgb
  material.opacityNode = out.a
  material.userData.tslUniforms = uniforms
  return material
}

export function surf(scene,renderer,water) {
  const size=new Vector2(), screenHeight={value:0}
  const {uBubbles,uTime,uWind,uRain,uCloud,uNight,uFlash}=water
  const uniforms={uBubbles,uTime,uWind,uRain,uCloud,uNight,uFlash,screenHeight}
  const rt=tslRt()
  const {geometry,select}=stations()
  if (rt) {
    const srcBuffer=geometry.attributes.position.data
    const instGeo=new InstancedBufferGeometry()
    instGeo.setAttribute('position',new Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
    instGeo.setIndex([0,1,2,0,2,3])
    const instBuf=new InstancedInterleavedBuffer(srcBuffer.array,6)
    instBuf.setUsage(DynamicDrawUsage)
    instGeo.setAttribute('surfPos',new InterleavedBufferAttribute(instBuf,3,0))
    instGeo.setAttribute('surfWall',new InterleavedBufferAttribute(instBuf,3,3))
    instGeo.instanceCount=0
    const material=makeSurfNodeMaterial(rt,uniforms)
    const mesh=new Mesh(instGeo,material)
    mesh.name='Victoria Harbour • breaking surf'
    mesh.frustumCulled=false
    mesh.userData.noReflection=true
    scene.add(mesh)
    let uploadedVersion=-1, uploadedCount=-1
    return {
      update(camera,quality) {
        const has=quality>0&&camera.position.y<40&&select(camera.position)
        mesh.visible=has
        if (has) {
          const count=geometry.drawRange.count
          instGeo.instanceCount=count
          if (srcBuffer.version!==uploadedVersion||count!==uploadedCount) {
            uploadedVersion=srcBuffer.version
            uploadedCount=count
            instBuf.clearUpdateRanges()
            instBuf.addUpdateRange(0,count*6)
            instBuf.needsUpdate=true
          }
          screenHeight.value=renderer.getDrawingBufferSize(size).y
        }
      },
      dispose() {
        mesh.removeFromParent()
        instGeo.dispose()
        geometry.dispose()
        material.dispose()
      },
    }
  }
  const material=new ShaderMaterial({
    uniforms,
    transparent:true,depthWrite:false,vertexShader,fragmentShader,
  })
  const points=new Points(geometry,material)
  points.name='Victoria Harbour • breaking surf'
  points.frustumCulled=false
  points.userData.noReflection=true
  scene.add(points)
  return {
    update(camera,quality) {
      points.visible=quality>0&&camera.position.y<40&&select(camera.position)
      if (points.visible) screenHeight.value=renderer.getDrawingBufferSize(size).y
    },
    dispose() {
      points.removeFromParent()
      points.geometry.dispose()
      material.dispose()
    },
  }
}
