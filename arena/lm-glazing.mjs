import { landmarks } from './landmarks.mjs'

// The light probe is generated from the same survey as the physical buildings.
// Each wall receives a separate eye ray. A lookup along that ray selects the
// reflected storey of each neighbour before compositing from far to near.
export const glazing = /* glsl */`
uniform sampler2D lmSky;
uniform sampler2D lmNeighbours;
uniform sampler2D lmTenants;
uniform bool lmHasSky;

vec3 lmReflect(vec3 ray, float skyAmount, float rain, float dusk, float dark) {
  float azimuth = atan(ray.z,ray.x)*.159154943+.5;
  float y = clamp(ray.y,0.,.995);
  vec3 sky = mix(vec3(.6,.75,.89),vec3(.09,.34,.68),smoothstep(.0,.65,y));
  if (lmHasSky) {
    vec2 sampleAt = vec2(fract(azimuth+.308),.545+asin(y)*.30);
    sky = texture2D(lmSky,sampleAt).rgb;
  }
  float lum = sky.g;
  vec3 sunset = mix(vec3(.94,.34,.12),vec3(.145,.12,.3),smoothstep(.01,.46,y));
  sky = mix(sky*vec3(1.,1.14,1.22), sunset*(.27+lum), dusk);
  sky = mix(sky,vec3(.032,.069,.143)*(.19+lum),dark);
  sky = mix(sky,vec3(.135,.2,.26)*(.22+lum),rain*.94);
  vec3 water = mix(vec3(.038,.098,.121),vec3(.009,.021,.045),dark);
  vec3 image = mix(water, sky, smoothstep(-.26,.023,ray.y));
  float gradient = ray.y/max(.05,length(ray.xz));
  float spread = min(1.,length(cameraPosition-vLmWorld)*.0045);
  if (lmQuality>.5 && spread<1. && vLmPanel.w>=0.) {
    for (int i=2; i>=0; --i) {
      float row = (floor(vLmPanel.w+.5)*3.+float(i)+.5)/${landmarks.length*3}.;
      vec4 hit = texture2D(lmNeighbours,vec2(azimuth,row));
      float distanceXZ = 510.*hit.g;
      float height = vLmWorld.y+distanceXZ*gradient;
      float top = 127.5*hit.r;
      float cover = smoothstep(-.25,.35,top-height)*step(.004,hit.g);
      float fins = .5+.5*cos(hit.b*75.);
      float band = .5+.5*cos(height*7.5);
      float rim = smoothstep(.012,.09,min(hit.b,1.-hit.b));
      float shadow = mix(.62,1.,step(.47,hit.b));
      vec3 stone = mix(vec3(.043,.094,.13),vec3(.31,.34,.355), hit.a);
      vec3 city = stone*shadow*(.48+.25*rim+.13*fins+.14*band)*(1.-.72*dark-.19*dusk);
      city += vec3(.36,.26,.15)*dusk*band*fins*hit.a;
      float haze = .00094*distanceXZ+.08+.14*spread;
      image = mix(image,mix(water*.64,city,smoothstep(-1.,3.,height)),cover*(1.-haze)*(1.-smoothstep(.69,1.,spread)));
    }
  }
  return image*skyAmount;
}

// Trace an interior box, then a nearer plane of desks, screens and vegetation.
// Columns of four adjacent panes belong to one office. Both surfaces share
// the same perspective through every panel as the pilot passes the building.
vec3 lmRoom(vec2 g, vec3 eye, float seed, float powered, vec2 footprint) {
  vec2 entry = fract(g*vec2(.25,1.));
  vec3 dir = vec3(-eye.xy*vec2(.75,1.18),max(.055,eye.z));
  vec2 limits = mix(entry,1.-entry,step(vec2(0.),dir.xy))/max(vec2(.0001),abs(dir.xy));
  float t = min(min(limits.x,limits.y),1./dir.z);
  vec3 hit = vec3(entry,0.)+dir*t;
  vec2 tile = vec2(floor(fract(seed*4.)*4.),floor(seed*4.))*.25;
  vec2 uv = mix(hit.xy, hit.zy, step(limits.x,t));
  vec3 wall = texture2D(lmTenants,tile+vec2(.009,.006)+uv*vec2(.232,.111)).rgb;
  wall *= .73+.27*hit.z;
  if (limits.y<=t) {
    vec2 cell = abs(fract(hit.xz*vec2(5.,4.))-.5);
    float strip = 1.-smoothstep(.24,.31, max(cell.x,cell.y*2.));
    float joints = smoothstep(.43,.5,max(cell.x,cell.y));
    vec3 tiles = vec3(.82-.26*joints)+strip*(.7+powered*3.)*vec3(.91,.98,1.);
    vec3 carpet = vec3(.12,.14,.16)*(.88+.12*joints);
    wall = mix(carpet,tiles,step(.5,hit.y));
  }
  float deskT = (.25+.18*seed)/dir.z;
  vec2 furniture = clamp(entry+dir.xy*deskT,vec2(0.),vec2(1.));
  vec4 desk = texture2D(lmTenants,tile+vec2(.009,.131)+furniture*vec2(.232,.111));
  wall = mix(wall,desk.rgb,desk.a*step(deskT,t));
  float shadow = smoothstep(0.,.18,min(entry.x,1.-entry.x));
  float shade = .37+.63*shadow;
  vec2 blinds = g+dir.xy*.019;
  float bottom = seed<.65 ? 1. : 1.-.88*fract(seed*49.);
  float veil = smoothstep(bottom-footprint.y,bottom+footprint.y,fract(blinds.y));
  float slat = .64+.22*cos(blinds.y*113.)*(1.-smoothstep(.015,.062,footprint.y));
  return mix(wall,vec3(slat),veil*.93)*shade;
}

void lmGlass(inout vec3 paint, inout vec3 emission, inout vec3 n,
             inout float roughness, inout float metalness,
             vec3 axis, vec3 up, float condition, vec4 marks) {
  float dark = smoothstep(.72,1.,lmWeather.x);
  float dusk = smoothstep(.065,.71,lmWeather.x);
  float cloud = lmWeather.w;
  float wet = lmWeather.y;
  float site = floor(vLmPanel.w+.5);
  bool foyer = condition==7.;
  bool silver = site==${landmarks.findIndex(l=>l.key==='ifc')}.;
  bool golden = site==${landmarks.findIndex(l=>l.key==='plaza')}.;
  bool hotel = site==${landmarks.findIndex(l=>l.key==='icc')}.;
  vec2 moduleSize = foyer ? vec2(.37,1.46) :
    silver ? vec2(.294,.886) : hotel ? vec2(.315,.815) : vec2(.322,.825);
  vec2 g = vLmPanel.xy/moduleSize+vec2(.50,0.);
  vec2 f = max(fwidth(g)*.51,vec2(.001));
  vec2 id = floor(g);
  vec2 panel = fract(g)-.5;
  vec2 dist = .5-abs(panel);
  float detail = 1.-smoothstep(.14,.72,max(f.x,f.y));
  float closeUp = (1.-smoothstep(.042,.18,max(f.x,f.y)))*step(1.5,lmQuality);
  float seed = lmHash(id+site);
  float room = lmHash(vec2(floor(id.x*.25),id.y+site*27.));
  float floorSeed = lmHash(vec2(site+2.,id.y));
  float power = step(.52,.63*room+.29*floorSeed+.08*seed);
  vec3 view = normalize(cameraPosition-vLmWorld);
  vec3 eye = vec3(dot(axis,view),dot(up,view),clamp(dot(n,view),0.,1.));

  // Gaskets and receding slab edges surround each pressed glass unit.
  float post = lmLine(dist.x,silver?.029:.022,f.x);
  float rail = lmLine(dist.y,.015,f.y);
  float frame = max(post,rail);
  float sill = lmLine(dist.y,foyer?.042:.113,f.y);
  float darkSeal = max(lmLine(dist.x,.056,f.x),lmLine(dist.y,.034,f.y));
  float clear = (1.-sill)*(1.-darkSeal);
  vec2 bow = panel*vec2(.014,.009)*(.47+seed)+vec2(seed-.5,room-.5)*.009;
  vec2 edge = sign(panel)*max(vec2(0.),vec2(.096,.037)-dist)*.35;
  vec2 flecks = (marks.ba-.5)*.003*wet;
  if (closeUp>.02 && lmRain.y>.05) {
    vec2 trail = vLmPanel.xy*vec2(.85,.23)+vec2(.0,lmRain.x*.125);
    vec4 drops = texture2D(lmGrain,trail);
    float sheet = smoothstep(.52,.71,drops.g)*smoothstep(.30,.79,drops.r);
    flecks += (drops.ba-.5)*vec2(.061,.024)*lmRain.y*sheet*closeUp;
    emission += vec3(.026,.033,.04)*sheet*lmRain.y*closeUp;
  }
  vec2 slope = (bow+edge+flecks)*detail;
  n = normalize(n+axis*slope.x+up*slope.y);
  float grazing = pow(1.-eye.z,4.);
  float exposure = (.235+.52*grazing+.038*wet)*(.92+.17*seed*detail);
  vec3 reflection = lmReflect(reflect(-view,n),exposure,cloud,dusk,dark);

  vec3 warmth = mix(vec3(1.,.72,.46),vec3(.71,.87,1.),smoothstep(.31,.64,fract(floorSeed+room*.35)));
  float occupied = (.09+.91*dusk+.14*cloud)*power;
  vec3 ambient = vec3(.045,.056,.068)*(1.-.87*dark);
  vec3 interior = vec3(.36+.15*seed);
  if (closeUp>.001) interior = mix(interior,lmRoom(g,eye,room,occupied,f),closeUp);
  vec3 lighting = warmth*occupied*(.54+.29*floorSeed)+ambient;
  vec3 windows = interior*lighting*(1.-.74*grazing);
  windows = mix(ambient*.38+vec3(.087,.071,.056)*dusk,windows,detail);
  vec3 tint = mix(vec3(.55,.81,.98),vec3(.79,.87,.91),smoothstep(.04,.42,paint.r));
  if (golden) tint = mix(vec3(.68,.83,.90),vec3(1.2,.93,.56),step(paint.b,paint.r));
  vec3 pearl = golden ? vec3(.225,.19,.14) : vec3(.26,.3,.347);
  float glassShade = paint.r;
  vec3 foil = mix(vec3(.012,.022,.034),pearl,silver ? .22 : .065);
  vec3 base = mix(foil,paint*.061,clear);
  paint = mix(base*(1.-.45*darkSeal),pearl,frame);
  roughness = mix(.118+.04*marks.r-.04*wet,.36,frame);
  metalness = mix(.16,.65,frame);
  float mirror = (1.-frame)*(1.-.54*darkSeal)*(1.-.48*sill);
  float balance = 1.;
  if (silver) {
    float upper = 1.-smoothstep(.5,5.,abs(g.y-79.5));
    float lower = 1.-smoothstep(.25,5.,abs(g.y-67.5));
    emission += (upper+.62*lower)*dusk*(1.6*frame+.014)*vec3(.65,.82,1.);
    balance = mix(.67,1.,smoothstep(.012,.086,glassShade));
  }
  if (hotel) tint *= vec3(.57,.73,.86);
  if (golden) {
    float champagne = step(.91,tint.r);
    float wash = (.37+.45*room+.22*floorSeed)*(.77+.23*cos(g.x*.20));
    emission += dusk*champagne*vec3(.21,.111,.032)*wash*(.47+.53*clear);
  }
  emission += balance*(reflection*tint*mirror + clear*windows);

}
`
