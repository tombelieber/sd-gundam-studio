import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'

// Use the already evaluated Studio emission points on the pilot's own
// lacquer. Ordinary scene lights would also brighten entire neighbourhoods
// and force a new lighting program whenever the number of beams changed.
const declarations=`
  uniform vec4 weaponPoint[10],weaponTint[10],railPulse[2];
  uniform int weaponCount;
  uniform float weaponSpill,weaponScale;
  vec3 armourBounce(vec3 n,vec3 view,vec4 source,vec4 ink,bool rail){
    vec3 delta=(viewMatrix*vec4(source.xyz,1.)).xyz+vViewPosition;
    float d2=dot(delta,delta);
    vec3 toLight=delta*inversesqrt(max(d2,.00001));
    float edge=pow(1.-clamp(dot(n,view),0.,1.),2.);
    vec3 halfDir=view+toLight;
    halfDir*=inversesqrt(max(dot(halfDir,halfDir),.00001));
    float glint=pow(clamp(dot(n,halfDir),0.,1.),rail?9.:12.);
    float lit=max(0.,dot(n,toLight));
    if(rail){
      float power=source.w/(1.+d2*.73/(weaponScale*weaponScale));
      return power*(vec3(1.,.65,.198)*(.389+lit*.643+.557*edge)+vec3(1.,.91,.57)*glint*.93);
    }
    float power=source.w/(1.+d2*ink.w);
    vec3 bounced=ink.rgb*(.207+lit*.783+edge*.64);
    return power*(bounced+mix(ink.rgb,vec3(1.),.47)*glint*.81);
  }
`
const spill=`
  vec3 eyeRay=normalize(vViewPosition);
  for(int i=0;i<2;i++){
    if(railPulse[i].w>.0001)
      outgoingLight+=weaponSpill*armourBounce(normal,eyeRay,railPulse[i],vec4(0.),true);
  }
  for(int i=0;i<10;i++){
    if(i>=weaponCount)break;
    outgoingLight+=weaponSpill*armourBounce(normal,eyeRay,weaponPoint[i],weaponTint[i],false);
  }
  #include <opaque_fragment>
`

function attachCoatLightsTSL(material,data){
  const {TSL}=requireTslRuntime()
  const {
    Fn,If,Loop,float,int,vec3,vec4,uniform,uniformArray,mix,clamp,max,dot,pow,
    inversesqrt,normalize,positionView,normalView,cameraViewMatrix
  }=TSL
  const uPoints=uniformArray(data.lightPoint.value,'vec4')
  const uTints=uniformArray(data.lightColor.value,'vec4')
  const uRails=uniformArray(data.pulseLight.value,'vec4')
  const uCount=uniform(0,'int')
  const uSpill=uniform(0)
  const uScale=uniform(data.scale?.value||0.392)
  const wrapScalar=(src,node)=>{
    if(!src||typeof src!=='object'||!('value' in src))return
    const d=Object.getOwnPropertyDescriptor(src,'value')
    if(d&&!d.configurable)return
    let v=src.value
    Object.defineProperty(src,'value',{
      configurable:true,enumerable:true,
      get(){return node.value},
      set(next){v=next;node.value=next}
    })
    node.value=v
  }
  wrapScalar(data.lightCount,uCount)
  wrapScalar(data.strength,uSpill)
  wrapScalar(data.scale,uScale)

  const armourBounce=(n,view,source,ink,isRail)=>{
    const delta=cameraViewMatrix.mul(vec4(source.xyz,1)).xyz.sub(positionView)
    const d2=dot(delta,delta)
    const toLight=delta.mul(inversesqrt(max(d2,1e-5)))
    const edge=pow(float(1).sub(clamp(dot(n,view),0,1)),2)
    const halfSum=view.add(toLight)
    const halfDir=halfSum.mul(inversesqrt(max(dot(halfSum,halfSum),1e-5)))
    const glint=pow(clamp(dot(n,halfDir),0,1),isRail?9:12)
    const lit=max(0,dot(n,toLight))
    if(isRail){
      const pwr=source.w.div(float(1).add(d2.mul(0.73).div(max(uScale.mul(uScale),1e-5))))
      return pwr.mul(vec3(1,0.65,0.198).mul(float(0.389).add(lit.mul(0.643)).add(edge.mul(0.557))).add(vec3(1,0.91,0.57).mul(glint.mul(0.93))))
    }
    const pwr=source.w.div(float(1).add(d2.mul(ink.w)))
    const bounced=ink.rgb.mul(float(0.207).add(lit.mul(0.783)).add(edge.mul(0.64)))
    return pwr.mul(bounced.add(mix(ink.rgb,vec3(1,1,1),0.47).mul(glint.mul(0.81))))
  }

  const spillNode=Fn(()=>{
    const total=vec3(0,0,0).toVar()
    If(uSpill.greaterThan(0.0001),()=>{
      const n=normalize(normalView)
      const eyeRay=normalize(positionView.negate())
      Loop(2,({i})=>{
        const rp=uRails.element(i)
        If(rp.w.greaterThan(0.0001),()=>{
          total.addAssign(armourBounce(n,eyeRay,rp,vec4(0,0,0,0),true))
        })
      })
      Loop(10,({i})=>{
        If(int(i).lessThan(uCount),()=>{
          total.addAssign(armourBounce(n,eyeRay,uPoints.element(i),uTints.element(i),false))
        })
      })
      total.mulAssign(uSpill)
    })
    return total
  })()

  const prevEmissive=material.emissiveNode||vec3(0,0,0)
  material.emissiveNode=prevEmissive.add(spillNode)
  material.needsUpdate=true
}

export function coatLights(material,data){
  if(!material||!data||material.userData.armamentLit)return
  material.userData.armamentLit=true
  if(material.isNodeMaterial||isActiveWebGPU()){
    attachCoatLightsTSL(material,data)
    return
  }
  const compile=material.onBeforeCompile
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-armament'
  material.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    Object.assign(shader.uniforms,{
      weaponPoint:data.lightPoint,weaponTint:data.lightColor,weaponCount:data.lightCount,
      railPulse:data.pulseLight,weaponSpill:data.strength,weaponScale:data.scale,
    })
    // The standard shader declares vViewPosition before the clipping code.
    shader.fragmentShader=shader.fragmentShader
      .replace('void main() {',declarations+'\nvoid main() {')
      .replace('#include <opaque_fragment>',spill)
  }
  material.needsUpdate=true
}
