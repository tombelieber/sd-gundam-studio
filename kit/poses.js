import {boards,graphic,joined,display,composite,longIds} from './handheld'
import * as T from 'three'
import {paired,costume,canUncap} from './costume'

const {degToRad,lerp}=T.MathUtils
export const rot=([x,y,z])=>new T.Quaternion().setFromEuler(new T.Euler(degToRad(x),degToRad(y),degToRad(z),'YZX'))
export const modes={
 '*':[['side','腰側'],['twin','雙持'],['long','連裝'],['rear','掛槍'],['light','光翼'],['loose','離架']],
 L:[...boards,['single','單件'],['twin','雙持'],['long','連裝'],['rear','腰掛']],
 K:[['side','腰側'],['leg','連腿'],['rear-clear','後腰'],['rear','掛雙槍'],['forward','展開'],['inlay','延伸'],['glow','光效'],['detail','單件']],
 I:[['spread','展翼'],['fold','收翼'],['release','分離'],['pulse','噴光'],['wake','展光'],['loose','遠飛'],['open','空架'],['light','光翼']],
 J:[['single','單枚'],['thrust','噴氣'],['glint','聚光'],['ray','發光'],['set','整組']],
 F:[['hand','張手'],['fist-review','握拳']],
 G:[['single','腿部'],['boot','連腳掌']],
}
export const defaultMode=p=>modes[p]?.[0][0]||''
export const isSolo=s=>s.plate==='J'&&!s.part&&s.mode!=='set'&&!s.context
export const isWaist=s=>s.plate==='K'&&!s.part&&s.mode!=='detail'
export const isGroup=s=>isWaist(s)||paired(s)
export const isBack=s=>s.plate==='I'&&!s.part
export const uncovered=s=>s.part?/^J0[1-4]/.test(s.part):['release','pulse','wake','loose','light','open'].includes(s.mode)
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
  if(isBack(state)&&['release','pulse'].includes(state.mode)){
      const k=state.bend*.01
      // Pitch the shells out of plane only after the two stacked pairs clear.
      const free=T.MathUtils.smoothstep(k,.54,1)
      const shells=[[3,.15,2.45,41],[-5.3,-.4,2.25,44],[8.4,.52,1.96,47],[-15.7,-.23,2.13,42]]
      for(const side of [1,-1]){
        const tag=side>0?'.L':'.R'
        for(const [pair,swing,close] of [[0,1,5],[1,8,0]]){
          // Turn the shared bridge while keeping the cover on its original axis.
          const sweep=side*degToRad(swing*k-26*(1-k)**2)
          joints['Leaf'+pair+tag].rotateZ(-sweep)
          joints['Crest'+pair+tag].rotateZ(sweep)
          for(const i of [pair*2,pair*2+1]){
            joints['Fan'+i+tag].rotateZ(side*(i%2?1:-1)*degToRad(close*k))
            const [turn,x,y,pitch]=shells[i]
            const cap=joints['Plume'+i+tag]
            cap.quaternion.copy(rot([pitch*free,0,-side*turn*k]))
            cap.position.set(side*x*k,lerp(2.15,y,k),lerp(.35,.46,free))
          }
        }
      }
  }else if(['release','pulse','wake'].includes(state.mode)&&!state.part){
      // Preserve the two paired fans. The blue shells float just inside each fork.
      const tilt=5.3+6.7*state.bend*.01
      for(const side of [1,-1])for(let i=0;i<4;i++){
        const cap=joints['Plume'+i+(side>0?'.L':'.R')]
        cap.quaternion.copy(rot([0,0,side*(i%2?1:-1)*tilt]))
        cap.position.set(0,2.15,-.49).applyQuaternion(cap.quaternion)
      }
  }
  if(state.mode==='loose'&&!state.part){
      for(const tag of ['.L','.R'])for(let n=0;n<4;n++){
        const v=joints['Plume'+n+tag]
        v.position.y+=6.864+.73*(n%2)
        v.position.z+=.967*(n-1.5)
        v.position.x+=(n%2?.427:-.256)*(tag==='.L'?1:-1)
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
       bind.position.set(s*.344,-.436,-1.249)
       bind.quaternion.copy(rot([4,0,s*6])).multiply(rot([0,s*90,0]))
       j('Cameo').quaternion.copy(rot([90,0,0]))
       if(state.mode==='rear-clear')continue
       // Accessory remains a single mesh family. Solve the wrist-relative transform in pelvis space.
       const p=j('Set')
       const q=rot([178.5,s*6,s*13.25])
       const at=new T.Vector3(s*1.269,-.297,-.556)
       const dst=new T.Matrix4().compose(at,q,new T.Vector3(1,1,1))
       hip.updateWorldMatrix(true,false)
       p.parent.updateWorldMatrix(true,false)
       const rel=p.parent.matrixWorld.clone().invert().multiply(hip.matrixWorld).multiply(dst)
       rel.decompose(p.position,p.quaternion,p.scale)
       j('Slide').position.y-=.738
       j('Clasp').quaternion.copy(rot([-84,0,0]))
    }else if(waist){
       if(!state.context){
          if(state.mode==='side'||state.mode==='forward'){
             j('Skirt').quaternion.copy(rot([-8.4,s*4.7,-s*2]))
          }
          if(state.mode==='side'){
             bind.position.set(s*.939,-.031,.007)
             bind.quaternion.copy(rot([0,-s*3,s*13.6]))
          }else if(extended(state)){
             bind.position.set(s*1.046,-.055,.012)
             bind.quaternion.copy(rot([0,-s*1.5,s*6]))
          }
       }
       if(extended(state)){
          j('Sash').quaternion.copy(rot([-90,0,0]))
          j('Return').quaternion.copy(rot([90,0,0]))
          j('Offset').position.y=state.mode==='forward'?-.379:-.519
       }
    }
  }
}
