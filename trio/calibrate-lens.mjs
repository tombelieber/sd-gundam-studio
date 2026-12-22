// node trio/calibrate-lens.mjs <input rigs> > trio/lens-next.json
// Inspect and compare before replacing lens.json. Units are sampled
// sequentially to bound memory, independently of the GPU renderer.
import {Vector3} from 'three'
import {reach} from './reach.js'
import {kitModes,kitShot,pairedPlate,letters} from './kit-catalog.js'
import {fitAssembly} from './framing.js'
import {fixture,units} from './lens-fixture.mjs'

function ease(samples,column){
 const values=samples.map(p=>p[column])
 const lead=Math.exp(-1.53/30),tail=Math.exp(-1.33/30)
 for(let i=values.length-2;i>=0;i--)values[i]=Math.max(values[i],values[i+1]*lead)
 for(let i=1;i<values.length;i++)values[i]=Math.max(values[i],values[i-1]*tail)
 // A narrow peak still needs room in the preceding 5 ticks. Match the
 // triangular smoothing window without losing the peak.
 const hold=values.map((_,i)=>Math.max(...values.slice(Math.max(0,i-5),i+6)))
 return hold.map((_,i)=>{
  let v=0
  for(let j=-4;j<=4;j++)v+=(5-Math.abs(j))*hold[Math.min(hold.length-1,Math.max(0,i+j))]
  return v/25
 })
}
function thin(samples){
 const stable=[0,1,2,3].every(c=>{
  const series=samples.map(s=>s[c]),max=Math.max(...series)
  return (max-Math.min(...series))/Math.max(.004,max)<.1
 })
 if(stable)return
 const data=[0,1,2,3].map(i=>ease(samples,i))
 const keys=[]
 function append(i){keys.push(i,...data.map(series=>Math.round(series[i]*10000)))}
 function visit(i,j){
  let peak=0,at
  for(let k=i+1;k<j;k++){
   const u=(k-i)/(j-i)
   for(const s of data){
    const error=Math.abs(s[i]*(1-u)+s[j]*u-s[k])/Math.max(.018,s[k])
    if(error>peak){peak=error;at=k}
   }
  }
  if(peak<.044)append(i)
  else{visit(i,at);visit(at,j)}
 }
 visit(0,samples.length-1)
 append(samples.length-1)
 return keys
}

async function calibrate(unit,root){
 const {pose,actions,byId,o,camera,model,parts,scene}=await fixture(unit,root)
 const sample=reach(camera,parts,scene,o)
 const plan={},center=new Vector3()
 const round=x=>Math.max(0,Math.round(x*1e5)/1e5)
 function scan(plate,side,list){
  const full=plate==='*',shot=kitShot(unit,plate,side)
  Object.assign(o,{plates:shot.plates,side,armOnly:shot.armOnly,kitJoints:shot.kitJoints})
  const {yaw,pitch}=full?{yaw:.28,pitch:.105}:shot
  pose(byId('idle'),0)
  const fit=full?fitAssembly(scene,model,yaw,pitch,26):null
  const dist=full?fit.radius*1.11:18
  const ray=new Vector3().setFromSphericalCoords(dist,Math.PI/2-pitch,yaw)
  for(const clip of list){
   const path=[]
   for(let i=0;i<=Math.ceil(clip.duration*30);i++){
    pose(clip,Math.min(clip.duration,i/30))
    if(full)center.copy(fit.focus)
    else parts.bounds().getCenter(center)
    camera.position.copy(center).add(ray)
    camera.lookAt(center)
    const {left,right,top,bottom,near}=sample({})
    if(![left,right,top,bottom,near].every(Number.isFinite)||near>=-.18)throw Error([unit,plate,side,clip.id,i,near].join('/'))
    path.push([round(-left),round(right),round(-bottom),round(top)])
   }
   const keys=thin(path)
   if(keys)plan[plate+side+'/'+clip.id]=keys
  }
 }
 scan('*','',actions)
 for(const p of letters){
  for(const s of (pairedPlate(unit,p)?['L','R','']:[kitShot(unit,p).side])){
   scan(p,s,kitModes(unit,p,s,actions))
  }
 }
 return plan
}
const table={}
for(const unit of units)table[unit]=await calibrate(unit,process.argv[2])
console.log(JSON.stringify(table))
