import {Vector3} from 'three'
import {ramp} from '../wing/score.js'

const {PI}=Math
const half=PI/2
const spread=[.94,.68,.43,.29]

// Controls use the same local axes, stops and hinge order as the action
// scores. The incoming clip can already be deployed, so an absolute slider
// must be measured from the loaded bind pose, never the last edited frame.
export function mechanisms(unit,n,tr,wings=false){
 const controls=new Map()
 const extend=()=>tr('Extend','伸展'),open=()=>tr('Open','打開'),fold=()=>tr('Fold','摺疊')
 const fan=()=>tr('Spread','展開'),slide=()=>tr('Slide','滑動'),lift=()=>tr('Lift','抬升')
 function add(name,label,apply,read=()=>0,group=false){
  if(n[name])controls.set(name,{label,apply,read,group})
 }
 function hinge(name,label,x=0,y=0,z=0){
  if(!n[name])return
  const q=n[name].quaternion,start=q.clone(),span=Math.hypot(x,y,z)
  add(name,label,(r,k)=>{
   q.copy(start)
   r.rot(name,x*k,y*k,z*k)
  },()=>start.angleTo(q)/span)
 }
 function rail(name,label,x,y,z){
  if(!n[name])return
  const p=n[name].position,start=p.clone()
  const axis=new Vector3(x,y,z)
  add(name,label,(_,k)=>p.copy(start).addScaledVector(axis,k),
   ()=>(axis.dot(p)-axis.dot(start))/axis.lengthSq())
 }
 function link(name,label,keys){
  add(name,label,(r,k)=>{for(const key of keys)controls.get(key)?.apply(r,k)},()=>controls.get(keys[0])?.read()||0,true)
 }
 if(unit==='destiny'){
  hinge('Scope',fold,0,0,half)
  hinge('Foregrip',fold,-half)
  link('Rifle',fold,['Foregrip','Scope'])
  rail('ShieldTop',extend,0,.34,0)
  rail('ShieldBottom',extend,0,-.34,0)
  link('Shield',extend,['ShieldTop','ShieldBottom'])
  hinge('CannonFold',open,PI)
  hinge('CannonGrip',open,0,half)
  add('Cannon',open,(r,k)=>{
   controls.get('CannonGrip').apply(r,ramp(k,0,.36))
   controls.get('CannonFold').apply(r,ramp(k,.44,1))
  },()=>controls.get('CannonFold').read(),true)
  hinge('SwordGuardFront',open,half)
  hinge('SwordGuardRear',open,-half)
  hinge('SwordFold',open,PI)
  add('Sword',open,(r,k)=>{
   controls.get('SwordFold').apply(r,k)
   const lock=ramp(k,.72,.99)
   controls.get('SwordGuardFront').apply(r,lock)
   controls.get('SwordGuardRear').apply(r,lock)
  },()=>controls.get('SwordFold').read(),true)
  for(const [side,s] of [['L',1],['R',-1]]){
   hinge('CalfHood'+side,open,.23)
   hinge('CalfPivot'+side,()=>tr('Tilt','傾斜'),-.1)
   rail('Boom'+side,()=>tr('Release','鬆開'),s*.72,.51,0)
   if(wings)continue
   const vanes=[]
   for(let i=0;i<4;i++){
    const key='Vane'+i+side
    hinge(key,fan,.025,0,s*spread[i])
    vanes.push(key)
   }
   const name='Wing'+side
   hinge(name,fan,.035,0,s*2.03)
   const main=controls.get(name)
   if(main)add(name,fan,(r,k)=>{
    main.apply(r,k)
    for(let i=0;i<4;i++)controls.get(vanes[i])?.apply(r,ramp(k,.04*i,.88+.04*i))
   },main.read,true)
  }
 }else if(unit==='infinite-justice'){
  if(!wings){
   hinge('Nose',open,PI)
   hinge('Fin',open,.61)
  }
  for(const [side,s] of [['L',1],['R',-1]]){
   if(!wings)hinge('Wing'+side,fan,0,-s*1.4)
   hinge('Jaw'+side,open,0,s*.57)
   hinge('BoomWing'+side,fan,0,-s*.24)
   rail('SaberBand'+side,slide,0,-.578,0)
  }
  link('Grapple',open,['JawL','JawR'])
  link('Boomerang',fan,['BoomWingL','BoomWingR'])
 }else{
  rail('RifleSlide',extend,0,0,.33)
  hinge('RifleGrip',fold,-half)
  if(!wings)rail('Pack',lift,0,.6,-.48)
  for(const [side,s] of [['L',1],['R',-1]]){
   rail('SaberKey'+side,extend,0,-.056,0)
   if(!wings)rail('Disc'+side,fan,s*.48,0,0)
   // Swing the hip tray back before the calf door can reach it.
   const socket='Socket'+side,door='Bay'+side
   const retreat=(r,k)=>{
    n[socket].rotation.set(0,0,.24*s)
    r.rot(socket,.62*k)
   }
   if(!wings)add(socket,()=>tr('Swing back','向後擺'),retreat)
   hinge(door,open,-1.39)
   const bay=controls.get(door)
   if(bay)add(door,open,(r,k)=>{
    if(n[socket])retreat(r,ramp(k,0,.5))
    bay.apply(r,ramp(k,.5,1))
   },()=>bay.read()>1e-5?bay.read()*.5+.5:0,true)
  }
  const axis=new Vector3()
  if(!wings)for(let i=0;i<10;i++){
   const name='Pod'+i
   // The ten launch axes differ, and the two large units carry a roll.
   // Measure the extra travel forwards from the current seat or formation.
   add(name,()=>tr('Launch travel','離架距離'),(_,k)=>{
    const pod=n[name]
    pod.position.addScaledVector(axis.set(0,0,1).applyQuaternion(pod.quaternion),.97*k)
   })
  }
 }
 return controls
}
