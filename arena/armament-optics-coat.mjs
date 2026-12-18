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

export function coatLights(material,data){
  if(!material||!data||material.userData.armamentLit)return
  material.userData.armamentLit=true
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
