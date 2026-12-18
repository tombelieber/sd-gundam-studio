import { releaseImageOnUpload } from './texture-memory.mjs'
import { CanvasTexture, SRGBColorSpace } from 'three'

// Four plans each for office, domestic, retail and lobby spaces. A separate
// transparent sheet holds the foreground of each room at its own depth.
export function roomAtlas() {
  const canvas = globalThis.document?.createElement('canvas')
  if (!canvas) return null
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d')
  let state = 31
  const random = () => ((state = Math.imul(1664525,state) + 1013904223) >>> 0) / 4294967296
  function fill(color,x,y,w,h) {
    c.fillStyle=color
    c.fillRect(x,y,w,h)
  }
  function lamp(x,y,r,color) {
    const halo = c.createRadialGradient(x,y,0,x,y,r)
    halo.addColorStop(0,color)
    halo.addColorStop(1,'rgba(254,233,186,0)')
    fill(halo,x-r,y-r,2*r,2*r)
  }
  function fern(x,y,s) {
    fill('#45352d',x-7*s,y-18*s,14*s,18*s)
    for (let i=0; i<17; i++) {
      c.beginPath()
      c.ellipse(x+(random()-.5)*19*s,y-(17+27*random())*s,2*s,10*s,(random()-.5)*2.1,0,Math.PI*2)
      c.fillStyle=i%2?'#283b2e':'#45543c'
      c.fill()
    }
  }
  function rack(x,y,w,h,color) {
    fill(color,x,y,w,h)
    for (let j=0;j<4;j++) {
      const iy = y+h*.25*j
      for (let i=x+2;i<x+w-4;) {
        const iw = 2+random()*5
        const shade = ['#484140','#cfaf88','#73838e','#f4d6ad','#ae7141','#444d55']
        fill(shade[Math.floor(random()*shade.length)],i,iy+random()*5+1,iw,h*.19)
        i+=iw+1
      }
      fill('#887c6f',x,iy+h*.21,w,2)
    }
  }
  function desk(x,y) {
    fill('#454349',x+8,y,4,36)
    fill('#454349',x+50,y,4,36)
    fill('#40352c',x,y,64,5)
    fill('#544d43',x+26,y-12,4,14)
    fill('#202123',x+14,y-24,27,17)
    fill('#455362',x+16,y-23,23,14)
    fill('#363537',x+25,y-5,19,29)
    fill('#343333',x+35,y+17,3,25)
  }
  function back(kind,i) {
    const wall = c.createLinearGradient(0,0,0,128)
    wall.addColorStop(0,'#756b64')
    wall.addColorStop(.27,kind===1?'#dbb587':'#b9b9b9')
    wall.addColorStop(.88,'#686463')
    wall.addColorStop(1,'#352e2d')
    fill(wall,0,0,256,128)
    fill('#675d55',0,7,256,3)
    fill('#493d35',0,116,256,5)
    if (kind===0) {
      const x=11+i*20
      fill('#506276',x,17,112,100)
      for (let j=0;j<4;j++) {
        fill('#a5b2b6',x+j*28+2,19,24,93)
        fill('#697e88',x+j*28+2,85,24,25)
      }
      fill('#e5e7d4',x+2,49,108,3)
      rack(i%2?12:186,30,54,87,'#3e3c38')
    } else if (kind===1) {
      const x = i%2 ? 14 : 171
      fill('#4b3631',x,14,59,107)
      fill('#90694b',x+4,17,49,103)
      for(let j=0;j<4;j++) fill('#5c4436',x+8,25+23*j,41,19)
      fill('#eee5cb',x+7,67,8,4)
      fill('#4b3930',96,30,55,38)
      fill('#dbd1ba',99,33,49,32)
      fill('#7b94a6',102,35,43,24)
      fill('#b8915e',102,46,43,13)
      fern(i%2?210:32,121,1.38)
    } else if (kind===2) {
      for (let j=0;j<4;j++) rack(3+j*64,28,60,89,i%2?'#613f30':'#292f32')
      for (let j=0;j<6;j++) {
        const x = 15+j*44
        lamp(x,30,34,'rgba(255,218,168,.65)')
        fill('#fff5d6',x-12,18,26,3)
      }
    } else {
      for (let j=0;j<5;j++) {
        const x=8+50*j
        fill('#6e6b63',x,15,42,106)
        fill(j===2?'#393b41':'#b3a99e',x+4,19,35,98)
        fill('#70665b',x+21,19,1,98)
        fill('#ffedb6',x+12,10,18,3)
      }
    }
    const fixtures = kind===1 ? 2 : 4
    for (let j=0;j<fixtures;j++) {
      const x=(j+.5)*(256/fixtures)
      const warm = kind===1 || kind===3
      lamp(x,12,warm?68:43,warm?'#ffeebb':'#fcfaff')
      fill(warm?'#fff3c2':'#fffeff',x-16,9,32,4)
    }
  }
  function front(kind,i) {
    if (kind===0) {
      for (let j=0;j<3;j++) desk(2+random()*16+84*j,86+7*random())
      if (i%2) fern(85,121,1.42)
    } else if (kind===1) {
      const x = 24+30*i
      fill('#513e32',x,89,96,24)
      fill('#725b4a',x+3,76,89,27)
      fill('#998172',x+8,77,35,19)
      fill('#826456',x+51,77,35,19)
      fill('#453830',x-4,91,11,25)
      fill('#453830',x+86,91,11,25)
      const lampX = x>80?36:204
      fill('#38302c',lampX,47,3,76)
      fill('#ecd29a',lampX-13,40,28,23)
      lamp(lampX,58,23,'#fffde6')
    } else if (kind===2) {
      fill('#524039',0,86,256,32)
      fill('#c2a275',0,84,256,5)
      for (let j=0;j<6;j++) {
        const x = 14+j*46
        fill('#846f51',x,69,16,15)
        fill('#3f403f',x+7,64,11,20)
        fill('#ffdda6',x,96,31,3)
      }
    } else {
      fern(22,121,1.87)
      fern(228,121,1.72)
      fill('#594432',66,75,126,46)
      fill('#9b815d',63,72,132,6)
      fill('#f9cd8b',66,79,126,3)
      fill('#2c2f35',148,54,26,18)
    }
  }
  for (let kind=0; kind<4; kind++) for (let i=0; i<4; i++) {
    c.save()
    c.translate(256*i,128*kind)
    back(kind,i)
    c.translate(0,512)
    c.beginPath()
    c.rect(0,0,256,128)
    c.clip()
    front(kind,i)
    c.restore()
  }
  const map = new CanvasTexture(canvas)
  map.name = 'Victoria Harbour • room interiors'
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 2
  return releaseImageOnUpload(map)
}

// A view ray in a room's local coordinate system meets its side, ceiling,
// floor or back plane. The furniture plane and blinds move at different rates.
export const roomShader = /* glsl */`
uniform sampler2D rooms;

vec2 roomUV(vec2 point,vec2 tile) {
  vec2 st = clamp(point,.0,1.)*.96+.02;
  return vec2((tile.x+1.-st.x)*.25,1.-(tile.y+st.y)*.125);
}

vec3 insideRoom(vec2 p,vec2 tile,vec3 ray,vec3 lamp,float stock,float activity,float lod) {
  vec3 origin = vec3(p,0.);
  vec3 travel = (.5-sign(ray)*(origin-.5)) / max(abs(ray),vec3(.00001));
  float reach = min(travel.z,min(travel.x,travel.y));
  vec3 pt = clamp(origin+ray*reach,0.,1.);
  float wall = min(min(pt.x,1.-pt.x),min(pt.y,1.-pt.y));
  vec3 paint = vec3(.19,.17,.16);
  float intensity = .0;
  // Flat plaster, perimeter lighting and suspended office fixtures.
  if (reach >= travel.z-.0001) {
    paint = textureLod(rooms,roomUV(pt.xy,tile),lod).rgb;
    intensity = smoothstep(.66,.99,paint.r);
  } else if (reach >= travel.y-.0001) {
    if(pt.y>.5) {
      paint = vec3(.097,.083,.077)*(.57+.43*pt.z);
    } else {
      vec2 panel = abs(fract(pt.xz*vec2(4.,3.))-.5);
      vec2 edge = max(fwidth(pt.xz)*2.,vec2(.012));
      float lampX = 1.-smoothstep(.26-edge.x,.26+edge.x,panel.x);
      float lampZ = 1.-smoothstep(.065-edge.y,.065+edge.y,panel.y);
      intensity = lampX*lampZ;
      paint = vec3(.24+.63*intensity);
    }
  } else {
    paint *= .67+.53*pt.z;
    float trim = step(.91,pt.y)+1.-step(.08,pt.y);
    paint *= 1.-.66*trim;
  }
  // Avoid texture bleeding at grazing incidence when the ray reaches
  // a wall before it could meet the foreground furniture.
  vec2 chair = p+.42*ray.xy/max(ray.z,.00001);
  vec4 obj = textureLod(rooms,roomUV(chair,tile+vec2(0.,4.)),lod);
  float solid = obj.a*smoothstep(.415,.435,reach*ray.z);
  float occlusion = .62+.38*smoothstep(0.,.19,wall);
  paint *= occlusion;
  paint = mix(paint,obj.rgb,solid);
  intensity = mix(intensity,smoothstep(.66,.98,obj.r),solid);
  return paint*stock + lamp*activity*(paint*1.28+intensity*2.6);
}
`

export const occupancyShader = /* glsl */`
// The occupants of an office share a floor and a colour temperature, while
// the lamps and curtains in individual flats can be entirely independent.
vec3 roomLight(vec2 uv,vec2 pitch,vec3 gaze,float seed,float variation,
               bool apartment,bool lobby,bool shop,float detail,float range) {
  float span = apartment || shop ? 1. : lobby ? 2. : 4.;
  vec2 grid = vec2(uv.x/span,uv.y);
  vec2 section = floor(grid);
  float zone = floor(section.y*.33)+floor(seed*321.);
  float suite = hash21(vec2(section.x,zone));
  float floorId = section.y + floor(seed*843.);
  float unit = hash21(vec2(section.x,floorId));
  float office = hash21(vec2(floorId,seed));
  float schedule = apartment ? unit : .55*office+.45*unit;
  float threshold = apartment ? .695 : .53;
  float occupied = smoothstep(threshold-.065,threshold+.10,schedule);
  if (lobby || shop) occupied = max(occupied,.49+unit*.4);
  float brightness = .55+.68*fract(33.47*unit);
  float flatTemp = fract(unit * 41.73 + variation * .37);
  float tvGlow = apartment ? step(.90, flatTemp) : 0.;
  if (apartment) brightness = mix(.38 + .94 * fract(33.47 * unit), .32 + .28 * variation, tvGlow);
  float dark = smoothstep(.57,1.,climate.y);
  float activity = occupied*brightness*(.024+climate.x*.12+climate.y*.24+dark*.42);
  vec3 lamp = mix(vec3(1.,.47,.17),vec3(.68,.85,1.),smoothstep(.22,.71,suite));
  if (apartment) {
    if (flatTemp < .36) lamp = mix(vec3(.78,.90,1.),vec3(.94,.97,1.),flatTemp/.36);
    else if (flatTemp < .76) lamp = mix(vec3(1.,.64,.30),vec3(1.,.50,.20),(flatTemp-.36)/.40);
    else if (flatTemp < .90) lamp = vec3(.98,.87,.70);
    else lamp = vec3(.36,.64,.98);
  }
  if (shop || lobby) lamp=mix(lamp,vec3(1.,.68,.39),.41);
  float stock = (.068+.131*unit)*(1.-climate.y*.92);
  float background = .006+.019*climate.x+.11*climate.y;
  vec3 color = lamp*mix(background,activity,detail)*(.39+.61*variation);
  color += vec3(.31,.34,.36)*stock;
  // Cull room geometry once the complete pane occupies only a few pixels.
  float extent = detailLevel>1.5 ? 60. : 27.;
  float lod = clamp(log2(max(.012,fwidth(uv.y))*127.),.0,4.9);
  if (detailLevel>.5 && range<extent && detail>.06) {
    vec2 p = fract(grid);
    float kind = shop ? 2. : lobby ? 3. : apartment ? 1. : 0.;
    vec2 tile = vec2(floor(fract(unit*19.)*4.),kind);
    vec3 ray = vec3(-gaze.x/(pitch.x*span),gaze.y/pitch.y,gaze.z/(pitch.y*1.63));
    vec3 room = insideRoom(p,tile,ray,lamp,stock,activity,lod);
    color = mix(color,room,(1.-smoothstep(extent*.42,extent,range))*smoothstep(.06,.41,detail));
  }
  if (!shop && !lobby) {
    vec2 blind = fract(uv)+vec2(-gaze.x,gaze.y)*.05/max(.15,gaze.z);
    float panel = smoothstep(.47,.72,variation);
    float screen = (1.-smoothstep(.38,.41,blind.y+.53*(unit-.6)))*panel;
    float rib = cos(blind.y*105.)*(1.-smoothstep(.013,.08,fwidth(uv.y)));
    vec3 linen = vec3(1.,.93,.82)*stock*(.71+.15*rib);
    float transmission = .47;
    if (apartment) {
      float closed = smoothstep(.41,.81,unit);
      float open = abs(blind.x-.48-.13*(variation-.5));
      float edge = mix(.21+.09*variation,-.022,closed);
      float curtain = smoothstep(edge,edge+.03,open);
      screen = max(screen,curtain*smoothstep(.23,.51,unit));
      float cloth = 1.-smoothstep(.022,.091,fwidth(uv.x));
      float folds = .77+.18*cos(blind.x*69.)*cloth;
      vec3 dye = mix(vec3(.34,.50,.58),vec3(.96,.89,.76),fract(variation*2.31+unit*.47));
      float lampDistance = distance(blind,vec2(.27+.41*variation,.39));
      transmission = folds*(.89-.67*smoothstep(.0,.74,lampDistance));
      linen = dye*folds*stock*(.58+1.78*fract(unit*16.31));
    }
    color = mix(color,linen+activity*lamp*transmission,screen*detail);
  }
  return color;
}
`
