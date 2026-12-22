import * as T from 'three'
import {FXAAShader} from 'three/addons/shaders/FXAAShader.js'
import {full,bloom} from './atmosphere.js'
import {sparkle} from './gleam.js'
import {galaxy} from './sky.js'
export function composite(renderer,scene,camera,opticalCover={value:0},study=null) {
 const rt=new T.WebGLRenderTarget(8,8,{depthTexture:new T.DepthTexture(8,8,T.UnsignedIntType),samples:4,minFilter:T.LinearFilter,magFilter:T.LinearFilter})
 const ortho=new T.OrthographicCamera(-1,1,1,-1,0,1)
 // MSAA resolves the enamel edges. The depth contour and light passes need
 // a second, image-space resolve because they run after the scene has rendered.
 const graded=new T.WebGLRenderTarget(8,8,{depthBuffer:false})
 const uniformsAA=T.UniformsUtils.clone(FXAAShader.uniforms)
 uniformsAA.tDiffuse.value=graded.texture
 const resolve=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
   uniforms:uniformsAA,vertexShader:FXAAShader.vertexShader,fragmentShader:FXAAShader.fragmentShader,
   depthWrite:false,depthTest:false
 }))
 const halo=bloom(renderer,ortho,rt.texture)
 const size=new T.Vector2()
 const uniforms={opticalCover,pulseStudy:{value:0},inkDetail:{value:0},tabletop:{value:0},nebula:{value:0},eyes:{value:[new T.Vector3(),new T.Vector3()]},headOn:{value:0},gleam:{value:0},img:{value:rt.texture},zbuf:{value:rt.depthTexture},res:{value:size},paper:{value:0},pixel:{value:1},plain:{value:0},radiance:{value:halo.near},mist:{value:halo.far},zoom:{value:1},flare:{value:0},energy:{value:0},clock:{value:0},pan:{value:new T.Vector2()}}
 if(study)Object.assign(uniforms,study.uniforms)
 const pass=full(uniforms,`
 uniform sampler2D img,zbuf,radiance,mist;
 uniform vec2 res,pan;
 uniform float opticalCover,pulseStudy,pixel,paper,plain,zoom,flare,energy,clock,nebula,tabletop,inkDetail;
 ${study?.depth??'float depth(vec2 p){float z=texture2D(zbuf,p).x;return 24./(80.-79.7*z);}' }
 ${galaxy}
 ${study?.sparkle??sparkle}
 void main(){
   vec2 p=(t-.5)*res/res.y;
   vec4 rgba=texture2D(img,t);
   vec3 color=rgba.rgb;
   float z=depth(t);
   vec2 px=pixel/res;
   float edge=0.,occ=0.;
   vec3 sky;
   if(tabletop<.5)sky=space(p);
   else {
      float l=exp(-dot(p,p)*3.76);
      vec3 inkBg=vec3(.042,.066,.101)+vec3(.123,.156,.213)*l;
      vec3 pearlBg=vec3(.842,.865,.895)+vec3(.133,.117,.108)*l;
      sky=mix(inkBg,pearlBg,paper);
      if(tabletop>1.5)sky=mix(vec3(.112,.139,.185),vec3(.148,.181,.232),l);
      if(pulseStudy>.5&&paper<.5){
         float lift=exp(-dot(p-vec2(.22,.07),p-vec2(.22,.07))*2.73);
         sky=mix(vec3(.048,.069,.103),vec3(.11,.135,.181),lift);
      }
      vec2 d=abs(fract(p*16.-.5)-.5)/max(fwidth(p*16.),vec2(.00001));
      sky+=vec3(.032,.043,.069)*(1.-2.*paper)*(1.-smoothstep(.4,1.05,length(d)));
   }
   // Membranes move alpha toward 0.5 as their opacity rises. Depth
   // distinguishes the two branches, preserving ink on the opaque parts
   // while preventing ghost lines from the helmet behind a bright plume.
   float cover=rgba.a,ink=rgba.a;
   if(energy>.0001||opticalCover>.5){
      if(z>79.)cover=min(1.,rgba.a*2.);
      else{
        ink=clamp(2.*rgba.a-1.,0.,1.);
        cover=mix(rgba.a,1.,smoothstep(.28,.5,rgba.a));
      }
   }
   float glowInk=smoothstep(.77,.96,color.r)*smoothstep(.395,.59,color.b)*(1.-smoothstep(.70,.98,color.g));
   ink*=1.-glowInk*.968;
   if(ink>.002&&z<79.){
      vec2 del=1./res;
      float s=z*.4617/res.y/zoom;
      float rad=clamp(.139/s,8.,47.);
      for(int i=0;i<4;i++){
         float a=.785398*float(i);
         vec2 dir=vec2(cos(a),sin(a));
         vec2 k=px*dir;
         float u=depth(t+k)-z,w=depth(t-k)-z;
         float line=smoothstep(.017+1.49*s,.077+3.52*s,max(u,w))*smoothstep(.013,.063,abs(u+w));
         if(inkDetail>.5){
            float seam=smoothstep(.004+1.31*s,.018+2.61*s,max(u,w))*smoothstep(.0018,.011,abs(u+w));
            line=max(line,seam*.92);
         }
         edge=max(edge,line);
         float grad=abs(u)<abs(w)?u:-w;
         for(int j=1;j<=3;j++){
            float dist=float(j*j)*.109*rad;
            vec2 stepUV=dir*del*dist;
            float b=z-depth(t+stepUV),c=z-depth(t-stepUV);
            float correction=clamp(grad*dist/pixel,-s*dist*2.,s*dist*2.);
            float start=.006+s*dist*.04;
            occ+=smoothstep(start,start+.046,b+correction)*(1.-smoothstep(.078,.467,b));
            occ+=smoothstep(start,start+.046,c-correction)*(1.-smoothstep(.078,.467,c));
         }
      }
      color*=1.-vec3(.769,.742,.628)*min(.46,occ/28.)*ink;
      color=mix(color,vec3(.046,.051,.087)*rgba.a,edge*(.694+.129*step(1.5,tabletop))*ink);
   }
   vec3 col=sky*(1.-cover)+color;
   if(plain<.5){
     if(headOn>.01)col+=lens(t);
     col+=nebula*vec3(.015,.023,.036)*rgba.a;
     col+=nebula*vec3(.013,.022,.033)*smoothstep(-.1,.52,p.y);
     vec3 b=texture2D(radiance,t).rgb;
     vec3 diff=texture2D(mist,t).rgb;
     float exposure=1.-.52*paper*opticalCover;
     col+=(b*(.497+flare*.29)+diff*(.76+energy*.025+flare*.49))*exposure;
     col+=vec3(.13,.337,.63)*flare*exp(-length(p)*3.);
     col+=vec3(.028,.06,.18)*energy*exp(-length(p)*1.64);
     vec3 c1=texture2D(img,t+px*.539).rgb+texture2D(img,t-px*.539).rgb;
     vec3 c2=texture2D(img,t+px*vec2(-.539,.539)).rgb+texture2D(img,t+px*vec2(.539,-.539)).rgb;
     col+=((c1+c2)*.25-rgba.rgb)*(.165+.241*nebula)*rgba.a;
     col+=vec3(.041,.066,.102)*b*nebula+diff*(.335*nebula);
   }
   ${study?.finish??''}
   col+=(hash(gl_FragCoord.xy)-.5)*.006;
   gl_FragColor=vec4(col,1.);
 }`)
 function draw(){
    const sz=renderer.getDrawingBufferSize(new T.Vector2())
    if(!sz.equals(size)){
       size.copy(sz);rt.setSize(sz.x,sz.y)
       halo.resize(sz.x,sz.y)
       graded.setSize(sz.x,sz.y)
       uniformsAA.resolution.value.set(1/sz.x,1/sz.y)
       uniforms.pixel.value=renderer.getPixelRatio()*Math.min(3.18,Math.max(.86,innerHeight*.00144))
    }
    uniforms.zoom.value=camera.zoom
    renderer.setRenderTarget(rt)
    renderer.render(scene,camera)
    if(!uniforms.plain.value)halo.run()
    renderer.setRenderTarget(graded);renderer.render(pass,ortho)
    renderer.setRenderTarget(null);renderer.render(resolve,ortho)
 }
 return {draw,uniforms}
}
