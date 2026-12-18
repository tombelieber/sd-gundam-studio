import {inspection} from './focus'
import {stillLens} from './framing'
import {mountWing,hingeDepth} from './rig'
import * as T from 'three'
import {createRenderer} from '../arena/webgl-context.mjs'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {groupShells,enamel} from '../enamel'
import {composite} from '../post'
import {radiators} from '../photons'
import {air,v} from './flow'
import {spectrum} from '../stage/spectrum'
import {ramp,mix} from './score'

const {sin,cos,PI}=Math
const deg=PI/180
const packView={boost:[-128,17],cruise:[-134,16],cooling:[-134,13],
 fold:[-154,7],bare:[-154,7],down:[180,0],wide:[180,0],yShift:[180,0],spread:[-165,7]}
export function defaultView(s){
 return packView[s.id]||(s.shot==='single'?[7,12]:s.shot==='field'?[179,7]:[-174,5])
}
export async function studio(canvas,bytes,manifest,invalidate){
 const {renderer}=createRenderer(canvas,{antialias:false,alpha:true,preserveDrawingBuffer:true})
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(26,1,.3,80)
 const paint=enamel(renderer,camera,scene),post=composite(renderer,scene,camera,paint.uniforms.opticalCover)
 const {scene:model}=await new GLTFLoader().parseAsync(bytes.buffer,'')
 const wind=air(scene,camera),colors=spectrum(scene,paint.uniforms)
 const effects={...wind,beam:colors.emit,blade:colors.blade,
   clear(){wind.clear();colors.clear()},
   flush(){wind.flush();colors.flush()}}
 const assembly=mountWing(scene,model,manifest,model=>groupShells(model,paint.material),effects)
 const focus=inspection(assembly,camera)
 const glows=radiators(assembly.wings,camera)
 const controls=new OrbitControls(camera,canvas)
 controls.enablePan=false;controls.enableDamping=false;controls.minDistance=6;controls.maxDistance=53
 const eye=v(),target=v()
 let writing=false,frameStill=false,matched=null,detail=false
 controls.addEventListener('change',()=>{if(!writing)invalidate()})
 function setAngle(yaw,pitch,reset=false,match=false){
    frameStill=match===true;matched=null;detail=typeof match==='string'?match:false
    if(match&&typeof match==='object'){
       const direction=v().setFromSphericalCoords(1,(90-pitch)*deg,yaw*deg)
       const target=v(...match.target)
       // Reconstruct the original calibration against the rig origin. A newly
       // shortened mount must not move the camera relative to the wing tips.
       target.z+=hingeDepth
       matched={...match,target,direction}
    }
    const radius=matched?matched.radius:reset?25:camera.position.distanceTo(controls.target)||25
    camera.position.setFromSphericalCoords(radius,(90-T.MathUtils.clamp(pitch,-89.95,89.95))*deg,yaw*deg).add(controls.target)
    writing=true;controls.update();writing=false
 }
 function readAngle(){
    const yaw=controls.getAzimuthalAngle()/deg
    return [Math.round((yaw+360)%360)%360,Math.round(90-controls.getPolarAngle()/deg)]
 }
 function resize(){
    const width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight)
    renderer.setPixelRatio(Math.min(Math.max(1.4,devicePixelRatio),2.25,Math.sqrt(2260000/(width*height))))
    renderer.setSize(width,height,false)
    camera.aspect=width/height
 }
 function lens(s,context){
    const {k,light,gate,id}=s
    let w=0,h=0
    target.set(0,0,0)
    if(s.shot==='pack'){
       const open=ramp(k,0,.81)
       const standby=ramp(gate,0,1)*(1-ramp(gate,1,2))
       target.y=mix(-1.32-.77*light,.26,open)
       w=mix(7.46,14.4,open)+mix(4.94,5.29,open)*light+2.89*standby
       h=mix(8.41,10.92,open)+(2.37+1.64*open)*light+2.09*standby
       if(id==='ready'||id==='launch'||id==='recall'){w=id==='launch'?23.4:Math.max(w,17.33);h=id==='launch'?19.1:Math.max(h,12.92)}
       if(id==='ignite'){w=mix(12.4,19.34,open);h=mix(10.78,14.9,open);target.y=mix(-2.09,.26,open)}
       if(id==='cooling'&&!context){w=6.82;h=4.82;target.set(0,.43,-.48)}
       if(context){target.y=mix(-.67,-.12,open);h=Math.max(h,11.5);w=Math.max(w,10.23)}
    }else if(s.shot==='single'){
       w={drift:6.7,dash:9.5,twin:10.8,shoot:10.21}[id]
       h=w*.646
       target.x=id==='shoot'?1.05:id==='twin'?.39:0
    }else{w=19.72;h=15.6}
    eye.subVectors(camera.position,controls.target)
    if(frameStill&&['spread','fold','open','bare'].includes(id)&&!context){
       matched=stillLens(assembly,camera)
       if(matched)eye.copy(matched.direction).multiplyScalar(matched.radius)
    }
    frameStill=false
    if(context)matched=null
    if(matched){
       target.copy(matched.target)
       w=h=matched.span*25/matched.radius
    }
    if(detail&&!context){
       const span=focus.frame(detail,target)
       if(span)w=h=span
    }
    controls.target.copy(target)
    camera.position.copy(target).add(eye)
    camera.zoom=50*Math.tan(13*deg)/Math.max(w/camera.aspect,h)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
 }
 function draw(s,clock,{context,space,seed}){
    effects.clear()
    const {flash}=assembly.update(s,clock,{context,seed})
    lens(s,context)
    const strength=glows.sample(clock,1,s.burst*.44+.06+s.power*.15,s.shot==='pack'&&s.light>.001)
    if(detail&&!context){
       if(detail==='seat'||detail==='core')effects.clear()
       focus.enter(detail,target)
    }
    effects.flush()
    const p=post.uniforms
    p.clock.value=clock;p.pan.value.set(.015*sin(clock*.41),.013*cos(clock*.39))
    p.tabletop.value=space?0:2
    p.energy.value=paint.uniforms.energy.value=strength
    p.flare.value=paint.uniforms.flash.value=.185*s.burst+.095*flash
    paint.cast();post.draw();focus.leave()
 }
 resize()
 function release(){
   if(matched||detail){const [az,el]=readAngle();setAngle(az,el,true);invalidate()}
 }
 return {draw,setAngle,readAngle,resize,release}
}
