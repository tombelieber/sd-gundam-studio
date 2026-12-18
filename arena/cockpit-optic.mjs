import {course} from './waypoint.mjs'
import {compassShader} from './cockpit-compass.mjs'
import {MathUtils,Vector4} from 'three'
import {casting} from './cockpit-frame.mjs'
import {visibleContact} from './radar.mjs'

const cx=836,cy=846,radius=72

// One solid pedestal with a concave glare trap, retaining collar and
// convex optical face. The sight is tilted up toward the design eye.
export function projector(){
  const b=casting()
  const seal=0,navy=1,pale=2,steel=3,chrome=4,cyan=7,amber=8,black=9,tin=10,ruby=11,lens=14
  b.fold(cx,cy,0,.36,0,()=>{
    const block=(id,points,z,face,edge)=>b.plate(id,points.map(([x,y])=>[cx+x,cy+y]),z,face,edge)
    const box=(id,x,y,...args)=>b.rect(id,cx+x,cy+y,...args)
    const ring=(id,from,to,r,end=r,n=64)=>b.cylinder(id,[cx,cy,from],[cx,cy,to],r,end,n)
    block(navy,[[-105,124],[-102,-27],[-52,-91],[52,-91],[102,-27],[105,124]],-56,-9,6)
    block(steel,[[-98,71],[-91,-34],[-49,-87],[49,-87],[91,-34],[98,71],[62,103],[-62,103]],-13,-5,2.8)
    ring(black,-8,-3,91,90,24)
    ring(tin,-4,-1,86,82)
    ring(navy,-2,2,81.7,80)
    ring(chrome,1,3,79,77.4)
    ring(seal,3,7,77,75.4)
    ring(black,6,8,75)
    b.dome(lens,cx,cy,8,radius,27,64,13)
    for(const side of [-1,1]){
      const m=(x,w=0)=>side>0?x:-x-w
      const rim=(id,points,...args)=>block(id,points.map(([x,y])=>[m(x),y]),...args)
      rim(navy,[[22,-88],[48,-88],[103,-24],[101,56],[68,94],[53,89],[82,51],[79,-28],[43,-73],[22,-72]],-17,9,3.1)
      rim(tin,[[48,-86],[100,-24],[99,0],[87,-26],[42,-81]],8,12,1.3)
      rim(steel,[[65,74],[82,57],[85,5],[98,5],[99,61],[70,91]],7,14,2)
      box(black,m(86,11),7,11,43,13,4,1)
      for(let j=0;j<5;j++)box(tin,m(87,9),11+j*7,9,2,15,3,.45)
      box(black,m(36,19),-101,19,32,-3,15,2)
      box(steel,m(37,17),-100,17,29,10,4,1)
      box(pale,m(40,11),-98,11,13,13,2,.6)
      box(ruby,m(40,11),-81,11,8,14,3,.65)
    }
    block(navy,[[-38,-87],[38,-87],[38,-75],[24,-62],[-24,-62],[-38,-75]],-9,13,2.1)
    block(tin,[[-29,-79],[29,-79],[21,-68],[-21,-68]],9,15,1.6)
    block(black,[[-8,-81],[8,-81],[13,-69],[-13,-69]],14,16,1.2)
    block(ruby,[[-6,-80],[6,-80],[9,-71],[-9,-71]],14,18,.7)
    box(navy,-61,67,122,42,-6,20,3.8)
    box(tin,-41,72,82,17,13,4,1.25)
    box(black,-38,74,76,13,16,3,1.3)
    for(let i=0;i<3;i++)box(amber,-22+i*15,76,14,8,18,3,.9)
    box(steel,-33,88,66,96,2,13,3.2)
    box(black,-28,90,56,87,14,3,1.4)
    box(cyan,-2,92,4,77,16,2,.55)
    for(let i=0;i<8;i++)box(cyan,-7,98+i*8,14,2,17,1,.4)
  })
  return b.geometry()
}

// Flight course needle: +X east, +Y altitude, +Z south, yaw CW from north; z=-2 inactive, z=-1 overhead/underfoot
function needle(out,p,stop,c,s){
  if(!stop||!p||(typeof p.hp==='number'&&p.hp<=0))return out.set(0,0,-2,0)
  if(!Number.isFinite(p.x)||!Number.isFinite(p.y)||!Number.isFinite(p.z)||!Number.isFinite(p.yaw))return out.set(0,0,-2,0)
  const dy=stop.y-p.y
  const lift=Math.abs(dy)>4?Math.sign(dy):0
  const dx=stop.x-p.x
  const dz=stop.z-p.z
  const dist=Math.hypot(dx,dz)
  if(dist<1e-6)return out.set(0,0,-1,lift)
  const bearing=((Math.round(Math.atan2(dx,-dz)*180/Math.PI)%360)+360)%360
  return out.set((dx*c+dz*s)/dist,(dz*c-dx*s)/dist,bearing,lift)
}

// World contacts use the same occlusion and range policy as the HUD.
// Only an active lock or a confirmed multi-target release can add brackets.
export function tracker(){
  const blips=Array.from({length:5},()=>new Vector4())
  const activation=new Vector4()
  const flightCourse=new Vector4(0,0,-2,0)
  const salvo=new Float32Array(100)
  const picked=[]
  let age=0,engaged=0,wave=0,last=-1,recheck=0
  function update(p,state,events,dt,reduced,fresh,rig,timed=false){
    if(fresh){
      age=reduced?1:0
      wave=engaged=recheck=0
      last=-1
      salvo.fill(0)
    }
    if(!reduced)age+=dt
    else age=Math.max(1,age)
    for(let i=0;i<salvo.length;i++)salvo[i]=Math.max(0,salvo[i]-dt)
    for(const event of events){
      if(event.id!==p.id)continue
      const remote=event.type==='missile'&&event.weapon===6
      if(!remote&&event.type!=='burst')continue
      wave=1
      // The authority emits one release per actual destination. Never
      // infer a hit or a destroyed unit from a weapon merely winding up.
      if(event.target>=0&&event.target<salvo.length)salvo[event.target]=remote?.4:.56
    }
    const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
    let count=0,lock=-1
    picked.length=0
    for(const other of state?.players||[]){
      if(!other||other.vacant||other.distant||other.team===p.team||other.hp<=0)continue
      const x=other.x-p.x,y=other.y-p.y,z=other.z-p.z
      const d2=x*x+y*y+z*z
      if(d2>120*120)continue
      const target=other.id===p.target&&!other.invuln
      const released=other.id>=0&&other.id<salvo.length&&salvo[other.id]>0&&!other.invuln
      const rank=target?-2:released?-1:d2
      picked.push({other,x,z,target,released,rank})
    }
    if(picked.length>blips.length)picked.sort((a,b)=>a.rank-b.rank)
    for(let i=0;i<picked.length&&count<blips.length;i++){
      const {other,x,z,target,released}=picked[i]
      if(!visibleContact(state,p,other))continue
      const scale=.69/Math.sqrt(32*32+x*x+z*z)
      if(target)lock=other.id
      blips[count++].set((x*c+z*s)*scale,(z*c-x*s)*scale,+(target||released),1)
    }
    for(let i=count;i<blips.length;i++)blips[i].w=0
    if(lock>=0&&lock!==last){
      wave=1
      recheck=1
    }else if(recheck>0){
      recheck-=dt
      if(recheck<=0&&lock>=0)wave=1
    }
    last=lock
    const armed=!p.stow&&(lock>=0||p.weapon===4&&p.sp>=100)
    const active=armed||wave>.22
    engaged=reduced?+active:MathUtils.damp(engaged,+active,active?11:5,dt)
    wave=Math.max(0,wave-dt/.75)
    needle(flightCourse,p,count?null:course(state,timed),c,s)
    activation.set(age,engaged,reduced?0:wave,rig)
    return lock>=0
  }
  return {blips,activation,flightCourse,update}
}

export const opticShader=`
  uniform vec4 activation;
  uniform vec4 blips[5];
  uniform sampler2D outside;
  uniform bool vision;
  float trace(float distance,float width,float px){
    float t=abs(distance);
    return 1.-smoothstep(width,width+px,t)+.3*exp2(-t/(.016+width));
  }
  float arc(float r,float target,float width,float px,float mask){
    return trace(r-target,width,px)*mask;
  }
${compassShader}
  vec3 sensorScope(vec2 p,float r,float px,vec3 ink,vec3 mint,vec3 honey){
    float t=activation.x,focus=activation.y,pulse=activation.z;
    float a=atan(p.y,p.x+.00001);
    vec3 plum=vec3(.071,.020,.119);
    vec3 guide=mix(mint,honey,focus);
    if(activation.w>.5)guide=mix(guide,vec3(.3,.83,1.17),.48);
    vec3 c=ink+plum*(.13+exp(-r*4.1)*.88+.33*smoothstep(.71,.96,r));
    c+=vec3(.04,.061,.094)*(trace(p.x,.001,px)+trace(p.y,.001,px))*.22;
    c+=vec3(.13,.094,.195)*(trace(r-.32,.002,px)+trace(r-.54,.002,px))*.45;
    // The azimuth scale is engraved under the glass. A bearing sweep,
    // followed by an opening range ring, signals a newly acquired contact.
    float ticks=smoothstep(.78,.91,cos(a*36.))*(1.-smoothstep(.034,.06,abs(r-.796)));
    float mask=smoothstep(.12,.20,abs(sin(a*2.)));
    float rails=arc(r,.868,.007,px,mask);
    rails+=arc(r,.59,.009,px,smoothstep(.45,.49,abs(cos(a))));
    rails+=arc(r,.75,.004,px,smoothstep(.905,.94,abs(sin(a))));
    c+=guide*(.65*rails+.092*ticks);
    float pointer=abs(p.y)-.66;
    c+=guide*trace(abs(p.x)-.138*pointer,.007,px)*step(0.,pointer)*step(pointer,.21);
    float phase=a-t*1.77;
    float sweep=pow(max(0.,cos(phase)),27.)*(1.-smoothstep(.5,.88,r));
    c+=mint*(.21*sweep+.026*exp2(-abs(.72-r)*32.)+.04*r);
    float contact=arc(r,.14+(1.-pulse)*.7,.024,px,1.);
    c+=vec3(2.38,.49,.037)*(pulse*contact+.37*exp(-abs(r-.64)*22.)*focus);
    float orbit=length(p-vec2(cos(t*3.),sin(t*3.))*.35);
    c+=mint*focus*trace(orbit-.39,.002,px)*.64;
    // Brief self-test on entry. Live inputs and actual contacts preempt it.
    if(t<.82&&focus<.01&&pulse<.01){
      float warm=smoothstep(.06,.22,t);
      float outward=smoothstep(.13,.66,t);
      float readiness=smoothstep(.40,.82,t);
      float ring=.08+outward*.73;
      float disk=(1.-smoothstep(.08,.13,r))*(1.-outward);
      float sweep=exp(-abs(r-ring)*23.);
      vec3 ignition=ink+plum*.16+honey*warm*(.58*disk+.85*sweep);
      c=mix(ignition,c,readiness);
    }
    for(int i=0;i<5;i++){
      if(blips[i].w<.5)continue;
      vec2 dest=blips[i].xy;
      vec2 dp=p-dest;
      float distance=length(dp);
      if(blips[i].z>.5){
        float u=clamp(dot(p,dest)/max(.001,dot(dest,dest)),0.,1.);
        vec2 bow=vec2(-dest.y,dest.x)*u*(1.-u)*.68;
        float track=length(p-u*dest-bow);
        c+=mint*trace(track,.001,px)*.34*smoothstep(.13,.45,length(dest));
      }
      c+=vec3(.47,.82,1.8)*(1.-smoothstep(.013,.048,distance)+.15*exp(-distance*21.));
      vec2 gap=abs(dp);
      float box=max(gap.x,gap.y)-.088;
      float corner=smoothstep(.02,.04,min(gap.x,gap.y))*trace(box,.009,px);
      c+=vec3(2.1,.021,.027)*blips[i].z*corner;
    }
    return c;
  }
  vec3 projector(vec2 q,vec3 v,vec3 n,vec3 reflected){
    vec2 p=(q-vec2(0.,${cy}.))/${radius}.;
    float r=length(p),px=clamp(fwidth(r),.008,.046);
    vec3 ink=vec3(.014,.019,.028);
    vec3 mint=vec3(.009,1.15,.085);
    vec3 honey=vec3(1.37,.81,.077);
    vec3 c=flightCourse.z>-1.5?navigation(p,r,px,ink,mint,honey):sensorScope(p,r,px,ink,mint,honey);
    // A second, slightly offset highlight sells the laminating layer.
    vec3 ray=reflect(-v,n);
    if(vision&&detail>0.){
      vec2 uv=clamp(.5+ray.xy*vec2(.45,.75),.01,.99);
      reflected+=min(texture2D(outside,uv).rgb,vec3(2.))*.5;
    }
    // Variable anti-reflective coating protects the digits in low sun.
    float glare=flightCourse.z>-1.5?mix(.078,1.,smoothstep(.45,.76,r)):1.;
    c+=reflected*glare*(.034+.17*pow(r,3.));
    float window=exp(-abs(ray.y-.57-ray.x*.16)*41.)*smoothstep(.11,.49,ray.x);
    c+=vec3(.55,.79,1.12)*window*.76*glare;
    c+=sunLight*pow(max(0.,dot(ray,sun)),106.)*.52*glare;
    c+=flash.rgb*effects.x*.17;
    return c*(1.-.56*smoothstep(.929,1.,r));
  }
`
