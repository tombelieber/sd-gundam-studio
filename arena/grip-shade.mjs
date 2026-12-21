import * as T from 'three'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'

// Contact occlusion measured in Set (gun) local space.
const gripGlsl=`
uniform mat4 viewGripL;
uniform mat4 viewGripR;
uniform vec2 gripLoad;

vec3 gripContact(vec3 p, float part) {
  float az = abs(p.z);
  float r2 = dot(p.xy, p.xy);
  if (az > 0.58 || r2 > 0.4624) return vec3(1.0);
  float ax = abs(p.x);

  // Clasp handle (w=0): r~0.07, z=-0.408..+0.311
  if (part < 0.5) {
    float onGrip = 1.0 - smoothstep(0.0081, 0.013225, r2);
    if (onGrip <= 0.001) return vec3(1.0);
    float inPalm = 1.0 - smoothstep(0.185, 0.295, az);
    float occ = onGrip * inPalm;
    float tr = mix(1.0, 0.28, occ);
    float butt = onGrip * smoothstep(0.18, 0.27, p.z) * (1.0 - smoothstep(0.28, 0.34, p.z));
    return tr * mix(vec3(1.0), vec3(1.05, 0.98, 0.91), occ) + vec3(0.05) * butt;
  }

  // Receiver underside (w=1): bottom z~-0.34, upper z~-0.70
  if (part < 1.5) {
    float underZ = smoothstep(-0.49, -0.34, p.z) * (1.0 - smoothstep(-0.22, -0.06, p.z));
    float overPalm = 1.0 - smoothstep(0.0144, 0.1444, r2);
    float bottomFace = 1.0 - smoothstep(0.085, 0.165, ax);
    float occ = underZ * overPalm * bottomFace;
    return mix(1.0, 0.50, occ) * mix(vec3(1.0), vec3(1.04, 0.98, 0.91), occ);
  }

  // Cuff (w=2): wrist gold ring center (+/-0.195,-0.239,0) and stock underside
  if (part < 2.5) {
    float bound = 1.0 - smoothstep(0.36, 0.4624, r2);
    vec3 dw = vec3(ax - 0.195, p.y + 0.239, p.z);
    float nearWrist = (1.0 - smoothstep(0.0025, 0.180625, dot(dw, dw))) * bound;
    float trW = mix(1.0, 0.51, nearWrist);
    float stockZ = smoothstep(-0.52, -0.32, p.z) * (1.0 - smoothstep(-0.24, -0.06, p.z));
    float stockY = smoothstep(-0.68, -0.48, p.y) * (1.0 - smoothstep(-0.08, 0.02, p.y));
    float stockX = 1.0 - smoothstep(0.10, 0.24, ax);
    float trS = mix(1.0, 0.74, stockZ * stockY * stockX * bound);
    return (trW * trS) * mix(vec3(1.0), vec3(1.05, 0.98, 0.90), nearWrist * 0.8);
  }

  // Fingers (w=3, r=0.072..0.205) and wrist (w=5)
  float gripZ = 1.0 - smoothstep(0.18, 0.30, az);
  float gap = (1.0 - smoothstep(0.005184, 0.021025, r2)) * gripZ;
  float uz = smoothstep(-0.46, -0.33, p.z) * (1.0 - smoothstep(-0.25, 0.03, p.z));
  float ur = 1.0 - smoothstep(0.0484, 0.1156, r2);
  float lat = 1.0 - smoothstep(0.14, 0.24, ax);
  float under = uz * ur * lat;
  float heel = 0.0;
  if (part > 4.5) {
    vec3 dh = vec3(ax - 0.195, p.y + 0.239, p.z);
    heel = 1.0 - smoothstep(0.0064, 0.0529, dot(dh, dh));
  }
  float tr = mix(1.0, 0.42, gap) * mix(1.0, 0.50, under) * mix(1.0, 0.78, heel);
  float warmW = clamp(gap * 0.7 + under * 0.85, 0.0, 1.0);
  return tr * mix(vec3(1.0), vec3(1.06, 0.97, 0.87), warmW);
}

vec3 gripTransmission(vec3 viewPoint, float part) {
  if (gripLoad.x <= 0.001 && gripLoad.y <= 0.001) return vec3(1.0);
  if (abs(part - 4.0) < 0.5 || part < -0.5 || part > 5.5) return vec3(1.0);
  vec3 p;
  float w = 0.0;
  if (gripLoad.x > 0.001 && gripLoad.y > 0.001) {
    vec3 pL = (viewGripL * vec4(viewPoint, 1.0)).xyz;
    vec3 pR = (viewGripR * vec4(viewPoint, 1.0)).xyz;
    if (dot(pL, pL) <= dot(pR, pR)) {
      p = pL;
      w = gripLoad.x;
    } else {
      p = pR;
      w = gripLoad.y;
    }
  } else if (gripLoad.x > 0.001) {
    p = (viewGripL * vec4(viewPoint, 1.0)).xyz;
    w = gripLoad.x;
  } else {
    p = (viewGripR * vec4(viewPoint, 1.0)).xyz;
    w = gripLoad.y;
  }
  return mix(vec3(1.0), gripContact(p, part), w);
}
`

export function gripShade(material){
  const matL=new T.Matrix4(),matR=new T.Matrix4(),load=new T.Vector2()
  if(material?.isNodeMaterial||isActiveWebGPU()){
    const {TSL}=requireTslRuntime()
    const {Fn,If,float,vec3,vec4,attribute,uniform,mix,clamp,smoothstep,abs,dot,positionView,select}=TSL
    const uMatL=uniform(matL)
    const uMatR=uniform(matR)
    const uLoad=uniform(load)
    const vPanel=attribute('panelPosition','vec4').toVarying('vGripPanel')
    const vCoat=attribute('finish','vec3').toVarying('vGripCoat')
    const gripContact=(p,part)=>{
      const az=abs(p.z),ax=abs(p.x),r2=dot(p.xy,p.xy)
      const inRange=az.lessThanEqual(0.58).and(r2.lessThanEqual(0.4624))
      const onGrip=float(1).sub(smoothstep(0.0081,0.013225,r2))
      const occ0=onGrip.mul(float(1).sub(smoothstep(0.185,0.295,az)))
      const c0=mix(vec3(1,1,1),vec3(1.05,0.98,0.91),occ0).mul(mix(1,0.28,occ0))
      const occ1=smoothstep(-0.49,-0.34,p.z).mul(float(1).sub(smoothstep(-0.22,-0.06,p.z))).mul(float(1).sub(smoothstep(0.0144,0.1444,r2))).mul(float(1).sub(smoothstep(0.085,0.165,ax)))
      const c1=mix(vec3(1,1,1),vec3(1.04,0.98,0.91),occ1).mul(mix(1,0.5,occ1))
      const bound=float(1).sub(smoothstep(0.36,0.4624,r2))
      const dw=vec3(ax.sub(0.195),p.y.add(0.239),p.z)
      const nearW=float(1).sub(smoothstep(0.0025,0.180625,dot(dw,dw))).mul(bound)
      const c2=mix(vec3(1,1,1),vec3(1.05,0.98,0.90),nearW.mul(0.8)).mul(mix(1,0.51,nearW))
      const gap=float(1).sub(smoothstep(0.005184,0.021025,r2)).mul(float(1).sub(smoothstep(0.18,0.3,az)))
      const under=smoothstep(-0.46,-0.33,p.z).mul(float(1).sub(smoothstep(-0.25,0.03,p.z))).mul(float(1).sub(smoothstep(0.0484,0.1156,r2))).mul(float(1).sub(smoothstep(0.14,0.24,ax)))
      const c3=mix(vec3(1,1,1),vec3(1.06,0.97,0.87),clamp(gap.mul(0.7).add(under.mul(0.85)),0,1)).mul(mix(1,0.42,gap)).mul(mix(1,0.5,under))
      const col=select(part.lessThan(0.5),c0,select(part.lessThan(1.5),c1,select(part.lessThan(2.5),c2,c3)))
      return select(inRange,col,vec3(1,1,1))
    }
    const trans=Fn(()=>{
      const out=vec3(1,1,1).toVar()
      const validPart=abs(vPanel.w.sub(4)).greaterThanEqual(0.5).and(vPanel.w.greaterThanEqual(-0.5)).and(vPanel.w.lessThanEqual(5.5))
      If(uLoad.x.greaterThan(0.001).or(uLoad.y.greaterThan(0.001)).and(validPart),()=>{
        const vp=vec4(positionView,1)
        const pL=uMatL.mul(vp).xyz
        const pR=uMatR.mul(vp).xyz
        const pickL=uLoad.x.greaterThan(0.001).and(uLoad.y.lessThanEqual(0.001).or(dot(pL,pL).lessThanEqual(dot(pR,pR))))
        const p=select(pickL,pL,pR)
        const w=select(pickL,uLoad.x,uLoad.y)
        out.assign(mix(vec3(1,1,1),gripContact(p,vPanel.w),w))
      })
      return mix(out,vec3(1,1,1),smoothstep(0,0.45,vCoat.b))
    })()
    material.colorNode=(material.colorNode||vec3(1,1,1)).mul(trans)
    material.customProgramCacheKey=(()=>{const prev=material.customProgramCacheKey?.()||'';return ()=>prev+'-grip-tsl'})()
    function clear(){load.set(0,0)}
    function hold(side,frame,scale){
      const w=T.MathUtils.smoothstep(scale,.7,.98)
      if(side==='L'){matL.copy(frame).invert();load.x=w}
      else if(side==='R'){matR.copy(frame).invert();load.y=w}
    }
    return {clear,hold}
  }
  const viewGripL={value:matL},viewGripR={value:matR},gripLoad={value:load}
  const compile=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-grip'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    shader.uniforms.viewGripL=viewGripL
    shader.uniforms.viewGripR=viewGripR
    shader.uniforms.gripLoad=gripLoad
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',gripGlsl+'\nvoid main() {')
      .replace('#include <opaque_fragment>',`
        outgoingLight*=mix(gripTransmission(-vViewPosition,vPanel.w),vec3(1.0),smoothstep(0.0,0.45,coat.b));
        #include <opaque_fragment>`)
  }
  function clear(){load.set(0,0)}
  function hold(side,frame,scale){
    const w=T.MathUtils.smoothstep(scale,.7,.98)
    if(side==='L'){
      matL.copy(frame).invert()
      load.x=w
    }else if(side==='R'){
      matR.copy(frame).invert()
      load.y=w
    }
  }
  return {clear,hold}
}
