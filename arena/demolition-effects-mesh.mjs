import * as T from 'three'
import { seed } from './fx-shapes.mjs'
import { compressBay,exposedSlab } from './demolition-effects-slab.mjs'
import { towerCorners,towerRings } from './demolition-effects-crush.mjs'

// Fragments use a fixed number of streams, independent of the number of impacts.
// Local +Z points through the outer skin of the wall.
const vertexShader=`
  attribute vec4 center,turn,span,profile;
  attribute float surface,hide;
  varying vec3 world,local,grid;
  varying vec2 course;
  varying vec4 skin;
  ${compressBay}
  void main(){
    if(hide>.5){world=local=grid=vec3(0.);course=vec2(0.);skin=vec4(0.);gl_Position=vec4(2.,2.,2.,1.);return;}
    vec3 shape=position;
    float type=fract(center.w);
    course=vec2(0.);
    if(center.w>4.){
      // Follow the surviving landmark's shaft and crown. The fixed
      // storey heights still agree at both ends of each detached bay.
      float h=mix(profile.y,profile.z,shape.y+.5);
      course=vec2(profile.x,h);
      if(profile.x==2.){
        shape.xz*=.898-.145*clamp((h-.082)/.848,0.,1.)-.017*smoothstep(.93,1.,h);
      }else if(profile.x==1.){
        float width=1.-.019*smoothstep(.337,.359,h)-.029*smoothstep(.566,.588,h)
          -.038*smoothstep(.707,.729,h)-.052*smoothstep(.838,.86,h)
          -.072*smoothstep(.86,.936,h)-.277*smoothstep(.936,1.,h);
        shape.xz*=width*(vec2(.955)+.13*(1.-smoothstep(vec2(.36),vec2(.49),abs(shape.xz))));
      }
      shape.y+=.043*smoothstep(0.,.53,-span.w)*sin(18.*shape.x+11.*shape.z);
    }else if(surface>2.5){
      // Irregular facets keep broad splinters and needles from tumbling
      // as identical quadrilaterals. The beveled rim follows the same cut.
      shape.x*=.46+.54*type;
      shape.x+=shape.y*(type-.5)*.54;
      shape.y+=shape.x*(.45-type)*.41;
    }else if(center.w< -2.){
      // A bent steel pole or board, still aligned with its original road.
      shape.x+=.014*sin(6.*shape.y+type*38.);
    }else if(center.w<0.){
      // Reuse the aggregate batch for concrete slabs. Expand its tapered
      // caps to retain the width of the roadway and the column throat.
      shape.xy*=1.+.56*abs(shape.z);
      float torn=sin(shape.x*16.+type*17.)+.38*cos(31.*shape.y+type*12.);
      shape.y+=.085*torn+.39*(type-.5)*shape.x;
      shape.x+=.045*sin(19.*shape.y+type*42.);
      shape.z+=.13*torn*abs(shape.y);
    }else if(span.x>.54){
      // Change the break angle, side and depth of neighbouring wall shards.
      float score=shape.x*shape.y;
      shape.x*=.52+.35*type;
      shape.x+=shape.y*(type-.5)*.82;
      shape.y+=.15*sin(11.*score+type*11.)+.1*shape.x;
      shape.z+=shape.y*shape.x*1.39;
    }
    vec3 p=shape*span.xyz;
    local=p;
    grid=position;
    vec3 offset=p+2.*cross(turn.xyz,cross(turn.xyz,p)+turn.w*p);
    float heat=span.w;
    if(span.w< -1.){
      offset=compressBay(offset,-1.-span.w,position,profile.w);
      heat=-1.-profile.w;
    }
    world=center.xyz+offset;
    skin=vec4(surface,type,center.w<0.?floor(center.w):mod(floor(center.w),4.),heat);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }
`

const fragmentShader=`
  uniform vec3 sun,sky;
  uniform sampler2D panorama;
  uniform float reflection;
  uniform vec4 climate;
  varying vec3 world,local,grid;
  varying vec2 course;
  varying vec4 skin;
  float grain(vec3 p){
    p=fract(p*vec3(.1031,.103,.0973));
    p+=dot(p,p.yxz+33.33);
    return fract((p.x+p.y)*p.z);
  }
  ${exposedSlab}
  vec3 pane(vec3 V,vec3 N,float shine){
    vec3 r=reflect(-V,N);
    float horizon=smoothstep(-.4,.56,r.y);
    float edge=pow(1.-clamp(dot(V,N),0.,1.),3.);
    vec3 glass=mix(vec3(.014,.033,.061)*climate.x,sky*vec3(.36,.62,1.04),horizon);
    // Keep the same horizon and cloud azimuth as the standing facade.
    if(reflection>0.){
      vec2 uv=vec2(fract(atan(r.z,r.x)*.159155+.808),.544+asin(clamp(r.y,0.,.995))*.30);
      vec3 clouds=texture2D(panorama,uv).rgb*vec3(.71,.88,1.);
      glass=mix(glass,clouds,reflection*smoothstep(-.13,.19,r.y));
    }
    float glint=pow(max(0.,dot(r,sun)),52.);
    return glass*(.63+.57*skin.y)+edge*vec3(.48,1.,1.18)*climate.x
      +glint*shine*vec3(1.3,1.21,.98)*climate.y;
  }
  void main(){
    vec3 N=normalize(cross(dFdx(world),dFdy(world)));
    vec3 V=normalize(cameraPosition-world);
    float key=max(0.,dot(sun,N));
    float spec=pow(max(0.,dot(N,normalize(V+sun))),27.);
    vec3 light=(.27+.13*N.y)*climate.x*vec3(.85,.93,1.08)
      +key*climate.y*vec3(1.08,.99,.87);
    float pixel=length(fwidth(local));
    float detail=1.-smoothstep(.013,.055,pixel);
    float aggregate=grain(floor(local*61.+skin.y*7.));
    float fine=grain(floor(local*179.-skin.y*19.));
    float noise=.5+.49*(aggregate-.5)*detail+.71*(fine-.5)*(1.-smoothstep(.002,.013,pixel));
    vec3 base=vec3(.319,.295,.258)*(.64+.53*skin.y);
    // Pulverised edges have a coarse aggregate and internal dark strata.
    float seam=fract(local.z*13.+noise*.32);
    base*=1.+detail*(.82*(noise-.5)-.38*step(.91,seam));
    vec3 color=base*light;
    float crush=max(0.,-1.-skin.w);
    if(skin.z<0. && skin.x<1.5){
      float top=smoothstep(.29,.41,grid.z);
      float line=1.-smoothstep(.021,.036,abs(local.x+.42*(skin.y-.5)));
      vec3 asphalt=mix(vec3(.09,.105,.128),vec3(.69,.64,.54),line*step(.46,skin.y));
      vec3 mixStone=mix(vec3(.14,.155,.17),base,noise);
      color=(skin.z< -1.5?mixStone:mix(mixStone,asphalt,top))*(.69+.66*noise)*light;
      if(skin.z< -2.5)color=mix(vec3(.045,.071,.085),vec3(.26,.32,.33),noise)*light+.58*spec*climate.y;
    }else if(skin.x>4.5){
      color=exposedSlab(grid.xz,step(skin.x,5.5),light,skin.y,crush);
    }else if(skin.x>3.5){
      // Slumped curtain wall. Score the mullions with open floors, dark
      // spandrels and triangles of failed glazing close to broken edges.
      float distress=smoothstep(.09+.56*course.y,.98,-skin.w);
      vec2 uv=vec2(local.x+local.z*.76,local.y)*vec2(2.44,1.17);
      if(course.x>.5){
        uv.y=course.y*(course.x>1.5?115.:91.87);
        uv.x=(abs(grid.x)>abs(grid.z)?local.z:local.x)*3.4+.5;
      }
      vec2 edge=abs(fract(uv)-.5);
      vec2 aa=clamp(fwidth(uv),vec2(.004),vec2(.4));
      vec2 mask=1.-smoothstep(vec2(.448,.364)-aa,vec2(.448,.364)+aa,edge);
      float paneNoise=grain(vec3(floor(uv),skin.y));
      float wound=grain(floor(local*.51)+skin.y);
      float fracture=paneNoise*.33+.63*wound+.11*noise;
      float zone=smoothstep(.06,.5,abs(grid.y));
      float missing=distress*(.04+.36*zone)+.31*crush;
      if(fracture+missing>1.07-.07*distress)discard;
      float broken=smoothstep(.63,.79,fracture+.41*missing)*distress;
      float glass=mask.x*mask.y;
      float skyBand=.18*cos(local.y*.82+skin.y*12.)+.84;
      vec3 face=pane(V,N,1.4)*(.35+.24*paneNoise)*skyBand+vec3(.024,.046,.104)*climate.x;
      float windows=grain(vec3(floor(uv*vec2(.33,1.)),skin.y));
      face+=climate.w*step(.69+distress*.32,windows)*vec3(.73,.45,.21);
      face=mix(face,vec3(.008,.012,.021),broken);
      vec3 frame=vec3(.21,.25,.27)*(.69+.36*paneNoise)*light;
      color=mix(frame,face,glass*mix(.65,1.,skin.z));
      if(course.x<.5){
        // Keep generic falling towers matched to Hong Kong's slate-teal
        // photogrammetry facades and darken progressively under shear stress.
        vec3 slate=vec3(dot(color,vec3(.28,.59,.13)))*vec3(.92,.99,1.03);
        color=mix(color,slate,.42)*(1.-.18*distress-.22*crush);
      }
      if(course.x>.5){
        // The initial reflection survives until the adjacent fastenings
        // give way. Bright fins around Two IFC close over the light well.
        float bevel=smoothstep(.336,.367,min(abs(grid.x),abs(grid.z)));
        vec3 intact=(.85+.07*course.y+.23*paneNoise)*vec3(.092,.119,.175)*climate.x;
        intact+=.082*pane(V,N,.5);
        intact*=(.75+.32*mask.y+.07*mask.x)*(1.-.17*bevel);
        intact+=climate.w*step(.68,windows)*glass*vec3(.78,.51,.22);
        if(course.x<1.5&&course.y>.936){
          float fin=.52+.23*cos(4.6*uv.x);
          intact=mix(intact,fin*climate.x*vec3(.81,.86,.91),.63*smoothstep(.934,.974,course.y));
        }
        vec3 failed=mix(color,vec3(dot(color,vec3(.26,.63,.11))),.26);
        color=mix(intact,failed,.08+.77*distress+.13*crush);
      }
    }else if(skin.x>2.5){
      // Iron-green fracture edge around a thin, brighter polished face.
      vec3 reflection=pane(V,N,12.);
      vec3 cut=vec3(.26,.66,.64)*(.27*climate.x+.85*key*climate.y);
      color=reflection+step(3.15,skin.x)*(cut+.85*spec*climate.y);
    }else if(skin.x>1.5){
      // Raw and oxidised steel, catching light as a bent bar rolls over.
      color=mix(vec3(.065,.053,.048),vec3(.18,.113,.085),noise)*light;
      color+=spec*vec3(1.22,1.04,.92)*climate.y;
    }else if(skin.z>1.5){
      // Cargo fragments retain the painted sheet on both sides. The same
      // twenty trapezoidal folds cover 11.58 units on an intact container.
      vec3 paint=mix(vec3(.067,.205,.31),vec3(.48,.109,.051),step(2.5,skin.z));
      float u=local.x*(20./11.58)+skin.y;
      float ridge=cos(u*6.283185);
      float gain=1.-smoothstep(.17,.54,fwidth(u));
      float relief=clamp(1.63*ridge,-1.,1.)*gain;
      float edge=1.-smoothstep(.12,.71,abs(ridge));
      vec3 steel=mix(paint,vec3(.22,.23,.22),.24*noise+step(.92,noise)*.53);
      color=steel*(.86+.22*relief)*light;
      color+=spec*(1.+1.4*edge*gain)*vec3(.84,.9,.95)*climate.y;
    }else if(skin.x>.5){
      // A broken sheet retains the mullions or plaster from the occupied side.
      vec2 cell=local.xy*vec2(2.8,1.56)+skin.y;
      vec2 edge=abs(fract(cell)-.5);
      vec2 aa=clamp(fwidth(cell),vec2(.002),vec2(.42));
      vec2 paneMask=1.-smoothstep(vec2(.468,.432)-aa,vec2(.468,.432)+aa,edge);
      float glass=paneMask.x*paneMask.y;
      vec3 stone=mix(vec3(.63,.58,.52),vec3(.135,.17,.19),skin.z);
      float damage=grain(vec3(floor(cell),skin.y));
      vec3 face=pane(V,N,2.6)*(.54+.47*damage);
      color=mix(stone*light,mix(vec3(.013,.019,.034),face,step(.24,damage)),glass*skin.z);
      if(skin.z>.5){
        // Cracks cut through failed bays, catching a last strip of light
        // before a hard landing knocks out the unsupported pane.
        vec2 paneUV=fract(cell);
        float split=mix(paneUV.x,1.-paneUV.x,step(.5,damage));
        float cut=paneUV.y-split+.09*sin(24.*split+40.*damage)*sin(5.*split);
        float width=max(.009,aa.x+aa.y);
        float open=step(.0,-skin.w-.5)*step(.48,damage+cut*.47+.1*noise);
        color=mix(color,vec3(.018,.029,.037)*light,glass*open);
        float rim=(1.-smoothstep(0.,width,abs(cut)))*step(.41,damage);
        color+=vec3(.41,.68,.77)*rim*glass*detail*climate.x;
      }
    }
    if(crush>.67&&grain(floor(grid*14.)+skin.y)<smoothstep(.67,.997,crush))discard;
    color+=max(0.,skin.w)*vec3(2.78,.62,.077)*(.55+noise);
    float dist=length(cameraPosition-world);
    color=mix(color,sky,1.-exp(-climate.z*climate.z*dist*dist));
    gl_FragColor=vec4(color,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

// Extrude the irregular outline through two different fracture planes. The
// bevel catches a hard rim even when the underside is backlit.
function geometry(kind){
  const vertices=[],surface=[]
  function tri(a,b,c,s){
    vertices.push(...a,...b,...c)
    surface.push(s,s,s)
  }
  function strip(a,b,s){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length
      tri(a[i],a[j],b[i],s)
      tri(b[i],a[j],b[j],s)
    }
  }
  function cap(r,s){
    for(let i=1;i<r.length-1;i++)tri(r[0],r[i],r[i+1],s)
  }
  if(kind==='tower'){
    // Surfaces 5 and 6 separate the torn skin from recessed floor plates.
    // Shell and landing solver share every corner of the curtain wall.
    const ring=(y,r)=>towerCorners.map(([x,z])=>[x*r,y,z*r])
    const shell=towerRings.map(([y,r])=>ring(y,r))
    cap(shell[0],5)
    cap(shell.at(-1),5)
    for(let i=1;i<shell.length;i++)strip(shell[i-1],shell[i],4)
    const core=ring(-.49,.47)
    strip(core,ring(.49,.47),2)
    for(let i=-2;i<=2;i++){
      const slab=ring(i*.175,.974)
      cap(slab,6)
      strip(slab,ring(i*.175+.023,.974),0)
    }
    for(const [index,[x,z]] of towerCorners.entries()){
      const band=(y,a)=>[[x-.006,y,z],[x+.006,y,z],[x+.006,y,z+.011],[x-.006,y,z+.011]]
        .map(([u,v,w])=>[u*a,v,w*a])
      strip(band(-.49,1.005),band(.48,1.005),2)
      strip(band(.48,1.005),band(.51+.034*seed(index),.973),2)
    }
  }else if(kind==='glass'){
    const cut=[[-.5,.18],[.45,.5],[.39,-.12],[-.22,-.5]]
    const face=cut.map(([x,y])=>[x*.95,y*.95,.5])
    const back=cut.map(([x,y])=>[x,y,-.5])
    cap(face,3)
    cap(back,3)
    strip(face,back,3.35)
  }else{
    const wall=kind==='wall'
    const outline=wall?[[-.5,-.39],[-.27,-.5],[.28,-.46],[.48,-.24],[.5,.33],
      [.17,.5],[-.36,.45],[-.46,.21]]:[[-.47,-.08],[-.25,-.5],[.38,-.26],[.49,.2],[.06,.5]]
    const section=(i,z,k)=>outline.map(([x,y],j)=>[
      x*k,y*k,z+(seed(j+i)-.5)*(wall?.11:.35)])
    const front=section(41,.46,wall?.97:.75),back=section(72,-.42,wall?.93:.61)
    const breakLine=section(20,0,1)
    cap(front,wall?1:0)
    cap(back,0)
    strip(front,breakLine,0)
    strip(breakLine,back,0)
    if(wall){
      // Rebar is physically attached. Every rod has a torn, deflected end.
      const beam=(x,y,z)=>[[x-.005,y,z-.045],[x+.005,y,z-.045],
        [x+.005,y,z+.045],[x-.005,y,z+.045]]
      for(const [i,x] of [-.31,-.18,.19,.27].entries()){
        const z=.27*seed(10+i)-.16,sign=i===2?-1:1
        const joint=beam(x,sign*.52,z)
        strip(beam(x,sign*.32,z),joint,2)
        strip(joint,beam(x+.075*(seed(i)-.5),sign*(.58+.11*seed(4+i)),z-.4),2)
      }
    }
  }
  const shape=new T.InstancedBufferGeometry()
  shape.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  shape.setAttribute('surface',new T.Float32BufferAttribute(surface,1))
  return shape
}

export function batch(scene,name,shape,material,capacity,channels,masked=false){
  const stride=channels.length*4
  const buffer=new T.InstancedInterleavedBuffer(new Float32Array(capacity*stride),stride)
  buffer.setUsage(T.DynamicDrawUsage)
  channels.forEach((name,i)=>shape.setAttribute(name,new T.InterleavedBufferAttribute(buffer,4,i*4)))
  if(masked){
    const hide=new T.InstancedBufferAttribute(new Float32Array(capacity),1)
    hide.setUsage(T.DynamicDrawUsage)
    shape.setAttribute('hide',hide)
  }
  const mesh=new T.Mesh(shape,material)
  mesh.name=name
  mesh.frustumCulled=false
  mesh.visible=false
  shape.instanceCount=0
  scene.add(mesh)
  function upload(count){
    shape.instanceCount=count
    mesh.visible=count>0
    if(!count)return
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0,count*stride)
    buffer.needsUpdate=true
  }
  function dispose(){
    mesh.removeFromParent()
    shape.dispose()
  }
  return {mesh,upload,dispose,data:buffer.array}
}

export function rubbleMesh(scene,limits){
  const sun=new T.Vector3(),sky=new T.Color(),climate=new T.Vector4()
  const uniforms={sun:{value:sun},sky:{value:sky},climate:{value:climate},
    panorama:{value:null},reflection:{value:0}}
  const material=new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,side:T.DoubleSide})
  material.defaultAttributeValues.profile=[0,0,0,0]
  material.defaultAttributeValues.hide=[0]
  const groups=Object.entries(limits).map(([kind,count])=>batch(scene,
    'Falling '+kind,geometry(kind),material,count,
    kind==='tower'?['center','turn','span','profile']:['center','turn','span'],kind==='tower'))
  function update(weather){
    if(weather?.sun)sun.copy(weather.sun)
    else sun.set(.76,.61,-.21)
    if(scene.fog)sky.copy(scene.fog.color)
    else sky.setHex(0xb7d1dc)
    const night=weather?.night??0,cloud=weather?.cloud??0
    const env=scene.environment
    uniforms.panorama.value=env&&!env.isCubeTexture&&!env.isRenderTargetTexture?env:null
    uniforms.reflection.value=uniforms.panorama.value ? .77*(1-night)*(1-.8*cloud) : 0
    climate.set(1-.67*night-.27*cloud,(1-.61*night)*(1-.77*cloud)+(weather?.lightning??0),
      scene.fog?.density??.001,night)
  }
  function dispose(){
    for(const group of groups)group.dispose()
    material.dispose()
  }
  return {groups,uniforms,update,dispose}
}
