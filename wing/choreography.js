import * as T from 'three'
import {nose,seamPose,pairLight} from './mating'
import {flyby,watch} from './formation'
import {v,pink,green,ice,white} from './flow'
import {clamp,ramp,pulse,scatter,swarmBeat,swarmFlash} from './score'
import {isActiveWebGPU,requireTslRuntime} from '../arena/renderer-backend.mjs'
import {createNodeMaterial} from '../arena/tsl-helpers.mjs'

const {PI,sin,cos}=Math,tau=PI*2
const Y=v(0,1,0)
const q=new T.Quaternion()
function place(w,p,dir,roll){
 const o=w.carrier
 o.visible=true
 o.position.copy(p)
 o.quaternion.setFromUnitVectors(Y,dir.clone().normalize()).multiply(q.setFromAxisAngle(Y,roll))
 o.updateMatrixWorld(true)
}
function sparks(fx,p,k,t,c){
 if(k<.01)return
 for(let i=0;i<29;i++){
    const a=2.4*i+t*.63,u=(scatter(i)+t*1.42)%1
    const d=v(cos(a),sin(a),sin(a*3.42)).multiplyScalar(.76*k)
    const pos=p.clone().addScaledVector(d,u)
    fx.segment(pos,pos.clone().addScaledVector(d,.04+.21*scatter(i+14)),.0054,c,k*(1-u),0)
 }
}
export function solo(wings,fx,{id,t},clock){
 const twin=id==='twin',dash=id==='dash',shot=id==='shoot'
 const u=t/(twin?4.5:dash?3.4:shot?3.2:4.5)
 const boost=dash?pulse(t,.23,1.18,2.22,3.29):twin?pulse(t,1.42,2.03,3.03,3.98):0
 const merge=twin?pulse(t,.52,1.73,3.44,4.36):0
 const shift=shot?pulse(t,.77,1.05,1.58,2.17):0
 const beam=shot?pulse(t,.86,1.06,1.4,1.77):0
 const x=dash?-1.27+2.81*pulse(t,.72,2.08,2.61,3.38):shot?-2.34-.16*shift:twin?-2.34+1.08*boost:-1.62+.52*sin(tau*u)
 const a=.27+sin(u*tau)*.114
 const normal=v(-sin(a),cos(a),0)
 const direction=v(cos(a),sin(a),.08*cos(tau*u))
 direction.normalize()
 const root=v(x,.32*sin(u*tau*2)+x*.25,.34*cos(u*tau))
 const push=w=>fx.exhaust(w,.27+.72*boost+.14*shift,clock,boost+.1+.16*sin(u*PI))
 if(twin){
    // Left and right copies of the same index have matching lengths and
    // opposite-handed tooling. Both notches must face out of the seam.
    const a=wings[0],b=wings[4]
    const gap=.737*(1-merge)
    for(const w of [a,b]){
       const {p,q}=seamPose(w,root,direction,normal,gap)
       const o=w.carrier
       o.position.copy(p);o.quaternion.copy(q);o.visible=true
       o.updateMatrixWorld(true)
       push(w)
    }
    const k=pulse(t,.16,.63,3.7,4.36)
    const contact=pairLight(a,b,fx,direction,k,(2.09+1.08*boost)*k,clock)
    if(contact){
       sparks(fx,contact,1.2*pulse(t,1.73,1.79,1.86,2.17),clock,[1.15,.475,.2])
       fx.flashRing(contact,clamp((t-1.73)/.41),.57,pink,1.39)
    }
    return
 }
 const w=wings[0]
 place(w,root,direction,sin(tau*u)*.58-.38)
 push(w)
 if(shot){
    const p=nose(w)
    if(fx.beam)fx.beam('jade',p,direction,t-.86,.742,.77,1)
    else{
       // Retain the original motion-only strip for offline sampling.
       const end=p.clone().addScaledVector(direction,5.9*beam)
       fx.stroke(p,end,.162,green,beam,clock,.3,.53)
       fx.stroke(p,end,.052,white,.82*beam,clock,1,.58)
    }
 }
}

export function makePrism(scene){
 const prism=new T.Group()
 const geo=new T.IcosahedronGeometry(.72,0)
 const coreMat=isActiveWebGPU()?(()=>{
  const {TSL}=requireTslRuntime()
  const {Fn,float,vec3,vec4,varying,abs,max,pow,normalize,normalLocal,modelNormalMatrix,modelViewMatrix,cameraProjectionMatrix,positionLocal}=TSL
  const vFace=varying(vec3(0,0,1),'vPrismFace')
  const m=createNodeMaterial('base',{toneMapped:false})
  m.vertexShader='';m.fragmentShader=''
  m.vertexNode=Fn(()=>{vFace.assign(modelNormalMatrix.mul(normalLocal));return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal,1)))})()
  m.fragmentNode=Fn(()=>{
   const n=normalize(vFace)
   const vv=pow(max(0,float(1).sub(abs(n.z))),2).add(max(n.y,0).mul(0.55))
   return vec4(vec3(0.21,0.058,0.153).add(vec3(0.89,0.32,0.045).mul(vv)),1)
  })()
  return m
 })():new T.ShaderMaterial({
   vertexShader:`varying vec3 face;
   void main(){face=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`varying vec3 face;
   void main(){vec3 n=normalize(face);float v=pow(1.-abs(n.z),2.)+.55*max(n.y,0.);
   gl_FragColor=vec4(vec3(.21,.058,.153)+vec3(.89,.32,.045)*v,1.);}`})
 const core=new T.Mesh(geo,coreMat)
 const edges=new T.LineSegments(new T.EdgesGeometry(geo),new T.LineBasicMaterial({color:0xff9031}))
 prism.add(core,edges)
 for(const count of [1,-1]){
   const ring=new T.Mesh(new T.TorusGeometry(.94,.011,6,80,4.71),new T.MeshBasicMaterial({color:0xf0aa5e}))
   ring.rotation.set(1.04*count,.28,.82*count)
   prism.add(ring)
 }
 prism.traverse(o=>o.layers.set(1))
 scene.add(prism)
 return prism
}
// Authored abstract light show. Eight different looping curves with jittered
// radii, velocities and elevations, sampled from the same clock as the trails.
function orbit(i,t,seed){
 const phase=i*tau/8,theta=phase+t*.59+.20*sin(t*2.52+phase)+.13*cos(2.47*t+seed+i)
 const r=6.44+.69*sin(t*1.76+phase*3+seed)+.47*sin(3.59*t+i*1.719+seed)
 return v(r*cos(theta),.796*r*sin(theta),2.28*sin(t*1.61+i*3.75+seed)+.69*cos(t*2.58+i))
}
export function field(wings,fx,prism,s,t,seed){
 const close=s.id==='pierce'
 prism.visible=true
 prism.rotation.set(.38*t,.71*t,.25*t)
 let flash=0
 for(const w of wings){
    const i=w.index
    const team=w.i
    const roll=.68*sin(i*4.387+t*3.287)+.32*cos(t*1.375+seed+i)
    const pose=close?flyby(w,t,seed):watch(w,orbit(i,t,seed),roll)
    const {p,q,phase=0,link=0,direction:travel}=pose
    const flare=close?pulse(phase,.24,.62,1.14,1.68):0
    const pass=close?pulse(phase,.69,.861,.897,1.18):0
    const o=w.carrier
    o.visible=true
    o.position.copy(p)
    o.quaternion.copy(q)
    o.updateMatrixWorld(true)
    const end=nose(w)
    const beat=swarmBeat(t,i,seed)
    const beam=close?0:swarmFlash(beat)
    fx.exhaust(w,.26+(.35+.3*sin(t*4+i))*(1-link)+link*.68,t,link*.73+.25)
    if(!close){
       if(fx.beam)fx.beam('jade',end,end.clone().negate().normalize(),beat-.34,.192,i,.742,end.length())
       else{
          const last=end.clone().multiplyScalar(1-ramp(beat,.34,.411))
          fx.stroke(end,last,.152,green,beam,t,i,.72,i)
          fx.stroke(end,last,.061,white,.81*beam,t,i,.53)
       }
       flash=Math.max(flash,beam)
       fx.flashRing(v(),clamp((beat-.418)*3.28),1.03,green,.68)
    }else if(w.side===-1){
       // Both transforms are now current, even after a seek or frame reversal.
       pairLight(wings[team],w,fx,travel,flare,2.46*flare,t)
       fx.flashRing(v(),clamp((phase-.807)/.42),1.48,pink,1.65)
       sparks(fx,v(),pass*1.86,t,[1.26,.6,.18])
       flash=Math.max(flash,pass)
    }
    if(link<.98){
      let prev=p
      for(let j=1;j<=15;j++){
        const u=j/15,back=close?flyby(w,t-u*.25,seed).p:orbit(i,t-u*.42,seed)
        fx.segment(prev,back,.025*(1-u)+.004,ice,(1-u)*.8*(1-link),.59*(1-u)*(1-link));prev=back
      }
    }
 }
 fx.glow(v(0,0,0),2.37,close?pink:green,.38+.84*flash,t)
 fx.glow(v(0,0,-.86),1.6,white,.83*flash,t,t*.63)
 prism.scale.setScalar(1-.18*flash)
 return flash
}
