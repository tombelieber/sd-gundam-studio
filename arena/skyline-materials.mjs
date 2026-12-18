import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'

// Four independent maps for aggregate, water marks, glazing and metal.
// Repeated and filtered at several world scales, with no runtime image IO.
export function finishAtlas() {
  const size = 256
  const data = new Uint8Array(size*size*4)
  let state = 1104
  const rand = () => (state = (Math.imul(1664525,state)+1013904223)>>>0) >>> 24
  const streak = new Uint8Array(size)
  for (let i=0; i<size; i++) streak[i] = rand()
  for (let j=0; j<size; j++) {
    for (let i=0; i<size; i++) {
      const k = (j*size+i)*4
      data[k] = rand()
      data[k+1] = Math.round((streak[i]*2 + streak[(i+1)%size] + rand()*.42)/3.42)
      data[k+2] = rand()
      data[k+3] = rand()
    }
  }
  const tex = new DataTexture(data,size,size)
  tex.name = 'Victoria Harbour • mineral and water marks'
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = LinearMipmapLinearFilter
  tex.magFilter = LinearFilter
  tex.needsUpdate = true
  return tex
}

export const finishShader = /* glsl */`
uniform sampler2D patina;

vec3 limestone(float seed, bool residence) {
  float id = fract(seed*157.56);
  vec3 stone = mix(vec3(.225,.245,.252),vec3(.64,.626,.59),fract(seed*3.46));
  if (id < .19) stone *= vec3(1.,.78,.56);
  else if (id < .29) stone *= vec3(.43,.66,.59);
  else if (id < .39) stone *= vec3(.82,.42,.31);
  else if (id < .51) stone *= vec3(.68,.75,.84);
  else if (id < .64 && !residence) stone *= vec3(.21,.22,.25);
  return stone;
}

// Narrow service cores typically contain fire stairs, lift machinery and
// paired intake slots, instead of the working windows of the main facade.
float serviceCore(vec2 p,float pitch,float seed,float detail,bool tower,bool lobby) {
  if (lobby || vWall.z<.15) return 0.;
  float facing = dot(vFace.xz,vec2(.51,.859));
  float flank = mix(facing,-facing,step(.5,seed));
  float variant = fract(seed*49.53);
  float shaft = tower ? .72 : 1.64;
  float x = vWall.x + (.5-p.x)*pitch;
  if (variant>.51) x=vWall.z-x;
  float w = max(.009,fwidth(vWall.x)*.35);
  float wall = 0.;
  if (flank>.41 && variant>.31) {
    if (vWall.z<shaft*1.55) wall=1.;
    else wall=line(x,shaft*(.76+.36*seed),w);
  } else if (vWall.z>4.53 && variant>.79) {
    wall=line(abs(x-vWall.z*.5),shaft*.4,w);
  }
  float glazing = line(abs(p.x-.5),.067,.012)*line(abs(p.y-.55),.181,.011);
  return wall*(1.-.84*glazing*detail);
}

// An inset sash is farther than its opening. Test each fragment against the
// jambs in the frame plane to keep a real reveal when looking along a street.
vec3 sash(vec3 pane,vec3 sill,vec3 light,vec2 metal,
          vec2 offset,vec2 edge,vec2 foot,vec2 aperture,vec2 pitch,
          float detail,bool tower,bool apartment,bool lobby,vec3 resident,float occupancy) {
  vec2 glassEdge = .5-abs(offset-.5);
  vec2 width = vec2(.008,.009)/pitch;
  vec2 jamb = glassEdge-aperture;
  vec2 rim = 1.-smoothstep(width-foot,width+foot,jamb);
  vec2 opaque = 1.-smoothstep(-foot,foot,jamb);
  vec2 lining = abs(jamb-width*.53);
  vec2 bolt = 1.-smoothstep(width*.15-foot,width*.15+foot,lining);
  vec3 recess = sill*(offset.y>.5?.92:.38);
  if (opaque.x>opaque.y) recess=sill*.57;
  vec3 aluminium = light*metal.x+vec3(.018,.022,.027)*(.9-.7*climate.y);
  vec3 seal = mix(aluminium*.21,aluminium,max(bolt.x,bolt.y));
  vec3 inside = mix(pane,seal,max(rim.x,rim.y));
  vec2 mid = abs(offset-.5);
  float mullion=line(mid.x,(tower?.0035:.006)/pitch.x,foot.x);
  if (apartment) {
    float split=line(abs(offset.y-.342),.005/pitch.y,foot.y);
    float extra=line(abs(mid.x-.243),.0035/pitch.x,foot.x);
    mullion=max(mullion,max(split,extra*metal.y));
  }
  if (occupancy>.0) {
    // Older pairs of casements and replacement sliders share a recess.
    float pair=(1.-step(.55,resident.x))*.167*(1.-2.*aperture.x);
    // Use a reconstruction footprint wider than one sample for metalwork.
    // Bright narrow rails otherwise pulse during horizontal flight.
    float bars=profile(mid.x-pair,.0054/pitch.x,foot.x*1.85);
    float level=mix(.21+.09*resident.y,.62,step(apartment?.71:.86,resident.z));
    float top=profile(offset.y-mix(aperture.y,1.-aperture.y,level),.005/pitch.y,foot.y*1.53);
    bars=max(bars,step(apartment?.21:.5,max(resident.x,level))*top);
    mullion=mix(mullion,bars,occupancy);
  }
  if (lobby) mullion=max(mullion,line(abs(mid.x-.25),.006,foot.x));
  if (!tower || metal.y>.5) inside=mix(inside,aluminium,mullion);
  inside=mix(inside,recess,max(opaque.x,opaque.y));
  float sealDistance = min(edge.x-aperture.x,edge.y-aperture.y);
  float sealDepth = smoothstep(.0,.029,sealDistance);
  inside *= .63+.37*sealDepth;
  return mix(pane,inside,detail);
}

vec3 paneTint(float seed,float hue) {
  vec3 glass = mix(vec3(.36,.57,.76),vec3(.91,.94,.96),fract(seed*5.4));
  if (hue < .12) glass = vec3(.225,.54,.427);
  else if (hue < .23) glass = vec3(.27,.42,.55);
  else if (hue < .31) glass *= .39;
  else if (hue > .88) glass = vec3(.84,.64,.47);
  return glass;
}

vec3 masonry(vec3 stone,vec2 uv,float seed,vec2 edge,float range) {
  if (range > 114. || detailLevel < .5) return stone;
  vec2 shift = vec2(seed*9.,seed*3.);
  vec4 fine = texture2D(patina,uv*.35+shift);
  vec4 grain = texture2D(patina,uv*vec2(.073,.017)+shift);
  vec4 cloud = texture2D(patina,uv*vec2(.009,.0027)+shift);
  float scale = 1. - smoothstep(65.,114.,range);
  float age = .36+.87*fract(seed*14.);
  float streaks = smoothstep(.42,.74,.64*grain.g+.36*cloud.g);
  float stain = (.32+.68*smoothstep(.02,.22,edge.x))*streaks;
  float drip = smoothstep(.08,.28,edge.y);
  float grime = (.21*stain+.23*drip*streaks+.09*grain.b)*age;
  stone *= 1. + scale*((fine.r-.5)*.38+(grain.r-.5)*.39+(cloud.b-.5)*.24-grime);
  stone *= 1.-.065*climate.w*scale*age;
  return stone;
}

// Hong Kong's tiled exterior walls have narrow joints. Fade the joints
// outside the resolvable range so they do not shimmer while flying.
float grout(vec2 uv,vec2 period) {
  vec2 p = uv/period;
  vec2 dw = max(fwidth(p)*.48,vec2(.001));
  vec2 edge = .5-abs(fract(p)-.5);
  vec2 m = (1.-smoothstep(vec2(.016)-dw,vec2(.016)+dw,edge))
         * (1.-smoothstep(.07,.39,dw));
  return max(m.x,m.y);
}

// A brushed-aluminium weather strip and the dark silicone seal on each
// side. Leading edges pick up the sky and the low sun.
float silver(vec2 p,vec2 halfSize,vec2 pixel) {
  vec2 seam = abs(p-halfSize);
  vec2 lip = 1.-smoothstep(.006-pixel,.006+pixel,seam);
  vec2 clear = 1.-smoothstep(.06,.23,pixel);
  return dot(lip*clear,vec2(.65));
}
`
