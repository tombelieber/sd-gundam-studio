import {
  DoubleSide, ShaderMaterial, UniformsLib, UniformsUtils, Vector3, Vector4
} from 'three'
import { finishAtlas } from './skyline-materials.mjs'
import { roomShader } from './skyline-rooms.mjs'

const vertexShader=/* glsl */`
#include <fog_pars_vertex>
attribute vec4 surface;
varying vec3 point;
varying vec4 finish;
void main() {
  point=position;
  finish=surface;
  vec4 mvPosition=viewMatrix*vec4(position,1.);
  gl_Position=projectionMatrix*mvPosition;
  #include <fog_vertex>
}
`

const fragmentShader=/* glsl */`
#include <fog_pars_fragment>
varying vec3 point;
varying vec4 finish;
uniform vec3 sun;
uniform vec4 climate;
uniform sampler2D grain;
uniform bool hasRooms;
${roomShader}

vec3 cellHash(vec2 p) {
  vec3 a=fract(p.xyx*vec3(.1031,.1030,.0973));
  a+=dot(a,a.yxz+33.33);
  return fract((a.xxy+a.yxx)*a.zyx);
}
vec3 circuit(vec3 seed,vec3 row) {
  vec3 lamp=mix(vec3(.72,.89,1.08),vec3(1.18,.67,.32),step(.48,.57*seed.y+.43*row.z));
  return lamp*step(.61+row.y*.29,seed.x);
}
// Reuse the furniture and wall sheets seen through the intact glass. Some
// surviving fixtures are still lit, while smoke darkens the exposed floor.
vec3 interior(vec2 uv,vec3 n,vec3 view,float grime,float night) {
  vec3 seed=cellHash(floor(uv));
  vec3 row=cellHash(vec2(floor(uv.y),13.));
  vec2 p=fract(uv);
  float gap=min(min(p.x,1.-p.x),min(p.y,1.-p.y));
  float room=smoothstep(.012,.046,gap);
  vec3 lamp=circuit(seed,row);
  vec3 wall=vec3(.047,.054,.066)*(1.-.51*night);
  float loss=clamp(.7*row.x+.73*seed.y+.32*(.47-grime),0.,1.);
  vec3 c=wall*(.17+seed.z*.41)+lamp*(.018+.018*night)*(.67+.32*p.y);
  if (hasRooms) {
    vec2 tile=vec2(floor(seed.z*4.),floor(finish.x*10.+.5));
    vec3 ray=vec3(-dot(view.xz,abs(n.zx))*.64,view.y,max(.13,dot(view,n)));
    float lod=clamp(log2(max(.01,fwidth(uv.y))*127.),.0,4.9);
    vec3 rear=insideRoom(vec2(p.x,1.-p.y),tile,ray,lamp,
      (.14+.16*seed.z)*(1.-.69*night),.071+.33*night,lod);
    c=mix(c,rear,1.-.81*smoothstep(.48,.95,loss));
  }
  float edge=1.-smoothstep(.025,.058,abs(p.y-.06));
  c=mix(wall*.51,c,room);
  c+=vec3(.041,.038,.036)*edge*(1.-.85*night);
  // A small battery-backed stairwell light survives a mains failure.
  vec2 delta=(p-vec2(.27+.46*seed.y,.71))*vec2(1.,1.7);
  float signal=step(.91,seed.x)*smoothstep(.3,.96,night);
  float signPanel=1.-smoothstep(.037,.056,max(abs(delta.x),abs(delta.y)));
  c+=vec3(.086,.82,.64)*signal*(signPanel+.4*exp(-56.*dot(delta,delta)));
  float smoke=smoothstep(.17,.54,grime+.12*(1.-seed.y));
  return c*(.23+smoke*(.47+.54*grime));
}

void main() {
  vec3 n=normalize(cross(dFdx(point),dFdy(point)));
  vec3 view=normalize(cameraPosition-point);
  float cloud=climate.x,night=climate.y,flash=climate.z,wet=climate.w;
  float dusk=smoothstep(.08,.68,night),dark=smoothstep(.71,1.,night);
  vec3 sky=mix(vec3(.55,.72,.94),vec3(.215,.342,.561),dark);
  vec3 key=mix(vec3(1.08,.96,.82),vec3(1.24,.53,.21),dusk);
  key=mix(key,vec3(.29,.397,.63),dark)*(1.-.8*cloud);
  vec2 uv=abs(n.y)>.64?point.xz:vec2(abs(n.x)>.63?point.z:point.x,point.y);
  uv+=point.zy*.015;
  vec4 ground=texture2D(grain,uv*.0095);
  vec4 chips=texture2D(grain,uv*.0475);
  vec4 powder=texture2D(grain,uv*.2295);
  float low=ground.r,mid=chips.r,grit=powder.r;
  float ash=texture2D(grain,uv*.022+vec2(.37,.82)).r;
  float grime=.32*low+.31*mid+.23*grit+.14*ash;
  float k=finish.x;
  vec3 color;
  if (k<.5) {
    color=interior(finish.zw,n,view,grime,night)*(1.+flash);
  } else {
    float diffuse=max(dot(n,sun),0.);
    float metal=0.,glass=0.,spark=0.;
    vec3 albedo=vec3(.341,.304,.264);
    if (k<1.5) {
      albedo*=.67+.9*grime;
      albedo+=vec3(.19,.166,.145)*smoothstep(.68,.89,grit);
    } else if (k<2.5) {
      glass=1.;
      albedo=vec3(.049,.094,.126);
    } else if (k<3.5) {
      metal=.88;albedo=vec3(.167,.193,.215);
    } else if (k<4.5) {
      metal=.61;albedo=vec3(.163,.092,.064);
    } else if (k<5.5) {
      albedo=vec3(.591,.55,.489);
    } else if (k<6.5) {
      metal=.28;albedo=vec3(.095,.088,.082);
    } else if (k<7.5) {
      vec2 tile=abs(fract(uv*1.325)-.5);
      albedo=vec3(.177,.16,.148)*(1.-.39*smoothstep(.476,.5,max(tile.x,tile.y)));
    } else if (k<8.5) {
      albedo=vec3(.128,.115,.1);
    } else if (k<9.5) {
      albedo=vec3(.223,.192,.168);
    } else if (k<10.5) {
      metal=.56;
      float ribs=.5+.5*sin(uv.x*43.);
      vec3 paint=k>10.125?vec3(.52,.138,.066):vec3(.098,.238,.288);
      albedo=mix(paint,vec3(.078,.118,.152),ribs*.76);
      albedo=mix(albedo,vec3(.27,.146,.078),smoothstep(.54,.80,.41*ash+.24*mid+.35*grit));
    } else if (k<11.5) {
      metal=.42;
      albedo=mix(vec3(.037,.026,.017),vec3(.74,.43,.12),step(.54,fract((uv.x+uv.y)*3.)));
    } else if (k<12.5) {
      spark=1.;
    } else if (k<13.5) {
      // The powder breaks up at the perimeter, exposing the wet deck.
      float cutoff=finish.z+.41*(grit-.5)+.25*(mid-.5);
      if (cutoff>.74) discard;
      albedo=mix(vec3(.24,.21,.19),vec3(.14,.10,.08),ash)*(.78+.42*grime);
    } else if (k<14.5) {
      metal=.56;
      albedo=vec3(.62,.029,.037);
    } else {
      glass=1.;
      albedo=vec3(.05,.113,.202);
      float fissure=abs(chips.b+.36*(mid-.5)+.065*(grit-.5)-.41);
      glass*=.27+.73*smoothstep(.001,.025,fissure);
    }
    if (k<1.5 || (k>4.5 && k<9.5)) {
      float cut=abs(chips.b+.17*(mid-.5)+.036*(grit-.5)-.45);
      float score=(1.-smoothstep(.001,.033,cut))*smoothstep(.31,.57,low);
      float pits=smoothstep(.71,.85,powder.a)*.22;
      albedo*=1.-.49*score-pits;
      albedo+=vec3(.09,.083,.079)*smoothstep(.78,.94,powder.b);
      albedo*=.82+.29*chips.g;
    }
    float soot=1.-smoothstep(.15,.46,grime+.29*(ash-.5));
    vec3 dust=mix(albedo,vec3(.092,.081,.068),.58*soot)*(.62+.72*grime);
    vec3 fill=sky*(.28+.13*n.y)*(1.-.32*cloud)+flash*vec3(.46,.55,.71);
    fill+=dark*vec3(.069,.044,.031)*(.32+ash);
    float film=wet*max(.071*ground.g,smoothstep(.6,.95,n.y))*(1.-.74*soot);
    film*=.51+.74*powder.g;
    vec3 halfDir=normalize(view+sun);
    float spec=pow(max(0.,dot(n,halfDir)),mix(23.,83.,metal+glass));
    float fresnel=pow(1.-clamp(dot(view,n),0.,1.),4.);
    color=dust*(fill+key*diffuse*.83)*(1.-.38*film);
    color+=sky*(.035*metal+.09*film+.28*glass)*(.13+fresnel);
    color+=key*spec*diffuse*(.081+1.14*metal+film+3.8*glass);
    // A damaged bay retains the same circuit on its broken supports,
    // visibly tinting the exposed ceiling and the floor beneath it.
    if (dark>.01 && k<12.5 && finish.z!=0.) {
      float pitch=abs(finish.z);
      vec2 bay=vec2((finish.z>0.?point.x:point.z)/max(.78,pitch*1.81),
                    (point.y-finish.w)/pitch+.09*n.y);
      vec3 source=circuit(cellHash(floor(bay)),cellHash(vec2(floor(bay.y),13.)));
      float edge=1.-smoothstep(.23,.5,abs(fract(bay.x)-.5));
      color+=source*dust*(.12+.41*abs(n.y))*dark*edge;
    }
    color+=spark*vec3(3.4,.29,.044);
  }
  gl_FragColor=vec4(color*finish.y,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`

export function ruinMaterial(skyline) {
  const uniforms={
    ...UniformsUtils.clone(UniformsLib.fog),
    sun:{value:new Vector3(.8,.5,-.2).normalize()},
    climate:{value:new Vector4()},
    grain:skyline?.patina??{value:finishAtlas()},
    rooms:skyline?.rooms??{value:null},hasRooms:{value:!!skyline?.rooms?.value}
  }
  return new ShaderMaterial({uniforms,vertexShader,fragmentShader,side:DoubleSide,fog:true})
}
