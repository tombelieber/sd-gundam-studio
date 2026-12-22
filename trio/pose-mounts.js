import {Matrix4,Quaternion,Vector3} from 'three'
import {ramp,pulse} from '../wing/score.js'

const swords=new Set(['sword','blast','arondight','arondightEX','palmaSword'])
const lacerta=new Set(['single','dual','joined','linked','lacerta','staff','justiceEX'])
const twinblade=new Set(['staff','sabers','linked','arsenal'])

// Match each transfer to the original score in studio seconds. A null
// anchor is the GLB parent. The two owners share the manual correction
// during the transfer, and only the seated owner acts beyond the stop.
function destiny(bind,id,t,q,signal){
 const sword=swords.has(id),edge=id==='flash'||id==='flashSaber'
 let rack=0
 if(signal||id==='holster'||id==='dualSolidus')rack=ramp(q,.655,1.097)
 else if(sword||edge||id==='palma'||id==='light'||id==='spread')rack=ramp(q,.29,.83)
 bind('Rifle','PalmFrameR','Torso',rack)
 if(id==='cannon'||id==='cannonReady')bind('Cannon',null,'PalmFrameL',ramp(q,.49,.815))
 if(sword){
  if(id==='palmaSword'&&q>3.25)bind('Sword','PalmFrameR','PalmFrameL',ramp(q,3.25,3.788))
  else if(id==='arondightEX'&&t>3.46&&t<8.035){
   // The palm checks the pommel between two independent flights.
   const free=pulse(t,3.46,3.80,5.19,5.56)+pulse(t,5.87,6.17,7.67,8.035)
   bind('Sword','PalmFrameR','World',free)
  }else bind('Sword',null,'PalmFrameR',ramp(q,1.732,1.987))
 }
 if(edge){
  for(const side of ['L','R']){
   const left=side==='L',palm=left?'PalmFrameR':'PalmFrameL'
   const u=(t-2.48)/((left?3.958:3.918)-2.48)
   const free=id==='flash'?pulse(u,0,.129,.826,1):0
   if(free)bind('Boom'+side,palm,'World',free)
   else bind('Boom'+side,null,palm,ramp(q-(left?.033:0),1.425,1.941))
  }
 }
}

function justice(bind,id,t,q,signal){
 const sword=lacerta.has(id),edge=id==='edgeheld'||id==='edge',ex=id==='justiceEX'
 const rack=sword||edge||signal||id==='stowed'||id==='griffon'
 bind('Rifle','PalmSeatR','RifleStore',rack?ramp(q,.525,.809):0)
 // The right hand slides along the assembled shaft without releasing
 // it. Resolve its hilt first so the joint carries the other half.
 bind('SaberR','CarrierR','PalmSeatR',sword?ramp(q,.80,1.129):0)
 if(sword&&id!=='single'&&id!=='dual'&&q>1.52){
  bind('SaberL','PalmSeatL','SaberR',ramp(q,1.52,1.90))
 }else bind('SaberL','CarrierL','PalmSeatL',sword&&id!=='single'?ramp(q-.085,.80,1.129):0)
 if(ex){
  // EX casts directly from the shield, keeping the staff in hand.
  const u=((t-3.1)*4.9/2.5-1.52)/(3.37-1.52)
  bind('Boomerang',null,'Unit',pulse(u,0,.19,.81,1))
 }else if(edge){
  const u=(t-1.92)/(2.985-1.92),free=id==='edge'?pulse(u,0,.19,.81,1):0
  if(free)bind('Boomerang','PalmSeatR','Unit',free)
  else bind('Boomerang',null,'PalmSeatR',ramp(q,.86,1.14))
 }
 if(ex||id==='grapple'||id==='clawout'){
  const u=ex?(t-6.1)*3.65/2.65:t
  bind('Grapple',null,'World',ramp(u,.74,ex?1.82:1.42)*(id==='clawout'?1:1-ramp(u,2.38,2.90)))
 }
}

function legend(bind,id,t,q,signal){
 const sword=twinblade.has(id),swap=id==='arsenal'&&t>4
 const stow=swap?1-(t-4)/1.3:id==='stowed'?t/1.52:sword||signal?q/1.16:0
 // The rifle clears the hand and rolls beside the torso before the
 // clamp starts carrying it. Reverse both legs for the left-hand draw.
 if(stow<.65)bind('Rifle',swap?'PalmFrameL':'PalmFrameR','Torso',ramp(stow,.378,.585))
 else bind('Rifle','Torso','Clamp',ramp(stow,.65,.91))
 bind('Guard','PalmFrameL')
 bind('GuardR','PalmFrameR')
 if(!sword)return
 const reach=ramp(q,1.39,1.79)
 bind('SaberR',null,'PalmFrameR',reach)
 if(id!=='sabers'&&q>2.36)bind('SaberL','PalmFrameL','SaberR',ramp(q,2.36,2.8))
 else bind('SaberL',null,'PalmFrameL',reach)
}

// The weapon keeps its authored parent throughout. Sample both possible
// owner frames before editing, then blend the resulting local poses. No
// prior animation frame is needed on a seek or a reversed transfer.
export function poseMounts(unit,n,edits,travel){
 const schedule=unit==='destiny'?destiny:unit==='legend'?legend:justice
 const parts=new Map(),moving=new Map()
 const transform=new Matrix4(),turn=new Quaternion()
 const point=new Vector3(),rotation=new Quaternion()
 function prepare(part,name){
  if(!name)return null
  let link=part.links.get(name)
  if(!link){
   const mount=name==='World'?n.Unit.parent:n[name]
   if(!mount)return null
   const path=new Set()
   for(const start of [part.node.parent,mount]){
    for(let p=start;p&&p!==n.Unit.parent;p=p.parent){
     if(path.has(p.name))path.delete(p.name)
     else path.add(p.name)
    }
   }
   for(const s of ['L','R'])if(path.has('Shoulder'+s))path.add('Arm'+s)
   link={mount,path,from:new Matrix4()}
   part.links.set(name,link)
  }
  // A shared ancestor moves both frames equally. Only the path between
  // them contributes, including a primary hilt already marked to move.
  for(const key of link.path){
   if(!edits.has(key)&&!travel.has(key)&&!moving.has(key))continue
   link.mount.updateWorldMatrix(true,false)
   part.node.parent.updateWorldMatrix(true,false)
   link.from.copy(link.mount.matrixWorld).invert().multiply(part.node.parent.matrixWorld)
   return link
  }
  return null
 }
 function bind(key,from,to=null,k=0){
  if(!n[key]||(!from&&!k))return
  let part=parts.get(key)
  if(!part){
   part={node:n[key],links:new Map()}
   parts.set(key,part)
  }
  part.a=k<1?prepare(part,from):null
  part.b=k>0?prepare(part,to):null
  part.k=k
  if(part.a||part.b)moving.set(key,part)
 }
 function capture(clip,t=0){
  moving.clear()
  const q=clip&&clip.type!=='state'?Math.min(t,clip.duration-t):t
  schedule(bind,clip?.id,t,q,clip?.type==='emote')
  return moving.size>0
 }
 function adjust(node,link,p,q){
  if(!link)return
  link.mount.updateWorldMatrix(true,false)
  transform.copy(node.parent.matrixWorld).invert().multiply(link.mount.matrixWorld).multiply(link.from)
  p.applyMatrix4(transform)
  q.premultiply(turn.setFromRotationMatrix(transform).normalize())
 }
 function carry(){
  for(const {node,a,b,k} of moving.values()){
   node.parent.updateWorldMatrix(true,false)
   if(k===0||k===1)adjust(node,k?b:a,node.position,node.quaternion)
   else{
    adjust(node,b,point.copy(node.position),rotation.copy(node.quaternion))
    adjust(node,a,node.position,node.quaternion)
    node.position.lerp(point,k)
    node.quaternion.slerp(rotation,k)
   }
  }
 }
 return {capture,carry}
}
