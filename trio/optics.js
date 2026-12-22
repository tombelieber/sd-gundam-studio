import * as T from 'three'
import {batchedPalette,layer} from '../stage/effects.js'
import {irises} from '../stage/iris.js'
import {volume} from './optics-volume.js'
import {opticalPorts} from './optics-ports.js'
import {grapple} from './optics-cable.js'

// The close rifle and twin-barrel blooms sit over blue armour and sky.
// Keep their edges greener than the distant grouped shots after compositing.
const rifleGreen=[.049,.974,.041],guideGold=[1,.86,.132]
const colors={
 pink:[1,.084,.457],cyan:[.062,.825,1.21],mint:[.018,.984,.19],jade:[.015,1.31,.025],red:[1.13,.029,.079],
 amber:[1,.329,.027],gold:[1.12,.56,.046],blue:[.108,.49,1.31],violet:[.49,.14,1.31],white:[.92,1,1.08]
}
// The largest rack has 26 independent green shafts plus a rifle. Reserve
// line and nozzle overlays separately so an auxiliary effect cannot steal one.
const beamCount=48,lineCount=64,jetCount=64,glowCount=128,sparkCount=32
const vector=()=>new T.Vector3()

// Keep the authored iris completely independent of rig resets and kit filters.
// Its plane centre and asymmetric shield edge belong to the emitter's frame.
function guardPair(parent,n){
 const nodes={'Halo.L':new T.Group(),'Halo.R':new T.Group()}
 const guards=[nodes['Halo.L'],nodes['Halo.R']]
 const anchors=[n.GuardL??n.Guard,n.GuardR]
 const power=[0,0]
 for(const guard of guards){
   guard.matrixAutoUpdate=false
   parent.add(guard)
 }
 const draw=irises({nodes},layer)
 function shield(name,k){
   const i=name==='GuardR'?1:0
   if(!anchors[i]&&k>.001)throw Error('Missing shield emitter '+name)
   power[i]=Math.max(power[i],Math.min(1,k))
 }
 function finish(time){
   for(let i=0;i<2;i++){
     const guard=guards[i]
     guard.scale.setScalar(Math.sqrt(power[i]))
     if(!power[i])continue
     guard.matrix.copy(anchors[i].matrixWorld).scale(guard.scale)
     guard.matrixWorldNeedsUpdate=true
     guard.updateMatrixWorld(true)
   }
   draw(.33*Math.max(power[0],power[1]),time)
 }
 return {shield,finish,clear(){power.fill(0)}}
}

export function optics(scene,camera,n,uniforms){
 camera.layers.enable(1)
 const group=new T.Group()
 group.name='Studio optics'
 scene.add(group)
 const ports=opticalPorts(n)
 const brush=batchedPalette(group,camera,glowCount+lineCount+jetCount,jetCount)
 const rays=volume(group,'beam',beamCount+lineCount)
 const sparks=volume(group,'star',beamCount+sparkCount)
 const plumes=volume(group,'plume',jetCount)
 const guards=guardPair(group,n)
 const tether=grapple(group)
 const beams=Array.from({length:beamCount},()=>({port:null,direction:null,k:0,color:'',width:0,length:0,flash:0,shrouded:false}))
 const flashes=Array.from({length:sparkCount},()=>({port:null,k:0,color:'',radius:0}))
 const jets=Array.from({length:jetCount},()=>({port:null,k:0,color:'',length:0,mode:0}))
 const p=vector(),axis=vector(),tail=vector()
 let time=0,b=0,j=0,l=0,g=0,s=0
 function begin(t){
   b=j=l=g=s=0
   time=t
   brush.clear()
   guards.clear()
   tether.clear()
   rays.begin(t)
   sparks.begin(t)
   plumes.begin(t)
   if(uniforms){
     uniforms.lightCount.value=0
     uniforms.opticalCover.value=0
   }
 }
 function spill(pos,color,k,radius){
   if(!uniforms)return
   const index=uniforms.lightCount.value
   if(index>=uniforms.lightPoint.value.length)return
   uniforms.lightPoint.value[index].set(pos.x,pos.y,pos.z,k)
   uniforms.lightColor.value[index].set(color[0],color[1],color[2],2.42/(radius*radius))
   uniforms.lightCount.value++
 }
 function glow(pos,k,color,size=1){
   if(k<=.001)return
   if(g>=glowCount)throw Error('Studio glow budget exceeded')
   g++
   brush.glow(pos,size,colors[color],k,time)
 }
 function line(a,z,k,color,width=.1){
   if(k<=.001||width<=0)return
   axis.subVectors(z,a)
   const length=axis.length()
   if(length<1e-4)return
   if(l>=lineCount)throw Error('Studio line budget exceeded')
   axis.divideScalar(length)
   // Only a saber tapers to a point. Preserve the far endpoint on thin sparks.
   const blade=color==='pink'
   const size=width/(blade?.19:.06)
   rays.add(a,axis,length,width*3.1,colors[color],k,++l*1.379,size,0,+blade)
   if(width>.04)brush.glow(a,width*9,colors[color],k*.52,time)
   if(blade)spill(a,colors[color],.37*k,Math.max(.21,size))
 }
 // Flash is the short ignition envelope, sampled by the score in clip time.
 // A hold without a separate envelope still gets a small, steady hot spot.
 // A forward cluster can share one sight axis without moving its separate
 // aperture centres or changing the direction of the flared melee prongs.
 function beam(name,k,color,width=.1,length=14,flash=0,axisKey=name,shrouded=false){
   if(k<=.001||length<.0001||width<=0)return
   const port=ports[name]
   if(!port?.node)throw Error('Missing muzzle '+name)
   const direction=ports[axisKey]?.node
   if(!direction)throw Error('Missing beam axis '+axisKey)
   if(b>=beamCount)throw Error('Studio beam budget exceeded')
   const q=beams[b++]
   q.port=port;q.direction=direction;q.k=Math.min(k,1);q.color=color;q.width=width;q.length=length
   q.flash=Math.max(0,Math.min(1,flash))
   q.shrouded=shrouded&&name.startsWith('Vent')
 }
 // A charge point or a gun flash has a physical lip but no beam length.
 function spark(name,k,color,radius=.46){
   if(k<=.001||radius<=0)return
   const port=ports[name]
   if(!port?.node)throw Error('Missing spark emitter '+name)
   if(s>=sparkCount)throw Error('Studio spark budget exceeded')
   const q=flashes[s++]
   q.port=port;q.k=Math.min(k,1);q.color=color;q.radius=radius
 }
 function ignite(q){
   const {port,k,color,radius}=q
   const {node,seed,grouped}=port
   const c=color==='mint'&&!grouped?rifleGreen:colors[color]
   p.setFromMatrixPosition(node.matrixWorld)
   axis.set(0,0,1).transformDirection(node.matrixWorld)
   sparks.add(p,axis,0,radius,c,k,seed,1,0,0,port.radius,grouped,k)
   spill(p,c,.61*k,Math.max(.16,radius*.87))
 }
 function queueJet(port,k,color,length,mode){
   const q=jets[j++]
   q.port=port;q.k=Math.min(k,1);q.color=color;q.length=length;q.mode=mode
 }
 function jet(name,k,color,length=1.5,mode=0){
   if(k<=.001||length<.0001)return
   const port=ports[name]
   if(!port)throw Error('Missing nozzle '+name)
   if(j+(port.upper?2:1)>jetCount)throw Error('Studio jet budget exceeded')
   if(port.upper){
     queueJet(port.upper,k,color,length,mode)
     queueJet(port.lower,k,color,length,mode)
   }else queueJet(port,k,color,length,mode)
 }
 function fire(q){
   const {port,k,width,length,color,flash}=q
   const {node,seed,grouped,radius}=port
   const guide=color==='gold'&&node===n.CannonTip
   const ruby=color==='red'&&width>=.19
   const c=guide?guideGold:color==='mint'&&!grouped?rifleGreen:colors[color]
   const size=width/(ruby?.139:.066)
   const bound=ruby?width*2.65+.112*length:width*3.85
   p.setFromMatrixPosition(node.matrixWorld)
   axis.set(0,0,1).transformDirection(q.direction.matrixWorld)
   // Only EX side beams travel down the long X5 shroud. Its glint still
   // uses the standard clustered port and the same physical start point.
   rays.add(p,axis,length,bound,c,k,seed,size,+ruby,0,radius,q.shrouded?2:grouped,flash)
   const halo=guide?radius*(3.1+2.8*k):Math.min(port.haloLimit,width*(grouped?4.7:8.6))*(.62+.38*flash)
   sparks.add(p,axis,length,halo,c,k,seed,size,+ruby,0,radius,grouped,guide?.69*k:flash)
   spill(p,c,k*(.49+.27*flash)*(grouped?.46:1),Math.min(1.55,size*.79))
 }
 function exhaust(q){
   const {port,k,color,length,mode}=q
   const {node,seed,radius,y,z,pod}=port
   const c=colors[color]
   const flick=.95+.033*Math.sin(37*time+seed)+.017*Math.sin(23*time-seed)
   const power=Math.sqrt(k)
   const expanded=mode>0
   const main=expanded && port.drive
   const push=mode===2
   const stretch=main?(push?.88:.39):.18
   const reach=length*(.24+.76*power)*flick*(expanded?1+stretch*k:1)
   const width=expanded?radius*(2.96+(main?(push?10.4:6.95):2.62)*power):radius*(2.88+1.44*power)
   p.setFromMatrixPosition(node.matrixWorld)
   axis.set(0,y,z).transformDirection(node.matrixWorld)
   plumes.add(p,axis,reach,width,c,k,seed,pod,mode,+main,radius,expanded?port.sole:0)
   tail.copy(p).addScaledVector(axis,reach*.58)
   brush.stroke(p,tail,radius*1.16,colors.white,.24*k,time,seed,.05)
   brush.glow(p,radius*(main?14.8:expanded?9.5:pod?13.1:9.2),c,(main?.73:expanded?.55:pod?.76:.42)*power,time,seed)
   spill(p,c,(main?.62:.36)*k,radius*(main?7.8:5.15))
 }
 function end(){
   for(let i=0;i<b;i++)fire(beams[i])
   for(let i=0;i<s;i++)ignite(flashes[i])
   for(let i=0;i<j;i++)exhaust(jets[i])
   if(uniforms)uniforms.opticalCover.value=+(b+j+l+s>0)
   guards.finish(time)
   brush.flush()
   rays.flush()
   sparks.flush()
   plumes.flush()
 }
 return {begin,end,beam,line,glow,spark,jet,shield:guards.shield,cable:tether.cable}
}
