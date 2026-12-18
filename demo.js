import * as T from 'three'
import {createRenderer} from './arena/webgl-context.mjs'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {frame,duration} from './wing/score.js'
const $=s=>document.querySelector(s)
const canvas=$('canvas'),clock=$('input'),clip=$('select')
const {renderer}=createRenderer(canvas,{antialias:true,alpha:true})
const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.1,100)
const rig=new T.Group()
scene.add(rig,new T.HemisphereLight(0xfffaff,0x587291,2))
const key=new T.DirectionalLight(0xfff6e5,3)
key.position.set(4,5,3)
scene.add(key)
const panels=[]
for(let i=0;i<16;i++){
 const spoke=new T.Group(),joint=new T.Group()
 spoke.rotation.z=i*Math.PI/8
 joint.position.x=.58
 spoke.add(joint)
 rig.add(spoke)
 const face=new T.Mesh(new T.BoxGeometry(1.7,.22,.09),new T.MeshStandardMaterial({color:i%4===0?0xff8138:0x87c9ef,metalness:.3,roughness:.34}))
 face.position.x=.85
 face.rotation.x=.4
 joint.add(face)
 panels.push(joint)
}
camera.position.set(4,-4,8)
const orbit=new OrbitControls(camera,canvas)
orbit.enablePan=false
orbit.minDistance=3
orbit.maxDistance=40
function resize(){
 const w=canvas.clientWidth,h=Math.max(canvas.clientHeight,1)
 camera.aspect=w/h
 camera.zoom=Math.min(1,camera.aspect)
 camera.updateProjectionMatrix()
 renderer.setPixelRatio(Math.min(devicePixelRatio,2))
 renderer.setSize(w,h,false)
 draw()
}
function draw(){
 const t=Number(clock.value)
 const sample=frame(clip.value,t)
 panels.forEach((p,i)=>p.rotation.y=-(1-sample.k)*1.35+(i%2?1:-1)*sample.power)
 rig.rotation.z=sample.bank
 $('output').textContent=t.toFixed(3)+' / '+Number(clock.max).toFixed(1)+'s'
 renderer.render(scene,camera)
}
let start,request
function pause(){
 cancelAnimationFrame(request)
 request=0
 $('#play').textContent='Play'
}
function tick(now){
 clock.value=((now-start)/1000)%Number(clock.max)
 draw()
 request=requestAnimationFrame(tick)
}
$('#play').onclick=()=>{
 if(request)return pause()
 start=performance.now()-Number(clock.value)*1000
 $('#play').textContent='Pause'
 request=requestAnimationFrame(tick)
}
function seek(time){
 pause()
 clock.value=time
 draw()
}
clip.onchange=()=>{
 clock.max=duration(clip.value)
 seek(clip.value==='hinges'?1.45:.85)
}
clock.oninput=()=>seek(clock.value)
$('#prev').onclick=()=>seek(Number(clock.value)-1/60)
$('#next').onclick=()=>seek(Number(clock.value)+1/60)
orbit.addEventListener('change',draw)
clip.onchange()
new ResizeObserver(resize).observe(canvas)
