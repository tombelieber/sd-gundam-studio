import {DoubleSide,ShaderMaterial} from 'three'
import {Pattern} from './neon-mesh.mjs'

// Equipment for the hot takeaway counter under a restaurant canopy.
// All offsets use fractions of that unit's own shopfront and canopy depth.
const serving=new Set([0,5,12,17])
export function hasCounter(s) {
  return serving.has(s.style)&&s.w>1.28&&s.depth>.215&&s.clearance>s.depth*1.42+.35
}

export function counter(){
  const p=new Pattern()
  // A battered wheeled cart with a raised drip edge, cupboard doors,
  // hanging tariff, slatted return and red ceramic condiment bottles.
  for(const x of [-.304,.008]){
    p.box(x-.012,x+.012,.025,.08,1.25,1.341,3,.34)
  }
  p.box(-.329,.027,.064,.191,.91,1.398,8,.55)
  p.box(-.34,.037,.181,.207,.847,1.433,40,.79)
  p.box(-.34,.037,.201,.214,1.41,1.449,7)
  p.face(-.32,.018,.072,.162,1.406,13,.8)
  p.face(-.033,.001,.065,.178,1.412,9)
  p.face(-.302,-.161,.082,.149,1.412,1,.65)
  p.face(-.142,-.049,.08,.154,1.417,8,.43)
  for(const x of [-.315,-.15,-.041,.014])p.box(x-.001,x+.001,.066,.174,1.415,1.426,3,.6)
  for(const x of [-.021,.004,.025]) {
    p.turn(x,1.1,8,[
      [.207,.009,.063],[.219,.009,.063,14,.41],[.241,.008,.057,11,.65],[.249,.008,.055,14,.45],
      [.258,.004,.026,14,.72],[.262,.005,.029,7],
      [.281,.001,.008,14,.31]
    ])
  }
  // Burnished bamboo sidewalls and the bright lip of the steamer. The
  // lower silhouette is under the trays, so only its outside is meshed.
  for(const [j,h] of [.291,.328,.262,.24,.304].entries()) {
    const x=-.295+j*.059
    p.turn(x,1.196,14,[
      [.207,.024,.16],[h-.004,.024,.16,13,.63],
      [h-.001,.025,.166,13,.96],[h,.021,.14,13,.85],
      [h-.009,.021,.142,13,.46],[h-.011,.001,.005,19,.35]
    ])
    for(const u of [-.012,.012]){
      p.box(x+u-.0008,x+u+.0008,.207,h-.007,1.332,1.338,7,.24)
    }
    for(let i=0;i<3;i++){
      const t=i*2.094+j
      const kind=i===2?16:15
      p.turn(x+.0118*Math.cos(t),1.196+.078*Math.sin(t),i===2?8:12,[
        [h-.009,.0085,.056],[h+.003,.009,.059,kind,.58],
        [h+.011,.0055,.036,kind,.77],[h+.014,.002,.013,kind,.63],
        [h+.012,.0001,.0005,kind,.47]
      ],i===2?.082:.21)
    }
  }
  const x=-.174
  p.box(x-.001,x+.001,.526,.747,1.16,1.173,3,.34)
  p.box(x-.003,x+.003,.733,.747,.042,1.173,3,.4)
  p.turn(x,1.17,12,[
    [.537,.004,.028],[.509,.006,.035,3],[.506,.022,.134,14],
    [.482,.031,.18,14],[.476,.032,.184,14,.76],
    [.482,.007,.048,6],[.46,.008,.057,6],[.453,.001,.005,6]
  ])
  return p
}

export function plumes(){
  const p=new Pattern()
  for(const [x,h] of [[-.295,.291],[-.236,.328],[-.059,.304]]){
    p.face(x,x,h,h+.284,1.2,0)
  }
  return p
}

const vertexShader= /* glsl */`
  attribute vec4 locationScale,streetEdge,tenancy,stock;
  uniform float time;
  uniform vec2 draft;
  varying vec2 st;
  varying float salt,fade;
  void main(){
    vec2 side=streetEdge.xy;
    vec2 right=vec2(side.y,-side.x);
    vec2 xz=locationScale.xz+right*position.x*streetEdge.z+side*position.z*streetEdge.w;
    vec3 place=vec3(xz.x,locationScale.y+position.y*(.947+.121*tenancy.y),xz.y);
    st=stock.xy;
    salt=tenancy.y*53.+position.x*17.;
    float rise=1.-st.y;
    place.xz+=rise*rise*(draft*.005+side*.065)+right*sin(time+salt)*rise*.015;
    vec3 viewRight=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
    place+=viewRight*((st.x-.5)*.289);
    fade=(1.-smoothstep(4.,9.,length(cameraPosition-place)));
    gl_Position=projectionMatrix*viewMatrix*vec4(place,1.);
  }
`

const fragmentShader= /* glsl */`
  uniform vec4 climate;
  uniform float time;
  varying vec2 st;
  varying float salt,fade;
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p){
    vec2 k=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(k),hash(k+vec2(1,0)),f.x),
         mix(hash(k+vec2(0,1)),hash(k+vec2(1,1)),f.x),f.y);
  }
  void main(){
    vec2 p=st*vec2(3.7,2.9)+vec2(salt,time*1.16);
    float roll=noise(p);
    float curl=noise(2.2*p+1.7*roll);
    float rise=1.-st.y;
    float x=st.x-.5+mix(roll-.5,curl-.5,.37)*(.23+.36*rise);
    float vapor=(1.-smoothstep(.016,.09+.235*rise,abs(x)));
    vapor*=smoothstep(.0,.047,rise)*(1.-smoothstep(.15,1.,rise));
    vapor*=smoothstep(.08,.83,.42*roll+.58*curl);
    gl_FragColor=vec4(vec3(1.,.82,.63),fade*vapor*(.32+.13*climate.y));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

export function steam(uniforms) {
  const material=new ShaderMaterial({vertexShader,fragmentShader,side:DoubleSide,
    uniforms:{time:uniforms.time,climate:uniforms.climate,draft:uniforms.draft},
    transparent:true,depthWrite:false})
  material.forceSinglePass=true
  return material
}
