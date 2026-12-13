import * as T from 'three'
import {pendantFull} from '../parts/silhouette.json'
import fan from '../fans.json'
import {spreadWing} from '../pairing'

const {degToRad:radians,lerp}=T.MathUtils
const turn=(x,y,z)=>new T.Quaternion().setFromEuler(new T.Euler(radians(x),radians(y),radians(z),'YZX'))
const zero=[0,0,0]
const paired=(name,s)=>name+(s>0?'.L':'.R')
import pose from '../fingers.json'
export const digit=(s,f,j)=>paired('Finger '+(f+1)+'.'+(j+1),s)
function flex(s,f,j,k){
 const a=pose.open[f][j], b=pose.closed[f][j]
 return turn(...a.map((v,i)=>lerp(v,b[i],k)*(i?s:1)))
}
export const menus=[
 ['軀幹', [['Helmet','頭部'],['ZGMF-X20A','機身'],['Pelvis','腰部'],['Skirt link','腰帶中央'],['Backpack','背包']]],
 ['肩臂', [['Shoulder','肩甲'],['Upper arm','上臂'],['Elbow','手肘'],['Guard','前臂甲'],['Halo','光盾'],['Wrist','手腕'],['Set','手持裝置'],['Slide','前端滑軌'],['Clasp','握位'],['Extension.R','長版延伸件 · 右'],['Petal','緋光 · 握位'],['Bloom','緋光 · 光刃']]],
 ['腰腿', [['Binder','腰側裝置'],['Sash','前片'],['Offset','延伸外甲'],['Return','後片'],['Cameo','圓座'],['Trim','劍柄'],['Skirt','前裙甲'],['Rear flap','後裙甲'],['Thigh','大腿'],['Knee','膝部'],['Ankle','腳腕']]],
 ['背翼', [['Dorsal','雙層翼軸'],['Leaf0','內翼組'],['Leaf1','外翼組'],...[0,1,2,3].flatMap(i=>[['Plume'+i,'藍翼 '+(i+1)],['Veil'+i,'光翼 '+(i+1)]])]],
 ['手指', ['食指','中指','無名指','尾指','拇指'].flatMap((f,i)=>[0,1,2].map(j=>['Joint'+i+j,f+' · '+['指根','中節','指尖'][j]]))]
]
const center=new Set([...menus[0][1].map(o=>o[0]),'Extension.R'])
export function resolve(part,s){
 if(center.has(part))return part
 if(part.startsWith('Joint'))return digit(s,+part[5],+part[6])
 return paired(part,s)
}
function copy(node){return [node.position.clone(),node.quaternion.clone(),node.scale.clone(),node.visible]}
function restore(node,[p,q,s,v]){
 node.position.copy(p);node.quaternion.copy(q);node.scale.copy(s);node.visible=v
}
export function joints({actor,wings}){
 const {nodes}=actor,save=new Map(),angles=new Map(),travel=new Map(),toggles=new Map(),grip=new Map()
 let fold=null
 function watch(key){
    const node=typeof key==='string'?nodes[key]:key
    if(!node)throw Error('Missing control '+key)
    if(!save.has(node))save.set(node,copy(node))
    return node
 }
 function release(){
   for(const [node,baseline] of save)restore(node,baseline)
   save.clear()
 }
 // Only regenerate paths when an altered pivot can affect that trail.
 function pathKey(entries){
   if(!angles.size&&!travel.size&&!toggles.size&&fold===null)return ''
   const links=new Set()
   for(const {name} of entries)for(let ob=nodes[name];ob;ob=ob.parent)links.add(ob)
   const paths=[]
   if(fold!==null&&entries.some(e=>e.name.startsWith('Plume')||e.name.startsWith('Fan')))paths.push(fold)
   for(const m of [angles,travel,toggles])for(const [key,value] of m)if(links.has(nodes[key]))paths.push(key,value)
   return paths.join('/')
 }
 function opening(){
   if(fold!==null)return 1-fold
   let sum=0
   for(const w of wings){
      const a=w.leaf.quaternion.angleTo(w.fold)
      const b=w.leaf.quaternion.angleTo(w.open)
      sum+=a/(a+b)
   }
   return sum/wings.length
 }
 function clear(){
    release()
    for(const m of [angles,travel,toggles,grip])m.clear()
    fold=null
 }
 function pose(illuminate=false){
   if(fold!==null){
     for(const s of [-1,1])spreadWing((name,x,y,z)=>watch(paired(name,s)).quaternion.copy(turn(x,s*y,s*z)),1-fold)
     for(const w of wings){
       const blade=watch(w.carrier)
       blade.position.set(0,fan.socket,0);blade.quaternion.identity()
       watch(w.veil).scale.setScalar(.0001)
     }
   }
   if(illuminate)for(const w of wings)watch(w.veil).scale.setScalar(1)
   for(const [s,k] of grip){
     for(let f=0;f<5;f++)for(let j=0;j<3;j++){
       watch(digit(s,f,j)).quaternion.copy(flex(s,f,j,k))
     }
   }
   for(const [n,rot] of angles)watch(n).quaternion.multiply(turn(...rot))
   for(const [n,v] of travel)watch(n).position.y+=v
   for(const [n,k] of toggles)watch(n).scale.setScalar(k?1:.0001)
   for(const w of wings)if(w.veil.scale.x>.001&&w.carrier.position.y<fan.socket+.01)watch(w.carrier).visible=false
 }
 const angleFor=n=>angles.get(n)??zero
 function read(n){return {rot:angleFor(n),slide:travel.get(n)??0,shown:!!(toggles.get(n)??(nodes[n].scale.x>.01))}}
 function rotate(n,axis,v){
   const a=angleFor(n).slice()
   a[axis]=v
   if(a.every(t=>Math.abs(t)<.001))angles.delete(n)
   else angles.set(n,a)
 }
 function reset(n){angles.delete(n);travel.delete(n);toggles.delete(n)}
 return {pose,clear,release,pathKey,opening,read,rotate,reset,grip,toggles,travel,angles,get fold(){return fold},set fold(v){fold=v},
 get edited(){return Boolean(angles.size+travel.size+toggles.size+grip.size||fold!==null)}}
}
export function inspector(j,ui,onEdit){
 const {joint,sideLeft,sideRight,grip,gripNumber,gripAuto,slide,slideNumber,showProp}=ui
 const sl=['x','y','z'].map(axis=>[ui['angle'+axis],ui['val'+axis]])
 for(const [group,options] of menus){
   const set=document.createElement('optgroup');set.label=group
   for(const [value,name] of options)set.append(new Option(name,value))
   joint.append(set)
 }
 let s=1
 const target=()=>resolve(joint.value,s)
 const setSide=(v)=>{s=v;refresh()}
 function refresh(){
    const part=joint.value,n=target(),data=j.read(n)
    for(const [b,on] of [[sideLeft,s===1],[sideRight,s===-1]]){
       b.setAttribute('aria-pressed',String(on&&!center.has(part)))
       b.disabled=center.has(part)
    }
    sl.forEach(([r,l],i)=>{r.value=data.rot[i];l.textContent=r.value+'°'})
    const automatic=!j.grip.has(s)
    grip.value=automatic?50:j.grip.get(s)*100
    gripNumber.textContent=automatic?'跟隨':Math.round(+grip.value)+'%'
    gripAuto.disabled=automatic
    ui.flexRow.hidden=!['Wrist','Set','Petal'].includes(part)&&!part.startsWith('Joint')
    ui.slideRow.hidden=!part.startsWith('Plume')&&!['Slide','Offset'].includes(part)
    if(!ui.slideRow.hidden){
       const base=part==='Slide'
       slide.min=part==='Offset'?-pendantFull:base?-.734:0
       slide.max=part==='Offset'?pendantFull:base?.74:4.8
       slide.value=data.slide
       slideNumber.textContent=(+slide.value).toFixed(2)
    }
    ui.displayRow.hidden=!['Set','Petal','Halo','Extension.R','Bloom','Trim'].includes(part)&&!part.startsWith('Veil')
    if(!ui.displayRow.hidden){
       showProp.setAttribute('aria-pressed',String(data.shown))
       showProp.textContent=data.shown?'收起':'顯示'
    }
 }
 sideLeft.onclick=()=>setSide(1)
 sideRight.onclick=()=>setSide(-1)
 joint.onchange=refresh
 function edited(){onEdit();refresh()}
 sl.forEach(([r],i)=>r.oninput=()=>{j.rotate(target(),i,+r.value);edited()})
 grip.oninput=()=>{j.grip.set(s,+grip.value/100);edited()}
 gripAuto.onclick=()=>{j.grip.delete(s);edited()}
 slide.oninput=()=>{j.travel.set(target(),+slide.value);edited()}
 showProp.onclick=()=>{j.toggles.set(target(),!j.read(target()).shown);edited()}
 ui.resetOne.onclick=()=>{j.reset(target());if(joint.value==='Wrist')j.grip.delete(s);edited()}
 ui.resetAll.onclick=()=>{j.clear();edited()}
 refresh()
 return {refresh,target}
}
