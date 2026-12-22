import {
  Color, DataTexture, MeshStandardMaterial, RepeatWrapping, Vector2,
} from 'three'
import { deckDrops } from './rain-field.mjs'
import { DECK_X, DECK_Z } from './map.mjs'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeDeckSurfaceNodeMaterial(rt, uniforms) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, vec2, vec3, vec4, float, mat3,
    abs, atan, clamp, cos, dot, exp, floor, fract, fwidth, length, max, min, mix,
    mod, normalize, pow, sign, sin, smoothstep, step,
    cameraViewMatrix, normalView, positionGeometry, positionLocal, positionView,
    texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const fb = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  fb.needsUpdate = true
  const bindTex = holder => {
    const n = texture(holder.value || fb)
    n.onRenderUpdate(() => holder.value || fb)
    return n
  }
  const deckGrain = bindTex(uniforms.deckGrain)
  const deckStencils = bindTex(uniforms.deckStencils)
  const deckMirror = bindTex(uniforms.deckMirror)
  const deckProjection = bindU(uniforms.deckProjection)
  const deckExtent = bindU(uniforms.deckExtent, new Vector2(DECK_X * 2, DECK_Z * 2))
  const deckWind = bindU(uniforms.deckWind, new Vector2())
  const deckTeam = bindU(uniforms.deckTeam, new Color())
  const deckClaimant = bindU(uniforms.deckClaimant, new Color())
  const deckClock = bindU(uniforms.deckClock, 0)
  const deckPoint = bindU(uniforms.deckPoint, 1)
  const deckWet = bindU(uniforms.deckWet, 0)
  const deckRain = bindU(uniforms.deckRain, 0)
  const deckNight = bindU(uniforms.deckNight, 0)
  const deckReflection = bindU(uniforms.deckReflection, 0)
  const deckClaim = bindU(uniforms.deckClaim, 0)
  const deckFight = bindU(uniforms.deckFight, 0)

  const vDeckXZ = varyingProperty('vec2', 'vDeckSurfaceXZ')
  const deckHash = Fn(([p]) => {
    const a = fract(p.xyx.mul(vec3(0.1031, 0.11369, 0.13787))).toVar()
    a.addAssign(dot(a, a.yzx.add(19.19)))
    return fract(a.x.add(a.y).mul(a.z))
  })
  const depression = Fn(([p]) => {
    const cell = floor(p)
    const u0 = fract(p)
    const u = u0.mul(u0).mul(float(3.0).sub(u0.mul(2.0)))
    const along = mix(
      vec2(deckHash(cell), deckHash(cell.add(vec2(0.0, 1.0)))),
      vec2(deckHash(cell.add(vec2(1.0, 0.0))), deckHash(cell.add(1.0))),
      u.x,
    )
    return mix(along.x, along.y, u.y)
  })
  const stripe = (d, radius, aa) => float(1.0).sub(smoothstep(max(0.0, radius.sub(aa)), radius.add(aa), abs(d)))
  const rib = (x, period) => abs(mod(x.add(period * 0.5), period).sub(period * 0.5))
  const raindrops = Fn(([p, time]) => {
    const tile = floor(p)
    const h = deckHash(tile)
    const age = fract(time.mul(1.62).add(h.mul(7.0)))
    const centre = vec2(0.34).add(vec2(h, fract(h.mul(9.31))).mul(0.32))
    const v = fract(p).sub(centre)
    const radius = length(v)
    const d = radius.sub(age.mul(0.32)).mul(40.0)
    return v.div(max(0.02, radius)).mul(float(1.0).sub(age)).mul(cos(d.mul(2.0))).mul(exp(d.mul(d).mul(-0.19)))
  })

  const material = new WebGPU.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0.13 })
  material.positionNode = Fn(() => {
    vDeckXZ.assign(positionGeometry.xz)
    return positionLocal
  })()
  const p = vDeckXZ
  const aa = max(0.002, length(fwidth(p)).mul(0.5))
  const detail = float(1.0).sub(smoothstep(0.035, 0.17, aa))
  const aggregates = deckGrain.sample(p.mul(0.195)).rgb
  const fine = aggregates.g
  const mottling = deckGrain.sample(p.mul(vec2(0.028, 0.041))).rgb
  const streaks = deckGrain.sample(p.mul(vec2(0.064, 0.24)).add(0.34)).r
  const fineNoise = depression(p.mul(vec2(1.38, 1.92)).add(4.7))
  const level = depression(p.mul(vec2(0.19, 0.34)).add(12.0)).mul(0.58)
    .add(depression(p.mul(vec2(0.56, 0.88))).mul(0.28))
    .add(fineNoise.mul(0.14))
    .add(mottling.g.sub(0.24).mul(0.44))
    .add(streaks.sub(0.24).mul(0.18))
    .add(fine.sub(0.24).mul(0.16))
  const damp = smoothstep(0.24, 0.76, level.add(deckWet.sub(0.58).mul(0.52)))
  const puddle = smoothstep(0.52, 0.78, level.add(deckWet.sub(0.58).mul(0.54)).add(fineNoise.sub(0.5).mul(0.14)))
  const wetness = mix(0.03, 1.0, deckWet)
  const waterRaw = puddle.mul(smoothstep(0.02, 0.55, deckWet))
  const r = length(p)
  const panelU = p.add(2.0)
  const panel = panelU.sub(floor(panelU.div(4.0)).mul(4.0)).sub(2.0)
  const tile = deckHash(floor(p.add(2.0).mul(0.25)))
  const edge = vec2(2.0).sub(abs(panel))
  const seam = min(edge.x, edge.y)
  const dark = stripe(seam, float(0.017), aa)
  const rim = stripe(seam.sub(0.036), float(0.012), aa)
  const tarnish = float(1.0).sub(smoothstep(0.01, 0.26, seam)).mul(float(0.23).add(tile.mul(0.77)))
  const hole = abs(panel).sub(vec2(1.72))
  const d = length(hole)
  const bolt = panel.x.mul(panel.y).greaterThan(0.0).select(float(0.086), float(0.052))
  const socket = stripe(d, bolt, aa)
  const collar = stripe(d.sub(bolt).sub(0.014), float(0.016), aa)
  const stud = stripe(d, bolt.mul(0.56), aa)

  const trench = vec2(rib(p.x.add(16.0), 32.0), rib(p.y, 16.0))
  const drainAxis = trench.x.lessThan(trench.y).select(p.y, p.x)
  const drain = min(trench.x, trench.y)
  const grate = stripe(drain, float(0.34), aa).mul(smoothstep(11.8, 12.1, r))
  const fin = stripe(rib(drain, 0.115), float(0.023), aa)
  const joint = stripe(rib(drainAxis, 1.36), float(0.052), aa)
  const screw = stripe(rib(drainAxis, 1.36), float(0.018), aa).mul(stripe(drain.sub(0.23), float(0.021), aa))
  const steel = vec3(0.019, 0.027, 0.038).add(vec3(mix(0.39, fin, detail).mul(0.092).add(joint.mul(0.064)).sub(screw.mul(0.058))))
  const water = waterRaw.mul(float(1.0).sub(grate.mul(0.83)))

  const baseColor = Fn(() => {
    const base = aggregates.mul(vec3(0.68, 0.81, 0.94)).mul(tile.mul(0.18).add(0.88))
      .mul(float(0.84).add(mottling.g.mul(0.64)).add(streaks.mul(0.21))).toVar()
    base.assign(mix(base, vec3(0.155, 0.09, 0.045), tarnish.mul(0.54)))
    base.mulAssign(float(0.96).add(smoothstep(0.05, 0.31, streaks).mul(0.10)))
    base.mulAssign(float(1.0).sub(wetness.mul(0.16)).sub(damp.mul(0.17)).sub(waterRaw.mul(0.13)))
    const stencilRaw = deckStencils.sample(p.div(deckExtent).mul(vec2(1.0, -1.0)).add(0.5))
    const wear = smoothstep(0.105, 0.208, fine.mul(0.64).add(streaks.mul(0.36)))
    const guide = smoothstep(11.96, 12.2, abs(p.y)).mul(float(1.0).sub(smoothstep(58.9, 59.1, abs(p.y))))
    const stencil = mix(stencilRaw, vec4(0.89, 0.49, 0.064, 1.0), stripe(abs(p.x).sub(0.23), float(0.076), aa).mul(guide))
    base.assign(mix(base, stencil.rgb.mul(float(0.47).add(fine.mul(1.18))).mul(float(1.0).sub(waterRaw.mul(0.36))), stencil.a.mul(wear)))
    base.mulAssign(float(1.0).sub(dark.mul(0.81).mul(detail)))
    base.addAssign(vec3(rim.mul(0.105).mul(detail)))
    base.assign(mix(base, vec3(0.026), socket.mul(detail)))
    base.addAssign(vec3(collar.mul(0.21).add(stud.mul(0.096))).mul(detail))
    base.mulAssign(float(1.0).sub(stripe(hole.x.sub(hole.y), float(0.015), aa).mul(stud).mul(detail).mul(0.68)))
    return mix(base, steel, grate)
  })()

  const slopeNode = Fn(() => {
    const slope = vec2(streaks.sub(0.2), mottling.g.sub(0.2)).mul(0.09)
      .add(aggregates.rg.sub(vec2(0.21, 0.20)).mul(0.22).mul(float(1.0).sub(water.mul(0.68))))
      .add(panel.greaterThanEqual(0.0).select(vec2(1.0), vec2(-1.0)).mul(vec2(stripe(edge.x.sub(0.024), float(0.022), aa), stripe(edge.y.sub(0.024), float(0.022), aa))).mul(0.19).mul(detail))
      .toVar()
    If(deckRain.greaterThan(0.02).and(detail.greaterThan(0.05)), () => {
      slope.addAssign(raindrops(p.mul(1.68), deckClock).mul(deckRain).mul(detail).mul(0.18))
      slope.addAssign(deckGrain.sample(p.mul(0.48).sub(deckWind.mul(deckClock.mul(0.035)))).level(0).rg.sub(0.2).mul(deckRain).mul(0.09))
    })
    return slope
  })()

  const vm3 = mat3(cameraViewMatrix[0].xyz, cameraViewMatrix[1].xyz, cameraViewMatrix[2].xyz)
  const deckNormalView = normalize(vm3.mul(vec3(slopeNode.x, 1.0, slopeNode.y)))

  const emissiveAndRefl = Fn(() => {
    const phase = atan(p.x, p.y.add(1e-5)).div(6.2831853).add(0.5)
    const chase = pow(fract(phase.mul(6.0).sub(deckClock.mul(0.55))), 6.0)
    const flash = deckFight.mul(float(0.5).add(sin(deckClock.mul(10.0)).mul(0.5)))
    const team = mix(deckTeam, vec3(1.0, 0.51, 0.07), flash.mul(0.7))
    const line = stripe(r.sub(11.0), float(0.1), aa)
    const glow = exp(abs(float(11.0).sub(r)).mul(-3.8))
    const ticks = stripe(rib(phase.mul(72.0), 1.0), float(0.087), min(0.06, aa)).mul(stripe(abs(r.sub(10.7)), float(0.095), aa))
    const fill = stripe(r.sub(10.34), float(0.095), aa).mul(step(phase, deckClaim))
    const strip = stripe(abs(p.x).sub(5.88), float(0.052), aa).mul(stripe(rib(p.y, 4.0), float(0.35), aa))
    const beacon = stripe(abs(p.x).sub(45.2), float(0.083), aa).mul(stripe(rib(p.y, 4.0), float(0.25), aa))
    const em = team.mul(line.mul(float(1.8).add(chase.mul(1.8))).add(glow.mul(float(0.42).add(chase.mul(0.45)))).add(ticks.mul(0.75)))
      .add(deckClaimant.mul(fill).mul(2.0)).mul(deckPoint)
      .add(vec3(0.35, 0.76, 1.0).mul(strip).mul(smoothstep(13.0, 16.0, abs(p.y))).mul(float(1.55).add(deckNight)))
      .add(vec3(1.0, 0.48, 0.16).mul(beacon).mul(float(2.0).add(deckNight))).toVar()
    If(deckReflection.greaterThan(0.001).and(water.greaterThan(0.025)), () => {
      const clip = deckProjection.mul(vec4(p.x, 0.0, p.y, 1.0))
      const scr = clip.xy.div(max(clip.w, 0.01)).add(slopeNode.mul(0.38))
      const bounds = min(scr, vec2(1.0).sub(scr))
      const mask = smoothstep(0.005, 0.09, min(bounds.x, bounds.y))
      const viewDir = normalize(positionView.negate())
      const grazing = float(1.0).sub(clamp(dot(deckNormalView, viewDir), 0.0, 1.0))
      const fresnel = float(0.15).add(pow(grazing, 3.0).mul(0.74))
      em.addAssign(deckMirror.sample(scr).level(0).rgb.mul(mask.mul(fresnel).mul(water).mul(deckReflection)))
    })
    return em
  })()

  void normalView
  material.colorNode = baseColor
  material.roughnessNode = clamp(mix(float(0.80).sub(wetness.mul(0.25)).sub(damp.mul(0.16)), 0.11, water).add(fine.sub(0.16).mul(0.22)).add(grate.mul(0.13)), 0.105, 0.94)
  material.metalnessNode = float(0.13).add(grate.mul(0.3)).add(socket.mul(0.24).mul(detail))
  material.normalNode = deckNormalView
  material.emissiveNode = emissiveAndRefl
  material.userData.tslUniforms = uniforms
  return material
}

// Keep the standard light/shadow and image-based lighting paths. Only the
// shipyard finish and reflected layer need a custom surface model.
const surface = /* glsl */ `
varying vec2 deckXZ;
uniform sampler2D deckStencils, deckGrain, deckMirror;
uniform mat4 deckProjection;
uniform vec2 deckExtent, deckWind;
uniform vec3 deckTeam, deckClaimant;
uniform float deckPoint, deckClock, deckWet, deckRain, deckNight, deckReflection, deckClaim, deckFight;

${deckDrops}
float depression(vec2 p) {
  vec2 cell = floor(p), u = fract(p);
  u = u*u*(3.-2.*u);
  vec2 along = mix(vec2(deckHash(cell),deckHash(cell+vec2(0.,1.))),
                   vec2(deckHash(cell+vec2(1.,0.)),deckHash(cell+1.)),u.x);
  return mix(along.x,along.y,u.y);
}
float stripe(float d, float radius, float aa) {
  return 1.-smoothstep(max(0.,radius-aa),radius+aa,abs(d));
}
float rib(float x, float period) {
  return abs(mod(x+.5*period,period)-.5*period);
}
// A circular depression spreads across standing water, then dissipates.
vec2 raindrops(vec2 p, float time) {
  vec2 tile = floor(p);
  float age = deckDropAge(tile,time);
  vec2 v = fract(p) - deckDropCentre(tile);
  float radius = length(v);
  float d = (radius - age*.32)*40.;
  return v/max(.02,radius) * (1.-age)*cos(d*2.) * exp(-d*d*.19);
}
`

const paint = /* glsl */ `
vec2 p = deckXZ;
float aa = max(.002, .5*length(fwidth(p)));
float detail = 1.-smoothstep(.035,.17,aa);
vec2 surfaceUV = p * .195;
vec3 aggregates = texture2D(deckGrain,surfaceUV).rgb;
float fine = aggregates.g;
vec3 mottling = texture2D(deckGrain,p*vec2(.028,.041)).rgb;
float streaks = texture2D(deckGrain,p*vec2(.064,.24)+.34).r;
float fineNoise = depression(p*vec2(1.38,1.92)+4.7);
float level = depression(p*vec2(.19,.34)+12.)*.58
  + depression(p*vec2(.56,.88))*.28
  + fineNoise*.14
  + (mottling.g-.24)*.44 + (streaks-.24)*.18 + (fine-.24)*.16;
// A shallow depression retains water after the rain has passed. Keep
// a fragmented waterline over the slab instead of a full mirror.
float damp = smoothstep(.24,.76,level+.52*(deckWet-.58));
float puddle = smoothstep(.52,.78,level+.54*(deckWet-.58)+(fineNoise-.5)*.14);
float wetness = mix(.03,1.,deckWet);
float water = puddle * smoothstep(.02,.55,deckWet);
float r = length(p);
vec2 panel = mod(p+2.,4.)-2.;
float tile = deckHash(floor((p+2.)*.25));
vec2 edge = 2.-abs(panel);
float seam = min(edge.x,edge.y);
float dark = stripe(seam,.017,aa);
float rim = stripe(seam-.036,.012,aa);
float tarnish = (1.-smoothstep(.01,.26,seam)) * (.23+.77*tile);
vec2 hole = abs(panel)-vec2(1.72);
float d = length(hole);
float bolt = (panel.x*panel.y>0.) ? .086 : .052;
float socket = stripe(d,bolt,aa);
float collar = stripe(d-bolt-.014,.016,aa);
float stud = stripe(d,bolt*.56,aa);

vec3 base = aggregates * vec3(.68,.81,.94) * (tile*.18+.88);
base *= .84 + mottling.g*.64 + streaks*.21;
base = mix(base,vec3(.155,.09,.045),tarnish*.54);
base *= .96+smoothstep(.05,.31,streaks)*.10;
base *= 1.-wetness*.16-damp*.17-water*.13;
vec4 stencil = texture2D(deckStencils, p / deckExtent * vec2(1.,-1.)+.5);
float wear = smoothstep(.105,.208,fine*.64+streaks*.36);
float guide = smoothstep(11.96,12.2,abs(p.y)) * (1.-smoothstep(58.9,59.1,abs(p.y)));
stencil = mix(stencil,vec4(.89,.49,.064,1.),stripe(abs(p.x)-.23,.076,aa)*guide);
base = mix(base, stencil.rgb * (.47+fine*1.18) * (1.-water*.36), stencil.a * wear);
base *= 1. - .81*dark*detail;
base += vec3(rim*.105*detail);
base = mix(base, vec3(.026), socket*detail);
base += vec3(.21*collar + .096*stud) * detail;
base *= 1. - .68*stripe(hole.x-hole.y,.015,aa)*stud*detail;

// Recessed steel trench drains and cross bracing catch the low sun.
vec2 trench = vec2(rib(p.x+16.,32.),rib(p.y,16.));
float drainAxis = trench.x<trench.y ? p.y : p.x;
float drain = min(trench.x,trench.y);
float grate = stripe(drain,.34,aa)*smoothstep(11.8,12.1,r);
float fin = stripe(rib(drain,.115),.023,aa);
float joint = stripe(rib(drainAxis,1.36),.052,aa);
float screw = stripe(rib(drainAxis,1.36),.018,aa)*stripe(drain-.23,.021,aa);
vec3 steel = vec3(.019,.027,.038) + vec3(.092*mix(.39,fin,detail)+.064*joint-.058*screw);
base = mix(base,steel,grate);
water *= 1.-grate*.83;
diffuseColor.rgb = base;
`

const finish = /* glsl */ `
roughnessFactor = mix(.80-.25*wetness-.16*damp,.11,water);
roughnessFactor += (fine-.16)*.22 + grate*.13;
roughnessFactor = clamp(roughnessFactor,.105,.94);
metalnessFactor = .13 + .3*grate + socket*.24*detail;
`

const bump = /* glsl */ `
vec2 slope = vec2(streaks-.2,mottling.g-.2)*.09;
slope += (aggregates.rg-vec2(.21,.20)) * .22 * (1.-water*.68);
slope += sign(panel) * vec2(stripe(edge.x-.024,.022,aa),stripe(edge.y-.024,.022,aa))*.19*detail;
if(deckRain>.02 && detail>.05) {
  slope += raindrops(p*deckDropScale,deckClock) * deckRain * detail * .18;
  slope += (texture2D(deckGrain, p*.48-deckWind*deckClock*.035).rg-.2)*deckRain*.09;
}
normal = normalize(mat3(viewMatrix) * vec3(slope.x,1.,slope.y));
`

const projection = /* glsl */ `
if (deckReflection>.001 && water>.025) {
  vec4 clip = deckProjection * vec4(p.x,0.,p.y,1.);
  vec2 screen = clip.xy / max(clip.w,.01) + slope * .38;
  vec2 bounds = min(screen,1.-screen);
  float mask = smoothstep(.005,.09,min(bounds.x,bounds.y));
  float grazing = 1.-clamp(dot(normal, normalize(vViewPosition)),0.,1.);
  float fresnel = .15+.74*pow(grazing,3.);
  vec3 reflection = texture2D(deckMirror,screen).rgb;
  outgoingLight = mix(outgoingLight, reflection, mask*fresnel*water*deckReflection);
}

// The paint under the capture path remains visible through the projected
// light. The inner arc shows the incoming claimant even before a flip.
float phase = atan(p.x,p.y+1e-5) / 6.2831853 + .5;
float chase = pow(fract(phase*6.-deckClock*.55),6.);
float flash = deckFight * (.5 + .5*sin(deckClock*10.));
vec3 team = mix(deckTeam,vec3(1.,.51,.07),flash*.7);
float line = stripe(r-11.,.1,aa);
float glow = exp(-abs(11.-r)*3.8);
float ticks = stripe(rib(phase*72.,1.),.087,min(.06,aa))*stripe(abs(r-10.7),.095,aa);
float fill = stripe(r-10.34,.095,aa)*step(phase,deckClaim);
float strip = stripe(abs(p.x)-5.88,.052,aa)*stripe(rib(p.y,4.),.35,aa);
float beacon = stripe(abs(p.x)-45.2,.083,aa)*stripe(rib(p.y,4.),.25,aa);
outgoingLight += deckPoint * team * (line*(1.8+chase*1.8)+glow*(.42+chase*.45)+ticks*.75);
outgoingLight += deckPoint * deckClaimant * fill * 2.;
outgoingLight += vec3(.35,.76,1.) * strip * smoothstep(13.,16.,abs(p.y)) * (1.55+deckNight);
outgoingLight += vec3(1.,.48,.16) * beacon * (2.+deckNight);
`

export function deckSurface(texture, mirror, paintMap) {
  // The caller owns the source texture. Wrapping and disposal stay local.
  const grain = texture.clone()
  grain.wrapS = grain.wrapT = RepeatWrapping
  grain.anisotropy = 4
  grain.needsUpdate = true
  const uniforms = {
    deckGrain: {value:grain}, deckStencils: {value:paintMap},
    deckMirror: {value:mirror.texture}, deckProjection: {value:mirror.matrix},
    deckExtent: {value:new Vector2(DECK_X*2,DECK_Z*2)}, deckWind: {value:new Vector2()},
    deckTeam: {value:new Color()}, deckClaimant: {value:new Color()}, deckClock: {value:0},
    deckPoint:{value:1}, deckWet: {value:0}, deckRain: {value:0}, deckNight: {value:0},
    deckReflection: {value:0}, deckClaim: {value:0}, deckFight: {value:0},
  }
  const rt = tslRt()
  if (rt) {
    const material = makeDeckSurfaceNodeMaterial(rt, uniforms)
    return {
      material, uniforms,
      dispose(){ paintMap.dispose(); grain.dispose(); material.dispose() },
    }
  }
  const material = new MeshStandardMaterial()
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms,uniforms)
    shader.vertexShader = 'varying vec2 deckXZ;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n deckXZ = position.xz;')
    shader.fragmentShader = surface + shader.fragmentShader
      .replace('#include <map_fragment>',paint)
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\n'+finish)
      .replace('#include <normal_fragment_maps>',bump)
      .replace('#include <opaque_fragment>',projection+'\n#include <opaque_fragment>')
  }
  return {
    material, uniforms,
    dispose(){ paintMap.dispose(); grain.dispose(); material.dispose() },
  }
}
