import {
  Color, MeshStandardMaterial, RepeatWrapping, Vector2,
} from 'three'
import { deckDrops } from './rain-field.mjs'
import { DECK_X, DECK_Z } from './map.mjs'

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
