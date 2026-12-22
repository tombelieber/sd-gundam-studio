import {Matrix3,Matrix4,Vector3} from 'three'

// These scores also emit world-space strokes, unlike beams queued by name.
// Keep their order (and the corresponding optical spill slots) through a
// pose edit. Only associate a point with an exact socket or a connected
// stroke, never with the nearest piece of moving armour.
const sockets=/^(Vulcan|RifleTip|CannonTip|CannonFold|CableBase|GrappleTip|BoomerangTip|Grip|WingRoot|SaberTip|Shin|Toe|Guard|SwordBase|SwordEnd|Palma|Tail|Pod|Spike|Tip\d$|Vent|Dock|Hand)/
const terminals={ShinL:'ToeL',ShinR:'ToeR',WingRootL:'WingEndL',WingRootR:'WingEndR',SwordBase:'SwordEnd'}
const vector=()=>new Vector3()
function stroke(){
 return {a:vector(),b:vector(),source:null,inverse:new Matrix4(),follow:null,end:null,
  k:0,color:'',size:0,line:false}
}

export function pointEffects(r,fx,enabled) {
 const {n,world:toWorld}=r,markers=Object.values(n).filter(o=>sockets.test(o.name))
 const queue=Array.from({length:128+64},stroke),start=vector(),end=vector(),delta=new Matrix4()
 const base=vector(),tip=vector(),bend=vector(),normal=vector(),basis=new Matrix3()
 let count=0,move=false,tether=0,id='',lastPoint,lastNode,burst,gun
 function begin(clip,edited){
  count=tether=0
  move=edited
  id=clip.id
  lastPoint=lastNode=burst=gun=null
 }
 function world(key,x,y,z){
  lastNode=n[key]
  return lastPoint=toWorld(key,x,y,z)
 }
 function muzzle(name){gun=n[name]}
 function socket(p){
  if(p===lastPoint)return lastNode
  for(let i=0;i<markers.length;i++){
   const m=markers[i].matrixWorld.elements
   if(m[12]===p.x&&m[13]===p.y&&m[14]===p.z)return markers[i]
  }
 }
 function continuation(p){
  for(let i=count-1;i>=0;i--){
   const prev=queue[i]
   if(prev.line&&prev.b.equals(p))return prev
  }
 }
 function save(source,a,b,k,color,size,follow){
  if(!source)return
  if(count>=queue.length)throw Error('Studio stroke budget exceeded')
  const q=queue[count++]
  q.a.copy(a)
  if(b)q.b.copy(b)
  q.line=!!b;q.source=source;q.k=k;q.color=color;q.size=size;q.follow=follow
  q.end=b&&n[terminals[source.name]]
  if(move)q.inverse.copy(source.matrixWorld).invert()
 }
 function line(a,b,k,color,width){
  if(k<=.001||width<=0)return
  // A tracer can be completely clear of the gun. Its cue identifies the
  // actual barrel. The gold catch sparks share the preceding flash.
  let node
  if(color==='mint')node=n.RifleTip
  else if(color==='pink')node=socket(a)||continuation(a)?.source
  else if(gun&&(color==='amber'||color==='white'))node=gun
  else node=burst
  save(node,a,b,k,color,width)
 }
 function glow(a,k,color,size){
  if(k<=.001)return
  const follow=color==='pink'&&continuation(a)
  let source=follow?.source||socket(a)
  // These two contact points are offset from the palm pivot.
  if(!source&&id==='heal')source=n.PalmFrameL||n.PalmSeatL
  if(!source&&id==='arondightEX'&&(color==='amber'||color==='white'))source=n.PalmFrameR
  burst=source
  save(source,a,null,k,color,size,follow)
 }
 function cable(a,mid,b,k){
  if(k<=.001)return
  tether=k
  base.copy(a);bend.copy(mid);tip.copy(b)
  if(move){
   normal.copy(mid).addScaledVector(a,-.5).addScaledVector(b,-.5)
   normal.applyMatrix3(basis.setFromMatrix4(n.CableBase.matrixWorld).invert())
  }
 }
 function flush(){
  if(tether&&enabled('CableBase')&&enabled('GrappleTail')){
   if(move){
    base.setFromMatrixPosition(n.CableBase.matrixWorld)
    tip.setFromMatrixPosition(n.GrappleTail.matrixWorld)
    normal.applyMatrix3(basis.setFromMatrix4(n.CableBase.matrixWorld))
    bend.lerpVectors(base,tip,.5).add(normal)
   }
   fx.cable(base,bend,tip,tether)
  }
  for(let i=0;i<count;i++){
   const q=queue[i]
   if(!enabled(q.source.name))continue
   start.copy(q.a)
   if(move){
    delta.multiplyMatrices(q.source.matrixWorld,q.inverse)
    start.applyMatrix4(delta)
    if(q.follow?.end)start.copy(q.follow.b)
   }
   if(!q.line){fx.glow(start,q.k,q.color,q.size);continue}
   end.copy(q.b)
   if(move){
    if(q.end){
     // Independent toe and blade hinges. A partial ignition follows the
     // same fraction along the newly edited pair of physical endpoints.
     end.setFromMatrixPosition(q.end.matrixWorld).lerp(start,1-q.k)
     q.b.copy(end)
    }else end.applyMatrix4(delta)
   }
   fx.line(start,end,q.k,q.color,q.size)
  }
 }
 return {begin,world,muzzle,line,glow,cable,flush}
}
