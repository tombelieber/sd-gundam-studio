import {
  BoxGeometry, Color, DataTexture, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
} from 'three'

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

const slate = 0x4c6372, rubber = 0x283840, trim = 0x98acb4, gold = 0xf2ad32

function weatheredSteel(grain, halfWidth, halfDepth) {
  const rt = tslRt()
  if (rt) {
    const { TSL, WebGPU } = rt
    const {
      Fn, vec2, vec3, float, abs, floor, fwidth, length, max, mix, mod,
      positionWorld, sin, smoothstep, texture, vertexColor,
    } = TSL
    const fb = new DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
    fb.needsUpdate = true
    const hullGrain = texture(grain || fb)
    const material = new WebGPU.MeshStandardNodeMaterial({ roughness: 0.59, metalness: 0.19 })
    material.colorNode = Fn(() => {
      const vHullPos = positionWorld
      const s = abs(vHullPos.z).greaterThan(halfDepth - 0.2).and(abs(vHullPos.x).lessThan(halfWidth - 0.2))
        .select(vHullPos.x, vHullPos.z)
      const depth = vHullPos.y.negate()
      const p = vec2(s, depth)
      const aa = max(0.002, length(fwidth(p)).mul(0.4))
      const steel = hullGrain.sample(p.mul(vec2(0.23, 0.17))).g
      const drip = hullGrain.sample(p.mul(vec2(0.36, 0.028))).r
      const rust = smoothstep(0.23, 0.31, drip.add(steel.sub(0.24).mul(0.23))).mul(smoothstep(0.18, 0.43, depth))
      const repeated = abs(mod(s.add(2.0), 4.0).sub(2.0))
      const seam = float(1.0).sub(smoothstep(0.014, float(0.015).add(aa), repeated))
      const hole = length(vec2(repeated.sub(0.094), mod(depth.add(0.17), 0.34).sub(0.17)))
      const bolt = float(1.0).sub(smoothstep(0.023, float(0.029).add(aa), hole))
      const collar = float(1.0).sub(smoothstep(0.018, float(0.026).add(aa), abs(hole.sub(0.048))))
      const plate = sin(floor(s.mul(0.25)).mul(17.0)).mul(0.5).add(0.5)
      const wear = smoothstep(2.22, 3.0, depth.add(steel.sub(0.19).mul(1.74)))
      const edge = float(1.0).sub(smoothstep(0.01, 0.12, abs(depth.sub(0.39))))
      const aaFade = float(1.0).sub(smoothstep(0.025, 0.08, aa))
      const base = vertexColor().rgb
        .mul(float(0.44).add(steel.mul(1.68)).add(plate.mul(0.17)))
      const rusted = mix(base, vec3(0.19, 0.066, 0.027), rust.mul(0.43))
      const seamed = rusted.mul(float(1.0).sub(seam.mul(0.62).add(bolt.mul(0.82)).mul(aaFade)))
        .add(vec3(0.13).mul(collar).mul(aaFade))
        .mul(float(1.0).sub(edge.mul(0.45)))
      return mix(seamed, vec3(0.023, 0.049, 0.043), wear.mul(0.85))
    })()
    material.userData.tslUniforms = { hullGrain: { value: grain } }
    return material
  }
  const material = new MeshStandardMaterial({roughness:.59,metalness:.19})
  material.onBeforeCompile = shader => {
    shader.uniforms.hullGrain = { value:grain }
    shader.vertexShader = 'varying vec3 hullPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n hullPos = (instanceMatrix * vec4(position,1.)).xyz;')
    shader.fragmentShader = 'varying vec3 hullPos; uniform sampler2D hullGrain;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', /* glsl */ `
        float s = abs(hullPos.z) > ${halfDepth-.2} && abs(hullPos.x) < ${halfWidth-.2} ? hullPos.x : hullPos.z;
        float depth = -hullPos.y;
        vec2 p = vec2(s,depth);
        float aa = max(.002,length(fwidth(p))*.4);
        float steel = texture2D(hullGrain,p*vec2(.23,.17)).g;
        float drip = texture2D(hullGrain,p*vec2(.36,.028)).r;
        float rust = smoothstep(.23,.31,drip+.23*(steel-.24)) * smoothstep(.18,.43,depth);
        float repeated = abs(mod(s+2.,4.)-2.);
        float seam = 1.-smoothstep(.014,.015+aa,repeated);
        float hole = length(vec2(repeated-.094,mod(depth+.17,.34)-.17));
        float bolt = 1.-smoothstep(.023,.029+aa,hole);
        float collar = 1.-smoothstep(.018,.026+aa,abs(hole-.048));
        float plate = .5+.5*sin(floor(s*.25)*17.);
        float wear = smoothstep(2.22,3.,depth+(steel-.19)*1.74);
        float edge = 1.-smoothstep(.01,.12,abs(depth-.39));
        diffuseColor.rgb *= .44 + steel*1.68 + plate*.17;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.19,.066,.027),rust*.43);
        diffuseColor.rgb *= 1.-(seam*.62+bolt*.82)*(1.-smoothstep(.025,.08,aa));
        diffuseColor.rgb += .13*collar*(1.-smoothstep(.025,.08,aa));
        diffuseColor.rgb *= 1.-edge*.45;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.023,.049,.043),wear*.85);
      `)
  }
  return material
}

function wall(parts, lights, end, out, sign, horizontal) {
  const put = (s,y,offset,span,height,depth,color,glow = false) => {
    const k = sign*(out+offset)
    const batch = glow ? lights : parts
    batch.push(horizontal ? [s,y,k,span,height,depth,color] : [k,y,s,depth,height,span,color])
  }
  put(0,-.42,-.13,end*2,.14,.19,rubber)
  put(0,-1.95,-.14,end*2,.12,.21,gold)
  put(0,-2.65,-.14,end*2,.86,.23,0xad584c)
  for (let u=-end+4;u<end;u+=8) {
    put(u,-1.4,-.1,.87,2.5,.43,rubber)
    put(u,-.64,.15,.89,.22,.08,gold)
    put(u,-1.43,.15,.89,.22,.08,gold)
    put(u,-.21,.13,.51,.11,.15,0xffad46,true)
    put(u+2.7,-1.18,-.11,2.94,.8,.19,rubber)
    for (const dy of [-.26,-.08,.08,.26]) put(u+2.7,-1.18+dy,.01,2.78,.066,.13,slate)
    put(u-1.38,-.39,-.02,.95,.23,.21,rubber)
    put(u-1.38,-.39,.086,.78,.1,.05,0xbeeaff,true)
    const ladder = (u-4)%24===0
    for (const post of [u-2.35,u-3.27]) {
      put(post,ladder?-1.43:-1.13,-.082,.11,ladder?2.73:1.5,.23,ladder?gold:trim)
    }
    if(ladder) {
      for(let i=0;i<9;i++)put(u-2.81,-.26-i*.289,-.028,.92,.067,.09,trim)
      put(u-1.42,-1.24,-.14,.63,1.34,.15,rubber)
      for(let i=0;i<7;i++)put(u-1.42,-.76-i*.16,-.055,i%2===0?.47:.27,.049,.04,0xe9f3ed)
    }
  }
}

export function hullParts(group, grain, halfWidth, halfDepth) {
  // Keep all submerged panels, ladders, vents and warning lights at two draws.
  const w = halfWidth*2, d = halfDepth*2
  const parts = [[0,-2.2,0,w-.38,4.25,d-.38,slate],[0,-.13,0,w,.21,d,trim]]
  const lights = []
  for(const sign of [-1,1]) {
    wall(parts,lights,halfWidth,halfDepth,sign,true)
    wall(parts,lights,halfDepth,halfWidth,sign,false)
  }
  const rt = tslRt()
  for (const items of [parts,lights]) {
    const material = items===parts
      ? weatheredSteel(grain, halfWidth, halfDepth)
      : (rt
          ? new rt.WebGPU.MeshBasicNodeMaterial({color:new Color(1.75,1.75,1.75)})
          : new MeshBasicMaterial({color:new Color(1.75,1.75,1.75)}))
    const batch = new InstancedMesh(new BoxGeometry(),material,items.length)
    const transform = new Matrix4(), tint = new Color()
    items.forEach(([x,y,z,w,h,d,color],index) => {
      batch.setMatrixAt(index,transform.makeScale(w,h,d).setPosition(x,y,z))
      batch.setColorAt(index,tint.setHex(color))
    })
    group.add(batch)
  }
}
