import * as T from 'three'
import {coverage} from './pulse-trails'

// Match membrane coverage in the compositor. Opaque emission hides ink from
// the object behind it, while a transparent halo leaves the surface intact.
export const paintedLight={...coverage,blendSrcAlpha:T.ConstantAlphaFactor,blendAlpha:.5}

// A path has a real centreline in 3D. Extrude its tiny screen-facing
// cross section in the vertex shader to avoid flat arcs on camera turns.
const vert=`
 attribute vec4 tangentWidth;
 attribute vec4 dye;
 varying vec4 color;
 varying float across;
 void main(){
   vec3 p=(viewMatrix*vec4(position,1.)).xyz;
   vec3 tangent=mat3(viewMatrix)*tangentWidth.xyz;
   vec3 side=cross(tangent,-p);
   side=dot(side,side)>1.e-12?normalize(side):vec3(1.,0.,0.);
   across=sign(tangentWidth.w);
   color=dye;
   gl_Position=projectionMatrix*vec4(p+side*tangentWidth.w,1.);
 }`
const frag=`
 varying vec4 color;
 varying float across;
 void main(){
    float y=abs(across);
    float aa=clamp(fwidth(across)*.57,.032,.68);
    float hot=1.-smoothstep(.186-aa,.31+aa,y);
    float soft=exp(-3.9*y*y)*(1.-smoothstep(.72,1.,y));
    float lobe=1.-smoothstep(.39-aa,.49+aa,y);
    vec3 rgb=color.rgb*(lobe+.375*soft)+mix(color.rgb,vec3(1.),.58)*hot*.321;
    gl_FragColor=vec4(rgb,lobe*.88)*color.a;
 }`

export function calligraphy(scene){
 const capacity=12288
 const geo=new T.BufferGeometry()
 const stride=11
 const store=new T.InterleavedBuffer(new Float32Array(stride*2*capacity),stride)
 store.setUsage(T.DynamicDrawUsage)
 const attr=(name,size,start)=>geo.setAttribute(name,new T.InterleavedBufferAttribute(store,size,start))
 attr('position',3,0);attr('tangentWidth',4,3);attr('dye',4,7)
 const indices=new Uint16Array(6*(capacity-1))
 for(let i=0,j=0;i<capacity-1;i++,j+=2)indices.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
 geo.setIndex(new T.BufferAttribute(indices,1))
 const material=new T.ShaderMaterial({...paintedLight,side:T.DoubleSide,forceSinglePass:true,vertexShader:vert,fragmentShader:frag})
 const ink=new T.Mesh(geo,material)
 ink.name='Light filaments';ink.frustumCulled=false;ink.visible=false;ink.layers.set(1)
 ink.renderOrder=63
 scene.add(ink)
 const a=store.array,points=new Float64Array(64*4)
 const o=new T.Vector3(),x=new T.Vector3(),y=new T.Vector3(),z=new T.Vector3()
 let cursor=0,radius=1
 function align(origin,axis,size){
    o.copy(origin);radius=size
    x.copy(axis)
    y.set(0,1,0)
    if(Math.abs(axis.y)>.976)y.set(0,0,1)
    z.crossVectors(x,y).normalize()
    y.crossVectors(z,x)
    x.multiplyScalar(size);y.multiplyScalar(size);z.multiplyScalar(size)
 }
 // The first and last pair of vertices degenerate to points, so a single
 // indexed strip spans every independent brush stroke in all eight paths.
 function curve(n,tint,opacity,sample){
   if(opacity<.008)return
   const total=n+3
   if(cursor+total>capacity||n>=64)throw Error('Spectrum path budget exceeded')
   for(let j=0;j<=n;j++){
      const v=sample(j/n,j)
      const k=j*4,[l,h,a0,w]=v
      const b=Math.cos(a0)*h,c=Math.sin(a0)*h
      points[k]=o.x+x.x*l+y.x*b+z.x*c
      points[k+1]=o.y+x.y*l+y.y*b+z.y*c
      points[k+2]=o.z+x.z*l+y.z*b+z.z*c
      points[k+3]=w
   }
   for(let i=-1;i<=n+1;i++){
      const j=Math.min(n,Math.max(i,0)),k=j*4
      const lo=Math.max(0,k-4),hi=Math.min(n*4,k+4)
      const dx=points[hi]-points[lo],dy=points[hi+1]-points[lo+1],dz=points[hi+2]-points[lo+2]
      const r=i===j?Math.max(.000001,points[k+3])*radius:0
      for(let side=-1;side<=1;side+=2){
        let v=2*stride*cursor+(side===-1?0:stride)
        a[v++]=points[k];a[v++]=points[k+1];a[v++]=points[k+2]
        a[v++]=dx;a[v++]=dy;a[v++]=dz;a[v++]=r*side
        a[v++]=tint[0];a[v++]=tint[1];a[v++]=tint[2];a[v]=opacity
      }
      cursor++
   }
 }
 function flush(){
    if(!cursor)return
    geo.setDrawRange(0,(cursor-1)*6)
    store.clearUpdateRanges()
    store.addUpdateRange(0,cursor*2*stride)
    store.needsUpdate=true
    ink.visible=true
 }
 return {align,curve,flush,clear(){cursor=0;ink.visible=false}}
}
