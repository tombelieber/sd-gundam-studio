import {Group} from 'three'
import {rig} from './rig.js'

// The X19A pivot tree alone. The rotated parent catches accidental use of
// presentation-space offsets for the deck, belt, wrist and launch markers.
export function fixture(){
 const root=new Group()
 root.position.set(1,2,-2)
 root.rotation.set(.25,.53,-.09)
 function add(name,parent,x=0,y=0,z=0,rotation){
  const node=new Group()
  node.name=name
  node.position.set(x,y,z)
  if(rotation)node.quaternion.fromArray(rotation).normalize()
  parent.add(node)
  return node
 }
 const unit=add('Unit',root),torso=add('Torso',unit,0,-.65)
 const head=add('Head',torso,0,2.07,.13)
 add('Dock',torso,0,.98,-.65)
 add('RearSkirt',unit,0,-.716,-.377)
 add('RifleStore',unit,-.44,-2.016,-1.199).rotation.y=Math.PI/2
 const pack=add('Pack',torso,0,1.1,-1.21)
 pack.rotation.x=-Math.PI/2
 add('Nose',pack,0,.226,.12).rotation.x=-Math.PI
 add('Fin',pack,0,.191,-.58).rotation.x=-.61
 for(const [s,h] of [['L',1],['R',-1]]){
  const flare=h*13*Math.PI/180
  add('Vulcan'+s,head,.79*h,-.1,.247)
  add('VulcanLower'+s,head,.725*h,-.41,.238)
  add('Skirt'+s,unit,.45*h,-.709,.397)
  add('Carrier'+s,unit,.918*h,-.82,.01).rotation.z=flare
  const saber=add('Saber'+s,unit,.95*h,-.749,.205)
  saber.rotation.x=Math.PI/2
  add('SaberBand'+s,saber,0,.269)
  add('SaberTip'+s,saber,0,.46)
  const hip=add('Hip'+s,unit,.52*h,-1.02,0,[-.0521368,-.0045614*h,.0870363*h,.9948295])
  const knee=add('Knee'+s,hip,0,-.91)
  knee.rotation.x=11*Math.PI/180
  const foot=add('Foot'+s,knee,0,-1.14,.03,[-.0479509,.0558836*h,-.0846793*h,.9936836])
  add('Sole'+s,foot,0,-.6)
  add('SoleInner'+s,foot,-.187125*h,-.597,.515875)
  add('SoleOuter'+s,foot,.187125*h,-.597,.515875)
  add('SoleRear'+s,foot,0,-.598,-.30525)
  add('Toe'+s,foot,0,-.39,.79)
  add('Shin'+s,knee,0,0,.553)
  add('Shoulder'+s,torso,1.18*h,.98)
  const arm=add('Arm'+s,torso,1.18*h,.98)
  arm.rotation.z=flare
  const elbow=add('Elbow'+s,arm,0,-.85)
  elbow.rotation.x=-Math.PI/20
  const hand=add('Hand'+s,elbow,0,-.83)
  hand.rotation.set(Math.PI/20,0,-flare,'ZYX')
  add('Grip'+s,hand,0,-.344,.165)
  const palm=add('PalmSeat'+s,hand,.195*h,-.344,-.074,[-.5,-.5*h,.5*h,.5])
  for(let i=0;i<5;i++){
   const thumb=i===4,id='Finger'+(i+1)
   const x=h*[.185,.06,-.064,-.18,.104][i]
   const knuckle=add(id+'1'+s,palm,x,thumb?-.126:-.319,thumb?.067:.022)
   const middle=add(id+'2'+s,knuckle,0,-[.191619,.205155,.197118,.175122,.156078][i])
   const pad=add(id+'3'+s,middle,0,-[.139977,.149865,.143994,.127926,.117247][i])
   knuckle.rotation.x=[-1.26,-1.258,-1.27,-1.31,-1.62][i]
   middle.rotation.x=[-.81,-.96,-.866,-.524,.20][i]
   pad.rotation.x=[-1.16,-1.14,-1.17,-1.34,-.4][i]
  }
  if(s==='R'){
   const rifle=add('Rifle',hand,0,-.344,.165)
   add('RifleTip',rifle,-.447,.496,1.977)
  }else{
   const seat=[.04339,.55843,-.02927,.8279]
   const shield=add('Shield',elbow,.645,-.53,.19,seat)
   add('Guard',elbow,.85121,-.23161,.27332,seat)
   const edge=add('Boomerang',shield,0,-.8,.101)
   edge.rotation.x=Math.PI/2
   add('BoomerangTip',edge,0,.009,.299)
   add('CableBase',shield,0,.001,.118)
   const claw=add('Grapple',shield,0,-.138,.131)
   claw.rotation.x=Math.PI/2
   add('GrappleTip',claw,0,0,.444)
   add('GrappleTail',claw,0,0,-.139)
   add('BoomWingR',edge,-.192,0,.097)
   add('BoomWingL',edge,.192,0,.097)
   add('JawR',claw,-.107,0,.016)
   add('JawL',claw,.107,0,.016)
  }
  const wing=add('Wing'+s,pack,1.52*h,0,-.13)
  wing.rotation.y=1.4*h
  add('WingRoot'+s,wing,.61*h,0,.861)
  add('WingEnd'+s,wing,2.43*h,0,-.049)
  add('Jet'+s,pack,1.047*h,0,-1.549)
  const cannon=add('Cannon'+s,pack,.51*h,.04,.6)
  add('CannonTip'+s,cannon,0,0,1.62)
 }
 root.updateMatrixWorld(true)
 return rig(root)
}
