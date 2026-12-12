import * as T from 'three'
import {palette,blend} from '../stage/effects'
import fan from '../fans.json'
import {clamp} from './score'

export const v=(...n)=>new T.Vector3(...n)
export const point=(node,...a)=>v(...a).applyMatrix4(node.matrixWorld)
export const ice=[.16,.55,1.18],white=[.75,.97,1.04],violet=[.38,.16,1.13]
export const green=[.047,1.25,.436],pink=[1.27,.15,.63]
const {sin,cos,PI}=Math

// Centre of the same stepped trapezoid modelled by parts/I_pack.py.
// The wing grills are separate air vents and never generate main plumes.
export function mainPort(pack,side){
  const y=-.121+side*.298
  return (d,x=0,z=0)=>point(pack,x,1.16*y+z,-1.13*(1.711+.096*y)-d-.027)
}
export function tailPort(w){
  const a=-w.side*fan.flank[w.i]
  return (d,x=0,z=0)=>point(w.carrier,.228*a+x,-.059-d,z)
}
// One transparent batch, including the little vortices and ion trails. Each
// ribbon tapers in space and fades in time rather than turning off at its tip.
function wisps(scene,camera){
 const geo=new T.BufferGeometry()
 const coords=new T.BufferAttribute(new Float32Array(6*3*6144),3).setUsage(T.DynamicDrawUsage)
 const colours=new T.BufferAttribute(new Float32Array(coords.count*3),3).setUsage(T.DynamicDrawUsage)
 geo.setAttribute('position',coords)
 geo.setAttribute('tint',colours)
 const mat=new T.ShaderMaterial({...blend,side:T.DoubleSide,forceSinglePass:true,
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
 return {segment,flush}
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
 function jet(at,size,k,t,seed,scale=1){
    if(k<=.001)return
    const f=.96+.053*sin(t*31+seed)+.036*sin(t*17-seed)
    const d=(.33+k*2.91)*size*scale*f
    const core=at(.019,0,0)
    fx.glow(core,(.58+1.18*k)*size,ice,1.49*Math.sqrt(k),t,.27)
    fx.glow(core,.67*size,white,1.23*k,t)
    fx.stroke(core,at(d,0,0),size*(.154+.26*k),ice,1.22*k,t,seed,.042)
    fx.stroke(core,at(d*.68,0,0),size*(.116+.059*k),white,1.36*k,t,seed,.014)
    for(let i=0;i<5;i++){
       const s=i*1.256+seed+t*.23
       const a=.172*size*cos(s),b=.16*size*sin(s)
       fx.stroke(at(0,.36*a,.36*b),at(d*(.68+.18*cos(i+t*5)),a,b),size*.094,
          i%2?ice:violet,.61*k,t,seed+i,.026)
    }
    curl(at,t*2.7,seed,k,d*1.22,.276*size,9)
 }
 function drive(joints,s,t){
    const {power,heat}=s
    const pack=joints.Backpack
    for(const side of [1,-1]){
      const at=mainPort(pack,side)
      jet(at,1.22,power,t,side+1,1.25)
      const flap=joints['Crest1.'+(side===1?'L':'R')]
      // The canted red grille and the small upper vent are on a separate
      // moving plate. Cooler flow splits off from the two hot central jets.
      const vent=(d,x,z)=>point(flap,side*(.914+x+.186*d),.884+z+.238*d,-.418-d)
      const joint=(d,x,z)=>point(pack,side*(.766+x+.18*d),.247+z-.33*d,-1.887-d)
      curl(vent,t*1.07,3+side,heat,1.25+1.7*heat,.242,20,[.48,.733,.89])
      curl(joint,t*1.52,4+side,heat*.86,.87+heat,.145,9)
      if(heat>.01)fx.glow(vent(.037,0,0),.66,[1,.274,.108],heat*.61,t)

    }
 }
 function exhaust(w,k,t,aux=0){
    const a=-w.side*fan.flank[w.i],node=w.carrier
    const tail=tailPort(w)
    jet(tail,.795,k,t,w.index+.44)
    if(aux>.02){
      const slot=(d,x,z)=>point(node,a*(.48+d*.37)+x,.8-d,z)
      fx.glow(slot(0,0,0),.36,ice,aux*.86,t)
      fx.stroke(slot(0,0,0),slot(.61*aux,0,0),.066,ice,.85*aux,t,w.index,.033)
      for(const face of [-1,1]){
         const vent=(d,x,z)=>point(node,.227*a+x,.244-d,face*(.161+d*.278)+z)
         curl(vent,t*2.8,w.index+3+face,.82*aux,.77*aux,.116,6)
         fx.stroke(vent(0,0,0),vent(.45*aux,0,0),.05,ice,.52*aux,t,8+face,.06)
      }
    }
 }
 function blade(from,to,k,t){
    fx.stroke(from,to,.365,pink,k,t,2,.008)
    fx.stroke(from,to,.158,[1.12,.81,.98],1.21*k,t,4,.004)
    fx.glow(from,.83,pink,k,t)
 }
 function flare(at,k,t,c=green){
    fx.glow(at,1.56,c,1.26*k,t)
    fx.glow(at,.9,c,k,t,t*.83)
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
 return {...fx,blade,flare,drive,exhaust,flashRing,curl,...ribbon}
}
