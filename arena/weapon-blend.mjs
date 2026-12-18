import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three'
import { capture, restore, blend, record } from './articulation.mjs'
import { contactTime } from './gesture.mjs'
import { armTravel, gripWeight } from './weapon-blend-steps.mjs'

const {smoothstep}=MathUtils
const sides=['L','R']
// Iconic Strike Freedom swept-forward DRAGOON chevron halo in ZGMF-X20A body space:
// clearly ahead of & framing the blazing Wings of Light so all 8 pods read cleanly in 3P & align with 1P.
const dragoonHalo=[[3.15,4.65,1.85],[5.35,3.55,2.35],[6.35,2.05,2.65],[5.45,.65,2.25]]
const rifle=id=>id==='twin'||id==='right'||id==='left'
const arm=/^(Upper arm|Shoulder|Elbow|Wrist|Guard|Finger)/
const frameCache=new WeakMap()
const fade={guard:.15,ready:.225,draw:.095,stow:.122,stowed:.122}

// Cache local transforms only. Crosslight's two hands have different camera
// beats, so sample each grip at its own release. No duplicate actors or meshes.
function library(rig,asset,studio) {
  let book=frameCache.get(asset)
  if(book)return book
  const frame={x:0,y:0,z:0,dx:0,dy:0,air:0,stride:0,clock:0,phase:'attack',
    panels:{L:0,R:0},shield:0,draw:1}
  function at(id,clip,t) {
    studio.paint({...frame,id,clip,t},.2)
    return capture(rig.bones)
  }
  book={
    R:at('twin','Crosslight',contactTime('rifleR')),
    L:at('twin','Crosslight',contactTime('rifleL')),
    carry:at('twin','Crosslight',0),
    cut:at('blades','Rose',.815),
    salvo:at('wings','Aurora',contactTime('salvo'))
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
  const veils=bones.filter(b=>/^Veil[0-3]\./.test(b.name))
  const _inv=new Matrix4(),_pos=new Vector3()
  const _bodyQ=new Quaternion(),_parentQ=new Quaternion(),_targetQ=new Quaternion(),_bankQ=new Quaternion()
  const _forwardX=new Quaternion().setFromAxisAngle(new Vector3(1,0,0),Math.PI/2)
  const _zAxis=new Vector3(0,0,1)
  const {mix,stage}=armTravel(n)
  const initial=capture(bones),last=capture(bones)
  let prior='',lead='R',since=0,length=0,advance=0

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
    const guard=f.phase==='guard'&&f.cover==='both'&&f.draw===1
    if(rifle(f.id)&&(guard||f.phase==='stowed')){
      for(const side of sides){
        if(f.id==='left'&&side==='R'||f.id==='right'&&side==='L')continue
        stage(side,book[side],guard,guard?.52*f.shield:.56)
      }
      return ''
    }
    const counter=f.phase==='guard'&&(f.cover==='L'||f.cover==='R')
    if(f.draw===1&&(rifle(f.id)||counter))return raise(f,act,reduced)
    return ''
  }

  // Own the transition clock here. Let the Studio driver resolve a settled
  // pose, including its original attachment transfer, on every sampled beat.
  function paint(f,act,reduced) {
    const shot=f.phase==='attack'||f.counter!==undefined
    const prime=shot&&act.elapsed<0
    studio.paint(prime?{...f,t:act.contact}:f,.2)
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
    if(!reduced&&shot&&f.id==='linked'&&act.elapsed>0){
      const kick=smoothstep(act.elapsed,0,.043)*(1-smoothstep(act.elapsed,.043,.219))
      n['ZGMF-X20A'].rotateX(-.084*kick)
      n.Helmet.rotateX(.056*kick)
    }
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
    const haloReady=(f.id==='wings'||f.id==='burst')&&!f.guarding&&f.draw>.25&&n['ZGMF-X20A']
    if(haloReady){
      // Keep DRAGOON pods & Wings of Light continuously deployed from ready through fire
      // (no intermediate retract/re-launch animation when firing from ready stance).
      const deploy=smoothstep(f.draw,.25,.92)
      const body=n['ZGMF-X20A']
      const clock=f.clock||0
      const firingHalo=shot&&act&&act.elapsed>=0&&(act.weapon===6||act.weapon===3||act.weapon===4)
      // Wings of Light (Voiture Lumiere) automatically ignite whenever DRAGOON pods are detached.
      for(const v of veils)v.scale.lerp(book.salvo[v.name][2],deploy)
      // Sigma-style staggered telekinetic command gesture on DRAGOON fire in 3rd person.
      if(!reduced&&f.id==='wings'&&firingHalo&&act.weapon!==4){
        for(const side of sides){
          const sign=side==='R'?-1:1
          const tCmd=Math.max(0,act.elapsed-(side==='R'?0:.055))
          const push=smoothstep(tCmd,0,.055)*(1-smoothstep(tCmd,.08,.38))
          const flick=smoothstep(tCmd,.03,.11)*(1-smoothstep(tCmd,.14,.42))
          n['Upper arm.'+side]?.rotateX(-.34*push)
          n['Upper arm.'+side]?.rotateZ(sign*.14*flick)
          n['Elbow.'+side]?.rotateX(.26*push)
          n['Wrist.'+side]?.rotateX(-.28*flick)
          n['Wrist.'+side]?.rotateY(-sign*.36*flick)
        }
      }
      body.updateMatrixWorld(true)
      body.getWorldQuaternion(_bodyQ)
      for(const {b,row,side} of plumes){
        const [hx,hy,hz]=dragoonHalo[row]
        const bob=reduced?0:Math.sin(clock*2.2+row*1.15+side)*.14
        const delay=.035*row
        const podKick=firingHalo&&!reduced
          ?smoothstep(act.elapsed-delay,0,.035)*(1-smoothstep(act.elapsed-delay,.035,.26))
          :0
        _pos.set(side*hx,hy+bob,hz-.58*podKick).applyMatrix4(body.matrixWorld)
        if(b.parent){
          _inv.copy(b.parent.matrixWorld).invert()
          _pos.applyMatrix4(_inv)
          b.parent.getWorldQuaternion(_parentQ)
        }else{
          _parentQ.identity()
        }
        // Orient every pod's firing tip (+Y) straight forward along body +Z with aerodynamic radial bank.
        _bankQ.setFromAxisAngle(_zAxis,side*(.26-row*.12))
        _targetQ.copy(_bodyQ).multiply(_bankQ).multiply(_forwardX).premultiply(_parentQ.invert())
        b.position.lerp(_pos,deploy)
        b.quaternion.slerp(_targetQ,deploy)
        b.scale.lerp(book.salvo[b.name][2],deploy)
      }
      body.updateMatrixWorld(true)
    }
    record(bones,last)
  }

  function reset(){
    prior=''
    lead='R'
  }
  return {paint,reset}
}
