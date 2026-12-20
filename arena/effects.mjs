import { armor } from './aim-contact.mjs'
import { arsenal } from './arsenal.mjs'
import { center, impact, traceSniper } from './sim-aim.mjs'
import { SNIPER_BEAM_LIFE, SNIPER_SCOPED_RANGE, SNIPER_WEAPON } from './sniper-scope.mjs'
import { floorAt,obstruction } from './map.mjs'
import { brush } from './fx-brush.mjs'
import { V, shapes } from './fx-shapes.mjs'
import { actions, lifespan } from './fx-actions.mjs'
import { flight } from './fx-flight.mjs'
import { gear } from './fx-gear.mjs'
import { impacts, surface } from './fx-impacts.mjs'
import { matter } from './fx-matter.mjs'
import { launch, weapons } from './fx-weapons.mjs'

function record() {
  return {
    type:'',age:0,life:0,id:0,target:-1,seed:0,combo:1,amount:0,enemy:false,local:false,self:false,
    weapon:2,hand:0,guard:0,first:0,limit:0,rank:0,division:1,blocked:false,scoped:false,
    surface:false,markLimit:2,ground:0,arrived:false,ports:Array.from({length:13},V),
    to:V(),body:V(),right:V(),forward:V(),normal:V(),
  }
}

const defaults={shot:2,slash:1,missile:3,burst:4}
function emitter(type){return type==='shot'||type==='missile'||type==='burst'}

export function effects(scene,getAnchor,optics) {
  const art=shapes(brush(scene))
  const debris=matter(scene)
  const strike=impacts({...art,...debris})
  const movement=flight(scene,art,getAnchor)
  const equipment=gear(art,getAnchor)
  const paint={...actions(art),...weapons(art,getAnchor),guard:equipment.guard}
  const MAX_SEATS=100
  const pool=Array.from({length:160},record)
  const left=new Uint8Array(MAX_SEATS)
  const counts=new Uint16Array(MAX_SEATS*2),assigned=new Uint16Array(MAX_SEATS*2)
  let serial=0,cursor=0

  function receive(event,state,me,events) {
    const {type,id,target=-1}=event
    const p=state.players[id]
    if(!Object.hasOwn(lifespan,type)||!p)return
    const e=pool[cursor]
    cursor=(cursor+1)%pool.length
    e.type=type
    e.preview=!!event.preview&&id===me.id
    e.confirmation=!!event.confirmation&&id===me.id
    e.seq=event.seq
    e.life=lifespan[type]
    e.age=.012
    e.id=id
    e.target=target
    e.amount=event.amount??0
    e.combo=event.combo??1
    e.seed=(++serial*59)%8192
    e.enemy=p.team!==me.team
    e.self=id===me.id
    e.local=e.self||target===me.id
    e.weapon=event.weapon||defaults[type]||p.weapon||2
    e.hand=event.hand||0
    e.guard=event.guard||p.guard||0
    e.rank=0
    e.division=1
    e.surface=false
    e.previewHit=false
    e.arrived=false
    e.blocked=!!event.blocked
    e.scoped=false
    e.body.set(p.x,p.y+1.6,p.z)
    e.to.set(event.x??p.x,event.y??p.y+1.6,event.z??p.z)
    if(type==='shot'&&e.weapon===SNIPER_WEAPON&&(event.scoped||event.hand===3||(!e.preview&&e.body.distanceTo(e.to)>125))){
      e.scoped=true
      e.life=SNIPER_BEAM_LIFE
      // Online 0ms local scoped preview: trace BOTH enemies and terrain immediately
      // so the beam stops on the target and bursts on frame 0 instead of waiting for RTT.
      if(e.preview){
        // Clear any stale unconfirmed self preview so a single trigger never stacks 2 beams.
        for(const prev of pool){
          if(prev!==e&&prev.type==='shot'&&prev.scoped&&prev.self){
            if(prev.preview)prev.type=''
            else prev.life=Math.min(prev.life,prev.age+.18)
          }
        }
        const end=impact(p,SNIPER_SCOPED_RANGE,state.damageChunks,state.airspace)
        const wallDist=e.body.distanceTo(end)
        const foeHit=traceSniper(state,p,SNIPER_SCOPED_RANGE)
        if(foeHit?.target&&foeHit.distance<=wallDist+.15){
          const body=center(foeHit.target)
          e.target=foeHit.target.id
          e.to.set(body.x,body.y,body.z)
          e.surface=false
          e.previewHit=true
        }else{
          e.to.set(end.x,end.y,end.z)
          e.surface=e.to.y>-2.95&&wallDist<SNIPER_SCOPED_RANGE-.03
          e.previewHit=false
        }
      }else if(e.self){
        // Reconcile ANY authoritative self scoped shot against an existing 0ms local preview
        // (even if confirmation flag wasn't set due to quick-scope or ack timing) so we
        // strictly render ONE beam per sniper shot — never 2–3 overlapping beams.
        for(const prev of pool){
          if(prev!==e&&prev.type==='shot'&&prev.preview&&prev.scoped&&prev.self&&prev.age<.65){
            prev.preview=false
            prev.confirmation=true
            prev.target=target
            prev.to.copy(e.to)
            prev.surface=target<0&&e.to.y>-2.95&&prev.body.distanceTo(e.to)<SNIPER_SCOPED_RANGE-.03
            if(target<0)prev.previewHit=false
            e.type=''
            return
          }
        }
        // Softly dissolve any older lingering self beam when firing a fresh shot.
        for(const prev of pool){
          if(prev!==e&&prev.type==='shot'&&prev.scoped&&prev.self){
            prev.life=Math.min(prev.life,prev.age+.18)
          }
        }
      }
    }
    e.forward.set(Math.sin(p.yaw),0,-Math.cos(p.yaw))
    e.right.set(Math.cos(p.yaw),0,Math.sin(p.yaw))
    if(type==='dash'||type==='land'){
      e.ground=floorAt(e.to.x,e.to.z,.92,state.damageChunks,e.to.y,3.2,state.airspace)
      if(type==='dash'&&Math.hypot(p.vx,p.vy,p.vz)>2){
        e.forward.set(p.vx,p.vy,p.vz).normalize()
        if(Math.abs(e.forward.y)<.99)e.right.set(-e.forward.z,0,e.forward.x).normalize()
      }
    }
    if(e.preview&&type!=='prime'){
      const pitch=p.pitch||0
      e.forward.multiplyScalar(Math.cos(pitch))
      e.forward.y=Math.sin(pitch)
    }
    if(type==='spawn'&&id>=0&&id<MAX_SEATS)left[id]=0
    if(type==='capture')e.to.y+=.16
    if(type==='slash'&&e.body.distanceToSquared(e.to)>.01)e.forward.subVectors(e.to,e.body).normalize()

    if(emitter(type)){
      if(type==='shot'&&e.weapon===2&&id>=0&&id<MAX_SEATS){
        e.hand=e.hand||(left[id]?2:1)
        left[id]=e.hand===1?1:0
      }
      if((type==='burst'||type==='missile')&&id>=0&&id<MAX_SEATS){
        const group=id+(type==='burst'?MAX_SEATS:0)
        e.rank=assigned[group]++
        e.division=counts[group]
      }
      launch(e,p,getAnchor)
      // For first-person scoped sniper fire, lock the 3D world-space muzzle ONCE
      // at the physical right-shoulder under-optic barrel position so the volumetric
      // 3D beam stays rigid in world space and never detaches or bends.
      if(e.scoped&&e.self&&art.cockpit.value){
        const pitch=p.pitch||0,cp=Math.cos(pitch)
        const fx=Math.sin(p.yaw)*cp,fy=Math.sin(pitch),fz=-Math.cos(p.yaw)*cp
        const rx=Math.cos(p.yaw),rz=Math.sin(p.yaw)
        // Cross right x forward -> local camera up
        const ux=-rz*fy,uy=rz*fx-rx*fz,uz=rx*fy
        const uLen=Math.hypot(ux,uy,uz)||1
        e.ports[0].set(
          e.body.x+fx*2.15+rx*.16-(ux/uLen)*.26,
          e.body.y+fy*2.15-(uy/uLen)*.26,
          e.body.z+fz*2.15+rz*.16-(uz/uLen)*.26
        )
      }
      // A preview has a real socket but no ray, surface, armour or impact —
      // except scoped sniper previews which already traced their straight ray.
      if(e.preview&&!e.scoped)return
      if(e.target<0){
        // Range exhaustion is not a contact. A genuine miss against a
        // wall, roof or the deck leaves a short-lived hot footprint.
        const maxRange=e.scoped?SNIPER_SCOPED_RANGE:arsenal[e.weapon].range
        e.surface=e.to.y> -2.95&&e.body.distanceTo(e.to)<maxRange-.03
        if(e.surface){
          const breaking=events.some(h=>h.type==='fracture'&&!h.blocked&&h.id===id&&h.amount
            &&h.weapon===e.weapon&&e.to.distanceToSquared(h)<.08)
          surface(e,state.damageChunks,breaking,state.airspace)
          if(e.surface)e.life=Math.max(e.life,1.22+arsenal[e.weapon].flight)
        }
      }else if(type!=='missile'){
        e.blocked=events.some(h=>h.type==='hit'&&h.id===id&&h.target===e.target&&h.blocked)
        armor(e,state.players[e.target],getAnchor)
      }
    }
    if(type==='hit'||type==='kill'){
      if(type==='hit'&&e.self&&e.weapon===SNIPER_WEAPON){
        // If our 0ms scoped preview already fired the visual impact burst on this
        // target, avoid spawning a delayed duplicate fireball when the server confirms.
        for(const prev of pool){
          if(prev!==e&&prev.type==='shot'&&prev.previewHit&&prev.self&&prev.target===target&&prev.age<.35){
            e.type=''
            return
          }
        }
      }
      if(type==='hit')armor(e,state.players[target],getAnchor)
      surface(e,state.damageChunks,false,state.airspace)
    }
  }

  function track(e,state,events){
    const flight=arsenal[e.weapon].flight
    if(e.target<0||e.arrived)return
    const p=state.players[e.target]
    // A delayed salvo and the hit can share one network snapshot. Align
    // with the reported contact even when the target has already moved.
    const hit=events.find(h=>h.type==='hit'&&h.id===e.id&&h.target===e.target&&h.weapon===e.weapon)
    if(hit){
      e.to.set(hit.x,hit.y,hit.z)
      e.blocked=!!hit.blocked
      armor(e,p,getAnchor)
      e.age=Math.max(e.age,flight)
    }else if(p?.hp>0){
      e.to.set(p.x,p.y+1.6,p.z)
      const visible=obstruction(e.body,e.to,0,state.damageChunks,state.airspace)
      if(visible<1)e.to.lerp(e.body,1-visible)
      else armor(e,p,getAnchor)
      if(e.age>=flight&&visible<1){
        e.surface=true
        surface(e,state.damageChunks,false,state.airspace)
        if(e.surface)e.life=flight+1.22
      }
    }
    e.arrived=e.age>=flight
  }

  function update(state,events,me,dt,t,camera,cockpit=false,weather,reduced=false) {
    if(!state||!me)return clear()
    art.cockpit.value=cockpit?1:0
    optics?.begin(camera,cockpit,reduced)
    const breached=events.some(e=>e.type==='fracture'&&!e.blocked)
    for(const e of pool){
      if(!e.type)continue
      if(e.preview&&(!me.hp||events.some(event=>event.type==='lower'&&event.seq===e.seq))){
        e.type=''
        continue
      }
      if(breached&&e.surface&&e.markLimit>0)surface(e,state.damageChunks,false,state.airspace)
      e.age+=dt
      if(e.age>e.life)e.type=''
    }
    counts.fill(0)
    assigned.fill(0)
    for(const e of events){
      if((e.type==='burst'||e.type==='missile')&&e.id>=0&&e.id<MAX_SEATS){
        counts[e.id+(e.type==='burst'?MAX_SEATS:0)]++
      }
    }
    for(const event of events)receive(event,state,me,events)
    movement.update(state,me,t,camera,reduced,cockpit)
    equipment.update(state,me,t,camera,cockpit)
    strike.frame(weather,camera,cockpit)
    // Render recent local actions first when a late snapshot arrives with
    // more effects than fit the fixed draw budget.
    for(let priority=1;priority>=0;priority--){
      for(let i=1;i<=pool.length;i++){
        const e=pool[(cursor+pool.length-i)%pool.length]
        if(!e.type||Number(e.local)!==priority)continue
        const longSniper=e.scoped||((e.type==='hit'||e.type==='kill')&&e.weapon===SNIPER_WEAPON&&(e.amount>=170||e.type==='kill'))
        if(!longSniper&&camera.position.distanceToSquared(e.to)>340**2)continue
        if(e.type==='hit'||e.type==='kill'){
          strike.draw(e,e.age,e.type==='kill')
          continue
        }
        if(e.type==='missile'&&!e.preview)track(e,state,events)
        const source=state.players[e.id]
        const handled=optics?.paint(e,e.age,source,getAnchor)
        // Scoped shots use the Studio 3D volumetric `veil` shader for primary discharge
        // (0..0.74s) AND add the world-locked 3D ionized wake for remote/lingering visibility.
        if(!handled||e.scoped||(e.type==='slash'&&!cockpit))paint[e.type](e,e.age,source,camera,!!handled)
        else if(e.type==='burst')paint.wings?.(e,e.age,getAnchor)
        if(e.surface||e.previewHit){
          const elapsed=e.age-arsenal[e.weapon].flight
          if(elapsed>=0)strike.draw(e,elapsed)
        }
      }
    }
    optics?.finish(me,t,getAnchor)
    debris.end(weather)
    art.end()
  }
  function clear(){
    for(const e of pool)e.type=''
    left.fill(0)
    serial=cursor=0
    optics?.clear()
    movement.clear()
    equipment.clear()
    debris.end()
    art.end()
  }
  function dispose(){
    optics?.dispose()
    movement.dispose()
    debris.dispose()
    art.dispose()
  }
  return {update,clear,dispose}
}
