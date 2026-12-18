import * as T from 'three'
import {opticShader} from './cockpit-optic.mjs'
import {reliefShader} from './cockpit-depth.mjs'

// Shared undercoat, brushed alloys, lamp glass and the carbon glare shield.
// The background reflection turns with the flight camera. Microstructure
// stays on the part through the soft movement of the pilot's head.
const palette=[
  [0x12161c,.73,.02], [0x394058,.41,.53], [0xc9d6e0,.39,.20],
  [0x677082,.34,.61], [0xb9c0c8,.16,.91], [0x292f38,.43,.14],
  [0xd3a467,.26,.69], [0x57e3ff,.22,.27], [0xffb24a,.21,.55],
  [0x080c12,.66,.01], [0x868ca3,.36,.46], [0x93192b,.21,.29], [0xe6dbbe,.33,.28],
  [0x060917,.31,.59], [0x261641,.12,.18]
]

function grit(){
  const data=new Uint8Array(128*128*4)
  let seed=631
  for(let i=0;i<data.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    data[i]=seed>>>24
  }
  const texture=new T.DataTexture(data,128,128)
  texture.wrapT=texture.wrapS=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

// Accumulate the energy from the same live emitters as the exterior armour.
// This also catches the long rifle charging before its shot event arrives.
export function weaponLight(){
  const left=new T.Vector3(),right=new T.Vector3()
  const pos=new T.Vector3(),ink=new T.Vector3(),amber=new T.Vector3(1,.54,.091)
  function source(camera,point,tint,power){
    if(point.w<=.0001)return
    pos.set(point.x,point.y,point.z).applyMatrix4(camera.matrixWorldInverse)
    const bias=T.MathUtils.clamp(pos.x*.56,-.44,.44)
    const flux=power*point.w/(1+.34*pos.lengthSq())
    ink.set(tint.x,tint.y,tint.z)
    left.addScaledVector(ink,flux*(.5-bias))
    right.addScaledVector(ink,flux*(.5+bias))
  }
  function update(camera,lights,reduced){
    left.setScalar(0)
    right.setScalar(0)
    if(!lights||reduced)return
    const gain=lights.strength.value
    for(let i=0;i<lights.lightCount.value;i++){
      source(camera,lights.lightPoint.value[i],lights.lightColor.value[i],gain)
    }
    for(const pulse of lights.pulseLight.value)source(camera,pulse,amber,gain)
    left.clampScalar(0,.75)
    right.clampScalar(0,.75)
  }
  return {left,right,update}
}

const vertexShader=`
  uniform vec3 paints[15];
  uniform vec2 metals[15];
  attribute vec4 finish;
  varying vec3 point,eye,norm,coat;
  varying vec4 surface;
  varying vec2 pattern;
  void main(){
    point=position;
    pattern=finish.zw;
    vec4 vertex=modelViewMatrix*vec4(position,1.);
    eye=-vertex.xyz;
    norm=normalMatrix*normal;
    int k=int(finish.x+.5);
    coat=paints[k];
    surface=vec4(metals[k],finish.yx);
    gl_Position=projectionMatrix*vertex;
  }
`

const fragmentShader=`
  uniform float detail;
  uniform sampler2D grain, panorama, digits;
  uniform bool photo,compact;
  uniform vec3 sun, sunLight, ambient, port, starboard;
  uniform mat3 worldFromView;
  uniform vec4 effects, climate, flash;
  uniform vec2 arms;
  varying vec3 point,eye,norm,coat;
  varying vec4 surface;
  varying vec2 pattern;
  ${opticShader}
  ${reliefShader}
  vec3 reflection(vec3 r, float rough){
    vec3 dir=worldFromView*r;
    vec3 sky=mix(vec3(.04,.055,.065),vec3(.83,.96,1.1),smoothstep(-.18,.34,dir.y));
    if(photo && detail>0.){
      vec2 xy=vec2(atan(dir.z,dir.x)*.159155+.5,.5+asin(clamp(dir.y,-1.,1.))*.31831);
      sky=mix(sky,texture2D(panorama,xy,rough*4.).rgb,.74);
    }
    // The panoramic walls carry the sky color. The seat and the
    // instrument bay break up the remaining specular lobe.
    float open=1.-smoothstep(.17,.72,r.z);
    vec3 seat=vec3(.018,.028,.041)+smoothstep(.28,.89,r.y)*vec3(.14,.18,.215);
    // The polished edge sees the actual skyline and the weapon on that side.
    if(vision&&detail>1.&&rough<.49&&r.z<-.14){
      vec2 uv=.5+r.xy*vec2(.414,.72)/(-r.z);
      float inView=1.-smoothstep(.39,.49,max(abs(uv.x-.5),abs(uv.y-.5)));
      vec3 city=min(texture2D(outside,clamp(uv,.01,.99)).rgb,vec3(2.));
      sky=mix(sky,city,inView*(.82-rough));
    }
    return mix(seat,sky,open);
  }
  vec3 painted(vec3 n,vec3 v,float mat,vec3 reflected){
    vec3 albedo=coat;
    float rough=surface.x;
    float metal=surface.y;
    float edge=surface.z;
    vec2 mm=vec2(point.x+.51*point.z,point.y-.44*point.z);
    vec4 patina=texture2D(grain,mm/470.);
    vec4 grain1=texture2D(grain,mm/171.);
    float graphite=1.-smoothstep(.01,.2,abs(mat-5.));
    vec2 weave=(mm+vec2(mm.y,-mm.x))*vec2(.75,.75);
    vec2 thread=sin(weave*1.16);
    float fiber=(thread.x*thread.y)*graphite*(1.-smoothstep(.6,2.8,fwidth(mm.x)));
    if(detail>0.){
      // Finish wears first on the chamfers. Sparse flecks expose the primer.
      float worn=smoothstep(.77,.91,patina.g*.83+grain1.b*.17+.085*edge);
      float mark=texture2D(grain,mm*vec2(.00065,.0132)).b;
      float rub=clamp(.034*edge+.21*worn+.074*smoothstep(.74,.89,mark)*edge,0.,.94);
      if(mat<.1||mat>6.9||graphite>.9)rub*=.24;
      albedo=mix(albedo,vec3(.31,.29,.26),rub);
      albedo*=.81+.21*grain1.r+.115*patina.a+.38*fiber;
      rough=clamp(rough+.108*(patina.b-.5)-.082*edge-.07*rub,.1,.87);
      n=normalize(n+vec3((grain1.rg-.5)*(.034-.017*metal)+.025*fiber,0.));
      albedo*=mix(vec3(1.),vec3(.43,.37,.31),smoothstep(.75,.94,patina.r)*.68);
    }
    float nv=max(.001,dot(n,v));
    vec3 h=normalize(v+sun);
    float nh=max(0.,dot(n,h)),vh=max(0.,dot(v,h)),nl=max(0.,dot(n,sun));
    float a=rough*rough,a2=a*a;
    float d=nh*nh*(a2-1.)+1.;
    float k=pow(rough+1.,2.)*.125;
    float ggx=min(6.,.07958*a2/max(.00001,d*d*mix(nl,1.,k)*mix(nv,1.,k)));
    vec3 f0=mix(vec3(.035),albedo,metal);
    vec3 spec=mix(f0,vec3(1.),pow(1.-vh,5.));
    float grazing=pow(1.-nv,3.);
    float hemi=.48+.34*n.y-.13*n.z;
    float film=1.-.28*smoothstep(337.,522.,-point.y);
    float surround=smoothstep(280.,394.,-point.y)*(1.-smoothstep(19.,50.,abs(point.x)-275.));
    vec3 ambientSpec=mix(f0,vec3(1.-rough*.63),grazing);
    vec3 c=albedo*hemi*(1.-metal*.62)+ambientSpec*reflected*(.98-.48*rough);
    c*=ambient*film*(1.-surround*.21);
    c+=(albedo*(1.-metal*.86)*.3183+spec*ggx)*sunLight*nl;
    c+=sunLight*(.05+.063*edge)*grazing*max(.0,1.-abs(dot(v,sun))*.55);
    c*=visibility(point,n);
    // The optical lamp fittings spill into nearby rolled surfaces.
    float side=mix(arms.x,arms.y,step(0.,-eye.x));
    vec2 xy=vec2(abs(pattern.x),pattern.y);
    vec2 bulb=xy-vec2(164.,807.);
    vec2 contact=xy-vec2(0.,846.);
    float led=exp(-bulb.y*bulb.y*.009)*(1.-smoothstep(35.,63.,abs(bulb.x)));
    float rim=exp(-abs(length(contact)-78.)*.10);
    vec3 glow=mix(vec3(.06,.29,.23),vec3(.59,.28,.06),activation.y);
    vec3 status=mix(vec3(.88,.5,.009),vec3(1.,.023,.015),effects.y);
    vec3 light=mix(vec3(.003,.62,.88),vec3(.012,1.,.16),side);
    c+=light*led*(.093+.23*side)+glow*rim*.32;
    float frame=exp(-abs(xy.y-858.)*.048)*(1.-smoothstep(207.,300.,xy.x));
    c+=vec3(.11,.18,.38)*frame*.15;
    if(abs(mat-7.)<.1)c+=light*(.85+side+.26*effects.z);
    if(abs(mat-8.)<.1)c+=status*(1.42+2.*effects.x+effects.w);
    if(abs(mat-11.)<.1)c+=vec3(.74,.001,.014)*(.4+1.*activation.y+.41*effects.x);
    float firingSide=1.+flash.w*clamp(-eye.x/815.,-.82,.82);
    c+=(.17+.89*albedo)*flash.rgb*effects.x*.76*firingSide;
    vec3 spill=mix(port,starboard,smoothstep(-316.,316.,-eye.x));
    float bevel=max(0.,n.y*.87+abs(n.x)*.57);
    c+=spill*(.16+.52*bevel)*(.42+1.05*albedo+.63*metal*edge);
    float lip=max(0.,dot(n,normalize(sun+vec3(0.,.49,.58))));
    c+=sunLight*(edge*edge)*lip*(.049+.115*metal)*(1.-.73*climate.y);
    c+=sunLight*edge*max(0.,dot(n,-sun))*.047;
    float highlight=smoothstep(.16,.33,reflect(-v,n).y);
    c+=vec3(.053,.077,.13)*edge*highlight*metal;
    return c;
  }
  vec3 glass(vec2 q,vec3 reflected){
    // In narrow portrait views the thumb controls occupy the auxiliary
    // faces. Switch them to dim backing glass while the HUD shows telemetry.
    if(compact)return vec3(.004,.013,.024)+reflected*.018;
    vec2 uv=vec2(.5+q.x/664.,1.-(q.y-812.)/96.);
    vec3 c=texture2D(digits,uv,-.45).rgb;
    if(abs(q.x)<227.)c+=vec3(.053,.035,.135)*activation.y;
    c*=1.-.31*smoothstep(.67,.99,climate.z);
    c+=reflected*.053+vec3(.024,.047,.078)*effects.x;
    float gleam=exp(-abs(q.x*.071+q.y-846.)*.19);
    return c+vec3(.036,.048,.078)*gleam;
  }
  void main(){
    vec3 v=normalize(eye), n=normalize(norm);
    if(dot(n,v)<0.)n=-n;
    vec3 reflected=reflection(reflect(-v,n),surface.x);
    vec3 c;
    if(surface.w>13.5)c=projector(pattern,v,n,reflected);
    else if(surface.w>12.5)c=glass(pattern,reflected);
    else c=painted(n,v,surface.w,reflected);
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function finishes(uniforms) {
  const grain=grit()
  const paint=new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{...uniforms,grain:{value:grain},
      paints:{value:palette.map(([rgb])=>new T.Color(rgb))},
      metals:{value:palette.map(([,rough,metal])=>new T.Vector2(rough,metal))}
    },
    vertexShader,fragmentShader
  })
  paint.addEventListener('dispose',()=>grain.dispose())
  return paint
}
