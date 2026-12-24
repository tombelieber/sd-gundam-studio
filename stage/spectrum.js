import * as T from 'three'
import {column,helios,starVertex,stripVertex} from './spectrum-shaders'
import {moment,ease,bell} from './spectrum-score'
import {calligraphy,paintedLight} from './spectrum-pen'
import {gestures} from './spectrum-strokes'

const V=()=>new T.Vector3()
export const port=(node,x,y,z)=>V().set(x,y,z).applyMatrix4(node.matrixWorld)
export const enamelPoint=node=>port(node,0,.761,.033)
export const chestPoint=node=>port(node,0,-.413,1.18)
export const forward=(node,x=0,y=1,z=0)=>V().set(x,y,z).transformDirection(node.matrixWorld)

export function spectrum(scene,uniforms){
 const pen=calligraphy(scene)
 const glass=new T.PlaneGeometry(1,1)
 const pool=[],far=V()
 let count=0,lights=0,kick=0
 function tile(star){
   const u={}
   for(const k of ['origin','axis','edge','tint'])u[k]={value:V()}
   for(const k of ['air','light','phase'])u[k]={value:new T.Vector4()}
   u.span={value:new T.Vector2()};u.seed={value:0};u.scale={value:1}
   const material=new T.ShaderMaterial({...paintedLight,uniforms:u,side:T.DoubleSide,forceSinglePass:true,
     vertexShader:star?starVertex:stripVertex,fragmentShader:star?helios:column})
   const mesh=new T.Mesh(glass,material)
   mesh.name=star?'Corona':'Colour ribbon';mesh.frustumCulled=false;mesh.visible=false
   mesh.layers.set(1);mesh.renderOrder=star?62:61
   scene.add(mesh)
   return {u,mesh}
 }
 function clear(){
   for(let i=0;i<count;i++){
      pool[i].band.mesh.visible=false
      pool[i].star.mesh.visible=false
   }
   count=lights=kick=0
   uniforms.lightCount.value=0
   uniforms.opticalCover.value=0
   pen.clear()
 }
 function tint(p,axis,state){
   const {power,edge,tint,size,ruby,heat,ball,rush}=state
   if(power<.004||lights===uniforms.lightPoint.value.length)return
   far.copy(p).addScaledVector(axis,.146*size)
   uniforms.lightPoint.value[lights].set(far.x,far.y,far.z,power*(.62+.17*ball+.314*rush))
   const color=uniforms.lightColor.value[lights]
   color.set(...edge,2.42/(size*size))
   if(ruby)color.set(1-.35*heat,.043+.169*heat,.241+.31*heat,2.662/(size*size))
   else color.x+=.093*tint[0]
   uniforms.lightCount.value=++lights
 }
 function paint({mesh,u},s,p,axis,w,h,strength){
   const {t,out,rush,charge,edge,tint,size,seed,heat,tail,ball,base,rose,ruby,veil}=s
   u.origin.value.copy(p);u.axis.value.copy(axis)
   u.span.value.set(w,h)
   u.edge.value.fromArray(edge);u.tint.value.fromArray(tint)
   u.air.value.set(t,out,rush,ball);u.phase.value.set(base,+ruby,+rose,+veil)
   u.light.value.set(strength,heat,tail,charge)
   u.seed.value=seed;u.scale.value=size
   mesh.visible=true
 }
 function emit(kind,p,axis,t,hold,seed=0,scale=1,length=24,skipGestures=false,skipFilaments=false){
   const s=moment(kind,t,hold,seed,scale)
   if(!s)return
   uniforms.opticalCover.value=1
   const {tail,out,ruby,rose,amber,veil,charge,flash,rush,heat,size}=s
   const {star,band}=pool[count]??(pool[count]={star:tile(true),band:tile(false)})
   count++
   if(amber){
      s.ball=flash*.93;s.rush=0;s.heat=0
   }
   const power=amber?flash+.31*charge:.834*charge+.82*s.ball+.72*heat+.41*flash
   if(!skipGestures&&power>.006){
      const radius=size*(amber?.75:ruby?1:1.14)*(.44+.41*charge+.41*s.ball+.37*heat+.171*rush)
        *(rose?1+.66*charge+.33*rush:1)
      const lead=amber?0:ruby?.128+.243*s.ball:.016+(rose?.067:.149)*s.ball+.047*charge
      paint(star,s,far.copy(p).addScaledVector(axis,lead*size),axis,radius,radius,power)
      tint(p,axis,s)
   }
   let travel=0
   if(!amber&&tail>.002&&length>.001){
      const leaving=ease(out,.071,.218)
      const source=far.copy(p).addScaledVector(axis,rose?0:leaving*Math.min(6,length))
      const start=rose?.023:.039
      travel=length*ease(t,start,rose?.104:.111)*(rose?1.+.77*bell(t,.114,.052):1)
      const reach=Math.max(.001,travel-source.distanceTo(p))
      const width=rose?.421*size:veil?size*.95+.324*reach:ruby?size*.72+.181*reach:.667*size
      if(reach>.002)paint(band,s,source,axis,reach,width,1)
   }
   if(!skipGestures&&!skipFilaments){
      pen.align(p,axis,size)
      gestures(pen,s,travel/size)
   }
   // Lens settling is opt-in, and never applied to art plates or exports.
   kick=Math.max(kick,scale*(.72*bell(t,.064,.045)+.25*bell(t,.157,.031))*(amber?.36:1))
 }
 function blade(a,b,k,t,seed=0){
   if(k<=.001)return
   const d=V().subVectors(b,a),length=d.length()
   if(length<.01)return
   // Keep the actual seated/unseated endpoints computed by the choreography.
   const sample=.25+t
   emit('rose',a,d.normalize(),sample,sample+1,seed,(.732+.358*k)*Math.sqrt(k),length)
 }
 function expose(camera,draw){
   if(kick<.001)return draw()
   const m=camera.projectionMatrix.elements
   const [sx,sy,dy]=[m[0],m[5],m[9]]
   m[0]*=1+.019*kick;m[5]*=1+.019*kick;m[9]+=.0031*kick
   try{return draw()}finally{m[0]=sx;m[5]=sy;m[9]=dy}
 }
 return {clear,emit,blade,flush:pen.flush,expose}
}
