import * as T from 'three'
import {layer} from './effects.js'
import fan from '../fans.json'

// Read the artist's actual sampled tracks once. Never simulate a trail from
// wall-clock deltas. A seek, reverse scrub, or slow-motion take is repeatable.
function samplePath(actor,clip,entries,rate,edits,first=0,last=Infinity) {
 const n=Math.round(actor.clips[clip].duration*rate)
 const frames=[]
 for(let i=first;i<=Math.min(n,last);i++){
   actor.sample(clip,i/rate)
   if(edits){
      edits.pose()
      const root=actor.nodes['ZGMF-X20A']
      root.updateMatrixWorld(true)
   }
   frames[i]=entries.map(({name,ends})=>ends.map(p=>new T.Vector3(...p).applyMatrix4(actor.nodes[name].matrixWorld)))
   if(edits)edits.release()
 }
 return frames
}
const shader=`
 void main(){
   float fade=pow(1.-st.y,1.73);
   float stripe=exp(-abs(st.x-.934)*57.)+.24*exp(-abs(st.x-.77)*87.);
   float wave=.35+.65*smoothstep(-.94,1.,sin(67.*st.x-clock*27.+st.y*11.));
   float base=.22*st.x+pow(st.x,3.7)*(.489+.27*wave);
   float s=(base+stripe*.894)*fade;
   vec3 c=tint*s+vec3(.89,.86,1.)*stripe*fade*.36;
   gl_FragColor=vec4(c*strength,0.);
 }`
function mesh(group,count) {
 const geometry=new T.BufferGeometry()
 const pos=new T.BufferAttribute(new Float32Array((count+1)*6),3).setUsage(T.DynamicDrawUsage)
 const uv=[],idx=[]
 for(let i=0;i<=count;i++){
   uv.push(0,i/count,1,i/count)
   if(i===count)continue
   const j=i*2
   idx.push(j,j+1,j+3,j,j+3,j+2)
 }
 geometry.setAttribute('position',pos)
 geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
 geometry.setIndex(idx)
 const ribbon=layer(group,geometry,shader)
 const eye=new T.Vector3()
 function draw(info,t,camera,rate,idx) {
   const {frames,duration,tint}=info
   for(let j=0;j<=count;j++) {
     const frame=Math.max(0,Math.min((t-duration*j/count)*rate,frames.length-1))
     const i=Math.floor(frame),k=Math.min(i+1,frames.length-1)
     for(let a=0;a<2;a++){
       eye.lerpVectors(frames[i][idx][a],frames[k][idx][a],frame-i)
       if(info.transform)eye.applyMatrix4(info.transform)
       pos.setXYZ(2*j+a,eye.x,eye.y,eye.z)
     }
   }
   pos.needsUpdate=true
   ribbon.show(tint,info.power,t)
 }
 return {draw,item:ribbon.item}
}
export function ribbons(scene,camera,actor) {
 const sets={},pool=[],rate=60,eye=new T.Vector3()
 const both=(stem,ends)=>['R','L'].map(v=>({name:stem+'.'+v,ends}))
 const register=(clip,entries,duration,tint,power)=>{
    sets[clip]={entries,duration,tint,power}
    while(pool.length<entries.length)pool.push(mesh(scene,34))
 }
 register('Rose',both('Bloom',[[0,.06,0],[0,3.12,0]]),.215,[1,.078,.401],1.04)
 // A trail follows the physical heel as the carrier rolls.
 register('Aurora',[0,1,2,3].flatMap(k=>['R','L'].map(side=>{
    const x=(side==='L'?1:-1)*fan.flank[k]*fan.width[k]*(fan.profile.heelCentre-fan.offset)
    return {name:'Plume'+k+'.'+side,ends:[[-.094+x,fan.profile.heel,0],[.094+x,fan.profile.heel,0]]}
 })),.226,[.154,.733,1.],.9)
 function prepare(clip,t,edits){
    const meta=sets[clip]
    if(!meta)return
    const key=edits?.pathKey(meta.entries)??''
    if(!key){
       meta.original??=samplePath(actor,clip,meta.entries,rate)
       meta.frames=meta.original
       return
    }
    // A moving manual override only needs the visible history (up to 27 samples).
    if(key!==meta.key){meta.key=key;meta.override=[]}
    const a=Math.max(0,Math.floor((t-meta.duration)*rate)-1)
    const b=Math.min(Math.round(actor.clips[clip].duration*rate),Math.ceil(t*rate)+1)
    let start=a
    while(start<=b&&meta.override[start])start++
    if(start<=b)Object.assign(meta.override,samplePath(actor,clip,meta.entries,rate,edits,start,b))
    meta.frames=meta.override
 }
 function draw(clip,t) {
   for(const link of pool)link.item.visible=false
   const meta=sets[clip]
   if(!meta?.frames)return
   // Cached paths are sampled with the model at its origin.
   meta.transform=actor.nodes['ZGMF-X20A'].parent.matrixWorld
   if(clip==='Aurora'&&(t<1.07||t>5.1))return
   for(let i=0;i<meta.entries.length;i++){
       if(actor.nodes[meta.entries[i].name].getWorldScale(eye).y>.001)pool[i].draw(meta,t,camera,rate,i)
   }
 }
 return {prepare,draw}
}
