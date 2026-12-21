import {face} from './pier-contact.mjs'
import { floorAt, nearby } from './map.mjs'
import { V, seed, up, north, gold, fire, cream, ice, rose, coral, mint, jade, smoke, fog, clamp, ease } from './fx-shapes.mjs'

const steel=[.29,.34,.41],alloy=[.74,.79,.82],blue=[.032,.076,.17],soot=[.094,.102,.126]
const hot=[1,.36,.042]
const fading=(t,start,end)=>1-ease((t-start)/(end-start))

// Called once for the contact, never per particle. Recover the touched face
// of the actual collision box, including shots grazing a building corner.
export function surface(e,rows,breaking=false,airspace){
  const {to,body,normal}=e
  const floor=floorAt(to.x,to.z,0,rows,to.y,0,airspace)
  e.ground=Math.min(to.y,floor)
  normal.subVectors(body,to).normalize()
  if(e.surface){
    const {x,y,z}=to
    let nearest=.17
    if(y<=-2.95){e.surface=false;return}
    normal.copy(up)
    e.markLimit=2
    // Resolve the visible plane of a surviving cell, including an exposed
    // ceiling or inner partition beyond a hole through the original facade.
    function faces(box,lo,hi){
      if(y>hi+.13||y<lo-.13)return
      if(box.outline){
        const {distance,nx,nz,span}=face(box.outline,x,z)
        const top=Math.abs(y-hi),bottom=Math.abs(y-lo)
        const c=Math.min(top,bottom)
        if(c<nearest){nearest=c;normal.set(0,top<=bottom?1:-1,0);e.markLimit=distance}
        if(distance<nearest){nearest=distance;normal.set(nx,0,nz);e.markLimit=Math.min(span,c)}
        return
      }
      const u=box.u??1,v=box.v??0
      const dx=(x-box.x)*u+(z-box.z)*v,dz=(z-box.z)*u-(x-box.x)*v
      if(Math.abs(dx)>box.w*.5+.17||Math.abs(dz)>box.d*.5+.17)return
      const a=Math.abs(Math.abs(dx)-box.w/2)
      const b=Math.abs(Math.abs(dz)-box.d/2)
      const top=Math.abs(y-hi),bottom=Math.abs(y-lo)
      const c=Math.min(top,bottom)
      if(c<nearest){nearest=c;normal.set(0,top<=bottom?1:-1,0);e.markLimit=Math.min(a,b)}
      if(a<nearest){nearest=a;normal.set(Math.sign(dx)*u,0,Math.sign(dx)*v);e.markLimit=Math.min(b,c)}
      if(b<nearest){nearest=b;normal.set(-Math.sign(dz)*v,0,Math.sign(dz)*u);e.markLimit=Math.min(a,c)}
    }
    for(const box of nearby(x,z,.17,rows,airspace))faces(box,box.base??(box.kind?0:-1),box.h)
    if(breaking){
      // Contact and disappearance share one snapshot. Keep the short
      // pressure flash and ejecta but leave no hanging burn decal.
      normal.subVectors(body,to).normalize()
      e.markLimit=0
      return
    }
    // A predicted pilot can be slightly ahead of a replicated shot.
    // Shorter apparent range alone must not suspend decals in mid-air.
    if(nearest===.17&&Math.abs(y-floor)>.12){e.surface=false;return}
    if(normal.y===0){
      e.ground=Math.min(y,floorAt(to.x+normal.x*.22,to.z+normal.z*.22,0,rows,y,0,airspace))
      e.markLimit=Math.min(e.markLimit,y-e.ground)
    }
  }else if(normal.lengthSq()<.001)normal.copy(up)
}

export function impacts({line,sprite,chip,stamp}){
  const x=V(),y=V(),a=V(),b=V(),c=V(),v=V(),dust=V(),wind=V()
  const eye=V()
  let cockpit=false
  function frame(weather,camera,inside){
    cockpit=inside
    eye.copy(camera.position)
    wind.set(weather?.windX??2.1,0,weather?.windZ??-.6).multiplyScalar(.19)
  }

  // Directional spray. A few heavy pieces lose speed more slowly than the
  // hot filaments, tumble around their own axes and bounce off the ground.
  function fan(e,t,size,power,kill){
    if(t>(kill?1.33:.72))return
    const {to,normal,blocked,ground,weapon}=e
    const cut=weapon===1&&!kill
    const count=kill?80:blocked?26:Math.round(29*size)
    const weight=kill?2.18:size
    const g=19
    for(let i=0;i<count;i++){
      const n=e.seed+19*i
      const solid=i%4===0&&!blocked
      const age=t-seed(n)*.026
      const life=(.58+.42*seed(n+1))*(solid?(kill?1.32:.68):(kill?.72:.345))
      if(age<0||age>life)continue
      const f=age/life
      const angle=i*2.39996+.76*seed(n+2)
      let plunge=(kill?seed(n+3)*2-1:.08+.81*seed(n+3))
      if(blocked)plunge=.05+.46*seed(n+3)
      if(cut)plunge=-.22-.33*seed(n+3)
      const radius=Math.sqrt(1-plunge*plunge)
      v.copy(normal).multiplyScalar(plunge)
        .addScaledVector(x,radius*Math.cos(angle)).addScaledVector(y,radius*Math.sin(angle))
      const speed=(solid?14:cut?23:weapon===7?55:43)*(.31+.82*seed(n+4))*Math.sqrt(weight)
      v.multiplyScalar(speed)
      if(solid)v.y+=3.8
      if(e.surface&&normal.y>.5)v.y=Math.abs(v.y)
      const drag=solid?1.41:3.55
      const distance=(1-Math.exp(-drag*age))/drag
      const trail=Math.min(age,(.019+.078*seed(n+5))*(1-f))
      a.copy(to).addScaledVector(v,Math.max(0,distance-trail))
      b.copy(to).addScaledVector(v,distance)
      if(solid){
        // Drag acts across the plate, with a ballistic vertical arc.
        a.y=to.y+v.y*(age-trail)
        b.y=to.y+v.y*age
      }
      a.y-=g*(age-trail)**2
      b.y-=g*age*age
      if(b.y<ground){
        if(!solid||ground<=-2.51)continue
        // Ballistic first rebound of heavier plate shards.
        const fall=(v.y+Math.sqrt(v.y*v.y+4*g*Math.max(0,to.y-ground)))/(2*g)
        const since=Math.max(0,age-fall)
        b.y=ground+.04+Math.max(0,since*((2*g*fall-v.y)*.29-g*since))
        a.y=b.y
      }
      const w=(.038+.058*seed(n+6))*weight
      const heat=fading(f,.09,.77)
      const alpha=power*(1-f*f)
      const ion=weapon===5||weapon===6?mint:weapon===1?rose:weapon===4||weapon===8?ice:cream
      const color=blocked?(i%2?ice:cream):i%4===1?ion:i%5===3?cream:i%3?gold:fire
      if(solid){
        const r=(.071+.096*seed(n+7))*weight
        chip(b,n,age,r,i%3===0?blue:i%2?alloy:steel,alpha,heat*1.35)
        if(heat>.13)sprite(b,r*3.6,r*2.9,fire,heat*power*.78)
      }
      line(a,b,.003,w,color,.16*alpha,alpha*(solid?heat:1.54))
      // The point of a spark tapers into the air, never a square cap.
      if(!solid){
        c.subVectors(b,a).setLength(w*1.6).add(b)
        line(b,c,w,.002,color,alpha*1.51,.03)
      }
      if(kill&&!solid&&i%7===0){
        c.lerpVectors(to,a,.79)
        sprite(c,.45,.39,soot,.55*alpha,2,angle+age,n%71)
      }
      if(!solid&&i%5===2)sprite(b,w*5,w*4,color,alpha)
    }
  }

  function detonation(e,t,size,kill,power,scale){
    const {to}=e
    const sniperImpact=e.weapon===5&&(e.scoped||e.amount>=170)
    const heavy=e.weapon===8||e.weapon===4||e.weapon===3||sniperImpact
    const count=kill?17:e.weapon===8?13:sniperImpact?11:heavy?8:5
    for(let i=0;i<count;i++){
      const n=e.seed+43*i
      const delay=i===0?0:seed(n)*(kill?.177:.071)
      const age=t-delay
      if(age<0)continue
      const life=kill?1.72:.79
      const fraction=age/life
      if(fraction>=1)continue
      const arc=i*2.4+seed(n+1)
      const travel=(i===0?0:.39+.84*seed(n+2))*size*ease(age/(kill?.43:.29))
      dust.copy(to).addScaledVector(x,Math.sin(arc)*travel)
        .addScaledVector(y,Math.cos(arc)*travel*.83)
        .addScaledVector(e.normal,travel*(.1+.51*seed(n+4)))
        .addScaledVector(wind,age*fraction)
      dust.y=Math.max(e.ground+.09,dust.y+(age*1.26+age*age*.56)*(.89+seed(n+3)))
      const r=size*scale*(.57+.63*seed(n+5))*ease((age+.02)/.24)
      const spin=arc+age*(i%2?1:-1)
      const hotAge=age/((kill?.58:heavy?.29:.145)*(.78+.35*seed(n+6)))
      if(fraction>.024){
        const dim=clamp((fraction-.02)*6)*fading(fraction,.27,1)
        const radius=r*(.95+fraction*.65)
        sprite(dust,radius,radius*.92,i%2?soot:smoke,dim*(kill?.67:.43)*power,2,spin,n%59+.54*age)
      }
      if(hotAge<1){
        const gain=power*fading(hotAge,.39,1)*(kill?1:heavy?.88:.62)
        sprite(dust,r*(kill?1.26:1.18),r*(.84+.39*seed(n+9)),i%3?hot:fire,gain,4,-spin,n%43+hotAge)
        if(i===0&&hotAge<.55){
          // Inner depth-offset incandescent core cluster for multi-layered 3D fireball volume.
          sprite(to,r*.88,r*.82,cream,gain*1.08,1,spin*.5)
        }
      }
    }
  }

  // A saber cuts along a plane. Railgun flecks stay close to the axis of
  // the paired penetrators. Heavy pulse weapons leave coloured afterglow.
  function signature(e,t,size,power){
    const {weapon,to}=e
    const k=power*fading(t,.046,.194)
    if(k<.01)return
    if(weapon===1){
      const tilt=e.combo===3?.11:e.combo===2?-.78:.78
      v.copy(x).multiplyScalar(Math.cos(tilt)).addScaledVector(y,Math.sin(tilt))
      a.copy(to).addScaledVector(v,-1.96)
      b.copy(to).addScaledVector(v,2.7)
      line(a,to,.014,.074,rose,k*.26,k*1.52)
      line(to,b,.074,.008,rose,k*1.52,k*.25)
      sprite(to,2.73,.37,rose,k*1.2,1,-tilt)
    }else if(weapon===7){
      for(const sign of [-1,1]){
        a.copy(to).addScaledVector(x,sign*.36)
        b.copy(a).addScaledVector(x,sign*2.54).addScaledVector(y,sign*.56)
        line(a,b,.14,.007,gold,k*1.54,.34*k)
        sprite(a,1.18,.72,gold,k*.95,1,.19)
      }
    }else if(weapon===8||weapon===4||weapon===5){
      const tint=weapon===8?ice:weapon===4?rose:mint
      const radius=size*(.38+1.37*ease(t/.22))
      // Multi-layer 3D turbulent plasma burst + directional energy streaks (no flat 2D rings).
      sprite(to,radius*1.08,radius*.96,tint,k*1.12,4,e.seed*.01,t*2.8)
      sprite(to,radius*1.65,radius*.34,cream,k*1.25,1,e.seed*.05+t*1.4)
      for(let i=0;i<6;i++){
        const angle=e.seed+t*5+i*1.047
        const elev=.15+.45*seed(e.seed+i+17)
        a.copy(to).addScaledVector(x,Math.sin(angle)*radius*.24).addScaledVector(y,Math.cos(angle)*radius*.24)
        b.copy(to).addScaledVector(x,Math.sin(angle)*radius*1.18).addScaledVector(y,Math.cos(angle)*radius*1.18)
          .addScaledVector(e.normal,radius*elev)
        line(a,b,.11*Math.max(.7,size*.45),.008,i%2?tint:cream,k*1.28,.06)
        c.lerpVectors(a,b,.82)
        sprite(c,.62,.48,tint,k*.82,1,angle)
      }
    }
  }

  function draw(e,t,kill=false){
    const {to,normal,blocked,weapon,enemy}=e
    if(to.y<=-2.95)return // The harbour surface supplies its own spray.
    // In a point-blank exchange the silhouette is more useful than an
    // oversized glare. Keep the spray but compress the hot centre.
    const distance=eye.distanceTo(to)
    const view=cockpit?clamp((distance-3.4)/7.8):clamp((distance-2.)/5.5)
    const sniperImpact=weapon===5&&(e.scoped||e.amount>=170)
    // Scale W8 Chest Cannon impact burst to visually match its 7u splash radius.
    const force=kill?2.26:blocked?1.09:weapon===8?3.15:e.surface?(sniperImpact?1.85:1.1):sniperImpact?2.05:Math.min(1.75,.89+.0051*e.amount)
    const scale=.61+.39*view,size=force*scale
    const tint=blocked?enemy?ice:coral:weapon===1?rose:weapon===8?coral:weapon===6?jade:gold
    const power=(e.local?1:.81)*(.52+.48*view)
    const fresh=fading(t,.028,kill?.27:.148)
    const height=to.y-e.ground
    x.crossVectors(normal,Math.abs(normal.y)>.92?north:up).normalize()
    y.crossVectors(x,normal).normalize()
    if(e.surface&&e.markLimit>.04){
      stamp(to,normal,Math.min(1.14*force,e.markLimit),tint,fading(t,.46,1.22),fading(t,.065,.42))
    }
    if(height<3.5&&e.ground> -2.51&&fresh>.01&&normal.y>-.56){
      c.set(to.x,e.ground,to.z)
      stamp(c,up,2.84*size,tint,fresh*.41*power*(1-height*.25),2)
    }
    if(fresh>.01){
      const flash=power*fresh
      const spread=1.18+.77*ease(t/.09)
      sprite(to,size*spread,size*spread*.92,tint,1.45*flash,1,-.38)
      sprite(to,size*3.25,size*.43,cream,1.07*flash,1,.13)
      for(let j=0;j<7;j++){
        const theta=j*2.4+e.seed
        const radius=size*(1.2+seed(e.seed+j)*1.8)*ease((t+.017)/.095)
        a.copy(to).addScaledVector(x,radius*Math.sin(theta)).addScaledVector(y,radius*Math.cos(theta))
        line(to,a,size*.124,.002,j%2?tint:cream,flash*1.72,.34*flash)
      }
    }
    if(t<.34){
      const r=size*(kill?3:1.96)*ease(t/.34)
      const fade=fading(t,.068,.34)
      const spikes=kill?12:blocked?10:8
      // Volumetric shock burst + radial 3D directional spikes (replaces flat 2D rings).
      sprite(to,r*.92,r*.84,blocked?tint:fog,fade*(blocked?.78:.44),blocked?1:2,e.seed*.02+t,t*2.4)
      if(kill)sprite(to,r*1.18,r*1.06,cream,fade*.96,4,e.seed*.04,t*3.1)
      for(let s=0;s<spikes;s++){
        const ang=s*(Math.PI*2/spikes)+e.seed*.31+t*2.2
        const depth=(blocked?.38:.22+.55*seed(e.seed+s+19))*r
        a.copy(to).addScaledVector(x,Math.cos(ang)*r*.28).addScaledVector(y,Math.sin(ang)*r*.28)
        b.copy(to).addScaledVector(x,Math.cos(ang)*r*1.12).addScaledVector(y,Math.sin(ang)*r*1.12)
          .addScaledVector(normal,depth)
        line(a,b,blocked?.12:.095,.008,s%2?(blocked?tint:cream):(kill?cream:tint),fade*1.18,.04)
      }
    }
    if(!blocked&&!kill)signature(e,t,size,power)
    fan(e,t,force,power,kill)
    if(!blocked)detonation(e,t,force,kill,power*(.33+.67*view),scale)
  }

  function shatter(origin,t,power=1,seedOffset=17){
    if(t<0||t>.55)return
    const u=t/.55,fade=power*(1-u*u)
    x.set(1,0,0);y.set(0,1,0)
    sprite(origin,2.4*(.6+u),2.2*(.6+u),ice,fade*1.35,1,u*1.8)
    sprite(origin,3.8*fade+.4,.38*fade+.12,cream,fade*1.2,1,u*.5)
    for(let i=0;i<14;i++){
      const n=seedOffset+i*29
      const ang=i*2.39996+seed(n)
      const elev=(seed(n+1)*2-1)*.9
      const r=Math.sqrt(Math.max(0,1-elev*elev))
      const spd=14+22*seed(n+2)
      v.set(Math.cos(ang)*r,elev,Math.sin(ang)*r).multiplyScalar(spd)
      a.copy(origin).addScaledVector(v,Math.max(0,t-.035))
      b.copy(origin).addScaledVector(v,t)
      line(a,b,.09*(1-u)+.01,.02,i%3?ice:cream,fade*.9,fade*1.45)
      if(i%3===0)chip(b,n,t,.11*(1-u*.4),ice,fade,fade*1.3)
    }
  }

  function parry(origin,t,power=1,seedOffset=31){
    if(t<0||t>.38)return
    const u=t/.38,fade=power*(1-u)**2
    sprite(origin,2.6*(.5+u),2.4*(.5+u),gold,fade*1.6,1,-u*2.4)
    sprite(origin,5.2*(.4+u*.6),.42,cream,fade*1.4,1,.12)
    for(let i=0;i<10;i++){
      const ang=i*(Math.PI*2/10)+seedOffset*.13+t*4
      const dist=(1.1+3.4*ease(u))*(.7+.5*seed(seedOffset+i))
      a.copy(origin)
      b.set(origin.x+Math.cos(ang)*dist,origin.y+Math.sin(ang)*dist*.85,origin.z+Math.sin(ang*1.7)*dist*.5)
      line(a,b,.11,.008,i%2?gold:cream,fade*1.55,.04)
    }
  }

  function backCritBurst(origin,t,power=1,seedOffset=53){
    if(t<0||t>.32)return
    const u=t/.32,fade=power*(1-u)**1.6
    sprite(origin,2.1*(.5+u),1.9*(.5+u),gold,fade*1.5,1,u)
    sprite(origin,3.9,.34,cream,fade*1.35,1,-.25)
    for(let i=0;i<8;i++){
      const ang=i*(Math.PI*2/8)+seedOffset*.21
      const dist=.8+2.9*ease(u)
      a.set(origin.x+Math.cos(ang)*.3,origin.y+Math.sin(ang)*.3,origin.z)
      b.set(origin.x+Math.cos(ang)*dist,origin.y+Math.sin(ang)*dist,origin.z+Math.cos(ang*2)*dist*.4)
      line(a,b,.12,.01,i%2?gold:cream,fade*1.45,.05)
    }
  }

  function podExplosion(origin,t,power=1,seedOffset=71){
    if(t<0||t>.46)return
    const u=t/.46,fade=power*(1-u*u)
    sprite(origin,1.7*(.5+u),1.5*(.5+u),fire,fade*1.3,4,seedOffset*.01,t*2.9)
    sprite(origin,1.3,1.2,mint,fade*.95,1,t)
    for(let i=0;i<10;i++){
      const n=seedOffset+i*17
      const ang=i*2.39996+seed(n)
      const elev=(seed(n+1)*2-1)*.85
      const r=Math.sqrt(Math.max(0,1-elev*elev))
      v.set(Math.cos(ang)*r,elev,Math.sin(ang)*r).multiplyScalar(10+16*seed(n+2))
      a.copy(origin).addScaledVector(v,Math.max(0,t-.03))
      b.copy(origin).addScaledVector(v,t)
      line(a,b,.075,.01,i%2?fire:mint,fade*1.35,.04)
      if(i%3===0)chip(b,n,t,.09,alloy,fade,fade*1.2)
    }
  }

  return {frame,draw,shatter,parry,backCritBurst,podExplosion}
}
