import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture } from 'three'

// Small fictional tenant signs. The mask is shared by all buildings, including
// the water reflection pass. A roof always uses the same name on every face.
export function tenantAtlas() {
  const canvas = globalThis.document?.createElement('canvas')
  if (!canvas) return null
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = 'black'
  ctx.fillRect(0,0,512,512)
  ctx.fillStyle = 'white'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const names = ['海港   HARBOUR', '天際   SKYLINE', '東方   EAST', '星宇   ORBIT',
    '維港   VICTORIA', '新城   METRO', '遠洋   OCEAN', '晨光   DAWN']
  names.forEach((text,i) => {
    const y = 32+64*i
    ctx.font = '900 43px Arial, "PingFang HK", sans-serif'
    ctx.fillText(text,278,y,407)
    ctx.save()
    ctx.translate(54,y)
    ctx.rotate([-.56,.785,.22,0][i%4])
    for (let j=0; j<3; j++) ctx.fillRect(-20,-18+j*14,22+(4-2*j)*(i%3)+j*5,8)
    ctx.restore()
  })
  const map = new CanvasTexture(canvas)
  map.name = 'Harbour • roof marquees'
  return releaseImageOnUpload(map)
}

export const detailShader = /* glsl */`
uniform sampler2D tenants;
float blueHour() { return smoothstep(.71,1.,climate.y); }

vec3 signature(vec3 face, float seed, float evening) {
  float width = min(vWall.z*.74,4.25);
  vec2 uv = vec2((vWall.x-.5*vWall.z)/width,.5-vWall.y/(width*.135));
  uv.y += .5;
  vec2 edge = abs(uv)-.5;
  float aa = max(.005,fwidth(uv.y)*.42);
  float signMask = 1.-smoothstep(-aa,aa,max(edge.x*6.,edge.y));
  if (signMask<=0.) return face;
  float choice = floor(fract(seed*22.26)*8.);
  vec2 p = clamp(uv+.5,.002,.998);
  // The outside faces use a right-to-left horizontal wall coordinate.
  p.x = 1.-p.x;
  p.y = (p.y+7.-choice)*.125;
  float mark = texture2D(tenants,p).r;
  float color = fract(seed*18.3);
  vec3 tone = color<.31 ? vec3(1.,.059,.026) : color<.54 ? vec3(.075,.59,1.) :
              color<.85 ? vec3(1.,.54,.16) : vec3(.85,.12,.45);
  vec3 plate = mix(tone*.21,vec3(.025,.029,.039),.4) * (.6+evening);
  vec3 glow = mix(tone,vec3(1.),.46)*mark*(.72+4.75*evening);
  return mix(face,plate+glow+tone*.17*evening,signMask);
}

// Small modular roof pavers, broad waterproofing joints and aged aggregate.
// The same world coordinates continue under the plant and its contact shade.
vec3 roofSurface(vec3 light,float seed,vec2 point) {
  vec2 u = point+seed*17.;
  vec2 p = u*vec2(4.,5.);
  vec2 edge = .5-abs(fract(p)-.5);
  vec2 pixel = max(vec2(.002),fwidth(p)*.45);
  float lod = 1.-smoothstep(.24,.75,max(pixel.x,pixel.y));
  float seams = max(line(edge.x,.014,pixel.x),line(edge.y,.018,pixel.y))*lod;
  float cuts = grout(u,vec2(1.25,1.2));
  float tone = .105+.19*seed+(hash21(floor(p))-.5)*.092*lod;
  vec3 tile = mix(vec3(.71,.82,.88),vec3(.96,.87,.75),seed)*tone;
  if (fract(seed*36.)>.83) tile *= vec3(.48,.87,.81);
  if (detailLevel>.5) {
    vec4 speck = texture2D(patina,u*.46);
    vec4 dirt = texture2D(patina,u*.051);
    vec4 spill = texture2D(patina,u*.007);
    tile *= .42+.44*speck.g+.34*dirt.r+.38*spill.b;
    vec3 view = normalize(cameraPosition-vPoint);
    float shine = pow(1.-max(0.,view.y),3.);
    float pool = smoothstep(.53,.78,spill.r*.71+dirt.g*.29);
    float rain = smoothstep(.48,.94,climate.w)*pool;
    tile = mix(tile,tile*.51+vec3(.158,.206,.27)*shine,rain);
  }
  float range = distance(cameraPosition,vPoint);
  tile = ortho(point,tile,.68*smoothstep(12.,57.,range));
  return (1.-.37*seams-.35*cuts)*tile*light;
}

vec3 roof(vec3 light,float seed) {
  if (vFinish.x<=5.5) return roofSurface(light,seed,vPoint.xz);
  vec2 q = vWall.xy-.5;
  float edge = max(abs(q.x),abs(q.y));
  vec3 c = vec3(.34,.39,.45)*(.7+.45*seed);
  c *= .68+.32*smoothstep(.36,.41,edge);
  if (vFinish.x<6.5) {
    float r = length(q);
    float spokes = cos(atan(q.y,q.x)*15.);
    float coil = smoothstep(.27,.31,r)*(1.-smoothstep(.33,.36,r));
    c *= .82-.65*smoothstep(.10,.15,r)*(1.-smoothstep(.27,.33,r));
    c += vec3(.28)*coil+.045*spokes*(1.-smoothstep(.3,1.,length(fwidth(q))));
  }
  return max(c,vec3(.01))*light;
}

vec3 equipment(vec3 light,float detail,float seed) {
  float k = vFinish.x;
  float grooves = line(abs(fract(vWall.y*8.)-.5),.18,.1)*detail;
  vec3 alloy = mix(vec3(.23,.265,.29),vec3(.43,.41,.36),seed);
  if (k>9.5) {
    float beacon = 1.-smoothstep(.055,.13,vWall.y);
    return .42*alloy*light + vec3(1.65,.035,.018)*beacon*(.17+climate.y);
  }
  if (k>8.5) return alloy*light*1.42;
  if (k>7.5) {
    vec3 trim = seed>.59 ? vec3(.23,.44,.86) : vec3(.91,.45,.12);
    return alloy*light + trim*smoothstep(.38,1.,climate.y)*.15;
  }
  return alloy*light*(.46 + grooves*.37);
}
`
