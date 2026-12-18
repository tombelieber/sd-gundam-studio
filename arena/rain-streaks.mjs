import {deckDrops} from './rain-field.mjs'

// Geometry remains at rest on the CPU. Depth-tested particles live in a
// periodic world-space field, fading out before their cell wraps at the camera.
const common = /* glsl */`
  uniform float clock, rainAmount, flash, night, rush;
  uniform vec2 wind, drift;
  uniform vec3 velocity;
  attribute vec4 seed;
  attribute vec3 grain;
  varying vec2 q;
  varying float power;
  vec3 wrap(vec3 p, float span){
    return mod(p - cameraPosition + span * .5, span) - span * .5;
  }
  vec3 eye(vec3 offset){ return mat3(viewMatrix) * offset; }
  vec2 perpendicular(vec3 v, vec3 p) {
    vec2 axis=v.xy - p.xy*v.z/min(-.1,p.z);
    float len=length(axis);
    return len>.0001 ? vec2(-axis.y,axis.x)/len : vec2(1.,0.);
  }
`

const fragment = /* glsl */`
  uniform float flash, night;
  varying vec2 q;
  varying float power;
  void light(vec3 color, float intensity) {
    gl_FragColor=vec4(color*(1.-.31*night)+flash*vec3(.48,.47,.74),intensity*power);
    #include <colorspace_fragment>
  }
`

export const drops = [common + /* glsl */`
  varying float depthLayer;
  void main(){
    q=position.xy;
    float span=seed.w<.28 ? 19. : (seed.w<.73 ? 42. : 97.);
    depthLayer=seed.w<.28 ? 1. : (seed.w<.73 ? .5 : 0.);
    float fall=12.+grain.y*8.;
    float drag=.6+grain.z*.38;
    vec3 offset=wrap(seed.xyz*span+vec3(drift.x*drag,-clock*fall,drift.y*drag),span);
    vec3 p=eye(offset);
    float distanceToView=length(offset);
    vec3 v=eye(vec3(wind.x*drag,-fall,wind.y*drag) - velocity);
    // Differentiate near crisp droplets, mid streaks and far misty squall curtains.
    float baseExp=min(.018+.019*grain.x,.055*distanceToView/max(.1,length(v)));
    float exposure=baseExp*mix(1.35,1.,step(.25,depthLayer));
    vec3 tail=v*(.5*exposure);
    float layerRad=depthLayer>.75 ? (.74+.45*grain.z) : (depthLayer>.25 ? (.82+.52*grain.z) : (1.65+1.15*grain.z));
    float radius=max(.0035,-p.z*.00185/projectionMatrix[1][1])*layerRad;
    vec2 side=perpendicular(v,p);
    p+=tail*q.y;
    p.xy+=side*q.x*radius;
    float visible=smoothstep(1.,3.8,distanceToView)*(1.-smoothstep(.34,.5,distanceToView/span));
    float layerAlpha=depthLayer>.25 ? 1. : .46;
    power=(.115+.36*grain.z)*visible*rainAmount*layerAlpha;
    gl_Position=projectionMatrix*vec4(p,1.);
  }
`,fragment + /* glsl */`
  varying float depthLayer;
  void main(){
    float edge=pow(max(0.,1.-abs(q.x)),mix(1.15,1.85,depthLayer));
    float trail=smoothstep(-1.,.18,q.y)*smoothstep(1.,.32,q.y)*(.68+.32*q.y);
    vec3 tint=mix(vec3(.50,.63,.75),vec3(.75,.88,.99),depthLayer);
    light(tint,edge*trail);
  }
`]

// Fine condensation traces relative airflow during cruise. Suppress the
// optical axis so a stationary reticle is never surrounded by a speed tunnel.
export const currents = [common + /* glsl */`
  varying float curvature;
  void main(){
    q=position.xy;
    vec3 offset=wrap(seed.xyz*31.+vec3(drift.x*.26,0.,drift.y*.26),31.);
    vec3 p=eye(offset);
    vec3 flow=eye(vec3(wind.x*.26,0.,wind.y*.26) - velocity);
    float d=length(offset);
    float angular=length(p.xy)/max(.5,-p.z);
    float lengthScale=min(.055+.032*grain.x,.34*d/max(1.,length(flow)));
    vec2 axis=perpendicular(flow,p);
    curvature=sin(dot(offset.xz+cameraPosition.xz,vec2(.37,.21))+seed.y*18.-clock*2.);
    p+=flow*q.y*lengthScale*.5;
    p.xy+=axis*(q.x*.012*d);
    float band=smoothstep(.32,.73,angular)*smoothstep(1.3,3.8,d)*(1.-smoothstep(10.,15.,d));
    power=band*rush*(.135+.31*seed.w)*(.6+.4*sin(6.*clock+seed.y*38.));
    gl_Position=projectionMatrix*vec4(p,1.);
  }
`,fragment+ /* glsl */`
  varying float curvature;
  void main(){
    float taper=1.-q.y*q.y;
    float filament=abs(q.x+curvature*.48*taper);
    light(vec3(.63,.9,1.),(.77*exp(-88.*filament*filament)+.16*exp(-5.*filament*filament))*taper);
  }
`]

// Synchronise a subset of the surface shader's ripples with fine beads of
// spray. Pick one impact from each group of four without moving it as the
// camera crosses a tile boundary. No texture lookups or CPU collision pass.
export const splashSide=38
export const splashes = [common + deckDrops + /* glsl */`
  varying float age;
  void main(){
    q=position.xy;
    const float side=${splashSide}.;
    float id=float(gl_InstanceID);
    vec2 cell=vec2(mod(id,side),floor(id/side))-.5*side;
    vec2 group=floor(cameraPosition.xz*deckDropScale*.5)+cell;
    float h=deckHash(group+31.);
    vec2 tile=group*2.+floor(fract(vec2(h,19.*h))*2.);
    vec2 ground=(tile+deckDropCentre(tile))/deckDropScale;
    age=min(1.,deckDropAge(tile,clock)*3.4);
    float rise=4.*age*(1.-age);
    float radius=(.052+.105*h)*rise;
    float height=(.5*q.y+.5)*radius;
    vec3 p=vec3(ground.x,.017+height,ground.y);
    p.xz+=wind*height*.034*age;
    p.xz+=vec2(viewMatrix[0][0],viewMatrix[2][0])*q.x*radius;
    float onDeck=step(abs(ground.x),47.8)*step(abs(ground.y),63.8);
    float dist=length(ground-cameraPosition.xz);
    power=onDeck*rainAmount*rise*(.45+.38*h)*(1.-smoothstep(12.,21.,dist));
    gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }
`,fragment+ /* glsl */`
  varying float age;
  void main(){
    float edge=abs(abs(q.x)-(.42+.22*q.y+.19*age));
    float crown=1.-smoothstep(.02,.28,edge);
    crown*=1.-smoothstep(-.35,.42,q.y);
    vec2 bead=vec2(edge,q.y-.58-.29*q.x);
    float rim=exp(-dot(bead,bead)*33.);
    light(vec3(.7,.86,.94),crown+rim);
  }
`]

export const mist = [common + /* glsl */`
  varying vec2 uv0;
  void main(){
    q=position.xy;
    vec3 offset=wrap(seed.xyz*170.+vec3(drift.x*.77,0.,drift.y*.77),170.);
    float y=-.9+grain.y*5.;
    if(seed.w>.56) y+=grain.x*40.;
    offset.y=y-cameraPosition.y;
    float range=length(offset.xz);
    vec3 p=eye(offset);
    p.xy+=q*vec2(12.+27.*grain.x,2.5+5.2*grain.z);
    uv0=vec2(q.x*.84+seed.w*12.,q.y*.37+clock*.052)+seed.z*35.;
    float band=smoothstep(13.,30.,range)*(1.-smoothstep(58.,84.,range));
    power=band*rainAmount*(.19+.23*grain.z);
    gl_Position=projectionMatrix*vec4(p,1.);
  }
`,fragment+ /* glsl */`
  varying vec2 uv0;
  uniform sampler2D vapour;
  void main(){
    float density=texture2D(vapour,uv0).r;
    float fog=pow(max(0.,1.-dot(q,q)),2.)*smoothstep(.18,.86,density);
    light(vec3(.52,.64,.73),fog);
  }
`]
