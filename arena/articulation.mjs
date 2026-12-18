import * as T from 'three'

// Each machine shares immutable, compact channels. Only the rigid links are
// evaluated at runtime. All weapons keep their own calibrated local pivots.
export function decodeMotion(source) {
  if(!source)return null
  const clips={}
  const {lattice,rate}=source
  for(const [name,{curves,duration}] of Object.entries(source.actions)){
    const channels=curves.map(([i,k,...data])=>{
      const stride=k===1?5:4
      const keys=[]
      for(let j=0;j<data.length;j+=stride){
        const t=data[j]/rate
        const a=data[j+1]/lattice,b=data[j+2]/lattice,c=data[j+3]/lattice
        const value=k===1?new T.Quaternion(a,b,c,data[j+4]/lattice).normalize():new T.Vector3(a,b,c)
        keys.push({t,value})
      }
      return {i,k,prop:['position','quaternion','scale'][k],keys}
    })
    clips[name]={duration,channels}
  }
  return clips
}

export function applyMotion(clips,bones,name,time){
  const clip=clips?.[name]
  if(!clip)return false
  const t=T.MathUtils.clamp(time,0,clip.duration)
  for(const {i,k,prop,keys} of clip.channels){
    let a=0,b=keys.length-1
    while(b-a>1){
      const m=(a+b)>>1
      if(keys[m].t>t)b=m
      else a=m
    }
    const u=keys[a],v=keys[b],weight=(t-u.t)/(v.t-u.t||1)
    const target=bones[i][prop]
    if(k===1)target.slerpQuaternions(u.value,v.value,weight)
    else target.lerpVectors(u.value,v.value,weight)
  }
  return true
}

export function restore(node,[p,q,s]){
  node.position.copy(p)
  node.quaternion.copy(q)
  node.scale.copy(s)
}
export function blend(node,[p,q,s],alpha) {
  node.position.lerp(p,alpha)
  node.quaternion.slerp(q,alpha)
  node.scale.lerp(s,alpha)
}
export function capture(bones){
  return Object.fromEntries(bones.map(b=>[b.name,[b.position.clone(),b.quaternion.clone(),b.scale.clone()]]))
}
export function record(bones,cache){
  for(const b of bones){
    const [p,q,s]=cache[b.name]
    p.copy(b.position)
    q.copy(b.quaternion)
    s.copy(b.scale)
  }
}
