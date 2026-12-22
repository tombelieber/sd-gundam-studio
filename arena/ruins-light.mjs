import {
  DataTexture, DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4
} from 'three'
import { finishAtlas } from './skyline-materials.mjs'
import { roomShader } from './skyline-rooms.mjs'
import { tslLocalFn } from './tsl-local-fn.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeRuinNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Discard, vec2, vec3, vec4, float,
    abs, clamp, cross, dFdx, dFdy, dot, exp, floor, fract, fwidth,
    log2, max, min, mix, normalize, pow, sin, smoothstep, step,
    attribute, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    positionGeometry, texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const sun = bindU(uniforms.sun, new Vector3(0.8, 0.5, -0.2).normalize())
  const climate = bindU(uniforms.climate, new Vector4())
  const hasRooms = uniform(uniforms.hasRooms.value ? 1.0 : 0.0)
  hasRooms.onRenderUpdate(() => (uniforms.hasRooms.value ? 1.0 : 0.0))
  const fb = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  fb.needsUpdate = true
  const bindDynTex = (holder) => {
    const n = texture(holder?.value || fb)
    Object.defineProperty(n, '_value', {
      configurable: true,
      get() { return holder?.value || fb },
      set() {},
    })
    return n
  }
  const grain = bindDynTex(uniforms.grain)
  const rooms = bindDynTex(uniforms.rooms)

  const vPoint = varyingProperty('vec3', 'vRuinPoint')
  const vFinish = varyingProperty('vec4', 'vRuinFinish')

  const cellHash = Fn(([p]) => {
    const a = fract(p.xyx.mul(vec3(0.1031, 0.1030, 0.0973))).toVar()
    a.addAssign(dot(a, a.yxz.add(33.33)))
    return fract(a.xxy.add(a.yxx).mul(a.zyx))
  }).setLayout({ name: 'rnCellHash', type: 'vec3', inputs: [{ name: 'p', type: 'vec2' }] })
  const circuit = Fn(([sd, row]) => {
    const lamp = mix(vec3(0.72, 0.89, 1.08), vec3(1.18, 0.67, 0.32), step(0.48, sd.y.mul(0.57).add(row.z.mul(0.43))))
    return lamp.mul(step(float(0.61).add(row.y.mul(0.29)), sd.x))
  }).setLayout({ name: 'rnCircuit', type: 'vec3', inputs: [{ name: 'sd', type: 'vec3' }, { name: 'row', type: 'vec3' }] })
  const roomUV = (pt, tile) => {
    const st = clamp(pt, 0.0, 1.0).mul(0.96).add(0.02)
    return vec2(tile.x.add(1.0).sub(st.x).mul(0.25), float(1.0).sub(tile.y.add(st.y).mul(0.125)))
  }
  const insideRoom = tslLocalFn(TSL, ([p, tile, ray, lamp, stock, activity, lod, fwUv]) => {
    const origin = vec3(p, 0.0)
    const signRay = ray.greaterThanEqual(0.0).select(vec3(1.0), vec3(-1.0))
    const travel = vec3(0.5).sub(signRay.mul(origin.sub(0.5))).div(max(abs(ray), vec3(0.00001)))
    const reach = min(travel.z, min(travel.x, travel.y))
    const pt = clamp(origin.add(ray.mul(reach)), 0.0, 1.0)
    const wall = min(min(pt.x, float(1.0).sub(pt.x)), min(pt.y, float(1.0).sub(pt.y)))
    const paint = vec3(0.19, 0.17, 0.16).toVar()
    const intensity = float(0.0).toVar()
    If(reach.greaterThanEqual(travel.z.sub(0.0001)), () => {
      paint.assign(rooms.sample(roomUV(pt.xy, tile)).level(lod).rgb)
      intensity.assign(smoothstep(0.66, 0.99, paint.r))
    }).ElseIf(reach.greaterThanEqual(travel.y.sub(0.0001)), () => {
      If(pt.y.greaterThan(0.5), () => {
        paint.assign(vec3(0.097, 0.083, 0.077).mul(float(0.57).add(pt.z.mul(0.43))))
      }).Else(() => {
        const panel = abs(fract(pt.xz.mul(vec2(4.0, 3.0))).sub(0.5))
        const edge = max(vec2(fwUv.y.mul(6.0)), vec2(0.012))
        const lX = float(1.0).sub(smoothstep(float(0.26).sub(edge.x), float(0.26).add(edge.x), panel.x))
        const lZ = float(1.0).sub(smoothstep(float(0.065).sub(edge.y), float(0.065).add(edge.y), panel.y))
        intensity.assign(lX.mul(lZ))
        paint.assign(vec3(float(0.24).add(intensity.mul(0.63))))
      })
    }).Else(() => {
      const trim = step(0.91, pt.y).add(float(1.0).sub(step(0.08, pt.y)))
      paint.mulAssign(float(0.67).add(pt.z.mul(0.53)).mul(float(1.0).sub(trim.mul(0.66))))
    })
    const chair = p.add(ray.xy.mul(0.42).div(max(ray.z, 0.00001)))
    const obj = rooms.sample(roomUV(chair, tile.add(vec2(0.0, 4.0)))).level(lod)
    const solid = obj.a.mul(smoothstep(0.415, 0.435, reach.mul(ray.z)))
    paint.mulAssign(float(0.62).add(smoothstep(0.0, 0.19, wall).mul(0.38)))
    paint.assign(mix(paint, obj.rgb, solid))
    intensity.assign(mix(intensity, smoothstep(0.66, 0.98, obj.r), solid))
    return paint.mul(stock).add(lamp.mul(activity).mul(paint.mul(1.28).add(intensity.mul(2.6))))
  }, {
    name: 'rnInsideRoom', type: 'vec3',
    inputs: [
      { name: 'p', type: 'vec2' }, { name: 'tile', type: 'vec2' }, { name: 'ray', type: 'vec3' },
      { name: 'lamp', type: 'vec3' }, { name: 'stock', type: 'float' }, { name: 'activity', type: 'float' },
      { name: 'lod', type: 'float' }, { name: 'fwUv', type: 'vec2' }
    ]
  })
  const interior = tslLocalFn(TSL, ([uv, n, view, grime, night, finishX, fwUv]) => {
    const sd = cellHash(floor(uv))
    const row = cellHash(vec2(floor(uv.y), 13.0))
    const p = fract(uv)
    const gap = min(min(p.x, float(1.0).sub(p.x)), min(p.y, float(1.0).sub(p.y)))
    const room = smoothstep(0.012, 0.046, gap)
    const lamp = circuit(sd, row)
    const wall = vec3(0.047, 0.054, 0.066).mul(float(1.0).sub(night.mul(0.51)))
    const loss = clamp(row.x.mul(0.7).add(sd.y.mul(0.73)).add(float(0.47).sub(grime).mul(0.32)), 0.0, 1.0)
    const c = wall.mul(float(0.17).add(sd.z.mul(0.41))).add(lamp.mul(float(0.018).add(night.mul(0.018))).mul(float(0.67).add(p.y.mul(0.32)))).toVar()
    If(hasRooms.greaterThan(0.5), () => {
      const tile = vec2(floor(sd.z.mul(4.0)), floor(finishX.mul(10.0).add(0.5)))
      const ray = vec3(dot(view.xz, abs(n.zx)).mul(-0.64), view.y, max(0.13, dot(view, n)))
      const lod = clamp(log2(max(0.01, fwUv.y).mul(127.0)), 0.0, 4.9)
      const rear = insideRoom(vec2(p.x, float(1.0).sub(p.y)), tile, ray, lamp, float(0.14).add(sd.z.mul(0.16)).mul(float(1.0).sub(night.mul(0.69))), float(0.071).add(night.mul(0.33)), lod, fwUv)
      c.assign(mix(c, rear, float(1.0).sub(smoothstep(0.48, 0.95, loss).mul(0.81))))
    })
    const edge = float(1.0).sub(smoothstep(0.025, 0.058, abs(p.y.sub(0.06))))
    c.assign(mix(wall.mul(0.51), c, room).add(vec3(0.041, 0.038, 0.036).mul(edge).mul(float(1.0).sub(night.mul(0.85)))))
    const delta = p.sub(vec2(float(0.27).add(sd.y.mul(0.46)), 0.71)).mul(vec2(1.0, 1.7))
    const signal = step(0.91, sd.x).mul(smoothstep(0.3, 0.96, night))
    const signPanel = float(1.0).sub(smoothstep(0.037, 0.056, max(abs(delta.x), abs(delta.y))))
    c.addAssign(vec3(0.086, 0.82, 0.64).mul(signal).mul(signPanel.add(exp(dot(delta, delta).mul(-56.0)).mul(0.4))))
    const smoke = smoothstep(0.17, 0.54, grime.add(float(1.0).sub(sd.y).mul(0.12)))
    return c.mul(float(0.23).add(smoke.mul(float(0.47).add(grime.mul(0.54)))))
  }, {
    name: 'rnInterior', type: 'vec3',
    inputs: [
      { name: 'uv', type: 'vec2' }, { name: 'n', type: 'vec3' }, { name: 'view', type: 'vec3' },
      { name: 'grime', type: 'float' }, { name: 'night', type: 'float' },
      { name: 'finishX', type: 'float' }, { name: 'fwUv', type: 'vec2' }
    ]
  })

  const material = new WebGPU.MeshBasicNodeMaterial({ side: DoubleSide, fog: true })
  material.vertexNode = Fn(() => {
    vPoint.assign(positionGeometry)
    vFinish.assign(attribute('surface', 'vec4'))
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(positionGeometry, 1.0))
  })()
  const evalRuin = tslLocalFn(TSL, ([ptV, finV, n, fwUv]) => {
    const view = normalize(cameraPosition.sub(ptV))
    const cloud = climate.x
    const night = climate.y
    const flash = climate.z
    const wet = climate.w
    const dusk = smoothstep(0.08, 0.68, night)
    const dark = smoothstep(0.71, 1.0, night)
    const sky = mix(vec3(0.55, 0.72, 0.94), vec3(0.215, 0.342, 0.561), dark)
    const key = mix(mix(vec3(1.08, 0.96, 0.82), vec3(1.24, 0.53, 0.21), dusk), vec3(0.29, 0.397, 0.63), dark).mul(float(1.0).sub(cloud.mul(0.8)))
    const uv = abs(n.y).greaterThan(0.64).select(ptV.xz, vec2(abs(n.x).greaterThan(0.63).select(ptV.z, ptV.x), ptV.y)).add(ptV.zy.mul(0.015))
    const ground = grain.sample(uv.mul(0.0095)).level(0)
    const chips = grain.sample(uv.mul(0.0475)).level(0)
    const powder = grain.sample(uv.mul(0.2295)).level(0)
    const low = ground.r
    const mid = chips.r
    const grit = powder.r
    const ash = grain.sample(uv.mul(0.022).add(vec2(0.37, 0.82))).level(0).r
    const grime = low.mul(0.32).add(mid.mul(0.31)).add(grit.mul(0.23)).add(ash.mul(0.14))
    const k = finV.x
    const outCol = vec3(0.0).toVar()
    If(k.lessThan(0.5), () => {
      outCol.assign(interior(finV.zw, n, view, grime, night, finV.x, fwUv).mul(float(1.0).add(flash)))
    }).Else(() => {
      const diffuse = max(dot(n, sun), 0.0)
      const metal = float(0.0).toVar()
      const glass = float(0.0).toVar()
      const spark = float(0.0).toVar()
      const albedo = vec3(0.341, 0.304, 0.264).toVar()
      If(k.lessThan(1.5), () => {
        albedo.mulAssign(float(0.67).add(grime.mul(0.9)))
        albedo.addAssign(vec3(0.19, 0.166, 0.145).mul(smoothstep(0.68, 0.89, grit)))
      }).ElseIf(k.lessThan(2.5), () => {
        glass.assign(1.0)
        albedo.assign(vec3(0.049, 0.094, 0.126))
      }).ElseIf(k.lessThan(3.5), () => {
        metal.assign(0.88)
        albedo.assign(vec3(0.167, 0.193, 0.215))
      }).ElseIf(k.lessThan(4.5), () => {
        metal.assign(0.61)
        albedo.assign(vec3(0.163, 0.092, 0.064))
      }).ElseIf(k.lessThan(5.5), () => {
        albedo.assign(vec3(0.591, 0.55, 0.489))
      }).ElseIf(k.lessThan(6.5), () => {
        metal.assign(0.28)
        albedo.assign(vec3(0.095, 0.088, 0.082))
      }).ElseIf(k.lessThan(7.5), () => {
        const tile = abs(fract(uv.mul(1.325)).sub(0.5))
        albedo.assign(vec3(0.177, 0.16, 0.148).mul(float(1.0).sub(smoothstep(0.476, 0.5, max(tile.x, tile.y)).mul(0.39))))
      }).ElseIf(k.lessThan(8.5), () => {
        albedo.assign(vec3(0.128, 0.115, 0.1))
      }).ElseIf(k.lessThan(9.5), () => {
        albedo.assign(vec3(0.223, 0.192, 0.168))
      }).ElseIf(k.lessThan(10.5), () => {
        metal.assign(0.56)
        const ribs = sin(uv.x.mul(43.0)).mul(0.5).add(0.5)
        const paint = k.greaterThan(10.125).select(vec3(0.52, 0.138, 0.066), vec3(0.098, 0.238, 0.288))
        albedo.assign(mix(mix(paint, vec3(0.078, 0.118, 0.152), ribs.mul(0.76)), vec3(0.27, 0.146, 0.078), smoothstep(0.54, 0.80, ash.mul(0.41).add(mid.mul(0.24)).add(grit.mul(0.35)))))
      }).ElseIf(k.lessThan(11.5), () => {
        metal.assign(0.42)
        albedo.assign(mix(vec3(0.037, 0.026, 0.017), vec3(0.74, 0.43, 0.12), step(0.54, fract(uv.x.add(uv.y).mul(3.0)))))
      }).ElseIf(k.lessThan(12.5), () => {
        spark.assign(1.0)
      }).ElseIf(k.lessThan(13.5), () => {
        const cutoff = finV.z.add(grit.sub(0.5).mul(0.41)).add(mid.sub(0.5).mul(0.25))
        If(cutoff.greaterThan(0.74), () => { Discard() })
        albedo.assign(mix(vec3(0.24, 0.21, 0.19), vec3(0.14, 0.10, 0.08), ash).mul(float(0.78).add(grime.mul(0.42))))
      }).ElseIf(k.lessThan(14.5), () => {
        metal.assign(0.56)
        albedo.assign(vec3(0.62, 0.029, 0.037))
      }).Else(() => {
        const fissure = abs(chips.b.add(mid.sub(0.5).mul(0.36)).add(grit.sub(0.5).mul(0.065)).sub(0.41))
        glass.assign(float(0.27).add(smoothstep(0.001, 0.025, fissure).mul(0.73)))
        albedo.assign(vec3(0.05, 0.113, 0.202))
      })
      If(k.lessThan(1.5).or(k.greaterThan(4.5).and(k.lessThan(9.5))), () => {
        const cut = abs(chips.b.add(mid.sub(0.5).mul(0.17)).add(grit.sub(0.5).mul(0.036)).sub(0.45))
        const score = float(1.0).sub(smoothstep(0.001, 0.033, cut)).mul(smoothstep(0.31, 0.57, low))
        const pits = smoothstep(0.71, 0.85, powder.a).mul(0.22)
        albedo.assign(albedo.mul(float(1.0).sub(score.mul(0.49)).sub(pits)).add(vec3(0.09, 0.083, 0.079).mul(smoothstep(0.78, 0.94, powder.b))).mul(float(0.82).add(chips.g.mul(0.29))))
      })
      const soot = float(1.0).sub(smoothstep(0.15, 0.46, grime.add(ash.sub(0.5).mul(0.29))))
      const dust = mix(albedo, vec3(0.092, 0.081, 0.068), soot.mul(0.58)).mul(float(0.62).add(grime.mul(0.72)))
      const fill = sky.mul(float(0.28).add(n.y.mul(0.13))).mul(float(1.0).sub(cloud.mul(0.32))).add(vec3(0.46, 0.55, 0.71).mul(flash)).add(vec3(0.069, 0.044, 0.031).mul(dark).mul(float(0.32).add(ash)))
      const film = wet.mul(max(ground.g.mul(0.071), smoothstep(0.6, 0.95, n.y))).mul(float(1.0).sub(soot.mul(0.74))).mul(float(0.51).add(powder.g.mul(0.74)))
      const spec = pow(max(0.0, dot(n, normalize(view.add(sun)))), mix(23.0, 83.0, metal.add(glass)))
      const fresnel = pow(float(1.0).sub(clamp(dot(view, n), 0.0, 1.0)), 4.0)
      const col = dust.mul(fill.add(key.mul(diffuse.mul(0.83)))).mul(float(1.0).sub(film.mul(0.38)))
        .add(sky.mul(metal.mul(0.035).add(film.mul(0.09)).add(glass.mul(0.28))).mul(float(0.13).add(fresnel)))
        .add(key.mul(spec.mul(diffuse)).mul(float(0.081).add(metal.mul(1.14)).add(film).add(glass.mul(3.8)))).toVar()
      If(dark.greaterThan(0.01).and(k.lessThan(12.5)).and(finV.z.notEqual(0.0)), () => {
        const pitch = abs(finV.z)
        const bx = finV.z.greaterThan(0.0).select(ptV.x, ptV.z).div(max(0.78, pitch.mul(1.81)))
        const by = ptV.y.sub(finV.w).div(pitch).add(n.y.mul(0.09))
        const bay = vec2(bx, by)
        const source = circuit(cellHash(floor(bay)), cellHash(vec2(floor(bay.y), 13.0)))
        const edge = float(1.0).sub(smoothstep(0.23, 0.5, abs(fract(bay.x).sub(0.5))))
        col.addAssign(source.mul(dust).mul(float(0.12).add(abs(n.y).mul(0.41))).mul(dark).mul(edge))
      })
      outCol.assign(col.add(vec3(3.4, 0.29, 0.044).mul(spark)))
    })
    return outCol.mul(finV.y)
  }, {
    name: 'rnEval', type: 'vec3',
    inputs: [
      { name: 'ptV', type: 'vec3' }, { name: 'finV', type: 'vec4' },
      { name: 'n', type: 'vec3' }, { name: 'fwUv', type: 'vec2' }
    ]
  })
  material.colorNode = evalRuin(vPoint, vFinish, normalize(cross(dFdx(vPoint), dFdy(vPoint))), fwidth(vFinish.zw))
  material.uniforms = uniforms
  material.userData.tslUniforms = uniforms
  return material
}

const vertexShader=/* glsl */`
#include <fog_pars_vertex>
attribute vec4 surface;
varying vec3 point;
varying vec4 finish;
void main() {
  point=position;
  finish=surface;
  vec4 mvPosition=viewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader=/* glsl */`
#include <fog_pars_fragment>
varying vec3 point;
varying vec4 finish;
uniform vec3 sun;
uniform vec4 climate;
uniform sampler2D grain;
uniform bool hasRooms;
${roomShader}

vec3 cellHash(vec2 p) {
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yxz+33.33);
  return fract((a.xxy+a.yxx)*a.zyx);
}
vec3 circuit(vec3 seed,vec3 row) {
  vec3 lamp=mix(vec3(.72,.89,1.08),vec3(1.18,.67,.32),step(.48,.57*seed.y+.43*row.z));
  return lamp*step(.61+row.y*.29,seed.x);
}
// Reuse the furniture and wall sheets seen through the intact glass. Some
// surviving fixtures are still lit, while smoke darkens the exposed floor.
vec3 interior(vec2 uv,vec3 n,vec3 view,float grime,float night) {
  vec3 seed=cellHash(floor(uv));
  vec3 row=cellHash(vec2(floor(uv.y),13.));
  vec2 p=fract(uv);
  float gap=min(min(p.x,1.-p.x),min(p.y,1.-p.y));
  float room=smoothstep(.012,.046,gap);
  vec3 lamp=circuit(seed,row);
  vec3 wall=vec3(.047,.054,.066)*(1.-.51*night);
  float loss=clamp(.7*row.x+.73*seed.y+.32*(.47-grime),0.,1.);
  vec3 c=wall*(.17+seed.z*.41)+lamp*(.018+.018*night)*(.67+.32*p.y);
  if (hasRooms) {
    vec2 tile=vec2(floor(seed.z*4.),floor(finish.x*10.+.5));
    vec3 ray=vec3(-dot(view.xz,abs(n.zx))*.64,view.y,max(.13,dot(view,n)));
    float lod=clamp(log2(max(.01,fwidth(uv.y))*127.),.0,4.9);
    vec3 rear=insideRoom(vec2(p.x,1.-p.y),tile,ray,lamp,
      (.14+.16*seed.z)*(1.-.69*night),.071+.33*night,lod);
    c=mix(c,rear,1.-.81*smoothstep(.48,.95,loss));
  }
  float edge=1.-smoothstep(.025,.058,abs(p.y-.06));
  c=mix(wall*.51,c,room);
  c+=vec3(.041,.038,.036)*edge*(1.-.85*night);
  // A small battery-backed stairwell light survives a mains failure.
  vec2 delta=(p-vec2(.27+.46*seed.y,.71))*vec2(1.,1.7);
  float signal=step(.91,seed.x)*smoothstep(.3,.96,night);
  float signPanel=1.-smoothstep(.037,.056,max(abs(delta.x),abs(delta.y)));
  c+=vec3(.086,.82,.64)*signal*(signPanel+.4*exp(-56.*dot(delta,delta)));
  float smoke=smoothstep(.17,.54,grime+.12*(1.-seed.y));
  return c*(.23+smoke*(.47+.54*grime));
}

void main() {
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));
  vec3 view=normalize(cameraPosition-point);
  float cloud=climate.x,night=climate.y,flash=climate.z,wet=climate.w;
  float dusk=smoothstep(.08,.68,night),dark=smoothstep(.71,1.,night);
  vec3 sky=mix(vec3(.55,.72,.94),vec3(.215,.342,.561),dark);
  vec3 key=mix(vec3(1.08,.96,.82),vec3(1.24,.53,.21),dusk);
  key=mix(key,vec3(.29,.397,.63),dark)*(1.-.8*cloud);
  vec2 uv=abs(n.y)>.64?point.xz:vec2(abs(n.x)>.63?point.z:point.x,point.y);
  uv+=point.zy*.015;
  vec4 ground=texture2D(grain,uv*.0095);
  vec4 chips=texture2D(grain,uv*.0475);
  vec4 powder=texture2D(grain,uv*.2295);
  float low=ground.r,mid=chips.r,grit=powder.r;
  float ash=texture2D(grain,uv*.022+vec2(.37,.82)).r;
  float grime=.32*low+.31*mid+.23*grit+.14*ash;
  float k=finish.x;
  vec3 color;
  if (k<.5) {
    color=interior(finish.zw,n,view,grime,night)*(1.+flash);
  } else {
    float diffuse=max(dot(n,sun),0.);
    float metal=0.,glass=0.,spark=0.;
    vec3 albedo=vec3(.341,.304,.264);
    if (k<1.5) {
      albedo*=.67+.9*grime;
      albedo+=vec3(.19,.166,.145)*smoothstep(.68,.89,grit);
    } else if (k<2.5) {
      glass=1.;
      albedo=vec3(.049,.094,.126);
    } else if (k<3.5) {
      metal=.88;albedo=vec3(.167,.193,.215);
    } else if (k<4.5) {
      metal=.61;albedo=vec3(.163,.092,.064);
    } else if (k<5.5) {
      albedo=vec3(.591,.55,.489);
    } else if (k<6.5) {
      metal=.28;albedo=vec3(.095,.088,.082);
    } else if (k<7.5) {
      vec2 tile=abs(fract(uv*1.325)-.5);
      albedo=vec3(.177,.16,.148)*(1.-.39*smoothstep(.476,.5,max(tile.x,tile.y)));
    } else if (k<8.5) {
      albedo=vec3(.128,.115,.1);
    } else if (k<9.5) {
      albedo=vec3(.223,.192,.168);
    } else if (k<10.5) {
      metal=.56;
      float ribs=.5+.5*sin(uv.x*43.);
      vec3 paint=k>10.125?vec3(.52,.138,.066):vec3(.098,.238,.288);
      albedo=mix(paint,vec3(.078,.118,.152),ribs*.76);
      albedo=mix(albedo,vec3(.27,.146,.078),smoothstep(.54,.80,.41*ash+.24*mid+.35*grit));
    } else if (k<11.5) {
      metal=.42;
      albedo=mix(vec3(.037,.026,.017),vec3(.74,.43,.12),step(.54,fract((uv.x+uv.y)*3.)));
    } else if (k<12.5) {
      spark=1.;
    } else if (k<13.5) {
      // The powder breaks up at the perimeter, exposing the wet deck.
      float cutoff=finish.z+.41*(grit-.5)+.25*(mid-.5);
      if (cutoff>.74) discard;
      albedo=mix(vec3(.24,.21,.19),vec3(.14,.10,.08),ash)*(.78+.42*grime);
    } else if (k<14.5) {
      metal=.56;
      albedo=vec3(.62,.029,.037);
    } else {
      glass=1.;
      albedo=vec3(.05,.113,.202);
      float fissure=abs(chips.b+.36*(mid-.5)+.065*(grit-.5)-.41);
      glass*=.27+.73*smoothstep(.001,.025,fissure);
    }
    if (k<1.5 || (k>4.5 && k<9.5)) {
      float cut=abs(chips.b+.17*(mid-.5)+.036*(grit-.5)-.45);
      float score=(1.-smoothstep(.001,.033,cut))*smoothstep(.31,.57,low);
      float pits=smoothstep(.71,.85,powder.a)*.22;
      albedo*=1.-.49*score-pits;
      albedo+=vec3(.09,.083,.079)*smoothstep(.78,.94,powder.b);
      albedo*=.82+.29*chips.g;
    }
    float soot=1.-smoothstep(.15,.46,grime+.29*(ash-.5));
    vec3 dust=mix(albedo,vec3(.092,.081,.068),.58*soot)*(.62+.72*grime);
    vec3 fill=sky*(.28+.13*n.y)*(1.-.32*cloud)+flash*vec3(.46,.55,.71);
    fill+=dark*vec3(.069,.044,.031)*(.32+ash);
    float film=wet*max(.071*ground.g,smoothstep(.6,.95,n.y))*(1.-.74*soot);
    film*=.51+.74*powder.g;
    vec3 halfDir=normalize(view+sun);
    float spec=pow(max(0.,dot(n,halfDir)),mix(23.,83.,metal+glass));
    float fresnel=pow(1.-clamp(dot(view,n),0.,1.),4.);
    color=dust*(fill+key*diffuse*.83)*(1.-.38*film);
    color+=sky*(.035*metal+.09*film+.28*glass)*(.13+fresnel);
    color+=key*spec*diffuse*(.081+1.14*metal+film+3.8*glass);
    // A damaged bay retains the same circuit on its broken supports,
    // visibly tinting the exposed ceiling and the floor beneath it.
    if (dark>.01 && k<12.5 && finish.z!=0.) {
      float pitch=abs(finish.z);
      vec2 bay=vec2((finish.z>0.?point.x:point.z)/max(.78,pitch*1.81),
                    (point.y-finish.w)/pitch+.09*n.y);
      vec3 source=circuit(cellHash(floor(bay)),cellHash(vec2(floor(bay.y),13.)));
      float edge=1.-smoothstep(.23,.5,abs(fract(bay.x)-.5));
      color+=source*dust*(.12+.41*abs(n.y))*dark*edge;
    }
    color+=spark*vec3(3.4,.29,.044);
  }
  gl_FragColor=vec4(color*finish.y,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function ruinMaterial(skyline) {
  const uniforms={
    ...UniformsUtils.clone(UniformsLib.fog),
    sun:{value:new Vector3(.8,.5,-.2).normalize()},
    climate:{value:new Vector4()},
    grain:skyline?.patina??{value:finishAtlas()},
    rooms:skyline?.rooms??{value:null},hasRooms:{value:!!skyline?.rooms?.value}
  }
  const rt = tslRt()
  return rt
    ? makeRuinNodeMaterial(rt, uniforms)
    : new ShaderMaterial({uniforms,vertexShader,fragmentShader,side:DoubleSide,fog:true})
}
