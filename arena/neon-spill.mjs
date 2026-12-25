import { AdditiveBlending,DoubleSide,ShaderMaterial } from 'three'
import {Pattern} from './neon-mesh.mjs'

// Give wet paving an actual view of each shop, without a second world
// render. The reflected eye ray intersects two vertical planes: the display
// case and the perpendicular sign. The latter is visible from either side.
const vertexShader= /* glsl */`
  attribute vec4 locationScale,streetEdge,tenancy,pigment;
  varying vec4 lease,building,banner;
  varying vec3 place,gas;
  void main(){
    vec2 side=streetEdge.xy;
    vec2 tangent=vec2(side.y,-side.x);
    float width=streetEdge.z;
    float pad=min(2.83,pigment.w+.21);
    vec2 p=locationScale.xz+tangent*(width+3.8)*position.x+side*position.z*pad;
    place=vec3(p.x,locationScale.y+.037,p.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
    lease=tenancy;
    building=streetEdge;
    banner=vec4(locationScale.w,pad,position.x*(width+3.8),position.z*pad);
    gas=pigment.rgb;
  }
`

const fragmentShader= /* glsl */`
  uniform sampler2D lettering;
  uniform vec4 climate;
  uniform float time;
  varying vec4 lease,building,banner;
  varying vec3 place,gas;

  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float grain(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float gate(vec2 st){
    vec2 a=smoothstep(vec2(.0),vec2(.07),min(st,1.-st));
    return a.x*a.y;
  }
  vec3 readSign(vec2 st,vec2 origin,vec2 size,float bias){
    vec2 tile=vec2(512.*mod(lease.x,4.),340.*floor(lease.x*.25));
    vec2 uv=(vec2(3.)+tile+origin+clamp(st,.009,.991)*size)/2048.;
    return texture2D(lettering,vec2(uv.x,1.-uv.y),bias).rgb*gate(st);
  }

  void main(){
    float seed=lease.y,width=building.z,depth=building.w;
    vec2 pos=banner.zw;
    float fade=1.-smoothstep(13.,40.,distance(cameraPosition,place));
    float lateral=abs(pos.x)-width*.5;
    float core=1.-smoothstep(-.06,.41,lateral);
    float edge=1.-smoothstep(.7,1.,pos.y/banner.y);
    float endFade=1.-smoothstep(1.,1.89,lateral);
    float mask=edge*endFade*fade*smoothstep(depth*.45,depth+.07,pos.y);
    if(mask<.002 || cameraPosition.y<place.y)discard;
    float on=max(smoothstep(.12,.74,climate.y),climate.x*.58);
    float wet=climate.z;
    vec2 q=place.xz;
    float warm=grain(q*vec2(3.6,3.9));
    float slump=grain(q*vec2(1.7,1.4));
    float walk=smoothstep(.14,.46,pos.y)*smoothstep(.12,.38,banner.y-pos.y);
    float roughness=mix(.7,.25,walk)+.75*(warm-.5)+.17*(1.-wet);
    float puddle=smoothstep(.37,.81,slump+.23*walk+.42*(wet-.55));
    // A raked light picks out tiny chips in the tile and rain dimples.
    vec2 ripple=vec2(grain(q*vec2(33.,26.)),grain(q.yx*vec2(31.,27.)))-.5;
    vec2 cell=q*9.;
    float d=length(fract(cell)-.5);
    float beat=fract(time*1.53+hash(floor(cell)));
    float ring=1.-smoothstep(.006,.092,abs(d-beat*.46));
    ripple+=climate.x*.34*ring*(1.-beat);
    float surface=.052+.061*clamp(roughness,.0,1.)-.045*puddle;
    vec2 uv=pos*vec2(3.,2.75);
    vec2 seam=abs(fract(uv)-.5);
    float joint=smoothstep(.008,.038,min(seam.x,seam.y)+.01*warm);
    float form=joint*.27+.71;
    vec3 ray=normalize(place-cameraPosition);
    ray.y=-ray.y;
    vec2 f=building.xy,side=vec2(f.y,-f.x);
    vec2 slope=vec2(dot(ray.xz,side),dot(ray.xz,f))+surface*ripple;
    ray.y=max(.004,ray.y+surface*ripple.x);
    float gloss=wet*(.096+.53*puddle+.145*walk)*(.38+.62*pow(1.-ray.y,2.));
    float blur=1.35+1.8*roughness;
    float wall=(pos.y-depth)/max(.001,-slope.y);
    vec2 point=vec2((pos.x+wall*slope.x)/width+.5,wall*ray.y/(.947+.121*seed));
    vec2 letters=vec2(point.x,1.-(point.y-.74)/.306);
    vec2 window=vec2(point.x,1.-point.y/.75);
    vec3 rgb=readSign(letters,vec2(167.,1.),vec2(337.,81.),blur)*.85;
    rgb+=readSign(window,vec2(167.,91.),vec2(337.,237.),blur)*.34;
    rgb*=step(.0,wall)*step(slope.y,.0);

    // Account for the small lateral lean of the projecting sign.
    float lateralSlope=slope.x-.017*seed*ray.y;
    float travel=(width*(.17-.32*seed)-pos.x)/max(.001,abs(lateralSlope))*sign(lateralSlope);
    float height=travel*ray.y;
    vec2 uvBlade=vec2(((pos.y+travel*slope.y)/lease.w-.19)/.8,
                      1.-(height-lease.z)/max(.18,banner.x));
    if(lateralSlope<0.)uvBlade.x=1.-uvBlade.x;
    vec3 signColor=readSign(uvBlade,vec2(1.),vec2(161.,331.),blur);
    rgb+=signColor*step(0.,travel)*step(.5,banner.x)*1.4;
    vec3 color=rgb*gloss*(.24+on);
    vec3 lamp=mix(vec3(1.,.57,.25),vec3(.47,.7,1.),smoothstep(.64,.86,seed));
    float house=.92+.08*sin((pos.x+.09)*21.5);
    color+=core*(lamp*.063+gas*.047)*house*exp(-.94*max(.0,pos.y-depth));
    color+=gas*.031*step(.5,banner.x)*exp(-1.7*abs(pos.x));
    color*=mask*form*(.15+.96*on)*(.76+.35*warm+.23*ripple.y);
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function spillSurface(uniforms) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uLettering = texSync(uniforms.lettering)
    const uClimate = uSync(uniforms.climate, new WebGPU.Vector4())
    const uTime = uSync(uniforms.time, 0)

    const locScale = TSL.attribute('locationScale', 'vec4')
    const stEdge = TSL.attribute('streetEdge', 'vec4')
    const tenancy = TSL.attribute('tenancy', 'vec4')
    const pigment = TSL.attribute('pigment', 'vec4')
    const side = stEdge.xy
    const tangent = TSL.vec2(side.y, side.x.negate())
    const widthA = stEdge.z
    const pad = TSL.min(2.83, pigment.w.add(0.21))
    const posXZ = locScale.xz.add(tangent.mul(widthA.add(3.8)).mul(TSL.positionGeometry.x)).add(side.mul(TSL.positionGeometry.z).mul(pad))
    const place = TSL.vec3(posXZ.x, locScale.y.add(0.037), posXZ.y)
    const vPlace = place.toVarying('vSpPlace')
    const vLease = tenancy.toVarying('vSpLease')
    const vBld = stEdge.toVarying('vSpBld')
    const vBanner = TSL.vec4(locScale.w, pad, TSL.positionGeometry.x.mul(widthA.add(3.8)), TSL.positionGeometry.z.mul(pad)).toVarying('vSpBanner')
    const vGas = pigment.rgb.toVarying('vSpGas')

    const hash2 = (p) => {
      const q = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
      q.addAssign(TSL.dot(q, q.yzx.add(33.33)))
      return TSL.fract(q.x.add(q.y).mul(q.z))
    }
    const grain = (p) => {
      const i = TSL.floor(p)
      const f = TSL.fract(p)
      const s = f.mul(f).mul(TSL.float(3).sub(f.mul(2)))
      return TSL.mix(
        TSL.mix(hash2(i), hash2(i.add(TSL.vec2(1, 0))), s.x),
        TSL.mix(hash2(i.add(TSL.vec2(0, 1))), hash2(i.add(TSL.vec2(1, 1))), s.x),
        s.y
      )
    }
    const readSign = (st, origin, size, bias) => {
      const tile = TSL.vec2(TSL.mod(vLease.x, 4.0).mul(512.0), TSL.floor(vLease.x.mul(0.25)).mul(340.0))
      const uvS = TSL.vec2(3.0).add(tile).add(origin).add(TSL.clamp(st, 0.009, 0.991).mul(size)).div(2048.0)
      const g = TSL.smoothstep(TSL.vec2(0.0), TSL.vec2(0.07), TSL.min(st, TSL.vec2(1.0).sub(st)))
      return uLettering.sample(TSL.vec2(uvS.x, TSL.float(1.0).sub(uvS.y))).level(bias).rgb.mul(g.x.mul(g.y))
    }

    const material = new WebGPU.MeshBasicNodeMaterial({
      side: DoubleSide, depthWrite: false, transparent: true, blending: AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -0.41, polygonOffsetUnits: -2, fog: false
    })
    material.forceSinglePass = true
    material.positionNode = place
    material.colorNode = TSL.Fn(() => {
      const seed = vLease.y, width = vBld.z, depth = vBld.w
      const pos = vBanner.zw
      const fade = TSL.float(1).sub(TSL.smoothstep(13.0, 40.0, TSL.distance(TSL.cameraPosition, vPlace)))
      const lateral = TSL.abs(pos.x).sub(width.mul(0.5))
      const core = TSL.float(1).sub(TSL.smoothstep(-0.06, 0.41, lateral))
      const edge = TSL.float(1).sub(TSL.smoothstep(0.7, 1.0, pos.y.div(vBanner.y)))
      const endFade = TSL.float(1).sub(TSL.smoothstep(1.0, 1.89, lateral))
      const mask = edge.mul(endFade).mul(fade).mul(TSL.smoothstep(depth.mul(0.45), depth.add(0.07), pos.y))
      TSL.If(mask.lessThan(0.002).or(TSL.cameraPosition.y.lessThan(vPlace.y)), () => { TSL.Discard() })
      const on = TSL.max(TSL.smoothstep(0.12, 0.74, uClimate.y), uClimate.x.mul(0.58))
      const wet = uClimate.z
      const q = vPlace.xz
      const warm = grain(q.mul(TSL.vec2(3.6, 3.9)))
      const slump = grain(q.mul(TSL.vec2(1.7, 1.4)))
      const walk = TSL.smoothstep(0.14, 0.46, pos.y).mul(TSL.smoothstep(0.12, 0.38, vBanner.y.sub(pos.y)))
      const roughness = TSL.mix(0.7, 0.25, walk).add(warm.sub(0.5).mul(0.75)).add(TSL.float(1).sub(wet).mul(0.17))
      const puddle = TSL.smoothstep(0.37, 0.81, slump.add(walk.mul(0.23)).add(wet.sub(0.55).mul(0.42)))
      const ripple = TSL.vec2(grain(q.mul(TSL.vec2(33, 26))), grain(q.yx.mul(TSL.vec2(31, 27)))).sub(0.5).toVar()
      const cell = q.mul(9.0)
      const d = TSL.length(TSL.fract(cell).sub(0.5))
      const beat = TSL.fract(uTime.mul(1.53).add(hash2(TSL.floor(cell))))
      const ring = TSL.float(1).sub(TSL.smoothstep(0.006, 0.092, TSL.abs(d.sub(beat.mul(0.46)))))
      ripple.addAssign(uClimate.x.mul(0.34).mul(ring).mul(TSL.float(1).sub(beat)))
      const surface = TSL.float(0.052).add(TSL.clamp(roughness, 0, 1).mul(0.061)).sub(puddle.mul(0.045))
      const uv = pos.mul(TSL.vec2(3.0, 2.75))
      const seam = TSL.abs(TSL.fract(uv).sub(0.5))
      const joint = TSL.smoothstep(0.008, 0.038, TSL.min(seam.x, seam.y).add(warm.mul(0.01)))
      const form = joint.mul(0.27).add(0.71)
      const ray = TSL.normalize(vPlace.sub(TSL.cameraPosition)).toVar()
      ray.y.assign(ray.y.negate())
      const f = vBld.xy, sideV = TSL.vec2(f.y, f.x.negate())
      const slope = TSL.vec2(TSL.dot(ray.xz, sideV), TSL.dot(ray.xz, f)).add(ripple.mul(surface))
      const ry = TSL.max(0.004, ray.y.add(surface.mul(ripple.x)))
      const gloss = wet.mul(TSL.float(0.096).add(puddle.mul(0.53)).add(walk.mul(0.145))).mul(TSL.float(0.38).add(TSL.pow(TSL.float(1).sub(ry), 2.0).mul(0.62)))
      const blur = TSL.float(1.35).add(roughness.mul(1.8))
      const wall = pos.y.sub(depth).div(TSL.max(0.001, slope.y.negate()))
      const point = TSL.vec2(pos.x.add(wall.mul(slope.x)).div(width).add(0.5), wall.mul(ry).div(TSL.float(0.947).add(seed.mul(0.121))))
      const letters = TSL.vec2(point.x, TSL.float(1).sub(point.y.sub(0.74).div(0.306)))
      const windowUV = TSL.vec2(point.x, TSL.float(1).sub(point.y.div(0.75)))
      const rgb = readSign(letters, TSL.vec2(167, 1), TSL.vec2(337, 81), blur).mul(0.85)
        .add(readSign(windowUV, TSL.vec2(167, 91), TSL.vec2(337, 237), blur).mul(0.34))
        .mul(TSL.step(0, wall).mul(TSL.step(slope.y, 0))).toVar()
      const lateralSlope = slope.x.sub(seed.mul(0.017).mul(ry))
      const travel = width.mul(TSL.float(0.17).sub(seed.mul(0.32))).sub(pos.x).div(TSL.max(0.001, TSL.abs(lateralSlope))).mul(TSL.sign(lateralSlope))
      const height = travel.mul(ry)
      const bxRaw = pos.y.add(travel.mul(slope.y)).div(vLease.w).sub(0.19).div(0.8)
      const uvBlade = TSL.vec2(
        TSL.select(lateralSlope.lessThan(0), TSL.float(1).sub(bxRaw), bxRaw),
        TSL.float(1).sub(height.sub(vLease.z).div(TSL.max(0.18, vBanner.x)))
      )
      rgb.addAssign(readSign(uvBlade, TSL.vec2(1, 1), TSL.vec2(161, 331), blur).mul(TSL.step(0, travel).mul(TSL.step(0.5, vBanner.x)).mul(1.4)))
      const color = rgb.mul(gloss).mul(on.add(0.24)).toVar()
      const lamp = TSL.mix(TSL.vec3(1.0, 0.57, 0.25), TSL.vec3(0.47, 0.7, 1.0), TSL.smoothstep(0.64, 0.86, seed))
      const house = TSL.float(0.92).add(TSL.sin(pos.x.add(0.09).mul(21.5)).mul(0.08))
      color.addAssign(core.mul(lamp.mul(0.063).add(vGas.mul(0.047))).mul(house).mul(TSL.exp(TSL.max(0, pos.y.sub(depth)).mul(-0.94))))
      color.addAssign(vGas.mul(0.031).mul(TSL.step(0.5, vBanner.x)).mul(TSL.exp(TSL.abs(pos.x).mul(-1.7))))
      color.mulAssign(mask.mul(form).mul(TSL.float(0.15).add(on.mul(0.96))).mul(TSL.float(0.76).add(warm.mul(0.35)).add(ripple.y.mul(0.23))))
      return TSL.vec4(color, 1.0)
    })()
    material.uniforms = uniforms
    return material
  }
  const material=new ShaderMaterial({
    vertexShader,fragmentShader,uniforms,side:DoubleSide,depthWrite:false,
    transparent:true,blending:AdditiveBlending,
    polygonOffset:true,polygonOffsetFactor:-.41,polygonOffsetUnits:-2
  })
  material.forceSinglePass=true
  return material
}
export function pavement(){
  const p=new Pattern()
  p.lid(-.5,.5,0,0,1,0)
  return p
}
