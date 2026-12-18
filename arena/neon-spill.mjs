import { AdditiveBlending,DoubleSide,ShaderMaterial } from 'three'
import {Pattern} from './neon-mesh.mjs'

// Give wet paving an actual view of each shop, without a second world
// render. The reflected eye ray intersects two vertical planes: the display
// case and the perpendicular sign. The latter is visible from either side.
const vertexShader= /* glsl */`
  attribute vec4 locationScale,streetEdge,tenancy,pigment;
  varying vec4 lease,building,banner;
  varying vec3 place,gas;
  void main(){
    vec2 side=streetEdge.xy;
    vec2 tangent=vec2(side.y,-side.x);
    float width=streetEdge.z;
    float pad=min(2.83,pigment.w+.21);
    vec2 p=locationScale.xz+tangent*(width+3.8)*position.x+side*position.z*pad;
    place=vec3(p.x,locationScale.y+.037,p.y);
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
    lease=tenancy;
    building=streetEdge;
    banner=vec4(locationScale.w,pad,position.x*(width+3.8),position.z*pad);
    gas=pigment.rgb;
  }
`

const fragmentShader= /* glsl */`
  uniform sampler2D lettering;
  uniform vec4 climate;
  uniform float time;
  varying vec4 lease,building,banner;
  varying vec3 place,gas;

  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float grain(vec2 p){
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
  }
  float gate(vec2 st){
    vec2 a=smoothstep(vec2(.0),vec2(.07),min(st,1.-st));
    return a.x*a.y;
  }
  vec3 readSign(vec2 st,vec2 origin,vec2 size,float bias){
    vec2 tile=vec2(512.*mod(lease.x,4.),340.*floor(lease.x*.25));
    vec2 uv=(vec2(3.)+tile+origin+clamp(st,.009,.991)*size)/2048.;
    return texture2D(lettering,vec2(uv.x,1.-uv.y),bias).rgb*gate(st);
  }

  void main(){
    float seed=lease.y,width=building.z,depth=building.w;
    vec2 pos=banner.zw;
    float fade=1.-smoothstep(13.,40.,distance(cameraPosition,place));
    float lateral=abs(pos.x)-width*.5;
    float core=1.-smoothstep(-.06,.41,lateral);
    float edge=1.-smoothstep(.7,1.,pos.y/banner.y);
    float endFade=1.-smoothstep(1.,1.89,lateral);
    float mask=edge*endFade*fade*smoothstep(depth*.45,depth+.07,pos.y);
    if(mask<.002 || cameraPosition.y<place.y)discard;
    float on=max(smoothstep(.12,.74,climate.y),climate.x*.58);
    float wet=climate.z;
    vec2 q=place.xz;
    float warm=grain(q*vec2(3.6,3.9));
    float slump=grain(q*vec2(1.7,1.4));
    float walk=smoothstep(.14,.46,pos.y)*smoothstep(.12,.38,banner.y-pos.y);
    float roughness=mix(.7,.25,walk)+.75*(warm-.5)+.17*(1.-wet);
    float puddle=smoothstep(.37,.81,slump+.23*walk+.42*(wet-.55));
    // A raked light picks out tiny chips in the tile and rain dimples.
    vec2 ripple=vec2(grain(q*vec2(33.,26.)),grain(q.yx*vec2(31.,27.)))-.5;
    vec2 cell=q*9.;
    float d=length(fract(cell)-.5);
    float beat=fract(time*1.53+hash(floor(cell)));
    float ring=1.-smoothstep(.006,.092,abs(d-beat*.46));
    ripple+=climate.x*.34*ring*(1.-beat);
    float surface=.052+.061*clamp(roughness,.0,1.)-.045*puddle;
    vec2 uv=pos*vec2(3.,2.75);
    vec2 seam=abs(fract(uv)-.5);
    float joint=smoothstep(.008,.038,min(seam.x,seam.y)+.01*warm);
    float form=joint*.27+.71;
    vec3 ray=normalize(place-cameraPosition);
    ray.y=-ray.y;
    vec2 f=building.xy,side=vec2(f.y,-f.x);
    vec2 slope=vec2(dot(ray.xz,side),dot(ray.xz,f))+surface*ripple;
    ray.y=max(.004,ray.y+surface*ripple.x);
    float gloss=wet*(.096+.53*puddle+.145*walk)*(.38+.62*pow(1.-ray.y,2.));
    float blur=1.35+1.8*roughness;
    float wall=(pos.y-depth)/max(.001,-slope.y);
    vec2 point=vec2((pos.x+wall*slope.x)/width+.5,wall*ray.y/(.947+.121*seed));
    vec2 letters=vec2(point.x,1.-(point.y-.74)/.306);
    vec2 window=vec2(point.x,1.-point.y/.75);
    vec3 rgb=readSign(letters,vec2(167.,1.),vec2(337.,81.),blur)*.85;
    rgb+=readSign(window,vec2(167.,91.),vec2(337.,237.),blur)*.34;
    rgb*=step(.0,wall)*step(slope.y,.0);

    // Account for the small lateral lean of the projecting sign.
    float lateralSlope=slope.x-.017*seed*ray.y;
    float travel=(width*(.17-.32*seed)-pos.x)/max(.001,abs(lateralSlope))*sign(lateralSlope);
    float height=travel*ray.y;
    vec2 uvBlade=vec2(((pos.y+travel*slope.y)/lease.w-.19)/.8,
                      1.-(height-lease.z)/max(.18,banner.x));
    if(lateralSlope<0.)uvBlade.x=1.-uvBlade.x;
    vec3 signColor=readSign(uvBlade,vec2(1.),vec2(161.,331.),blur);
    rgb+=signColor*step(0.,travel)*step(.5,banner.x)*1.4;
    vec3 color=rgb*gloss*(.24+on);
    vec3 lamp=mix(vec3(1.,.57,.25),vec3(.47,.7,1.),smoothstep(.64,.86,seed));
    float house=.92+.08*sin((pos.x+.09)*21.5);
    color+=core*(lamp*.063+gas*.047)*house*exp(-.94*max(.0,pos.y-depth));
    color+=gas*.031*step(.5,banner.x)*exp(-1.7*abs(pos.x));
    color*=mask*form*(.15+.96*on)*(.76+.35*warm+.23*ripple.y);
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function spillSurface(uniforms) {
  const material=new ShaderMaterial({
    vertexShader,fragmentShader,uniforms,side:DoubleSide,depthWrite:false,
    transparent:true,blending:AdditiveBlending,
    polygonOffset:true,polygonOffsetFactor:-.41,polygonOffsetUnits:-2
  })
  material.forceSinglePass=true
  return material
}
export function pavement(){
  const p=new Pattern()
  p.lid(-.5,.5,0,0,1,0)
  return p
}
