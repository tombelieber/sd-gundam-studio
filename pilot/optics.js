import {Vector3,MathUtils} from 'three'

// Separate previews of the authored light layers. Each one uses the active
// attachment's world matrix so camera orbit and movement remain independent.
export function pilotLight(clip,t,n,fx,pulse){
 if(clip==='Waist'){
   pulse.draw(t-2.423)
   return
 }
 if(clip!=='Link'&&clip!=='Core')return
 const linked=clip==='Link'
 const node=linked?n['Slide.R']:n['ZGMF-X20A']
 const a=linked?new Vector3(0,.761,.033):new Vector3(0,-.413,1.18)
 const d=linked?new Vector3(0,1,0):new Vector3(0,.025,1)
 const color=linked?[.17,1,.61]:[1,.07,.32]
 const u=t-(linked?6.018:2.429)
 const k=MathUtils.smoothstep(u,0,.06)*(1-MathUtils.smoothstep(u,linked?.31:.78,linked?.53:1.14))
 a.applyMatrix4(node.matrixWorld)
 d.transformDirection(node.matrixWorld)
 fx.glow(a,2.65,color,k*1.68,t)
 fx.stroke(a,a.clone().addScaledVector(d,21*MathUtils.smoothstep(u,0,.16)),.47,color,k,t,1.7,.74)
}
