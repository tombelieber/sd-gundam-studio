import { DoubleSide, ShaderMaterial } from 'three'
import {Pattern} from './neon-mesh.mjs'

const vertexShader= /* glsl */`
  attribute vec4 locationScale,streetEdge,tenancy,pigment,stock;
  varying vec3 place;
  varying vec4 vista;
  varying vec3 tint;
  varying vec2 uvPane;
  void main() {
    vec2 side=streetEdge.xy;
    vec2 right=vec2(side.y,-side.x);
    vec2 xz=locationScale.xz+right*position.x*streetEdge.z+side*position.z*streetEdge.w;
    place=vec3(xz.x,locationScale.y+position.y*(.947+.121*tenancy.y),xz.y);
    tint=pigment.rgb;
    vista=vec4(side,tenancy.y,clamp(pigment.w*2.+2.,2.1,7.5));
    uvPane=stock.xy;
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
  }
`

const fragmentShader= /* glsl */`
  uniform vec4 climate,streetRect;
  uniform float time;
  uniform sampler2D streetLight;
  varying vec3 place;
  varying vec4 vista;
  varying vec3 tint;
  varying vec2 uvPane;
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }

  void main(){
    vec3 eye=cameraPosition-place;
    float d=length(eye);
    vec3 v=eye/max(.001,d);
    vec3 n=vec3(vista.x,0.,vista.y);
    float angle=dot(v,n);
    if(angle<.005)discard;
    vec2 p=vec2(dot(place.xz,vec2(vista.y,-vista.x)),place.y);
    float sunset=smoothstep(.1,.75,climate.y);
    float rain=climate.x;
    float ageing=hash(floor(p*451.));
    vec2 cell=p*vec2(160.,97.);
    cell.y+=time*rain*mix(.2,2.2,hash(vec2(floor(cell.x))));
    float moisture=hash(floor(cell));
    float drop=smoothstep(.58,1.,moisture)*rain;
    vec2 delta=fract(cell)-.5;
    float bead=drop*(1.-smoothstep(.11,.22,length(delta)))*(1.-smoothstep(.3,1.,fwidth(cell.y)));
    vec3 ray=reflect(-v,n);
    ray.y+=bead*delta.y;
    vec3 wall=place+ray*(vista.w/max(.26,angle));
    vec3 light=texture2D(streetLight,(wall.xz-streetRect.xy)/streetRect.zw).rgb;
    vec2 lattice=vec2(dot(wall.xz,vec2(vista.y,-vista.x)),wall.y)*vec2(2.58,1.26);
    vec2 frame=abs(fract(lattice)-.5);
    float pane=1.-smoothstep(.34,.48,max(frame.x,frame.y));
    float warm=smoothstep(.61,.91,hash(floor(lattice)));
    vec3 building=mix(vec3(.062,.134,.19),vec3(.014,.027,.048),sunset);
    building+=pane*mix(vec3(.04,.071,.103),vec3(.35,.242,.15),warm)*(.5+.5*sunset);
    vec3 neon=light*(.4+.64*sunset)+tint*.03;
    vec3 color=mix(neon,building,smoothstep(.61,2.4,abs(wall.y)));
    color+=vec3(1.,.91,.78)*(.021*ageing+.15*bead);
    float frameEdge=1.-smoothstep(.018,.043,min(uvPane.x,1.-uvPane.x));
    float fresnel=pow(1.-angle,3.);
    float alpha=(.085+.55*fresnel+.34*bead+.16*frameEdge)*(1.-smoothstep(9.,17.,d));
    gl_FragColor=vec4(color,min(alpha,.72));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function shopGlass(uniforms){
  const glass=new ShaderMaterial({
    vertexShader,fragmentShader,uniforms,side:DoubleSide,transparent:true,depthWrite:false
  })
  glass.forceSinglePass=true
  return glass
}

export function panes(){
  const p=new Pattern()
  const spans=[-.466,-.219,.059,.25,.457]
  for(let i=1;i<spans.length;i++)p.face(spans[i-1],spans[i],.112,.711,.739,0)
  return p
}
