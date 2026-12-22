import { terminal } from './survey-terminal.mjs'
import { brickwork } from './survey-masonry.mjs'
import { DoubleSide, MeshLambertMaterial, Vector3, Vector4 } from 'three'
import { roomShader, occupancyShader } from './skyline-rooms.mjs'
import { districtGlass, localGlass } from './skyline-reflections.mjs'
import { cityLighting } from './skyline-lighting.mjs'
import { towerProfiles } from './survey-towers.mjs'
import { harbourLights } from './survey-harbour.mjs'
import { curtainOptics } from './survey-optics.mjs'
import { dayGlass, daySurvey } from './day-glass.mjs'
import { nightGlass } from './nightfall.mjs'
import { nightLandmarks } from './night-landmarks.mjs'
import { surveyPanels } from './survey-panels.mjs'
import { centralLights } from './survey-central.mjs'
import { harbourScreen } from './survey-screen.mjs'

// Original stonework and signs are carried by the photographs. Motion parallax,
// occupancy, glass reflections and sunlight come from the active environment.
const varying = /* glsl */`
  varying vec3 vPoint;
  varying vec3 vSurveyFace;
`

const inputs = /* glsl */`
  uniform sampler2D harbourSky;
  uniform bool sampleSky;
  uniform vec3 districtSun;
  uniform vec4 climate; // cloud, darkening, lightning, wetness
  uniform float detailLevel;
  uniform float drift;
  uniform float programmeTime;
  float hash21(vec2 p) {
    vec3 r = fract(p.xyx * vec3(.1031, .1030, .0973));
    r += dot(r, r.yzx + 33.33);
    return fract((r.x + r.y) * r.z);
  }
`
const light = /* glsl */`
  vec3 weathered(vec3 colour, vec3 albedo, vec3 n, float texels, vec3 footprint3) {
    if (!gl_FrontFacing) {
      float slabBand = smoothstep(.0, .08, abs(fract(vPoint.y / 1.2) - .5));
      float nightFade = 1. - smoothstep(.28, .81, climate.y) * .72;
      return vec3(.16, .155, .148) * (.72 + .28 * slabBand) * nightFade;
    }
    float wet = climate.w, night = climate.y, cloud = climate.x;
    float evening = smoothstep(.17,.7,night);
    float dark = smoothstep(.66,1.,night);
    float ao = vSurveyFace.x, seed = vSurveyFace.y, kind = vSurveyFace.z;
    vec3 view = normalize(vPoint-cameraPosition);
    float facing = max(.04,abs(dot(n,view)));
    float range = length(vPoint-cameraPosition);
    float height = max(vPoint.y+1.,0.);
    float wall = 1.-smoothstep(.05,.39,abs(n.y));
    float pavement = smoothstep(.54,.98,n.y);
    float brightness = dot(albedo,vec3(.2126,.7152,.0722));
    float fresnel = pow(1.-facing,3.);
    bool ifc = abs(kind-6.)<.1;
    bool bank = abs(kind-9.)<.1;
    bool icc = abs(kind-10.)<.1;
    bool atelier = abs(kind-11.)<.1;
    bool centre = abs(kind-13.)<.1;
    bool plaza = abs(kind-14.)<.1;
    bool hall = abs(kind-8.)<.1;
    bool admiralty = kind>18.5 && kind<21.5;
    bool hsbc = abs(kind-18.)<.1;
    bool hotelEast = abs(kind-3.)<.1 && abs(seed-8./255.)<.001
      && max(abs(vPoint.x-146.6),abs(vPoint.z-213.))<6.76 && vPoint.y>9.;
    bool jardine = jardineWindows(kind);
    bool exchange = abs(kind-16.)<.1;
    bool market = abs(kind-22.)<.1;
    bool feature = abs(kind-7.)<.1 || market || abs(kind-23.)<.1 || abs(kind-24.5)<.6;
    bool hotel = abs(kind-3.)<.1;
    bool tower = kind>4.5 && !feature && !hall;
    float lamp = evening*(.25+.75*dark);
    float architecture = tower ? .91 : .41;
    vec3 base = colour * ao * (.8+.12*ao);
    base += albedo*vec3(.09,.13,.18)*(.6+.4*ao)*(1.-.93*night);
    base *= 1.-wet*pavement*.11;
    float daylight = 1.-smoothstep(.28,.81,night);
    if (daylight>0. && wall>.01 && abs(kind-12.)>.1 && !feature) {
      base = surveyDiffuse(base,albedo,n,ao,daylight*wall);
    }
    // Tungsten sources spill onto low walls, aimed floods pick up the
    // clock, the exhibition hall and the upper ribs of the IFC crown.
    base += albedo * lamp * exp(-height*.44) * vec3(.61,.30,.11);
    base += albedo * climate.z * vec3(.48,.59,.85);
    if (hall && vPoint.y>6.4 && vPoint.z<201.) {
      if (n.y>.43) return nfRoof(hallRoof(base,albedo,n,view,lamp),n,view);
      if (n.y<-.36) return hallSoffit(base,n,evening,footprint3);
    }
    if (kind>13.5 && kind<15.5 && vPoint.y>52.1) return plazaCrown(base,albedo,n,lamp,kind>14.5);
    if (feature) base += albedo * lamp * vec3(.35,.27,.16);
    if (ifc && vPoint.y>75.5) base = ifcBlades(base,albedo,n,lamp,footprint3.y);
    float steel = hsbc ? hsbcMasts(base,albedo,n,lamp) : 0.;
    // Replace only the soft lattice in the survey, keeping the surrounding reflections.
    bool truss = bank && vPoint.y>5.5 && vPoint.y<62.38 && abs(n.y)<.06;
    float web = truss ? bankWeb() : 1.;
    #ifdef SURVEY_LOTS
      vFace = n;
      base += streetLight(range);
    #endif
    if (kind>23.5 && kind<25.5 && detailLevel>.5) return landing(base,albedo,n,view,vPoint,night,wet,footprint3,kind,range);
    if (market && detailLevel>.5) base = brickRelief(base,albedo,n,vPoint,districtSun,wet,night,1.,footprint3);
    if (abs(kind-23.)<.1 && detailLevel>.5) base = caseGlass(base,albedo,n,view,vPoint,night,wet,footprint3);
    if (abs(kind-12.)<.1) return mediaFacade(base,n,lamp);
    float soft = (1.-smoothstep(.26,1.04,texels))*(1.-smoothstep(31.,69.,range))*step(.5,detailLevel);
    bool podium = kind>3.5 && kind<6.5 && height<8.;
    // Inclined shopfronts carry the same transoms as adjacent vertical glass.
    // Limit their reconstruction to visibly under-resolved commercial surfaces.
    if (podium) {
      wall = mix(wall,1.-smoothstep(.28,.49,abs(n.y)),soft);
      if (n.y<-.75 && soft>.01) base = canopy(base,soft*smoothstep(.75,.98,-n.y),seed,lamp);
    }
    if (soft>.01 && wall>.15 && kind<6.5) base = cladding(base,n,soft*wall,seed,podium);
    float dusk = smoothstep(.42,.92,night);
    if (kind<2.5 || feature || wall<.01) {
      if (dusk>0.) base = mix(base,nfStone(base,albedo,n,kind,ao),dusk);
      return base;
    }

    // Read glass from the actual facade colour. Daylight reflections on the
    // curved Two IFC are strongest in the nearly continuous curtain wall.
    float blue = smoothstep(-.046,.070,albedo.b-albedo.r);
    float darkPanel = 1.-smoothstep(.125,.44,brightness);
    float window = darkPanel * (.37+.63*blue);
    if (tower) window = max(window, (.47+.39*blue)*(1.-smoothstep(.22,.56,brightness)));
    if (ifc) {
      window = max(window,.93*smoothstep(6.,8.,vPoint.y));
      window *= 1.-smoothstep(73.,79.,vPoint.y);
    }
    if (icc) window = max(window,.96*smoothstep(7.,13.,height));
    if (centre) window = max(window,.85*smoothstep(5.,8.,height));
    if (plaza) window = max(window,.90*smoothstep(3.,6.,height));
    if (exchange) window = max(window,.92*smoothstep(4.2,5.6,height));
    if (admiralty) window = max(window,.89*smoothstep(3.7,5.9,height));
    if (hsbc) window *= 1.-steel;
    if (hotelEast) window = .96;
    if (jardine) window = 1.;
    if (hall) window = max(window,.87*darkPanel);
    if (truss) window = mix(1.,max(window,.50),smoothstep(.21,.44,web));
    bool lobby = podium && height<1.13;
    if (podium) window = max(window,soft*(lobby?.94:.78+.15*blue));
    float layer = wall * mix(smoothstep(.36,1.9,height),smoothstep(.01,.10,height),podium?soft:0.) * window;
    if (daylight>=1. && layer<=.0 && !centre && !jardine) return base;
    vec2 tangent = normalize(vec2(n.z,-n.x));
    vec2 origin = ifc ? vec2(-148.78,126.28) : icc ? vec2(-129.33,-274.14) : vec2(0.);
    // Align transoms with the strongest vertical repeats measured on the source facades.
    vec2 pitch = ifc ? vec2(.309,.877) : icc ? vec2(.316,.797) : hotel ? vec2(.53,.70) : vec2(.33+.09*seed,.72+.078*seed);
    if (truss) {
      // Eighteen bays per half-span, two lites per storey.
      origin = bankCentre;
      pitch = vec2(5.20/18.,.65);
    }
    if (centre) pitch = vec2(.361,.740);
    if (atelier) pitch = vec2(.301,.689);
    if (plaza) pitch = vec2(.318,.723);
    if (exchange) {
      origin = vec2(-168.2,162.5);
      pitch = vec2(.260,.665);
    }
    if (jardine) {
      origin = vec2(-151.39,177.31);
      pitch = vec2(.779,.671);
    }
    vec3 grid = admiralty ? admiraltyGrid(kind,n) : vec3(0.);
    if (admiralty) pitch = grid.xy;
    if (hsbc) pitch = vec2(.343,.780);
    if (hotelEast) pitch = vec2(.371,.601);
    if (hall) pitch = vec2(.425,.75);
    if (lobby) pitch = vec2(.59,1.13);
    vec2 uv = vec2(dot(vPoint.xz-origin,tangent),(lobby?.13:ifc?.173:atelier?.103:0.)-vPoint.y)/pitch;
    if (truss) uv.y += .02/pitch.y;
    if (exchange) uv.y = exchangeLevel(vPoint.y);
    if (jardine) {
      float aligned = abs(dot(tangent,vec2(.8481,.5298)));
      if (aligned>.127 && aligned<.988) return base;
      if (aligned<.127) uv.x += .5;
      uv.y = (17.076-vPoint.y)/.671;
    }
    if (admiralty) uv.y += grid.z/pitch.y;
    if (hsbc) uv.y += .32/.780;
    if (hotelEast) uv.y += .306/.601;
    if (plaza) uv.y += .109/.723;
    if (centre) uv.y += 50.24/.740;
    vec2 cell = floor(uv);
    vec2 footprint = max(.54*fwidth(uv),vec2(.001));
    float detail = 1.-smoothstep(.24,.78,max(footprint.x,footprint.y));
    vec2 edge = .5-abs(fract(uv)-.5);
    vec2 joint = vec2(tower?.048:.06,tower?.089:.127);
    if (tower) joint = mix(joint,vec2(.033,.053),daylight);
    vec2 pane = smoothstep(joint-footprint,joint+footprint,edge);
    float clear = mix((1.-2.*joint.x)*(1.-2.*joint.y), pane.x*pane.y,detail);
    float variation = hash21(cell+floor(307.*seed));
    // Leave retail fixtures, lit signs and Jardine House portholes on
    // their own profiles. Filter the optical detail as the camera recedes.
    bool curtain = ifc || icc || exchange || admiralty || bank || plaza || centre || atelier;
    float optics = curtain && detailLevel>1.5 ? daylight*(1.-smoothstep(36.,78.,range)) : 0.;
    vec3 ray = reflect(view,n);
    if (daylight>0.) {
      vec3 bent = paneRay(ray,vec3(tangent.x,0.,tangent.y),uv,footprint,variation);
      if (optics>0.) {
        vec3 formed = panelRay(view,n,vec3(tangent.x,0.,tangent.y),uv,footprint,variation,seed);
        bent = mix(bent,formed,optics);
      }
      ray = mix(ray,bent,daylight);
    }
    ray.xz += tangent*(variation-.5)*.017*detail*(1.-daylight);
    vec3 ambient = vec3(.24,.42,.61);
    float azimuth = atan(ray.z,ray.x)*.15915494+.5;
    if (sampleSky) {
      vec2 q = vec2(fract(azimuth+.308+drift), .545+asin(clamp(ray.y,.0,.999))*.28);
      ambient = texture2D(harbourSky,q).rgb;
    }
    vec3 skySample = ambient;
    ambient *= mix(vec3(.59,.82,1.16),vec3(1.16,.36,.13),evening);
    ambient = mix(ambient,vec3(.021,.052,.103),dark);
    ambient *= mix(1.,.22,cloud);
    ambient *= mix(.22,1.,smoothstep(-.20,.23,ray.y));
    if (daylight>.0) {
      vec3 image = daylightProbe(skySample,ray,districtSun);
      #ifdef SURVEY_LOTS
        image = surfaceBounce(ray,image,districtSun);
      #endif
      ambient = mix(ambient,image,daylight);
    }
    vec3 gaze = vec3(dot(view.xz,tangent),-view.y,facing);
    // Retain the close interior parallax. Once beyond the transition
    // each pixel samples just one of the two room models.
    float shift = lobby || centre || hall ? 0. : dusk*smoothstep(28.,70.,range);
    #ifdef SURVEY_WINDOWS
      if(detailLevel>.5 || daylight>.0) ambient = reflectedCity(ray,ambient,azimuth,night,kind);
      float distantRoom = lobby ? 0. : daylight*(detailLevel<.5 ? 1. : smoothstep(32.,71.,range));
      vec3 room = shift>=1. ? vec3(.0) : vec3(.051+.024*cloud)*(.82+.36*variation);
      if (shift<1. && distantRoom<1.) {
        vec3 inside = roomLight(uv,pitch,gaze,seed,variation,hotel,lobby,lobby && seed>.37,detail,range);
        room = mix(inside,room,distantRoom);
      }
    #else
      float row = floor(uv.y);
      float lights = hash21(vec2(floor(uv.x*.25),row+seed*200.));
      vec3 room = vec3(.92,.68,.48)*smoothstep(.52,.8,lights)*lamp*.30;
    #endif
    #ifdef SURVEY_LOTS
      if (detailLevel>1.5 && tower && range<52. && layer>.30) {
        // Trace from the facade into the same surveyed height field that
        // surrounds it. Skip its own lot even when the tower is tapered.
        vFinish = vec3(0.,sampleLot(vPoint.xz-.55*n.xz).y,0.);
        vec3 nearby = nearbyReflection(ray,ambient,range);
        // The local lot trace carries sharp one-cell silhouettes. Keep
        // a wider lobe underneath at high contrast to limit swimming.
        float trace = smoothstep(.30,.61,layer)*(1.-smoothstep(35.,52.,range));
        if (optics>0.) {
          float change = dot(abs(ambient-nearby),vec3(.2126,.7152,.0722));
          trace *= 1.-optics*(.12+.55*smoothstep(.042,.36,change));
        }
        ambient = mix(ambient,nearby,trace);
      }
    #endif

    float alignment = max(.0,dot(normalize(ray),districtSun));
    float flare = pow(alignment,mix(335.,116.,wet));
    if (optics>0.) {
      float disc = panelGlint(alignment,footprint*pitch,range,wet);
      flare = mix(flare,disc+.162*flare,optics);
    }
    if (podium) flare *= .41;
    vec3 reflection = ambient*mix(.29,.87,fresnel+.06*wet) * (.89+.16*variation*detail);
    reflection += vec3(1.,.76,.49) * flare * (1.-cloud)*(1.-dark)*1.7;
    if (dusk>0.) {
      reflection += dusk*nfSkyline(ray,vPoint.y,seed)*(.58+.44*fresnel);
      if (hall) {
        vec2 span = max(footprint*pitch*1.85,.002);
        span.x = min(span.x,max(.024,range*.00162));
        room = mix(room,nfAtrium(room,n,view,span),dusk);
      } else if (shift>0. && layer>.05) {
        vec3 occupied = nfTenants(uv,footprint,seed,programmeTime,hotel?1.:0.,variation);
        float strength = hotel?.84:bank?.56:tower?.92:.8;
        if (plaza || hotel) occupied *= vec3(1.21,.92,.53);
        if (bank || icc) occupied *= vec3(.69,.93,1.14);
        room = mix(room,occupied*strength,shift);
      }
    }
    vec3 glazing = base * (tower?vec3(.28,.39,.52):vec3(.61,.70,.75)) + reflection * architecture;
    if (podium) glazing = mix(glazing,base*vec3(.18,.26,.34)+reflection*.80,soft);
    // The source imagery already contains distorted daylight reflections.
    // Keep the stepped outline while following the current sky and viewpoint.
    if (icc) glazing = base * vec3(.12,.16,.20) + reflection*1.09;
    if (centre) glazing = base * vec3(.16,.24,.33) + reflection*1.04;
    if (plaza) glazing = base * vec3(.16,.24,.33) + reflection*.99;
    if (exchange) glazing = base*vec3(.22,.25,.26) + reflection*.92;
    if (admiralty) glazing = base*vec3(.18,.24,.29)+reflection*.96;
    if (hotelEast) glazing = base*.15+reflection*.92;
    if (hall) glazing = base * vec3(.32,.42,.48) + reflection*.81;
    glazing += room * mix(.23,.63,max(lamp,cloud*.27)) * (.51 + .49*ao);
    if (jardine) {
      vec3 glass = reflection*.97 + room*(.42+1.47*lamp)*ao + base*.089;
      return porthole(base*.91 + ambient*.058,glass,uv,pitch,tangent,gaze,detail,variation);
    }
    vec3 trim = mix(base*.68,vec3(.14,.17,.18)*(1.-.88*night),tower?.57:.2);
    if (hotelEast) trim = mix(trim,vec3(.11,.14,.169)*(1.-.82*night),.79);
    if (exchange) trim = mix(trim,base*1.07+lamp*vec3(.040,.031,.022),.52);
    if (podium) trim = mix(trim,vec3(.096,.115,.123)*(1.-night*.87),soft*.71);
    // Raised aluminium mullions catch light along their sun-facing edge.
    // Thin seals recess the adjacent pane, fading when it is subpixel.
    if (tower && detail>.02 && range<112.) {
      float close = detail*(1.-smoothstep(58.,112.,range));
      vec2 halfCell = fract(uv+.5)-.5;
      vec2 strip = smoothstep(joint*.15-footprint,joint*.15+footprint,abs(halfCell));
      float seal = max(strip.x*(1.-pane.x),strip.y*(1.-pane.y));
      vec2 side = vec2(dot(tangent,districtSun.xz),-districtSun.y);
      float ridge = dot((1.-pane)*strip,max(vec2(0.),side*sign(halfCell)));
      vec3 silver = vec3(.38,.46,.52)*(.30+.70*ridge)*(1.-.94*night);
      trim = mix(trim,silver,close*.66);
      trim += close*ridge*(1.-cloud)*(1.-night)*vec3(.24,.18,.09);
      glazing *= 1.-.39*close*seal;
    }
    if (daylight>.0) {
      float ndl = max(.0,dot(n,districtSun));
      // The colour of each measured panel remains in the film. Compress
      // highlights before estimating its absorption to exclude sun glints.
      vec3 chroma = clamp((albedo+.019)/(brightness+.019),.49,1.58);
      vec3 tint = surveyTint(kind,seed);
      tint *= mix(vec3(1.),chroma,(ifc||icc)?.10:.36);
      vec3 vision = sunGlass(ambient,room,tint,uv,footprint,ray,facing,ndl,seed,variation,1.-cloud,wet);
      // The photographed relief and signage remain visible through the
      // coating. Avoid projecting the source camera's sky a second time.
      float side = .72+.28*ndl;
      float glazingAmount = tower?.63:hall?.68:hotel?.49:.56;
      if (ifc||icc) glazingAmount = .89;
      if (admiralty) glazingAmount = .76;
      if (bank||hsbc) glazingAmount = .54;
      vision = vision*side + base*(tower?.065:.17);
      bool ccb = abs(kind-21.)<.1;
      vision += vec3(1.,.83,.61)*flare*(1.-cloud)*1.24;
      glazing = mix(glazing,vision,glazingAmount*daylight);
      float reach = smoothstep(.10,.42,footprint.x);
      float metalLight = .51+.52*ndl;
      vec3 metal = vec3(.106,.118,.121)*metalLight;
      if (ccb) metal *= 1.64;
      vec3 rail = mix(glazing*.42+metal,glazing*.93,reach*.81);
      trim = mix(trim,rail,daylight*(ifc||icc?.91:tower?.58:.44));
      if (tower) {
        vec2 pixel = max(footprint*1.85,.002)*pitch;
        pixel.x = min(pixel.x,max(.024,range*.00162));
        vec3 detailGlass = abs(kind-5.)<.1
          ? waterfrontOffices(glazing,seed,n,pixel.y,ndl)
          : serviceDay(glazing,kind,pixel,ndl);
        glazing = mix(glazing,detailGlass,daylight);
      }
    }
    vec3 finish = mix(trim,glazing,clear);
    if (optics>0.) {
      float span = max(footprint.x*pitch.x,footprint.y*pitch.y);
      float relief = .85*optics*(1.-smoothstep(.005,.0175,span));
      if (relief>0.) {
        vec3 eye = vec3(-gaze.xy,facing);
        vec3 sunward = vec3(dot(tangent,districtSun.xz),-districtSun.y,dot(n,districtSun));
        vec3 profile = insetFabric(glazing,trim,uv,pitch,footprint,eye,sunward,cloud,kind);
        finish = mix(finish,profile,relief);
      }
    }
    vec3 result = mix(base,finish,layer);
    if (dusk>0. && !centre) {
      vec2 pixel = max(footprint*1.85,.002)*pitch;
      pixel.x = min(pixel.x,max(.024,range*.00162));
      vec3 lighting = nfAccent(kind,n,pixel,clear);
      result += dusk*wall*(.54+.46*ao)*lighting;
    }
    if ((ifc || icc) && vPoint.y>8.) {
      vec2 pixel = max(footprint*pitch*1.85,vec2(.002));
      float flank = gaze.x/max(.28,facing);
      float sun = max(0.,dot(n,districtSun));
      if (ifc) result = ifcFrame(result,flank,sun,lamp,pixel);
      else result = iccFrame(result,sun,lamp,pixel,view.y);
    }
    if (truss) {
      float width = max(footprint3.y,max(footprint3.x,footprint3.z));
      result = bankTruss(result,web,n,base,lamp,width,uv,footprint);
    }
    return centre ? centreLights(result,vPoint.y,lamp) : result;
  }
`

const vertex = /* glsl */`
  attribute float exposureSeed;
  attribute float surfaceClass;
  #ifdef SURVEY_WINDOWS
    varying float vDistrict;
  #endif
`
const locate = /* glsl */`
  #include <begin_vertex>
  vPoint = (modelMatrix * vec4(transformed,1.)).xyz;
  vSurveyFace = vec3(mod(exposureSeed,256.)/255.,floor(exposureSeed/256.)/255.,surfaceClass);
  #ifdef SURVEY_WINDOWS
    vec2 probe = clamp(floor(vPoint.xz / 120. + vec2(5.,4.)),vec2(0.),vec2(9.,7.));
    vDistrict = (probe.x + probe.y*10. + .5)/80.;
  #endif
`

export function districtWeather(shared) {
  const interiors = !!(shared?.rooms?.value && shared?.district?.value)
  const lots = !!shared?.lots?.value
  const uniforms = {
    harbourSky: { value: null }, sampleSky: { value: false },
    districtSun: { value: new Vector3(100,53,-130).normalize() },
    detailLevel: shared?.detailLevel ?? { value: 0 },
    drift: shared?.drift ?? { value: 0 },
    programmeTime: { value: 0 },
    climate: { value: new Vector4() }
  }
  if (interiors) Object.assign(uniforms, { rooms: shared.rooms, district: shared.district })
  if (lots) Object.assign(uniforms, {
    lots: shared.lots, aerial: shared.aerial, aerialArea: shared.aerialArea,
    neon: shared.neon, neonArea: shared.neonArea, sun: uniforms.districtSun
  })
  function update(scene, weather, time) {
    uniforms.programmeTime.value = time
    const sky = scene.environment
    const available = sky?.isTexture && !sky.isCubeTexture && !sky.isRenderTargetTexture
    uniforms.harbourSky.value = available ? sky : null
    uniforms.sampleSky.value = !!available
    if (weather?.sun) uniforms.districtSun.value.copy(weather.sun)
    uniforms.climate.value.set(weather?.cloud ?? 0, weather?.night ?? 0,
      weather?.lightning ?? 0, weather?.wet ?? 0)
  }

  function material(map) {
    const mat = new MeshLambertMaterial({ map, side: DoubleSide, alphaTest: .42, fog: true })
    mat.defines = {}
    if (interiors) mat.defines.SURVEY_WINDOWS = 1
    if (lots) mat.defines.SURVEY_LOTS = 1
    mat.customProgramCacheKey = () => 'harbour-survey-v15-' + interiors + '-' + lots
    mat.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms)
      shader.vertexShader = varying + vertex + shader.vertexShader.replace('#include <begin_vertex>', locate)
      const lit = interiors ? districtGlass + roomShader + occupancyShader : ''
      const trace = lots ? 'uniform vec3 sun; vec3 vFace, vFinish;\n' + cityLighting + localGlass : ''
      shader.fragmentShader = varying + inputs + trace + lit + harbourScreen + nightGlass + harbourLights + nightLandmarks + towerProfiles + surveyPanels + centralLights + dayGlass + daySurvey + curtainOptics + brickwork + terminal + light + shader.fragmentShader.replace(
        '#include <map_fragment>', /* glsl */`
        #include <map_fragment>
        if (jardineWindows(vSurveyFace.z)) {
          diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.255,.272,.294),.87);
        }
      `).replace(
        '#include <opaque_fragment>', /* glsl */`
        vec2 span = vMapUv*vec2(textureSize(map,0));
        vec2 dx = dFdx(span), dy = dFdy(span);
        // Use both UV axes to detect magnification. A stretched
        // texture can be dense in one direction and blurry in the other.
        float texels = abs(determinant(mat2(dx,dy)))*inversesqrt(max(.0001,.5*(dot(dx,dx)+dot(dy,dy))));
        vec3 pixelFootprint = fwidth(vPoint);
        /* before facade lighting */
        outgoingLight = weathered(outgoingLight, diffuseColor.rgb, inverseTransformDirection(normal, viewMatrix),texels,pixelFootprint);
        #include <opaque_fragment>
      `)
    }
    return mat
  }
  return { material, update }
}
