import * as T from 'three'

// The two short ends and unequal sloping sides are measured in guard space.
// Height above the inset is a little over half the span below it.
const surface=`
 uniform float seed;
 float hash(float k){return fract(sin(k*67.452+12.12)*1713.7304);}
 float smoothNoise(float x){
   float k=floor(x),f=fract(x);
   return mix(hash(k),hash(k+1.),f*f*(3.-2.*f));
 }
 void main(){
    vec2 p=(st-.5)*vec2(2.84,4.79)-vec2(0.,.479);
    vec2 q=vec2(abs(p.x),p.y);
    float u=max(q.y/1.245,-q.y/2.21);
    float d=max(u,max((q.x+.586*q.y)/1.055,(q.x-.293*q.y)/1.055));
    float a=atan(p.x,p.y);
    float t=clock,phase=a*91.0;
    float twig=smoothNoise(phase+.046*t);
    float ray=smoothNoise(phase*.394);
    float wide=smoothNoise(a*11.);
    float tip=1.+.083*(twig-.5)+.048*(ray-.5)+.027*(wide-.5);
    float r=d/tip;
    float aa=clamp(fwidth(d),.0012,.019);
    float fill=1.-smoothstep(.986-aa,1.014+aa,r);
    float theta=smoothNoise(phase*1.29-.074*t);
    float flowing=smoothNoise(phase*.661+sin(r*9.-t*5.)*.331);
    float rays=pow(max(0.,theta),3.)*(.73+.27*sin(t*15.+phase+r*8.));
    float band=.604+.134*(ray-.5)+.055*(twig-.5);
    float rim=exp(-abs(r-.983)*64.)+.33*exp(-abs(r-.941)*194.);
    float facets=exp(-abs(r-band)*31.)*(.22+pow(ray,2.));
    vec3 slate=mix(vec3(.093,.233,.734),vec3(.15,.792,1.),wide);
    vec3 hue=mix(slate,vec3(.646,.516,1.),smoothstep(.03,.8,ray)-.17);
    float bands=.15+.24*flowing+.22*ray+.19*twig;
    float iris=(1.-smoothstep(.284,.609,d))*.66;
    vec3 body=hue*(bands+iris);
    body+=vec3(.39,.63,.95)*(.75*rays+.4*facets+.14*twig);
    body+=vec3(.45,.73,.94)*exp(-abs(d-.23)*9.4)*(.64+.5*theta);
    body*=1.-.42*smoothstep(band-.055,band+.063,r);
    vec3 c=fill*body+rim*vec3(.34,.83,1.)*(.48+.82*rays);
    c+=facets*vec3(.081,.682,1.)*.65;
    c+=vec3(.13,.68,1.)*.49*exp(-abs(r-.979)*12.);
    float rayLen=1.+.151*hash(floor(a*34.))+.46*seed;
    float strikes=pow(max(0.,smoothNoise(phase*.707)),9.);
    c+=vec3(.611,.831,1.)*strikes*(1.-smoothstep(.25,rayLen,r))*(.8+1.5*seed);
    c+=vec3(.39,.81,1.)*fill*seed*smoothstep(.54,1.,sin(27.*r-28.*t+twig*3.));
    // Leave the raised, faceted red gem readable through the core.
    float aperture=length(p*vec2(1./.147,1./.218));
    c*=smoothstep(.84,1.25,aperture);
    float alpha=fill*(.53+.27*iris)*smoothstep(.81,1.12,aperture);
    c*=vec3(1.016,.937,.996);
    c+=fill*vec3(.231,.171,.236)*(.56+.39*ray);
    c+=vec3(.327,.341,.43)*smoothstep(.95,.99,r)*fill;
    gl_FragColor=vec4(c*strength,alpha*min(1.,strength*1.58));
 }`
export function irises(actor,layer){
 const guards=['L','R'].map(side=>{
   const node=actor.nodes['Halo.'+side]
   const geo=new T.PlaneGeometry(2.84,4.79).translate(0,-.479,0)
   const layerFx=layer(node,geo,surface)
   layerFx.item.material.blendDst=T.OneMinusSrcAlphaFactor
   layerFx.item.material.blendDstAlpha=T.OneMinusSrcAlphaFactor
   return {node,...layerFx}
 })
 return (power,clock,enabled=true)=>{
    for(const {node,show,item,uniforms} of guards){
       item.visible=false
       if(!enabled||node.scale.x<.003)continue
       uniforms.seed.value=power
       show([1,1,1],(.712+.263*power)*T.MathUtils.smoothstep(node.scale.x,.003,.66),clock)
    }
 }
}
