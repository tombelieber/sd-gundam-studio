import * as T from 'three'
import {recoilRig} from './recoil.mjs'
import {motion} from './weapon-motion.mjs'
import {forearms} from './forearms.mjs'
import {viewAim} from './aim-view.mjs'
import {sets} from '../pilot/control.mjs'

const {damp,clamp,smoothstep}=T.MathUtils
const sides=['R','L']
const {PI}=Math

export function firstPerson(scene,assets,fleet){
  const operator=forearms(scene,assets)
  const aim=viewAim()
  const sway=motion()
  const recoil=recoilRig()
  const frame=new T.Object3D(),sight=new T.Vector3()
  const ports=new Map(),portPool=new Map()
  const parts={gun:'rifle',saber:'hand',blade:'hand',tip:'hand',shield:'hand',edge:'hand',rail:'rail'}
  const scratch=new T.Matrix4(),translation=new T.Matrix4()
  let pilotId=-1,lean=0,boost=0,thrust=0
  let px=0,py=0,phx=0,phy=0,psize=1

  function portVec(id){
    let v=portPool.get(id)
    if(!v){v=new T.Vector3();portPool.set(id,v)}
    return v
  }
  function position(sx,sy,depth,scale){
    frame.position.set((sx+px)*depth*phx,(sy+py)*depth*phy,-depth)
    frame.scale.setScalar(scale*psize)
  }
  function bind(pilot,side,part,base,offset=0,frontBrace=false){
    frame.updateMatrix()
    const pose=offset?scratch.copy(frame.matrix).multiply(translation.makeTranslation(0,offset,0)):frame.matrix
    const mat=operator.place(side,part,pose,base,frontBrace)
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

  function update(inside,me,events,dt,t,camera,weather,reduced,contacts,passiveShield=0){
    ports.clear()
    if(!inside){pilotId=-1;return}
    const pilot=fleet.pilot(me.id)
    const n=pilot.byName,gear=pilot.mesh.userData.gear,act=pilot.mesh.userData.cue
    if(!gear)return
    if(pilotId!==me.id){
      sway.reset()
      recoil.reset()
      lean=boost=thrust=0
    }
    pilotId=me.id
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
    // During a swap the spare shoulder can still be blending its old prop.
    // Use Studio's selected hand even on an immediate discharge.
    const kit=n['ZGMF-X20A']&&sets[gear.id]
    // Studio retracts both halves under either shield. During the blend the
    // Set scales stay positive after the rear hand has already let go.
    let joined=1
    if(linked&&kit){
      const folded=gear.shield>0||gear.panels.L>0||gear.panels.R>0
      joined=folded?0:Math.min(n['Set.L']?.scale.x??0,n['Set.R']?.scale.x??0)
    }
    const chest=sight.set(0,-.75*halfY,-.91).applyMatrix4(camera.matrixWorld)
    ports.set('chest',portVec('chest').copy(chest))
    for(const side of sides){
      const sign=side==='R'?1:-1
      const trace=recoils[linked?'L':side]
      const kick=trace.wrist.z*power
      const climb=trace.pitch*power
      const hard=trace.barrelPiston*power
      const roll=trace.twist*power
      const guarding=gear.panels[side]>.03
      const set=n['Set.'+side]
      const elbow=n['Elbow.'+side],wrist=n['Wrist.'+side]
      const holder=blades?n['Petal.'+side]:set
      const held=holder&&holder.scale.x>.04&&holder.scale.y>.04&&holder.scale.z>.04
      const owns=!kit||kit.pair&&(!kit.hand||kit.hand===side)
      const gun=held&&!blades&&!guarding&&owns&&joined>.04
      // Lower both halves together as the actor hands the rifle to its belt.
      const draw=gun&&kit?Math.min(gear.draw,linked?joined:set.scale.x):gear.draw
      const stow=1-smoothstep(draw,.18,1)
      const forward=1.135-1.8*kick-.27*hard
      const sw=sign*.012*Math.sin(t*1.71)*power
      const run=boost*power
      if(gun){
        // Skip mounting once the wrist and hip socket separate during dock.
        const docked=n['ZGMF-X20A']&&!act&&!gear.shield&&gear.draw<=.24&&
          (gear.phase==='draw'||gear.phase==='stow'||gear.phase==='stowed')
        if(!docked){
          // The joined rifle has two barrels on one axis. The rear receiver
          // is left-handed in the authored assembly, the right slides forward.
          const burst=gear.id==='burst'
          const shift=linked?-.555:sign*(burst?.62:side==='R'?.588:.61)
          const sx=shift+(linked?0:sw)-.016*lean*power+(linked?1:sign)*trace.wrist.x*power
          const sy=(linked?-.516:burst?-.34:side==='R'?-.566:-.609)+pulse-.94*stow-.067*run+trace.wrist.y*power+.021*thrust*power
          position(sx,sy,forward,linked?.284:.338)
          const rollSide=linked?-1:sign
          frame.rotation.set(.016+climb+drag.pitch-.084*run-stow*.7,
            shift*.134*fit+.055*hard*rollSide+drag.yaw,
            drag.roll+rollSide*(.048+.15*run+roll),'YXZ')
          frame.rotateY(PI)
          frame.rotateX(PI/2)
          // Share recoil stroke across rifle housing and holding palm.
          const seat=-.7*hard
          const front=(linked?3.406:0)+seat
          aim(frame,pilot,camera,contacts,side,false,front)
          if(!linked||side==='L'){
            bind(pilot,side,'rifle',set,seat)
            bind(pilot,side,'hand',set,seat)
          }else{
            bind(pilot,side,'rifle',set,front)
            // Keep the free wrist clear of the weapon display during the join.
            frame.rotation.set(2.38,-.25,-.74,'YXZ')
            position(.61+sw,-.508+.36*kick-.86*stow,forward,.31)
            bind(pilot,side,'hand',wrist)
          }
        }
      }else if(held&&blades&&!guarding){
        const swiping=act&&act.weapon===1&&(act.key==='finish'||(act.key==='back')===(side==='L'))
        const cut=swiping?Math.sin(PI*smoothstep(act.progress,0,.95)):0
        const anticipation=swiping&&act.elapsed<0?Math.sin(PI*clamp(-act.elapsed/.08,0,1)):0
        // Rotate about the grip, exposing the plated fingers and the rose
        // emitter at rest. Hold one guard high while its mate cuts across.
        const raised=side==='R'?1:0
        const reach=.62+sw-.46*cut+anticipation*.139
        const height=-.61+.035*raised+pulse-.84*stow+cut*.32-.067*run
        position(sign*reach,height,1.081-.11*cut+.04*raised,.354)
        frame.rotation.set(.76+.045*raised-.62*cut+anticipation*.201+drag.pitch,
          sign*(.18+1.18*cut-.23*anticipation)+drag.yaw,
          -sign*(.55-.38*cut-stow*.24-.10*run)+drag.roll,'YXZ')
        frame.rotateY(PI);frame.rotateX(PI/2)
        bind(pilot,side,'hand',holder)
      }else if(wrist&&elbow&&(gear.id!=='waist'||guarding)){
        const lift=gear.panels[side]
        const charge=act?.weapon===8||act?.weapon===6?1:0
        const core=gear.id==='core'&&!guarding?1:0
        const wings=gear.id==='wings'&&!guarding?1:0
        // Wrist local axes: -Y = fingers, +Y = elbow, +Z = palm, -Z = shield emitter.
        // rotateX(PI/2) aligns fingers forward (-Z); slight outward yaw counters edge perspective.
        // Distinct ready stances: core braces arms wide to clear chest cannon; wings raises hands for DRAGOON control.
        position(sign*(.68+.12*core-.10*lift)+sw,-.68+.06*core+.07*wings+pulse+.18*lift-.65*stow+.073*charge,1.12+.06*lift,.347)
        frame.rotation.set(.18+.06*wings+.10*lift+drag.pitch,sign*(-.06-.20*core+.88*lift)+drag.yaw,drag.roll,'YXZ')
        frame.rotateX(PI/2)
        frame.rotateY(-sign*(.82-.14*core+.12*wings+.48*lift))
        bind(pilot,side,'hand',wrist,0,guarding)
      }
      if((gear.id==='waist'||gear.id==='burst')&&!guarding&&n['Offset.'+side]){
        const burstRail=gear.id==='burst'
        // Physically hip-mounted Xiphias 3 waist railguns flanking the bottom-center Ult Ring,
        // telescoped cleanly forward with wide harbour clearance below the forearms/rifles.
        position(sign*(burstRail?.38:.44),(burstRail?-.90:-.86)-.66*stow+1.27*kick,burstRail?.84:.84,burstRail?.44:.46)
        frame.rotation.set(.15+climb,sign*.08,-sign*.08,'YXZ')
        frame.rotateY(PI);frame.rotateX(-PI/2)
        aim(frame,pilot,camera,contacts,side,true)
        bind(pilot,side,'rail',n['Offset.'+side])
      }
      // Rank 1 (V4) peripheral shoulder-wing DRAGOON standby: 3 individual sleek pods per side
      // peeking cleanly from the far upper-left/right shoulder flanks, pointing forward toward the crosshair.
      if((gear.id==='wings'||gear.id==='burst')&&!guarding&&gear.draw>.25){
        const deploy=smoothstep(gear.draw,.25,.92)
        const tiers=[
          {sx:1.06,sy:.40,d:2.12,pitch:-.08,yaw:.28,roll:-.24},
          {sx:1.04,sy:.23,d:2.04,pitch:-.02,yaw:.24,roll:-.16},
          {sx:1.01,sy:.07,d:1.98,pitch:.03,yaw:.20,roll:-.09}
        ]
        for(let i=0;i<tiers.length;i++){
          const plume=n['Plume'+i+'.'+side]
          if(!plume)continue
          const tier=tiers[i]
          const bob=Math.sin(t*2.4+i*1.1+sign)*.012*power
          position(sign*(tier.sx+.16*(1-deploy))+sw,tier.sy+bob-.14*(1-deploy),tier.d+.22*(1-deploy),.155*deploy)
          frame.rotation.set(tier.pitch+drag.pitch,sign*tier.yaw+drag.yaw,drag.roll+sign*tier.roll,'YXZ')
          frame.rotateY(PI);frame.rotateX(PI/2)
          bind(pilot,side,'pod'+i,plume)
        }
      }
    }
    operator.shields(pilot,gear,t,reduced,passiveShield)
  }
  return {update,anchor,render:operator.render,prepare:operator.prepare}
}
