import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3
} from 'three'
import { relayAt, relayDelay, relayPeriod } from './relay.mjs'

// Each strip follows a small or great circle on the unit sphere. Extruding
// perpendicular to its projected tangent keeps a grazing equator legible.
function fieldGeometry() {
  const positions=[], tangents=[], bands=[], indices=[]
  const tau=Math.PI*2
  function strip(kind,count,point) {
    for(let i=0;i<=count;i++) {
      const u=i/count
      const [x,y,z,dx,dy,dz]=point(u)
      const base=positions.length/3
      for(const side of [-1,1]) {
        positions.push(x,y,z)
        tangents.push(dx,dy,dz)
        bands.push(side,u,kind)
      }
      if(i)indices.push(base-2,base-1,base,base,base-1,base+1)
    }
  }
  function circle(kind,height,segments=144) {
    const radius=Math.sqrt(1-height**2)
    strip(kind,segments,u=>{
      const s=Math.sin(u*tau),c=Math.cos(u*tau)
      return [radius*s,height,radius*c,c,0,-s]
    })
  }
  circle(0,0)
  circle(1,-.052)
  for(const sign of [-1,1]) {
    circle(2,sign*.975,48)
    circle(5,sign*.01)
    for(let i=0;i<8;i++){
      const x=Math.sin(tau*i/8),z=Math.cos(tau*i/8)
      strip(3,24,u=>{
        const a=sign*(.131+u*1.137)
        const s=Math.sin(a),c=Math.cos(a)
        return [x*c,s,z*c,-x*s,c,-z*s]
      })
    }
    // Exact top and bottom marks, between the two broken crown arcs.
    for(let i=0;i<2;i++)strip(4,8,u=>{
      const a=(u-.5)*.19
      const s=Math.sin(a),c=Math.cos(a)
      return [i?s:0,sign*c,i?0:s,i?c:0,-sign*s,i?0:c]
    })
  }
  for(let i=0;i<32;i++){
    const x=Math.sin(tau*i/32),z=Math.cos(tau*i/32)
    strip(4,4,u=>{
      const a=(u-.5)*(i%4?.050:.143)
      const c=Math.cos(a),s=Math.sin(a)
      return [c*x,s,c*z,-s*x,c,-s*z]
    })
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('axis',new Float32BufferAttribute(tangents,3))
  geometry.setAttribute('band',new Float32BufferAttribute(bands,3))
  geometry.setIndex(indices)
  geometry.computeBoundingSphere()
  return geometry
}

const vertexShader=`
  attribute vec3 axis;
  attribute vec3 band;
  uniform vec3 eye;
  uniform float release;
  varying vec3 stroke;
  varying float strength;
  void main() {
    vec3 local=position;
    stroke=band;
    strength=1.;
    float type=band.z;
    float width=.22;
    if(type>4.5) {
      float angle=1.44*max(0.,release);
      local=vec3(normalize(position.xz)*cos(angle),sign(position.y)*sin(angle)).xzy;
      strength=max(0.,1.-release);
      width=.28;
    } else if(type>3.5) {
      width=.121;
    } else if(type>2.5) {
      // Show the side brackets. Suppress the arcs crossing the centreline
      // of a duel and the spokes that would otherwise crowd a top-down view.
      float side=abs(dot(normalize(position.xz),vec2(eye.z,-eye.x)));
      strength=.76*smoothstep(.62,.97,side);
      width=.151;
    } else if(type>1.5) {
      width=.185;
    } else if(type>.5) {
      width=.26;
    }
    vec3 p=(modelViewMatrix*vec4(local,1.)).xyz;
    vec3 n=cross(mat3(modelViewMatrix)*axis,-p);
    n=dot(n,n)>.000001?normalize(n):vec3(0.,1.,0.);
    // Keep the core fine at arm's length and clear a pilot's line of
    // fire when crossing the rim. The outline still reads at long range.
    float scale=max(0.,-p.z)/projectionMatrix[1][1];
    width=clamp(width,scale*.0068,scale*.023);
    float aim=smoothstep(.038,.155,length(p.xy)/max(1.,-p.z));
    strength*=smoothstep(2.,8.,-p.z)*mix(.42,1.,max(aim,smoothstep(12.,25.,-p.z)));
    gl_Position=projectionMatrix*vec4(p+n*band.x*width,1.);
  }
`

const fragmentShader=`
  varying vec3 stroke;
  varying float strength;
  uniform vec3 base, claim;
  uniform float clock, progress, locked, contested, ending, intensity;
  float tick(float u,float duty) {
    float d=abs(fract(u)-.5);
    float aa=clamp(fwidth(u),.004,.16);
    return 1.-smoothstep(.5*duty-aa,.5*duty+aa,d);
  }
  void main(){
    float u=stroke.y;
    float kind=stroke.z;
    float power=strength;
    float flare=0.;
    vec3 tint=base;
    vec3 warning=vec3(1.,.39,.021);
    if(kind<.5) {
      float gaps=tick(u*12.,mix(.968,.56,locked));
      float wave=tick(u*3.-clock*.40,.038);
      float accent=max(contested,ending)*tick(u*12.+clock*.84,.48);
      tint=mix(tint,warning,accent);
      power*=gaps*(.82+.15*wave);
      flare=.69*wave;
    } else if(kind<1.5) {
      // Repeat on both hemispheres so a pilot approaching from either
      // side sees a fill front, even when flying level with the beacon.
      float phase=fract(2.*u);
      float aa=clamp(fwidth(u)*2.,.001,.055);
      float fill=step(.001,progress)*(1.-smoothstep(progress-aa,progress+aa,phase));
      float tip=(1.-smoothstep(.002,.013+aa,abs(phase-progress)));
      flare=tip*step(.001,progress)*step(progress,.999);
      tint=claim;
      power*=(.074+.92*fill)*mix(1.,tick(u*24.,.8),locked);
    } else if(kind<2.5) {
      power*=tick(u*4.+clock*.142,.71);
      flare=.35;
    } else if(kind<3.5) {
      float tips=1.-smoothstep(.024,.065,min(u,1.-u));
      power*=.36+.58*tips+.21*tick(u*3.,.67);
      flare=.43*tips;
    } else if(kind<4.5) {
      flare=.36;
    } else {
      flare=.6;
    }
    if(power<.006)discard;
    float edge=abs(stroke.x);
    float aa=clamp(fwidth(stroke.x)*.43,.018,.46);
    float core=1.-smoothstep(.205-aa,.28+aa,edge);
    float light=exp(-5.2*edge*edge);
    // Dark translucent shoulders preserve edge contrast over sunlit haze.
    vec3 rgb=tint*(.025+light*.42+core*1.57+flare*(light+core*.5));
    rgb+=vec3(.022+flare*.35)*core;
    float alpha=clamp(power*(1.-smoothstep(.19,.95,edge))*(.67+.58*core),0.,.97);
    gl_FragColor=vec4(rgb*intensity,alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

const neutral=0xd2e1ff, ally=0x00c7ff, enemy=0xff4e3a, hold=0xffad37
const teamColor=(team,own)=>team===-1?neutral:team===own?ally:enemy
const clamp=n=>Math.min(1,Math.max(0,n))

export function relayBeacon(scene) {
  const uniforms={
    eye:{value:new Vector3()}, base:{value:new Color()}, claim:{value:new Color()},
    clock:{value:0}, progress:{value:0}, locked:{value:0}, release:{value:1},
    contested:{value:0}, ending:{value:0}, intensity:{value:1},
  }
  const material=new ShaderMaterial({
    uniforms,vertexShader,fragmentShader,transparent:true,depthWrite:false,
    side:DoubleSide,forceSinglePass:true,
  })
  const marker=new Mesh(fieldGeometry(),material)
  marker.name='Sky Relay'
  marker.renderOrder=33
  marker.visible=false
  marker.userData.noReflection=true
  scene.add(marker)

  function update(t,dt,camera,weather,state,me) {
    marker.visible=!!state?.relay
    if(!marker.visible)return
    const {time}=state
    const {index,zone,opens,switchIn}=relayAt(time)
    marker.position.copy(zone)
    marker.scale.setScalar(zone.r)
    const eye=uniforms.eye.value.subVectors(camera.position,marker.position)
    const distance=eye.length()
    const approach=clamp((distance/zone.r-.66)*1.1)
    // Shorten this direction vector inside the zone. Brackets then fade
    // before the eye crosses the centre and flips the projected hemisphere.
    eye.divideScalar(Math.max(zone.r,distance))
    const locked=opens>0
    const own=me?.team??0
    const cap=state.capture??0
    uniforms.base.value.setHex(locked?hold:teamColor(state.owner??-1,own))
    uniforms.claim.value.setHex(locked?hold:teamColor(cap===0?-1:cap<0?0:1,own))
    uniforms.progress.value=locked?clamp(1-opens/relayDelay):clamp(Math.abs(cap))
    uniforms.locked.value=locked?1:0
    uniforms.contested.value=state.contested&&!locked?1:0
    uniforms.ending.value=clamp(1-switchIn/4)
    // Match time also drives the release wave for reconnecting pilots.
    const since=time-(index?index*relayPeriod+relayDelay:0)
    uniforms.release.value=locked?1:1-(1-clamp(since))**2
    uniforms.clock.value=time
    uniforms.intensity.value=(1-.21*(weather?.night??0))*(.68+.32*approach)
  }

  function dispose(){
    marker.removeFromParent()
    marker.geometry.dispose()
    material.dispose()
  }
  return {update,dispose}
}
