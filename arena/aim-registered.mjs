import { plumeClearance } from './locomotion-plumes.mjs'
import { Vector3, MathUtils } from 'three'
import { sightJoints } from './aim-joints.mjs'
import { recovery } from './aim-recovery.mjs'
import { armor } from './aim-contact.mjs'
import { isUnitRigReady } from './unit-rig-adapter.mjs'

const point=()=>new Vector3()
const weapons=new Set(['shot','burst','missile'])

// Retain the same contact as the renderer while the emitting arm recoils.
// The server already picked its hit. This layer cannot change that decision.
export function aimRegistered(fleet){
  const clearPlumes=plumeClearance()
  const correct=recovery(),actor=sightJoints(),store=new WeakMap()
  const body=point(),focus=point(),record={body}

  function targetsFor(memo,p,cue,state,events,dt){
    const {targets,points}=memo
    if(!cue||cue.elapsed<0||cue.weapon!==memo.weapon)targets.length=0
    memo.weapon=cue?.weapon
    if(!cue)return
    let hits=0
    for(const event of events){
      if(event.id!==p.id||!weapons.has(event.type)||event.weapon!==cue.weapon||hits>=8)continue
      if(event.preview)continue
      if(!hits||event.type==='shot'){targets.length=0;hits=0}
      const to=points[hits++].copy(event)
      targets.push(to)
      if(!(event.target>=0))continue
      record.to=to
      record.target=event.target
      record.blocked=events.some(e=>e.type==='hit'&&e.blocked&&e.id===p.id&&e.target===event.target)
      armor(record,state.players[event.target],fleet.anchor)
    }
    if(!targets.length)return
    const speed=Math.hypot(p.vx||0,p.vy||0,p.vz||0)
    if(hits){
      memo.age=0
      memo.speed=speed
      return
    }
    // Hit-stop freezes the clip while the pilot keeps moving. Once the
    // pilot has passed a point, braking must not bring that old point back.
    memo.age+=dt
    memo.speed=Math.max(memo.speed,speed)
    if(memo.speed<=.5)return
    const distance=focus.distanceTo(body)
    if(distance>1e-5&&distance<10)focus.sub(body).setLength(10).add(body)
    for(let i=0;i<targets.length;i++){
      targets[i]=correct(memo.follow[i],body,focus,points[i],memo.age,memo.speed)
    }
  }

  return function register(me,state,events,dt,quiet){
    let contacts
    for(const p of state.players){
      if(!p?.hp)continue
      const pilot=fleet.pilot(p.id)
      if(!pilot?.root?.visible||pilot.poseFrozen||!isUnitRigReady(pilot.byName))continue
      if(p.id!==me.id&&!pilot.mesh?.visible)continue
      const {cue,gear}=pilot.mesh?.userData||{}
      if(!gear)continue
      if(p.id!==me.id&&p.id!==me.target&&!cue&&me){
        const dx=p.x-me.x,dy=p.y-me.y,dz=p.z-me.z
        if(dx*dx+dy*dy+dz*dz>42*42)continue
      }
      let memo=store.get(pilot)
      if(!memo){
        memo={targets:[],points:Array.from({length:8},point),follow:Array.from({length:8},point),
          age:0,speed:0,ready:0}
        store.set(pilot,memo)
      }
      body.set(p.x,p.y+1.6,p.z)
      const target=state.players[p.target]
      if(target?.hp)focus.set(target.x,target.y+1.6,target.z)
      else{
        const h=Math.cos(p.pitch)*54
        focus.set(p.x+Math.sin(p.yaw)*h,p.y+1.6+Math.sin(p.pitch)*54,p.z-Math.cos(p.yaw)*h)
      }
      targetsFor(memo,p,cue,state,events,dt)
      if(p.id===me.id)contacts=memo.targets
      const steady=gear.phase==='ready'||gear.phase==='attack'||gear.phase==='guard'
      memo.ready=MathUtils.damp(memo.ready,Number(steady),23,dt)
      // Aurora aims the detached pivots. Corona first turns the torso.
      const orbit=cue?.clip==='Aurora'
      if(orbit)clearPlumes(pilot,p,state,dt)
      actor.pose(pilot,memo.targets,focus,quiet,memo.ready,dt)
      if(!orbit)clearPlumes(pilot,p,state,dt)
    }
    return contacts
  }
}
