import { plumeClearance } from './locomotion-plumes.mjs'
import { Vector3, MathUtils } from 'three'
import { sightJoints } from './aim-joints.mjs'
import { armor } from './aim-contact.mjs'

const point=()=>new Vector3()
const weapons=new Set(['shot','burst','missile'])

// Retain the same contact as the renderer while the emitting arm recoils.
// The server already picked its hit. This layer cannot change that decision.
export function aimRegistered(fleet){
  const clearPlumes=plumeClearance()
  const actor=sightJoints(),store=new WeakMap()
  const body=point(),focus=point(),record={body}

  function targetsFor(memo,p,cue,state,events){
    const {targets,points}=memo
    if(!cue||cue.elapsed<0||cue.weapon!==memo.weapon)targets.length=0
    memo.weapon=cue?.weapon
    if(!cue)return
    let hits=0
    for(const event of events){
      if(event.id!==p.id||!weapons.has(event.type)||event.weapon!==cue.weapon||hits>=8)continue
      if(event.preview){targets.length=0;continue}
      if(!hits||event.type==='shot'){targets.length=0;hits=0}
      const to=points[hits++].copy(event)
      targets.push(to)
      if(!(event.target>=0))continue
      record.to=to
      record.target=event.target
      record.blocked=events.some(e=>e.type==='hit'&&e.blocked&&e.id===p.id&&e.target===event.target)
      armor(record,state.players[event.target],fleet.anchor)
    }
  }

  return function register(me,state,events,dt,quiet){
    let contacts
    for(const p of state.players){
      if(!p?.hp)continue
      const pilot=fleet.pilot(p.id)
      if(!pilot?.root.visible||!pilot.byName['ZGMF-X20A'])continue
      if(p.id!==me.id&&!pilot.mesh.visible)continue
      const {cue,gear}=pilot.mesh.userData
      if(!gear)continue
      let memo=store.get(pilot)
      if(!memo){
        memo={targets:[],points:Array.from({length:8},point),ready:0}
        store.set(pilot,memo)
      }
      body.set(p.x,p.y+1.6,p.z)
      const target=state.players[p.target]
      if(target?.hp)focus.set(target.x,target.y+1.6,target.z)
      else{
        const h=Math.cos(p.pitch)*54
        focus.set(p.x+Math.sin(p.yaw)*h,p.y+1.6+Math.sin(p.pitch)*54,p.z-Math.cos(p.yaw)*h)
      }
      targetsFor(memo,p,cue,state,events)
      if(p.id===me.id)contacts=memo.targets
      const steady=gear.phase==='ready'||gear.phase==='attack'||gear.phase==='guard'
      memo.ready=MathUtils.damp(memo.ready,Number(steady),23,dt)
      // Aurora aims the detached pivots. Corona first turns the torso.
      const orbit=cue?.clip==='Aurora'
      if(orbit)clearPlumes(pilot,p,state,dt)
      actor.pose(pilot,memo.targets,focus,quiet,memo.ready)
      if(!orbit)clearPlumes(pilot,p,state,dt)
    }
    return contacts
  }
}
