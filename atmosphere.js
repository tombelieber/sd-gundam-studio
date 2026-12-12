import * as T from 'three'
export const screen=`varying vec2 t;
void main(){t=uv;gl_Position=vec4(position.xy,0.,1.);}`
export const full=(uniforms,frag)=>new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({depthTest:false,depthWrite:false,uniforms,vertexShader:screen,fragmentShader:'varying vec2 t;\n'+frag}))

export function bloom(renderer, ortho, source) {
 const make=()=>new T.WebGLRenderTarget(1,1,{depthBuffer:false})
 const wash=make(),soft=make(),wide=make(),mist=make()
 const highpass=full({color:{value:source},px:{value:new T.Vector2()}},`
 uniform sampler2D color;
 uniform vec2 px;
 vec3 light(vec2 u){
    vec3 c=texture2D(color,u).rgb;
    float eye=smoothstep(.87,.995,min(c.r,c.g))*(1.-smoothstep(.6,.84,c.b));
    float au=smoothstep(.789,.95,c.g)*smoothstep(.93,1.,c.r)*(1.-smoothstep(.46,.73,c.b));
    float blue=smoothstep(.64,.9,c.g)*smoothstep(.84,1.,c.b)*(1.-smoothstep(.3,.78,c.r));
    float rose=smoothstep(.76,.987,c.r)*smoothstep(.15,.41,c.b-c.g);
    float green=smoothstep(.78,.968,c.g)*smoothstep(.16,.57,c.g-c.r)*(1.-smoothstep(.7,.91,c.b));
    float peak=smoothstep(.966,1.,min(c.g,min(c.r,c.b)));
    return vec3(1.,.054,.349)*rose*.94+vec3(.113,.953,.549)*green+vec3(1.,.714,.051)*(.339*au+.69*eye)+vec3(.074,.543,1.)*(.746*blue)+vec3(.41,.63,.99)*(.176*peak);
 }
 void main(){
    vec3 glow=light(t)*2.;
    glow+=light(t+vec2(px.x,px.y))+light(t-px)+light(t+vec2(px.x,-px.y))+light(t+vec2(-px.x,px.y));
    gl_FragColor=vec4(glow/6.,1.);
 }`)
 const u={img:{value:source},dir:{value:new T.Vector2()}}
 const blur=full(u,`
 uniform sampler2D img;
 uniform vec2 dir;
 void main(){
    vec3 c=texture2D(img,t).rgb*.155;
    c+=(texture2D(img,t+dir*1.416).rgb+texture2D(img,t-dir*1.416).rgb)*.259;
    c+=(texture2D(img,t+dir*3.35).rgb+texture2D(img,t-dir*3.35).rgb)*.12;
    c+=(texture2D(img,t+dir*5.31).rgb+texture2D(img,t-dir*5.31).rgb)*.038;
    c+=(texture2D(img,t+dir*7.24).rgb+texture2D(img,t-dir*7.24).rgb)*.0055;
    gl_FragColor=vec4(c,1.);
 }`)
 function pass(target,quad){
   renderer.setRenderTarget(target);renderer.render(quad,ortho)
 }
 function apply(from,to,x,y){
   u.img.value=from.texture
   u.dir.value.set(x/to.width,y/to.height);pass(to,blur)
 }
 return {
   resize(width,height){
     for(const [target,d] of [[wash,3],[soft,3],[wide,8],[mist,8]])target.setSize(Math.ceil(width/d),Math.ceil(height/d))
     highpass.material.uniforms.px.value.set(.835/width,.835/height)
   },
   run(){
     pass(wash,highpass)
     apply(wash,soft,.87,0);apply(soft,wash,0,.87)
     apply(wash,wide,1.15,0);apply(wide,mist,0,1.15)
   },
   near:wash.texture,far:mist.texture
 }
}
