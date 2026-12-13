import {pendantSpread,pendantFull} from '../parts/silhouette.json'
import {playlist,graphic,joined,display,composite,longIds} from './handheld'
import * as T from 'three'
import {paired,costume,canUncap} from './costume'

import {rail} from '../wing/rail'

const {degToRad}=T.MathUtils
export const rot=([x,y,z])=>new T.Quaternion().setFromEuler(new T.Euler(degToRad(x),degToRad(y),degToRad(z),'YZX'))
export const modes={
 '*':[['side','腰側'],['twin','雙持'],['long','連裝'],['rear','掛槍'],['light','光翼'],['loose','離架']],
 B:[['ready','胸甲'],['ruby','紅光束']],
 L:[...playlist,['single','單件'],['twin','雙持'],['long','連裝'],['rear','腰掛']],
 K:[['side','腰側'],['leg','連腿'],['rear-clear','後腰'],['rear','掛雙槍'],['forward','展開'],['inlay','延伸'],['glow','光效'],['detail','單件']],
 I:[['spread','展翼'],['fold','收翼'],['release','分離'],['pulse','噴光'],['wake','展光'],['loose','遠飛'],['open','空架'],['light','光翼']],
 J:[['single','單枚'],['thrust','噴氣'],['glint','聚光'],['ray','發光'],['plasma','粉紅光刃'],['set','整組']],
 F:[['hand','張手'],['fist-review','握拳']],
 G:[['single','腿部'],['boot','連腳掌']],
}
export const defaultMode=p=>modes[p]?.[0][0]||''
export const isSolo=s=>s.plate==='J'&&!s.part&&s.mode!=='set'&&!s.context
export const isWaist=s=>s.plate==='K'&&!s.part&&s.mode!=='detail'
export const isGroup=s=>isWaist(s)||paired(s)
export const isBack=s=>s.plate==='I'&&!s.part
export const noCap=(s,o)=>s.bare&&canUncap(s)&&o.id.startsWith('K02')
export const extended=s=>['forward','inlay','glow'].includes(s.mode)
export function include(o,s){
  if(noCap(s,o))return false
  if(s.part)return o.id===s.part
  if(composite(s)&&o.plate==='L')return longIds.includes(o.id)
  if(o.id==='L05R')return false
  if(graphic(s))return o.plate==='L'&&o.mesh!=='Inlay.R'
  if(o.mesh==='Inlay.R')return false
  if((s.plate==='J'&&s.mode!=='set'))return o.id==='J05L'
  if(s.plate==='G'&&s.mode==='single')return (o.plate==='G'||o.id.startsWith('H06'))&&o.side===s.side
  if(s.plate==='G'&&s.mode==='boot')return 'GH'.includes(o.plate)&&o.side===s.side
  if(paired(s))return (s.mode==='rear'?'CGHKL':'FL').includes(o.plate)
  if(isWaist(s))return (s.mode==='rear'?'CGHKL':['leg','rear-clear'].includes(s.mode)?'CGHK':'CK').includes(o.plate)
  if(s.plate==='*'||isBack(s)){
    const field=['light','wake','loose'].includes(s.mode)
    if(o.plate==='O')return field
    if(o.mesh.startsWith('Airfoil')&&['open','light'].includes(s.mode))return false
    if(isBack(s))return 'IJ'.includes(o.plate)
    return !['M','N'].includes(o.plate)
  }
  return o.plate===s.plate&&(!s.side||!o.side||s.side===o.side)
}
export function wear(joints,state){
  costume(joints,graphic(state)?{...state,mode:joined(state)?'long':'twin'}:state,rot)
  display(joints,state)
  if(state.part==='L05R')joints['Panorama.R'].scale.setScalar(1)
  const waist=isWaist(state)||(paired(state)&&state.mode==='rear')
  if(isSolo(state)){
     const tip=joints['Plume0.L']
     tip.parent.updateWorldMatrix(true,false)
     const q=tip.parent.getWorldQuaternion(new T.Quaternion()).invert()
     tip.quaternion.copy(q).multiply(rot([0,0,-67]))
  }
  // Hold the same slide, departure and free-flight poses as the animation.
  // The bend dial operates the wing alone. Light needs room beyond the heel.
  const gate=({release:1,pulse:1.32,wake:1.67,loose:1.8})[state.mode]
  if(gate&&!state.part){
      for(const side of [1,-1])for(let i=0;i<4;i++){
        const cap=joints['Plume'+i+(side>0?'.L':'.R')]
        const {offset,attitude}=rail(i,side,gate)
        cap.quaternion.copy(attitude)
        cap.position.copy(offset)
      }
  }
  if(!waist&&state.plate!=='*')return
  const hip=joints.Pelvis
  const rear=state.mode==='rear'||state.mode==='rear-clear'
  for(const s of [1,-1]){
    const tag=s===1?'.L':'.R',j=n=>joints[n+tag]
    const bind=j('Binder')
    if(rear){
       // Both grey pendants change parents in projection only. Keep a single bilateral pair.
       // Keep the highest trim below the backpack on all three rear views.
       bind.position.set(s*.59,-.354,-1.06)
       bind.quaternion.copy(rot([5.5,0,-s*3])).multiply(rot([0,s*90,0]))
       j('Cameo').quaternion.copy(rot([90,0,0]))
       if(state.mode==='rear-clear')continue
       // Accessory remains a single mesh family. Solve the wrist-relative transform in pelvis space.
       const p=j('Set')
       const q=rot([156,-s*18,s*17])
       const at=new T.Vector3(s*1.415,-.041,-1.24)
       const dst=new T.Matrix4().compose(at,q,new T.Vector3(1,1,1))
       hip.updateWorldMatrix(true,false)
       p.parent.updateWorldMatrix(true,false)
       const rel=p.parent.matrixWorld.clone().invert().multiply(hip.matrixWorld).multiply(dst)
       p.position.setFromMatrixPosition(rel)
       p.quaternion.setFromRotationMatrix(rel).normalize()
    }else if(waist){
       if(!state.context){
          if(state.mode==='side'||state.mode==='forward'){
             j('Skirt').quaternion.copy(rot([-8.4,s*4.7,-s*2]))
          }
          if(state.mode==='side'){
             bind.position.set(s*1.064,-.145,.007)
             bind.quaternion.copy(rot([0,-s*3,s*13.6]))
          }else if(extended(state)){
             bind.position.set(s*1.155,-.055,.012)
             bind.quaternion.copy(rot([0,-s*1.5,s*6]))
          }
       }
       if(extended(state)){
          if(state.context)bind.position.x=s*1.155
          j('Sash').quaternion.copy(rot([-90,0,0]))
          j('Return').quaternion.copy(rot([90,0,0]))
          j('Offset').position.y=state.mode==='forward'?-pendantSpread:-pendantFull
       }
    }
  }
}
