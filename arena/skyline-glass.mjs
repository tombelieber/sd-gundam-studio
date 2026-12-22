import { rangeMaterials, rangeFog } from './skyline-distance.mjs'
import { dayGlass, dayFins } from './day-glass.mjs'
import { nightGlass } from './nightfall.mjs'
import { districtGlass, districtVertex, localGlass } from './skyline-reflections.mjs'
import { detailShader } from './skyline-panes.mjs'
import { cityLighting } from './skyline-lighting.mjs'
import { roomShader, occupancyShader } from './skyline-rooms.mjs'
import { finishShader } from './skyline-materials.mjs'
import { tenancy } from './skyline-tenancy.mjs'
import { structureStyle } from './skyline-structure-style.mjs'

// Surface coordinates remain in world units. Facade modules therefore retain
// their scale from a Kowloon walk-up to a Central office tower.
export const vertexShader = /* glsl */`
attribute vec4 wall;
attribute vec3 finish;
varying float vDistrict;
varying vec4 vWall;
varying vec3 vFinish, vFace, vPoint;
#include <fog_pars_vertex>
void main() {
  vPoint = position;
  vWall = wall;
  vFinish = finish;
  vFace = normal;
  ${districtVertex}
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`

export const fragmentShader = /* glsl */`
#include <common>
#include <fog_pars_fragment>
varying vec4 vWall;
varying vec3 vFinish, vFace, vPoint;
uniform vec3 sun;
uniform vec4 climate; // cloud, dusk, lightning, wetness
uniform sampler2D sky;
uniform bool useSky;
uniform float detailLevel, drift, programmeTime;

float hash21(vec2 p) {
  vec3 p3 = fract(p.xyx * vec3(.1031,.1030,.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float line(float ud, float halfWidth, float footprint) {
  return 1. - smoothstep(halfWidth-footprint,halfWidth+footprint,ud);
}

${cityLighting}
${districtGlass}
${localGlass}
${tenancy}
${finishShader}
${detailShader}
${roomShader}
${occupancyShader}
${nightGlass}
${dayGlass}
${dayFins}

vec3 reflectedSky(vec3 ray,float range) {
  float azimuth = atan(ray.z,ray.x)*RECIPROCAL_PI2+.5;
  float y = clamp(ray.y,0.,.995);
  vec3 clouds = mix(vec3(.66,.81,.89),vec3(.11,.36,.65),smoothstep(.02,.62,y));
  if (useSky) {
    vec2 uv = vec2(fract(azimuth+.308+drift),.544+asin(y)*.30);
    clouds = texture2D(sky,uv).rgb;
  }
  float daylight = 1.-smoothstep(.28,.81,climate.y);
  vec3 image = clouds;
  if (daylight<1.) {
    vec3 sunset = mix(vec3(1.23,.39,.14),vec3(.168,.15,.33),smoothstep(.01,.43,y));
    image = mix(clouds*1.31,sunset*(.27+clouds.g),smoothstep(.06,.70,climate.y));
    image = mix(image,vec3(.041,.08,.16)*(.36+clouds.g),blueHour());
    image = mix(image,vec3(.13,.174,.235)*(.27+clouds.g),climate.x*.97);
    image = mix(vec3(.065,.106,.14)*(1.-climate.y*.81),image,smoothstep(-.26,.018,ray.y));
  }
  if (daylight>.0) {
    vec3 exterior = surfaceBounce(ray,daylightProbe(clouds,ray,sun),sun);
    image = mix(image,exterior,daylight);
  }
  if (detailLevel > .5 || daylight>.0) image = reflectedCity(ray,image,azimuth,climate.y,0.);
  return nearbyReflection(ray,image,range);
}

${structureStyle}

vec3 facade(vec3 light,float beam,float seed,float range) {
  float style = vFinish.x;
  bool tower = style < 1.5;
  bool apartment = style > 1.5 && style < 2.5;
  bool podium = style > 4.5;
  bool lobby = vPoint.y<1.04 && vPoint.y>=-1.1;
  bool shop = lobby && (podium || apartment || seed>.57);
  vec2 cell = tower ? vec2(.28+.19*seed,.78) :
              apartment ? vec2(.62+.24*seed,.61) :
              podium ? vec2(1.36,1.) : vec2(.53+.21*seed,.71);
  vec2 n = max(vec2(1.),floor(vWall.zw/cell+.5));
  vec2 pitch = vWall.zw/n;
  vec2 uv = vWall.xy/pitch;
  if (lobby) {
    pitch = vec2(vWall.z/max(1.,floor(vWall.z/1.24+.5)),1.02);
    uv = vec2(vWall.x/pitch.x,(1.04-vPoint.y)/pitch.y);
  }
  vec2 foot = max(fwidth(uv)*.53,vec2(.002));
  float detail = 1.-smoothstep(.28,.89,max(foot.x,foot.y));
  vec2 index = floor(uv);
  vec2 p = fract(uv);
  vec2 edge = .5-abs(p-.5);
  float variation = hash21(index+floor(seed*111.));
  float horizontal = vWall.x;
  float border = min(horizontal,vWall.z-horizontal);
  float depth = vWall.y;
  float hue = fract(seed*75.7);
  float banding = fract(seed*29.32);
  bool horizontalTrim = style>2.5 && style<3.5;
  float sill = lobby ? .042 : tower ? .035+.071*banding : apartment ? .141 : podium ? .134 : .1+.061*banding;
  float trim = lobby ? .041 : tower ? .018+.03*hue : apartment ? .09+.044*seed : podium ? .035 : .057+.064*hue;
  if (!lobby && style>.5 && style<1.5) sill+=.057;
  if (!lobby && horizontalTrim) sill+=.051;
  float occupancy = (tower || podium || lobby) ? 0. :
    (1.-smoothstep(54.,93.,range))*(1.-smoothstep(.068,.24,max(foot.x,foot.y)));
  vec3 resident = vec3(0.);
  if (occupancy>.0) {
    resident=tenantKey(index,seed,apartment,variation);
    float fit=(resident.x-.5)*occupancy;
    trim*=1.+(apartment?.8:.48)*fit;
    sill*=1.+(apartment?.45:.24)*fit;
  }
  float frame = max(line(edge.x,trim,foot.x),line(edge.y,sill,foot.y));
  float glass = mix((1.-trim*2.)*(1.-sill*2.),1.-frame,detail);
  // Projecting panels and narrower vertical piers break up long elevations.
  float bays = tower ? 4.+floor(banding*4.) : 2.+floor(banding*2.);
  float split = abs(fract((uv.x+floor(seed*4.))/bays+.5)-.5);
  float pilaster = line(split,(tower?.068:.141)/bays,foot.x/bays);
  float rib = pilaster*(1.-smoothstep(.22,.88,foot.x/bays));
  if (horizontalTrim) rib *= .44;
  glass *= 1.-rib;
  float core = serviceCore(p,pitch.x,seed,detail,tower,lobby);
  glass *= 1.-core;
  vec3 stone = limestone(seed,apartment);
  vec3 panel = stone;
  vec3 frameMetal = mix(vec3(.077,.086,.101),vec3(.53,.51,.46),fract(seed*17.37));
  if (tower || lobby) {
    stone = frameMetal*(.55+.4*seed);
    if (!lobby && style<.5) stone *= vec3(.65,.76,.88);
    if (banding>.75 && !lobby) stone*=.28;
  } else if (apartment) {
    vec3 tiles = mix(vec3(.55,.64,.65),vec3(.68,.57,.49),hue);
    float bay = floor(uv.x/2.);
    stone *= .76+.27*fract(bay*.61);
    stone = mix(stone,tiles,step(.62,hue)*rib*.83);
    stone *= 1.-.42*grout(vWall.xy,vec2(.054,.023));
  } else {
    stone *= 1.-.46*grout(vWall.xy,vec2(.42,.148));
  }
  if (tower) panel=mix(vec3(.052,.065,.079),frameMetal,.49);
  stone = mix(stone,panel,core*.82);
  stone = masonry(stone,vWall.xy,seed,edge,range);
  // Expansion joints line up by storey. The service shaft rhythm remains
  // visible beyond the range of the physical service pipes.
  float joint = line(edge.y,.031,foot.y);
  stone *= 1.-.46*core*joint*detail;
  vec2 tangent = vec2(-vFace.z,vFace.x);
  vec3 view = normalize(cameraPosition-vPoint);
  float nv = clamp(dot(view,vFace),0.,1.);
  vec3 gaze = vec3(dot(view.xz,tangent),view.y,nv);
  float receiving = smoothstep(-.09,.5,dot(vFace,sun));
  // Cast the slab edge and mullion shadows onto the recessed pane below.
  float vertical = smoothstep(sill-.011,sill+.054+.052*receiving,p.y);
  float flank = dot(sun.xz,tangent)>.0 ? 1.-p.x : p.x;
  float reveal = smoothstep(trim-.009,trim+.038,flank)*vertical;
  float bevel = silver(edge,vec2(trim,sill),foot)*detail*(1.-core)*(tower?1.:.41);
  float underside = max(0.,line(abs(p.y-sill-.013),.016,foot.y));
  stone *= 1.-.54*underside*detail;
  stone *= .81+.22*reveal*detail+.18*(1.-detail);
  stone *= 1.-.32*line(edge.y,.017,foot.y)*detail;
  // Raised, brushed metallic trims and the darker pressure seal.
  vec3 facing = stone*light+frameMetal*bevel*light*1.13;
  facing += vec3(.030,.045,.052)*bevel*(1.-.66*climate.y);
  if (occupancy>.0) {
    facing=spandrel(facing,p,vec2(trim,sill),foot,resident,core,occupancy);
    // Staircase slots retain the shared core glazing on every level.
    occupancy*=1.-smoothstep(.0,.16,core);
  }
  float corner = line(border,tower?.031:.053,max(.006,fwidth(horizontal)*.42));
  glass *= 1.-corner;
  facing *= 1.+.22*corner;
  float windowDetail = (1.-smoothstep(.055,.27,max(foot.x,foot.y)))*detail;
  float inset = lobby ? .078 : apartment ? .042 : tower ? .009 : .028;
  vec2 at = p+vec2(-gaze.x,gaze.y)*inset*windowDetail/(pitch*max(.105,nv));
  // Each laminated pane has a shallow bow and a tiny tilt. Keep the bend
  // continuous within the panel so reflected neighbours move with the eye.
  vec2 bow=(p-.5)*(.011+.011*variation);
  bow+=vec2(variation-.5,fract(variation*12.4)-.5)*.012;
  if (apartment && !lobby) {
    // Projecting transoms pick up the sky at a different elevation from
    // the fixed lower casement. Individual homes open different vents.
    float vent = 1.-smoothstep(.33-foot.y,.35+foot.y,at.y);
    float open = smoothstep(.69,.81,fract(variation*14.12));
    bow.y -= vent*open*windowDetail*(.102+.11*variation);
  }
  if (climate.x>.47 && range<28. && detailLevel>.5) {
    // Small wet patches on laminated glass alter the reflected direction.
    vec2 film = vWall.xy*vec2(.26,.053)+seed;
    vec3 drops = texture2D(patina,film-vec2(.0,drift*28.)).rgb;
    float water = smoothstep(.47,.95,climate.x)*(1.-smoothstep(9.,28.,range));
    bow += (drops.rb-.5)*smoothstep(.43,.72,drops.g)*water*.045;
  }
  vec3 normal = normalize(vFace+vec3(tangent.x*bow.x,-bow.y,tangent.y*bow.x)*detail);
  vec3 ray = reflect(-view,normal);
  vec3 exterior = reflectedSky(ray,range);
  vec3 reflection = exterior;
  float fresnel = pow(1.-nv,5.);
  vec3 tint = paneTint(seed,hue);
  float coat = apartment ? .14 : lobby ? .201 : tower ? .38+.28*banding : .38;
  float specular = mix(coat,.96,fresnel);
  float shadow = mix(.47,1.03,smoothstep(-.33,.58,dot(vFace,sun)));
  reflection *= mix(tint,vec3(.94),fresnel)*shadow;
  reflection *= .51+.49*smoothstep(-1.,25.,vPoint.y);
  reflection *= .75+.25*beam;
  float sunHit = max(0.,dot(ray,sun));
  vec3 sunGlow = mix(vec3(1.,.89,.67),vec3(1.,.4,.15),climate.y);
  reflection += sunGlow*(.69*pow(sunHit,86.)+16.*pow(sunHit,1321.))*beam;
  vec2 surface = index+clamp(at,.001,.999);
  float dusk = smoothstep(.42,.92,climate.y);
  float stormLit = smoothstep(.55,.98,climate.x)*(1.-dusk);
  float shift = lobby ? 0. : dusk*smoothstep(28.,70.,range);
  float stormShift = lobby ? 0. : stormLit*smoothstep(24.,65.,range);
  float daylight = 1.-smoothstep(.28,.81,climate.y);
  float distantRoom = lobby ? 0. : daylight*(detailLevel<.5 ? 1. : smoothstep(32.,71.,range));
  vec3 room = shift>=1. ? vec3(.0) : vec3(.051+.024*climate.x)*(.82+.36*variation);
  if (shift<1. && distantRoom<1.) {
    vec3 inside = roomLight(surface,pitch,gaze,seed,variation,apartment,lobby,shop,detail,range);
    room = mix(inside,room,distantRoom);
  }
  if (dusk>0. || stormLit>0.) {
    if (dusk>0.) reflection += dusk*nfSkyline(ray,vPoint.y,seed)*(.78+.36*fresnel);
    if (shift>0. || stormShift>0.) {
      vec3 occupied = nfTenants(surface,foot,seed,programmeTime,apartment?1.:0.,variation);
      float intensity = (apartment?.63:tower?.93:.67)*(.57+.75*hue);
      float roomWeight = max(shift, stormShift*.78);
      float roomGain = mix(.84, 1., clamp(shift/max(.001,roomWeight), 0., 1.));
      room = mix(room,occupied*intensity*roomGain,roomWeight);
    }
  }
  vec3 windowColor = mix(room,reflection,specular);
  if (daylight>0. && !lobby && !apartment) {
    vec3 coating = mix(vec3(.78,.84,.88),tint,.79);
    vec3 vision = sunGlass(exterior,room,coating,surface,foot,ray,nv,
                        max(.0,dot(vFace,sun)),seed,variation,beam,climate.w);
    float amount = daylight*(tower?.87:.51)*(1.-.52*stormLit);
    windowColor = mix(windowColor,vision,amount);
    float distant = smoothstep(.10,.62,max(foot.x,foot.y));
    if (tower) {
      facing = mix(facing,windowColor*.86,(.28+.42*distant)*amount*(1.-core));
    }
  }
  windowColor *= .93+detail*((variation-.5)*.32-(1.-reveal)*.52);
  if (lobby || apartment) windowColor *= mix(.76,1.,climate.y);
  windowColor += vec3(.004,.008,.013)*(1.-climate.y*.87);
  if (windowDetail>.0) {
    vec2 hardware = vec2(.057+.34*seed,banding);
    if (apartment && !lobby) {
      // Replacement frames range from older painted steel to aluminium.
      hardware.x = mix(.056,.69,smoothstep(.13,.81,variation));
      hardware.y = mix(.22,.94,fract(variation*7.4));
    }
    if (occupancy>.0) {
      windowColor=casement(windowColor,light,at,vec2(trim,sill),foot,
                           resident,occupancy,apartment);
      hardware.x=mix(hardware.x,.075+.30*step(.47,resident.y),occupancy*.75);
    }
    windowColor=sash(windowColor,stone*light,light,hardware,at,edge,foot,
                     vec2(trim,sill),pitch,windowDetail,tower,apartment,lobby,resident,occupancy);
  }
  float cap = 1.-smoothstep(.085,.17,depth);
  float vents = 0.;
  if (!lobby && !apartment && vWall.w>13.) {
    float level = 9.+floor(7.*seed);
    float belt = abs(fract(uv.y/level+.5)-.5);
    vents = line(belt,.37/level,foot.y/level);
    vents = max(vents,smoothstep(.15,.21,depth)*(1.-smoothstep(.77,.87,depth)));
  }
  if (podium && !lobby && hue>.68) {
    // Mechanical podiums have horizontal ventilation banks separated by
    // concrete beams, service windows and occasional closed panels.
    float bay = hash21(vec2(floor(uv.x*.5),index.y+floor(seed*841.)));
    float grille = line(abs(p.y-.64),.13+.1*bay,foot.y);
    float opening = line(abs(p.x-.5),.423,foot.x);
    float panel = mix(grille,line(abs(p.y-.5),.34,foot.y),step(.91,bay));
    vents = max(vents,opening*panel*(1.-.93*core));
  }
  if (shop && variation>.86) vents=1.;
  float fin = .5+.5*cos(depth*111.)*(1.-smoothstep(.014,.056,fwidth(depth)));
  vec3 slat = (vec3(.059,.069,.076)+.25*frameMetal*fin)*light;
  float stripe = max(1.-glass,cap);
  vec3 face = mix(windowColor,facing,stripe);
  face = mix(face,slat,vents*(1.-.81*rib));
  if (daylight>.0 && detailLevel>.5 && tower && !lobby && vWall.z>1.25) {
    float flank = dot(sun.xz,tangent);
    vec3 sunshade = sunFins(face,facing,uv,foot,n,flank,seed,beam,receiving);
    face = mix(face,sunshade,daylight*(1.-core)*(1.-vents));
  }
  if (dusk>0.) {
    // Stacked concrete piers carry light from the pavement. The roofs
    // keep their actual heights and the vent banks remain dark.
    float rise = smoothstep(.13,.32,depth)*(1.-smoothstep(.29,2.7,depth));
    float footlight = 1.-smoothstep(.67,7.35,vPoint.y);
    vec3 metal = mix(vec3(.034,.061,.114),vec3(.074,.046,.021),hue);
    face += dusk*metal*(.16*stripe+.20*rib+(.09+.54*hue)*rise);
    face += dusk*vec3(.023,.010,.004)*footlight*(.54+.46*stripe);
  }
  vec3 trimColor = seed>.63 ? vec3(1.,.44,.19) : vec3(.35,.74,1.);
  float evening = .021+.72*climate.y+.08*climate.x+.26*smoothstep(.55,.98,climate.x);
  if (vWall.w>15. && vWall.z>3.8 && seed>.46 && !apartment && vFace.z<.13) {
    face = signature(face,seed,evening);
    float cornice = line(abs(depth-.12),.027,max(.011,.47*fwidth(depth)));
    face += trimColor*cornice*evening*.76;
  }
  if (tower && seed>.55) face+=trimColor*corner*evening*.57;
  if (lobby) {
    float soffit = line(abs(p.y-.095),.02,foot.y);
    face += vec3(1.,.68,.38)*soffit*(.15+evening)*.9;
    if (dusk>0.) {
      float tenant = hash21(vec2(floor(uv.x*.5),seed*67.7));
      float duty = .23+.66*smoothstep(.19,.72,tenant);
      vec3 colour = mix(vec3(.51,.85,1.34),vec3(1.,.81,.67),hue);
      face *= mix(vec3(1.),colour*(.69+.42*duty),dusk);
    }
    face *= 1.-.46*smoothstep(.83,.99,p.y);
  }
  return face;
}

${rangeMaterials}
void main() {
  float range = distance(cameraPosition,vPoint);
  float diffuse = max(0.,dot(vFace,sun));
  float visibility = smoothstep(-1.,.6,vPoint.y-vFinish.z);
  float sunny = directLight(visibility,range)*(1.-climate.x*.89);
  float night = blueHour();
  float day = 1.-climate.y*.76;
  sunny *= 1.-night;
  float skyReach = (.42+.58*smoothstep(-1.,25.,vPoint.y))*skyVisibility(range);
  vec3 ambient = mix(vec3(.203,.285,.375),vec3(.215,.301,.361),climate.x);
  ambient += vec3(.054,.064,.073)*night;
  vec3 key = mix(vec3(1.48,1.198,.83),vec3(2.36,1.09,.53),climate.y);
  vec3 light = (ambient*skyReach+diffuse*key*sunny)*day;
  light *= mix(vec3(1.),vec3(.42,.61,1.14),night);
  light += vec3(.38,.5,.83)*climate.z;
  vec3 glow = streetLight(range);
  light += glow;
  vec3 c;
  if (!gl_FrontFacing) {
    float floorF = fract(vPoint.y / .88);
    float slab = 1. - smoothstep(.0, .11, abs(floorF - .5));
    float bay = 1. - smoothstep(.0, .09, abs(fract((vPoint.x + vPoint.z) * .52) - .5));
    float grime = hash21(floor(vec2(vPoint.x + vPoint.z, vPoint.y) * 3.5));
    float soot = hash21(floor(vec2(vPoint.x * 1.3 - vPoint.z, vPoint.y * 1.7) * 1.4));
    float frame = max(slab, bay * .78);
    vec3 cavity = vec3(.018, .020, .024) * (.75 + .45 * soot);
    vec3 concrete = vec3(.048, .045, .042) * (.68 + .52 * grime);
    c = mix(cavity, concrete, frame) * (ambient * skyReach * 1.35 + vec3(.22, .23, .25));
  } else if (vFinish.x>26.5) c = stadiumSkin(light,range);
  else if (vFinish.x>10.5) c = nearStructure(light,1.-smoothstep(45.,130.,range),vFinish.y);
  else if (vFace.y>.5) c = roof(light,vFinish.y);
  else if (vFinish.x>5.5) c = equipment(light,1.-smoothstep(45.,130.,range),vFinish.y);
  else c = facade(light,sunny,vFinish.y,range);
  if (gl_FrontFacing && vFace.y>.5 && vFinish.x<5.5 && vPoint.z< -451.) {
    c = outerRoof(c,light,range);
  }
  c += glow*(gl_FrontFacing ? .055 : .012);
  gl_FragColor = vec4(max(c,vec3(.0)),1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  ${rangeFog}
}
`
