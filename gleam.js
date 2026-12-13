import * as T from 'three'

export const sparkle=`
 uniform vec3 eyes[2];
 uniform float gleam, headOn;
 vec3 lens(vec2 u){
    vec2 px=vec2(res.x/res.y,1.);
    float width=clamp(length((eyes[0].xy-eyes[1].xy)*px),.033,.36);
    vec3 light=vec3(0.);
    for(int i=0;i<2;i++){
       vec3 o=eyes[i];
       if(min(min(o.x,o.y),min(1.-o.x,1.-o.y))<.0)continue;
       float visible=1.-smoothstep(.035,.157,o.z-depth(o.xy));
       vec2 d=(u-o.xy)*px/width;
       float r=length(d);
       float trail=exp(-abs(d.y+d.x*.042)*123.-abs(d.x)*1.88);
       float tip=exp(-abs(d.x-d.y*.35)*122.-abs(d.y)*12.);
       float star=exp(-r*21.);
       light+=visible*(exp(-r*r*13.)*vec3(.244,.121,.003)+
             vec3(.968,.79,.145)*(star*.68+trail*1.71+tip*1.1)*gleam+
             vec3(1.,.63,.095)*gleam*.522*exp(-r*r*5.2));
    }
    return headOn*light;
 }`

const origin=new T.Vector3()
const side = new T.Vector3()
export function shine(camera,head,uniforms,amount){
   head.updateWorldMatrix(true,false)
   const forward=head.worldToLocal(origin.copy(camera.position)).normalize().z
   uniforms.headOn.value=T.MathUtils.smoothstep(forward,.18,.75)
   uniforms.gleam.value=amount
   for(let i=0;i<2;i++){
      side.set((i?1:-1)*.320,-.236,1.144).applyMatrix4(head.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
      const dist=-side.z
      side.applyMatrix4(camera.projectionMatrix)
      uniforms.eyes.value[i].set(side.x*.5+.5,side.y*.5+.5,dist)
   }
}
