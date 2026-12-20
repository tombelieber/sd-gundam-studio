import * as T from 'three'

// Widths are half-widths in world units. A projected minimum keeps distant
// tracers legible without placing the light in front of opaque geometry.
const lineVertex = `
  attribute vec4 direction;
  attribute vec4 dye;
  uniform float cockpit;
  varying vec4 ink;
  varying float crossSection;
  void main() {
    vec3 p=(viewMatrix*vec4(position,1.)).xyz;
    vec3 side=cross(mat3(viewMatrix)*direction.xyz,-p);
    side=dot(side,side)<1e-10 ? vec3(1.,0.,0.) : normalize(side);
    float screen=max(.001,-p.z/projectionMatrix[1][1]);
    float radius=min(abs(direction.w),screen*mix(.169,.056,cockpit));
    float limit=screen*.0021;
    crossSection=sign(direction.w);
    ink=dye;
    // Keep fine contact sparks visible against armour during point-blank
    // sword exchanges, but fade the much larger beam cones at the visor.
    float fine=1.-smoothstep(.074,.146,abs(direction.w));
    float nearFade=smoothstep(.7+cockpit*.36,2.15+cockpit*1.28,-p.z);
    // Long-range sniper beams must remain unmistakably visible across the full
    // Victoria Harbour map (up to 900u / 4,500m) instead of vanishing at 280u.
    float farFade=1.-smoothstep(520.,1200.,-p.z);
    ink.a*=mix(nearFade,smoothstep(.78,1.89,-p.z),cockpit*fine)*farFade;
    float minW=abs(direction.w)>.34 ? screen*.0042 : limit;
    ink.a*=mix(.4,1.,smoothstep(0.,minW+.0001,radius));
    gl_Position=projectionMatrix*vec4(p+side*crossSection*max(minW,radius),1.);
  }`

const lineFragment = `
  varying vec4 ink;
  varying float crossSection;
  void main() {
    float r=abs(crossSection);
    float aa=clamp(.45*fwidth(crossSection),.012,.56);
    float core=1.-smoothstep(.068-aa,.115+aa,r);
    float plasma=exp(-14.*r*r);
    float haze=exp(-3.7*r*r)*(1.-smoothstep(.78,1.,r));
    float width=min(1.,.94*plasma+.46*haze+.82*core);
    gl_FragColor=vec4(mix(ink.rgb,vec3(1.),core*.94),1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=width*ink.a;
    gl_FragColor.a=clamp((.92*plasma+.076*haze+.54*core)*ink.a,0.,1.);
  }`

const spriteVertex = `
  attribute vec4 corner;
  attribute vec4 dye;
  uniform float cockpit;
  attribute vec2 shape;
  varying vec4 ink;
  varying vec2 q;
  varying vec2 config;
  void main() {
    vec3 p=(viewMatrix*vec4(position,1.)).xyz;
    q=corner.xy;
    config=shape;
    ink=dye;
    ink.a*=smoothstep(.7+cockpit,2.4+cockpit*2.3,-p.z)*(1.-smoothstep(520.,1200.,-p.z));
    // A nearby detonation must leave enough room to see the reticle.
    float limit=max(.01,-p.z)*mix(1.15,.52,cockpit)/projectionMatrix[1][1];
    ink.a*=mix(.44,1.,smoothstep(1.7,7.5,-p.z));
    float size=min(1.,limit/max(.001,length(corner.zw)));
    gl_Position=projectionMatrix*vec4(p.xy+corner.zw*size,p.z,1.);
  }`

const spriteFragment = `
  varying vec4 ink;
  varying vec2 q;
  varying vec2 config;
  float hash(vec2 p) {
    vec3 k=fract(p.xyx*vec3(.1031,.11369,.13787));
    k+=dot(k,k.yzx+19.19);
    return fract((k.x+k.y)*k.z);
  }
  float noise(vec2 p) {
    vec2 u=fract(p);
    u=u*u*(3.-2.*u);
    vec2 a=floor(p);
    return mix(mix(hash(a),hash(a+vec2(1,0)),u.x),
               mix(hash(a+vec2(0,1)),hash(a+vec2(1,1)),u.x),u.y);
  }
  void main() {
    float d=dot(q,q);
    if(d>=1.) discard;
    float opacity;
    float luminance;
    vec3 rgb=ink.rgb;
    if(config.x<1.5) {
      float ball=exp(-18.*d);
      float haze=exp(-4.5*d);
      float streak=exp(-42.*abs(q.y)-5.*abs(q.x));
      float edge=1.-smoothstep(.6,1.,d);
      float star=streak*config.x;
      float white=min(1.,exp(-85.*d)+star);
      rgb=mix(rgb,vec3(1.),white);
      luminance=min(1.,(ball+.34*haze+star)*edge);
      opacity=(.79*ball+.054*haze+star)*edge;
    }else if(config.x<2.5) {
      // Rolled edges and backlit upper lobes on lingering smoke.
      vec2 p=q*3.2+config.y;
      float n=noise(p);
      float turbulence=.55*n+.29*noise(p*2.42+n)+.16*noise(p*6.7);
      float cloud=1.-smoothstep(.04,.87,d+.60-1.15*turbulence);
      opacity=cloud*(.47+.56*turbulence)*(1.-smoothstep(.67,1.,d));
      rgb*=.23+1.23*turbulence+.21*q.y;
      rgb+=.084*cloud*(1.-cloud)+.036*max(0.,q.y);
      luminance=opacity;
    }else if(config.x>3.5) {
      // A turbulent combustion front cools from white to amber, red and
      // finally dark soot. New tongues emerge as the flame rolls outward.
      float age=fract(config.y);
      vec2 p=q*(2.45+age*1.15)+floor(config.y)*7.1;
      p.y+=age*1.6;
      float twist=noise(p);
      vec2 r=p*2.14+vec2(twist,-twist)*2.1;
      float n=.54*twist+.25*noise(r)+.14*noise(r*2.7)+.07*noise(p*19.);
      float burn=1.25*n+.31-.62*age-.86*d;
      float mask=smoothstep(.09,.25,burn)*(1.-smoothstep(.59,1.,d));
      vec3 coal=mix(vec3(.034,.019,.024),vec3(.45,.025,.004),smoothstep(.13,.42,burn));
      vec3 flame=mix(ink.rgb*1.95,vec3(2.72,1.65,.45),smoothstep(.48,.76,burn));
      rgb=mix(coal,flame,smoothstep(.29,.55,burn));
      rgb=mix(rgb,vec3(3.,2.8,2.22),smoothstep(.75,.97,burn));
      luminance=mask;
      opacity=mask*.94;
    }else {
      vec2 arms=abs(q);
      float mark=1.-smoothstep(.17,.23,min(arms.x,arms.y));
      mark*=1.-smoothstep(.57,.63,max(arms.x,arms.y));
      rgb=mix(rgb,vec3(1.),.52*mark);
      luminance=mark+.28*exp(-4.*d);
      opacity=.87*mark;
    }
    gl_FragColor=vec4(rgb,1.);
    #include <colorspace_fragment>
    gl_FragColor.rgb*=luminance*ink.a;
    gl_FragColor.a=clamp(opacity*ink.a,0.,1.);
  }`

// Premultiplied blending lets the white filament cover bright clouds while
// keeping the spill around it additive on darker buildings.
export const transparentLight = {
  transparent:true, depthWrite:false, depthTest:true, toneMapped:false,
  side:T.DoubleSide, forceSinglePass:true,
  blending:T.CustomBlending, blendSrc:T.OneFactor, blendDst:T.OneMinusSrcAlphaFactor,
}

function stripBuffer(parent, sprite, cockpit) {
  const stride=sprite?13:11
  const vertices=sprite?3072:20480
  const capacity=vertices/4
  const geometry=new T.BufferGeometry()
  const data=new T.InterleavedBuffer(new Float32Array(stride*vertices),stride)
  data.setUsage(T.DynamicDrawUsage)
  const set=(name,size,offset)=>geometry.setAttribute(name,new T.InterleavedBufferAttribute(data,size,offset))
  set('position',3,0)
  set(sprite?'corner':'direction',4,3)
  set('dye',4,7)
  if(sprite)set('shape',2,11)
  const indices=new Uint16Array(capacity*6)
  for(let i=0;i<capacity;i++){
    const j=i*4
    indices.set([j,j+1,j+2,j+2,j+1,j+3],i*6)
  }
  geometry.setIndex(new T.BufferAttribute(indices,1))
  const material=new T.ShaderMaterial({
    ...transparentLight, uniforms:{cockpit},
    vertexShader:sprite?spriteVertex:lineVertex,
    fragmentShader:sprite?spriteFragment:lineFragment,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name=sprite?'Combat embers':'Combat trails'
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.renderOrder=sprite?42:43
  parent.add(mesh)
  function upload(count) {
    mesh.visible=count>0
    geometry.setDrawRange(0,count*6)
    if(!count)return
    data.clearUpdateRanges()
    data.addUpdateRange(0,count*4*stride)
    data.needsUpdate=true
  }
  function dispose() {
    mesh.removeFromParent()
    geometry.dispose()
    material.dispose()
  }
  return {upload,dispose,capacity,a:data.array}
}

export function brush(parent) {
  const cockpit={value:0}
  const lines=stripBuffer(parent,false,cockpit),quads=stripBuffer(parent,true,cockpit)
  let segments=0,sprites=0

  // Each segment carries its own endpoints, so adjacent unrelated polylines
  // never need to be joined by a giant transparent triangle.
  function line(a,b,w0,w1,color,alpha,end=alpha,ta,tb) {
    if(segments>=lines.capacity||Math.max(alpha,end)<.004)return
    const x=b.x-a.x,y=b.y-a.y,z=b.z-a.z
    const data=lines.a
    let i=segments*44
    for(let j=0;j<4;j++){
      const p=j<2?a:b
      data[i++]=p.x; data[i++]=p.y; data[i++]=p.z
      const tangent=j<2?ta:tb
      data[i++]=tangent?.x??x; data[i++]=tangent?.y??y; data[i++]=tangent?.z??z
      data[i++]=(j%2===0?1:-1)*Math.max(.00001,j<2?w0:w1)
      data[i++]=color[0]; data[i++]=color[1]; data[i++]=color[2]
      data[i++]=j<2?alpha:end
    }
    segments++
  }
  function sprite(p,w,h,color,gain,kind=0,angle=0,seed=0) {
    if(sprites>=quads.capacity||gain<.004)return
    const c=Math.cos(angle),s=Math.sin(angle)
    const data=quads.a
    let i=sprites++*52
    for(let j=0;j<4;j++){
      const x=j%2===0?1:-1,y=j<2?1:-1
      data[i++]=p.x; data[i++]=p.y; data[i++]=p.z
      data[i++]=x; data[i++]=y
      data[i++]=x*c*w-y*s*h; data[i++]=y*c*h+x*s*w
      data[i++]=color[0]; data[i++]=color[1]; data[i++]=color[2]; data[i++]=gain
      data[i++]=kind; data[i++]=seed
    }
  }
  function end(){
    lines.upload(segments)
    quads.upload(sprites)
    segments=0
    sprites=0
  }
  function dispose(){
    lines.dispose()
    quads.dispose()
  }
  return {line,sprite,end,dispose,cockpit}
}
