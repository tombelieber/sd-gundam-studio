import * as T from 'three'
import {palette,blend} from '../stage/effects'
import fan from '../fans.json'
import {clamp,ramp} from './score'
import {isActiveWebGPU,requireTslRuntime} from '../arena/renderer-backend.mjs'
import {createNodeMaterial} from '../arena/tsl-helpers.mjs'

export const v=(...n)=>new T.Vector3(...n)
export const point=(node,...a)=>v(...a).applyMatrix4(node.matrixWorld)
export const ice=[.16,.55,1.18],white=[.75,.97,1.04],violet=[.38,.16,1.13]
export const green=[.047,1.25,.436],pink=[1.27,.15,.63]
const {sin,cos,PI}=Math

// Centre of the same stepped trapezoid modelled by parts/I_pack.py.
// The wing grills are separate air vents and never generate main plumes.
export const driveReach=k=>1.525*(.33+2.28*k+.96*ramp(k,0,.32))
export function mainPort(pack,side){
  const y=-.121+side*.298
  return (d,x=0,z=0)=>point(pack,x,1.16*y+z,-1.13*(1.711+.096*y)-d-.027)
}
export function tailPort(w){
  const a=-w.side*fan.flank[w.i]
  const r=fan.profile
  const centre=a*(fan.offset-r.heelCentre)*fan.width[w.i]
  return (d,x=0,z=0)=>point(w.carrier,centre+x,r.heel-.003-d,z)
}
// Local tangent follows the long red rim. The short side runs along Z.
// The opposite leaf sits in another depth layer and has its own real opening.
export function grillePort(joints,side,layer){
 const port=fan.vent
 const [dx,dy]=port.axis,[x,y,z]=port.centre
 const h=Math.hypot(dx,dy),u=dx/h,v=dy/h,r=layer===0?1:-1
 const cowl=joints['Crest'+layer+(side===1?'.L':'.R')]
 return (d,a=0,b=0)=>point(cowl,side*(x+u*a+v*d),y+v*a-u*d,r*(z+b))
}
export const ventReach=heat=>.4+.94*heat
// One transparent batch, including the little vortices and ion trails. Each
// ribbon tapers in space and fades in time rather than turning off at its tip.
function wisps(scene,camera){
 const geo=new T.BufferGeometry()
 const coords=new T.BufferAttribute(new Float32Array(6*3*6144),3).setUsage(T.DynamicDrawUsage)
 const colours=new T.BufferAttribute(new Float32Array(coords.count*3),3).setUsage(T.DynamicDrawUsage)
 geo.setAttribute('position',coords)
 geo.setAttribute('tint',colours)
 const mat=isActiveWebGPU()?(()=>{
  const {WebGPU,TSL}=requireTslRuntime()
  const {Fn,vec3,vec4,attribute,varying,cameraViewMatrix,cameraProjectionMatrix,positionLocal}=TSL
  const aTint=attribute('tint','vec3'),vCol=varying(vec3(0,0,0),'vWispCol')
  const m=createNodeMaterial('base',{...blend,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
  m.vertexShader='';m.fragmentShader=''
  m.vertexNode=Fn(()=>{vCol.assign(aTint);return cameraProjectionMatrix.mul(cameraViewMatrix.mul(vec4(positionLocal,1)))})()
  m.fragmentNode=Fn(()=>vec4(vCol,0))()
  return m
 })():new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,
 vertexShader:`attribute vec3 tint; varying vec3 color;
 void main(){color=tint;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
 fragmentShader:`varying vec3 color;
 void main(){gl_FragColor=vec4(color,0.);}`})
 const mesh=new T.Mesh(geo,mat)
 mesh.layers.set(1);mesh.frustumCulled=false;mesh.renderOrder=3
 scene.add(mesh)
 let n=0
 const dir=v(),edge=v()
 function segment(a,b,r,c,k,l=k){
    if(n+6>coords.count)throw Error('Ribbon budget exceeded')
    edge.subVectors(camera.position,a).cross(dir.subVectors(b,a)).normalize().multiplyScalar(r)
    for(let i=0;i<6;i++){
      const isEnd=i===1||i===3||i===5,sign=i===0||i===1||i===3?1:-1
      const p=isEnd?b:a,weight=isEnd?l:k
      coords.setXYZ(n,p.x+sign*edge.x,p.y+sign*edge.y,p.z+sign*edge.z)
      colours.setXYZ(n++,weight*c[0],weight*c[1],weight*c[2])
    }
 }
 function flush(){
   mesh.visible=n>0
   geo.setDrawRange(0,n)
   for(const a of [coords,colours]){
     a.clearUpdateRanges()
     if(n){a.addUpdateRange(0,n*3);a.needsUpdate=true}
   }
   n=0
 }
 return {segment,flush,reset(){n=0}}
}
export function air(scene,camera){
 const fx=palette(scene,camera),ribbon=wisps(scene,camera)
 // Local coordinates keep airflow tied to each vent through yaw, banking
 // and disassembly. A travelling curl grows as each streak leaves its slot.
 function curl(at,t,seed,k,dist,radius,count=11,c=ice){
    if(k<.01)return
    for(let i=0;i<count;i++){
       const offset=i*2.39996+seed
       const speed=.64+.29*cos(offset*1.35)
       const phi=(i*.618034+t*speed+seed)%1
       let last,alpha=0
       for(let j=0;j<=9;j++){
         const u=phi*.96+j*.039-.312
         const a=offset+u*(2.4+1.6*sin(offset))+1.05*sin(u*4.4-2.4*t+offset)
         const r=radius*(.32+.9*u)*(.91+.24*sin(7.4*u-4*t+seed))
         const p=at(dist*u,cos(a)*r,sin(a)*r)
         const b=k*sin(PI*clamp(u))**.7*sin(PI*j/9)*(.51+.32*cos(i))
         if(j&&alpha+b>.002)ribbon.segment(last,p,(.004+.0055*(i%3))*(.61+radius),i%3===1?white:c,alpha,b)
         last=p;alpha=b
       }
    }
 }
 function jet(at,size,k,t,seed,distance=(.33+k*2.91)*size,tint=ice){
    if(k<=.001)return
    const f=.96+.053*sin(t*31+seed)+.036*sin(t*17-seed)
    const d=distance*f
    const core=at(.019,0,0)
    fx.glow(core,(.58+1.18*k)*size,tint,1.49*Math.sqrt(k),t,.27)
    fx.glow(core,.67*size,white,1.23*k,t)
    fx.stroke(core,at(d,0,0),size*(.154+.26*k),tint,1.22*k,t,seed,.042)
    fx.stroke(core,at(d*.68,0,0),size*(.116+.059*k),white,1.36*k,t,seed,.014)
    for(let i=0;i<5;i++){
       const s=i*1.256+seed+t*.23
       const a=.172*size*cos(s),b=.16*size*sin(s)
       fx.stroke(at(0,.36*a,.36*b),at(d*(.68+.18*cos(i+t*5)),a,b),size*.094,
          i%2?tint:tint===ice?violet:ice,.61*k,t,seed+i,.026)
    }
    curl(at,t*2.7,seed,k,d*1.22,.276*size,9)
 }
 function drive(joints,s,t){
    const {power,heat}=s
    const pack=joints.Backpack
    const boost=ramp(power,.43,.97)
    const tint=[.30+.26*boost,.82-.41*boost,1.19]
    for(const side of [1,-1]){
      const at=mainPort(pack,side)
      jet(at,1.22,Math.pow(power,.56),t,side+1,driveReach(power),tint)
      if(heat<.001)continue
      for(let layer=0;layer<2;layer++){
        const port=grillePort(joints,side,layer)
        const count=12
        for(let j=0;j<count;j++){
          // Parallel at the lip. A small shear layer grows in the free stream.
          const phase=j*2.39996+layer*1.4+side
          const a=fan.vent.length*.424*((j+.5)*2/count-1)
          const b=fan.vent.width*.27*cos(phase)
          const len=ventReach(heat)*(.83+.17*cos(phase+t*4.03))
          const speed=t*(.98+.41*sin(phase))
          let last,alpha=0
          for(let m=0;m<=14;m++){
             const u=m/14,spread=u*u*(.068+heat*.09)
             const lift=spread*sin(phase+u*6.8-t*5.37)
             const drift=spread*.66*cos(phase-u*4.68+t*3.01)
             const p=port(len*u,a+lift,b+drift)
             const wave=.38+.62*(.5+.5*cos(u*10.2-speed*6.283+phase))
             const intensity=wave*heat*(1-u)**1.17*(j%2?.168:.244)
             if(m)ribbon.segment(last,p,.005+.006*u,[.46,.768,.956],alpha,intensity)
             last=p;alpha=intensity
          }
        }
      }
    }
 }
 function exhaust(w,k,t,aux=0){
    const a=-w.side*fan.flank[w.i],node=w.carrier
    const tail=tailPort(w)
    jet(tail,.795,k,t,w.index+.44)
    if(aux>.02){
      const slot=(d,x,z)=>point(node,a*((fan.offset-fan.profile.sideCentre)*fan.width[w.i]+d*.42)+x,.892-d,z)
      fx.glow(slot(0,0,0),.36,ice,aux*.86,t)
      fx.stroke(slot(0,0,0),slot(.61*aux,0,0),.066,ice,.85*aux,t,w.index,.033)
      for(const face of [-1,1]){
         const vent=(d,x,z)=>point(node,(fan.offset-fan.profile.cheekCentre)*fan.width[w.i]*a+x,.229-d,face*(.183+d*.31)+z)
         curl(vent,t*2.8,w.index+3+face,.82*aux,.77*aux,.116,6)
         fx.stroke(vent(0,0,0),vent(.45*aux,0,0),.05,ice,.52*aux,t,8+face,.06)
      }
    }
 }
 function flashRing(at,u,r,c,k){
    if(u<=0||u>=1||k<=0)return
    const place=phi=>v(r*u*cos(phi),r*u*sin(phi),0).applyQuaternion(camera.quaternion).add(at)
    let a=place(0)
    for(let i=1;i<=66;i++){
      const b=place(i*2*PI/66)
      ribbon.segment(a,b,.012*r,c,(1-u)*k,(1-u)*k);a=b
      if(i%3===0)ribbon.segment(a,a.clone().sub(at).multiplyScalar(1.12+.25*cos(i*2.4)).add(at),.007*r,c,k*(1-u),0)
    }
 }
 return {...fx,drive,exhaust,flashRing,curl,...ribbon,
   clear(){fx.clear();ribbon.reset()}}
}
