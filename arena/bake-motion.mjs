// Cook gameplay-space articulation, independent of mesh and source formats.
// Collapse unchanged links, then retain enough bends to keep contacts and the
// small gun, latch and finger movements intact. Never distribute source tracks.
import { Quaternion } from 'three'

const lattice=65536
const rate=60
const precision=[.00028,.00041,.00016]
const Qa=new Quaternion(),Qb=new Quaternion(),Qc=new Quaternion()
function simplify(rows,channel,tolerance) {
  const q=channel===1
  const end=rows.length-1
  const keep=new Uint8Array(end+1)
  keep[0]=keep[end]=1
  const work=[[0,end]]
  while(work.length){
    const [a,b]=work.pop()
    if(b-a<2)continue
    let worst=tolerance,split=0
    const u=rows[a],v=rows[b]
    if(q){Qa.fromArray(u).normalize();Qb.fromArray(v).normalize()}
    for(let j=a+1;j<b;j++){
      const t=(j-a)/(b-a),r=rows[j]
      const error=q
        ?Qc.slerpQuaternions(Qa,Qb,t).angleTo(qValue.fromArray(r).normalize())
        :Math.max(Math.abs(u[0]+(v[0]-u[0])*t-r[0]),Math.abs(u[1]+(v[1]-u[1])*t-r[1]),
          Math.abs(u[2]+(v[2]-u[2])*t-r[2]))
      if(error>worst){worst=error;split=j}
    }
    if(split){
      keep[split]=1
      work.push([a,split],[split,b])
    }
  }
  const curve=[]
  for(let i=0;i<=end;i++)if(keep[i]){
    curve.push(i,...rows[i].map(v=>Math.round(v*lattice)))
  }
  return curve
}
const qValue=new Quaternion()
const ranges=[[0,3],[3,7],[7,10]]
// A rotating parent can move a detached weapon many times farther than
// an attached part. Tighten only those ancestors, only for the affected clip.
function longArms(poses,parents) {
  const precise=new Set()
  for(const [i,parent] of parents.entries()){
    if(parent<0||precise.has(parent))continue
    if(poses.some(frame=>{
      const [x,y,z]=frame[i]
      return x*x+y*y+z*z>144
    })){
      for(let j=parent;j>=0;j=parents[j])precise.add(j)
    }
  }
  return precise
}
function cook(poses,rest,parents) {
  const precise=longArms(poses,parents)
  const curves=[]
  for(let i=0;i<rest.length;i++){
    for(let c=0;c<3;c++){
      const [lo,hi]=ranges[c]
      const samples=poses.map(frame=>frame[i].slice(lo,hi))
      if(!samples.some(s=>s.some((v,j)=>Math.abs(v-rest[i][lo+j])>1e-5)))continue
      if(!samples.every(s=>s.every(Number.isFinite)))throw Error('Bad animation channel')
      const curve=simplify(samples,c,c===1&&precise.has(i)?.000045:precision[c])
      curves.push([i,c,...curve])
    }
  }
  return {duration:(poses.length-1)/rate,curves}
}

export function bakeActions(actor,read,rest,parents=[],clipNames=null) {
  const actions={}
  const sourceClips=actor?.clips||{}
  const names=Array.isArray(clipNames)&&clipNames.length
    ? clipNames
    : Object.keys(sourceClips)
  for(const name of names){
    const source=sourceClips[name]
    if(!source)continue
    const frames=[]
    const endFrame=Math.max(1,Math.round(source.duration*rate))
    for(let i=0;i<=endFrame;i++){
      actor.sample(name,i/rate)
      frames.push(read())
    }
    actions[name]=cook(frames,rest,parents)
  }
  return {actions,lattice,rate}
}

export function bakeClipSamples(samplesByClip,rest,parents=[]) {
  const actions={}
  for(const [name,frames] of Object.entries(samplesByClip||{})){
    if(!Array.isArray(frames)||frames.length<2)continue
    actions[name]=cook(frames,rest,parents)
  }
  return {actions,lattice,rate}
}
