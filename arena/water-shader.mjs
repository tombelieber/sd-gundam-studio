import {stormGlitter} from './storm-light.mjs'
import {waveGLSL, harbourImpulseGLSL} from './water-height.mjs'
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
${harbourImpulseGLSL}
uniform vec4 uJet;
uniform sampler2D uField;
uniform vec3 uPatch;
#include <fog_pars_vertex>
void main() {
  vec3 p = position + modelMatrix[3].xyz;
  vec4 jet = harbourJet(p.xz,uJet,uTime);
  vec4 imp = harbourImpulse(p.xz);
  float height = harbourWave(p.xz, uTime, uWind, uRain).x + jet.x + imp.x;
  vWake = jet.yzw + imp.yzw;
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

vec3 reflections(vec3 incoming, vec3 n, float rough, float variance) {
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
  // At a grazing angle a tilted face moves the reflected horizon much more
  // than the bearing of the tower. Keep the same azimuth for each light trail.
  vec2 bend = vec2(-shear.x*(.024-.113*incoming.y),face*.232+shear.y*.132);
  vec2 uv = p.xy / max(.001,p.w) + bend;
  vec2 margin = min(uv,1.-uv);
  float coverage = smoothstep(0.,.043,min(margin.x,margin.y));
  // Filter unresolved normals in the reflected image before a tiny light
  // source can alternate between a single hot pixel and open sky.
  float lod = .44 + .56*rough + min(1.39,variance*14.);
  vec3 mirror = textureLod(uMirror,uv,lod).rgb;
  float diffuse = .42*smoothstep(.16,.92,uNight);
  if (diffuse>.001) {
    vec2 blur = vec2(0.,.005+.005*rough);
    vec3 spill = textureLod(uMirror,uv+blur,lod+1.).rgb + textureLod(uMirror,uv-blur,lod+1.).rgb;
    mirror = mix(mirror,spill*.5,diffuse);
  }
  // The physical sun disk is also present in the sky pass. Compress just
  // its hottest pixels before adding the independently filtered specular.
  float radiance = dot(mirror,vec3(.25,.62,.13));
  mirror /= 1.+.16*max(0.,radiance-1.6);
  if (coverage>=.999) return mirror;
  return mix(skyLight(ray),mirror,coverage);
}

// Integrate a narrow solar disk and its broader halo over unresolved
// facets. Give part of the lost core energy to the halo as the footprint grows.
float filteredSun(float ndh, float variance, float rough, float footprint) {
  float pixel = footprint/(footprint+.31);
  float spread = .107*min(.19,variance) + pixel*mix(.00026,.0026,rough);
  vec2 a = vec2(.012+.021*rough*rough,.054+.067*rough);
  vec2 a2 = a*a + spread;
  float h2 = min(1.,ndh*ndh);
  vec2 d = (1.-h2) + h2*a2;
  float halo = .14+.17*rough;
  float core = (1.-halo)/(1.+2.8*variance+.55*pixel);
  vec2 weights = vec2(core,halo+.3*(1.-halo-core));
  return .318309886*dot(weights,a2/(d*d));
}

// Thin, breaking crests admit more backlight than the long optical path
// through a trough. The red band is attenuated first by the water column.
vec3 transmission(vec3 n,vec3 ray,float crest,float eddy,float edge) {
  vec3 incident = refract(-uSun,n,.7502);
  vec3 eye = refract(ray,n,.7502);
  float path = (1.84-1.36*crest) * (1./max(.43,-incident.y)+1./max(.49,-eye.y));
  vec3 trans = exp(-vec3(.97,.53,.44)*path);
  float forward = pow(max(0.,dot(uSun,ray)),4.);
  vec3 scatter = mix(vec3(.033,.084,.079),vec3(.046,.122,.097),eddy+.1*edge);
  scatter *= (.56+.31*max(0.,dot(n,uSun))+.49*crest);
  scatter += trans * vec3(.049,.137,.164) * (.36+1.86*forward);
  return scatter * (1.-.61*uCloud)*(1.-.78*uNight) + vec3(.027,.034,.045)*uFlash;
}

// A compressed crest rolls forward where the along-wind derivative first
// turns negative. Leave a separate layer of entrained air on its back face.
vec2 windCrest(float compression,float slope,float gale,float band,float grain,float pixel) {
  float fine = 1./(1.+5.*pixel);
  float r = (grain-.5)*fine, b = band-.5;
  float lip = slope+.055;
  float span = .044+.115*pixel;
  float crest = smoothstep(.248-span,.248+span,compression-4.45*lip*lip+.19*b+.081*r);
  crest *= crest*smoothstep(.2,.62,band+.32*r)/(1.+2.2*pixel);
  float streak = smoothstep(.22-.08*pixel,.78+.08*pixel,band);
  float pores = mix(.46,smoothstep(.28,.74,grain),fine);
  float mid = .32-.07*gale, width = .14+.1*pixel;
  float sheet = smoothstep(mid-width,mid+width,compression+.8*slope+.16*b+.08*r);
  sheet *= streak*pores*(.58-.32*crest)/(1.+.5*pixel);
  return vec2(crest,sheet)*smoothstep(.29,.86,gale);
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
  // Keep the long fetch fixed in world space. Gusts advect and strengthen
  // the shorter wave packets without pivoting them around the camera.
  mat2 windFrame = mat2(.943,.333,-.333,.943);
  mat2 crossFrame = mat2(.84,-.543,.543,.84);
  vec2 local = xz + (low.rg-.5)*.54 + (current.rg-.5)*1.25;
  vec4 train = texture2D(uSlopes,windFrame*(local-.84*uDrift)*vec2(.044,.019),-.44);
  vec4 chop = texture2D(uSlopes,windFrame*(local-uDrift)*vec2(.146,.058),-.67);
  vec4 cap = texture2D(uSlopes,crossFrame*(local-.57*uDrift)*vec2(.32,.165),-.58);
  vec2 ripple = xz + (train.rg-.5)*.145;
  vec4 lace = texture2D(uSlopes,crossFrame*(ripple+.27*uDrift)*vec2(.81,.29),-.24);
  vec2 fine = texture2D(uSlopes,windFrame*(ripple-.14*uDrift)*vec2(2.12,.89),.15).rg-.5;
  float exposure = smoothstep(.17,.84,.55*current.a+.45*low.a);
  vec2 slope = ((train.rg-.5)*vec2(.18,.087) + (chop.rg-.5)*vec2(.36,.196))*windFrame;
  slope += (current.rg-.5)*.125*smoothstep(.21,2.,footprint);
  slope += (low.rg-.5)*.165 + (cap.rg-.5)*crossFrame*.235;
  vec2 glitter = (lace.rg-.5)*crossFrame + fine*windFrame*.87;
  slope += glitter*.153;
  slope *= .78+.46*exposure;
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
  slope = slope*(.74+.61*rough) + swell.xy;
  if (edge > 0.) {
    grad = grad*vec2(1.,-1.)*sign(dx.x*dy.y-dx.y*dy.x)/max(.000001,length(grad));
    float run = 2.9*wall - 2.18*uTime + low.a*3.8 + swell.z*2.4;
    float wash = edge*edge*(.56+.44*abs(dot(grad,dir)));
    float impact = .45+.39*sin(run)+.27*sin(run*.71+chop.a*4.);
    surge = wash*(.39+.34*rough+.57*impact);
    slope += grad*wash*cos(run)*(.074+.105*rough);
  }

  vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
  vec3 nx = dFdx(n), ny = dFdy(n);
  float variance = dot(nx,nx)+dot(ny,ny);
  float view = dot(-ray,n);
  float facing = min(1.,.5*(view+sqrt(view*view+.009*rough)));
  float fresnel = .022+.88*pow(1.-facing,5.);
  float ridge = swell.z + (train.a-.5)*.158 + (chop.a-.5)*.198;
  float crest = smoothstep(-.19,.28,ridge+.163*(cap.a-.5)+.107*(lace.a-.5)-.35*dot(dir,slope));
  vec3 body = transmission(n,ray,crest,current.a,edge);
  vec3 reflected = reflections(ray,n,rough,variance);
  float dusk = smoothstep(.04,.7,uNight)*(1.-smoothstep(.72,1.,uNight));
  body *= mix(vec3(1.),vec3(1.39,.85,.91),dusk);
  float reflection = min(.94,.100+.779*fresnel+.161*uNight-.18*dusk);
  vec3 water = mix(body,reflected*(.98+.20*uCloud+.30*uNight-.228*dusk),reflection);
  // Short, upwind faces catch diffuse skylight. Bleed the gain away
  // when the projected footprint has integrated the smaller surface waves.
  float rippled = .097*ridge - dot(dir,.49*glitter+.20*slope);
  float scatter = smoothstep(.061,.48,rippled);
  vec3 air = mix(vec3(.084,.112,.114),vec3(.078,.083,.091),uCloud);
  water += air*scatter*(1.-.96*uNight)*(.74+.26*fresnel);
  water *= 1.-.32*edge*edge;

  vec3 h = (uSun-ray)/max(.001,length(uSun-ray));
  float spec = filteredSun(max(0.,dot(n,h)),variance,rough,footprint);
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
  float seam = surge + edge*(ridge*.63 + grain*.8);
  float front = dot(dir,swell.xy) + (train.r-.5)*.18 + (chop.r-.5)*.093;
  vec2 froth = windCrest(ridge,front,rough,.54*exposure+.46*train.a,.5+grain,min(1.,footprint*.23));
  froth *= 1.-smoothstep(18.,158.,dist);
  if (dist<590. && (froth.x+froth.y>0. || seam>.208)) {
    vec2 cell = vec2(.186,.128);
    vec4 pockets = textureGrad(uBubbles,windFrame*flow*cell,
      windFrame*dxFlow*cell*.801,windFrame*dyFlow*cell*.801);
    vec4 pores = textureGrad(uBubbles,crossFrame*flow*.61,
      crossFrame*dxFlow*.542,crossFrame*dyFlow*.542);
    float noise = (pockets.b-.5)*.18;
    float bubbles = pockets.r*.54 + pores.r*.46;
    float density = clamp(.14+bubbles+.38*(grain+noise)+(pores.g-.46)*.55,0.,1.);
    seam += noise*.8;
    float breaker = smoothstep(.57,1.01,seam);
    float film = smoothstep(.28,.87,seam)*.32 + froth.y*.56;
    float foam = clamp((max(froth.x*.80,breaker)+film)*density*1.32,0.,.9)*(1.-smoothstep(124.,590.,dist));
    vec3 white = mix(vec3(.57,.76,.83),warmth,lit*.38);
    float spark = bubbles*lit*light*(.15+min(1.,spec*.031));
    water = mix(water,white*max(.085,.86-.41*uCloud-.64*uNight+.31*uFlash+spark),foam);
  }
  gl_FragColor = vec4(water,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`
