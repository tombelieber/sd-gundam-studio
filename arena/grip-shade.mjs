import * as T from 'three'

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
