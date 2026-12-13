import * as T from 'three'
import {mounts} from '../kit/mounts'
import {rot} from '../kit/poses'
import {spreadWing} from '../pairing'
import fan from '../fans.json'
import {rail} from './rail'
import {makePrism,field,solo} from './choreography'
import {v,point,ice} from './flow'
import {ramp} from './score'
const {sin,cos,PI}=Math
export const hingeDepth=1.536

// Identical poses are sampled by the interactive renderer and Blender exporter.
export function mountWing(scene,model,manifest,finish,effects){
 const {parts,pose,joints}=mounts(model,manifest)
 pose({plate:'I',mode:'spread',bend:100,split:0,context:true})
 const rig=new T.Group()
 rig.add(model);scene.add(rig)
 model.position.sub(joints.Backpack.getWorldPosition(v()))
 model.position.z+=hingeDepth
 finish?.(model)
 const neighbours=parts.filter(({entry,holder})=>holder.visible&&!['I','J','O'].includes(entry.plate))
 const wings=[]
 for(const side of [1,-1])for(let i=0;i<4;i++){
    const key=i+(side>0?'.L':'.R')
    const w={i,side,index:wings.length,node:joints['Fan'+key],veil:joints['Veil'+key],carrier:joints['Plume'+key]}
    // The same eight GLB pivots pass from joint space into free flight.
    scene.add(w.carrier)
    wings.push(w)
 }
 const identity=new T.Quaternion()
 const prism=makePrism(scene)
 function install(s,t){
    const {k,gate,light,power,burst,bank}=s
    const stress=s.id==='launch'?0:s.stress
    rig.rotation.set(-.013*power+.053*stress,.012*power*sin(2.4*t),bank)
    rig.position.set(.067*power*cos(1.94*t),.14*power*sin(t*2.8)+.071*stress,power*.52+stress*.18)
    for(const side of [1,-1]){
       const tag=side>0?'.L':'.R'
       const put=(n,x,y,z)=>{
          if(n==='Dorsal')y+=stress*2.3
          joints[n+tag].quaternion.copy(rot([x,side*y,side*(z+stress*1.91)]))
       }
       spreadWing(put,k,s.aperture)
       // Swing about the local cross-pin. Every tip moves towards -Z even
       // for a downward-pointing leaf. Rigid shoes, pods and light travel together.
       const aft=(12.2+.52*sin(4.2*t))*Math.pow(power,.74)*PI/180
       for(let i=0;i<4;i++){
          joints['Fan'+i+tag].rotateX(-aft*(1-.135*(i%2)))
       }
    }
    rig.updateMatrixWorld(true)
    for(const w of wings){
       const {i,side,node,veil,carrier:o,index}=w
       const bias=(i*.029+(side===1?0:.017))
       const {release,u,offset,attitude}=rail(i,side,gate)
       const lift=sin(PI*u)
       o.position.copy(offset.applyMatrix4(node.matrixWorld))
       o.quaternion.copy(node.getWorldQuaternion(identity)).multiply(attitude)
       o.visible=gate<1.999
       o.updateMatrixWorld(true)
       const progress=ramp(light,bias*1.88,.79+bias*1.86)
       const reach=progress*(1+.037*sin(t*4.4+index*1.84)+.16*power)+.065*sin(PI*progress)
       // Four down-facing tips on each side remain optically separate.
       const width=(.58+.42*k)*Math.pow(progress,.71)
       veil.scale.set(Math.max(.001,width),Math.max(.001,reach*(.82+.18*k)),Math.max(.001,progress))
       // The hinge already banks under load. Keep the light in the leaf plane.
       veil.quaternion.identity()
       veil.updateMatrixWorld(true)
       if(o.visible&&release>.01)effects.exhaust(w,release*(.136+lift*.862+burst*.28),t,.97*lift)
       if(progress>.002){
          const root=point(veil,0,.03,0)
          effects.glow(root,1.09,ice,.38*progress+burst*.56,t)
          const depth=fan.extent[i]
          const sideX=-side*fan.flank[i]
          for(let m=0;m<22;m++){
             const u=(m*.61803+t*(.318+.231*cos(m+index))+index*.33)%1
             const x=sideX*(.2+.59*sin(7.33*m+index+u*2.2)*(1-u*.69))
             const z=.18*(1-.78*u)*cos(m*4.83+index+u*3.24)
             const a=point(veil,x,u*depth,z),b=point(veil,x*.98,(u+.007+.021*(m%3))*depth,z*.984)
             effects.segment(a,b,.006+.004*(m%3),[.58,.94,1.21],sin(u*PI)*progress*.79,0)
          }
       }
    }
    effects.drive(joints,s,t)
 }
 function update(s,clock,{context,seed}){
    const pack=s.shot==='pack'
    for(const p of neighbours)p.holder.visible=!!context
    rig.visible=pack;prism.visible=false
    let flash=0
    if(pack)install(s,clock)
    else{
       for(const w of wings)w.carrier.visible=false
       if(s.shot==='single')solo(wings,effects,s,clock)
       else flash=field(wings,effects,prism,s,clock,seed)
    }
    return {flash}
 }
 return {update,wings,joints,rig,prism,parts}
}
