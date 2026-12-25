import * as T from 'three'
import {recoilRig} from './recoil.mjs'
import {motion} from './weapon-motion.mjs'
import {forearms} from './forearms.mjs'
import {viewAim} from './aim-view.mjs'
import {sets} from '../pilot/control.mjs'
import {isUnitRigReady, resolveRigJoints} from './unit-rig-adapter.mjs'
import {isCartridgeRig} from './cartridge-player.mjs'
import {
  resolveFormSpec,
  resolveUnitAttachmentState,
  resolveUnitCapabilities,
  resolveUnitHideIn1P,
  resolveUnitSockets,
} from './unit-kit-resolver.mjs'

const {damp,clamp,smoothstep}=T.MathUtils
const sides=['R','L']
const {PI}=Math
// Mode 0 (Follow / Escort): 4+4 high overhead/above-camera halo arc.
const DRAGOON_TIERS_FOLLOW=[
  {sx:.32,sy:.76,d:2.18,roll:-.34},
  {sx:.50,sy:.66,d:2.10,roll:-.24},
  {sx:.66,sy:.52,d:2.04,roll:-.14},
  {sx:.78,sy:.36,d:2.00,roll:-.05}
]
// Mode 1 (Swarm Ready / Full Burst): 4+4 wide side-by-side flank formation.
const DRAGOON_TIERS_SWARM=[
  {sx:.74,sy:.38,d:2.06,roll:-.20},
  {sx:.83,sy:.20,d:1.98,roll:-.10},
  {sx:.85,sy:.00,d:1.92,roll:.04},
  {sx:.77,sy:-.18,d:2.00,roll:.14}
]

export function firstPerson(scene,assets,fleet){
  const operator=forearms(scene,assets)
  const aim=viewAim()
  const sway=motion()
  const recoil=recoilRig()
  const frame=new T.Object3D(),sight=new T.Vector3()
  const ports=new Map(),portPool=new Map()
  const parts={gun:'rifle',saber:'hand',blade:'hand',tip:'hand',shield:'hand',edge:'hand',rail:'rail',
    plume0:'pod0',plume1:'pod1',plume2:'pod2',plume3:'pod3'}
  const scratch=new T.Matrix4(),translation=new T.Matrix4(),podTarget=new T.Vector3(),podAimDir=new T.Vector3()
  const camInv=new T.Matrix4()
  const restWorldCache=new WeakMap()
  const alignCache=new WeakMap()
  const _restFwd=new T.Vector3(),_restUp=new T.Vector3(),_restX=new T.Vector3(),_restY=new T.Vector3(),_restZ=new T.Vector3()
  const _restMat=new T.Matrix4(),_restInvQ=new T.Quaternion(),_swayQ=new T.Quaternion(),_swayE=new T.Euler()
  let pilotId=-1,lean=0,boost=0,thrust=0,guardImpact=0,prevGuard=0
  let px=0,py=0,phx=0,phy=0,psize=1

  function getAssetRestWorld(asset){
    if(!asset?.links||!asset?.poses?.rest)return null
    let map=restWorldCache.get(asset)
    if(map)return map
    map=new Map()
    const links=asset.links,rest=asset.poses.rest
    const mats=new Array(links.length)
    const p=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
    for(let i=0;i<links.length;i++){
      const r=rest[i]
      if(!r)continue
      const m=new T.Matrix4().compose(r.p||p.set(0,0,0),r.q||q.identity(),r.s||s.set(1,1,1))
      const parent=links[i][1]
      if(parent>=0&&mats[parent])m.premultiply(mats[parent])
      mats[i]=m
      map.set(links[i][0],m)
    }
    restWorldCache.set(asset,map)
    return map
  }
  function getCartridgeAlignQuat(asset,baseName,anchorName,muzzleName,fallbackWorldFwd){
    if(!asset)return new T.Quaternion().setFromEuler(new T.Euler(0,PI,0))
    let byKey=alignCache.get(asset)
    if(!byKey){byKey=new Map();alignCache.set(asset,byKey)}
    const key=`${baseName}|${anchorName||''}|${muzzleName||''}`
    const hit=byKey.get(key)
    if(hit)return hit
    const restMap=getAssetRestWorld(asset)
    const baseMat=restMap?.get(baseName)
    if(!baseMat){
      const fallback=new T.Quaternion().setFromEuler(new T.Euler(0,PI,0))
      byKey.set(key,fallback)
      return fallback
    }
    const anchorMat=anchorName?restMap.get(anchorName):null
    const muzzleMat=muzzleName?restMap.get(muzzleName):null
    if(anchorMat&&muzzleMat){
      const aPos=new T.Vector3().setFromMatrixPosition(anchorMat)
      const mPos=new T.Vector3().setFromMatrixPosition(muzzleMat)
      _restFwd.copy(mPos).sub(aPos)
    }else if(fallbackWorldFwd){
      _restFwd.set(fallbackWorldFwd[0],fallbackWorldFwd[1],fallbackWorldFwd[2])
    }else{
      _restFwd.set(0,0,1)
    }
    if(_restFwd.lengthSq()<1e-6)_restFwd.set(0,0,1)
    _restFwd.normalize()
    // Build orthonormal basis in rest world space mapping _restFwd -> -Z, world +Y -> +Y,
    // then express it in base's rest local frame so frame * inv(base) maps restFwd -> -Z.
    _restZ.copy(_restFwd).negate()
    _restUp.set(0,1,0)
    if(Math.abs(_restUp.dot(_restZ))>0.96)_restUp.set(0,0,1)
    _restX.crossVectors(_restUp,_restZ).normalize()
    _restY.crossVectors(_restZ,_restX).normalize()
    _restMat.makeBasis(_restX,_restY,_restZ).invert()
    const baseQ=new T.Quaternion().setFromRotationMatrix(baseMat)
    const out=new T.Quaternion().setFromRotationMatrix(_restMat).multiply(baseQ).normalize()
    byKey.set(key,out)
    return out
  }

  function portVec(id){
    let v=portPool.get(id)
    if(!v){v=new T.Vector3();portPool.set(id,v)}
    return v
  }
  function position(sx,sy,depth,scale){
    frame.position.set((sx+px)*depth*phx,(sy+py)*depth*phy,-depth)
    frame.scale.setScalar(scale*psize)
  }
  function bind(pilot,side,part,base,offset=0,frontBrace=false,alignGuard=false){
    frame.updateMatrix()
    const pose=offset?scratch.copy(frame.matrix).multiply(translation.makeTranslation(0,offset,0)):frame.matrix
    const mat=operator.place(side,part,pose,base,frontBrace,alignGuard)
    if(!mat)return
    for(const prefix in parts){
      if(parts[prefix]!==part)continue
      const id=prefix+side,anchor=pilot.anchors[id]
      if(anchor)ports.set(id,anchor.getWorldPosition(portVec(id)).applyMatrix4(mat))
    }
  }
  function anchor(id,name,out){
    if(id===pilotId&&ports.has(name)){
      const p=ports.get(name)
      return out?out.copy(p):p.clone()
    }
    return fleet.anchor(id,name,out)
  }

  function update(inside,me,events,dt,t,camera,weather,reduced,contacts,passiveShield=0,state=null){
    ports.clear()
    // Preserve sway/recoil/pilotId across brief scope transitions; reset only on pilot change.
    if(!inside)return
    const pilot=fleet.pilot(me.id)
    if(!pilot?.byName||!pilot.mesh?.userData)return
    const n=pilot.byName,gear=pilot.mesh.userData.gear,act=pilot.mesh.userData.cue
    if(!gear||!isUnitRigReady(n))return
    const joints=resolveRigJoints(n)
    if(pilotId!==me.id){
      sway.reset()
      recoil.reset()
      lean=boost=thrust=guardImpact=prevGuard=0
    }
    pilotId=me.id
    guardImpact*=Math.exp(-Math.max(0,dt||0)*7.5)
    const activeGuardNow=Math.max(gear.panels?.L||0,gear.panels?.R||0,gear.shield||0)
    if(activeGuardNow>.03&&prevGuard<=.03)guardImpact=Math.max(guardImpact,.82)
    prevGuard=activeGuardNow
    if(events?.length){
      for(let i=0;i<events.length;i++){
        const ev=events[i]
        if(ev&&ev.type==='hit'&&ev.target===me.id&&ev.blocked)guardImpact=1
      }
    }
    operator.begin(pilot,camera,weather,me.ammo)
    const power=reduced?.21:1
    lean=damp(lean,clamp((me.vx*Math.cos(me.yaw)+me.vz*Math.sin(me.yaw))/30,-1,1),10,dt)
    boost=damp(boost,me.dashing?1:0,11,dt)
    thrust=damp(thrust,clamp(me.vy/25,-1,1),13,dt)
    const drag=sway.update(dt,me.yaw,me.pitch,Math.hypot(me.vx,me.vy,me.vz),lean,-thrust,me.dashing,reduced)
    const x=drag.x,y=drag.y
    const pulse=Math.sin(t*2.54)*.008*power
    const recoils=recoil.update(events,me.id,dt)
    const projection=camera.projectionMatrix.elements
    const halfY=1/projection[5],halfX=1/projection[0]
    const fit=clamp(camera.aspect/1.56,.45,1)
    const size=fit**.65
    px=x;py=y;phx=halfX;phy=halfY;psize=size
    const linked=gear.id==='linked'
    const blades=gear.id==='blades'
    const unitId=Number.isInteger(me.unit)?me.unit:(gear.unitId??0)
    const caps=pilot.asset?.spec?.capabilities||resolveUnitCapabilities(unitId)
    const hasLegacyBody=Boolean(caps?.hasLegacyBodyFrame||n['ZGMF-X20A'])
    const isCartridge=!hasLegacyBody&&isCartridgeRig(n,pilot.asset)
    const sockets=pilot.asset?.spec?.sockets||resolveUnitSockets(unitId)
    // Eye1P framing strictly from Blender-authored Eye1P socket datum.
    const eyeNode=(sockets?.eye1P&&n[sockets.eye1P])||n.Eye1P||joints.eye1P
    const eye1POffset=isCartridge&&eyeNode&&joints.head
      ? clamp((eyeNode.position.y-joints.head.position.y)*.08,-.08,.08)
      : 0
    // During a swap the spare shoulder can still be blending its old prop.
    // Use Studio's selected hand even on an immediate discharge.
    const kit=hasLegacyBody&&sets[gear.id]
    // Studio retracts both halves under either shield. During the blend the
    // Set scales stay positive after the rear hand has already let go.
    let joined=1
    if(linked&&kit){
      const folded=gear.shield>0||(gear.panels?.L||0)>0||(gear.panels?.R||0)>0
      joined=folded?0:Math.min(n['Set.L']?.scale.x??0,n['Set.R']?.scale.x??0)
    }
    const chest=sight.set(0,(-.96+eye1POffset)*halfY,-.62).applyMatrix4(camera.matrixWorld)
    ports.set('chest',portVec('chest').copy(chest))
    const shieldBroken=Boolean(me.shieldBroken)||(me.shieldHp??1)<=0
    const effectivePassive=shieldBroken?0:passiveShield
    if(isCartridge){
      const hideList=pilot.asset?.spec?.hideIn1P||resolveUnitHideIn1P(unitId)
      if(Array.isArray(hideList)){
        for(let hi=0;hi<hideList.length;hi++){
          const hNode=n[hideList[hi]]
          if(hNode)hNode.visible=false
        }
      }
      const formIdx=me.mobilityMode?1:0
      const formSpec=resolveFormSpec(unitId,formIdx)
      const wSlot=Math.max(1,Math.min(3,me.weapon===4?1:(me.weapon||1)))
      const attachMap=pilot.asset?.spec?.attachmentStates?.[`${formSpec?.id}:slot${wSlot}`]
        ||resolveUnitAttachmentState(unitId,formSpec?.id||'standard',wSlot)
        ||{}
      const rTip=n[sockets?.muzzles?.rifle||'RifleTip']||n.RifleTip||n.Rifle
      const cTip=n[sockets?.muzzles?.cannon||'CannonTip']||n.CannonTip||n.CannonTipR||n.CannonTipL
      const lTip=n[sockets?.muzzles?.palmaL||'PalmaL']||n.PalmaL||n.GrappleTip||n.SaberTipL
      const guardL=(gear.panels?.L||0)>.03
      const guardR=(gear.panels?.R||0)>.03
      const shieldPoseL=guardL||Boolean((effectivePassive&1))
      const shieldPoseR=guardR||Boolean((effectivePassive&2))
      const pZ=1.12-.14*(boost*power)

      // Generic attachment-driven right hand + held weapon (basis-aligned from Blender rest pose,
      // zero hardcoded unit rotations and zero floating detached hilts or cannons).
      let rPart='rifle'
      let rNodeName=null
      let rMuzzleName=sockets?.muzzles?.rifle||'RifleTip'
      for(const [attName,mountName] of Object.entries(attachMap)){
        if(mountName==='GripR'&&n[attName]){
          rNodeName=attName
          const lower=attName.toLowerCase()
          if(lower.includes('cannon')){rPart='cannon';rMuzzleName=sockets?.muzzles?.cannon||'CannonTip'}
          else if(lower.includes('sword')){rPart='sword';rMuzzleName=sockets?.muzzles?.sword||'SwordPoint'}
          else if(lower.includes('saber')){rPart='saber';rMuzzleName=sockets?.muzzles?.saberR||'SaberTipR'}
          else if(lower.includes('boom')){rPart='boomerang';rMuzzleName=sockets?.muzzles?.boomL||sockets?.muzzles?.boomR||'BoomTipL'}
          else if(lower.includes('palma')){rPart='hand';rMuzzleName=sockets?.muzzles?.palmaR||'PalmaR'}
          else {rPart='rifle';rMuzzleName=sockets?.muzzles?.rifle||'RifleTip'}
          break
        }
      }
      const gripR=(sockets?.gripR&&n[sockets.gripR])||n.GripR||joints.handR
      const rAnchor=(rNodeName&&n[rNodeName])||gripR||n.Rifle
      const isCannon=rPart==='cannon'
      const isMelee=rPart==='sword'||rPart==='saber'||rPart==='boomerang'
      if(gripR){
        const rBaseName=gripR.name||sockets?.gripR||'GripR'
        const rAlignAnchor=rNodeName&&(rPart==='rifle'||rPart==='cannon'||rPart==='sword')?rNodeName:null
        const rQuat=getCartridgeAlignQuat(
          pilot.asset,
          rBaseName,
          rAlignAnchor&&rPart==='rifle'?rAlignAnchor:null,
          rAlignAnchor&&rPart==='rifle'?rMuzzleName:null,
          [0,0,1]
        )
        position(
          (isCannon?.46:.54)-.06*(shieldPoseR?.5:0)-.014*lean*power,
          (isCannon?-.44:isMelee?-.52:-.50)+eye1POffset+pulse+(shieldPoseR?.14:0)-.05*boost*power,
          isCannon?1.08:1.18-.12*(boost*power),
          isCannon?.30:.31
        )
        _swayE.set(
          (isMelee?.34:.02)+drag.pitch-.04*boost*power,
          (isCannon?-.06:.12)+drag.yaw,
          drag.roll+(shieldPoseR?-.16:isMelee?-.22:0),
          'YXZ'
        )
        _swayQ.setFromEuler(_swayE)
        frame.quaternion.copy(_swayQ).multiply(rQuat)
        bind(pilot,'R','hand',gripR,0,guardR,shieldPoseR?1:0)
        if(rAnchor&&rPart!=='hand'){
          const detached=rPart==='saber'||rPart==='sword'||rPart==='cannon'||rPart==='boomerang'||rAnchor.parent!==gripR.parent
          if(detached){
            // Snap detached/holstered weapon directly onto the palm grip frame so it NEVER floats mid-air.
            const wQuat=getCartridgeAlignQuat(
              pilot.asset,
              rAnchor.name||rNodeName,
              rNodeName,
              rMuzzleName,
              [0,0,1]
            )
            frame.quaternion.copy(_swayQ).multiply(wQuat)
            bind(pilot,'R',rPart,rAnchor,0,guardR,shieldPoseR?1:0)
          }else{
            bind(pilot,'R',rPart,gripR,0,guardR,shieldPoseR?1:0)
          }
        }
        if(rTip)ports.set('rifleTip',portVec('rifleTip').copy(sight.set(0,0,0).copy(rTip.getWorldPosition(sight))))
        if(cTip)ports.set('cannonTip',portVec('cannonTip').copy(sight.set(0,0,0).copy(cTip.getWorldPosition(sight))))
      }

      // Generic attachment-driven left hand + forearm-mounted shield / grapple (basis-aligned from rest pose).
      const gripL=(sockets?.gripL&&n[sockets.gripL])||n.GripL||joints.handL
      let lAttachNode=null
      let lPart=null
      for(const [attName,mountName] of Object.entries(attachMap)){
        if((mountName==='ForearmMountL'||mountName==='GripL')&&n[attName]){
          const lower=attName.toLowerCase()
          if(lower.includes('shield')){lAttachNode=n[attName];lPart='shield';break}
          if(lower.includes('grapple')){lAttachNode=n[attName];lPart='grapple';break}
          if(lower.includes('saber')){lAttachNode=n[attName];lPart='saber';break}
        }
      }
      if(gripL){
        const brace=guardL?1:shieldPoseL?.52:0
        const lBaseName=gripL.name||sockets?.gripL||'GripL'
        const lQuat=getCartridgeAlignQuat(pilot.asset,lBaseName,null,null,[0,0,1])
        position(
          -.62+.14*brace-.014*lean*power,
          -.56+eye1POffset+pulse+.24*brace-.04*boost*power,
          1.16+.16*brace,
          .31
        )
        _swayE.set(
          .06+.14*brace+drag.pitch,
          -.18-.24*brace+drag.yaw,
          drag.roll+.10*brace,
          'YXZ'
        )
        _swayQ.setFromEuler(_swayE)
        frame.quaternion.copy(_swayQ).multiply(lQuat)
        bind(pilot,'L','hand',gripL,0,guardL,brace)
        if(lAttachNode&&lPart){
          const lAttachedRigid=lPart==='shield'||lAttachNode.parent===gripL.parent||lAttachNode.parent===gripL.parent?.parent
          if(lAttachedRigid){
            bind(pilot,'L',lPart,gripL,0,guardL,brace)
          }else{
            const lwQuat=getCartridgeAlignQuat(pilot.asset,lAttachNode.name,null,null,[0,0,1])
            frame.quaternion.copy(_swayQ).multiply(lwQuat)
            bind(pilot,'L',lPart,lAttachNode,0,guardL,brace)
          }
        }
        if(lTip)ports.set('palmaL',portVec('palmaL').copy(sight.set(0,0,0).copy(lTip.getWorldPosition(sight))))
      }
      operator.shields(pilot,gear,t,reduced,effectivePassive,guardImpact,shieldBroken)
      return
    }
    let hasSwarmPods=(me.dragoonSwarmLeft??0)>0||(me.dragoonSwarmCd??0)>0||Boolean(gear.wol?.swarmDeployed)
    const statePods=Array.isArray(state)?state:state?.dragoonPods
    if(!hasSwarmPods&&Array.isArray(statePods)){
      for(let i=0;i<statePods.length;i++){
        const pd=statePods[i]
        if(pd&&pd.owner===me.id&&pd.mode===1&&(pd.hp??1)>0){hasSwarmPods=true;break}
      }
    }
    for(const side of sides){
      const sign=side==='R'?1:-1
      const trace=recoils[linked?'L':side]
      const kick=trace.wrist.z*power
      const climb=trace.pitch*power
      const hard=trace.barrelPiston*power
      const roll=trace.twist*power
      const guarding=(gear.panels?.[side]||0)>.03
      const passiveBit=side==='L'?1:2
      const rawPassive=shieldBroken?0:(gear.passive!=null?(gear.passive[side]||0):((effectivePassive&passiveBit)?1:0))
      const passiveLevel=clamp(rawPassive,0,1)
      const passiveSide=!guarding&&passiveLevel>.02
      const passiveEase=guarding?0:smoothstep(passiveLevel,.02,.92)
      const passiveSpring=passiveEase+(reduced?0:Math.sin(passiveEase*PI)*.035)
      const set=n['Set.'+side]
      const elbow=side==='L'?joints.elbowL:joints.elbowR
      const wrist=side==='L'?joints.handL:joints.handR
      const holder=blades?n['Petal.'+side]:set
      const held=holder&&holder.scale.x>.04&&holder.scale.y>.04&&holder.scale.z>.04
      const owns=!kit||kit.pair&&(!kit.hand||kit.hand===side)
      const emoteW=gear.emoting||0
      const emoteId=emoteW>.01&&!guarding&&!act?gear.emote:null
      const emoteArm=!!emoteId&&(side==='R'||emoteId==='heal'||emoteId==='ult'||emoteId==='gg')
      const gun=held&&!blades&&!guarding&&owns&&joined>.04&&!(emoteArm&&emoteW>.18)
      // Lower both halves together as the actor hands the rifle to its belt.
      const draw=gun&&kit?Math.min(gear.draw,linked?joined:set.scale.x):gear.draw
      const stow=1-smoothstep(draw,.18,1)
      const forward=1.135-1.8*kick-.27*hard
      const sw=sign*.012*Math.sin(t*1.71)*power
      const run=boost*power
      const stowedGun=hasLegacyBody&&!act&&!gear.shield&&gear.draw<=.24&&
        (gear.phase==='draw'||gear.phase==='stow'||gear.phase==='stowed')
      if(gun&&(!stowedGun||!passiveSide)){
        // Keep holstered pieces hidden when stowed and passive shield is OFF;
        // when passive shield is ON and stowed, fall through to the unarmed forearm presentation.
        if(!stowedGun){
          // The joined rifle has two barrels on one axis. The rear receiver
          // is left-handed in the authored assembly, the right slides forward.
          const burst=gear.id==='burst'
          const shift=linked?-.555:sign*(burst?.62:side==='R'?.588:.61)
          const passiveShiftX=linked?.04*passiveSpring:-sign*.08*passiveSpring
          const sx=shift+passiveShiftX+(linked?0:sw)-.016*lean*power+(linked?1:sign)*trace.wrist.x*power
          const sy=(linked?-.516:burst?-.34:side==='R'?-.566:-.609)+(linked?.05:.19)*passiveSpring+pulse-.94*stow*(1-passiveEase)-.067*run+trace.wrist.y*power+.021*thrust*power
          position(sx,sy,forward+(linked?.04:.14)*passiveSpring,linked?.284:.338)
          const rollSide=linked?-1:sign
          frame.rotation.set(.016+climb+drag.pitch-.084*run-stow*.7*(1-passiveEase),
            shift*.134*fit+.055*hard*rollSide+drag.yaw,
            drag.roll+rollSide*(.048+.15*run+roll)-(linked?0:sign*.12*passiveEase),'YXZ')
          frame.rotateY(PI)
          frame.rotateX(PI/2)
          // Share recoil stroke across rifle housing and holding palm.
          const seat=-.7*hard
          const front=(linked?3.406:0)+seat
          aim(frame,pilot,camera,contacts,side,false,front)
          if(!linked||side==='L'){
            bind(pilot,side,'rifle',set,seat,false,passiveEase)
            bind(pilot,side,'hand',set,seat,false,passiveEase)
          }else{
            bind(pilot,side,'rifle',set,front,false,passiveEase)
            // Keep the free wrist clear of the weapon display during the join,
            // and lift gently into a clean lateral side-shield stance when G Right passive shield is active.
            frame.rotation.set(2.38-.28*passiveEase,-.25+.18*passiveEase,-.74+.18*passiveEase,'YXZ')
            position(.61-.08*passiveSpring+sw,-.508+.36*kick+.18*passiveSpring-.86*stow*(1-passiveEase),forward+.14*passiveSpring,.31)
            bind(pilot,side,'hand',wrist,0,false,passiveEase)
          }
        }
      }else if(held&&blades&&!guarding&&!(emoteArm&&emoteW>.18)){
        const swiping=act&&act.weapon===1&&(act.key==='finish'||(act.key==='back')===(side==='L'))
        const cut=swiping?Math.sin(PI*smoothstep(act.progress,0,.95)):0
        const anticipation=swiping&&act.elapsed<0?Math.sin(PI*clamp(-act.elapsed/.08,0,1)):0
        // Rotate about the grip, exposing the plated fingers and the rose
        // emitter at rest. Hold one guard high while its mate cuts across.
        const raised=side==='R'?1:0
        const pFade=passiveEase*(1-cut)
        const reach=.62-.10*passiveSpring+sw-.46*cut+anticipation*.139
        const height=-.61+.035*raised+.18*passiveSpring+pulse-.84*stow*(1-passiveEase)+cut*.32-.067*run
        position(sign*reach,height,1.081+.12*passiveSpring-.11*cut+.04*raised,.354)
        frame.rotation.set(.76+.045*raised+.12*pFade-.62*cut+anticipation*.201+drag.pitch,
          sign*(.18+.10*pFade+1.18*cut-.23*anticipation)+drag.yaw,
          -sign*(.55-.08*pFade-.38*cut-stow*.24*(1-passiveEase)-.10*run)+drag.roll,'YXZ')
        frame.rotateY(PI);frame.rotateX(PI/2)
        bind(pilot,side,'hand',holder,0,false,passiveEase)
      }else if(wrist&&elbow){
        const lift=gear.panels?.[side]||0
        const guardEase=smoothstep(lift,0,1)
        const guardSpring=guardEase+(reduced?0:Math.sin(guardEase*PI)*.045)
        const guardBreath=guarding&&!reduced?Math.sin(t*4.6+sign*.6)*.011*guardEase:0
        const blockKick=guarding&&!reduced?guardImpact*.045*guardEase:0
        const charge=act?.weapon===8?1:0
        const core=gear.id==='core'&&!guarding?1:0
        const wings=gear.id==='wings'&&!guarding?1:0
        const waist=gear.id==='waist'&&!guarding?1:0
        // Overwatch Sigma-inspired telekinetic command stance & launch flick for DRAGOON control:
        // asymmetric poised conductor hands (right leads slightly higher/forward, left stabilizes wider/lower)
        // that thrust forward and snap-flick open right on the firing release beat with zero windup lag.
        const lead=side==='R'?1:0
        const firingWings=wings&&act&&(act.weapon===6||act.weapon===3)&&act.elapsed>=0
        const tCmd=firingWings?Math.max(0,act.elapsed-(lead?0:.055)):0
        const cmdPush=firingWings?smoothstep(tCmd,0,.055)*(1-smoothstep(tCmd,.08,.38))*power:0
        const cmdFlick=firingWings?smoothstep(tCmd,.028,.105)*(1-smoothstep(tCmd,.13,.42))*power:0
        const levitateX=wings?Math.cos(t*1.85+(lead?0:2.1))*.016*power:0
        const levitateY=wings?Math.sin(t*2.15+(lead?0:2.4))*.018*power:0
        const sigmaX=wings?(lead?-.10:-.04)-.08*cmdPush+.12*cmdFlick:0
        const sigmaY=wings?(lead?.15:.05)+.09*cmdPush+.03*cmdFlick:0
        const sigmaD=wings?(lead?-.04:.03)+.16*cmdPush:0
        // 1st-person Comm Wheel emote gesture modulation for all 8 OW emotes
        // (preserving center aiming reticle & authentic stage/iris.js forearm shields).
        let emX=0,emY=0,emD=0,emPitch=0,emYaw=0,emRoll=0,emTwist=0
        if(emoteArm){
          const et=gear.emoteElapsed||0
          switch(emoteId){
            case 'hello':{
              const wave=reduced?.2:Math.sin(et*9.2)
              emX=(-.10+.14*wave)*emoteW
              emY=.50*emoteW
              emD=-.10*emoteW
              emPitch=.72*emoteW
              emYaw=-.34*emoteW
              emRoll=.52*wave*emoteW
              emTwist=-.45*emoteW
              break
            }
            case 'salute':{
              const snap=smoothstep(et,.06,.32)
              emX=-.22*snap*emoteW
              emY=.62*snap*emoteW
              emD=-.18*snap*emoteW
              emPitch=.86*snap*emoteW
              emYaw=-.58*snap*emoteW
              emRoll=-.36*snap*emoteW
              emTwist=-.28*snap*emoteW
              break
            }
            case 'thanks':{
              const bow=smoothstep(et,.12,.72)*(1-smoothstep(et,1.95,2.55))
              emX=-.26*emoteW
              emY=(.20-.12*bow)*emoteW
              emD=-.14*emoteW
              emPitch=(.28-.18*bow)*emoteW
              emYaw=-.78*emoteW
              emRoll=-.28*emoteW
              emTwist=.35*emoteW
              break
            }
            case 'understood':{
              const raise=smoothstep(et,.06,.28)*(1-smoothstep(et,1.15,1.48))
              const nod=reduced?0:(Math.sin(clamp((et-.16)/.46,0,1)*PI)+.8*Math.sin(clamp((et-.70)/.46,0,1)*PI))
              emX=-.14*emoteW
              emY=(.14+.34*raise-.08*nod)*emoteW
              emD=(-.12*raise+.04)*emoteW
              emPitch=(.18+.56*raise)*emoteW
              emYaw=-.38*emoteW
              emRoll=-.18*raise*emoteW
              break
            }
            case 'group':{
              const p1=Math.sin(clamp((et-.12)/.72,0,1)*PI)
              const p2=Math.sin(clamp((et-1.02)/.78,0,1)*PI)
              const pump=reduced?.5:Math.max(p1,p2)
              emX=-.08*emoteW
              emY=(.38+.22*pump)*emoteW
              emD=(-.08-.08*pump)*emoteW
              emPitch=(.64+.24*pump)*emoteW
              emYaw=-.18*emoteW
              emRoll=.14*pump*emoteW
              break
            }
            case 'heal':{
              if(side==='L'){
                const wave=reduced?.2:Math.sin(et*7.2)
                emX=(.12-.12*wave)*emoteW
                emY=.46*emoteW
                emD=-.10*emoteW
                emPitch=.68*emoteW
                emYaw=.32*emoteW
                emRoll=-.34*wave*emoteW
                emTwist=-.42*emoteW
              }else{
                emX=-.22*emoteW
                emY=.16*emoteW
                emD=-.12*emoteW
                emPitch=.24*emoteW
                emYaw=-.68*emoteW
                emRoll=.24*emoteW
              }
              break
            }
            case 'ult':{
              const ultPct=Number.isFinite(gear.emoteOpts?.ultPct)?gear.emoteOpts.ultPct:(me.sp??0)
              const boostU=ultPct>=85?1:.45
              const surge=smoothstep(et,.12,.52)
              const shimmer=reduced?0:Math.sin(et*(ultPct>=85?15:7))*.025*boostU
              emX=sign*(.14+.08*boostU)*surge*emoteW
              emY=(.28+.14*boostU+shimmer)*surge*emoteW
              emD=(.12*surge-.06)*emoteW
              emPitch=(.46+.16*boostU)*surge*emoteW
              emYaw=sign*(.34+.12*boostU)*surge*emoteW
              emRoll=-sign*.28*surge*emoteW
              break
            }
            case 'gg':{
              const pump=reduced?.3:Math.sin(et*6.8+(side==='R'?.55:0))
              emX=sign*(-.04+.08*pump)*emoteW
              emY=(.46+.16*pump)*emoteW
              emD=(-.10-.05*pump)*emoteW
              emPitch=(.62+.18*pump)*emoteW
              emYaw=-sign*.22*emoteW
              emRoll=sign*(.22+.18*pump)*emoteW
              break
            }
          }
        }
        // Wrist local axes: -Y = fingers, +Y = elbow, +Z = palm, -Z = shield emitter.
        // rotateX(PI/2) aligns fingers forward (-Z); slight outward yaw counters edge perspective.
        // On active E guard, raise smoothly into a heroic braced shield stance framing lower-left/right
        // foreground while keeping the center aiming reticle 100% open & unobstructed.
        // On passive G shield, smoothly raise & pitch the forearm into a sleek flanking side-buckler
        // posture (aligned with E's forearm mechanics so the beam shield stays 100% coplanar with
        // the forearm red emitter gem and clears the bottom HUD cleanly).
        const liftKeep=Math.max(guardEase,passiveEase)
        position(
          sign*(.68+.12*core+.12*waist-.04*guardSpring-(.11+.12*core+.12*waist)*passiveSpring+sigmaX)+sw+levitateX+emX,
          -.68+.06*core+.12*waist+sigmaY+pulse+levitateY+.36*guardSpring+.20*passiveSpring+guardBreath-blockKick-.65*stow*(1-liftKeep)+.073*charge+emY,
          1.12+.04*waist+.36*guardSpring+.12*passiveSpring+blockKick*1.4+sigmaD+emD,
          .347
        )
        frame.rotation.set(
          .18+.951*guardEase+.16*passiveEase+(wings?(lead?.16:.06)-.28*cmdPush+.08*cmdFlick:0)+emPitch+drag.pitch,
          sign*(-.06-.20*core-.12*waist+.541*guardEase+.14*passiveEase+(wings?(lead?.20:.12)+.10*cmdPush-.26*cmdFlick:0))+emYaw+drag.yaw,
          drag.roll+sign*(wings?.08*cmdFlick:0)+emRoll,
          'YXZ'
        )
        frame.rotateX(PI/2)
        frame.rotateY(-sign*(.82-.14*core-.08*waist+(wings?(lead?-.28:-.18)-.44*cmdFlick:0)+1.70*guardEase+.14*passiveEase+emTwist))
        bind(pilot,side,'hand',wrist,0,guarding,passiveEase)
      }
      if((gear.id==='waist'||gear.id==='burst')&&!guarding&&(n['Sash.'+side]||n['Offset.'+side])){
        const burstRail=gear.id==='burst'
        const railBase=n['Sash.'+side]||n['Offset.'+side]
        const usesSash=railBase===n['Sash.'+side]
        // Anchor at the hip housing (Sash) down at the lower-hip line so the telescoping barrel
        // (Offset: 0 -> -1.68) visibly extends forward below & inside the visible forearms without blocking view.
        const railDepth=usesSash?(burstRail?.98:.92):.84
        const railScale=usesSash?(burstRail?.27:.29):(burstRail?.42:.44)
        position(sign*(burstRail?.42:.46),(burstRail?-.80:-.74)-.55*stow+1.15*kick,railDepth,railScale)
        frame.rotation.set(.10+climb,sign*.05,-sign*.05,'YXZ')
        frame.rotateY(PI);frame.rotateX(-PI/2)
        aim(frame,pilot,camera,contacts,side,true)
        bind(pilot,side,'rail',railBase)
      }
      // 1P/3P-aligned 8-pod Strike Freedom DRAGOON halo (4 pods per side: Plume0..3):
      // Mode 0 = high overhead arc above camera; Mode 1 / Full Burst = wide side-by-side flank formation.
      // Hidden while pods are physically deployed in Swarm attack or on Swarm cooldown.
      if((gear.id==='wings'||gear.id==='burst')&&!guarding&&gear.draw>.25&&!hasSwarmPods){
        const deploy=smoothstep(gear.draw,.25,.92)
        const firingHalo=act&&act.elapsed>=0&&(act.weapon===6||act.weapon===3||act.weapon===4)
        camInv.copy(camera.matrixWorld).invert()
        const tiers=(me.dragoonMode===1||gear.id==='burst')?DRAGOON_TIERS_SWARM:DRAGOON_TIERS_FOLLOW
        for(let i=0;i<tiers.length;i++){
          const plume=n['Plume'+i+'.'+side]
          if(!plume)continue
          const tier=tiers[i]
          const bob=Math.sin(t*2.2+i*1.15+sign)*.011*power
          const delay=.035*i
          const podKick=firingHalo&&!reduced
            ?smoothstep(act.elapsed-delay,0,.035)*(1-smoothstep(act.elapsed-delay,.035,.26))
            :0
          const depth=tier.d+.22*(1-deploy)-.18*podKick
          position(sign*(tier.sx+.14*(1-deploy))+sw,tier.sy+bob-.12*(1-deploy),depth,.148*deploy)
          // Converge every pod cleanly across active multi-targets. Apply sway before solve
          // (already reflected in frame.position; idle fallback sways podTarget prior to solve).
          const contact=contacts?.length?contacts[(i*2+(side==='L'?1:0))%contacts.length]:null
          if(contact)podTarget.copy(contact).applyMatrix4(camInv)
          else podTarget.set(-drag.yaw*12,drag.pitch*12,-48)
          podAimDir.subVectors(podTarget,frame.position).normalize()
          const yaw=Math.atan2(-podAimDir.x,-podAimDir.z)
          const pitch=Math.asin(clamp(podAimDir.y,-.98,.98))
          frame.rotation.set(pitch,yaw,drag.roll+sign*tier.roll,'YXZ')
          frame.rotateY(PI);frame.rotateX(PI/2)
          bind(pilot,side,'pod'+i,plume)
        }
      }
    }
    operator.shields(pilot,gear,t,reduced,effectivePassive,guardImpact,shieldBroken)
  }
  return {update,anchor,render:operator.render,prepare:operator.prepare}
}
