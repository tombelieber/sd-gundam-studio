import * as T from 'three'
import { transferGrip } from './weapon-blend-steps.mjs'
import { weaponBlend } from './weapon-blend.mjs'
import { driver } from './studio-driver.mjs'
import { sets } from '../pilot/control.mjs'
import { applyMotion, capture, record, restore, blend } from './articulation.mjs'
import { gestures } from './gesture.mjs'
import { applyEmotePose, emoteDuration, emoteWeightCurve } from './emote-poses.mjs'
import { createCartridgePlayer, isCartridgeRig, resolveCartridgeSlug } from './cartridge-player.mjs'

const {smoothstep,clamp,damp}=T.MathUtils
const slots=['','blades','twin','wings','burst','linked','wings','waist','core','right','left']
const hand=/^(Shoulder|Upper arm|Wrist|Finger|Elbow|Guard|Set|Slide|Halo|Clasp)/
const fans=/^(Fan|Dorsal|Leaf|Plume|Crest|Veil)/
const legs=/^(Thigh|Knee|Ankle|Rear flap|Skirt)/
const props=/^(Trim|Bloom|Petal|Halo|Cameo|Set|Slide|Clasp|Extension|Plume|Veil)/
const gunArm=/^(Shoulder|Upper arm|Elbow|Wrist|Finger|Set|Slide|Muzzle|Blade|Saber)/
const disabled=.0001
const moveTo=(value,goal,step)=>value+clamp(goal-value,-step,step)

// Studio gestures use their original hierarchy, hand layer and release points.
// The local view never drives physics or turns the server's aim direction.
export function sortiePose(rig,asset){
  const {bones,byName:n,pose,guard}=rig
  const {motion}=asset
  const body=n['ZGMF-X20A']||n.Kite||n.Breaker
  const native=!!n['ZGMF-X20A']
  const cartridgePlayer=(!native&&isCartridgeRig(n,asset))?createCartridgePlayer(rig,asset,asset?.spec||null):null
  if(cartridgePlayer){
    return {
      animate:(p,dt,t,menu,run,tilt,walk,spin,air,reduced)=>cartridgePlayer.animate(p,dt,t,menu,run,tilt,walk,spin,air,reduced),
      event:(e,p,players,reduced)=>cartridgePlayer.event(e,p,players,reduced),
      tick:(p,dt)=>cartridgePlayer.tick(p,dt),
      cartridgePlayer
    }
  }
  const cached=name=>Object.fromEntries(bones.map((b,i)=>{
    const a=(asset.poses[name]||asset.poses.rest)[i]
    return [b.name,[a.p,a.q,a.s]]
  }))
  const carry=cached('rest'),aim=cached('aim'),cruise=cached('fly')
  const studio=native?driver(rig,asset):null
  const combat=studio?weaponBlend(rig,asset,studio):null
  const moving=bones.filter(b=>legs.test(b.name))
  const vanes=bones.filter(b=>fans.test(b.name))
  const counterArms=native?null:['R','L'].map(side=>bones.filter(b=>gunArm.test(b.name)&&b.name.endsWith('.'+side)))
  const saved=capture(bones),last=capture(bones)
  const action=gestures(native)
  const panels={L:0,R:0}
  const passivePanels={L:0,R:0}
  let active,travel=1,transition=0,was='',mounted=false,glide=0
  let emoteId=null,emoteClock=0,lastEmoteKey='',emoteDismissed=''
  function sample(clip,time){
    for(let i=0;i<bones.length;i++)pose(i,'rest')
    return applyMotion(motion,bones,clip,time)
  }

  function resolveEmote(p,act,f,scene,dt,menu){
    const raw=typeof p?.emote==='string'&&p.emote?p.emote:null
    if(!raw){
      emoteId=null;emoteClock=0;lastEmoteKey='';emoteDismissed=''
      return 0
    }
    const key=raw+':'+(Number.isFinite(p.emoteUntil)?Math.round(p.emoteUntil):0)
    const blocked=menu||scene.spawn>=0||!!act||f.guarding||f.shield>0||p.hp===0
    if(blocked){
      emoteId=null;emoteClock=0;emoteDismissed=key
      return 0
    }
    if(emoteDismissed===key&&!Number.isFinite(p.emoteElapsed))return 0
    emoteDismissed=''
    const duration=emoteDuration(raw)
    if(Number.isFinite(p.emoteElapsed)){
      emoteClock=Math.max(0,p.emoteElapsed)
      lastEmoteKey=key
    }else if(key!==lastEmoteKey){
      emoteClock=0
      lastEmoteKey=key
    }else{
      emoteClock+=Math.max(0,dt||0)
    }
    if(emoteClock>=duration){
      emoteId=null
      return 0
    }
    emoteId=raw
    return emoteWeightCurve(emoteClock,duration)
  }

  function gear(p,act,dt,menu){
    const weaponId=act?.weapon||p.weapon
    // Vanguard Barrier (role=1) and Medic Heal (role=2) must NOT map weapon 3 to 'wings'
    // or deploy 8 attack DRAGOON pods.
    const next=weaponId===3&&p.role===1?'core':weaponId===3&&p.role===2?'twin':(slots[weaponId]||'twin')
    if(!active||menu||act){active=next;travel=1}
    // A lingering shield fade cannot swallow the first authorized shot.
    const guarding=p.guard||(!act&&p.shield?3:0)
    const passiveMask=menu?0:(p.passiveShield||0)
    if(act&&!guarding)panels.L=panels.R=0
    // A counter can follow a two-panel guard on the same simulation tick.
    if(act?.weapon===9&&guarding===1)panels.R=0
    if(act?.weapon===10&&guarding===2)panels.L=0
    const lift=dt/.134
    panels.L=moveTo(panels.L,guarding&1?1:0,lift)
    panels.R=moveTo(panels.R,guarding&2?1:0,lift)
    const passiveLift=dt/.14
    passivePanels.L=moveTo(passivePanels.L,passiveMask&1?1:0,passiveLift)
    passivePanels.R=moveTo(passivePanels.R,passiveMask&2?1:0,passiveLift)
    if(!guarding){
      const retract=p.stow||active!==next
      const duration=sets[active].draw*(native?.54:.28)
      travel=moveTo(travel,retract?0:1,dt/Math.max(.09,duration))
      if(!travel&&active!==next)active=next
    }
    const data=sets[active]
    const draw=studio&&data.pair?transferGrip(travel,active==='linked'):travel
    const shield=Math.max(panels.L,panels.R)
    const arrivalTime=data.pair&&(draw<1||active==='linked')?
      4.10+clamp((draw-.24)/.76,0,1)*(active==='linked'?1.96:.77):undefined
    const f={id:active,guarding:!!guarding,cover:['','L','R','both'][guarding],panels,passive:passivePanels,passiveMask,shield,draw,mobilityMode:Boolean(p?.mobilityMode),pilotId:p?.id,phase:act?'attack':'ready',clip:act?.clip??data.clip,t:act?.time??data.ready,emote:null,emoteElapsed:0,emoting:0}
    if(guarding||shield>0){
      f.phase='guard';f.clip='Aegis';f.t=.74+.64*shield;f.arrivalTime=arrivalTime
      if(act&&(act.weapon===9||act.weapon===10)&&(studio||(!p.stow&&guarding===act.weapon-8)))f.counter=act.time
    }else if(!draw||draw<1){
      f.phase=!draw?'stowed':(active!==next||p.stow)?'stow':'draw'
      if(data.pair){f.clip='Arrival';f.t=arrivalTime}
      else if(!draw){f.clip='Float';f.t=0}
      else f.t*=draw
    }
    return f
  }

  function attachments(f){
    for(const side of ['L','R']){
      const key='.'+side
      if(!n.Kite&&!n.Breaker&&!sets[f.id].pair)n['Set'+key]?.scale.setScalar(disabled)
      if(f.id==='blades'&&f.phase!=='guard'&&f.draw>0){
        const k=smoothstep(f.draw,.28,.67)
        n['Petal'+key]?.scale.setScalar(Math.max(disabled,k))
        n['Trim'+key]?.scale.setScalar(Math.max(disabled,1-k))
        // The selected blades remain hot between strikes. Keep the socket
        // frame authored by Rose while the other hand finishes its cut.
        if(n['Bloom'+key]&&f.phase!=='attack')n['Bloom'+key].scale.y=Math.max(.0001,smoothstep(f.draw,.52,.89))
      }
    }
  }

  function poseFrame(p,f,act,scene,t,menu,reduced){
    const manual=f.phase==='guard'||f.phase==='stowed'||f.phase==='draw'||f.phase==='stow'
    if(menu){
      sample('Float',t%4)
      for(const b of bones){
        if(fans.test(b.name))restore(b,aim[b.name])
        else if(hand.test(b.name)){
          restore(b,carry[b.name])
          blend(b,aim[b.name],b.name.endsWith('.L')?.16:.61)
        }
      }
      body?.rotateY(-.12)
      return 'menu'
    }
    if(scene.spawn>=0&&!act&&!p.guard&&!p.stow){
      sample('Unfurl',1.16+scene.spawn*4.5)
      return 'launch'
    }
    if(studio&&act?.key!=='rescue'){
      // The release tick is authoritative. A close-range or delayed shot
      // may arrive before a full draw can play, so settle the grip now.
      if(f.phase==='stowed'&&f.clip==='Float')f.t=t%4
      combat.paint(f,act,reduced)
      return f.phase+f.id
    }
    if(act?.key==='rescue'&&!motion?.Rescue)sample('Aurora',.68+act.progress*4.45)
    else if(counterArms&&f.counter!==undefined&&motion?.Crosslight){
      // Keep the protected side and torso on Aegis. Crosslight controls
      // only the free arm and blends back during its authored recovery.
      const arm=counterArms[act.weapon-9]
      sample('Crosslight',f.counter)
      record(arm,saved)
      sample('Aegis',f.t+scene.pulse*.164)
      for(const b of arm)blend(b,saved[b.name],act.weight)
    }else if(f.arrivalTime!==undefined&&manual)sample('Arrival',f.arrivalTime)
    else if(f.phase==='guard')sample('Aegis',f.t+scene.pulse*.164)
    else if(f.phase==='ready'&&f.id==='blades')sample('Rose',3.31)
    else if(f.phase==='ready'&&f.id==='linked')sample('Arrival',6.06)
    else if(f.phase==='ready'&&!sets[f.id].pair)sample('Float',t%4)
    else sample(f.clip,f.t)
    if(act?.key==='finish')body?.rotateY(Math.sin(act.progress*Math.PI)*.85)
    if(!act||manual||['core','waist','linked'].includes(f.id)){
      for(const b of vanes){
        restore(b,aim[b.name])
        if(f.shield)blend(b,carry[b.name],smoothstep(f.shield,0,.86))
      }
    }
    attachments(f)
    return f.phase+f.id
  }
  function animate(p,dt,t,menu,run,tilt,walk,spin,air,reduced){
    const scene=action.sample(p)
    const {act,hit,impact,side,pulse}=scene
    rig.mesh.userData.cue=act
    const f=gear(p,act,dt,menu)
    if(studio)Object.assign(f,{clock:t,x:0,y:0,z:0,dx:0,dy:0,air:0,stride:walk,dt,release:act?.elapsed===0,commit:act?.commit||0})
    rig.mesh.userData.gear=f
    const token=poseFrame(p,f,act,scene,t,menu,reduced)
    if(token!==was){
      transition=was&&(!studio||token==='launch'||was==='launch')&&(!act||act.elapsed<0)?1:0
      if(transition)recordPrior()
      was=token
    }
    if(!studio&&act?.clip==='Crosslight'&&act.elapsed===0&&(f.phase==='attack'||f.counter!==undefined)){
      f.release=true
      transition=0
    }
    glide=damp(glide,tilt*(act?.23:1),13,dt)
    const free=!act||act.clip==='Crosslight'||f.phase==='guard'
    if(free&&!menu&&scene.spawn<0){
      if(glide>.001&&motion?.Comet){
        record(bones,saved)
        sample('Comet',1.55+.53*Math.sin(t*1.38+p.id))
        for(const b of bones){
          const k=legs.test(b.name)||fans.test(b.name)?glide:0
          blend(b,saved[b.name],1-k)
        }
      }
      const bob=Math.sin(walk)
      for(const b of moving){
        const s=b.name.endsWith('.L')?1:-1
        if(b.name.startsWith('Thigh'))b.rotateX(-bob*run*s*.56+.085*air)
        if(b.name.startsWith('Knee'))b.rotateX(.54*run*Math.max(0,s*Math.cos(walk)))
        if(b.name.startsWith('Ankle'))b.rotateX(.2*bob*s*run)
      }
      if(!studio&&!f.shield&&!f.guarding)for(const side of ['L','R']){
        const arm=n['Upper arm.'+side]
        if(arm&&f.id!=='linked'&&!p.stow)arm.rotateX(-.30*p.pitch+.16*glide+.16*bob*run*(side==='L'?1:-1))
      }
      if(body)body.rotateX(.19*glide)
    }
    if(transition){
      transition=Math.max(0,transition-dt/(act?.064:.145))
      const k=smoothstep(transition,0,1)
      for(const b of bones)if(!props.test(b.name))blend(b,prior[b.name],k)
    }
    if(n.Helmet&&!menu){
      n.Helmet.rotateX(-.25*glide-.55*p.pitch)
      n.Helmet.rotateY(-spin*.48)
    }
    if(body&&!reduced&&impact&&!f.release){
      body.rotateX(-impact*.39)
      body.rotateZ(impact*side*.26)
      if(f.id!=='linked'||side>0)n['Upper arm.'+(side>0?'L':'R')]?.rotateX(-impact*.39)
      n.Helmet?.rotateX(-impact*.23)
    }
    const emoteWeight=resolveEmote(p,act,f,scene,dt,menu)
    const emoteActive=emoteWeight>.001&&!!emoteId
    const ultPct=Number.isFinite(p?.emoteExtra?.ultPct)?p.emoteExtra.ultPct:(Number.isFinite(p?.sp)?p.sp:0)
    f.emote=emoteActive?emoteId:null
    f.emoteElapsed=emoteActive?emoteClock:0
    f.emoting=emoteActive?emoteWeight:0
    f.emoteOpts=emoteActive?{hideProps:true,ultPct,onGround:false,reduced}:null
    if(emoteActive)applyEmotePose(n,emoteId,emoteClock,emoteWeight,f.emoteOpts)
    const shieldLevel=Math.max(f.shield,passivePanels.L,passivePanels.R)
    if(!emoteActive)combat?.weldLinkedRifle?.(f)
    guard?.(pulse,t,!menu&&shieldLevel>.001)
    record(bones,last)
    mounted=true
    return {hit,pulse:Math.max(pulse,shieldLevel*.26),glow:act?.weight||0}
  }
  const prior=capture(bones)
  function recordPrior(){
    if(!mounted)return
    for(const b of bones){
      const a=prior[b.name],z=last[b.name]
      a[0].copy(z[0]);a[1].copy(z[1]);a[2].copy(z[2])
    }
  }
  function event(e,p,players,reduced){
    if(e.type==='spawn'&&e.id===p.id)combat?.reset()
    action.event(e,p,players,reduced)
  }
  return {animate,event,tick:action.tick}
}
