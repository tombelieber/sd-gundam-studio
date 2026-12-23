import * as T from 'three'
import { uploadRange } from './zero-copy.mjs'
import { liftPlume, plume } from './fx-afterburn.mjs'
import { transparentLight } from './fx-brush.mjs'
import { floorAt } from './map.mjs'
import { V,local,clamp,seed,ice,blue,coral,gold,fog,east,north } from './fx-shapes.mjs'
import { isActiveWebGPU, requireTslRuntime } from './renderer-backend.mjs'
import { bindUniformProxy, makePremulNodeMat } from './tsl-helpers.mjs'

// The protective field follows the gameplay volume, including when the
// camera is inside. Only the rim and a travelling scan pick out the lattice.
function barriers(scene) {
  const geo=new T.SphereGeometry(1,36,22)
  const material=isActiveWebGPU()
    ? (()=>{
        const {WebGPU,TSL}=requireTslRuntime()
        const {
          Fn,float,vec2,vec3,vec4,varying,uniform,uv,
          mix,abs,min,max,pow,exp,dot,normalize,length,smoothstep,fwidth,mod,
          positionLocal,cameraPosition,cameraProjectionMatrix,cameraViewMatrix,
          instanceIndex,storage,instancedBufferAttribute,frontFacing,select
        }=TSL
        const mat=makePremulNodeMat({side:WebGPU.DoubleSide,forceSinglePass:true})
        const uClock=uniform(0)
        const vRadial=varying(vec3(0,0,0),'vBarRadial')
        const vView=varying(vec3(0,0,0),'vBarView')
        const vDye=varying(vec3(0,0,0),'vBarDye')
        const vGrid=varying(vec2(0,0),'vBarGrid')
        mat.vertexNode=Fn((builder)=>{
          const obj=builder.object
          let p=vec4(positionLocal,1)
          if(obj?.isInstancedMesh&&obj.instanceMatrix){
            const st=obj.userData._wgInstStorage||(obj.userData._wgInstStorage=new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array,16))
            const im=storage(st,'mat4',Math.max(obj.instanceMatrix.count,1)).toReadOnly().element(instanceIndex)
            p=im.mul(p)
          }
          vRadial.assign(positionLocal)
          vView.assign(cameraPosition.sub(p.xyz))
          if(obj?.instanceColor){
            const cst=obj.userData._wgInstColorStorage||(obj.userData._wgInstColorStorage=new WebGPU.StorageBufferAttribute(obj.instanceColor.array,1))
            const cb=storage(cst,'float',Math.max(obj.instanceColor.count*3,3)).toReadOnly()
            const bi=instanceIndex.mul(3)
            vDye.assign(vec3(cb.element(bi),cb.element(bi.add(1)),cb.element(bi.add(2))))
          }else{
            vDye.assign(vec3(1,1,1))
          }
          vGrid.assign(uv().mul(vec2(42,21)))
          return cameraProjectionMatrix.mul(cameraViewMatrix.mul(p))
        })()
        const hexDist=(g)=>{
          const pitch=vec2(1,1.73205)
          const a=mod(g,pitch).sub(pitch.mul(0.5))
          const b=mod(g.add(pitch.mul(0.5)),pitch).sub(pitch.mul(0.5))
          const q=abs(select(dot(a,a).lessThan(dot(b,b)),a,b))
          return max(dot(q,vec2(0.5,0.8660254)),q.x)
        }
        mat.fragmentNode=Fn(()=>{
          const d=length(vView)
          const edge=pow(float(1).sub(min(1,abs(dot(vView.div(max(d,0.001)),normalize(vRadial))))),4.5)
          const pulse=abs(TSL.fract(vRadial.y.mul(0.45).sub(uClock.mul(0.46))).sub(0.5))
          const band=exp(pulse.mul(pulse).mul(-1800))
          const f=hexDist(vGrid)
          const w=max(0.01,fwidth(f))
          const tile=smoothstep(float(0.48).sub(w),float(0.48).add(w),f).mul(float(1).sub(smoothstep(0.13,0.32,w)))
          const faceMul=select(frontFacing,float(1),float(0.18))
          const strength=edge.mul(0.42).add(band.mul(edge).mul(0.05)).add(tile.mul(band.mul(0.06).add(edge.mul(0.18)))).mul(smoothstep(0.6,2.2,d)).mul(faceMul)
          return vec4(vDye.mul(strength),strength.mul(0.32))
        })()
        bindUniformProxy(mat,{clock:uClock})
        return mat
      })()
    : new T.ShaderMaterial({
    ...transparentLight,
    uniforms:{clock:{value:0}},
    vertexShader:`
      varying vec3 radial;
      varying vec3 view;
      varying vec3 dye;
      varying vec2 grid;
      void main() {
        vec4 p=instanceMatrix*vec4(position,1.);
        radial=position;
        view=cameraPosition-p.xyz;
        dye=instanceColor;
        grid=uv*vec2(42.,21.);
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 radial;
      varying vec3 view;
      varying vec3 dye;
      varying vec2 grid;
      uniform float clock;
      float hex(vec2 uv) {
        vec2 pitch=vec2(1.,1.73205);
        vec2 a=mod(uv,pitch)-.5*pitch;
        vec2 b=mod(uv+.5*pitch,pitch)-.5*pitch;
        vec2 q=abs(dot(a,a)<dot(b,b)?a:b);
        return max(dot(q,vec2(.5,.8660254)),q.x);
      }
      void main() {
        float d=length(view);
        float edge=pow(1.-min(1.,abs(dot(view/max(d,.001),normalize(radial)))),4.5);
        float pulse=abs(fract(.45*radial.y-.46*clock)-.5);
        float band=exp(-1800.*pulse*pulse);
        float f=hex(grid);
        float w=max(.01,fwidth(f));
        float tile=smoothstep(.48-w,.48+w,f)*(1.-smoothstep(.13,.32,w));
        // Clean Fresnel rim-only protective lattice so the battlefield skyline stays crystal clear.
        float strength=(.42*edge+.05*band*edge+tile*(.06*band+.18*edge));
        strength*=smoothstep(.6,2.2,d)*(gl_FrontFacing?1.:.18);
        gl_FragColor=vec4(dye,1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb*=strength;
        gl_FragColor.a=.32*strength;
      }`,
  })
  const SHIELD_CAP=24
  const mesh=new T.InstancedMesh(geo,material,SHIELD_CAP)
  mesh.name='Vanguard fields'
  mesh.frustumCulled=false
  mesh.renderOrder=41
  mesh.visible=false
  scene.add(mesh)
  const matrix=new T.Matrix4(),color=new T.Color()
  mesh.setColorAt(0,color)
  function update(players,me,t){
    material.uniforms.clock.value=t
    let count=0
    for(const p of players){
      if(p.vacant||p.distant||!(p.shield>0&&p.hp>0)||count>=SHIELD_CAP)continue
      matrix.makeScale(3.6,3.8,3.6).setPosition(p.x,p.y+1.6,p.z)
      mesh.setMatrixAt(count,matrix)
      color.fromArray(p.team===me.team?ice:coral)
      mesh.setColorAt(count++,color.multiplyScalar(clamp(p.shield*4)))
    }
    mesh.visible=count>0
    mesh.count=count
    if(!count)return
    if(mesh.userData?._wgInstStorage)uploadRange(mesh.userData._wgInstStorage,count*16)
    else uploadRange(mesh.instanceMatrix,count*16)
    if(mesh.userData?._wgInstColorStorage)uploadRange(mesh.userData._wgInstColorStorage,count*3)
    else uploadRange(mesh.instanceColor,count*3)
  }
  function dispose(){
    mesh.removeFromParent()
    mesh.dispose()
    material.dispose()
    geo.dispose()
  }
  return {update,dispose}
}

const samples=16, period=1/60
function trail(){
  return {path:Array.from({length:samples},V),head:0,last:-1,next:0,previous:V()}
}
export function flight(scene,{line,sprite},getAnchor) {
  const shield=barriers(scene)
  const nozzles=plume(T,scene)
  const MAX_SEATS=100, MAX_REMOTE_JETS=20
  const wakes=Array.from({length:MAX_SEATS*2},trail)
  const wolTimers=new Float32Array(MAX_SEATS)
  let lastWispTime=-Infinity
  const jetCandidates=[]
  const a=V(),b=V(),engine=V(),wing=V(),axis=V(),camFwd=V(),seg=V(),toMid=V()
  function trailPointFade(pt,eye,dive){
    const dx=pt.x-eye.x,dy=pt.y-eye.y,dz=pt.z-eye.z
    const d2=dx*dx+dy*dy+dz*dz
    const d=Math.sqrt(d2)
    let w=T.MathUtils.smoothstep(d,2.8,7.8)
    if(dive>0&&w>0){
      const along=dx*camFwd.x+dy*camFwd.y+dz*camFwd.z
      const front=T.MathUtils.smoothstep(along,.4,2.6)
      const nearDive=T.MathUtils.smoothstep(d,4.8,12.2)
      const perp=Math.sqrt(Math.max(0,d2-along*along))
      const coneR=Math.max(2.1,Math.max(0,along)*.28)
      const coneClear=T.MathUtils.smoothstep(perp,coneR*.55,coneR*1.35)
      w*=1-dive*(1-front*nearDive*coneClear)
    }
    return w
  }
  function condensation(wake,t,power,color,eye,diveFactor=0) {
    const dt=t-wake.last
    const path=wake.path
    if(wake.last<0||dt<0||dt>.14||wing.distanceToSquared(wake.previous)>100){
      for(const node of path)node.copy(wing)
      wake.last=t
      wake.next=t+period
      wake.previous.copy(wing)
      return
    }
    // Sample at a fixed cadence on both 30 Hz and 120 Hz displays.
    while(wake.next<=t){
      wake.head=(wake.head+1)%samples
      path[wake.head].lerpVectors(wake.previous,wing,dt?clamp((wake.next-wake.last)/dt):1)
      wake.next+=period
    }
    wake.last=t
    wake.previous.copy(wing)
    const f=1-(wake.next-t)/period
    // A wake moving faster than the chase boom can reach the lens, and during
    // steep -70..-85 deg dives rises straight along the view ray. Fade endpoints
    // in the camera near-cone and segments aligned with the view ray so self
    // wingtip trails never project a vertical cyan line across the screen.
    a.copy(wing)
    let start=trailPointFade(a,eye,diveFactor)
    const tipGain=diveFactor>0?start:1
    if(tipGain>.01)sprite(wing,.21,.21,color,power*.71*tipGain)
    for(let j=0;j<samples;j++){
      const fade=clamp(1-(j+f)/samples)**1.6
      b.copy(path[(wake.head-j+samples)%samples])
      b.y-=.021*(j+f)
      const end=trailPointFade(b,eye,diveFactor)
      if(a.distanceToSquared(b)>.0002){
        let segFade=1
        if(diveFactor>0){
          seg.subVectors(b,a)
          const segLen=seg.length()
          toMid.addVectors(a,b).multiplyScalar(.5).sub(eye)
          const midLen=toMid.length()
          if(segLen>1e-4&&midLen>1e-4){
            const align=Math.abs(seg.dot(toMid)/(segLen*midLen))
            segFade=1-diveFactor*T.MathUtils.smoothstep(align,.72,.90)
          }
        }
        const sW=start*segFade,eW=end*segFade
        const core=.56*power*fade,soft=.13*power*fade
        line(a,b,.056*sW,.056*eW,color,core*sW,core*eW)
        line(a,b,.24*sW,.24*eW,fog,soft*sW,soft*eW)
      }
      start=end
      a.copy(b)
    }
  }
  function jets(p,sign,t,power,speed,enemy,reduced,eye,close,height,diveFactor=0) {
    const socket=getAnchor?.(p.id,sign===1?'jetR':'jetL',engine)
    if(!socket)local(engine,p,0,1.74+sign*.146,-1.21)
    else if(socket!==engine)engine.copy(socket)
    const color=enemy?coral:ice
    const wake=wakes[p.id*2+(sign>0?1:0)]
    if(!wake)return
    const phase=p.id*1.37+sign*4.3+(reduced?0:t*12.3)
    const pump=reduced?0:Math.sin(phase)*.064+Math.sin(phase*1.73)*.037
    const lift=close&&height>.1?liftPlume(p.vx,p.vy,p.vz,height,p.dashing,t,sign,p.id,reduced):0
    if(power<=.04&&lift<=.01){
      // The two vertically stacked nozzles remain live without laying an
      // exhaust cone over the lower back, heel lift and planted leg.
      wake.last=-1
      const r=.136+.024*clamp(speed/12)
      sprite(engine,r,r*.87,color,.42+pump)
      return
    }
    const size=.086+power*(p.dashing?2.98:1.61)+pump*power
    const density=(p.dashing?1:.16+.66*power)*(close?.72:1)
    // Keep thrust behind the backpack. Banking deflects the plume, while
    // the residual vapour records the actual curved path through the city.
    axis.set(-Math.sin(p.yaw)+Math.cos(p.yaw)*sign*.27,-.55+sign*.028,
      Math.cos(p.yaw)+Math.sin(p.yaw)*sign*.27)
    if(speed>.1){
      axis.x-=.84*p.vx/speed
      axis.z-=.84*p.vz/speed
      axis.y-=.9*p.vy/speed
    }
    if(close){
      // The stacked bells gimbal down to hold altitude, then trail the
      // bank as the manoeuvring jets give way to forward thrust.
      const vertical=lift*(1-power)
      axis.y-=vertical*2.95
      axis.normalize()
      const fuel=Math.max(lift,power)
      const length=Math.max(size,.15+lift*2.88)
      nozzles.emit(engine,axis,.26+fuel*.48,length, .047+fuel*.086,p.id,sign,p,eye)
      if(power<=.04){
        const core=.14+.017*lift
        sprite(engine,core,core,ice,.446+pump*.71)
        wake.last=-1
        return
      }
    }else axis.normalize()
    const r=.059+power*(p.dashing?.24:.176)
    b.copy(engine).addScaledVector(axis,size)
    line(engine,b,r*1.82,.083,enemy?coral:blue,.59*density,.035)
    line(engine,b,r*.37,.019,color,.85*density,.026)
    a.lerpVectors(engine,b,.62)
    line(engine,a,r,.036,color,1.23*density,.24*density)
    const core=.14+.42*power
    sprite(engine,core,core,color,p.dashing?1.07:density*1.07,1,.02)
    // Compressed hot cells and thin off-axis fragments.
    for(let i=0;i<3;i++){
      const k=.085+.093*i+.016*Math.sin(phase+2.1*i)
      a.copy(engine).addScaledVector(axis,size*k)
      const width=r*(1.2-i*.21)
      sprite(a,width,width,color,(1-i*.24)*density)
    }
    if(power>.35&&!reduced){
      for(let j=0;j<7;j++){
        const n=p.id*83+j*7+sign
        const travel=(seed(n)+t*(2+seed(n+1)*2))%1
        const distance=travel*size
        const jitter=(travel+.32)*.59
        a.copy(engine).addScaledVector(axis,distance)
        a.x+=(seed(n+2)-.5)*jitter
        a.y+=(seed(n+3)-.5)*jitter
        a.z+=(seed(n+4)-.5)*jitter
        b.copy(a).addScaledVector(axis,.12+.14*seed(n+5))
        line(a,b,.042,.003,j%3===0?gold:color,power*(1-travel),.015)
      }
    }
    if(power>.27&&speed>5){
      const tip=getAnchor?.(p.id,sign===1?'wingR':'wingL',wing)
      if(!tip)local(wing,p,sign*1.68,2.15,-.72)
      else if(tip!==wing)wing.copy(tip)
      condensation(wake,t,reduced?power*.45:power,color,eye,diveFactor)
    }else wake.last=-1
  }
  function update(state,me,t,camera,reduced=false,cockpit=false) {
    const wispDt=Number.isFinite(lastWispTime)&&t>=lastWispTime?Math.min(.1,t-lastWispTime):1/60
    lastWispTime=t
    nozzles.reset(reduced?0:t)
    shield.update(state.players,me,t)
    const cameraPosition=camera.position
    if(camera?.quaternion&&!camera.parent){
      camFwd.set(0,0,-1).applyQuaternion(camera.quaternion).normalize()
    }else if(typeof camera?.getWorldDirection==='function'){
      camera.getWorldDirection(camFwd)
    }else{
      camFwd.set(0,0,-1)
    }
    const camDown=clamp(-camFwd.y)
    const maxDist2=215**2
    jetCandidates.length=0
    for(const p of state.players){
      if(!p||p.vacant||p.distant||p.hp<=0||p.id<0||p.id>=MAX_SEATS)continue
      const d2=cameraPosition.distanceToSquared(p)
      if(d2>maxDist2)continue
      jetCandidates.push({p,d2,pri:p.id===me.id?-2:p.id===me.target?-1:d2})
    }
    if(jetCandidates.length>MAX_REMOTE_JETS+1){
      jetCandidates.sort((a,b)=>a.pri-b.pri)
      jetCandidates.length=MAX_REMOTE_JETS+1
    }
    for(let i=0;i<jetCandidates.length;i++){
      const {p}=jetCandidates[i]
      const speed=Math.hypot(p.vx,p.vy,p.vz)
      const close=p.id===me.id&&!cockpit
      const diveRate=speed>1?clamp(-p.vy/speed):0
      const pitchDown=Number.isFinite(p.pitch)?clamp(-Math.sin(p.pitch)):0
      const diveFactor=close?T.MathUtils.smoothstep(Math.max(camDown,diveRate,pitchDown),.55,.88):0
      const height=close||speed>1?p.y-floorAt(p.x,p.z,.92,state.damageChunks,p.y,3.2,state.airspace):0
      const thrust=p.dashing||Math.abs(p.vy)>1.2||speed>22||(speed>1&&height>.22)
      const power=p.dashing?1:thrust?Math.max(clamp(speed/30),clamp(p.vy/19)):0
      jets(p,-1,t,power,speed,p.team!==me.team,reduced,cameraPosition,close,height,diveFactor)
      jets(p,1,t,power,speed,p.team!==me.team,reduced,cameraPosition,close,height,diveFactor)
      if(p.invuln>0){
        const gain=clamp(p.invuln*2)*(p.id===me.id?.22:.38)
        const start=reduced?0:t*2.1
        const tint=p.team===me.team?ice:coral
        for(let k=0;k<4;k++){
          const ang=start+k*Math.PI*.5
          const ca=Math.cos(ang),sa=Math.sin(ang)
          a.set(p.x+ca*1.25,p.y+.35+.35*Math.sin(t*3+k),p.z+sa*1.25)
          b.set(p.x+Math.cos(ang-.45)*1.25,a.y-.18,p.z+Math.sin(ang-.45)*1.25)
          line(a,b,.042,.006,tint,gain,.03)
          sprite(a,.24,.24,tint,gain*.9,1)
        }
      }
      const guardMask=(p.guard||0)|(p.passiveShield||0)
      if(p.mobilityMode===1)wolTimers[p.id]=Math.min(.78,wolTimers[p.id]+wispDt)
      else if(wolTimers[p.id]>0)wolTimers[p.id]=Math.max(0,wolTimers[p.id]-wispDt*(.78/.25))
      const wolAlpha=T.MathUtils.smoothstep(wolTimers[p.id],.28,.78)
      if(wolAlpha>.01&&!(p.id===me.id&&cockpit)){
        // Luminous cyan-blue 光之翼 (Wings of Light) plasma tip wisps ramp in sync with Veil emission.
        const tint=p.team===me.team?blue:coral
        for(let s=0;s<2;s++){
          const side=s?1:-1
          const tip=getAnchor?.(p.id,s?'wingR':'wingL',a)
          if(!tip)local(a,p,side*2.1,2.25,-.82)
          else if(tip!==a)a.copy(tip)
          const pulse=(reduced?0.85:0.72+0.28*Math.sin(t*11+p.id+s*1.5))*wolAlpha
          sprite(a,0.58,0.42,tint,0.72*pulse,1)
          if(!reduced){
            b.copy(a).x-=p.vx*0.055+Math.sin(p.yaw||0)*0.85
            b.y-=p.vy*0.055-0.18
            b.z-=p.vz*0.055-Math.cos(p.yaw||0)*0.85
            let wispFade=1
            if(diveFactor>0){
              const aW=trailPointFade(a,cameraPosition,diveFactor)
              const bW=trailPointFade(b,cameraPosition,diveFactor)
              seg.subVectors(b,a)
              const segLen=seg.length()
              toMid.addVectors(a,b).multiplyScalar(.5).sub(cameraPosition)
              const midLen=toMid.length()
              const align=segLen>1e-4&&midLen>1e-4?Math.abs(seg.dot(toMid)/(segLen*midLen)):0
              wispFade=Math.min(aW,bW)*(1-diveFactor*T.MathUtils.smoothstep(align,.72,.90))
            }
            if(wispFade>.01)line(a,b,0.08*wispFade,0.01*wispFade,tint,0.68*pulse*wispFade,0.04*wispFade)
          }
        }
      }
      if(p.overdrive>0&&!(p.id===me.id&&cockpit)){
        // Golden-cyan SEED Overdrive aura filaments orbiting pilot.
        const fade=clamp(p.overdrive/0.8)
        const spin=reduced?0:t*6.5+p.id
        for(let k=0;k<4;k++){
          const ang=spin+k*Math.PI*0.5
          a.set(p.x+Math.cos(ang)*1.35,p.y+0.8+0.6*Math.sin(t*5+k*1.7),p.z+Math.sin(ang)*1.35)
          b.set(p.x+Math.cos(ang-0.55)*1.5,a.y+0.75,p.z+Math.sin(ang-0.55)*1.5)
          line(a,b,0.052,0.008,k%2?gold:blue,0.85*fade,0.05)
          sprite(a,0.28,0.28,k%2?gold:ice,0.72*fade,1)
        }
      }
      if(guardMask>0&&!(p.id===me.id&&cockpit)){
        const tint=p.team===me.team?ice:coral
        for(let s=0;s<2;s++){
          const bit=1<<s
          if(!(guardMask&bit))continue
          const activeE=!!(p.guard&bit)
          const sock=getAnchor?.(p.id,s?'shieldR':'shieldL',a)
          if(!sock)local(a,p,s?-.9:.9,1.95,.82)
          else if(sock!==a)a.copy(sock)
          const hum=reduced?1:.88+.12*Math.sin(t*11+p.id*2.1+s*1.7)
          const coreR=activeE?.62:.46
          sprite(a,coreR,coreR,tint,(activeE?.86:.60)*hum,1)
          if(!reduced){
            const sparkCount=activeE?4:2
            for(let k=0;k<sparkCount;k++){
              const n=p.id*41+s*17+k*11
              const phase=(seed(n)+t*(1.8+seed(n+1)*1.4))%1
              const theta=phase*Math.PI*2+k*1.57
              const rad=(activeE?.95:.72)*(.55+.45*seed(n+2))
              b.copy(a)
              b.x+=Math.cos(theta)*rad*.65-p.vx*phase*.045
              b.y+=Math.sin(theta)*rad*.95-p.vy*phase*.045
              b.z+=Math.sin(theta+1.1)*rad*.45-p.vz*phase*.045
              const fade=(1-phase)*(activeE?.72:.48)
              line(a,b,activeE?.048:.034,.006,tint,fade*.38,fade)
              sprite(b,.18,.18,k===0?gold:tint,fade*.75,1)
            }
          }
        }
      }
    }
    nozzles.commit()
  }
  function clear(){
    nozzles.reset(0)
    wolTimers.fill(0)
    lastWispTime=-Infinity
    for(const wake of wakes)wake.last=-1
    shield.update([],null,0)
  }
  return {update,clear,dispose(){nozzles.dispose();shield.dispose()}}
}
