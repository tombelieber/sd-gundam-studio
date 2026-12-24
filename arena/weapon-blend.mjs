import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { capture, restore, blend, record } from './articulation.mjs'
import { contactTime } from './gesture.mjs'
import { armTravel, gripWeight } from './weapon-blend-steps.mjs'

const {smoothstep}=MathUtils
const sides=['L','R']
// Distinct 3P 4+4 DRAGOON formations in ZGMF-X20A body space:
// - Mode 0 (Ready Above / Direct Fire): compact 4+4 UP-UP overhead stacked arc above shoulders/head.
// - Mode 1 (Swarm Ready): wide 4+4 SIDE-BY-SIDE horizontal wing spread flanking far left/right.
// - WOL / Full Burst chevron: swept-forward halo framing the blazing Wings of Light.
const dragoonHaloAbove=[[1.45,6.55,1.55],[2.05,5.75,1.85],[2.65,4.95,2.05],[3.15,4.25,2.15]]
const dragoonHaloSide=[[4.35,2.85,1.65],[5.65,2.55,1.95],[6.95,2.20,2.20],[8.15,1.85,2.40]]
const dragoonHaloWol=[[3.15,4.65,1.85],[5.35,3.55,2.35],[6.35,2.05,2.65],[5.45,.65,2.25]]
export const DRAGOON_FORMATIONS=Object.freeze({
  above:dragoonHaloAbove,
  side:dragoonHaloSide,
  wol:dragoonHaloWol,
})
const rifle=id=>id==='twin'||id==='right'||id==='left'
const arm=/^(Upper arm|Shoulder|Elbow|Wrist|Guard|Finger)/
const frameCache=new WeakMap()
const fade={guard:.15,ready:.225,draw:.095,stow:.122,stowed:.122}
let rigCombatStateRef=null
const _ownerPods=new Array(8).fill(null)
export function setRigCombatState(state){
  rigCombatStateRef=state||null
}
function fillOwnerSwarmPods(pilotId){
  _ownerPods.fill(null)
  if(!Number.isInteger(pilotId)||!Array.isArray(rigCombatStateRef?.dragoonPods))return 0
  const list=rigCombatStateRef.dragoonPods
  let count=0
  for(let i=0;i<list.length;i++){
    const pd=list[i]
    if(pd&&pd.owner===pilotId&&pd.mode===1&&pd.index>=0&&pd.index<8){
      _ownerPods[pd.index]=pd
      count++
    }
  }
  return count
}

// Cache local transforms only. Crosslight's two hands have different camera
// beats, so sample each grip at its own release. No duplicate actors or meshes.
function library(rig,asset,studio) {
  let book=frameCache.get(asset)
  if(book)return book
  const frame={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0,phase:'attack',
    panels:{L:0,R:0},shield:0,draw:1}
  function at(id,clip,t,extra=null) {
    studio.paint({...frame,id,clip,t,...extra},.2)
    return capture(rig.bones)
  }
  studio.paint({...frame,id:'linked',phase:'ready',clip:'Arrival',t:6.06,arrivalTime:6.06},.2)
  const body=rig.byName['ZGMF-X20A']
  const setL=rig.byName['Set.L'],setR=rig.byName['Set.R']
  let linkedDock=null
  if(body&&setL&&setR){
    ;(body.parent||body).updateMatrixWorld(true)
    linkedDock=new Matrix4().copy(setL.matrixWorld).invert().multiply(setR.matrixWorld)
  }
  book={
    R:at('twin','Crosslight',contactTime('rifleR')),
    L:at('twin','Crosslight',contactTime('rifleL')),
    carry:at('twin','Crosslight',0),
    cut:at('blades','Rose',.815),
    salvo:at('wings','Aurora',contactTime('salvo')),
    linkedDock
  }
  studio.reset()
  frameCache.set(asset,book)
  return book
}

export function weaponBlend(rig,asset,studio) {
  const {bones,byName:n}=rig
  const book=library(rig,asset,studio)
  const arms=sides.map(side=>bones.filter(b=>arm.test(b.name)&&b.name.endsWith('.'+side)))
  const brace=bones.filter(b=>/^(ZGMF|Helmet|Pelvis|Thigh|Ankle|Knee|Skirt|Rear flap)/.test(b.name))
  const outside=bones.filter(b=>!/^(Upper arm|Elbow|Wrist)/.test(b.name))
  const spare=bones.filter(b=>arm.test(b.name)||/^(Set\.|Clasp|Slide|Extension)/.test(b.name))
  const plumes=bones.filter(b=>/^Plume[0-3]\./.test(b.name)).map(b=>({b,row:Number(b.name[5]),side:b.name.endsWith('.L')?1:-1}))
  const veils=bones.filter(b=>/^Veil[0-3]\./.test(b.name)).map(b=>({b,row:Number(b.name[4]),side:b.name.endsWith('.L')?1:-1}))
  const _inv=new Matrix4(),_pos=new Vector3(),_dockPos=new Vector3(),_railPos=new Vector3(),_haloPos=new Vector3()
  const _savedSetMat=new Matrix4(),_localSetMat=new Matrix4()
  const _bodyQ=new Quaternion(),_parentQ=new Quaternion(),_targetQ=new Quaternion(),_bankQ=new Quaternion(),_dockQ=new Quaternion()
  const _forwardX=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/2)
  const _zAxis=new Vector3(0,0,1)
  const _armX=new Vector3(),_armY=new Vector3(),_armZ=new Vector3(),_armM=new Matrix4()
  const _downAxis=new Vector3(0,-1,0),_upperQ=new Quaternion(),_elbowQ=new Quaternion(),_wristQ=new Quaternion()
  const _haloQ=new Quaternion(),_meshQ=new Quaternion(),_rootQ=new Quaternion(),_chassisInvQ=new Quaternion()
  const _upperWorldQ=new Quaternion(),_elbowWorldQ=new Quaternion(),_yawFixQ=new Quaternion()
  const _alongW=new Vector3(),_normW=new Vector3(),_fLocal=new Vector3(),_worldUp=new Vector3()
  const _upAxis=new Vector3(0,1,0),_aimDir=new Vector3()
  const _tmpSetScale=new Vector3()
  const _savedWristMat=new Matrix4(),_elbowWorldPos=new Vector3(),_wristWorldPos=new Vector3()
  const _forearmAxis=new Vector3(),_curGuardN=new Vector3(),_desGuardN=new Vector3(),_rollCross=new Vector3(),_rollQ=new Quaternion()

  // Rigidly weld Set.R onto Set.L using Blender's exact authored Arrival@6.06 dock transform
  // whenever the Linked Rifle is joined (draw >= 0.88), so right-arm G shield overrides,
  // steep downward pitch, rapid shots, and locomotion banking can NEVER detach Set.R.
  function weldLinkedRifle(f,ensureBodyWorld=null){
    if(!f||f.id!=='linked'||f.phase==='stowed'||f.guarding||(f.draw??1)<0.88||!book.linkedDock)return
    const body=n['ZGMF-X20A'],setL=n['Set.L'],setR=n['Set.R'],wristR=n['Wrist.R']
    if(!body||!setL||!setR||!wristR||(setL.scale?.x??0)<0.01)return
    if(ensureBodyWorld)ensureBodyWorld()
    else{
      body.updateWorldMatrix(true,false)
      n['Shoulder.L']?.updateWorldMatrix(true,true)
      n['Shoulder.R']?.updateWorldMatrix(true,true)
    }
    n['Upper arm.L']?.updateWorldMatrix(false,true)
    n['Upper arm.R']?.updateWorldMatrix(false,true)
    _savedSetMat.multiplyMatrices(setL.matrixWorld,book.linkedDock)
    _localSetMat.copy(wristR.matrixWorld).invert().multiply(_savedSetMat)
    _localSetMat.decompose(setR.position,setR.quaternion,_tmpSetScale)
    setR.scale.copy(setL.scale)
    setR.updateWorldMatrix(false,true)
  }
  const {mix,stage}=armTravel(n)
  const initial=capture(bones),last=capture(bones)
  const wolState={
    podDeploy:0,veilDeploy:0,transition:0,jetPower:0,auxPower:0,shock:0,veilRoot:0,
    podJets:new Float32Array(8),podVeils:new Float32Array(8)
  }
  let prior='',lead='R',since=0,length=0,advance=0,podDeploy=0,veilDeploy=0,modeBlend=0,podInitialized=false

  // Compute an exact orthonormal bone quaternion in ZGMF-X20A body space where local -Y
  // aligns with `along` (shoulder->elbow or elbow->wrist) and local +Z aligns with `normal`
  // (MX2200 beam shield face normal).
  function armBasis(alongX,alongY,alongZ,normX,normY,normZ,out){
    _armY.set(-alongX,-alongY,-alongZ).normalize()
    _armZ.set(normX,normY,normZ).normalize()
    _armZ.addScaledVector(_armY,-_armZ.dot(_armY))
    if(_armZ.lengthSq()<1e-6)_armZ.set(0,0,1)
    _armZ.normalize()
    _armX.crossVectors(_armY,_armZ).normalize()
    _armZ.crossVectors(_armX,_armY).normalize()
    _armM.makeBasis(_armX,_armY,_armZ)
    return out.setFromRotationMatrix(_armM)
  }

  // Roll the forearm purely around the Elbow->Wrist axis so Guard & Halo stay 100% flush
  // on the forearm cuff red gem (0 deg detachment) and face cleanly toward the outer-side
  // profile in upright chassis space while preserving Wrist's exact world matrix (0.000m drift).
  // For armed dual-saber/twin-rifle poses (NEVER linked rifle!), also damp excessive sideways
  // upper-arm kick (>26 deg lateral) so steep +75/-75 deg aim pitches rotate cleanly around X
  // instead of twisting the cuff rear-facing toward the 3P chase camera.
  function alignForearmShieldRoll(side,pw,ensureBodyWorld,allowLateralSwing=false){
    const sign=side==='L'?1:-1
    const shoulder=n['Shoulder.'+side]
    const upper=n['Upper arm.'+side]
    const elbow=n['Elbow.'+side]
    const wrist=n['Wrist.'+side]
    const guardNode=n['Guard.'+side]
    if(!guardNode)return
    guardNode.position.set(0,-0.073,0.229)
    guardNode.quaternion.identity()
    if(!elbow||!wrist||!upper||pw<=0.001)return
    ensureBodyWorld()
    upper.updateWorldMatrix(false,true)
    if(allowLateralSwing){
      _elbowWorldPos.setFromMatrixPosition(elbow.matrixWorld)
      _wristWorldPos.setFromMatrixPosition(wrist.matrixWorld)
      _forearmAxis.subVectors(_wristWorldPos,_elbowWorldPos)
      if(_forearmAxis.lengthSq()>1e-8){
        _forearmAxis.normalize()
        _chassisInvQ.copy(_meshQ).invert()
        _fLocal.copy(_forearmAxis).applyQuaternion(_chassisInvQ)
        const lat=sign*_fLocal.x
        const fwd=_fLocal.z
        if(lat>0.26&&fwd>0.05){
          const curAng=Math.atan2(lat,Math.max(0.15,fwd))
          const swingIn=MathUtils.clamp(curAng-0.16,0,1.08)*pw
          if(swingIn>1e-4){
            _worldUp.set(0,1,0).applyQuaternion(_meshQ)
            _yawFixQ.setFromAxisAngle(_worldUp,-sign*swingIn)
            if(upper.parent){
              upper.parent.getWorldQuaternion(_parentQ)
              upper.getWorldQuaternion(_targetQ)
              _targetQ.premultiply(_yawFixQ)
              upper.quaternion.copy(_parentQ.invert().multiply(_targetQ))
            }else{
              upper.quaternion.premultiply(_yawFixQ)
            }
            upper.updateWorldMatrix(false,true)
          }
        }
      }
    }
    _savedWristMat.copy(wrist.matrixWorld)
    _elbowWorldPos.setFromMatrixPosition(elbow.matrixWorld)
    _wristWorldPos.setFromMatrixPosition(wrist.matrixWorld)
    _forearmAxis.subVectors(_wristWorldPos,_elbowWorldPos)
    if(_forearmAxis.lengthSq()<=1e-8)return
    _forearmAxis.normalize()
    const gm=guardNode.matrixWorld.elements
    _curGuardN.set(gm[8],gm[9],gm[10])
    _desGuardN.set(sign*0.93,0.36,0.06).normalize().applyQuaternion(_rootQ)
    _curGuardN.addScaledVector(_forearmAxis,-_curGuardN.dot(_forearmAxis))
    _desGuardN.addScaledVector(_forearmAxis,-_desGuardN.dot(_forearmAxis))
    if(_curGuardN.lengthSq()<=1e-6||_desGuardN.lengthSq()<=1e-6)return
    _curGuardN.normalize()
    _desGuardN.normalize()
    const sin=_rollCross.crossVectors(_curGuardN,_desGuardN).dot(_forearmAxis)
    const cos=MathUtils.clamp(_curGuardN.dot(_desGuardN),-1,1)
    const angle=Math.atan2(sin,cos)*pw
    if(Math.abs(angle)<=1e-4)return
    _rollQ.setFromAxisAngle(_forearmAxis,angle)
    if(elbow.parent){
      elbow.parent.getWorldQuaternion(_parentQ)
      elbow.getWorldQuaternion(_targetQ)
      _targetQ.premultiply(_rollQ)
      elbow.quaternion.copy(_parentQ.invert().multiply(_targetQ))
    }
    elbow.updateWorldMatrix(false,true)
    _localSetMat.copy(elbow.matrixWorld).invert().multiply(_savedWristMat)
    _localSetMat.decompose(wrist.position,wrist.quaternion,_tmpSetScale)
    wrist.updateWorldMatrix(false,true)
  }

  function applyGuardStance(f,ensureBodyWorld){
    const body=n['ZGMF-X20A']
    if(!body)return
    const pL=f.panels?.L||0,pR=f.panels?.R||0
    const passiveL=f.passive?.L||0,passiveR=f.passive?.R||0
    const activeBoth=pL>0.01&&pR>0.01
    const activeMax=Math.max(pL,pR)
    const braceW=smoothstep(activeMax,0,0.85)
    if(braceW>0.001){
      // Symmetric dual guard torso lean; single guard leans subtly toward active shield.
      const leadYaw=activeBoth?0:(pL>pR?-0.16:0.16)
      body.rotateX(0.08*braceW)
      body.rotateY(leadYaw*braceW)
      n.Helmet?.rotateY(-leadYaw*0.65*braceW)
      n.Helmet?.rotateX(-0.05*braceW)
    }
    for(const side of sides){
      const sign=side==='L'?1:-1
      const active=side==='L'?pL:pR
      const passive=side==='L'?passiveL:passiveR
      const w=smoothstep(active,0,0.88)
      const pw=smoothstep(passive,0,0.92)
      const shoulder=n['Shoulder.'+side]
      const upper=n['Upper arm.'+side]
      const elbow=n['Elbow.'+side]
      const wrist=n['Wrist.'+side]
      const guardNode=n['Guard.'+side]
      const halo=n['Halo.'+side]
      const setNode=n['Set.'+side]
      if(w>0.001&&upper&&elbow){
        // Iconic Strike Freedom Beam Shield guard: lift shoulder & upper arm boldly forward
        // and wide enough to clear the wings/torso, sweep forearm across front-outer silhouette,
        // and face the MX2200 emitter (+Z) decisively FORWARD (+0.93..+0.96 Z) so the glowing
        // beam shield protects incoming frontal fire AND reads unmistakably from 3P chase view.
        if(shoulder){
          shoulder.rotateZ(sign*0.24*w)
          shoulder.rotateY(-sign*0.16*w)
        }
        const singleGuard=!activeBoth
        const uX=sign*(singleGuard?0.52:0.62),uY=singleGuard?0.16:0.12,uZ=singleGuard?0.84:0.77
        const fX=-sign*(singleGuard?0.76:0.24),fY=singleGuard?0.62:0.95,fZ=0.18
        const nX=sign*(singleGuard?0.10:0.16),nY=singleGuard?0.08:0.06,nZ=singleGuard?0.99:0.985
        _armY.set(uX,uY,uZ).normalize()
        _upperQ.setFromUnitVectors(_downAxis,_armY)
        armBasis(fX,fY,fZ,nX,nY,nZ,_elbowQ)
        // Express Elbow local rotation relative to Upper arm target orientation.
        _targetQ.copy(_upperQ).invert().multiply(_elbowQ)
        upper.quaternion.slerp(_upperQ,w)
        elbow.quaternion.slerp(_targetQ,w)
        if(wrist){
          _wristQ.setFromAxisAngle(_downAxis,-Math.PI*sign)
          wrist.quaternion.slerp(_wristQ,w)
        }
        if(guardNode){
          guardNode.position.set(0,-0.073,0.229)
          guardNode.quaternion.identity()
        }
        if(setNode&&w>0.12)setNode.scale.setScalar(0.0001)
        if(halo){
          // Seat the authentic Studio MX2200 beam shield directly at the canonical Halo
          // gem offset (0, -0.281, 0.236) on Guard so its central aperture aligns over the
          // raised faceted red forearm gem with zero detachment.
          const targetScale=singleGuard?1.75:1.92
          halo.position.set(0,-0.281,0.236)
          halo.quaternion.identity()
          halo.scale.setScalar(Math.max(0.0001,targetScale*smoothstep(active,0.05,0.95)))
        }
      }else if(pw>0.001&&halo){
        // Passive outer-forearm Beam Shield (G default): keep the MX2200 beam shield 100% locked
        // flat onto the real Guard red emitter gem (halo.quaternion.identity(), identical to E!)
        // and present it cleanly on the OUTER SIDE (never tilted underneath or flat horizontal).
        // On linked rifle (w5), the left hand holds the joined rifle while the right arm is free,
        // so preserve Set.R's exact world matrix docked onto Set.L while orienting the free right
        // forearm cleanly to the outer side (zero rifle detachment!).
        const setVisible=(setNode?.scale?.x??0)>=0.01
        const linkedRightFree=f.id==='linked'&&side==='R'&&f.phase!=='stowed'&&!f.guarding&&(f.draw??1)>=0.88&&setVisible&&Boolean(wrist)
        const rifleVisible=setVisible||(f.id==='linked'&&f.phase!=='stowed')
        const freeHand=linkedRightFree||(!rifleVisible&&(f.phase==='stowed'||f.id==='waist'||f.id==='core'||f.id==='wings'||f.id==='burst'))
        if(upper&&elbow&&freeHand){
          ensureBodyWorld()
          if(linkedRightFree&&!book.linkedDock){
            upper.updateWorldMatrix(false,true)
            _savedSetMat.copy(setNode.matrixWorld)
          }
          if(shoulder){
            shoulder.rotateZ(sign*0.10*pw)
            shoulder.rotateY(-sign*0.04*pw)
          }
          // Pure symmetric lateral side-buckler presentation (clearly distinct from E front guard):
          // compute upper-arm hang in chassis torso space (_meshQ, cancelling Studio weapon torso yaw
          // on w8 core / w6 wings / w7 waist) and lock the forearm cuff normal strictly to the upright
          // outer-side profile (+-0.96 X, +0.24 Y, +0.06 Z in _rootQ) so steep -75..+75 deg pitch
          // and banking NEVER twist Halo flat rear-facing or edge-on invisible.
          const uX=sign*0.66,uY=-0.66,uZ=0.36
          _armY.set(uX,uY,uZ).normalize()
          _upperQ.setFromUnitVectors(_downAxis,_armY)
          _upperWorldQ.copy(_meshQ).multiply(_upperQ)
          _alongW.set(-sign*0.10,0.18,0.978).normalize().applyQuaternion(_meshQ)
          _normW.set(sign*0.96,0.24,0.06).normalize().applyQuaternion(_rootQ)
          armBasis(_alongW.x,_alongW.y,_alongW.z,_normW.x,_normW.y,_normW.z,_elbowWorldQ)
          _targetQ.copy(_upperWorldQ).invert().multiply(_elbowWorldQ)
          if(upper.parent){
            upper.parent.updateWorldMatrix(false,false)
            upper.parent.getWorldQuaternion(_parentQ)
            _haloQ.copy(_parentQ).invert().multiply(_upperWorldQ)
            upper.quaternion.slerp(_haloQ,pw)
          }else{
            upper.quaternion.slerp(_upperQ,pw)
          }
          elbow.quaternion.slerp(_targetQ,pw)
          if(wrist){
            _wristQ.setFromAxisAngle(_downAxis,-Math.PI*sign)
            wrist.quaternion.slerp(_wristQ,pw*0.45)
          }
          if(guardNode){
            guardNode.position.set(0,-0.073,0.229)
            guardNode.quaternion.identity()
          }
          if(linkedRightFree){
            if(book.linkedDock)weldLinkedRifle(f,ensureBodyWorld)
            else{
              ensureBodyWorld()
              upper.updateWorldMatrix(false,true)
              _localSetMat.copy(wrist.matrixWorld).invert().multiply(_savedSetMat)
              _localSetMat.decompose(setNode.position,setNode.quaternion,setNode.scale)
            }
          }
        }else if(guardNode){
          // Armed hand (Twin Rifles w2 / Linked Left w5 / Dual Sabers w1): keep Guard & Halo 100% flush on
          // the forearm cuff red gem (0 deg detachment), and roll Elbow purely around the Elbow->Wrist axis
          // while preserving Wrist's exact world matrix so weapon aim/grip never moves by 0.0001m yet the
          // forearm cuff + passive G shield always face strictly OUTWARD/UPWARD (never inward or rear-facing!).
          alignForearmShieldRoll(side,pw,ensureBodyWorld,f.id!=='linked')
        }
        halo.position.set(0,-0.281,0.236)
        halo.quaternion.identity()
        halo.scale.setScalar(Math.max(0.0001,1.18*smoothstep(passive,0.05,0.92)))
      }else if(halo){
        if(guardNode){
          guardNode.position.set(0,-0.073,0.229)
          guardNode.quaternion.identity()
        }
        halo.position.set(0,-0.281,0.236)
        halo.quaternion.identity()
        if(active<=0.001)halo.scale.setScalar(0.0001)
      }
    }
  }

  function raise(f,act,reduced) {
    const single=f.cover==='R'?'L':f.cover==='L'?'R':f.id==='left'?'L':f.id==='right'?'R':''
    const shot=act?.clip==='Crosslight'
    const firing=single||(act?.key==='rifleL'?'L':'R')
    const t=shot?act.elapsed:0
    const settle=shot?smoothstep(t,.04,.22):0
    const kick=shot&&!reduced?smoothstep(t,0,.038)*(1-smoothstep(t,.038,.15)):0
    if(shot&&f.id==='twin')lead=firing==='R'?'L':'R'
    for(let i=0;i<sides.length;i++){
      const side=sides[i]
      if((single&&single!==side)||f.panels[side]>0)continue
      const active=shot&&side===firing
      const weight=gripWeight(shot?t:1,active,single||f.cover||side===lead)
      for(const b of arms[i]){
        restore(b,book.carry[b.name])
        blend(b,book[side][b.name],weight)
      }
      if(active&&kick){
        n['Upper arm.'+side].rotateX(-.067*kick)
        n['Elbow.'+side].rotateX(.031*kick)
      }
    }
    const heading=shot?(firing==='L'?1:-1):0
    restore(n.Helmet,book.carry.Helmet)
    n.Helmet.rotateY(heading*(1-settle)*.14)
    return shot?firing:''
  }

  function prepare(f,act,reduced){
    if(f.phase==='ready'&&(f.id==='blades'||f.id==='wings')){
      const ready=f.id==='blades'?book.cut:book.salvo
      for(const side of arms)for(const b of side)restore(b,ready[b.name])
      if(f.id==='wings')for(const b of brace)restore(b,ready[b.name])
      if(f.id==='blades')for(const side of sides)n['Bloom.'+side].scale.y=1
    }
    if(rifle(f.id)&&f.phase==='stowed'){
      for(const side of sides){
        if(f.id==='left'&&side==='R'||f.id==='right'&&side==='L')continue
        stage(side,book[side],false,.56)
      }
      return ''
    }
    const counter=f.phase==='guard'&&(f.cover==='L'||f.cover==='R')
    if(f.draw===1&&(rifle(f.id)&&f.phase!=='guard'||counter))return raise(f,act,reduced)
    return ''
  }

  // Own the transition clock here. Let the Studio driver resolve a settled
  // pose, including its original attachment transfer, on every sampled beat.
  function paint(f,act,reduced) {
    const shot=f.phase==='attack'||f.counter!==undefined
    const prime=shot&&act.elapsed<0
    const prevT=f.t
    if(prime)f.t=act.contact
    studio.paint(f,.2)
    if(prime)f.t=prevT
    const emitter=prepare(f,act,reduced)
    const token=prime?act.key:f.id+f.phase+f.cover
    if(token!==prior){
      since=0
      length=prior?(fade[f.phase]||0):0
      if(shot)length=emitter&&prior&&prior!==f.id+'ready'?.113:0
      if(prime)advance=prior?f.dt/(f.dt-act.elapsed):1
      if(prime||length)for(const b of bones){
        const a=initial[b.name],l=last[b.name]
        a[0].copy(l[0]);a[1].copy(l[1]);a[2].copy(l[2])
      }
      prior=token
    }
    since+=f.dt
    if(prime){
      const u=advance+(1-advance)*f.commit
      mix(initial,u,true)
      for(const b of outside)blend(b,initial[b.name],1-u)
    }else if(since<length){
      const retain=1-smoothstep(since,0,length)
      if(emitter){
        // An instant trigger cannot defer its beam to wait for the off hand.
        for(const b of spare)if(!b.name.endsWith(emitter))blend(b,initial[b.name],retain)
        blend(n.Helmet,initial.Helmet,retain)
      }else for(const b of bones)blend(b,initial[b.name],retain)
    }
    const transfer=f.phase==='stow'||f.phase==='draw'
    if((!shot&&length&&(since<.5||transfer))||emitter)mix(last,14*f.dt,false,emitter)
    // Snapshot clean Studio/Blender transition state BEFORE procedural guard/passive-shield
    // arm overrides so `last`/`initial` NEVER feed compensated Set.R offsets back into mix().
    record(bones,last)
    f.linkedDock=book.linkedDock
    const bodyNode=n['ZGMF-X20A']
    if(!reduced&&shot&&act.elapsed>0){
      if(f.id==='linked'){
        const kick=smoothstep(act.elapsed,0,.043)*(1-smoothstep(act.elapsed,.043,.219))
        bodyNode?.rotateX(-.084*kick)
        n.Helmet?.rotateX(.056*kick)
      }else if(act.weapon===4||act.weapon===7||act.weapon===8){
        const mag=act.weapon===8?.11:act.weapon===4?.095:.075
        const span=act.weapon===8?.28:.22
        const kick=smoothstep(act.elapsed,0,.038)*(1-smoothstep(act.elapsed,.038,span))
        bodyNode?.rotateX(-mag*kick)
        n.Helmet?.rotateX(mag*.62*kick)
      }
    }
    const p1=bodyNode?.parent&&!bodyNode.parent.isScene?bodyNode.parent:null
    const p2=p1?.parent&&!p1.parent.isScene?p1.parent:null
    const meshNode=p1?.name==='Unfurl'?(p2||p1):(p1||bodyNode)
    const rootNode=meshNode?.parent&&!meshNode.parent.isScene?meshNode.parent:(meshNode||bodyNode)
    let bodyWorldReady=false
    const ensureBodyWorld=()=>{
      if(bodyWorldReady||!bodyNode)return
      bodyNode.updateWorldMatrix(true,false)
      n['Shoulder.L']?.updateWorldMatrix(true,true)
      n['Shoulder.R']?.updateWorldMatrix(true,true)
      bodyNode.getWorldQuaternion(_bodyQ)
      if(meshNode&&meshNode!==bodyNode)meshNode.getWorldQuaternion(_meshQ)
      else _meshQ.copy(_bodyQ)
      if(rootNode&&rootNode!==meshNode)rootNode.getWorldQuaternion(_rootQ)
      else _rootQ.copy(_meshQ)
      bodyWorldReady=true
    }
    applyGuardStance(f,ensureBodyWorld)
    // Xiphias 3 electromagnetic railgun barrel telescoping & linear recoil slide:
    // Keep Offset strictly collinear with Sash (0° bend). On prime, rack/extend barrel forward
    // like a pump-action shotgun; on discharge, slam straight back along the rail track and re-lock.
    if((f.id==='waist'||f.id==='burst')&&!f.guarding&&n['Offset.L']&&n['Offset.R']){
      const railShot=shot&&act&&(act.weapon===7||act.weapon===4)
      for(const side of sides){
        const off=n['Offset.'+side]
        off.quaternion.identity()
        if(railShot&&!reduced){
          if(act.elapsed<0){
            const rack=smoothstep(f.commit,0,1)
            off.position.y=-.52-1.16*rack
          }else{
            const slam=smoothstep(act.elapsed,0,.032)*(1-smoothstep(act.elapsed,.045,.34))
            off.position.y=-1.68+.72*slam
          }
        }
      }
    }
    const hasSwarm=fillOwnerSwarmPods(f.pilotId)>0
    const ownerPilot=Number.isInteger(f.pilotId)?rigCombatStateRef?.players?.[f.pilotId]:null
    const rawDragoonMode=f.dragoonMode!==undefined?Number(f.dragoonMode):Number(ownerPilot?.dragoonMode??0)
    const swarmCd=f.dragoonSwarmCd!==undefined?Number(f.dragoonSwarmCd):Number(ownerPilot?.dragoonSwarmCd??0)
    const targetModeBlend=rawDragoonMode?1:0
    const wolMode=Boolean(f.mobilityMode)||hasSwarm
    const swarmRecharging=!hasSwarm&&swarmCd>0&&f.id==='wings'&&!f.mobilityMode
    const haloReady=!swarmRecharging&&(f.id==='wings'||f.id==='burst'||wolMode)&&!f.guarding&&(wolMode||f.draw>.25)&&n['ZGMF-X20A']
    const haloGoal=haloReady?(wolMode?1:smoothstep(f.draw,.25,.92)):0
    const stepDt=Math.min(.05,Math.max(0,f.dt||1/60))
    if(!podInitialized){
      podDeploy=haloGoal
      veilDeploy=haloGoal
      modeBlend=targetModeBlend
      podInitialized=true
    }else{
      modeBlend=MathUtils.damp(modeBlend,targetModeBlend,10,stepDt)
      if(Math.abs(modeBlend-targetModeBlend)<1e-3)modeBlend=targetModeBlend
      if(haloGoal>.01){
        // Stage 1: DRAGOON pods slide cleanly off the gold rails before Wings of Light emit (wing/score.js).
        const quickFireWings=f.id==='wings'&&shot&&act&&(act.weapon===6||act.weapon===4)
        if(haloGoal>=podDeploy){
          podDeploy=Math.min(haloGoal,podDeploy+stepDt/(quickFireWings?.14:wolMode?.44:.28))
        }else{
          podDeploy=Math.max(haloGoal,podDeploy-stepDt/(f.guarding?.20:.42))
        }
        const veilTarget=podDeploy>=.36||hasSwarm?haloGoal:0
        if(veilTarget>=veilDeploy){
          veilDeploy=Math.min(veilTarget,veilDeploy+stepDt/(wolMode?.46:.24))
        }else{
          veilDeploy=Math.max(veilTarget,veilDeploy-stepDt/(f.guarding?.15:.28))
        }
      }else{
        // Stage 2 reverse: retract Wings of Light FIRST before pods brake back into the gold slots.
        veilDeploy=Math.max(0,veilDeploy-stepDt/(f.guarding?.15:.28))
        if(veilDeploy<=.62||f.guarding){
          podDeploy=Math.max(0,podDeploy-stepDt/(f.guarding?.20:.42))
        }
      }
    }
    const modeMorphing=f.id==='wings'&&Math.abs(modeBlend-targetModeBlend)>.02
    wolState.podJets.fill(0)
    wolState.podVeils.fill(0)
    let maxJet=0
    const clock=f.clock||0
    const firingHalo=haloReady&&shot&&act&&act.elapsed>=0&&(act.weapon===6||act.weapon===3||act.weapon===4)
    const shock=(!reduced&&haloGoal>.5&&veilDeploy>.01&&veilDeploy<.96)?.92*Math.exp(-(((veilDeploy-.34)/.17)**2)):0
    const veilRoot=veilDeploy>.01?(.38*smoothstep(veilDeploy,.02,.85)+.62*shock):0
    if((podDeploy>.001||veilDeploy>.001)&&n['ZGMF-X20A']){
      const body=n['ZGMF-X20A']
      // Wings of Light emit outward from each gold hinge with per-blade stagger (wing/rig.js:62-66).
      for(const {b,row,side} of veils){
        const podIdx=row+(side===1?0:4)
        const bias=row*.036+(side===-1?.018:0)
        const vProg=smoothstep(veilDeploy,bias*1.8,.78+bias*1.8)
        wolState.podVeils[podIdx]=vProg
        if(vProg<=.001){
          b.scale.setScalar(0.0001)
          continue
        }
        const targetScale=book.salvo[b.name][2]
        const width=Math.pow(vProg,.72)
        const reach=vProg*(1+(reduced?0:.032*Math.sin(clock*4.4+podIdx*1.84)))+(reduced?0:.065*Math.sin(Math.PI*vProg))
        b.scale.set(
          Math.max(0.0001,width*targetScale.x),
          Math.max(0.0001,reach*targetScale.y),
          Math.max(0.0001,vProg*targetScale.z)
        )
      }
      // Sigma-style staggered telekinetic command gesture on DRAGOON fire in 3rd person.
      if(!reduced&&f.id==='wings'&&firingHalo&&act.weapon!==4){
        for(const side of sides){
          const sign=side==='R'?-1:1
          const tCmd=Math.max(0,act.elapsed-(side==='R'?0:.055))
          const push=smoothstep(tCmd,0,.055)*(1-smoothstep(tCmd,.08,.38))
          const flick=smoothstep(tCmd,.03,.11)*(1-smoothstep(tCmd,.14,.42))
          const activeSide=side==='L'?(f.panels?.L||0):(f.panels?.R||0)
          const passiveSide=side==='L'?(f.passive?.L||0):(f.passive?.R||0)
          const pwSide=activeSide>0.001?0:smoothstep(passiveSide,0,0.92)
          const armScale=1-0.65*pwSide
          n['Upper arm.'+side]?.rotateX(-.34*push*armScale)
          n['Upper arm.'+side]?.rotateZ(sign*.14*flick*armScale)
          n['Elbow.'+side]?.rotateX(.26*push*armScale)
          n['Wrist.'+side]?.rotateX(-.28*flick)
          n['Wrist.'+side]?.rotateY(-sign*.36*flick)
          if(pwSide>0.001)alignForearmShieldRoll(side,pwSide,ensureBodyWorld,false)
        }
      }
      ensureBodyWorld()
      // Compute non-Swarm 4+4 DRAGOON formations in upright symmetric chassis space (body.parent = rig.mesh)
      // so Studio weapon poses with torso X-shift/Y-yaw (Aurora, Railgun, Rifle) never skew Left vs Right pods.
      const haloFrame=body.parent||body
      const haloOffY=body.parent?body.position.y:0
      const haloOffZ=body.parent?body.position.z:0
      if(body.parent)haloFrame.getWorldQuaternion(_haloQ)
      else _haloQ.copy(_bodyQ)
      for(const {b,row,side} of plumes){
        const podIdx=row+(side===1?0:4)
        if(hasSwarm){
          const livePod=_ownerPods[podIdx]
          if(!livePod||livePod.hp<=0){
            b.scale.setScalar(0.0001)
            wolState.podJets[podIdx]=0
            continue
          }
          const podPhase=livePod.phase??1
          const inFlightTransit=podPhase===0||podPhase===2
          const jetLvl=inFlightTransit?1.0:.86
          wolState.podJets[podIdx]=jetLvl
          if(jetLvl>maxJet)maxJet=jetLvl
          _pos.set(livePod.x||0,livePod.y||0,livePod.z||0)
          const tgt=livePod.target>=0?rigCombatStateRef?.players?.[livePod.target]:null
          const vx=livePod.vx||0,vy=livePod.vy||0,vz=livePod.vz||0
          if(inFlightTransit&&(vx*vx+vy*vy+vz*vz)>0.25){
            // Phase 0 (LAUNCH_TRANSIT) & Phase 2 (RECALL_TRANSIT): point nose cleanly along flight velocity.
            _aimDir.set(vx,vy,vz)
          }else if(podPhase===2&&ownerPilot){
            _aimDir.set((ownerPilot.x||0)-(livePod.x||0),(ownerPilot.y||0)+1.8-(livePod.y||0),(ownerPilot.z||0)-(livePod.z||0))
          }else if(tgt){
            _aimDir.set((tgt.x||0)-(livePod.x||0),(tgt.y||0)+1.6-(livePod.y||0),(tgt.z||0)-(livePod.z||0))
          }else{
            _aimDir.set(0,0,1).applyQuaternion(_bodyQ)
          }
          if(_aimDir.lengthSq()>1e-6)_aimDir.normalize()
          else _aimDir.set(0,0,1)
          if(b.parent){
            _inv.copy(b.parent.matrixWorld).invert()
            _pos.applyMatrix4(_inv)
            b.parent.getWorldQuaternion(_parentQ)
          }else _parentQ.identity()
          _targetQ.setFromUnitVectors(_upAxis,_aimDir).premultiply(_parentQ.invert())
          b.position.copy(_pos)
          b.quaternion.copy(_targetQ)
          b.scale.copy(book.salvo[b.name][2])
          continue
        }
        if(podDeploy<=.001)continue
        // Per-pod staggered launch along the real Blender gold rail (+Y on Fan{i}), then swept arc to halo.
        const delay=row*.032+(side===-1?.016:0)
        const podU=MathUtils.clamp((podDeploy-delay)/(1-delay),0,1)
        const slide=smoothstep(podU,0,.44)
        const arcU=smoothstep(podU,.32,1)
        _dockPos.copy(b.position)
        _dockQ.copy(b.quaternion)
        const curlK=side*(row%2===0?1:-1)
        _railPos.copy(_dockPos)
        _railPos.y+=3.9*slide
        _railPos.x+=curlK*.14*slide*slide
        _railPos.z-=.32*slide*slide
        let hx,hy,hz,bankAngle
        if(f.id==='wings'){
          const a=dragoonHaloAbove[row],s=dragoonHaloSide[row]
          hx=a[0]+(s[0]-a[0])*modeBlend
          hy=a[1]+(s[1]-a[1])*modeBlend
          hz=a[2]+(s[2]-a[2])*modeBlend
          bankAngle=(.18-row*.08)*(1-modeBlend)+(.85+row*.14)*modeBlend
        }else{
          const w=dragoonHaloWol[row]
          hx=w[0];hy=w[1];hz=w[2]
          bankAngle=.26-row*.12
        }
        const bob=reduced?0:Math.sin(clock*2.2+row*1.15)*.14
        const fireDelay=.035*row
        const podKick=firingHalo&&!reduced
          ?smoothstep(act.elapsed-fireDelay,0,.035)*(1-smoothstep(act.elapsed-fireDelay,.035,.26))
          :0
        _haloPos.set(side*(hx+Math.sin(arcU*Math.PI)*1.05),hy+haloOffY+bob,hz+haloOffZ-.58*podKick-(1-arcU)*.75).applyMatrix4(haloFrame.matrixWorld)
        if(b.parent){
          _inv.copy(b.parent.matrixWorld).invert()
          _haloPos.applyMatrix4(_inv)
          b.parent.getWorldQuaternion(_parentQ)
        }else{
          _parentQ.identity()
        }
        // Orient every pod's firing tip (+Y) straight forward along symmetric chassis +Z with radial bank.
        _bankQ.setFromAxisAngle(_zAxis,side*bankAngle)
        _targetQ.copy(_haloQ).multiply(_bankQ).multiply(_forwardX).premultiply(_parentQ.invert())
        b.position.lerpVectors(_railPos,_haloPos,arcU)
        b.quaternion.slerpQuaternions(_dockQ,_targetQ,smoothstep(podU,.28,.96))
        b.scale.lerp(book.salvo[b.name][2],podU)
        // Thruster exhaust power: blazing during rail-eject/retract transit & mode morph, gentle idle hover in halo.
        const inTransit=podU>.015&&podU<.985
        const transitBoost=inTransit?Math.sin(podU*Math.PI)*.65+smoothstep(podU,.02,.16)*(1-smoothstep(podU,.78,.99))*.42:0
        const hoverIdle=podU>.02?.26*smoothstep(podU,.02,.25):0
        const morphBoost=modeMorphing&&!reduced?.48:0
        const fireBoost=firingHalo?.55*podKick:0
        const jet=Math.min(1,hoverIdle+transitBoost+morphBoost+fireBoost)
        wolState.podJets[podIdx]=jet
        if(jet>maxJet)maxJet=jet
      }
    }
    wolState.podDeploy=podDeploy
    wolState.veilDeploy=veilDeploy
    wolState.transition=haloGoal>podDeploy+.01?1:haloGoal<podDeploy-.01?-1:0
    wolState.jetPower=maxJet
    wolState.auxPower=(podDeploy>.02&&podDeploy<.96)?Math.sin(podDeploy*Math.PI):0
    wolState.shock=shock
    wolState.veilRoot=veilRoot
    f.wol=wolState
    weldLinkedRifle(f,ensureBodyWorld)
  }

  function reset(){
    prior=''
    lead='R'
    podDeploy=0
    veilDeploy=0
    modeBlend=0
    podInitialized=false
    wolState.podDeploy=wolState.veilDeploy=wolState.transition=wolState.jetPower=wolState.auxPower=wolState.shock=wolState.veilRoot=0
    wolState.podJets.fill(0)
    wolState.podVeils.fill(0)
  }
  return {paint,reset,weldLinkedRifle}
}
