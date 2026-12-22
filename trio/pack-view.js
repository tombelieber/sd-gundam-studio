import {Box3,Vector3} from 'three'

// Motion bounds in model space. A single start-frame box misses the deck
// under the boots, the light outside the steel, and the outbound launch arc.
// [width, height, depth, centre Y, centre Z, centre X]
const frames={
 destiny:{
  folded:[8.4,5.6,1.6,-.32,-1.2],idle:[8.4,5.4,1.6,0,-1.2],
  spread:[10.4,6.4,1.6,.68,-1.2],light:[19,11.4,3.8,1.32,-1.65],
  dash:[20,13.3,7,1.6,-.48],flip:[20.3,19.2,7,.5,-.42],
  blast:[17.2,16.5,13,1.7,0],flight:[11.4,8.8,7,1.44,-.2],
  arrival:[11.4,9.4,8.6,1.58,1],reel:[20,14,8,1,0]
 },
 'infinite-justice':{
  idle:[6.3,5.8,1.6,0,-1.2],spread:[9.4,5.5,1.6,0,-1.2],
  lifted:[10.7,6.6,6.5,.96,-3.82,-1.55],hyper:[9,7.7,8.9,-1.1,-1.9],
  sweep:[15.3,12.5,15.6,-.8,.6],ride:[9.8,9.4,9.8,-.12,-2,-.4],
  fatum:[10.5,9.8,9.8,0,-2],flip:[10.2,10,5,.45,-.52],
  reel:[14,12.3,15.6,-.8,.62]
 },
 legend:{
  idle:[6.5,6.9,3.4,1.45,-1.14],disc:[7.2,6.9,3.4,1.5,-1.14],
  raised:[7.2,7.6,5.8,1.72,-1.76],formation:[11.6,11.1,7.3,1.65,.55],
  waist:[8.4,9.2,6.7,.74,.24],spikes:[9,9.3,11.5,1.74,3.54],
  mounted:[7.5,8.4,8.6,1.72,.65],crossFire:[10.4,8.6,6.5,.84,.1],
  dragoon:[10.4,9.6,6.9,1.4,.24],legendEx:[16,13,11,1.16,1.5],
  flight:[8.4,8.8,6.3,1.39,-.22],dash:[8,8.4,7,1.5,0],arrival:[9,8,8,1.26,.89],
  flip:[11.2,10,6,.7,-.45],reel:[11.8,11.4,13.4,1.58,2.23]
 }
}
const carrier=['hyper','ride','sweep','fatum']
const front=['formation','waist','spikes','mounted','crossFire','dragoon','legendEx']

export function packView({unit,app,o,redraw}){
 const box=new Box3(),centre=new Vector3(),span=new Vector3(),nose=new Vector3()
 const target=new Vector3()
 let pod=-1
 function midpoint(r){
  r.n['Tip'+pod].getWorldPosition(nose)
  r.n['Tail'+pod].getWorldPosition(centre).lerp(nose,.5)
 }
 function track(r){
  if(pod<0||o.cinema)return
  midpoint(r)
  nose.subVectors(centre,target)
  app.controls.target.add(nose)
  app.camera.position.add(nose)
  target.copy(centre)
 }
 function frame(id,keepAngle=false){
  const mounted=!o.plates
  const flying=unit==='infinite-justice'&&carrier.includes(id)
  const facing=front.includes(id)||flying
  let yaw=facing?.58:2.79,pitch=flying?.46:.18
  if(id==='lifted'){yaw=2.65;pitch=.44}
  if(id==='spikes'){yaw=1.02;pitch=.35}
  if(id==='sweep'){yaw=.38;pitch=.36}
  if(id==='reel'&&unit!=='destiny'){yaw=.46;pitch=.32}
  if(keepAngle){
   yaw=app.controls.getAzimuthalAngle()
   pitch=Math.PI/2-app.controls.getPolarAngle()
  }
  if(pod>=0){
   midpoint(app.r)
   target.copy(centre)
   span.setScalar(pod<2?3.28:2.17)
   if(!keepAngle){yaw=(pod%2?-1:1)*1.08;pitch=.26}
  }else{
   const set=frames[unit]
   const [x,y,z,cy,cz,cx=0]=set[id]||(id==='wingedge'?set.spread:[10,8.2,7,1,.1])
   span.set(x,y,z);centre.set(cx,cy,cz)
  }
  box.setFromCenterAndSize(centre,span)
  if((mounted||o.explode>0)&&pod<0)box.union(app.parts.bounds())
  app.view(yaw,pitch,1,false,box)
  redraw()
 }
 function focus(i,id){
  o.cinema=false
  pod=i
  frame(id)
 }
 return {frame,focus,track,release(){pod=-1},get pod(){return pod}}
}
