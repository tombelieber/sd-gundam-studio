import { DataTexture, FloatType, RGBAFormat, Vector3 } from 'three'
import { enclosedPanel } from './wan-chai-support.mjs'

// Buckets are only a broad phase. Every candidate still gets an exact box
// test against the simulation's world-space chunk, including hash collisions.
// Taller buckets accommodate a downhill foundation up to nine units deep.
// Each box needs at most 2×2×2 entries. Four list heads fit in each texel.
const cell = 12, vertical = 24, width = 256, heads = 16, texels = heads/4 + 2*8
const tolerance = .08, rim = .55, mast = 2.8
function bucket(x,y,z,mask) {
  return (Math.imul(x,73856093) ^ Math.imul(y,19349663) ^ Math.imul(z,83492791)) & mask
}

export function breachIndex(resolve) {
  const lower = new Vector3(), upper = new Vector3()
  const uniforms = {
    breachData:{value:null}, breachMask:{value:-1},
    breachLow:{value:lower}, breachHigh:{value:upper}
  }
  let previous, capacity = 0
  function grow(count) {
    capacity = Math.max(16, 2**Math.ceil(Math.log2(count)))
    const height = Math.ceil(capacity*texels/width)
    const cells = new Float32Array(4*width*height)
    const next = new DataTexture(cells,width,height,RGBAFormat,FloatType)
    uniforms.breachData.value?.dispose()
    uniforms.breachData.value = next
  }

  function update(chunks) {
    if (previous===chunks) return
    previous = chunks
    uniforms.breachMask.value = -1
    if (!chunks?.length) return
    if (chunks.length > capacity) grow(chunks.length)
    const data = uniforms.breachData.value.image.data
    const mask = capacity*heads-1
    data.fill(0,0,mask+1)
    lower.setScalar(Infinity)
    upper.setScalar(-Infinity)
    let cursor = capacity*heads
    for (const [id,damage] of chunks) {
      if (!(damage>0)) continue
      const chunk = resolve(id)
      if (!chunk || chunk.dynamic) continue
      const { x,y,z,w,h,d,hp,faces=0 } = chunk
      // Broken chunks encode exterior faces above 1.0. Only decorative trim
      // can overhang the shell. Ground asphalt craters encode negative strength
      // in [-1, 0) so the shared road shader scorches without discarding.
      const open = !chunk.crater && damage>=hp && !enclosedPanel(id) ? faces : 0
      const strength = chunk.crater
        ? -Math.min(1, damage/hp)
        : (damage>=hp ? 1+open : damage/hp)
      const ax = x-w/2-tolerance, bx = x+w/2+tolerance
      const ay = (chunk.plinth ?? y-h/2)-tolerance, by = y+h/2+tolerance
      const az = z-d/2-tolerance, bz = z+d/2+tolerance
      const top = by+((open&4) ? mast : rim)
      lower.x = Math.min(lower.x,ax-rim)
      lower.y = Math.min(lower.y,ay-rim)
      lower.z = Math.min(lower.z,az-rim)
      upper.x = Math.max(upper.x,bx+rim)
      upper.y = Math.max(upper.y,top)
      upper.z = Math.max(upper.z,bz+rim)
      for (let i = Math.floor((ax-rim)/cell); i<=Math.floor((bx+rim)/cell); ++i) {
        for (let j = Math.floor((ay-rim)/vertical); j<=Math.floor(top/vertical); ++j) {
          for (let k = Math.floor((az-rim)/cell); k<=Math.floor((bz+rim)/cell); ++k) {
            const head = bucket(i,j,k,mask)
            data[cursor] = ax
            data[cursor+1] = ay
            data[cursor+2] = az
            data[cursor+3] = data[head]
            data[cursor+4] = bx
            data[cursor+5] = by
            data[cursor+6] = bz
            data[cursor+7] = strength
            data[head] = cursor/4
            cursor += 8
          }
        }
      }
    }
    if (cursor===capacity*heads) return
    uniforms.breachMask.value = mask
    uniforms.breachData.value.needsUpdate = true
  }
  function dispose() {
    previous = undefined
    uniforms.breachData.value?.dispose()
    uniforms.breachData.value = null
    uniforms.breachMask.value = -1
    capacity = 0
  }
  return { uniforms,update,dispose }
}

export const breachLookup = /* glsl */`
  uniform highp sampler2D breachData;
  uniform int breachMask;
  uniform vec3 breachLow, breachHigh;

  vec4 breachCell(int index) {
    return texelFetch(breachData,ivec2(index&255,index>>8),0);
  }

  vec2 breachAt(vec3 point,bool trim) {
    if (breachMask<0 || any(lessThan(point,breachLow)) ||
        any(greaterThan(point,breachHigh))) return vec2(0.);
    uvec3 cell = uvec3(ivec3(floor(point / vec3(${cell}.,${vertical}.,${cell}.))));
    uint hash = (cell.x*73856093u) ^ (cell.y*19349663u) ^ (cell.z*83492791u);
    int head = int(hash & uint(breachMask));
    int index = int(breachCell(head>>2)[head&3]);
    vec2 mark = vec2(0.);
    while (index>0) {
      vec4 lo = breachCell(index);
      vec4 hi = breachCell(index+1);
      if (trim && hi.w>1.) {
        int faces = int(hi.w)-1;
        if ((faces&1)!=0) hi.x += ${rim};
        if ((faces&2)!=0) lo.x -= ${rim};
        if ((faces&4)!=0) hi.y += ${mast};
        if ((faces&16)!=0) hi.z += ${rim};
        if ((faces&32)!=0) lo.z -= ${rim};
      }
      vec3 dist = max(lo.xyz-point,point-hi.xyz);
      float edge = max(max(dist.x,dist.y),dist.z);
      if (hi.w>=1.) {
        if (edge<=0.) discard;
        mark.y = max(mark.y,1.-smoothstep(.02,${rim},edge));
      } else if (hi.w<0.) {
        if (dist.y<.35) {
          vec2 halfSpan = max((hi.xz-lo.xz)*.5,vec2(.1));
          vec2 rel = (point.xz-(hi.xz+lo.xz)*.5)/halfSpan;
          float r = length(rel)+.06*sin(rel.x*9.+rel.y*7.)*cos(rel.y*11.-rel.x*5.);
          float s = -hi.w;
          float yFade = 1.-smoothstep(.08,.35,dist.y);
          float crack = (1.-smoothstep(.25,.98,r))*s*yFade;
          float pit = (1.-smoothstep(.16,.62+.12*s,r))*smoothstep(.2,.85,s)*yFade;
          mark.x = max(mark.x,crack);
          mark.y = max(mark.y,pit*1.4);
        }
      } else if (edge<.28) {
        // Early impacts bruise the centre of the face. Leave the corners
        // legible so partial damage does not look like a rectangular decal.
        vec3 u = abs((2.*point-hi.xyz-lo.xyz)/(hi.xyz-lo.xyz));
        float axis = max(max(u.x,u.y),u.z);
        float radius = sqrt(max(0.,dot(u,u)-axis*axis));
        float falloff = 1.-smoothstep(.13,.68+.71*hi.w,radius);
        float bruise = hi.w*(.11+.89*falloff)*(1.-smoothstep(-.2,.27,edge));
        mark.x = max(mark.x,bruise);
      }
      index = int(lo.w);
    }
    return mark;
  }
`
