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
 const holding=kind==='carry',guard=kind==='guard',idle=kind==='idle'
 const pose=armForSide(holding?grip:rest,side)
 const sign=side==='L'?1:-1
 // The wide hip plates determine the clearance at rest. On guard
 // the elbow drops under the cap and the forearm sweeps forward.
 const upper=guard?orientation(.78*sign,-1,.56)
   :idle?orientation(.92*sign,-1,.46):orientation(.85*sign,-.52,.14)
 const angles=guard?new T.Euler(-1.01,1.15*sign,-.2*sign,'ZXY')
   :idle?new T.Euler(-.57,sign*Math.PI/2,.09*sign,'ZXY')
   :new T.Euler(holding?-.8:-.46,sign*Math.PI/2,sign*(holding?.58:.54),'ZXY')
 pose['Upper arm.'+side][1]=upper
 pose['Elbow.'+side][1]=upper.clone().invert().multiply(new T.Quaternion().setFromEuler(angles))
 pose['Wrist.'+side][1].setFromAxisAngle(down,-Math.PI*sign)
 if(!holding){
   for(const key of Object.keys(pose))if(key.startsWith('Finger')){
     if(guard||idle)pose[key][1].slerp(grip[key][1],guard?.32:.45)
     else pose[key]=clone(grip[key])
   }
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
   return {side,sign:side==='L'?1:-1,keys:Object.keys(idle),idle,dock:stance(rest,grip,side,'dock'),
     guard:stance(rest,grip,side,'guard'),low:stance(rest,grip,side,'carry'),high:reach(extended,side)}
 })
 function approachDock(nodes,side,keys,dock,draw){
   // Preserve the belt transform independently of the closing hand.
   // Arrival has already expressed that transform in wrist space.
   const released=1-smoothstep(draw,0,.24)
   if(released){
      const prop=nodes['Set.'+side]
      prop.updateWorldMatrix(true,false)
      anchor.copy(prop.matrixWorld)
      for(const key of keys){
         if(key.startsWith('Set.'))continue
         const weight=key.startsWith('Finger')?smoothstep(released,.59,1):released
         blend(nodes[key],dock[key],weight)
         if(key.startsWith('Upper arm'))nodes[key].rotateX(-.32*Math.sin(released*Math.PI))
      }
      prop.parent.updateWorldMatrix(true,false)
      local.copy(prop.parent.matrixWorld).invert().multiply(anchor)
      local.decompose(prop.position,prop.quaternion,prop.scale)
   }
 }
 return function pose(nodes,f){
   const guarding=f.phase==='guard'
   const {hand:single,pair}=sets[f.id]
   const docked=f.phase==='stowed'
   const transfer=f.arrivalTime!==undefined||docked||f.phase==='draw'||f.phase==='stow'||(guarding&&f.id==='linked')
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
   const settle=smoothstep(f.draw,.74,1)
   const active=single||(second?'L':'R')
   if(f.arrivalTime!==undefined){
     for(const key of ['ZGMF-X20A','Helmet','Pelvis'])blend(nodes[key],rest[key],smoothstep(f.shield,0,.47))
   }else if(!transfer&&!free&&!burst){
     for(const key of ['ZGMF-X20A','Helmet','Pelvis'])restore(nodes[key],rest[key])
     nodes.Helmet.rotateY((active==='R'?-1:1)*lift*.29)
   }
   for(const {side,sign,keys,idle,dock,guard,low,high} of sides){
      if(free&&f.id!=='core'){
         for(const joint of ['Upper arm','Elbow','Wrist']){
            const key=joint+'.'+side
            restore(nodes[key],dock[key])
         }
         continue
      }
      if(free){
         for(const key of keys)restore(nodes[key],key.startsWith('Finger')?rest[key]:dock[key])
         if(f.phase==='attack')nodes['Upper arm.'+side].rotateZ(.31*sign)
         continue
      }
      const held=single?side===single:pair
      // Settle the plate with the arm before the spare hand swings inward.
      const binder='Binder.'+side
      if(single&&!held&&settle&&f.draw<1)blend(nodes[binder],grip[binder],settle)
      const level=guarding?f.panels[side]:0
      const shield=guarding?(f.shield??Math.max(f.panels.L,f.panels.R)):0
      const curl=smoothstep(level,0,.87)
      if(transfer&&level)for(const key of [binder,'Cameo.'+side]){
         if(nodes[key]&&grip[key])blend(nodes[key],grip[key],smoothstep(level,0,.81))
      }
      if(held&&transfer){
         approachDock(nodes,side,keys,dock,f.draw)
         // Join the end of the hip motion to the relaxed two-arm pose.
         // A raised sleeve starts and ends on this same frame of Arrival.
         if(f.id!=='linked'&&settle){
            for(const key of keys)blend(nodes[key],low[key],settle)
         }
         if(!guarding)continue
         if(f.id==='linked'){
            const breakShield=smoothstep(shield,.14,.78)
            const uncouple=1-smoothstep(shield,0,.18)
            for(const key of keys)if(!key.startsWith('Set.')){
              if(level)blend(nodes[key],guard[key],curl)
              else blend(nodes[key],idle[key],breakShield)
            }
            if(!level)nodes['Upper arm.'+side].rotateZ(sign*.14*Math.sin(breakShield*Math.PI))
            nodes['Set.'+side].scale.setScalar(Math.max(.0001,uncouple))
         }else{
            for(const key of keys)if(!key.startsWith('Set.'))blend(nodes[key],guard[key],curl)
            if(level)nodes['Set.'+side].scale.setScalar(.0001)
         }
      }else{
         const carrying=held&&f.draw===1&&f.id!=='linked'
         const base=carrying?low:dock
         for(const key of keys){
            restore(nodes[key],base[key])
            if(single&&!held&&settle)blend(nodes[key],idle[key],settle)
            if(curl)blend(nodes[key],guard[key],curl)
            else if(lift&&carrying&&(burst||side===active))blend(nodes[key],high[key],lift)
         }
         // Clear the hip as the opposite hand changes grip.
         if(transfer&&!held)nodes['Upper arm.'+side].rotateZ((1-curl)*.25*sign*Math.sin(Math.PI*f.draw))
         nodes['Set.'+side].scale.setScalar(carrying&&!level?1:.0001)
      }
      if(transfer)nodes['Upper arm.'+side].rotateX(-.19*Math.sin(curl*Math.PI))
      nodes['Halo.'+side].scale.setScalar(Math.max(.0001,1.06*smoothstep(level,.33,.99)))
   }
 }
}
