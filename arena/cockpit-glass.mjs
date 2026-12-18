import * as T from 'three'

// The virtual image and the rain on the outer camera ports share a curved
// projection surface. Flatten the wings behind the console on ultrawides.
const surface=`
  vec3 curved(vec2 uv) {
    vec2 a=uv*vec2(1.09,.66);
    float radius=max(1260.,945./max(.04,cos(a.x)*cos(a.y)));
    float d=radius*cos(a.y);
    return vec3(d*sin(a.x),radius*sin(a.y),815.-d*cos(a.x));
  }
`
const visorVertex=surface+`
  varying vec2 local;
  varying vec3 n;
  void main(){
    local=position.xy;
    vec3 p=curved(local);
    n=normalize(p-vec3(0.,0.,815.));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`
const visorFragment=`
  uniform vec4 activation,effects,flash;
  uniform vec3 sun;
  uniform vec2 resolution;
  varying vec2 local;
  varying vec3 n;
  void main(){
    vec2 p=gl_FragCoord.xy/resolution*2.-1.;
    float rim=smoothstep(.61,.99,abs(p.x));
    float low=smoothstep(.35,.75,-p.y);
    float glint=pow(max(dot(normalize(n),sun),0.),18.);
    float side=abs(p.x)-.87;
    float seam=abs(side-.13*p.y);
    float streak=exp(-seam*71.)*(1.-smoothstep(.07,.48,abs(p.y)));
    float aperture=abs(p.x)+.12*p.y;
    float px=1./resolution.x;
    float guide=1.-smoothstep(px,px*5.,abs(aperture-.776));
    guide*=1.-smoothstep(.13,.43,abs(p.y));
    float dash=(1.-smoothstep(.008,.086,abs(p.y+.67+.43*p.x*p.x)))*(1.-smoothstep(.06,.21,abs(p.x)));
    vec3 tint=vec3(.12,.37,.49);
    tint+=glint*vec3(1.,.67,.23)+vec3(.03,.46,.54)*streak+vec3(.5,.1,0.)*effects.y;
    float reflectance=.028*rim+.012*low+.04*glint+.029*streak+.06*dash;
    float awake=guide*activation.y;
    tint=mix(tint,vec3(1.3,.55,.074),awake);
    reflectance+=awake*(.28+.28*activation.z);
    float flicker=effects.x*rim*(1.+.75*flash.w*p.x);
    tint+=flash.rgb*flicker*.57;
    reflectance+=min(flicker,.74)*.064;
    gl_FragColor=vec4(tint,reflectance);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
const dropVertex=surface+`
  uniform vec4 climate,flow;
  attribute vec4 bead;
  varying vec2 uvDrop;
  varying vec3 ray;
  varying float fill;
  void main(){
    vec2 at=bead.xy;
    float size=bead.z, phase=bead.w;
    // Pinned beads grow on impact and let go once heavy enough. Slip below
    // cruising speed is governed by gravity, above it by airflow.
    // On a wet seal, condensation clings to the corners until it
    // evaporates. Beads farther in slip out of the pilot's line of sight.
    float seal=smoothstep(.58,.93,abs(bead.x));
    at.x=atan(bead.x/projectionMatrix[0][0])/1.09;
    float u=fract(phase+flow.x*(.19+size*.32)*(1.-.94*seal));
    float slip=max(u-.63,0.)*2.703*size*size*(1.-.7*seal)*climate.x;
    at+=slip*slip*vec2(flow.y,flow.z);
    float wet=max(flow.w*seal*seal*.86,(.16+.84*seal)*climate.x);
    fill=smoothstep(0.,.13,u)*(1.-smoothstep(.88,1.,u))*wet;
    float r=(1.1+4.8*size*size)*sqrt(fill);
    uvDrop=position.xy;
    vec2 delta=uvDrop*vec2(r,r*(1.+2.*slip))*vec2(.00088,.00122);
    delta.x-=delta.y*flow.y;
    vec3 p=curved(at+delta);
    ray=normalize(p-vec3(0.,0.,815.));
    gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  }
`
const dropFragment=`
  uniform vec3 sun;
  uniform vec4 climate;
  uniform vec2 resolution;
  uniform bool vision;
  uniform sampler2D outside;
  varying vec2 uvDrop;
  varying vec3 ray;
  varying float fill;
  void main(){
    vec2 d=uvDrop;
    float r2=dot(d,d);
    if(r2>1.||fill<.008)discard;
    float edge=1.-smoothstep(.58,1.,r2);
    float z=sqrt(max(1.-r2,.0));
    vec3 normal=normalize(vec3(d,z));
    vec3 src=normalize(vec3(sun.xy,abs(sun.z)+.37));
    float glint=pow(max(dot(src,normal),.0),24.);
    glint+=pow(max(.0,dot(normalize(ray),sun)),17.)*pow(max(.0,z),14.);
    vec3 color=vec3(.07,.15,.24);
    if(vision){
      vec2 samplePoint=gl_FragCoord.xy/resolution-(d*.018)/(.79+z);
      color=texture2D(outside,clamp(samplePoint,.001,.999)).rgb;
    }
    float focus=smoothstep(.12,.67,-d.y);
    color=color*(1.-.38*r2)+vec3(.12,.16,.19)*focus*fill+vec3(.65,.68,.72)*glint*fill;
    color+=vec3(.18,.22,.32)*climate.w*fill;
    gl_FragColor=vec4(color,edge*clamp(fill,0.,1.));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function glazing(uniforms){
  const pane=new T.PlaneGeometry(2.22,2.2,34,16)
  const transparent={uniforms,transparent:true,depthWrite:false}
  const visor=new T.Mesh(pane,new T.ShaderMaterial({...transparent,
    vertexShader:visorVertex,fragmentShader:visorFragment}))
  visor.frustumCulled=false
  visor.renderOrder=1
  const drops=new T.InstancedBufferGeometry()
  const quad=new T.PlaneGeometry(2,2)
  drops.setAttribute('position',quad.getAttribute('position'))
  drops.setIndex(quad.index)
  const count=3400
  const beads=new Float32Array(count*4)
  let seed=541
  const random=()=> (seed=Math.imul(seed,48271)>>>0)/4294967296
  for(let i=0;i<count;i++){
    const place=random()
    beads[4*i]=i%3?place*2.2-1.1:(.74+.29*place)*(i%2?1:-1)
    beads[4*i+1]=random()*1.78-.89
    beads[4*i+2]=random()
    beads[4*i+3]=random()
  }
  drops.setAttribute('bead',new T.InstancedBufferAttribute(beads,4))
  const rain=new T.Mesh(drops,new T.ShaderMaterial({...transparent,
    vertexShader:dropVertex,fragmentShader:dropFragment}))
  rain.renderOrder=2
  rain.frustumCulled=false
  function setQuality(q){
    drops.instanceCount=[400,1350,count][q]
    visor.visible=q>0
  }
  function dispose(){
    for(const mesh of [rain,visor]){
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
  return {visor,rain,setQuality,dispose}
}
