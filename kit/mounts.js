import {graphic,joined,composite} from './handheld'
import * as T from 'three'
import fingers from '../fingers.json'
import fistReview from '../fist-review.json'
import {paired,rearSpread} from './costume'
import {spreadWing} from '../pairing'

const {degToRad,lerp}=T.MathUtils
import {rot,include,wear,isSolo,isWaist,noCap} from './poses'
export const adjustment={
 '*':['展翼',100],A:['轉頭',50],B:null,C:['前裙甲',12],D:['抬肩',14],
 E:['屈肘',31],F:['握拳',7],G:['屈膝',16],H:['腳腕',42],I:['展翼',100],
 J:['展翼',87],K:['腰側角度',0],L:['前端伸展',100],M:['長度',88],
 N:['轉向',46],O:['展翼',100]
}
const angles={
 '*':[18,10],A:[23,8],B:[26,8],C:[27,13],D:[37,14],E:[33,10],F:[28,9],
 G:[38,15],H:[34,25],I:[-154,12],J:[-166,14],K:[41,12],L:[15,21],
 M:[14,8],N:[24,8],O:[-177,9]
}
export function viewAngles({plate,side,part,context,mode}){
 if(graphic({plate,part,mode}))return context?(joined({plate,mode})?[26,-14]:[64,11]):[0,0]
 if(!part&&mode==='twin')return plate==='L'?[64,11]:[26,7]
 if(!part&&mode==='long')return plate==='L'?[26,-14]:[13,4]
 if(!part&&mode==='rear'&&(plate==='*'||context))return [180,-6]
 if(!part&&mode==='leg')return [68,4]
 if(!part&&mode==='rear-clear')return [-111,6]
 if(!part&&mode==='rear')return plate==='K'?[-111,6]:[-155,6]
 if(!part&&plate==='B'&&mode==='ruby')return [51,9]
 if(!part&&plate==='K'&&mode==='glow')return [49,21]
 if(!part&&plate==='K'&&mode!=='detail')return mode==='side'?[43,10]:[64,11]
 if(!part&&plate==='J'&&mode!=='set'&&!context)return [4,18]
 if(!part&&plate==='I'&&['light','loose','release','open','pulse','wake'].includes(mode))return [-173,6]

 if(context){
    const sign=(side==='R'||part?.endsWith('R'))?-1:1
    const yaw=({'F':64,'E':49,'G':39,'H':34,'K':58,'L':47,'N':59})[plate]||16
    return 'IJO'.includes(plate)?[-163,12]:[sign*yaw,11]
 }
 // Frame the exposed crystal, knee inset and palm in the assembled views.
 const assembled={D:[46,12],E:[60,11],F:mode==='fist-review'?[146,12]:[-12,11],G:[26,10]}
 const [yaw,tilt]=(!part&&assembled[plate])||angles[plate]
 const dirs={
    A03:[162,-16],A04:[159,14],A06:[65,9],A07:[116,14],A11:[18,12],
    B13:[158,12],B17:[148,15],B22:[36,38],B23:[36,38],
    C04:[148,14],C07:[148,14],C08:[148,14],C12:[148,14],C13:[148,14],
    D03:[-154,10],D05:[74,19],D07:[145,18],D09:[145,18],D10:[49,41],D11:[74,19],D12:[74,19],
    E17:[141,12],F02:[162,11],F22:[162,11],G06:[153,23],G14:[142,15],G15:[142,12],
    H03:[161,8],H04:[14,-54],H05:[27,-71],H09:[165,11],H10:[24,-63],
    I03:[152,-14],I04:[-152,-14]
 }
 const [u,v]=dirs[part?.slice(0,3)]||[yaw,tilt]
 return [((side==='R'||part?.endsWith('R'))&&plate!=='*'?-1:1)*u,v]
}
export const chosen=include
export function present(o,s){
 if(chosen(o,s))return true
 if(o.id==='L05R'||o.plate==='L'&&composite(s))return false
 if(!s.context||noCap(s,o))return false
 if(s.plate==='K'&&!s.part&&s.mode==='rear-clear'&&o.plate==='L')return false
 if((s.plate==='I'||s.plate==='*')&&!s.part&&['light','open'].includes(s.mode)&&o.mesh.startsWith('Airfoil'))return false
 if(o.plate==='L')return s.plate==='L'&&o.mesh!=='Inlay.R'
 if(o.plate==='M'||o.plate==='O'||o.plate==='N')return false
 if(o.plate==='J'&&s.plate==='O'&&o.mesh.startsWith('Airfoil'))return false
 return true
}
export function mounts(model,manifest){
 const parts=[],joints={}
 const objects={}
 model.traverse(o=>{
    if(o.userData.partId)objects[o.userData.partId]=o
    else if(o.userData.name)joints[o.userData.name]=o
 })
 const byPlate=Object.fromEntries(manifest.plates.map(p=>[p.id,p]))
 for(const entry of manifest.items){
    const mesh=objects[entry.id],anchor=joints[entry.mount]
    if(!mesh||!anchor||mesh.parent!==anchor)throw Error('Missing part '+entry.id)
    const holder=new T.Object3D()
    holder.userData.name=entry.mount
    holder.name=anchor.name
    holder.userData.item=entry
    anchor.add(holder)
    holder.add(mesh)
    const delta=new T.Vector3(...entry.delta)
    const body=new T.Vector3(...byPlate[entry.plate].delta)
    if(entry.side==='R')body.x*=-1
    parts.push({entry,holder,delta,body})
 }
 const rest=new Map(Object.values(joints).map(j=>[j,{p:j.position.clone(),q:j.quaternion.clone(),k:j.scale.clone()}]))
 function pose(state){
   for(const [o,{p,q,k}] of rest){o.position.copy(p);o.quaternion.copy(q);o.scale.copy(k)}
   const {plate:c,context}=state,k=state.bend*.01
   const includes=c==='*'||context
   const set=(n,...a)=>joints[n].quaternion.copy(rot(a))
   const rear=context&&!state.part&&state.mode==='rear'
   const z=['*','I','J','O'].includes(c) ? k : (rear ? rearSpread*.01 : .43)
   if(c==='A')set('Helmet',0,(k-.5)*105,0)
   for(const s of [1,-1]){
      const tag=s===1?'.L':'.R'
      const put=(n,x,y,b)=>set(n+tag,x,s*y,s*b)
      const j=n=>joints[n+tag]
      if(c==='D')put('Shoulder',-5,3,29*k)
      if(c==='E')put('Elbow',-7-90*k,68,-16)
      if(c==='C')put('Skirt',-68*k,0,0)
      if(c==='G')put('Knee',97*k,0,0)
      if(c==='H')put('Ankle',-28+65*k,0,-17)
      if(c==='K'&&!isWaist(state)){
         put('Binder',4-91*k,0,22)
         if(context&&state.mode==='detail')j('Binder').position.x+=s*.010*T.MathUtils.smoothstep(k,.22,.32)
         if(context)j('Cameo').rotateX(degToRad(62*k))
      }
      if(c==='L'&&!paired(state))j('Slide').position.y-=.738*(1-k)
      if(c==='M')j('Bloom').scale.y=.062+.938*k
      if(c==='N')put('Halo',0,(k-.5)*144,0)
      if(!includes){
         if(c==='G'){if(state.mode!=='boot')put('Ankle',0,0,0);put('Thigh',-8,0,0);put('Knee',91*k,0,0)}
         if(c==='H'){put('Thigh',0,0,0);put('Knee',0,0,0);put('Ankle',65*(k-.42),0,0)}
         if(c==='E'){put('Upper arm',0,0,0);put('Elbow',-96*(k-.31),90,0)}
            if(c==='K'&&!isWaist(state))put('Binder',-91*k,0,0)
         if('FKLMN'.includes(c)&&!paired(state)){
            put('Upper arm',-4,2,12);put('Elbow',0,1,-10)
            if(c==='F')put('Wrist',6,2,0)
            if(c==='L'){
               const x=new T.Vector3(0,0,s),y=new T.Vector3(-s*.953,-.303,0).normalize()
               const z=new T.Vector3().crossVectors(x,y)
               const target=new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,z))
               const wrist=j('Wrist')
               wrist.quaternion.copy(wrist.parent.getWorldQuaternion(new T.Quaternion()).invert())
                  .multiply(target).multiply(j('Set').quaternion.clone().invert())
            }
            if(c==='M')put('Wrist',20,5,-13)
         }
      }
      if(c==='F'||c==='N'||c==='O'){
        const amt=c==='F'?k:.08
        const soloFist=c==='F'&&!state.context&&!state.part&&state.mode==='fist-review'
        const closed=soloFist?fistReview:fingers.closed
        for(let f=0;f<5;f++)for(let u=0;u<3;u++){
          const start=fingers.open[f][u],end=closed[f][u]
          put('Finger '+(f+1)+'.'+(u+1),...start.map((v,i)=>lerp(v,end[i],amt)))
        }
      }
      spreadWing(put,z)
   }
   wear(joints,state)
   model.updateMatrixWorld(true)
   for(const {entry,holder,delta,body} of parts){
      holder.visible=present(entry,state)
      if(!holder.visible)continue
      const v=holder.position
      const split=state.split*.01
      if(state.plate==='*'||state.context){
         const amount=chosen(entry,state)?split:0
         const parent=holder.parent
         v.copy(body).multiplyScalar(amount).applyQuaternion(parent.getWorldQuaternion(new T.Quaternion()).invert())
         v.divide(parent.getWorldScale(new T.Vector3()))
         if(state.plate!=='*')v.addScaledVector(delta,amount*.46)
      }else v.copy(delta).multiplyScalar(state.part?0:split)
   }
   model.updateMatrixWorld(true)
 }
 return {parts,pose,joints}
}
