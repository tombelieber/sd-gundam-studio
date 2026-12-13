import * as T from 'three'
import {shot} from '../director.js'
import {place} from '../lens.js'

const {lerp,smoothstep,degToRad}=T.MathUtils
const V=T.Vector3
// Absolute camera keyframes. All shots use the same deform-free rig.
// time, yaw, elevation, roll, vertical span, distance, target x, target y, target z
const cuts={
 Float:[
  [0,35,5,-1,9.51,21,0,-.15,-.35],[2,8,9,2,8.48,18,0,.05,-.24],[4,-20,3,0,9.08,21,0,-.29,-.56]],
 Crosslight:[
  [0,38,-3,-6,8.9,16,.18,-.25,0],[.71,42,11,-4,6.5,14,.12,.33,.045],
  [.72,24,5,-4,8.23,17,-.4,-.07,.2],[1.32,18,6,6,9.13,20,-.531,-.16,.35],[1.949,-6,1,1,9.34,17,-.1,-.11,.15],
  [1.95,-51,19,14,4.055,13,-.12,1.11,.51],[2.346,-21,13,-2,3.01,12,-.18,1.24,.88],
  [2.35,-29,7,1,8.23,18,.49,-.16,.53],[2.81,-24,4,-7,9.2,18,.71,.021,.48],[4.4,18,5,-1,9.38,21,0,-.23,-.08]],
 Aegis:[
  [0,9,7,-1,8.77,17,0,-.19,.18],[.658,-26,16,13,5.29,13,.24,.75,.42],
  [.67,7,-4,-7,8.094,18,.48,.087,.25],[1.374,17,4,5,9.168,20,.116,-.03,.43],[2.48,39,8,-4,8.841,18,.24,-.14,.16],[3.6,18,6,2,9.05,18,0,-.15,.11]],
 Comet:[
  [0,-14,9,-1,9.97,19,0,.134,.25],[.79,38,-8,6,7.1,15,-.48,.23,-.39],
  [.8,34,-3,-8,8.56,13,-.53,.312,.024],[1.567,12,8,-3,9.3,15,-.23,.1,.22],[2.132,6,9,-16,10.639,18,.12,.39,.23],[2.764,-39,9,8,9.54,18,.57,.031,.33],[3.3,-44,6,9,8.851,17,.31,.09,.05],
  [3.31,26,5,-6,7.6,16,.31,.26,.46],[4.3,12,1,-3,9.173,20,0,-.07,.01]],
 Rose:[
  [0,12,3,-2,8.701,19,0,-.15,-.1],[.679,1,-1,6,7.67,16,-.417,.037,-.28],
  [.68,30,11,-6,9.2,16,0,.166,.452],[1.104,31,1,-11,9.36,17,.01,-.211,.558],[1.665,-13,3,2,8.603,16,-.26,.305,.528],
  [1.67,-38,14,7,8.82,19,.45,.28,.159],[2.339,-22,7,11,9.44,19,.38,-.25,.51],[2.95,3,1,1,9.85,18,.08,-.2,.45],
  [2.96,12,-6,-4,8.64,16,-.42,.026,.32],[4.2,25,4,-1,9.567,19,0,-.22,.2]],
 Aurora:[
  [0,8,-4,-2,9.01,20,0,-.135,0],[.81,27,19,11,5.054,13,.02,.83,-.24],
  [.82,28,21,12,5.098,13,0,.821,-.22],[1.175,19,9,6,12.97,21,0,0,-.18],[1.71,7,-1,-4,18.931,25,0,.19,-.8],[2.56,-18,4,-7,16.82,24,-.05,-.12,-.543],
  [2.57,17,21,-14,5.32,14,-.11,.78,.91],[2.846,28,8,1,4.04,13,-.34,.99,.74],
  [2.85,-20,4,1,15.061,20,0,.075,.102],[3.274,-11,6,5,15.52,23,-.119,0,-.264],[3.935,11,-1,1,16.791,24,.05,-.1,-.611],
  [3.94,166,12,-2,18.57,25,.075,.27,-1.492],[4.396,187,4,1,19.33,25,0,.23,-1.08],[4.78,202,-2,2,18.41,23,0,.17,-.594],
  [4.79,33,-6,6,9.99,18,.1,.137,-.16],[5.7,14,4,0,9.073,20,0,-.045,-.4]],
 Corona:[
  [0,27,8,4,9.67,20,0,0,.11],[1.08,17,17,-7,6.642,14,.054,.48,.155],
  [1.09,154,12,5,8.71,20,0,0,-.595],[1.716,221,-8,-5,10.14,21,0,.218,-1.38],
  [1.72,3,17,-13,4.12,11,.09,1.22,.371],[2.33,-28,4,6,2.491,8.74,.046,1.51,1.348],
  [2.34,39,4,5,8.4,19,-.75,.083,.641],[2.876,25,6,9,9.445,21,-.47,-.12,.37],[3.67,8,1,-4,9.772,20,-.422,-.041,.387],[5,24,4,1,9.522,19,0,-.173,0]]
}
const matched=[
  [26.358, -17.728, -12.271, 103.0, 652.858, 352.108, 20.626, 0.6],
  [29.841, 2.116, -26.935, 158.59, 707.65, 435.269, 14.0, 2.1],
  [28.631, 20.565, 1.914, 242.0, 687.121, 554.455, 27.0, 3.58],
  [5.688, 6.0, 4.254, 76.0, 662.014, 345.718, 26.0, 3.0666667],
  [-27.723, 8.951, 4.513, 126.362, 651.452, 297.005, 14.6591, 5.4166667],
  [-39.0, 23.572, 15.941, 96.0, 724.498, 369.361, 21.622, 6.0833333],
]
export const stillTimes=matched.map(s=>s[7])
export function offset(camera,x=0,y=0) {
 const p=camera.projectionMatrix
 p.elements[8]=x;p.elements[9]=y
 camera.projectionMatrixInverse.copy(p).invert()
}
function compare(camera,t,lock) {
 const which=lock??(t<1.47?0:t<2.758?1:t<3.29?3:t<4.138?2:t<5.763?4:5)
 const [yaw,pitch,roll,scale,x0,y0,d,peak]=matched[which]
 const delta=t-peak
 const window=Math.max(1,1.406/camera.aspect)
 const extra=1+Math.max(.0,Math.abs(delta)-.196)**1.55*(which===2?1.097:which===5?.207:.69)
 place(camera,[0,0,0],yaw+delta*4.7,pitch+delta*1.3,720*window*extra/scale,d,roll+delta*2.6)
 offset(camera,(1-x0/640)*(16/9)/camera.aspect/window/extra,(y0/360-1)/extra/window)
}
export function direct(camera,model,name,t,lock){
 if(name==='Unfurl'){shot(camera,model,t);return}
 if(name==='Arrival'){compare(camera,t,lock);return}
 const sets=cuts[name]
 let i=1
 while(i<sets.length-1&&t>=sets[i][0])i++
 const a=sets[i-1],b=sets[i],progress=T.MathUtils.clamp((t-a[0])/(b[0]-a[0]),0,1)
 const k=b[0]-a[0]<=.02?0:lerp(progress,smoothstep(progress,0,1),.78)
 const [,yaw,pitch,roll,span,d,x,y,z]=a.map((v,j)=>lerp(v,b[j],k))
 // The eight separate blue silhouettes require more headroom during the orbit.
 const orbit=name==='Aurora'&&((t>=.82&&t<2.57)||(t>=2.85&&t<4.79))
 const clearance=orbit?1+.102*smoothstep(t,.82,1.36):1
 const wide=span>6.35?1.27:1.099
 place(camera,[x,y,z],yaw,pitch,span*clearance*Math.max(1,wide/camera.aspect),d,roll)
}
// Compute a small directional hull per rigid shell at load time. No full-mesh scan per frame.
function supports(geometry){
 const xyz=geometry.attributes.position
 const ids=new Set()
 for(let i=0;i<64;i++){
    const z=2*(i+.5)/64-1,r=Math.sqrt(1-z*z),x=r*Math.cos(i*2.39996),y=r*Math.sin(i*2.39996)
    let best=-Infinity,index=0
    for(let j=0;j<xyz.count;j++){
       const dot=xyz.getX(j)*x+xyz.getY(j)*y+xyz.getZ(j)*z
       if(dot>best){index=j;best=dot}
    }
    ids.add(index)
 }
 return [...ids].map(j=>new V().fromBufferAttribute(xyz,j))
}
export function fitting(scene,controls){
 const objects=scene.points.map(mesh=>({mesh,cap:supports(mesh.geometry)}))
 const {model,camera,wings,actor}=scene
 const m=new T.Matrix4(),p=new V()
 let view='orbit'
 function orbit(yaw=20,pitch=5,pose='orbit',distance=20){
    view=pose
    const a=degToRad(yaw),b=degToRad(pitch)
    controls.target.set(0,-.22,0)
    if(pose==='face')controls.target.set(0,1.69,.79).applyMatrix4(actor.nodes['ZGMF-X20A'].matrixWorld)
    if(pose==='back')controls.target.set(0,.11,-.97)
    camera.up.set(0,1,0)
    camera.position.set(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b)).multiplyScalar(distance).add(controls.target)
    controls.update()
 }
 function frame(name,move,light){
   camera.zoom=1;camera.updateProjectionMatrix();camera.updateMatrixWorld()
   if(view==='face'){
      controls.target.set(0,.27,.63).applyMatrix4(actor.nodes.Helmet.matrixWorld)
      camera.lookAt(controls.target);camera.updateMatrixWorld()
   }
   let left=1e5,right=-1e5,upper=-1e5,lower=1e5
   function include(){
     const q=-20/p.z,x=q*p.x,y=q*p.y
     left=Math.min(x,left);right=Math.max(x,right);upper=Math.max(upper,y);lower=Math.min(lower,y)
   }
   if(view==='face'){left=-2.28;right=2.28;lower=-1.98;upper=1.93}
   else if(view==='back'){left=-3.13;right=3.13;lower=-2.76;upper=2.76}
   else if(move){
      const limits={Unfurl:[14.6,12.6],Float:[11.8,9.2],Aurora:[19.7,19.3],Corona:[13.9,11.3],Comet:[14.4,12.5],Rose:[14.8,12.8],Crosslight:[13.41,10.67],Arrival:[14.18,11.2],Aegis:[12.8,10.5]}
      const [w,h]=limits[name]
      left=-w/2;right=w/2;lower=-h/2;upper=h/2
   }else{
      model.updateMatrixWorld(true)
      const inv=camera.matrixWorldInverse.clone()
      inv.elements[14]+=controls.getDistance()-20
      for(const {mesh,cap} of objects){
         if(!mesh.parent.visible||!mesh.visible)continue
         if(name!=='Aurora'&&mesh.parent.name.startsWith('Plume')&&mesh.parent.position.y>6.55)continue
         m.multiplyMatrices(inv,mesh.matrixWorld)
         for(const v of cap){p.copy(v).applyMatrix4(m);include()}
      }
      for(const w of wings)if(w.veil.scale.x>.002&&w.veil.visible){
          p.copy(w.tip).applyMatrix4(w.veil.matrixWorld).applyMatrix4(inv);include()
      }
   }
   const size=Math.max(.5,(upper-lower)*1.066,(right-left)*1.076/camera.aspect)
   camera.zoom=40*Math.tan(degToRad(13))/size
   camera.updateProjectionMatrix()
   offset(camera,(left+right)/size/camera.aspect,(upper+lower)/size)
 }
 return {frame,orbit,get view(){return view}}
}
// Use the available rectangle within the glass controls. Recompute only on a layout change.
export function safeArea(camera,rect){
 const w=innerWidth,h=innerHeight
 const x=camera.projectionMatrix.elements[8],y=camera.projectionMatrix.elements[9]
 const fx=Math.max(56,w-rect.l-rect.r)/w,fy=Math.max(56,h-rect.t-rect.b)/h
 camera.aspect=w/h
 camera.zoom*=fy
 camera.updateProjectionMatrix()
 offset(camera,x*fx+(rect.r-rect.l)/w,y*fy+(rect.t-rect.b)/h)
}
