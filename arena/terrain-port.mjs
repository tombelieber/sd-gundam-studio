/*! Quay lines and expressway alignment © OpenStreetMap contributors | ODbL 1.0.
 * https://www.openstreetmap.org/copyright */
import * as T from 'three'
import {matchHorizonContrast} from './terrain-horizon.mjs'

// The two 298 m monopoles are surveyed buildings already in skyline-north.
// Span proportions from the Highways Department's Stonecutters Bridge
// factsheet. At this distance, group four consecutive stays in one ribbon.
function stonecutters(beam) {
  function anchor(t,y,offset=0) {
    return new T.Vector3(-988+78*t-.64*offset, y, -770+65*t+.768*offset)
  }
  const deck=t=>14.15-1.05*t*t
  const pier=0x939ca0, cable=0xb7c1ca, girder=0x65727d
  for(const side of [-1,1]) {
    let last=anchor(-1.56,deck(-1.56),side*3.14)
    for(let j=1;j<=16;j++) {
      const t=-1.56+3.12*j/16
      const next=anchor(t,deck(t),side*3.14)
      beam(last,next,4.3,1.1,girder)
      last=next
    }
    for(const sign of [-1,1]) {
      for(let j=1;j<=4;j++) {
        const t=sign*(1+.14*j)
        beam(anchor(t,-1,side*3.14),anchor(t,deck(t),side*3.14),1.35,1.4,pier)
      }
      for(let j=1;j<=7;j++) {
        const top=anchor(sign,32+j*3.37,side*1.2)
        const near=sign*(1+j*.076)
        const far=sign*(1-j*.14)
        beam(top,anchor(near,deck(near),side*4.79),.30,.30,cable)
        beam(top,anchor(far,deck(far),side*4.79),.30,.30,cable)
      }
    }
  }
  for(const sign of [-1,1]) {
    beam(anchor(sign,58),anchor(sign,59),1.34,1.34,0xff3c28,3.5)
  }
  for(let i=-6;i<=6;i++) {
    const t=i*.24
    beam(anchor(t,deck(t)+.68,5),anchor(t,deck(t)+1.39,5),1,1,0xffdda2,.99)
  }
  // Approach viaducts sweep away from the back spans over the terminals.
  for(const [sign,points] of [
    [-1,[[-1140,-896,11],[-1173,-921,10],[-1207,-946,8]]],
    [1,[[-841,-656,10],[-813,-649,9],[-786,-651,8],[-758,-666,7],[-713,-703,5],[-682,-726,0]]]
  ]) {
    let last=anchor(sign*1.56,deck(1.56))
    for(const [x,z,y] of points) {
      const next=new T.Vector3(x,y,z)
      beam(last,next,9,1,girder)
      beam(new T.Vector3(x,-1,z),next,2.4,2.4,pier)
      last=next
    }
  }
}

function terminals(beam) {
  const steel=0x853c33, rig=0x60676f, cap=0xe3d0b7
  const stacks=[0x80362c,0x2b5663,0x734434,0xa5977b,0x31576a]
  // Quays facing the Rambler Channel. Approximate working positions of
  // mobile gantries, with a mixture of stowed and lowered booms.
  for(const [x,z,x1,z1,count] of [
    [-1017,-921,-1057,-1047,8], [-762,-773,-869,-739,6],
    [-820,-828,-702,-865,7], [-1159,-832,-1111,-835,3]
  ]) {
    const length=Math.hypot(x1-x,z1-z)
    const dx=(x1-x)/length, dz=(z1-z)/length
    for(let i=0;i<count;i++) {
      const along=(i+.5)*length/count, stowed=(i+count)%3!==0
      function at(d,y,w=0) {
        return new T.Vector3(x+dx*(along+w)-dz*d,y,z+dz*(along+w)+dx*d)
      }
      for(const w of [-2.1,2.1]) {
        beam(at(-8,-1,w),at(-3,12,w),.82,.72,steel)
        beam(at(-1,-1,w),at(-2,12,w),.82,.72,steel)
      }
      const crown=at(-3,18), tip=stowed ? at(4,24) : at(13,11.5)
      beam(at(-12,11),at(-1,11),3.8,.94,steel)
      beam(at(-1,11),tip,1.5,.85,steel)
      beam(at(-3,11),crown,2.9,.92,steel)
      beam(crown,at(-12,11),.5,.5,rig)
      beam(crown,tip,.5,.5,rig)
      beam(at(-12,12),at(-8,12),3.7,1.7,cap)
      beam(at(-8,13),at(-8,13.88),1.24,1.24,0xffb462,1.92)
      for(let j=0;j<3;j++) {
        const d=-17-6*j, h=1.4+.55*((i*3+j)%4)
        const w=Math.min(6,length/count*.42)
        beam(at(d,h*.5-1,-w),at(d,h*.5-1,w),3.6,h,stacks[(i+3*j)%stacks.length])
      }
    }
  }
}

// Bridge and port are outside the flight boundary. Instance the entire
// ensemble as one draw call and omit it in the lower precision water pass.
export function port(twilight) {
  const boxes=[]
  function beam(a,b,w,h,color,lamp=0) {
    const axis=b.clone().sub(a)
    const size=axis.length()
    axis.normalize()
    const right=new T.Vector3(axis.z,0,-axis.x)
    if(right.lengthSq()<.0001) right.set(1,0,0)
    else right.normalize()
    const matrix=new T.Matrix4().makeBasis(right,axis.clone().cross(right),axis)
    matrix.scale(new T.Vector3(w,h,size)).setPosition(a.clone().lerp(b,.5))
    boxes.push([matrix,new T.Color(color),lamp])
  }
  stonecutters(beam)
  terminals(beam)
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let mat
  if (rt) {
    const { TSL, WebGPU } = rt
    const uTwilight = TSL.uniform(twilight?.value ?? 0)
    if (twilight) uTwilight.onUpdate(() => { uTwilight.value = twilight.value ?? 0; return uTwilight.value }, TSL.NodeUpdateType.OBJECT)
    const vGlow = TSL.attribute('lamp', 'float').toVarying('portGlow')
    mat = new WebGPU.MeshLambertNodeMaterial()
    mat.emissiveNode = TSL.vertexColor().rgb.mul(vGlow).mul(uTwilight)
    mat.userData.uniforms = { twilight }
  } else {
    mat = new T.MeshLambertMaterial()
  }
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,boxes.length)
  for(let i=0;i<boxes.length;i++) {
    mesh.setMatrixAt(i,boxes[i][0])
    mesh.setColorAt(i,boxes[i][1])
  }
  const lamps=new Float32Array(boxes.map(box=>box[2]))
  mesh.geometry.setAttribute('lamp',new T.InstancedBufferAttribute(lamps,1))
  if (!rt) {
    mesh.material.onBeforeCompile=shader=>{
      matchHorizonContrast(shader)
      shader.uniforms.twilight=twilight
      shader.vertexShader='attribute float lamp; varying float glow;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n glow=lamp;')
      shader.fragmentShader='uniform float twilight; varying float glow;\n'+shader.fragmentShader.replace(
        '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance+=vColor.rgb*glow*twilight;')
    }
  }
  mesh.name='Stonecutters Bridge and Kwai Tsing terminals'
  mesh.userData.noReflection=true
  return mesh
}
