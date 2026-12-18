import { clamp, seed, tau, V } from './fx-shapes.mjs'
import { floorAt } from './map.mjs'
import { seaLevel, waveHeight } from './water-height.mjs'

// Cosmetic contacts are local to this world. They never become hits or
// structural damage. A limited number of large pieces earn secondary shards.
export function debrisContacts(dust,stones,glass){
  const queue=Array.from({length:8},()=>({}))
  const splashes=[]
  const point=V()
  let used=0,remaining=0,mist=0,time=0,wind,camera,quality,reduced,rows

  function begin(dt,clock,weather,eye,q,motion,damage){
    rows=damage
    used=splashes.length=0
    camera=eye
    quality=q
    reduced=motion
    time=clock
    wind=Number.isFinite(weather?.windX+weather?.windZ+weather?.rain)?weather:null
    remaining=Math.min(8,remaining+dt*(q===2?21:10))
    mist=Math.min(5,mist+dt*13)
  }

  function water(p){
    return wind?waveHeight(p.x,p.z,time,wind):seaLevel
  }

  function splash(b,speed,major){
    const {x,z}=b.p
    const r=Math.min(7,(major?.56:.77)*Math.max(b.size.x,b.size.y)+.046*speed)
    if(splashes.length<5)splashes.push({type:'land',x,y:seaLevel,z})
    const alpha=major?.92:.65
    dust.splash(b.key,x,b.floor,z,r,alpha,quality)
  }

  function strike(b,speed,kind,wet){
    if(reduced||b.chip||speed<2.6)return
    const major=kind==='wall'||kind==='tower',pane=kind==='glass'
    if(!major&&(b.size.x<.13||speed<5.3))return
    const far=b.p.distanceToSquared(camera)
    if(far>(major?190*190:52*52))return
    if(wet){
      if(!major&&mist<1)return
      if(!major)mist--
      splash(b,speed,major)
      return
    }
    if(!quality||b.tower||remaining<1||used>=queue.length)return
    if(!major&&(!pane||b.size.x<.17||speed<7))return
    // The low corner strikes first, not the panel's centre of mass.
    const {x,y,z,w}=b.rotation
    point.set(-Math.sign(x*y+z*w)*b.size.x*.5,-Math.sign(.5-x*x-z*z)*b.size.y*.5,
      -Math.sign(y*z-x*w)*b.size.z*.5).applyQuaternion(b.rotation)
    const job=queue[used++]
    remaining--
    job.x=b.p.x+point.x
    job.z=b.p.z+point.z
    // At roof edges use the supported portion of the panel. The corner
    // may be cantilevered over a different storey or open water.
    if(major&&Math.abs(floorAt(job.x,job.z,0,rows,b.floor+.01,0)-b.floor)>.09){
      job.x=b.p.x
      job.z=b.p.z
    }
    job.y=b.floor
    job.vx=b.v.x
    job.vz=b.v.z
    job.speed=speed
    job.key=b.key+719
    job.size=b.size.x
    job.pane=pane
    job.glazed=pane||b.skin>=1&&b.skin<2
    job.metal=b.skin>=2
    if(pane){
      b.size.multiplyScalar(.48)
      b.life=Math.min(b.life,b.age+.39)
    }else{
      // A low scrape follows horizontal momentum before the plume rises.
      dust.puff(b.key+91,job.x,job.y+.064,job.z,.16*b.v.x,.08,.16*b.v.z,
        .51+.033*speed,.59,.78,0,0,.32)
    }
  }

  // Drain after every body pool has advanced. Emitting into a pool while
  // visiting it can let the same particle integrate twice on a wrap.
  function flush(){
    for(let j=0;j<used;j++){
      const hit=queue[j]
      const count=hit.pane?3:quality===2?8:4
      for(let i=0;i<count;i++){
        const k=hit.key+61*i
        const pane=hit.glazed&&(hit.pane||i%4!==0)
        const group=pane?glass:stones
        const b=group.take(k,0,.36+.41*seed(k+1))
        b.chip=true
        const s=hit.pane?hit.size*(.21+.24*seed(k+4)):.048+.132*seed(k+4)
        b.size.set(s,(.32+.48*seed(k+5))*s,s*(pane?.047:.38))
        const a=tau*(i+seed(k+2))/count
        const speed=(.13+.25*seed(k+3))*Math.min(23,hit.speed)
        b.p.set(hit.x,hit.y+.68*s,hit.z)
        b.v.set(.49*hit.vx+speed*Math.cos(a),.91+.21*speed+1.98*seed(k+6),
          .49*hit.vz+speed*Math.sin(a))
        b.axis.set(seed(k+7)-.5,seed(k+8)-.5,seed(k+9)-.5).normalize()
        b.rotation.setFromAxisAngle(b.axis,tau*seed(k+10))
        b.spin=13+32*seed(k+11)
        if(hit.metal){
          b.skin=2.5
          if(i%2){
            b.size.set(.025,.075+.19*s,.023)
            b.heat=2.4*clamp(hit.speed/14)
          }
        }
      }
    }
  }
  function clear(){
    rows=camera=wind=null
    remaining=8
    mist=5
    used=splashes.length=0
  }
  clear()
  return {begin,water,strike,flush,splashes,clear}
}
