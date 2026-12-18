import { DataTexture, RGFormat, LinearFilter } from 'three'
import { sites } from './skyline-sites.mjs'
import { landmarks } from './landmarks.mjs'
import { landmarkLot } from './lm-survey.mjs'

// A view of the city from above. Two bytes per sample store the highest
// surveyed roof and a stable material identifier for that building.
const width = 2048, height = 1536, pitch = .625

// Both optional textures are owned by the systems that load them. Keep a
// zero extent when a source is absent or withdrawn to disable its sampler.
export function bindOverlay(sampler,area,layer) {
  const r = layer?.rect
  if (layer?.texture?.isTexture && r?.length===4 &&
      Number.isFinite(r[0]) && Number.isFinite(r[1]) &&
      Number.isFinite(r[2]) && Number.isFinite(r[3]) && r[2]>0 && r[3]>0) {
    sampler.value = layer.texture
    area.value.fromArray(r)
  } else {
    sampler.value = null
    area.value.set(0,0,0,0)
  }
}

export function heightAtlas() {
  const pixels = new Uint8Array(width * height * 2)
  const crossings = []
  function stamp(x,z,top,lot) {
    const u = width*.5 + x/pitch
    const v = height*.5 + z/pitch
    const elevation = Math.min(255, Math.round((top+3)*2))
    const id = (Math.imul(lot[0],19349663) ^ Math.imul(lot[1],83492791)) >>> 24
    let lo = height, hi = 0
    for (let i=6; i<lot.length; i+=2) {
      const y = v + lot[i]/(10*pitch)
      lo = Math.min(lo,y)
      hi = Math.max(hi,y)
    }
    for (let j=Math.max(0,Math.ceil(lo-.5)); j<Math.min(height,hi-.5); j++) {
      const y = (j+.5-v)*(10*pitch)
      crossings.length = 0
      for (let i=5, prev=lot.length-2; i<lot.length; prev=i, i+=2) {
        const y0 = lot[prev+1], y1 = lot[i+1]
        if ((y0 > y) === (y1 > y)) continue
        const t = (y-y0)/(y1-y0)
        const edge = u + (lot[prev] + (lot[i]-lot[prev])*t)/(10*pitch)
        crossings.push(Math.ceil(edge-.5))
      }
      if (crossings.length > 2) crossings.sort((a,b) => a-b)
      else if (crossings[0] > crossings[1]) {
        const a = crossings[1]
        crossings[1] = crossings[0]
        crossings[0] = a
      }
      for (let k=0; k<crossings.length; k+=2) {
        const start = Math.max(0,crossings[k]), last = Math.min(width,crossings[k+1])
        for (let col=start; col<last; col++) {
          const key = 2*(j*width + col)
          if (elevation <= pixels[key]) continue
          pixels[key] = elevation
          pixels[key+1] = id
        }
      }
    }
  }
  for (const {x,z,h,lot} of sites) if (lot[4] >= 0) stamp(x,z,h,lot)
  for (const landmark of landmarks) {
    const {x,z,h,w,d} = landmark
    const a = w*5, b = d*5
    const outline = landmarkLot(landmark)?.lot ??
      [Math.round(x*10),Math.round(z*10),0,0,0,-a,-b,a,-b,a,b,-a,b]
    stamp(x,z,h,outline)
  }
  const map = new DataTexture(pixels,width,height,RGFormat)
  map.name = 'Victoria Harbour • surveyed roof elevations'
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

export const cityLighting = /* glsl */`
uniform sampler2D lots;
uniform sampler2D aerial;
uniform vec4 aerialArea;
uniform sampler2D neon;
uniform vec4 neonArea;

// The orthophoto is north-up and uploaded with flipY. Restrict lookup to
// its surveyed rect. A missing layer leaves procedural surfaces unchanged.
vec3 ortho(vec2 point,vec3 base,float strength) {
  if (aerialArea.z<=0. || strength<=.005) return base;
  vec2 uv = (point-aerialArea.xy)/aerialArea.zw;
  float gap = .5-max(abs(uv.x-.5),abs(uv.y-.5));
  if (gap<=0.) return base;
  vec3 survey = texture2D(aerial,vec2(uv.x,1.-uv.y)).rgb;
  survey = clamp(survey*vec3(1.31,1.17,1.04),vec3(.021),vec3(.62));
  return mix(base,survey,strength*smoothstep(.0,.015,gap));
}

vec2 sampleLot(vec2 p) {
  vec2 uv = p / vec2(${width*pitch}.,${height*pitch}.) + .5;
  // Reflections require exact material IDs at each texel.
  ivec2 at = ivec2(floor(clamp(uv,.0,.99999)*vec2(${width}.,${height}.)));
  vec2 cell = texelFetch(lots,at,0).rg;
  float inside = step(max(abs(uv.x-.5),abs(uv.y-.5)),.5);
  return vec2(cell.x*127.5*inside-3.,cell.y);
}

// For lighting only, use the continuously filtered height field so the
// penumbra and the ambient term do not snap to individual survey cells.
float roofHeight(vec2 p) {
  vec2 uv = p / vec2(${width*pitch}.,${height*pitch}.) + .5;
  float inside = step(max(abs(uv.x-.5),abs(uv.y-.5)),.5);
  return textureLod(lots,uv,.0).r*127.5*inside-3.;
}

// Ascend along the current solar vector. Broaden the penumbra for shadows
// cast by distant roofs, then fade to the far-field baked visibility.
float directLight(float fallback, float range) {
  if (detailLevel < 1.5 || range > 160. || dot(sun,vFace) <= .0) return fallback;
  vec3 p = vPoint + vFace*.54;
  float t = .8;
  float light = 1.;
  for (int i=0; i<11; i++) {
    vec3 pt = p + sun*t;
    float elevation = roofHeight(pt.xz);
    float spread = .24+.095*t;
    float pass = smoothstep(-spread,spread*.63,pt.y-elevation);
    if (vFace.y>.5 && t>1.7 && range<83.) {
      // Integrate across the projected edge on low podiums under towers.
      vec2 dx=vec2(sun.z,-sun.x)*(.39+.034*t);
      vec2 sampleHeights=vec2(roofHeight(pt.xz+dx),roofHeight(pt.xz-dx));
      vec2 side=smoothstep(vec2(-spread),vec2(spread*.63),vec2(pt.y)-sampleHeights);
      pass=pass*.46+dot(side,vec2(.27));
    }
    light = min(light,pass);
    if(light<.01 || pt.y>104.) break;
    t *= 1.56;
  }
  return mix(light,fallback,smoothstep(100.,160.,range));
}

// Windows facing another block see less skylight, even on overcast days.
float skyVisibility(float range) {
  if (detailLevel < .5 || range > 120. || abs(vFace.y)>.5) return 1.;
  vec2 a = vFace.xz*5.;
  vec2 b = vec2(-a.y,a.x)*.78;
  float left = roofHeight(vPoint.xz+a+b);
  float right = roofHeight(vPoint.xz+a-b);
  float front = roofHeight(vPoint.xz+a*2.6);
  vec3 cover = smoothstep(vec3(-2.),vec3(14.,14.,26.),vec3(left,right,front)-vPoint.y);
  return 1. - dot(cover,vec3(.15,.15,.21))*(1.-smoothstep(75.,120.,range));
}

vec3 streetLight(float range) {
  if (vPoint.y>7. || neonArea.z<=0. || range>190.) return vec3(0.);
  vec2 uv = (vPoint.xz-neonArea.xy)/neonArea.zw;
  if (max(abs(uv.x-.5),abs(uv.y-.5))>.5) return vec3(0.);
  vec3 glow = texture2D(neon,uv).rgb;
  float power = mix(.063,.40,climate.y)*(1.-smoothstep(1.45,7.,vPoint.y));
  return glow*(power*(1.-smoothstep(115.,190.,range)));
}
`
