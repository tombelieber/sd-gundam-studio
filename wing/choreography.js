import * as T from 'three'
import fan from '../fans.json'
import {v,point,pink,green,ice,white} from './flow'
import {clamp,mix,ramp,pulse} from './score'

const {PI,sin,cos}=Math,tau=PI*2
const Y=v(0,1,0)
const q=new T.Quaternion()
const scatter=x=>{const y=sin(42.801*x+38.36)*87325.19;return y-Math.floor(y)}
const tip=w=>point(w.carrier,-w.side*fan.flank[w.i]*.132,fan.length[w.i]-fan.socket,0)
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
 const charge=shot?pulse(t,.18,.91,1.39,1.95):0
 const beam=shot?pulse(t,.86,1.06,1.4,1.77):0
 const x=dash?-1.27+2.81*pulse(t,.72,2.08,2.61,3.38):shot?-2.34-.16*shift:twin?-2.34+1.08*boost:-1.62+.52*sin(tau*u)
 const a=.27+sin(u*tau)*.114
 const normal=v(-sin(a),cos(a),0)
 const direction=v(cos(a),sin(a),.08*cos(tau*u))
 const tips=[]
 for(let i=0;i<(twin?2:1);i++){
    const w=wings[i],side=i===0?1:-1
    const root=v(x,.32*sin(u*tau*2)+x*.25,.34*cos(u*tau))
    if(twin)root.addScaledVector(normal,side*mix(1.02,.551,merge))
    const axis=direction.clone().addScaledVector(normal,twin?-side*(.035+.075*merge):0)
    place(w,root,axis,twin?.02:sin(tau*u)*.58-.38)
    const p=tip(w)
    tips.push(p)
    fx.exhaust(w,.27+.72*boost+.14*shift,clock,boost+.1+.16*sin(u*PI))
    if(shot){
       fx.flare(p,charge,clock)
       sparks(fx,p,charge,clock,green)
       const end=p.clone().addScaledVector(direction,5.9*beam)
       fx.stroke(p,end,.162,green,beam,clock,.3,.53)
       fx.stroke(p,end,.052,white,.82*beam,clock,1,.58)
       fx.flashRing(p,clamp((t-.88)/.63),.74,green,1.46)
    }
    if(twin){
       const k=pulse(t,.16,.63,3.7,4.36)
       fx.blade(p,p.clone().addScaledVector(direction,2.09*k),k*(1-merge),clock)
    }
 }
 if(twin){
    const p=tips[0].clone().lerp(tips[1],.5)
    fx.blade(p,p.clone().addScaledVector(direction,2.15+1.02*boost),merge,clock)
    sparks(fx,p,1.2*pulse(t,1.39,1.69,1.82,2.22),clock,[1.15,.475,.2])
    fx.flashRing(p,clamp((t-1.56)/.46),.57,pink,1.39)
 }
}

export function makePrism(scene){
 const prism=new T.Group()
 const geo=new T.IcosahedronGeometry(.72,0)
 const core=new T.Mesh(geo,new T.ShaderMaterial({
   vertexShader:`varying vec3 face;
   void main(){face=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
   fragmentShader:`varying vec3 face;
   void main(){vec3 n=normalize(face);float v=pow(1.-abs(n.z),2.)+.55*max(n.y,0.);
   gl_FragColor=vec4(vec3(.21,.058,.153)+vec3(.89,.32,.045)*v,1.);}`}))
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
    const i=w.index,side=i%2===0?1:-1
    const team=Math.floor(i*.5)
    const phase=(t+6-team*1.5)%6
    const link=close?pulse(phase,.03,.53,1.24,1.78):0
    const flare=close?pulse(phase,.24,.62,1.14,1.68):0
    const pass=close?pulse(phase,.69,.861,.897,1.18):0
    // Pull the pair together for a single rose streak through the prism,
    // then peel apart. Blending the same curves backwards also supports seeks.
    const angle=team*1.57+.4+.35*t
    const dir=v(cos(angle),sin(angle),.22*sin(angle*2)).normalize()
    const cross=v(-sin(angle),cos(angle),0)
    const along=7.55-14.67*ramp(phase,.59,1.31)
    const p=orbit(i,t,seed)
    const line=dir.clone().multiplyScalar(along).addScaledVector(cross,side*.535)
    const roll=.68*sin(i*4.387+t*3.287)+.32*cos(t*1.375+seed+i)
    const tangent=p.clone().negate().normalize()
    const travel=dir.clone().negate().addScaledVector(cross,-side*.11)
    const heading=v().lerpVectors(tangent,travel,link)
    if(heading.length()<.22)heading.addScaledVector(cross,.23)
    p.lerp(line,link)
    place(w,p,heading,roll*(1-link))
    const end=tip(w)
    const beat=(t+i*.205+scatter(i+seed)*.34)%1.84
    const charge=close?0:pulse(beat,.12,.36,.52,.72)
    const beam=close?0:pulse(beat,.34,.417,.54,.665)
    fx.exhaust(w,.26+(.35+.3*sin(t*4+i))*(1-link)+link*.68,t,link*.73+.25)
    fx.flare(end,.95*charge,t)
    if(!close){
       const last=end.clone().multiplyScalar(1-ramp(beat,.34,.411))
       fx.stroke(end,last,.152,green,beam,t,i,.72)
       fx.stroke(end,last,.061,white,.81*beam,t,i,.53)
       flash=Math.max(flash,beam)
       fx.flashRing(v(),clamp((beat-.418)*3.28),1.03,green,.68)
    }else if(side===1){
       const base=line.clone().addScaledVector(cross,-side*.535).addScaledVector(dir,-3.42)
       fx.blade(base,base.clone().addScaledVector(dir,-2.46*flare),flare,t)
       fx.flashRing(v(),clamp((phase-.807)/.42),1.48,pink,1.65)
       sparks(fx,v(),pass*1.86,t,[1.26,.6,.18])
       flash=Math.max(flash,pass)
    }
    if(link<.98){
      let prev=p
      for(let j=1;j<=15;j++){
        const u=j/15,back=orbit(i,t-u*.42,seed)
        back.addScaledVector(p.clone().sub(orbit(i,t,seed)),1-u)
        fx.segment(prev,back,.025*(1-u)+.004,ice,(1-u)*.8*(1-link),.59*(1-u)*(1-link));prev=back
      }
    }
 }
 fx.glow(v(0,0,0),2.37,close?pink:green,.38+.84*flash,t)
 fx.glow(v(0,0,-.86),1.6,white,.83*flash,t,t*.63)
 prism.scale.setScalar(1-.18*flash)
 return flash
}
