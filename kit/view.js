import * as T from 'three'
import {createRenderer} from '../arena/webgl-context.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {lightStudy,wingsOn} from './lights'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {groupShells,enamel} from '../enamel'
import {composite} from '../post'
import {coverTime,cycle} from '../stage/pulse'
import {pulseFrame} from './pulse-frame'
import {mounts,chosen,viewAngles} from './mounts'

export async function viewer(canvas,source,manifest,select){
 const {renderer}=createRenderer(canvas,{antialias:false,alpha:true,preserveDrawingBuffer:true})
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.3,80)
 const paint=enamel(renderer,camera,scene),post=composite(renderer,scene,camera,paint.uniforms.opticalCover)
 post.uniforms.tabletop.value=1
 const {scene:model}=await new GLTFLoader().parseAsync(source.buffer,'')
 const {parts,pose,joints}=mounts(model,manifest)
 scene.add(model)
 const context=paint.material.clone()
 context.fragmentShader=context.fragmentShader.replace('gl_FragColor=vec4(c,1.);',
    'gl_FragColor=vec4(mix(vec3(.095,.126,.17)+vec3(dot(c,vec3(.066,.149,.046))),c,.16),1.);')
 context.uniforms=paint.uniforms
 groupShells(model,paint.material,true)
 const lacquer=paint.material.clone()
 lacquer.uniforms=paint.uniforms
 lacquer.fragmentShader=lacquer.fragmentShader.replace('gl_FragColor=vec4(c,1.);',`
   if(clay<.5){
     float pearl=smoothstep(.33,.76,dye.r)*smoothstep(.38,.76,dye.g);
     float blue=smoothstep(.07,.36,c.b-c.r);
     c=mix(c,vec3(dot(c,vec3(.22,.58,.2))),.18);
     c=mix(c,c*vec3(1.09,.93,.79)+vec3(.012,.006,.01),blue*.65);
     c=mix(c,min(vec3(1.),c*vec3(1.24,1.18,1.11)+vec3(.07,.094,.09)),pearl*.65);
   }
   gl_FragColor=vec4(c,1.);`)
 const focused=[]
 for(const unit of parts){
   const {holder}=unit
   unit.items=[]
   holder.traverse(o=>{
      if(!o.isMesh)return
      o.userData.item=unit.entry
      if(o.material!==paint.material){
         // The transparent native silhouettes can also be inspected edge-on.
         const m=o.material
         const tones={'Light haze':0x284bd9,'Light iris':0x8566f0,'Light ice':0x10cffe,'Light pearl':0xc9ffff}
         const col=(m.name.startsWith('Light N ')?m.color.clone():new T.Color(tones[m.name]||0x68dbff)).convertLinearToSRGB()
         o.material=new T.MeshBasicMaterial({color:col,transparent:true,opacity:m.opacity,depthWrite:false,side:T.DoubleSide,forceSinglePass:true})
         o.layers.set(1)
      }
      unit.items.push(o)

      o.geometry.computeBoundingBox()
   })
   if(!unit.items.length)throw Error('Unpainted part '+unit.entry.id)
 }
 const lights=lightStudy(scene,camera,joints,parts,paint.uniforms)
 const framing=pulseFrame(camera,canvas)
 const reduced=matchMedia('(prefers-reduced-motion: reduce)')
 let stateRef=null
 camera.layers.enable(1)
 const controls=new OrbitControls(camera,canvas)
 controls.enablePan=false
 controls.autoRotateSpeed=1.32
 controls.enableDamping=false
 const ray=new T.Raycaster()
 ray.layers.enable(1)
 const visible=[],extent=new T.Box3(),center=new T.Vector3()
 function dimensions(){
    const w=Math.max(1,canvas.clientWidth),h=Math.max(1,canvas.clientHeight)
    const scale=Math.min(2.25,Math.max(1.5,devicePixelRatio),Math.sqrt(3850000/(w*h)))
    renderer.setPixelRatio(scale)
    renderer.setSize(w,h,false)
    camera.aspect=w/h
 }
 let frame=0,play=false,before=0
 let origin=null,active=false,colorMode=null
 function replay(){origin=null;schedule()}
 function render(time=0,exposure=undefined){
    if(play&&time){
       controls.update(before?Math.min(.05,(time-before)/1000):0)
       before=time
    }
    if((active||colorMode)&&!stateRef.angle)framing.follow()
    camera.updateMatrixWorld(true)
    if(stateRef){
       const clock=!time||stateRef.angle||reduced.matches?1.012:time*.001
       const moving=time&&!stateRef.angle&&!reduced.matches
       const playing=moving&&(active||colorMode)
       if(playing&&origin===null)origin=time
       const elapsed=playing?Math.max(0,(time-origin)*.001):undefined
       const at=exposure??(colorMode?elapsed:playing?elapsed%cycle-.183:coverTime)
       post.uniforms.energy.value=lights.frame(stateRef,clock,at)
    }
    paint.cast()
    if(active&&!reduced.matches&&(!stateRef.angle||exposure!==undefined))lights.expose(post.draw)
    else if(colorMode&&!reduced.matches&&!stateRef.angle)lights.exposeColor(post.draw)
    else post.draw()
 }
 function schedule(){
    if(!frame)frame=requestAnimationFrame(t=>{frame=0;render(t);if(!document.hidden&&(play||!reduced.matches&&stateRef&&lights.live(stateRef)))schedule()})
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule()})
 reduced.addEventListener('change',schedule)
 const spin=flag=>{
    controls.autoRotate=play=flag;before=0;schedule()
 }
 let fitDistance=1
 function update(state,refit='reset'){
   const next=lights.illuminated(state)?state.mode:null
   if(refit||!(active||colorMode)||(!lights.litTips(state)&&!next))camera.clearViewOffset()
   if(!refit&&next!==colorMode)refit='frame'
   if(next!==colorMode||(!active&&!next))origin=null
   colorMode=next
   const wasActive=active
   active=lights.litTips(state)
   if(!refit&&wasActive!==active)refit='frame'
   post.uniforms.pulseStudy.value=+active
   stateRef=state
   pose(state)
   extent.makeEmpty()
   visible.length=0;focused.length=0
   const localBounds=new T.Box3()
   for(const {holder,entry,items} of parts){
     if(!holder.visible)continue
     const ghost=state.context&&!chosen(entry,state)
     for(const o of items){
       o.visible=!o.material.transparent||state.clay||entry.plate!=='O'||!wingsOn(state)
       if(!o.material.transparent)o.material=ghost?context:entry.plate==='L'?lacquer:paint.material
       visible.push(o)
       localBounds.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld)
       if(!ghost){extent.union(localBounds);focused.push(o)}
     }
   }
   if(!visible.length)throw Error('No visible surfaces')
   post.uniforms.tabletop.value=state.angle?2:1
   post.uniforms.inkDetail.value=+(['C','K','L'].includes(state.plate)&&!state.clay)
   post.uniforms.paper.value=+state.paper
   post.uniforms.plain.value=paint.uniforms.clay.value=+state.clay
   if(refit){
     const extra=lights.bounds(state)
     extra.forEach(p=>extent.expandByPoint(p))
     const prior=camera.position.clone().sub(controls.target)
     const d=prior.length()
     extent.getCenter(center)
     if(refit==='reset'){
       const [x,y]=state.angle||viewAngles(state)
       prior.setFromSphericalCoords(1,(90-y)*Math.PI/180,x*Math.PI/180)
     }else prior.normalize()
     const r=new T.Matrix4().lookAt(prior,new T.Vector3(),camera.up).invert()
     r.multiply(new T.Matrix4().makeTranslation(...center.clone().negate().toArray()))
     const tan=Math.tan(13*Math.PI/180)
     const proj=new T.Matrix4(),b=new T.Box3()
     // Reserve room for the heading and tools on a short mobile stage.
     const compact=!state.angle&&canvas.clientWidth<=550&&['K','L'].includes(state.plate)
     const inset=canvas.clientWidth<=365?55:68
     const height=compact?Math.max(.3,1-2*inset/canvas.clientHeight):1
     let need=.01
     for(const o of focused){
       proj.multiplyMatrices(r,o.matrixWorld)
       b.copy(o.geometry.boundingBox).applyMatrix4(proj)
       const w=Math.max(-b.min.x,b.max.x),h=Math.max(-b.min.y,b.max.y)
       need=Math.max(need,Math.max(w/(camera.aspect*.91),h/Math.min(height,.91))/tan+b.max.z)
     }
     const relative=refit==='reset'?1:T.MathUtils.clamp(d/fitDistance,.29,2.88)
     // Frame the active part in situ, keeping its neighbouring joints in view.
     if(state.context)need=Math.max(state.part?6.8:9.,need*(state.part?2.12:1.51))
     fitDistance=T.MathUtils.clamp(need,state.plate==='L'&&!state.context?40:state.angle?24:9,48)
     camera.zoom=fitDistance/need
     if((active||colorMode)&&!state.angle){
       const f=framing.fit(state.context?visible:focused,extra,state.context,colorMode)
       fitDistance=f.distance
       center.copy(f.center)
     }else if(state.angle||(!state.context&&refit==='reset')){
       // Box corners overestimate the extent of fins and angled limbs.
       // Project the mesh into the long lens, then centre its actual silhouette.
       const v=new T.Vector3(),offset=new T.Vector3()
       const frustum=new T.Box2()
       for(let pass=0;pass<3;pass++){
          frustum.makeEmpty()
          for(const o of focused){
             proj.multiplyMatrices(r,o.matrixWorld)
             const pos=o.geometry.attributes.position
             for(let i=0;i<pos.count;i++){
               v.fromBufferAttribute(pos,i).applyMatrix4(proj).sub(offset)
               v.multiplyScalar(fitDistance/(fitDistance-v.z))
               frustum.expandByPoint(v)
             }
          }
          for(const p of extra){
            v.copy(p).applyMatrix4(r).sub(offset)
            v.multiplyScalar(fitDistance/(fitDistance-v.z))
            frustum.expandByPoint(v)
          }
          if(pass===2)break
          offset.x+=(frustum.min.x+frustum.max.x)*.5
          offset.y+=(frustum.min.y+frustum.max.y)*.5
       }
       const ratio=state.angle?(state.plate==='A'&&![90,-90,135,-135,180].includes(state.angle[0])?.933:.888):.839
       const horizontal=Math.max(-frustum.min.x,frustum.max.x)/camera.aspect
       const vertical=Math.max(-frustum.min.y,frustum.max.y)*Math.max(1,ratio/height)
       const half=Math.max(horizontal,vertical)
       center.copy(offset.applyMatrix4(r.invert()))
       camera.zoom=fitDistance*tan*ratio/Math.max(half,.007)
     }
     if(!state.angle&&state.plate==='*'&&state.mode==='rear'){
       const read=document.getElementById('read'),tools=document.getElementById('tools')
       const v=new T.Vector3(),x=canvas.clientWidth/2,y=canvas.clientHeight/2
       const left=x-read.offsetLeft-read.offsetWidth-3,top=y-read.offsetTop-read.offsetHeight-3
       const right=tools.offsetLeft-x-3,bottom=tools.offsetTop-y-3
       r.lookAt(prior,v,camera.up).setPosition(center).invert()
       let limit=camera.zoom
       for(const o of focused){
         if(o.userData.item.plate!=='J')continue
         proj.multiplyMatrices(r,o.matrixWorld)
         const pos=o.geometry.attributes.position
         for(let i=0;i<pos.count;i++){
           v.fromBufferAttribute(pos,i).applyMatrix4(proj)
           const depth=(fitDistance-v.z)*tan/y
           if(v.x<0&&v.y>0)limit=Math.min(limit,depth*Math.max(-left/v.x,top/v.y))
           if(v.x>0&&v.y<0)limit=Math.min(limit,depth*Math.max(right/v.x,-bottom/v.y))
         }
       }
       if(limit>0)camera.zoom=limit
     }
     controls.minDistance=Math.min(13,fitDistance*.28)
     controls.maxDistance=Math.min(62,fitDistance*3.1)
     camera.updateProjectionMatrix()
     controls.target.copy(center)
     camera.position.copy(center).addScaledVector(prior,fitDistance*relative)
     controls.update()
   }
   schedule()
 }
 const starts=new Map()
 canvas.addEventListener('pointerdown',e=>{
    if(starts.size){starts.clear();return}
    if(e.button===0)starts.set(e.pointerId,[e.clientX,e.clientY])
 })
 canvas.addEventListener('pointercancel',()=>starts.clear())
 canvas.addEventListener('pointerup',e=>{
   const xy=starts.get(e.pointerId)
   starts.delete(e.pointerId)
   if(!xy ||Math.hypot(xy[0]-e.clientX,xy[1]-e.clientY)>5)return
   const b=canvas.getBoundingClientRect()
   ray.setFromCamera(new T.Vector2((e.clientX-b.left)/b.width*2-1,1-2*(e.clientY-b.top)/b.height),camera)
   const hit=ray.intersectObjects(focused,false)[0]||ray.intersectObjects(visible,false)[0]
   if(hit)select(hit.object.userData.item)
 })
 controls.addEventListener('change',schedule)
 dimensions()
 function align(spec,aspect=1){
    const [yaw,pitch,roll,scale,dx,dy,dist]=spec
    const q=new T.Quaternion().setFromEuler(new T.Euler(-pitch*Math.PI/180,yaw*Math.PI/180,roll*Math.PI/180,'YXZ'))
    camera.position.set(0,0,dist).applyQuaternion(q).add(spec.length>=10?new T.Vector3(...spec.slice(7,10)):joints.Helmet.getWorldPosition(new T.Vector3()))
    camera.quaternion.copy(q)
    camera.zoom=2.*Math.tan(13.*Math.PI/180)*dist*scale*aspect/288.
    camera.setViewOffset(288,288/aspect,144-dx,144-dy,288,288/aspect)
    camera.updateProjectionMatrix()
 }
 function jointPose(){
    return new Map(Object.entries(joints).map(([key,o])=>[key,{
      translation:o.position.toArray(),rotation:o.quaternion.clone().normalize().toArray(),scale:o.scale.toArray()
    }]))
 }
 return {update,align,render,spin,dimensions,renderer,jointPose,replay}
}
