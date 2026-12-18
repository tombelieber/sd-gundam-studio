import { DataTexture, LinearFilter, RepeatWrapping } from 'three'
import { sites } from './skyline-sites.mjs'
import { landmarks } from './landmarks.mjs'

// One 360° strip per neighbourhood. Each texel stores the dominant surveyed
// roof, its distance, the position across that facade and a material seed.
// This is a local approximation. No scene copy or per-frame cube captures.
const width = 1024
const cols = 10, rows = 8, span = 120
const pixelsPerRadian = width / (2 * Math.PI)

// A probe centred a block away from a large building can include that same
// facade directly ahead. Give the harbour towers their own panorama rows.
// Map the rows by survey class, keeping the original 80 districts in order.
const sourceViews = [
  [6,'ifc'], [8,'convention'], [9,'bank'], [10,'icc'], [11,'k11'],
  [13,'centre'], [14,'plaza'], [16,{x:-168.2,z:162.5}],
  [17,{x:-151.39,z:177.31}], [18,'hsbc'],
  // Cheung Kong Center, Tamar and CCB Tower
  [19,{x:-122.8,z:253.8}], [20,{x:-24.6,z:228.6}], [21,{x:-103.6,z:212.6}]
]
const towers = sourceViews.map(([,site])=>typeof site==='string'
  ? landmarks.find(l=>l.key===site) : site)
const sectors = cols*rows
const strips = sectors+towers.length

export function reflectionAtlas() {
  const data = new Uint8Array(width * strips * 4)
  const visibility = new Float32Array(width * strips)

  function write(dx,dz,h,radius,seed,band) {
    const dsq = dx*dx + dz*dz
    if (dsq < 28*28 || dsq > 390*390) return
    const distance = Math.sqrt(dsq)
    const score = h / (distance+35)
    const mid = Math.atan2(dz,dx)*pixelsPerRadian + width/2
    const half = radius*pixelsPerRadian / distance
    for (let k=Math.ceil(mid-half); k<mid+half; k++) {
      const cell = band + (k & (width-1))
      if (score <= visibility[cell]) continue
      visibility[cell] = score
      const index = 4*cell
      data[index] = Math.min(255, Math.round(h*2))
      data[index+1] = Math.round(distance*.5)
      data[index+2] = Math.round(127.5*(1+(k-mid)/half))
      data[index+3] = seed
    }
  }

  function project(x, z, h, radius) {
    if (h < 6) return
    const seed = (Math.floor(x*51) ^ Math.floor(z*19)) & 255
    for (let j=0; j<towers.length; j++) {
      const tower = towers[j]
      write(x-tower.x,z-tower.z,h,radius,seed,(sectors+j)*width)
    }
    const left = Math.max(0,Math.ceil((x-390)/span + (cols-1)/2))
    const right = Math.min(cols-1,Math.floor((x+390)/span + (cols-1)/2))
    const front = Math.max(0,Math.ceil((z-390)/span + (rows-1)/2))
    const back = Math.min(rows-1,Math.floor((z+390)/span + (rows-1)/2))
    for (let j=front; j<=back; ++j) {
      const dz = z - (j - (rows-1)/2)*span
      for (let i=left; i<=right; ++i) {
        const dx = x - (i - (cols-1)/2)*span
        write(dx,dz,h,radius,seed,(i+j*cols)*width)
      }
    }
  }

  for (const {x,z,h,lot} of sites) {
    let radius = 0
    for (let i=5; i<lot.length; i+=2) radius = Math.max(radius,Math.abs(lot[i]),Math.abs(lot[i+1]))
    project(x,z,h,Math.min(10,radius*.078))
  }
  for (const {x,z,h,w,d} of landmarks) project(x,z,h,(w+d)*.25)
  const map = new DataTexture(data,width,strips)
  map.name = 'Victoria Harbour • district reflections'
  map.wrapS = RepeatWrapping
  map.magFilter = map.minFilter = LinearFilter
  map.needsUpdate = true
  return map
}

// Derive the row from the midpoint of the wall, so a neighbourhood boundary
// never creates a discontinuity in the middle of a glass panel.
export const districtVertex = /* glsl */`
  vec2 midpoint = position.xz + vec2(-normal.z,normal.x)*(wall.z*.5-wall.x);
  vec2 grid = vec2(${cols}.,${rows}.);
  vec2 probe = clamp(floor(midpoint / ${span}. + grid*.5),vec2(0.),grid-1.);
  vDistrict = (probe.x + probe.y*grid.x + .5)/(grid.x*grid.y);
`

export const districtGlass = /* glsl */`
uniform sampler2D district;
varying float vDistrict;
vec3 districtSample(vec4 hit, vec3 ray, vec3 skyColor, float night) {
  float distanceXZ = 510.*hit.g;
  float intercept = vPoint.y + distanceXZ*ray.y/max(.1,length(ray.xz));
  float roofline = hit.r*127.5;
  float cover = smoothstep(-1.,1.,roofline-intercept)*step(.01,hit.g);
  float rim = smoothstep(.02,.15,min(hit.b,1.-hit.b));
  float strip = .5 + .5*cos(hit.b*37.);
  float band = .5 + .5*cos(intercept*4.3);
  vec3 reflection = skyColor;
  if (night>.58) {
    vec3 cladding = mix(vec3(.046,.097,.136),vec3(.28,.31,.36),hit.a);
    cladding *= .43+.19*rim+.09*strip+.12*band;
    cladding *= 1.-.84*night;
    cladding += vec3(.22,.14,.09)*night*strip*band*hit.a;
    float air = .069 + .0012*distanceXZ;
    vec3 below = mix(vec3(.028,.067,.091),cladding,smoothstep(-1.,2.,intercept));
    reflection = mix(skyColor,below,cover*(1.-air));
  }
  if (night<.95) {
    // The horizon comes from the surveyed roof silhouettes. Occlusion
    // stops as the reflected ray crosses the surface before it hits a lot.
    float sill = max(0.,intercept)/max(.5,roofline);
    float relief = smoothstep(.12,.98,sill);
    float overcast = smoothstep(.13,.93,climate.x);
    float late = smoothstep(.14,.72,night);
    float side = abs(hit.b-.5)*2.;
    float downdraft = 1.-.43*side;
    vec3 stone = mix(vec3(.132,.182,.201),vec3(.088,.115,.169),hit.a);
    vec3 ceiling = mix(vec3(.312,.401,.462),vec3(.39,.251,.152),late);
    vec3 body = mix(stone*.42,ceiling,relief*(.60+.32*hit.a));
    body *= (.83+.19*rim+.061*strip+.027*band)*downdraft;
    body = mix(body,vec3(.13,.169,.19),overcast*.47);
    float upright = smoothstep(-2.59,.3,intercept);
    float blur = clamp(.037+.00087*distanceXZ,0.,.48);
    vec3 day = mix(skyColor,body,cover*upright*(1.-blur));
    reflection = mix(day,reflection,smoothstep(.58,.95,night));
  }
  return reflection;
}

vec3 reflectedCity(vec3 ray, vec3 skyColor, float azimuth, float night, float kind) {
  float row = vDistrict*${sectors}.;
  float viewRow = row;
  if (kind>5.5 && night<.81) {
    ${sourceViews.map(([id],i)=>`if (abs(kind-${id}.)<.1) viewRow=${sectors+i}.5;`).join('\n    ')}
  }
  vec4 hit = texture2D(district,vec2(azimuth,viewRow/${strips}.));
  vec3 color = districtSample(hit,ray,skyColor,night);
  // During the dusk transition, blend the two reflected images. Their
  // roof heights, source distances and material IDs cannot be averaged.
  if (night>.28 && viewRow!=row) {
    vec4 sharedHit = texture2D(district,vec2(azimuth,row/${strips}.));
    vec3 evening = districtSample(sharedHit,ray,skyColor,night);
    color = mix(color,evening,smoothstep(.28,.81,night));
  }
  if (detailLevel<.5) color = mix(color,skyColor,smoothstep(.28,.81,night));
  return color;
}
`

// Trace the reflected view through the neighbouring surveyed footprints.
// The far district strip remains visible through the gaps and takes over
// outside the local detail range. No additional scene renders are required.
export const localGlass = /* glsl */`
vec3 nearbyReflection(vec3 ray,vec3 distant,float range) {
  float reach = detailLevel>1.5 ? 116. : 43.;
  if (range>=reach || detailLevel<.5) return distant;
  float strength = 1.-smoothstep(reach*.56,reach,range);
  float stepLen = .74;
  vec3 start = vPoint+vFace*.56;
  vec2 hit = vec2(0.);
  float found = 0.;
  vec3 location = start;
  for (int i=0;i<12;i++) {
    location = start+ray*stepLen;
    hit = sampleLot(location.xz);
    if (hit.x>location.y && hit.x>-.5 && abs(hit.y-vFinish.y)>.004) {
      found=1.;
      break;
    }
    if (location.y<-.1 || location.y>106.) break;
    stepLen *= 1.55;
  }
  // In a steep downward view, pavement and sky bounce mix into the glass.
  float night = climate.y;
  vec3 ground = mix(vec3(.13,.15,.16),vec3(.22,.21,.18),.5+.5*cos(location.x*.73));
  if (found<.5 && ray.y<-.115) {
    vec2 xz = vPoint.xz + ray.xz*((vPoint.y+1.)/(-ray.y));
    ground = ortho(xz,ground,.8);
  }
  ground *= (1.-.91*night)*(.49+.58*smoothstep(0.,16.,vPoint.y));
  if (found<.5) return mix(distant,ground,strength*mix(.23,.62,smoothstep(.69,.96,night))*(1.-smoothstep(-.85,-.11,ray.y)));
  // Sharpen the silhouette and keep window bands at the right elevation
  // when entering a block from an oblique direction.
  float a = stepLen/1.55, b = stepLen;
  for (int i=0;i<3;i++) {
    float t = (a+b)*.5;
    vec3 q = start+ray*t;
    vec2 other = sampleLot(q.xz);
    if (other.x>q.y && abs(other.y-hit.y)<.002) b=t;
    else a=t;
  }
  location = start+ray*b;
  float u = location.x-location.z*.57;
  float h = hit.x-location.y;
  vec2 coord = vec2(u*1.78, h*1.38);
  vec2 p = abs(fract(coord)-.5);
  float grid = smoothstep(.27,.46,max(p.x,p.y));
  float id = hit.y;
  vec3 stone = mix(vec3(.14,.16,.17),vec3(.56,.49,.39),id);
  vec3 glass = mix(vec3(.043,.078,.096),vec3(.159,.22,.23),id);
  vec3 cladding = mix(glass,stone,grid);
  float lit = hash21(vec2(floor(coord.x/3.),floor(coord.y)+id));
  cladding *= (1.-night*.90)*(1.-climate.x*.67);
  cladding += vec3(.73,.6,.42)*night*(1.-grid)*smoothstep(.72,.94,lit);
  cladding *= .48+.52*smoothstep(.0,19.,location.y);
  if (night>.24 && location.y<6. && neonArea.z>0.) {
    vec2 street = (location.xz-ray.xz*.82-neonArea.xy)/neonArea.zw;
    if (max(abs(street.x-.5),abs(street.y-.5))<.5) {
      vec3 reflectedSign=texture2D(neon,street).rgb;
      cladding+=reflectedSign*night*(1.-smoothstep(1.5,6.,location.y))*(.27+.65*grid);
    }
  }
  if (night<.95) {
    float up = smoothstep(-.9,max(1.,hit.x),location.y);
    float litSide = max(0.,-dot(ray.xz,sun.xz));
    vec3 sky = mix(vec3(.106,.168,.213),vec3(.223,.169,.132),smoothstep(.15,.70,night));
    vec3 mirror = mix(cladding,sky*(.73+.58*up+.67*litSide),.36+.30*up);
    cladding = mix(cladding,mirror,1.-smoothstep(.42,.95,night));
  }
  float haze = 1.-smoothstep(23.,88.,b);
  return mix(distant,cladding,haze*strength*.91);
}
`
