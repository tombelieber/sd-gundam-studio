import { Quaternion } from 'three'
import { clamp,seed,east,V } from './fx-shapes.mjs'
import { floorAt, groundAt } from './map.mjs'
import { gravity } from './impact-support.mjs'
import { beginCrushing, reach, simulateCrushing } from './demolition-effects-crush.mjs'
import { SNIPER_INTEREST_RANGE } from './sniper-scope.mjs'

// Massive structures collapse under 1G Earth gravity with structural drag,
// keeping small glass/stone debris snappy at arcade 2G.
export const towerGravity=9.81
// Tower collapse landing/crushing ignores persistent rubble mounds so falling
// storeys descend to the actual street/podium rather than catching on their own rubble.
const towerFloorAt=(x,z,r,rows,y,h)=>floorAt(x,z,r,rows,y,h,undefined,true)

// Independent circular pools keep showers of glass from evicting major
// pieces. 96 tower slots allow up to 12 concurrent multi-bay skyscrapers to
// collapse without mid-air ring-buffer eviction.
export const limits={wall:40,stone:260,glass:280,tower:96}

// Allocate every field once so a late contact cannot change the layout of
// hundreds of active fragments during the first tower collapse.
function body(){
  return {
    p:V(),v:V(),size:V(),axis:V(),face:V(),
    rotation:new Quaternion(),rest:new Quaternion(),age:0,life:0,
    key:0,skin:0,heat:0,spin:0,bounces:0,hinge:0,tip:0,next:0,
    floor:-Infinity,ground:-Infinity,floorCap:Infinity,lastX:Infinity,lastZ:Infinity,radius:0,
    angle:0,torque:0,toppleAngle:0,
    site:0,lower:0,upper:0,duration:0,crush:0,buildingId:0,grid:null,full:false,
    restX:0,restZ:0,restW:0,restD:0,clipMinX:0,clipMaxX:0,clipMinZ:0,clipMaxZ:0,
    tower:false,loaded:false,slab:false,chip:false,wet:false,defer:false,asleep:false,basePivot:false
  }
}

function extent(b){
  const {x,y,z,w}=b.rotation
  return Math.abs(x*y+z*w)*b.size.x+Math.abs(.5-x*x-z*z)*b.size.y
    +Math.abs(y*z-x*w)*b.size.z
}

function flatten(b){
  // Bring the broad side to rest with its existing yaw. The near face
  // doesn't flip over on the last bounce.
  const {x,y,z,w}=b.rotation
  const yaw=Math.atan2(2*(z*x-y*w),1-2*(y*y+z*z))
  const a=Math.PI*.25*(y*z-x*w<0?1:-1)
  const c=Math.cos(yaw*.5),s=-Math.sin(yaw*.5)
  b.rest.set(c*Math.sin(a),s*Math.cos(a),-s*Math.sin(a),c*Math.cos(a))
}

export function fragments(kind,group){
  const pool=Array.from({length:limits[kind]},body)
  const tower=kind==='tower',large=tower||kind==='wall',glass=kind==='glass'
  const meta=tower?Array.from({length:limits[kind]},()=>({
    buildingId:0,grid:null,full:false,
    restX:0,restZ:0,restW:0,restD:0,clipMinX:0,clipMaxX:0,clipMinZ:0,clipMaxZ:0
  })):null
  if(meta)group.meta=meta
  const delta=new Quaternion()
  const impact={x:0,z:0,dx:0,dz:0,extent:0,vertex:V()}
  let cursor=0,live=0
  function take(key,age,life,skin=0){
    const b=pool[cursor]
    cursor=(cursor+1)%pool.length
    live=Math.max(live,cursor||pool.length)
    b.tower=tower
    b.slab=skin<0
    b.loaded=b.chip=b.wet=false
    b.key=key
    b.age=age
    b.life=life
    b.heat=0
    b.rotation.identity()
    b.skin=(tower?4:0)+skin+.03+.94*seed(key)
    b.bounces=0
    b.duration=b.crush=0
    b.site=b.lower=b.upper=0
    b.buildingId=0
    b.grid=null
    b.full=false
    b.restX=b.restZ=b.restW=b.restD=0
    b.clipMinX=b.clipMaxX=b.clipMinZ=b.clipMaxZ=0
    b.hinge=0
    b.angle=0
    b.torque=0
    b.toppleAngle=0
    b.basePivot=false
    b.next=.47+.47*seed(key+48)
    b.asleep=false
    b.floor=-Infinity
    b.ground=-Infinity
    b.floorCap=Infinity
    b.lastX=Infinity
    b.lastZ=Infinity
    b.defer=!large && !b.slab
    return b
  }
  function simulate(b,dt,rows,refresh,land,contacts){
    const {p,v,size,rotation:q}=b
    const major=large||b.slab
    const before=b.age
    b.age+=dt
    if(b.age<0||b.age>=b.life)return
    dt=Math.min(dt,b.age)
    if(b.duration){
      simulateCrushing(b,dt,refresh,rows,towerFloorAt)
      return
    }
    if(b.hinge>0&&before<b.hinge){
      const a=Math.max(0,before)/b.hinge,f=Math.min(1,b.age/b.hinge)
      // Phase 1 (structural yield): heavy cubic-weighted rotational hinge
      // starts slowly as columns buckle and accelerates into shear release.
      const ease=tower?u=>u*u*(.45+.55*u):u=>u*u
      const start=b.tip*ease(a),end=b.tip*ease(f),r=tower?b.radius:size.y*.45
      // Rotate about the bottom row of fasteners until they shear. Carry
      // the tangent of this arc through to the ballistic part of the fall.
      p.addScaledVector(b.face,r*(Math.sin(end)-Math.sin(start)))
      p.y+=r*(Math.cos(end)-Math.cos(start))
      if(tower){
        b.angle=end
        q.premultiply(delta.setFromAxisAngle(b.axis,end-start))
      }else q.multiply(delta.setFromAxisAngle(east,end-start))
      if(f<1)return
      if(!tower){
        const speed=2*b.tip*r/b.hinge
        v.addScaledVector(b.face,Math.cos(end)*speed*.74)
        v.y-=Math.sin(end)*speed
      }
      dt=b.age-b.hinge
    }
    if(b.asleep&&!refresh)return
    const oldY=p.y
    const accel=tower&&b.hinge?towerGravity:gravity
    if(tower&&b.hinge&&b.basePivot){
      const start=b.angle
      let dTheta=b.spin*dt
      if(b.torque>0){
        const alpha=b.torque*Math.sin(Math.min(1.45,Math.max(.1,start)))
        const nextSpin=Math.min(.92,b.spin+alpha*dt)
        dTheta=.5*(b.spin+nextSpin)*dt
        b.spin=nextSpin
      }
      const end=start+dTheta
      b.angle=end
      p.addScaledVector(b.face,b.radius*(Math.sin(end)-Math.sin(start)))
      p.y+=b.radius*(Math.cos(end)-Math.cos(start))-1.15*dt*Math.sin(end)
      q.premultiply(delta.setFromAxisAngle(b.axis,dTheta))
      if(end>=b.toppleAngle||p.y<=b.ground+b.radius*.35){
        const probeY=b.floorCap<Infinity?Math.min(oldY+.01,b.floorCap):oldY+.01
        let nextFloor=floorAt(p.x,p.z,0,rows,probeY,0,undefined,true)
        if(b.floorCap<Infinity&&nextFloor>b.floorCap+.05){
          const terrain=groundAt(p.x,p.z)
          nextFloor=terrain<-2.5?terrain:Math.max(terrain,b.ground)
        }
        b.floor=nextFloor
        b.wet=b.floor< -2.5
        b.basePivot=false
        reach(b,impact)
        const speed=Math.max(4,b.radius*b.spin*Math.sin(end)+2)
        const edgeProbe=b.floorCap<Infinity?Math.min(b.floor+.01,b.floorCap):b.floor+.01
        if(Math.abs(floorAt(impact.x,impact.z,0,rows,edgeProbe,0,undefined,true)-b.floor)>.09){
          impact.x=p.x
          impact.z=p.z
        }
        if(b.wet)contacts?.strike(b,speed,'wall',true)
        land(b,speed,impact)
        beginCrushing(b,speed,accel)
      }
      return
    }
    if(!b.asleep){
      // Exact constant gravity with linear drag keeps flight independent
      // of display cadence until a surface changes the trajectory.
      const drag=glass?1.14:tower&&b.hinge?.22:major?.17:.37
      const damping=Math.exp(-drag*dt),travel=(1-damping)/drag
      p.addScaledVector(v,travel)
      p.y-=accel*(dt-travel)/drag
      v.multiplyScalar(damping)
      v.y-=accel*travel
      // Phase 2 (gravity-torque topple): the airborne tiers share a falling
      // pivot whose angular speed accelerates under inverted-pendulum torque.
      if(tower&&b.hinge){
        const start=b.angle
        let dTheta=b.spin*dt
        if(b.torque>0){
          const alpha=b.torque*Math.sin(Math.min(1.45,Math.max(.1,start)))
          const nextSpin=Math.min(.92,b.spin+alpha*dt)
          dTheta=.5*(b.spin+nextSpin)*dt
          b.spin=nextSpin
        }
        const end=start+dTheta
        b.angle=end
        p.addScaledVector(b.face,b.radius*(Math.sin(end)-Math.sin(start)))
        p.y+=b.radius*(Math.cos(end)-Math.cos(start))
        q.premultiply(delta.setFromAxisAngle(b.axis,dTheta))
      }else{
        q.premultiply(delta.setFromAxisAngle(b.axis,b.spin*dt))
      }
      if(b.bounces){
        b.spin*=Math.exp(-9*dt)
        q.slerp(b.rest,1-Math.exp(-13*dt))
      }
    }
    // Re-query at the previous height so a long step cannot skip a ledge.
    // Falling skyscrapers land on streets, podiums or their own ground stub,
    // never pancaking in mid-air onto an adjacent taller tower's rooftop.
    const tolerance=major?.22:1
    if(refresh||Math.abs(p.x-b.lastX)+Math.abs(p.z-b.lastZ)>tolerance){
      const probeY=tower&&b.floorCap<Infinity?Math.min(oldY+.01,b.floorCap):oldY+.01
      let nextFloor=floorAt(p.x,p.z,0,rows,probeY,0,undefined,tower)
      if(tower&&b.floorCap<Infinity&&nextFloor>b.floorCap+.05){
        const terrain=groundAt(p.x,p.z)
        nextFloor=terrain<-2.5?terrain:Math.max(terrain,b.ground)
      }
      b.floor=nextFloor
      b.wet=b.floor< -2.5
      b.lastX=p.x
      b.lastZ=p.z
      if(!tower&&b.floor>oldY+.04){
        // A small fragment entered the side of an adjacent solid building.
        b.life=0
        return
      }
    }
    let height=extent(b)
    // A sloping tower's clipped corners, torn rim and taper can be metres
    // from the bounding box. Test the actual rings in the landing band.
    if(tower&&p.y<=b.floor+height+.08*Math.max(size.x,size.y,size.z)+.3){
      height=reach(b,impact).extent
    }
    // floorAt uses the pilot's minimum flight elevation over the water.
    // Only evaluate the eight wave bands when the hull reaches the sea.
    const wet=b.wet
    if(wet&&contacts&&p.y-height< -2.42)b.floor=contacts.water(p)
    if(p.y>b.floor+height+.001){
      b.asleep=false
      return
    }
    if(wet){
      const speed=Math.max(2,-v.y)
      contacts?.strike(b,-v.y,b.slab?'wall':kind,true)
      if(tower){
        reach(b,impact)
        land(b,speed,impact)
        beginCrushing(b,speed,accel)
        return
      }
      // Harbour water absorbs the piece rather than bouncing it.
      b.life=0
      return
    }
    p.y=tower?Math.max(b.floor+.1,Math.min(oldY,b.floor+height)):b.floor+height
    if(v.y>=0)return
    if(tower&&b.hinge){
      const turn=b.angle
      v.addScaledVector(b.face,b.radius*b.spin*Math.cos(turn))
      v.y-=b.radius*b.spin*Math.sin(turn)
    }
    const speed=-v.y
    if(tower){
      // A leaning section drives a shear front instead of bouncing like
      // a pane. Keep the debris plume on supported ground at roof edges.
      const edgeProbe=b.floorCap<Infinity?Math.min(b.floor+.01,b.floorCap):b.floor+.01
      if(Math.abs(floorAt(impact.x,impact.z,0,rows,edgeProbe,0,undefined,true)-b.floor)>.09){
        impact.x=p.x
        impact.z=p.z
      }
      if(speed>1.5||b.loaded||b.hinge)land(b,speed,impact)
      beginCrushing(b,speed,accel)
      return
    }
    if(!b.bounces){
      flatten(b)
      contacts?.strike(b,speed,b.slab?'wall':kind,false)
      if(major&&speed>2)land(b,speed)
    }
    b.bounces++
    v.y=Math.min(major?4:5,speed*(major?.16:glass?.31:.23))
    v.x*=major?.45:.64
    v.z*=major?.45:.64
    b.spin*=-.36
    if(b.bounces>=3||v.y<.42){
      q.copy(b.rest)
      p.y=b.floor+extent(b)
      v.set(0,0,0)
      b.spin=0
      b.asleep=true
      b.life=Math.min(b.life,b.age+(major?1.13:glass?.39:.99))
    }
  }

  function update(dt,rows,refresh,camera,inside,land,shadow,plume,contacts){
    let count=0,remaining=0
    const data=group.data
    for(let i=0;i<live;i++){
      const b=pool[i]
      if(b.life<=b.age)continue
      simulate(b,dt,rows,refresh,land,contacts)
      if(b.life<=b.age)continue
      remaining=i+1
      if(b.age<0&&b.defer)continue
      const {p,rotation:q,size}=b
      const major=large||b.slab
      const radius=Math.max(size.x,size.y,size.z)*.6
      const distance=camera.position.distanceTo(p)
      const towerDist=tower?Math.hypot(p.x-camera.position.x,p.z-camera.position.z):distance
      // Do not shrink or cull a falling skyscraper when the pilot hovers near
      // its base; match far fade to the open-world sniper collapse horizon.
      const near=tower?1:clamp((distance-radius-(inside?2.5:1))*.75)
      const far=tower?clamp((SNIPER_INTEREST_RANGE+20-towerDist)/60):clamp((213-distance)/25)
      const fade=near*far*clamp((b.life-b.age)/(tower?.35:major?.62:.29))
        *(major&&b.defer?clamp(b.age/.086):1)
      if(fade<.01)continue
      if(tower&&b.age>b.next&&!b.bounces){
        plume(b)
        b.next+=.27+.11*seed(b.key)
      }else if(major&&!tower)shadow(b,fade)
      let k=count++*(tower?16:12)
      data[k++]=p.x
      data[k++]=b.duration?b.floor+(p.y-b.floor)*fade:p.y
      data[k++]=p.z
      data[k++]=b.skin
      data[k++]=q.x
      data[k++]=q.y
      data[k++]=q.z
      data[k++]=q.w
      data[k++]=size.x*fade
      data[k++]=size.y*fade
      data[k++]=size.z*fade
      // Negative span.w carries age in flight, then the support height
      // below the centre on landing. profile.w advances the crush front.
      data[k++]=b.duration?-1-(p.y-b.floor)*fade:tower?-clamp(b.age*.86)
        :major&&b.bounces?-1:b.heat*clamp(1-b.age*4)**2
      if(tower){
        data[k++]=b.site
        data[k++]=b.lower
        data[k++]=b.upper
        // Loaded floors buckle slowly at first, then fold as the mass
        // above them picks up speed. Preserve the single-tier response.
        const u=b.crush
        data[k++]=b.loaded?u*(.15+.85*u*u):u
        const m=meta[count-1]
        m.buildingId=b.buildingId
        m.grid=b.grid
        m.full=b.full
        m.restX=b.restX
        m.restZ=b.restZ
        m.restW=b.restW
        m.restD=b.restD
        m.clipMinX=b.clipMinX
        m.clipMaxX=b.clipMaxX
        m.clipMinZ=b.clipMinZ
        m.clipMaxZ=b.clipMaxZ
      }
    }
    live=remaining
    if(!live)cursor=0
    group.upload(count)
  }
  function clear(){
    for(const b of pool){
      b.life=b.age=0;b.grid=null;b.buildingId=0;b.full=false
      b.restX=b.restZ=b.restW=b.restD=0
      b.clipMinX=b.clipMaxX=b.clipMinZ=b.clipMaxZ=0
    }
    if(meta)for(const m of meta){
      m.buildingId=0;m.grid=null;m.full=false
      m.restX=m.restZ=m.restW=m.restD=0
      m.clipMinX=m.clipMaxX=m.clipMinZ=m.clipMaxZ=0
    }
    cursor=live=0
    group.upload(0)
  }
  return {take,update,clear}
}
