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
      }else if(profile.x==4.){
        float t1=smoothstep(.39,.43,h), t2=smoothstep(.64,.68,h), t3=smoothstep(.77,.81,h), t4=smoothstep(.82,.85,h);
        float sx=1.-.04*t1-.10*t2-.28*t4;
        float sz=1.-.04*t1-.05*t2-.17*t3-.15*t4;
        shape.x=shape.x*sx+.11*t4;
        shape.z=shape.z*sz-.07*t3-.08*t4;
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
        uv.y=course.y*(course.x>3.5?65.:course.x>1.5?115.:91.87);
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
// Keep generic falling towers matched to Hong Kong's architectural palette
        // (warm limestone/concrete, cool glass-curtain, muted terracotta) using a
        // deterministic per-tower seed so un-surveyed buildings never pop to one
        // uniform slate-teal box.
        float pTone=grain(vec3(skin.y*13.7,floor(world.x*.05),floor(world.z*.05)));
        vec3 warmConcrete=vec3(.62,.57,.50);
        vec3 coolGlass=vec3(.44,.52,.58);
        vec3 terra=vec3(.56,.46,.41);
        vec3 facadeTint=pTone<.38?warmConcrete:pTone<.76?coolGlass:terra;
        vec3 matched=vec3(dot(color,vec3(.28,.59,.13)))*facadeTint*1.75;
        color=mix(color,matched,.48)*(1.-.18*distress-.22*crush);
      }
      if(course.x>.5){
        // The initial reflection survives until the adjacent fastenings
        // give way. Bright fins around Two IFC close over the light well.
        float bevel=smoothstep(.336,.367,min(abs(grid.x),abs(grid.z)));
        vec3 baseTint=course.x>3.5?vec3(.145,.122,.104):vec3(.092,.119,.175);
        vec3 intact=(.85+.07*course.y+.23*paneNoise)*baseTint*climate.x;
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

const tslRt = () => globalThis.__ARENA_WEBGPU_RUNTIME__ || null

function makeRubbleMeshNodeMaterial(rt, uniforms, isTower = true) {
  const { TSL, WebGPU } = rt
  const {
    Fn, If, Discard, vec2, vec3, vec4, float,
    abs, asin, atan, clamp, cos, cross, dFdx, dFdy, dot, exp, floor, fract, fwidth,
    length, max, min, mix, mod, normalize, pow, reflect, sin, smoothstep, sqrt, step,
    attribute, cameraPosition, cameraViewMatrix, cameraProjectionMatrix,
    positionGeometry, texture, uniform, varyingProperty,
  } = TSL
  const bindU = (holder, fb) => {
    const n = uniform(holder.value ?? fb)
    n.onRenderUpdate(() => (holder.value !== undefined && holder.value !== null ? holder.value : fb))
    return n
  }
  const sun = bindU(uniforms.sun, new T.Vector3(0.76, 0.61, -0.21))
  const sky = bindU(uniforms.sky, new T.Color(0xb7d1dc))
  const climate = bindU(uniforms.climate, new T.Vector4(1, 1, 0.001, 0))
  const reflection = bindU(uniforms.reflection, 0)
  const fb = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1)
  fb.needsUpdate = true
  const panorama = texture(uniforms.panorama?.value || fb)
  panorama.onRenderUpdate(() => uniforms.panorama?.value || fb)

  const vWorld = varyingProperty('vec3', 'vRubMeshWorld')
  const vLocal = varyingProperty('vec3', 'vRubMeshLocal')
  const vGrid = varyingProperty('vec3', 'vRubMeshGrid')
  const vCourse = varyingProperty('vec2', 'vRubMeshCourse')
  const vSkin = varyingProperty('vec4', 'vRubMeshSkin')

  const grain = Fn(([pIn]) => {
    const p = fract(pIn.mul(vec3(0.1031, 0.103, 0.0973))).toVar()
    p.addAssign(dot(p, p.yxz.add(33.33)))
    return fract(p.x.add(p.y).mul(p.z))
  })
  const compressBay = Fn(([rigidOffset, clearance, localUV, t]) => {
    const u = clamp(t, 0.0, 1.0)
    const c = max(clearance, 1e-4)
    const h = max(rigidOffset.y.add(c), 0.0)
    const front = float(2.48).mul(c).mul(u).mul(float(1.6).sub(u.mul(float(0.2).add(u.mul(0.4)))))
    const comp = mix(0.16, 0.06, u)
    const drop = float(1.0).sub(comp).mul(min(h, front))
    const cAmt = smoothstep(0.0, c.mul(0.35), front.sub(h))
    const anchor = smoothstep(0.0, c.mul(0.15), h)
    const fold = sin(localUV.y.mul(18.85).add(localUV.x.mul(3.14)))
    const dir = rigidOffset.xz.div(max(length(rigidOffset.xz), c.mul(0.25)))
    const splay = dir.mul(cAmt.mul(anchor).mul(float(0.045).add(fold.mul(0.035))).mul(c))
    return vec3(rigidOffset.x.add(splay.x), max(c.negate(), rigidOffset.y.sub(drop)), rigidOffset.z.add(splay.y))
  })
  const pane = Fn(([V, N, shine]) => {
    const r = reflect(V.negate(), N)
    const horizon = smoothstep(-0.4, 0.56, r.y)
    const edge = pow(float(1.0).sub(clamp(dot(V, N), 0.0, 1.0)), 3.0)
    const glass = mix(vec3(0.014, 0.033, 0.061).mul(climate.x), sky.mul(vec3(0.36, 0.62, 1.04)), horizon).toVar()
    If(reflection.greaterThan(0.0), () => {
      const puv = vec2(fract(atan(r.z, r.x).mul(0.159155).add(0.808)), float(0.544).add(asin(clamp(r.y, 0.0, 0.995)).mul(0.30)))
      const clouds = panorama.sample(puv).level(0).rgb.mul(vec3(0.71, 0.88, 1.0))
      glass.assign(mix(glass, clouds, reflection.mul(smoothstep(-0.13, 0.19, r.y))))
    })
    const glint = pow(max(0.0, dot(r, sun)), 52.0)
    return glass.mul(float(0.63).add(vSkin.y.mul(0.57))).add(vec3(0.48, 1.0, 1.18).mul(edge).mul(climate.x)).add(vec3(1.3, 1.21, 0.98).mul(glint).mul(shine).mul(climate.y))
  })
  const exposedSlab = Fn(([uv, fwUv, exterior, light, variant, crush]) => {
    const px = max(max(fwUv.x, fwUv.y), 1e-4)
    const aa = px.mul(0.7)
    const fade = float(1.0).sub(smoothstep(0.012, 0.048, px))
    const sd = floor(variant.mul(97.0))
    const rp = length(uv).mul(16.0)
    const rf = floor(rp)
    const a = abs(uv)
    const jp = vec2(uv.y.mul(14.0).add(uv.x.mul(3.0)), uv.x.mul(14.0).sub(uv.y.mul(3.0)))
    const jf = floor(jp)
    const jt = jp.sub(jf)
    const jx = mix(grain(vec3(jf.x, 1.0, sd)), grain(vec3(jf.x.add(1.0), 1.0, sd)), jt.x)
    const jy = mix(grain(vec3(jf.y, 2.0, sd)), grain(vec3(jf.y.add(1.0), 2.0, sd)), jt.y)
    const jr = mix(grain(vec3(rf, 3.0, sd)), grain(vec3(rf.add(1.0), 3.0, sd)), rp.sub(rf))
    const holeD = a.sub(vec2(0.21, 0.165).add(vec2(jx, jy).sub(0.5).mul(vec2(0.048, 0.038))))
    const rimD = max(holeD.x, holeD.y).add(jr.sub(0.5).mul(0.012)).toVar()
    const side = mix(vec2(-1.0), vec2(1.0), step(vec2(0.5), fract(vec2(23.0, 7.0).mul(variant))))
    const p = uv.mul(side)
    const flank = p.x.mul(float(0.6).add(variant.mul(0.5))).sub(p.y).add(jy.sub(0.5).mul(0.12))
    const torn = max(float(0.22).sub(p.x).add(jr.sub(0.5).mul(0.06)), abs(flank).sub(p.x.mul(0.22)).sub(jx.sub(0.5).mul(0.07)))
    rimD.assign(min(rimD, torn.sub(crush.mul(0.06))))
    If(exterior.greaterThan(0.5).and(rimD.lessThan(0.0)), () => { Discard() })
    const res = vec3(0.0).toVar()
    If(exterior.lessThanEqual(0.5), () => {
      const wall = smoothstep(0.185, 0.215, a.x).add(smoothstep(0.14, 0.17, a.y))
      const mid = float(1.0).sub(smoothstep(0.016, float(0.016).add(aa), a.x))
      const rail = float(1.0).sub(smoothstep(0.008, float(0.008).add(aa), abs(fract(uv.y.mul(12.0).add(0.5)).sub(0.5)).div(12.0)))
      const guide = float(1.0).sub(smoothstep(0.007, float(0.007).add(aa), abs(a.x.sub(0.095))))
      const well = clamp(mid.mul(0.9).add(wall.mul(0.7)).add(rail.mul(0.55).add(guide.mul(0.45)).mul(fade)), 0.0, 1.0)
      res.assign(mix(vec3(0.025, 0.024, 0.026), vec3(0.11, 0.10, 0.095), well).mul(float(1.0).sub(crush.mul(0.28))).mul(light))
    }).Else(() => {
      const octRim = max(float(0.50).sub(max(max(a.x, a.y), a.x.add(a.y).mul(0.5952))), 0.0)
      const colD = abs(a.sub(vec2(0.35, 0.27)))
      const col = float(1.0).sub(smoothstep(0.028, float(0.028).add(aa), max(colD.x, colD.y)))
      const colSh = float(1.0).sub(smoothstep(0.032, 0.055, max(abs(a.x.sub(0.362)), abs(a.y.sub(0.282)))))
      const beam = float(1.0).sub(smoothstep(0.014, float(0.014).add(aa), min(colD.x, colD.y)))
      const part = float(1.0).sub(smoothstep(0.009, float(0.009).add(aa), min(abs(a.y.sub(0.085)), abs(uv.x.add(variant.sub(0.5).mul(0.12)).sub(0.28)))))
      const agUv = vec2(uv.x.mul(0.8).sub(uv.y.mul(0.6)), uv.x.mul(0.6).add(uv.y.mul(0.8)))
      const agg = grain(vec3(floor(agUv.mul(38.0)), sd.add(4.0))).mul(0.6).add(grain(vec3(floor(agUv.mul(19.0)), sd.add(5.0))).mul(0.4)).sub(0.5).mul(fade)
      const fault = dot(p, vec2(float(1.0).sub(variant.mul(0.45)), float(0.5).add(variant.mul(0.65)))).add(jr.sub(0.5).mul(0.08))
      const crack = float(1.0).sub(smoothstep(0.002, float(0.008).add(aa), abs(fault))).mul(fade)
      const bar = float(1.0).sub(smoothstep(0.0, float(0.026).add(aa), min(rimD, octRim))).mul(step(0.42, grain(vec3(floor(uv.x.add(uv.y).mul(34.0)), 6.0, sd)))).mul(fade)
      const sh = smoothstep(0.0, 0.042, rimD).mul(smoothstep(0.0, 0.036, octRim)).mul(float(1.0).sub(colSh.mul(float(1.0).sub(col)).mul(0.35)))
      const ch = clamp(jx.mul(0.35).add(jy.mul(0.35)).add(jr.mul(0.3)).sub(0.25).mul(float(0.45).add(crush.mul(0.75))).add(crack.mul(0.35)), 0.0, 1.0)
      const c = vec3(0.21, 0.19, 0.18).mul(float(0.9).sub(beam.mul(0.35)).add(col.mul(0.31)).sub(part.mul(0.32)).add(agg.mul(0.39)))
      const c2 = mix(c, vec3(0.075, 0.063, 0.052), clamp(bar.mul(0.85).add(crack.mul(0.86)), 0.0, 1.0))
      res.assign(mix(c2, vec3(0.055, 0.05, 0.048), ch.mul(0.65)).mul(float(0.45).add(sh.mul(0.55))).mul(light))
    })
    return res
  })

  const material = new WebGPU.MeshBasicNodeMaterial({ side: T.DoubleSide, fog: false })
  material.vertexNode = Fn(() => {
    const center = attribute('center', 'vec4')
    const turn = attribute('turn', 'vec4')
    const span = attribute('span', 'vec4')
    const profile = isTower ? attribute('profile', 'vec4') : vec4(0.0)
    const surface = attribute('surface', 'float')
    const hide = isTower ? attribute('hide', 'float') : float(0.0)
    const outClip = vec4(2.0, 2.0, 2.0, 1.0).toVar()
    vWorld.assign(vec3(0.0))
    vLocal.assign(vec3(0.0))
    vGrid.assign(vec3(0.0))
    vCourse.assign(vec2(0.0))
    vSkin.assign(vec4(0.0))
    If(hide.lessThanEqual(0.5), () => {
      const shape = positionGeometry.toVar()
      const type = fract(center.w)
      const course = vec2(0.0).toVar()
      If(center.w.greaterThan(4.0), () => {
        const h = mix(profile.y, profile.z, shape.y.add(0.5))
        course.assign(vec2(profile.x, h))
        If(profile.x.equal(2.0), () => {
          const s = float(0.898).sub(clamp(h.sub(0.082).div(0.848), 0.0, 1.0).mul(0.145)).sub(smoothstep(0.93, 1.0, h).mul(0.017))
          shape.assign(vec3(shape.x.mul(s), shape.y, shape.z.mul(s)))
        }).ElseIf(profile.x.equal(1.0), () => {
          const width = float(1.0)
            .sub(smoothstep(0.337, 0.359, h).mul(0.019)).sub(smoothstep(0.566, 0.588, h).mul(0.029))
            .sub(smoothstep(0.707, 0.729, h).mul(0.038)).sub(smoothstep(0.838, 0.86, h).mul(0.052))
            .sub(smoothstep(0.86, 0.936, h).mul(0.072)).sub(smoothstep(0.936, 1.0, h).mul(0.277))
          const scXZ = vec2(0.955).add(vec2(1.0).sub(smoothstep(vec2(0.36), vec2(0.49), abs(shape.xz))).mul(0.13)).mul(width)
          shape.assign(vec3(shape.x.mul(scXZ.x), shape.y, shape.z.mul(scXZ.y)))
        }).ElseIf(profile.x.equal(4.0), () => {
          const t1 = smoothstep(0.39, 0.43, h)
          const t2 = smoothstep(0.64, 0.68, h)
          const t3 = smoothstep(0.77, 0.81, h)
          const t4 = smoothstep(0.82, 0.85, h)
          const sx = float(1.0).sub(t1.mul(0.04)).sub(t2.mul(0.10)).sub(t4.mul(0.28))
          const sz = float(1.0).sub(t1.mul(0.04)).sub(t2.mul(0.05)).sub(t3.mul(0.17)).sub(t4.mul(0.15))
          shape.assign(vec3(shape.x.mul(sx).add(t4.mul(0.11)), shape.y, shape.z.mul(sz).sub(t3.mul(0.07)).sub(t4.mul(0.08))))
        })
        shape.y.addAssign(smoothstep(0.0, 0.53, span.w.negate()).mul(sin(shape.x.mul(18.0).add(shape.z.mul(11.0)))).mul(0.043))
      }).ElseIf(surface.greaterThan(2.5), () => {
        const sx = shape.x.mul(float(0.46).add(type.mul(0.54))).add(shape.y.mul(type.sub(0.5)).mul(0.54))
        const sy = shape.y.add(sx.mul(float(0.45).sub(type)).mul(0.41))
        shape.assign(vec3(sx, sy, shape.z))
      }).ElseIf(center.w.lessThan(-2.0), () => {
        shape.x.addAssign(sin(shape.y.mul(6.0).add(type.mul(38.0))).mul(0.014))
      }).ElseIf(center.w.lessThan(0.0), () => {
        const sxy = shape.xy.mul(float(1.0).add(abs(shape.z).mul(0.56)))
        const torn = sin(sxy.x.mul(16.0).add(type.mul(17.0))).add(cos(sxy.y.mul(31.0).add(type.mul(12.0))).mul(0.38))
        shape.assign(vec3(
          sxy.x.add(sin(sxy.y.mul(19.0).add(type.mul(42.0))).mul(0.045)),
          sxy.y.add(torn.mul(0.085)).add(type.sub(0.5).mul(sxy.x).mul(0.39)),
          shape.z.add(torn.mul(abs(sxy.y)).mul(0.13)),
        ))
      }).ElseIf(span.x.greaterThan(0.54), () => {
        const score = shape.x.mul(shape.y)
        const sx = shape.x.mul(float(0.52).add(type.mul(0.35))).add(shape.y.mul(type.sub(0.5)).mul(0.82))
        const sy = shape.y.add(sin(score.mul(11.0).add(type.mul(11.0))).mul(0.15)).add(sx.mul(0.1))
        shape.assign(vec3(sx, sy, shape.z.add(sy.mul(sx).mul(1.39))))
      })
      const p = shape.mul(span.xyz)
      vLocal.assign(p)
      vGrid.assign(positionGeometry)
      vCourse.assign(course)
      const q = turn.xyz
      const offset = p.add(cross(q, cross(q, p).add(p.mul(turn.w))).mul(2.0)).toVar()
      const heat = span.w.toVar()
      If(span.w.lessThan(-1.0), () => {
        offset.assign(compressBay(offset, float(-1.0).sub(span.w), positionGeometry, profile.w))
        heat.assign(float(-1.0).sub(profile.w))
      })
      const world = center.xyz.add(offset)
      vWorld.assign(world)
      const skinZ = center.w.lessThan(0.0).select(floor(center.w), mod(floor(center.w), 4.0))
      vSkin.assign(vec4(surface, type, skinZ, heat))
      outClip.assign(cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(world, 1.0)))
    })
    return outClip
  })()
  material.colorNode = Fn(() => {
    const N = normalize(cross(dFdx(vWorld), dFdy(vWorld)))
    const V = normalize(cameraPosition.sub(vWorld))
    const key = max(0.0, dot(sun, N))
    const spec = pow(max(0.0, dot(N, normalize(V.add(sun)))), 27.0)
    const light = vec3(0.85, 0.93, 1.08).mul(float(0.27).add(N.y.mul(0.13)).mul(climate.x))
      .add(vec3(1.08, 0.99, 0.87).mul(key.mul(climate.y)))
    const fwLocal = fwidth(vLocal).toVar()
    const fwGridXZ = fwidth(vGrid.xz).toVar()
    const fwCourseY = fwidth(vCourse.y).toVar()
    const pixel = length(fwLocal)
    const detail = float(1.0).sub(smoothstep(0.013, 0.055, pixel))
    const aggregate = grain(floor(vLocal.mul(61.0).add(vSkin.y.mul(7.0))))
    const fine = grain(floor(vLocal.mul(179.0).sub(vSkin.y.mul(19.0))))
    const noise = float(0.5).add(aggregate.sub(0.5).mul(0.49).mul(detail)).add(fine.sub(0.5).mul(0.71).mul(float(1.0).sub(smoothstep(0.002, 0.013, pixel))))
    const seam = fract(vLocal.z.mul(13.0).add(noise.mul(0.32)))
    const base = vec3(0.319, 0.295, 0.258).mul(float(0.64).add(vSkin.y.mul(0.53)))
      .mul(float(1.0).add(detail.mul(noise.sub(0.5).mul(0.82).sub(step(0.91, seam).mul(0.38)))))
    const col = base.mul(light).toVar()
    const crush = max(0.0, float(-1.0).sub(vSkin.w))
    If(vSkin.z.lessThan(0.0).and(vSkin.x.lessThan(1.5)), () => {
      const top = smoothstep(0.29, 0.41, vGrid.z)
      const line = float(1.0).sub(smoothstep(0.021, 0.036, abs(vLocal.x.add(vSkin.y.sub(0.5).mul(0.42)))))
      const asphalt = mix(vec3(0.09, 0.105, 0.128), vec3(0.69, 0.64, 0.54), line.mul(step(0.46, vSkin.y)))
      const mixStone = mix(vec3(0.14, 0.155, 0.17), base, noise)
      col.assign(vSkin.z.lessThan(-1.5).select(mixStone, mix(mixStone, asphalt, top)).mul(float(0.69).add(noise.mul(0.66))).mul(light))
      If(vSkin.z.lessThan(-2.5), () => {
        col.assign(mix(vec3(0.045, 0.071, 0.085), vec3(0.26, 0.32, 0.33), noise).mul(light).add(spec.mul(0.58).mul(climate.y)))
      })
    }).ElseIf(vSkin.x.greaterThan(4.5), () => {
      col.assign(exposedSlab(vGrid.xz, fwGridXZ, step(vSkin.x, 5.5), light, vSkin.y, crush))
    }).ElseIf(vSkin.x.greaterThan(3.5), () => {
      const distress = smoothstep(float(0.09).add(vCourse.y.mul(0.56)), 0.98, vSkin.w.negate())
      const uv = vec2(vLocal.x.add(vLocal.z.mul(0.76)), vLocal.y).mul(vec2(2.44, 1.17)).toVar()
      const fwUv = vec2(fwLocal.x.add(fwLocal.z.mul(0.76)), fwLocal.y).mul(vec2(2.44, 1.17)).toVar()
      If(vCourse.x.greaterThan(0.5), () => {
        const floors = vCourse.x.greaterThan(3.5).select(float(65.0), vCourse.x.greaterThan(1.5).select(float(115.0), float(91.87)))
        uv.assign(vec2(
          abs(vGrid.x).greaterThan(abs(vGrid.z)).select(vLocal.z, vLocal.x).mul(3.4).add(0.5),
          vCourse.y.mul(floors),
        ))
        fwUv.assign(vec2(
          abs(vGrid.x).greaterThan(abs(vGrid.z)).select(fwLocal.z, fwLocal.x).mul(3.4),
          fwCourseY.mul(floors),
        ))
      })
      const edge = abs(fract(uv).sub(0.5))
      const aa = clamp(fwUv, vec2(0.004), vec2(0.4))
      const mask = vec2(1.0).sub(smoothstep(vec2(0.448, 0.364).sub(aa), vec2(0.448, 0.364).add(aa), edge))
      const paneNoise = grain(vec3(floor(uv), vSkin.y))
      const wound = grain(floor(vLocal.mul(0.51)).add(vSkin.y))
      const fracture = paneNoise.mul(0.33).add(wound.mul(0.63)).add(noise.mul(0.11))
      const missing = distress.mul(float(0.04).add(smoothstep(0.06, 0.5, abs(vGrid.y)).mul(0.36))).add(crush.mul(0.31))
      If(fracture.add(missing).greaterThan(float(1.07).sub(distress.mul(0.07))), () => { Discard() })
      const broken = smoothstep(0.63, 0.79, fracture.add(missing.mul(0.41))).mul(distress)
      const glass = mask.x.mul(mask.y)
      const skyBand = cos(vLocal.y.mul(0.82).add(vSkin.y.mul(12.0))).mul(0.18).add(0.84)
      const windows = grain(vec3(floor(uv.mul(vec2(0.33, 1.0))), vSkin.y))
      const faceLit = pane(V, N, float(1.4)).mul(float(0.35).add(paneNoise.mul(0.24))).mul(skyBand)
        .add(vec3(0.024, 0.046, 0.104).mul(climate.x))
        .add(vec3(0.73, 0.45, 0.21).mul(climate.w).mul(step(float(0.69).add(distress.mul(0.32)), windows)))
      const face = mix(faceLit, vec3(0.008, 0.012, 0.021), broken)
      const frame = vec3(0.21, 0.25, 0.27).mul(float(0.69).add(paneNoise.mul(0.36))).mul(light)
      col.assign(mix(frame, face, glass.mul(mix(0.65, 1.0, vSkin.z))))
      If(vCourse.x.lessThan(0.5), () => {
        const pTone = grain(vec3(vSkin.y.mul(13.7), floor(vWorld.x.mul(0.05)), floor(vWorld.z.mul(0.05))))
        const facadeTint = pTone.lessThan(0.38).select(vec3(0.62, 0.57, 0.50), pTone.lessThan(0.76).select(vec3(0.44, 0.52, 0.58), vec3(0.56, 0.46, 0.41)))
        const matched = vec3(dot(col, vec3(0.28, 0.59, 0.13))).mul(facadeTint).mul(1.75)
        col.assign(mix(col, matched, 0.48).mul(float(1.0).sub(distress.mul(0.18)).sub(crush.mul(0.22))))
      }).Else(() => {
        const bevel = smoothstep(0.336, 0.367, min(abs(vGrid.x), abs(vGrid.z)))
        const baseTint = vCourse.x.greaterThan(3.5).select(vec3(0.145, 0.122, 0.104), vec3(0.092, 0.119, 0.175))
        const intact = baseTint.mul(float(0.85).add(vCourse.y.mul(0.07)).add(paneNoise.mul(0.23))).mul(climate.x)
          .add(pane(V, N, float(0.5)).mul(0.082))
          .mul(float(0.75).add(mask.y.mul(0.32)).add(mask.x.mul(0.07))).mul(float(1.0).sub(bevel.mul(0.17)))
          .add(vec3(0.78, 0.51, 0.22).mul(climate.w).mul(step(0.68, windows)).mul(glass)).toVar()
        If(vCourse.x.lessThan(1.5).and(vCourse.y.greaterThan(0.936)), () => {
          const fin = float(0.52).add(cos(uv.x.mul(4.6)).mul(0.23))
          intact.assign(mix(intact, vec3(0.81, 0.86, 0.91).mul(fin).mul(climate.x), smoothstep(0.934, 0.974, vCourse.y).mul(0.63)))
        })
        const failed = mix(col, vec3(dot(col, vec3(0.26, 0.63, 0.11))), 0.26)
        col.assign(mix(intact, failed, float(0.08).add(distress.mul(0.77)).add(crush.mul(0.13))))
      })
    }).ElseIf(vSkin.x.greaterThan(2.5), () => {
      const refl = pane(V, N, float(12.0))
      const cut = vec3(0.26, 0.66, 0.64).mul(climate.x.mul(0.27).add(key.mul(climate.y).mul(0.85)))
      col.assign(refl.add(step(3.15, vSkin.x).mul(cut.add(vec3(0.85).mul(spec).mul(climate.y)))))
    }).ElseIf(vSkin.x.greaterThan(1.5), () => {
      col.assign(mix(vec3(0.065, 0.053, 0.048), vec3(0.18, 0.113, 0.085), noise).mul(light).add(vec3(1.22, 1.04, 0.92).mul(spec).mul(climate.y)))
    }).ElseIf(vSkin.z.greaterThan(1.5), () => {
      const paint = mix(vec3(0.067, 0.205, 0.31), vec3(0.48, 0.109, 0.051), step(2.5, vSkin.z))
      const u = vLocal.x.mul(20.0 / 11.58).add(vSkin.y)
      const ridge = cos(u.mul(6.283185))
      const gain = float(1.0).sub(smoothstep(0.17, 0.54, fwLocal.x.mul(20.0 / 11.58)))
      const relief = clamp(ridge.mul(1.63), -1.0, 1.0).mul(gain)
      const edge = float(1.0).sub(smoothstep(0.12, 0.71, abs(ridge)))
      const steel = mix(paint, vec3(0.22, 0.23, 0.22), noise.mul(0.24).add(step(0.92, noise).mul(0.53)))
      col.assign(steel.mul(float(0.86).add(relief.mul(0.22))).mul(light).add(vec3(0.84, 0.9, 0.95).mul(spec).mul(float(1.0).add(edge.mul(gain).mul(1.4))).mul(climate.y)))
    }).ElseIf(vSkin.x.greaterThan(0.5), () => {
      const cell = vLocal.xy.mul(vec2(2.8, 1.56)).add(vSkin.y)
      const edge = abs(fract(cell).sub(0.5))
      const aa = clamp(fwLocal.xy.mul(vec2(2.8, 1.56)), vec2(0.002), vec2(0.42))
      const paneMask = vec2(1.0).sub(smoothstep(vec2(0.468, 0.432).sub(aa), vec2(0.468, 0.432).add(aa), edge))
      const glass = paneMask.x.mul(paneMask.y)
      const stone = mix(vec3(0.63, 0.58, 0.52), vec3(0.135, 0.17, 0.19), vSkin.z)
      const damage = grain(vec3(floor(cell), vSkin.y))
      const face = pane(V, N, float(2.6)).mul(float(0.54).add(damage.mul(0.47)))
      col.assign(mix(stone.mul(light), mix(vec3(0.013, 0.019, 0.034), face, step(0.24, damage)), glass.mul(vSkin.z)))
      If(vSkin.z.greaterThan(0.5), () => {
        const paneUV = fract(cell)
        const split = mix(paneUV.x, float(1.0).sub(paneUV.x), step(0.5, damage))
        const cut = paneUV.y.sub(split).add(sin(split.mul(24.0).add(damage.mul(40.0))).mul(sin(split.mul(5.0))).mul(0.09))
        const width = max(0.009, aa.x.add(aa.y))
        const open = step(0.0, vSkin.w.negate().sub(0.5)).mul(step(0.48, damage.add(cut.mul(0.47)).add(noise.mul(0.1))))
        col.assign(mix(col, vec3(0.018, 0.029, 0.037).mul(light), glass.mul(open)))
        const rim = float(1.0).sub(smoothstep(0.0, width, abs(cut))).mul(step(0.41, damage))
        col.addAssign(vec3(0.41, 0.68, 0.77).mul(rim).mul(glass).mul(detail).mul(climate.x))
      })
    })
    If(crush.greaterThan(0.67).and(grain(floor(vGrid.mul(14.0)).add(vSkin.y)).lessThan(smoothstep(0.67, 0.997, crush))), () => { Discard() })
    col.addAssign(vec3(2.78, 0.62, 0.077).mul(max(0.0, vSkin.w)).mul(float(0.55).add(noise)))
    const dist = length(cameraPosition.sub(vWorld))
    return mix(col, sky, float(1.0).sub(exp(climate.z.mul(climate.z).mul(dist).mul(dist).negate())))
  })()
  material.userData.tslUniforms = uniforms
  return material
}

export function rubbleMesh(scene,limits){
  const sun=new T.Vector3(),sky=new T.Color(),climate=new T.Vector4()
  const uniforms={sun:{value:sun},sky:{value:sky},climate:{value:climate},
    panorama:{value:null},reflection:{value:0}}
  const rt=tslRt()
  const material=rt
    ? makeRubbleMeshNodeMaterial(rt,uniforms,false)
    : new T.ShaderMaterial({vertexShader,fragmentShader,uniforms,side:T.DoubleSide})
  const towerMaterial=rt ? makeRubbleMeshNodeMaterial(rt,uniforms,true) : material
  if (!rt) {
    material.defaultAttributeValues.profile=[0,0,0,0]
    material.defaultAttributeValues.hide=[0]
  }
  const groups=Object.entries(limits).map(([kind,count])=>batch(scene,
    'Falling '+kind,geometry(kind),kind==='tower'?towerMaterial:material,count,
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
    if(towerMaterial!==material)towerMaterial.dispose()
  }
  return {groups,uniforms,update,dispose}
}
