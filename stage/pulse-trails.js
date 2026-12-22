import * as T from 'three'
import {blend} from './effects'
import {isActiveWebGPU,requireTslRuntime} from '../arena/renderer-backend.mjs'
import {bindUniformProxy,createNodeMaterial} from '../arena/tsl-helpers.mjs'

const {smoothstep:smooth}=T.MathUtils
const fragment=`
 varying vec4 brush;
 varying float across;
 void main(){
   float f=abs(across);
   float aa=clamp(fwidth(across),.012,.88);
   float opacity=1.-smoothstep(.32-aa,.428+aa,f);
   float k=exp(-5.8*f*f);
   vec3 rgb=mix(brush.rgb,vec3(1.,.97,.796),k*.39);
   gl_FragColor=brush.a*vec4(rgb*(opacity+.4*k+.125*(1.-f)),.83*opacity);
 }`
const vertex=`
 attribute vec4 shade;
 attribute float edge;
 varying vec4 brush;
 varying float across;
 void main(){
   brush=shade;across=edge;
   gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
 }`
export const coverage={
  ...blend,blendDst:T.OneMinusSrcAlphaFactor,blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor
}
const butter=[1,.79,.201],hot=[1,.933,.557],fog=[.69,.759,.89],amber=[1,.553,.074]
const fract=x=>x-Math.floor(x)
const random=i=>fract(Math.sin(i*194.12)*1328.77)

// One dynamic vertex buffer for the two shells, regardless of how many
// traces survive from the previous exposure. No additional model parts.
function makePenMaterial(){
 if(!isActiveWebGPU())return new T.ShaderMaterial({...coverage,side:T.DoubleSide,forceSinglePass:true,vertexShader:vertex,fragmentShader:fragment})
 const {WebGPU,TSL}=requireTslRuntime()
 const {Fn,float,vec3,vec4,attribute,varying,uniform,mix,clamp,smoothstep,abs,max,exp,fwidth,modelViewMatrix,cameraProjectionMatrix,positionLocal}=TSL
 const uRadiance=uniform(1)
 const aShade=attribute('shade','vec4'),aEdge=attribute('edge','float')
 const vBrush=varying(vec4(0,0,0,0),'vPenBrush'),vAcross=varying(float(0),'vPenAcross')
 const mat=createNodeMaterial('base',{...coverage,side:WebGPU.DoubleSide,forceSinglePass:true,toneMapped:false})
 mat.vertexShader='';mat.fragmentShader=''
 mat.vertexNode=Fn(()=>{
  vBrush.assign(aShade);vAcross.assign(aEdge)
  return cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(positionLocal,1)))
 })()
 mat.fragmentNode=Fn(()=>{
  const f=abs(vAcross)
  const aa=clamp(fwidth(vAcross),0.012,0.88)
  const opacity=float(1).sub(smoothstep(float(0.32).sub(aa),float(0.428).add(aa),f))
  const k=exp(f.mul(f).mul(-5.8))
  const rgb=mix(vBrush.rgb,vec3(1,0.97,0.796),k.mul(0.39))
  const raw=max(vec3(0,0,0),rgb.mul(opacity.add(k.mul(0.4)).add(float(1).sub(f).mul(0.125))).mul(vBrush.a))
  const peak=max(raw.r,max(raw.g,raw.b))
  const dye=raw.div(max(0.0001,peak))
  const hb=dye.mul(float(0.13).add(dye.mul(0.87)))
  const jade=clamp(dye.g.sub(max(dye.b,dye.r)).mul(1.46),0,1)
  const hue=vec3(hb.r.mul(float(1).sub(jade.mul(0.19))),hb.g,hb.b.add(jade.mul(0.238)))
  const lit=peak.mul(float(0.46).add(smoothstep(0,0.87,peak).mul(0.54))).div(float(1).add(peak.mul(0.166)))
  return vec4(hue.mul(lit).mul(uRadiance),clamp(opacity.mul(0.83).mul(vBrush.a),0,1))
 })()
 bindUniformProxy(mat,{radiance:uRadiance})
 return mat
}
export function pen(scene,camera){
 const geo=new T.BufferGeometry()
 const n=4608,xy=new T.BufferAttribute(new Float32Array(n*3),3),ink=new T.BufferAttribute(new Float32Array(n*4),4)
 const edge=new Float32Array(n),idx=[]
 for(let i=0;i<n;i+=2){
    edge[i]=-1;edge[i+1]=1
    if(i)idx.push(i-2,i-1,i,i,i-1,i+1)
 }
 xy.setUsage(T.DynamicDrawUsage);ink.setUsage(T.DynamicDrawUsage)
 geo.setIndex(idx);geo.setAttribute('position',xy);geo.setAttribute('shade',ink)
 geo.setAttribute('edge',new T.BufferAttribute(edge,1))
 const m=new T.Mesh(geo,makePenMaterial())
 m.name='Engraved light';m.layers.set(1);m.frustumCulled=false;m.visible=false;m.renderOrder=64;scene.add(m)
 const eye=new T.Vector3(),dir=new T.Vector3(),normal=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3()
 let count=0
 function path(basis,points,firstWidth,lastWidth,tint,w){
    if(w<=.008)return
    // Duplicate each endpoint with zero width so independent curves share
    // a draw call but never a visible connecting triangle.
    for(let i=-1;i<=points.length;i++){
       const j=Math.min(points.length-1,Math.max(0,i))
       const h=points[j]
       a.set(h[0],h[1],h[2]).applyMatrix4(basis)
       const next=points[j+1]||h,last=points[j-1]||h
       b.set(...next);dir.set(...last)
       dir.subVectors(b,dir).transformDirection(basis)
       eye.subVectors(camera.position,a)
       const r=i===j?firstWidth+(lastWidth-firstWidth)*j/(points.length-1):0
       normal.crossVectors(dir,eye).normalize().multiplyScalar(r*(h[3]??1))
       for(const side of [-1,1]){
          xy.setXYZ(count,a.x+side*normal.x,a.y+side*normal.y,a.z+side*normal.z)
          ink.setXYZW(count++,...tint,w)
       }
    }
 }
 function draw(basis,t,s){
    const seed=i=>random(s+i*98.35)
    const before=t<0
    const phase=before?smooth(t,-.157,0):1-smooth(t,.057,.295)
    if(phase>0){
       // Small motes approach the glint, then fan out at different pitches.
       for(let i=0;i<34;i++){
          const u=seed(i),side=i%2?1:-1
          const a=i*2.399+s,spawn=.067*seed(i+.1)
          if((before&&i%2)||(!before&&t<spawn))continue
          const life=before?phase:Math.min(1,(t-spawn)/(.087+.153*u))
          const dist=before?.084+1.047*(1-life):(.21+life*(1.19+1.31*u))
          const x=(seed(i+80)*1.56-.36)*dist
          const radius=dist*(.314+.571*seed(i-20))
          const trail=(before?-.558:.23+.52*seed(i-70))*(1.2-life)
          const at=h=>[x*h,radius*Math.cos(a)*h,radius*Math.sin(a)*h+.038*side*life*life]
          const alpha=before?.873*phase:Math.sin(Math.PI*life)*phase
          path(basis,[at(1-trail),at(1-.25*trail),at(1)],.001,.014+.035*u,i%3?hot:butter,alpha)
       }
    }
    // Scattered cinders detach and decelerate between exposures.
    if(!before&&t>.017&&t<.551){
      for(let i=0;i<43;i++){
        const k=seed(i+180.21),a=i*2.39996+s*.147
        const u=(t-.017-k*.065)/(.244+.21*seed(i+33.1))
        if(u<=0||u>=1)continue
        const d=1.-Math.exp(-3.6*u),r=(.27+1.28*seed(i+.054))*d
        const shift=(k-.272)*(1.51+1.72*seed(i+3.86))
        const h=(.034+seed(i+.034)*.193)*(1.-u)
        const at=f=>[f*shift,r*Math.cos(a)*f/d+.24*u,r*Math.sin(a)*f/d-.16*u]
        path(basis,[at(d-h),at(d-h*.4),at(d)],.002,.013+.014*k,i%4?butter:hot,Math.sin(Math.PI*Math.sqrt(u))*.984)
      }
    }
    if(before||t>.55)return
    // Hand-drawn broken arcs in the transverse plane. Their projection
    // becomes an ellipse or a fine curved slash when the camera turns.
    const ring=(1-smooth(t,.089,.29))*smooth(t,.004,.036)
    if(ring>.002){
       const radius=.21+1.027*(1-Math.exp(-12*t))
       for(let i=0;i<4;i++){
          const theta=(i%2)*Math.PI+.09*Math.sin(s)+.28*Math.floor(i/2)+t*2.473-.186
          const r=radius*(i>1?1.174:1.)
          const points=[]
          for(let j=0;j<=18;j++){
             const f=j/18,a=theta+(f-.52)*(i>1?1.52:2.31)
             const d=r*(1+.018*Math.cos(a*2.))+Math.pow(1-f,6)*.178+.053*Math.sin(f*5.16)
             const x=.074+t*1.83+.086*Math.cos(a*3.)-.072*i+.146*Math.pow(f,8.)
             points.push([x,d*Math.cos(a),d*Math.sin(a),Math.sin(f*Math.PI)*(.817+.46*Math.sin(f*12.5))])
          }
          path(basis,points,i>1?.032:.118,.005,i%3===1?hot:butter,ring*(i>1?.797:.982))
       }
    }
    // Fine lines split, rejoin and detach. Use fixed knots during a single
    // exposure, then advect them instead of changing random values per frame.
    const fine=smooth(t,.044,.105)*(1-smooth(t,.148,.354))
    if(fine>.001){
      for(let j=0;j<3;j++){
        const a=j*2.4+s,step=.208+.068*seed(j),branch=j>1
        const points=[]
        const origin=.051+seed(j+1)*(branch?3.13:1.72)+t*(branch?7.:3.12)
        const N=branch?6:14
        for(let i=0;i<=N;i++){
           const r=(.238+.351*seed(i+18*j)+.113*Math.sin(26.*t+i))*Math.sin(Math.PI*i/N)
           const k=a+.43*seed(i+j*9)+t*1.132
           const x=origin+i*step+.175*seed(i+74*j)
           const h=[x,r*Math.cos(k)+.15*t,r*Math.sin(k),.255+Math.sin(Math.PI*i/N)]
           if(i>0){
              const prior=points.at(-1)
              const m=h.map((v,k)=>prior[k]*.57+v*.43)
              m[1]+=.091*(.5-seed(i*3+8.5));m[2]+=.067*(.5-seed(i*7+3.22))
              points.push(m)
           }
           points.push(h)
        }
        const decay=j===1?1-smooth(t,.141,.24):1.
        path(basis,points,(.031+.022*seed(j))*decay,.01*decay,j%2?butter:hot,fine*(j>=2?.449:.976)*decay)
        if(j<2)path(basis,points,.135,.11,amber,.166*fine*decay)
      }
    }
    const drift=smooth(t,.146,.216)*(1-smooth(t,.216,.323))
    if(drift>.001)for(let i=0;i<4;i++){
       const p=[],r=t*2.617+.135*i
       for(let j=0;j<=11;j++){
          const f=j/11,theta=i*1.56+f*1.125+s
          p.push([.02+.37*t+.22*Math.cos(f*4.+i),r*Math.cos(theta),r*Math.sin(theta),Math.sin(f*Math.PI)])
       }
       path(basis,p,.042,.008,fog,drift*.548)
    }
 }
 function finish(){
    if(!count)return
    if(count>n)throw Error('Light buffer overflow')
    m.visible=true
    geo.setDrawRange(0,(count/2-1)*6)
    for(const attr of [xy,ink]){
       attr.clearUpdateRanges()
       attr.addUpdateRange(0,count*attr.itemSize)
       attr.needsUpdate=true
    }
 }
 return {clear(){m.visible=false;count=0},draw,finish}
}
