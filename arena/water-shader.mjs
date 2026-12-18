import {stormGlitter} from './storm-light.mjs'
import {waveGLSL} from './water-height.mjs'
import {shoreWidth, shoreDepth, shoreRadius} from './water-textures.mjs'

const common = `
uniform vec2 uWind;
uniform float uTime;
uniform float uRain;
varying vec3 vWorld;
varying vec3 vWake;
${waveGLSL}
`

export const vertexShader = `
${common}
uniform vec4 uJet;
uniform sampler2D uField;
uniform vec3 uPatch;
#include <fog_pars_vertex>
void main() {
  vec3 p = position + modelMatrix[3].xyz;
  vec3 jet = harbourJet(p.xz, uJet);
  float height = harbourWave(p.xz, uTime, uWind, uRain).x + jet.x;
  vWake = vec3(jet.yz,0.);
  if (uPatch.z > 0.) {
    vec2 uv = (p.xz-uPatch.xy) * uPatch.z;
    vec2 edge = min(uv,1.-uv);
    float weight = smoothstep(.016,.11,min(edge.x,edge.y));
    vec4 field = texture2D(uField,uv);
    height += clamp((field.a-.501961)*.138, -.024,.024) * weight;
    vWake.xy += (field.rg-.501961) * (.5183*weight);
    vWake.z += field.b * (.135*weight);
  }
  float fade = harbourFade(p.xz - cameraPosition.xz);
  p.y = mix(-3., height, fade);
  vWorld = p;
  vWake *= fade;
  vec4 mvPosition = viewMatrix * vec4(p, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const fragmentShader = `
${common}
uniform vec3 uSun;
uniform float uCloud;
uniform float uNight;
uniform float uFlash;
uniform vec3 uStrike;
${stormGlitter}
uniform vec2 uDrift;
uniform sampler2D uSlopes;
uniform sampler2D uBubbles;
uniform sampler2D uEdge;
uniform sampler2D uMirror;
uniform sampler2D uMirrorDepth;
uniform sampler2D uSky;
uniform mat4 uMirrorMatrix;
uniform vec4 uDepthRow;
uniform vec4 uDelta;
uniform bool uReflected;
uniform bool uHasSky;
#include <common>
#include <fog_pars_fragment>

vec2 raindrop(vec2 uv) {
  vec2 cell = floor(uv);
  vec3 hash = fract(vec3(cell.xyx)*vec3(.1074,.1137,.0981));
  hash += dot(hash, hash.yzx + 24.172);
  vec3 random = fract((hash.xxy + hash.yzz) * hash.zyx);
  vec2 delta = fract(uv) - .5 + (random.xy-.5)*.21;
  float age = fract(uTime * 1.63 + random.z);
  float r = length(delta);
  float f = (r - age*.38)*32.;
  float envelope = max(0., 1. - f*f*.132) * (1.-age);
  return delta / max(.002, r) * envelope * sin(f*1.37);
}

vec3 skyLight(vec3 ray) {
  float elevation = max(.018,ray.y);
  vec3 sky = mix(vec3(.76,.86,.92),vec3(.12,.4,.78),smoothstep(0.,.65,elevation));
  if (uHasSky) {
    // Match the dome's longitude and crop off the land at its waterline.
    vec2 uv = equirectUv(ray);
    uv.x = fract(uv.x+.308+uDrift.x*.00067);
    uv.y = clamp((uv.y-.5)*.94248+.544,.545,.995);
    sky = textureLod(uSky,uv,2.).rgb;
  }
  float sun = max(0.,dot(ray,uSun));
  vec3 dusk = mix(vec3(.7,.204,.092),vec3(.12,.12,.24),smoothstep(.02,.58,elevation));
  dusk += vec3(1.,.43,.185)*pow(sun,13.);
  sky = mix(sky*vec3(.73,.95,1.04),dusk,smoothstep(.04,.7,uNight));
  sky = mix(sky,vec3(.04,.075,.15),smoothstep(.72,1.,uNight));
  sky = mix(sky,vec3(.085,.132,.181),uCloud);
  return sky * (.49+.51*smoothstep(.01,.33,elevation)) + vec3(.14,.17,.25) * uFlash;
}

vec3 reflections(vec3 incoming, vec3 n, float rough) {
  vec3 ray = reflect(incoming,n);
  if (!uReflected) return skyLight(ray);
  vec4 p = uMirrorMatrix * vec4(vWorld.x,-3.,vWorld.z,1.);
  if (p.w < .001) return skyLight(ray);
  // Recover the fraction of path from the eye to the surface using the
  // oblique depth buffer. Correct only the remaining path on skipped frames.
  if (dot(uDelta,uDelta) > .000001) {
    vec2 at = p.xy/p.w;
    float depth = texture2D(uMirrorDepth,at).r;
    float ratio = clamp(p.w * dot(uDepthRow,vec4(at,depth,1.)),0.,1.);
    p += uDelta * (1.-ratio);
  }
  vec2 shear = (viewMatrix * vec4(n.x,0.,n.z,0.)).xy;
  float face = dot(n.xz,incoming.xz);
  vec2 bend = vec2(-shear.x*(.085-.18*incoming.y),face*.335+shear.y*.19);
  vec2 uv = p.xy / max(.001,p.w) + bend;
  vec2 margin = min(uv,1.-uv);
  float coverage = smoothstep(0.,.053,min(margin.x,margin.y));
  // Preserve long strips of light at night without individual window pixels
  // strobing as the high-frequency normals sweep past the horizon.
  float lod = .24 + .72*rough;
  vec3 mirror = textureLod(uMirror,uv,lod).rgb;
  if (uNight > .05) {
    vec2 blur = vec2(0.,.0035+rough*.0025);
    vec3 spill = textureLod(uMirror,uv+blur,1.35).rgb + textureLod(uMirror,uv-blur,1.35).rgb;
    mirror = mix(mirror,spill*.5,.29*uNight);
  }
  if (coverage>=.999) return mirror;
  return mix(skyLight(ray),mirror,coverage);
}

float ggx(float ndh,float alpha) {
  float aa = alpha*alpha;
  float f = 1.-ndh*ndh*(1.-aa);
  return aa / max(.0000001,3.14159*f*f);
}

// Thin, breaking crests admit more backlight than the long optical path
// through a trough. The red band is attenuated first by the water column.
vec3 transmission(vec3 n,vec3 ray,float crest,float eddy,float edge) {
  vec3 incident = refract(-uSun,n,.7502);
  vec3 eye = refract(ray,n,.7502);
  float path = (1.84-1.36*crest) * (1./max(.43,-incident.y)+1./max(.49,-eye.y));
  vec3 trans = exp(-vec3(.97,.53,.44)*path);
  float forward = pow(max(0.,dot(uSun,ray)),4.);
  vec3 scatter = mix(vec3(.032,.079,.091),vec3(.041,.117,.114),eddy+.1*edge);
  scatter *= (.56+.31*max(0.,dot(n,uSun))+.49*crest);
  scatter += trans * vec3(.049,.137,.164) * (.36+1.86*forward);
  return scatter * (1.-.61*uCloud)*(1.-.78*uNight) + vec3(.027,.034,.045)*uFlash;
}

void main() {
  vec2 xz = vWorld.xz;
  vec3 ray = vWorld - cameraPosition;
  float dist = max(length(ray),.001);
  ray /= dist;
  vec2 dx = dFdx(xz), dy = dFdy(xz);
  float footprint = max(length(dx),length(dy));
  float speed = max(length(uWind),.001), wind = clamp(speed/15.,0.,1.);
  vec2 dir = uWind/speed;
  float rough = .22+.42*wind+.36*uRain;
  // Keep long wave fronts visible from the air. Their frequencies drop out
  // at the pixel footprint, independently of the near geometry tessellation.
  vec3 swell = vWake;
  if (footprint<4.4) swell += harbourSpectrum(xz,uTime,uWind,uRain,footprint).yzw;
  vec4 current = texture2D(uSlopes,(xz-.83*uDrift)*.0027,2.);
  vec4 low = texture2D(uSlopes,(xz-1.54*uDrift)*vec2(.018,.011)+(current.rg-.5)*.145);
  vec2 local = xz + (low.rg-.5)*.61;
  // Fixed directions prevent a gust rotating the whole surface under boats.
  mat2 windFrame = mat2(.943,.333,-.333,.943);
  mat2 crossFrame = mat2(.84,-.543,.543,.84);
  vec4 chop = texture2D(uSlopes,windFrame*(local-uDrift)*vec2(.119,.062),-.26);
  vec4 cap = texture2D(uSlopes,crossFrame*(local-.57*uDrift)*vec2(.26,.181),-.36);
  vec4 lace = texture2D(uSlopes,(xz+.29*uDrift)*vec2(.62,.43),-.26);
  vec2 fine = texture2D(uSlopes,(xz.yx-.14*uDrift.yx)*vec2(2.17,1.61)).gr-.5;
  vec2 slope = (chop.rg-.5)*windFrame*vec2(.31,.22) + (cap.rg-.5)*crossFrame*.195;
  slope += (current.rg-.5)*.125*smoothstep(.21,2.,footprint);
  slope += (low.rg-.5)*.19 + (lace.rg-.5)*.122 + fine*.14;
  if (uRain > .01 && dist < 24.) {
    vec2 drip = raindrop(xz*1.6) + raindrop(xz*2.34+37.6);
    slope += drip*uRain*.21*(1.-smoothstep(8.,24.,dist));
  }

  // A returning front travels out of the seawall. Recover the wall normal
  // from the screen gradients so the backwash follows each actual pier.
  float edge = texture2D(uEdge,xz/vec2(${shoreWidth}.,${shoreDepth}.)+.5,-.5).r;
  float wall = (1.-edge)*${shoreRadius}.;
  vec2 grad = dy.yx*dFdx(wall) - dx.yx*dFdy(wall);
  float surge = 0.;
  slope = slope*(.58+.84*rough) + swell.xy;
  if (edge > 0.) {
    grad = grad*vec2(1.,-1.)*sign(dx.x*dy.y-dx.y*dy.x)/max(.000001,length(grad));
    float run = 2.9*wall - 2.18*uTime + low.a*3.8 + swell.z*2.4;
    float wash = edge*edge*(.56+.44*abs(dot(grad,dir)));
    float impact = .45+.39*sin(run)+.27*sin(run*.71+chop.a*4.);
    surge = wash*(.39+.34*rough+.57*impact);
    slope += grad*wash*cos(run)*(.074+.105*rough);
  }

  vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
  float facing = clamp(dot(-ray,n),0.,1.);
  float fresnel = .022+.88*pow(1.-facing,5.);
  float ridge = swell.z+(chop.a-.5)*.24+(low.a-.5)*.14;
  float crest = smoothstep(-.15,.24,ridge-.24*dot(dir,slope));
  vec3 body = transmission(n,ray,crest,current.a,edge);
  vec3 reflected = reflections(ray,n,rough);
  float dusk = smoothstep(.04,.7,uNight)*(1.-smoothstep(.72,1.,uNight));
  body *= mix(vec3(1.),vec3(1.39,.85,.91),dusk);
  vec3 water = mix(body,reflected,min(.94,.067+.73*fresnel+.097*uNight-.105*dusk));
  water *= 1.-.32*edge*edge;

  // Specular glints sit inside a dim broader lobe. Widen the distribution
  // with the same projected footprint that filters the disappearing waves.
  vec3 h = normalize(uSun-ray);
  float ndh = max(0.,dot(n,h));
  float alpha = .011+.014*rough+.037*smoothstep(.12,2.6,footprint);
  float spec = .83*ggx(ndh,alpha) + .17*ggx(ndh,.057+rough*.036);
  float moon = smoothstep(.72,1.,uNight);
  vec3 warmth = mix(vec3(1.,.89,.69),vec3(1.,.68,.45),uNight);
  warmth = mix(warmth,vec3(.57,.74,1.)*.48,moon);
  float light = max(.0,dot(n,uSun));
  float lit = smoothstep(.012,.145,light)*(1.-.986*uCloud)*(1.-.59*uNight);
  // Dark reflected geometry occludes a grazing sunset, leaving the broken
  // silhouette of the waterfront in the path of the glitter.
  float exposed = smoothstep(.022,.31,dot(reflected,vec3(.25,.62,.13)));
  lit *= mix(1.,.066+.934*exposed,smoothstep(.44,.72,uNight));
  water += warmth*spec*(.009+.073*fresnel)*lit;
  water += 3.2*reflectedStrike(vWorld,n,ray,uStrike,uFlash);

  // Wind tears thin foam off the downwind slope. Broader bluish residue
  // survives behind the breaking line, with finer holes at the foamy edge.
  vec2 flow = xz - uDrift*.42 + (cap.gr-.5)*.23 + (lace.rg-.5)*.09 + swell.xy*.36;
  vec2 dxFlow = dFdx(flow), dyFlow = dFdy(flow);
  float grain = (cap.a-.5)*.5+(lace.a-.5)*.53;
  float lip = ridge - .36*dot(slope,dir) + grain*.44;
  float seam = surge + ridge*.63 + grain*.8;
  // The pore noise can add at most .09 to the grain. Skip two samples when
  // that still cannot reach either foam threshold. Pass gradients explicitly
  // because adjacent fragments can take different branches at the boundary.
  if (dist<590. && (lip>.13 || seam>.208)) {
    vec2 cell = vec2(.186,.128);
    vec4 pockets = textureGrad(uBubbles,windFrame*flow*cell,
      windFrame*dxFlow*cell*.801,windFrame*dyFlow*cell*.801);
    vec4 pores = textureGrad(uBubbles,crossFrame*flow*.61,
      crossFrame*dxFlow*.542,crossFrame*dyFlow*.542);
    float noise = (pockets.b-.5)*.18;
    float bubbles = pockets.r*.54 + pores.r*.46;
    float density = clamp(.14+bubbles+.38*(grain+noise)+(pores.g-.46)*.55,0.,1.);
    lip += noise*.44;
    seam += noise*.8;
    float broken = smoothstep(.18,.34,lip)*(.09+.51*rough+.39*uRain);
    float breaker = smoothstep(.57,1.01,seam);
    float film = smoothstep(.28,.87,seam)*.32 + smoothstep(.17,.37,lip)*.17;
    float foam = clamp((max(broken,breaker)+film)*density*1.32,0.,.9)*(1.-smoothstep(124.,590.,dist));
    vec3 white = mix(vec3(.52,.74,.91),warmth,lit*.38);
    float spark = bubbles*light*(1.-uNight)*(.15+min(1.,spec*.031));
    water = mix(water,white*max(.085,.86-.41*uCloud-.64*uNight+.31*uFlash+spark),foam);
  }
  gl_FragColor = vec4(water,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
