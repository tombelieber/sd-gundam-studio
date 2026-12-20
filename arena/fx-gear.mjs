import { V,ice,rose,coral,up,ease,clamp,local } from './fx-shapes.mjs'

const samples=9
function ribbon(){
  return {points:Array.from({length:samples},V),times:new Float64Array(samples),head:0,last:-1}
}

export function gear({line,sprite},getAnchor){
  const MAX_SEATS=100, MAX_BLADES=16
  const cuts=Array.from({length:MAX_SEATS*2},ribbon)
  const x=V(),y=V(),a=V(),b=V(),center=V(),tipV=V(),baseV=V()
  // Follow the authored tip, so the ribbon preserves the real sweep of the
  // wrist even when the pilot turns or changes altitude during a combo.
  function blade(p,side,index,t,enemy){
    const trail=cuts[index]
    const tip=getAnchor?.(p.id,side==='R'?'tipR':'tipL',tipV)
    if(!tip){trail.last=-1;return}
    b.copy(tip)
    const base=getAnchor?.(p.id,side==='R'?'bladeR':'bladeL',baseV)
    if(!base||b.distanceToSquared(base)<.16){trail.last=-1;return}
    const tint=enemy?coral:rose
    line(base,b,.092,.067,tint,.83,.56)
    const {times,points}=trail
    if(trail.last<0||t-trail.last>.119||b.distanceToSquared(points[trail.head])>42){
      times.fill(-1)
      trail.head=0
      times[0]=t
      points[0].copy(b)
      trail.last=t
      return
    }
    for(let j=0;j<samples;j++){
      const i=(trail.head+samples-j)%samples
      const k=clamp(1-(t-times[i])/.118)
      if(k<=0||times[i]<0)break
      a.copy(points[i])
      if(a.distanceToSquared(b)>.005){
        line(b,a,.113*k,.094*k,tint,k*.89)
        line(b,a,.38*k,.34*k,tint,k*.23)
      }
      b.copy(a)
    }
    if(t-trail.last>=1/75){
      trail.head=(trail.head+1)%samples
      points[trail.head].copy(tip)
      times[trail.head]=trail.last=t
    }
  }
  function guard(e,t,p){
    if(!p?.hp||!p.guard)return
    const gain=clamp(1-t/.28),tint=e.enemy?coral:ice
    for(let i=0;i<2;i++){
      if(!(e.guard&(1<<i)))continue
      const boss=getAnchor?.(p.id,i?'shieldR':'shieldL',center)
      if(!boss)local(center,p,i?1:-1,1.57,.94)
      else if(boss!==center)center.copy(boss)
      const edge=getAnchor?.(p.id,i?'edgeR':'edgeL',b)
      if(edge&&edge.distanceToSquared(center)>.002)x.subVectors(edge,center).normalize()
      else x.copy(e.right)
      y.crossVectors(e.forward,x).normalize()
      if(y.lengthSq()<.001)y.copy(up)
      const radius=.98*ease(t/.17)
      sprite(center,radius*.85,radius*.85,tint,gain*.68,1)
      for(let j=0;j<6;j++){
        const angle=j*1.047+t*6
        a.copy(center).addScaledVector(x,radius*.45*Math.cos(angle)).addScaledVector(y,radius*.45*Math.sin(angle))
        b.copy(center).addScaledVector(x,radius*1.08*Math.cos(angle)).addScaledVector(y,radius*1.08*Math.sin(angle))
        line(a,b,.052,.008,tint,gain*.92,.08)
        sprite(b,.28,.28,tint,gain*.85,1)
      }
    }
  }
  function update(state,me,t,camera,cockpit){
    let drawn=0
    for(const p of state.players){
      if(!p||p.id<0||p.id>=MAX_SEATS)continue
      const index=p.id*2
      if(p.vacant||p.distant||!p.hp||p.stow||p.weapon!==1||p.guard||(p===me&&cockpit)||
          camera.position.distanceToSquared(p)>110**2||(p!==me&&drawn>=MAX_BLADES)){
        cuts[index].last=cuts[index+1].last=-1
        continue
      }
      drawn++
      const enemy=p.team!==me.team
      blade(p,'R',index,t,enemy)
      blade(p,'L',index+1,t,enemy)
    }
  }
  function clear(){for(const trail of cuts)trail.last=-1}
  return {guard,update,clear}
}
