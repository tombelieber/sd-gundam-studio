import * as T from 'three'
import {sets} from './control.mjs'

const {smoothstep}=T.MathUtils
const arm=/^(Upper arm|Shoulder|Elbow|Guard|Wrist|Finger|Set\.|Slide\.|Clasp|Halo)/
const down=new T.Vector3(0,-1,0)
const orientation=(x,y,z)=>new T.Quaternion().setFromUnitVectors(down,new T.Vector3(x,y,z).normalize())
const mirror=([p,q,s])=>[new T.Vector3(-p.x,p.y,p.z),new T.Quaternion(q.x,-q.y,-q.z,q.w),s.clone()]
const clone=pose=>pose.map(v=>v.clone())
function armForSide(source,side){
 const sign=side==='L'?1:-1
 const dest={}
 for(const [key,values] of Object.entries(source)){
   if(!arm.test(key)||!key.endsWith('.R'))continue
   dest[key.slice(0,-1)+side]=sign>0?mirror(values):clone(values)
 }
 return dest
}
// +Z is the outer face of the plate. Roll the whole forearm before
// bending it, then oppose the palm to the plate with the thumb forward.
function stance(rest,grip,side,kind){
 const holding=kind==='carry',guard=kind==='guard'
 const pose=armForSide(holding?grip:rest,side)
 const sign=side==='L'?1:-1
 const upper=guard?orientation(1.24*sign,-.48,.51):orientation(.85*sign,-.52,.14)
 const angles=guard
   ?new T.Euler(-.16,1.12*sign,-.12*sign,'YXZ')
   :new T.Euler(holding?-.8:-.46,sign*Math.PI/2,sign*(holding?.58:.54),'ZXY')
 pose['Upper arm.'+side][1]=upper
 pose['Elbow.'+side][1]=upper.clone().invert().multiply(new T.Quaternion().setFromEuler(angles))
 pose['Wrist.'+side][1].setFromAxisAngle(down,-Math.PI*sign)
 if(!holding){
   for(const key of Object.keys(pose))if(key.startsWith('Finger'))pose[key]=clone(grip[key])
 }
 return pose
}
function reach(source,side){
 const pose=armForSide(source,side)
 const sign=side==='L'?1:-1
 const upper=pose['Upper arm.'+side][1]
 const line=upper.clone()
 for(const bone of ['Elbow','Wrist','Set'])line.multiply(pose[bone+'.'+side][1])
 const from=new T.Vector3(0,1,0).applyQuaternion(line)
 const to=new T.Vector3(.85*sign,.13,.51)
 upper.premultiply(new T.Quaternion().setFromUnitVectors(from,to.normalize()))
 return pose
}
// Derive symmetric local-space poses once. Each side keeps its own hierarchy,
// red cuff socket and light layer even while the opposite arm is moving.
export function armLayer(rest,grip,extended,restore,blend){
 const anchor=new T.Matrix4(),local=new T.Matrix4()
 const sides=['L','R'].map(side=>{
   const idle=stance(rest,grip,side,'idle')
   return {side,sign:side==='L'?1:-1,keys:Object.keys(idle),idle,
     guard:stance(rest,grip,side,'guard'),low:stance(rest,grip,side,'carry'),high:reach(extended,side)}
 })
 return function pose(nodes,f){
   const guarding=f.phase==='guard'
   const {hand:single,pair}=sets[f.id]
   const docked=f.phase==='stowed'
   const transfer=docked||f.phase==='draw'||f.phase==='stow'
   const burst=f.id==='burst'&&!guarding
   const free=!pair&&!guarding&&!docked
   // Keep the linked assembly on its keyed track. Full-body action clips
   // already animate their arms, except for the open-handed core pose.
   if(!guarding&&!transfer&&f.id==='linked')return
   if(free&&f.phase==='attack'&&f.id!=='core')return
   const time=guarding?f.counter:f.phase==='attack'?f.t:undefined
   const second=time>2
   const beat=second?time-1.449:time
   const lift=time===undefined?0:burst?smoothstep(time,.83,1.39)*(1-smoothstep(time,3.76,4.76))
      :smoothstep(beat,.68,1.11)*(1-smoothstep(beat,1.46,1.84))
   const active=single||(second?'L':'R')
   if(!transfer&&!free&&!burst){
     for(const key of ['ZGMF-X20A','Helmet','Pelvis'])restore(nodes[key],rest[key])
     nodes.Helmet.rotateY((active==='R'?-1:1)*lift*.29)
   }
   for(const {side,sign,keys,idle,guard,low,high} of sides){
      if(free&&f.id!=='core'){
         for(const joint of ['Upper arm','Elbow','Wrist']){
            const key=joint+'.'+side
            restore(nodes[key],idle[key])
         }
         continue
      }
      if(free){
         for(const key of keys)restore(nodes[key],key.startsWith('Finger')?rest[key]:idle[key])
         if(f.phase==='attack')nodes['Upper arm.'+side].rotateZ(.31*sign)
         continue
      }
      const held=single?side===single:pair
      const raised=guarding&&(f.cover===side||f.cover==='both')
      if(held&&transfer){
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
      const carrying=held&&f.draw===1&&!raised&&f.id!=='linked'
      const base=raised?guard:carrying?low:idle
      for(const key of keys){
         restore(nodes[key],base[key])
         if(lift&&carrying&&(burst||side===active))blend(nodes[key],high[key],lift)
      }
      // Let the empty sleeve clear the hip as the opposite hand changes grip.
      if(transfer&&!held)nodes['Upper arm.'+side].rotateZ(.25*sign*Math.sin(Math.PI*f.draw))
      nodes['Set.'+side].scale.setScalar(carrying?1:.0001)
      nodes['Halo.'+side].scale.setScalar(raised?Math.max(.0001,1.16*smoothstep(f.shield,.25,.98)):.0001)
   }
 }
}
