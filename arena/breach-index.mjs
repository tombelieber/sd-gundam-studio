import { DataTexture, FloatType, RGBAFormat, Vector3 } from 'three'
import { enclosedPanel } from './wan-chai-support.mjs'
import { channels } from './impact-channel.mjs'
import { damageRow } from './impact-body.mjs'
import { channelLookup } from './breach-channel.mjs'
import { chunkNeighbor } from './chunk-layout.mjs'
import { sectionLost } from './impact-support.mjs'

// Buckets are only a broad phase. Every candidate still gets an exact box
// test against the simulation's world-space chunk, including hash collisions.
// Taller buckets accommodate a downhill foundation up to nine units deep.
// Most boxes need at most 2×2×2 entries. Four list heads fit in each texel.
const cell = 12, vertical = 24, width = 256, heads = 16, texels = heads/4 + 2*8
const tolerance = .08, rim = .55, mast = 2.8
function bucket(x,y,z,mask) {
  return (Math.imul(x,73856093) ^ Math.imul(y,19349663) ^ Math.imul(z,83492791)) & mask
}

export function breachIndex(resolve) {
  const lower = new Vector3(), upper = new Vector3()
  const uniforms = {
    breachData:{value:null}, breachMask:{value:-1},
    breachLow:{value:lower}, breachHigh:{value:upper}, breachTime:{value:0}
  }
  const heated = new WeakMap()
  // A hit on another part of the same cell must not relight a cold hole.
  // Only a fresh impact can heat the changed cuts. Late joins stay cold.
  function cutTimes(list,id,time,events,prior) {
    let times=heated.get(list)
    if (times) return times
    const fired=events?.some(e=>e.type==='fracture' && e.target===id && e.amount>0)
    const old=fired && damageRow(prior,id)?.[2]
    const saved=old && heated.get(old)
    times=list.map(n=>{
      if (!fired) return -100
      const index=saved ? old.indexOf(n) : -1
      return index<0 ? time : saved[index]
    })
    heated.set(list,times)
    return times
  }
  const instances = new Map()
  let previous, capacity = 0
  function grow(count) {
    capacity = Math.max(64, 2**Math.ceil(Math.log2(count)))
    const height = Math.ceil(capacity*texels/width)
    const cells = new Float32Array(4*width*height)
    const next = new DataTexture(cells,width,height,RGBAFormat,FloatType)
    uniforms.breachData.value?.dispose()
    uniforms.breachData.value = next
  }
  // Pre-allocate initial breach atlas before WebGPU boot compileAsync so the first
  // 64 damaged chunks never stall Metal with texture & bind-group recreation.
  grow(64)

  function update(chunks,time=0,events) {
    uniforms.breachTime.value = time
    if (previous===chunks) return
    const prior=previous
    previous = chunks
    instances.clear()
    uniforms.breachMask.value = -1
    if (!chunks?.length) return
    if (chunks.length > capacity) grow(chunks.length)
    const data = uniforms.breachData.value.image.data
    const mask = capacity*heads-1
    data.fill(0,0,mask+1)
    lower.setScalar(Infinity)
    upper.setScalar(-Infinity)
    let cursor = capacity*heads, world=false
    for (const [id,damage,list] of chunks) {
      if (!(damage>0)) continue
      const chunk = resolve(id)
      if (!chunk || chunk.kind==='tree' || (chunk.dynamic && !list)) continue
      const { x,y,z,w,h,d,hp,faces=0 } = chunk
      // A failed span stores its graded centreline in place of the cuts.
      // AABB removal would swallow adjacent ramps and unrelated facades.
      const deck=chunk.kind==='bridge' && damage>=hp && chunk.segments?.length
      let collapsedFloor=false
      if (!deck && !chunk.dynamic && !chunk.staticProp && !chunk.cover && !chunk.crater && damage>=hp && list && sectionLost(chunk,list)) {
        let cur=chunkNeighbor(id,4)
        while (cur) {
          const curRow=damageRow(chunks,cur)
          const curChunk=curRow ? resolve(cur) : null
          if (!curChunk || curRow[1]<curChunk.hp) break
          if (!curRow[2]) { collapsedFloor=true; break }
          if (!sectionLost(curChunk,curRow[2])) break
          cur=chunkNeighbor(cur,4)
        }
      }
      if (list && !collapsedFloor && (deck || chunk.dynamic || (!chunk.staticProp && !chunk.cover) || damage<hp)) {
        const cuts = deck ? chunk.segments : channels(chunk,list)
        const start = cursor/4
        const times=deck ? null : cutTimes(list,id,time,events,prior)
        const stamp=times?.[0]??-100
        for (let i=0;i<cuts.length;i++) {
          const a=cuts[i]
          data[cursor++] = a.x
          data[cursor++] = a.y
          data[cursor++] = a.z
          if (deck) {
            data[cursor++]=a.r
            data[cursor++]=a.dx
            data[cursor++]=a.dy
            data[cursor++]=a.dz
            data[cursor++]=(i===0?1:0)+(i===cuts.length-1?2:0)
            continue
          }
          data[cursor++] = a.radius
          data[cursor++] = a.dx*a.depth
          data[cursor++] = a.dy*a.depth
          data[cursor++] = a.dz*a.depth
          const kind=chunk.dynamic ? 3 : chunk.crater ? 1 : chunk.segments ? 4 : chunk.joints ? 5 : chunk.staticProp ? 2 : 0
          data[cursor++] = a.weapon+(a.through?16:0)+kind*32+Math.ceil(a.span*16)*256
        }
        // The link carries the first timestamp. One additional texel holds
        // the other three only where there are multiple distinct openings.
        if (times?.length>1) {
          for(let j=0;j<4;j++) data[cursor++]=times[j]??-100
        }
        if (chunk.dynamic) {
          instances.set(id,cursor/4)
          data[cursor++]=-65536-start
          data[cursor++]=cuts.length
          data[cursor++]=stamp
          data[cursor++]=0
          continue
        }
        world=true
        // A narrow cut on an eight-metre span shouldn't make the entire
        // road run the impact shader. Bound the bore, chipped rim and
        // photographic underskin, still respecting the shared seam limit.
        let ax=x-w/2-2, bx=x+w/2+2, az=z-d/2-2, bz=z+d/2+2
        let ay=(chunk.plinth ?? y-h/2)-2, by=y+h/2+2
        if (!deck && chunk.segments && cuts.length===1) {
          const a=cuts[0], end=a.depth+1.8
          const margin=a.radius+Math.min(1.7,.45+.6*a.radius)+.32
          ax=Math.max(ax,a.x+Math.min(0,a.dx*end)-margin)
          bx=Math.min(bx,a.x+Math.max(0,a.dx*end)+margin)
          ay=Math.max(ay,a.y+Math.min(0,a.dy*end)-margin)
          by=Math.min(by,a.y+Math.max(0,a.dy*end)+margin)
          az=Math.max(az,a.z+Math.min(0,a.dz*end)-margin)
          bz=Math.min(bz,a.z+Math.max(0,a.dz*end)+margin)
        }
        lower.x=Math.min(lower.x,ax)
        lower.y=Math.min(lower.y,ay)
        lower.z=Math.min(lower.z,az)
        upper.x=Math.max(upper.x,bx)
        upper.y=Math.max(upper.y,by)
        upper.z=Math.max(upper.z,bz)
        for (let i=Math.floor(ax/cell);i<=Math.floor(bx/cell);++i) {
          for (let j=Math.floor(ay/vertical);j<=Math.floor(by/vertical);++j) {
            for (let k=Math.floor(az/cell);k<=Math.floor(bz/cell);++k) {
              const head=bucket(i,j,k,mask)
              data[cursor]=-65536-start
              data[cursor+1]=deck ? -cuts.length : cuts.length
              data[cursor+2]=stamp
              data[cursor+3]=data[head]
              data[head]=cursor/4
              cursor+=4
            }
          }
        }
        continue
      }
      world=true
      // Broken chunks encode exterior faces above 1.0. Only decorative trim
      // can overhang the shell. Ground asphalt craters encode negative strength
      // in [-1, 0) so the shared road shader scorches without discarding.
      const open = !chunk.crater && damage>=hp && !enclosedPanel(id) ? faces : 0
      const strength = chunk.crater
        ? -Math.min(1, damage/hp)
        : (damage>=hp ? 1+open+(chunk.joints?128:chunk.kind==='furniture'?64:0) : damage/hp)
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
    // Long, curved spans may straddle more buckets than a facade cell.
    // Never upload a truncated chain (including on an all-bridge ledger).
    if (cursor>data.length) {
      grow(capacity*2)
      previous=undefined
      return update(chunks,time,events)
    }
    if (cursor===capacity*heads) return
    if (world) uniforms.breachMask.value = mask
    uniforms.breachData.value.needsUpdate = true
  }
  function dispose() {
    previous = undefined
    instances.clear()
    uniforms.breachData.value?.dispose()
    uniforms.breachData.value = null
    uniforms.breachMask.value = -1
    capacity = 0
  }
  return { uniforms,update,dispose,instances }
}

export const breachLookup = /* glsl */`
  uniform highp sampler2D breachData;
  uniform int breachMask;
  uniform vec3 breachLow, breachHigh;

  vec4 breachCell(int index) {
    return texelFetch(breachData,ivec2(index&255,index>>8),0);
  }
  ${channelLookup}

  vec2 breachAt(vec3 point,bool trim) {
    #ifdef BREACH_INSTANCE
      vec2 impactMark=vec2(0.);
      if (vCutSlot>.5) {
        readChannels(point,breachCell(int(vCutSlot+.5)),impactMark);
        if (channelEdge<0. && channelOpen && channelLiner<=0.) discard;
      }
      return impactMark;
    #else
    if (breachMask<0 || any(lessThan(point,breachLow)) ||
        any(greaterThan(point,breachHigh))) return vec2(0.);
    uvec3 cell = uvec3(ivec3(floor(point / vec3(${cell}.,${vertical}.,${cell}.))));
    uint hash = (cell.x*73856093u) ^ (cell.y*19349663u) ^ (cell.z*83492791u);
    int head = int(hash & uint(breachMask));
    int index = int(breachCell(head>>2)[head&3]);
    vec2 mark = vec2(0.);
    while (index>0) {
      vec4 lo = breachCell(index);
      if (lo.x < -65536.) {
        readChannels(point,lo,mark);
        index = int(lo.w);
        continue;
      }
      #ifdef BREACH_INTERIOR
        index = int(lo.w);
        continue;
      #endif
      vec4 hi = breachCell(index+1);
      if (hi.w>=129.) {
        #ifdef BREACH_PIERS
          if (distance(vPierAnchor,.5*(lo.xz+hi.xz))<.015) discard;
        #endif
        index=int(lo.w);
        continue;
      }
      if (hi.w>=65.) {
        #ifdef BREACH_FIXTURE
          hi.w-=64.;
        #else
          index=int(lo.w);
          continue;
        #endif
      }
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
    if (channelEdge<0. && channelOpen && channelLiner<=0.) discard;
    return mark;
    #endif
  }
`
