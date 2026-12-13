import * as T from 'three'
import {sets} from './control.mjs'

const {smoothstep}=T.MathUtils
const arm=/^(Upper arm|Shoulder|Elbow|Guard|Wrist|Finger|Set\.|Slide\.|Clasp|Halo)/
const down=new T.Vector3(0,-1,0)
const orientation=(x,y,z)=>new T.Quaternion().setFromUnitVectors(down,new T.Vector3(x,y,z).normalize())
const mirror=([p,q,s])=>[new T.Vector3(-p.x,p.y,p.z),new T.Quaternion(q.x,-q.y,-q.z,q.w),s.clone()]
const clone=pose=>pose.map(v=>v.clone())
function lowered(source,side){
 const sign=side==='L'?1:-1
 const dest={}
 for(const [key,values] of Object.entries(source)){
   if(!arm.test(key)||!key.endsWith('.R'))continue
   dest[key.slice(0,-1)+side]=sign>0?mirror(values):clone(values)
 }
 return dest
}
function carry(source,side,high){
 const pose=lowered(source,side)
 const sign=side==='L'?1:-1
 const upper=pose['Upper arm.'+side][1]
 const line=upper.clone()
 for(const bone of ['Elbow','Wrist','Set'])line.multiply(pose[bone+'.'+side][1])
 const from=new T.Vector3(0,1,0).applyQuaternion(line)
 const to=high?new T.Vector3(.85*sign,.13,.51):new T.Vector3(.36*sign,-.81,.46)
 upper.premultiply(new T.Quaternion().setFromUnitVectors(from,to.normalize()))
 return pose
}
function closed(rest,grip,side,raised){
 const pose=lowered(rest,side)
 const sign=side==='L'?1:-1
 for(const key of Object.keys(pose)){
   if(key.startsWith('Finger'))pose[key]=clone(grip[key])
 }
 if(raised){
   const upper=orientation(.59*sign,-.31,.96)
   const forearm=new T.Quaternion().setFromEuler(new T.Euler(.28,.22*sign,Math.PI+.08*sign,'YXZ'))
   pose['Upper arm.'+side][1]=upper
   pose['Elbow.'+side][1]=upper.clone().invert().multiply(forearm)
   pose['Wrist.'+side][1].setFromEuler(new T.Euler(0,-1.47*sign,0))
   pose['Halo.'+side][1].setFromAxisAngle(new T.Vector3(0,0,1),Math.PI)
 }else{
   const upper=orientation(.69*sign,-.38,1.17)
   pose['Upper arm.'+side][1]=upper
   pose['Elbow.'+side][1]=upper.clone().invert().multiply(orientation(.08*sign,-.58,.87))
 }
 return pose
}

// Derive symmetric local-space poses once. Each side keeps its own hierarchy,
// red cuff socket and light layer even while the opposite arm is moving.
export function armLayer(rest,grip,extended,restore,blend){
 const anchor=new T.Matrix4(),local=new T.Matrix4()
 const sides=['L','R'].map(side=>{
   const idle=closed(rest,grip,side,false)
   return {side,keys:Object.keys(idle),idle,guard:closed(rest,grip,side,true),
    low:carry(grip,side,false),high:carry(extended,side,true)}
 })
 return function pose(nodes,f){
   const guarding=f.phase==='guard'
   const single=sets[f.id].hand
   const twin=f.id==='twin'
   const docked=f.phase==='stowed'
   const transition=f.phase==='draw'||f.phase==='stow'
   const burst=f.id==='burst'&&!guarding
   const open=f.id==='core'&&!guarding&&!docked
   if(!guarding&&!single&&!twin&&!docked&&!burst&&!open&&!(transition&&sets[f.id].pair))return
   const time=guarding?f.counter:f.phase==='attack'?f.t:undefined
   const second=time>2
   const beat=second?time-1.449:time
   const lift=time===undefined?0:burst?smoothstep(time,.83,1.39)*(1-smoothstep(time,3.76,4.76))
      :smoothstep(beat,.68,1.11)*(1-smoothstep(beat,1.46,1.84))
   const active=single||(second?'L':'R')
   if(!transition&&!docked&&!open&&!burst){
     for(const key of ['ZGMF-X20A','Helmet','Pelvis'])restore(nodes[key],rest[key])
     nodes.Helmet.rotateY((active==='R'?-1:1)*lift*.29)
   }
   for(const {side,keys,idle,guard,low,high} of sides){
      if(open){
         for(const key of keys)restore(nodes[key],key.startsWith('Finger')?rest[key]:idle[key])
         const sign=side==='L'?1:-1
         nodes['Elbow.'+side].rotateZ(.49*sign*(f.phase==='attack'?1:0))
         continue
      }
      const held=single?side===single:sets[f.id].pair
      const raised=guarding&&(f.cover===side||f.cover==='both')
      if(!guarding&&held&&(transition||docked)){
         // Preserve the belt transform independently of the closing hand.
         // Arrival has already expressed that transform in wrist space.
         const released=1-smoothstep(f.draw,0,.24)
         if(released){
            const prop=nodes['Set.'+side]
            prop.updateWorldMatrix(true,false)
            anchor.copy(prop.matrixWorld)
            for(const key of keys){
               if(key.startsWith('Set.'))continue
               const weight=key.startsWith('Finger')?smoothstep(released,.59,1):released
               blend(nodes[key],idle[key],weight)
               if(key.startsWith('Upper arm'))nodes[key].rotateX(-.32*Math.sin(released*Math.PI))
            }
            prop.parent.updateWorldMatrix(true,false)
            local.copy(prop.parent.matrixWorld).invert().multiply(anchor)
            local.decompose(prop.position,prop.quaternion,prop.scale)
         }
         continue
      }
      const carrying=held&&f.draw>0&&!raised
      const base=raised?guard:carrying?low:idle
      for(const key of keys){
         restore(nodes[key],base[key])
         if(lift&&carrying&&(burst||side===active))blend(nodes[key],high[key],lift)
      }
      nodes['Set.'+side].scale.setScalar(carrying?1:.0001)
      nodes['Halo.'+side].scale.setScalar(raised?Math.max(.0001,1.31*smoothstep(f.shield,.25,.98)):.0001)
   }
 }
}
