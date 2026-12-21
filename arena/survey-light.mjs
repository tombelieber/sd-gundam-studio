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
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (rt) {
      const { TSL, WebGPU } = rt
      const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
      const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
      const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update.bind(n); if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev(f) }, TSL.NodeUpdateType.OBJECT); return n }
      const uSun = uSync(uniforms.districtSun, new Vector3(100, 53, -130).normalize())
      const uClimate = uSync(uniforms.climate, new Vector4())
      const uDetail = uSync(uniforms.detailLevel, 0)
      const uDrift = uSync(uniforms.drift, 0)
      const uTime = uSync(uniforms.programmeTime, 0)
      const uSampleSky = TSL.uniform(uniforms.sampleSky.value ? 1 : 0)
      uSampleSky.onUpdate(() => { uSampleSky.value = uniforms.sampleSky.value ? 1 : 0; return uSampleSky.value }, TSL.NodeUpdateType.OBJECT)
      const uSky = texSync(uniforms.harbourSky)
      const uDistrict = interiors ? texSync(uniforms.district) : null
      const uNeon = lots ? texSync(uniforms.neon) : null
      const uNeonArea = lots ? uSync(uniforms.neonArea, new Vector4()) : null

      const expSeed = TSL.attribute('exposureSeed', 'float')
      const surfCls = TSL.attribute('surfaceClass', 'float')
      const vPoint = TSL.modelWorldMatrix.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz.toVarying('vSlPoint')
      const vSurvey = TSL.vec3(TSL.mod(expSeed, 256).div(255), TSL.floor(expSeed.div(256)).div(255), surfCls).toVarying('vSlFace')
      const vNrm = TSL.normalize(TSL.modelWorldMatrix.mul(TSL.vec4(TSL.normalGeometry, 0)).xyz).toVarying('vSlNrm')
      const hash21 = (p) => {
        const r = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
        r.addAssign(TSL.dot(r, r.yzx.add(33.33)))
        return TSL.fract(r.x.add(r.y).mul(r.z))
      }
      const nfLine = (d, r, px) => {
        const span = TSL.max(0.002, px)
        return TSL.clamp(r.add(span.mul(0.5)).sub(TSL.abs(d)).div(span), 0, TSL.min(1, r.mul(2).div(span)))
      }
      const plazaHue = (hour) => {
        const h = TSL.mod(hour, 6.0)
        return TSL.select(h.lessThan(1), TSL.vec3(1, 0.019, 0.011),
          TSL.select(h.lessThan(2), TSL.vec3(0.95, 0.94, 1),
            TSL.select(h.lessThan(3), TSL.vec3(0.74, 0.014, 0.93),
              TSL.select(h.lessThan(4), TSL.vec3(0.97, 0.82, 0.026),
                TSL.select(h.lessThan(5), TSL.vec3(0.93, 0.14, 0.42), TSL.vec3(0.037, 0.74, 0.12))))))
      }
      const plazaClock = (band) => {
        const tick = TSL.mod(uTime.mul(96 / 234), 24).add(band)
        const hr = TSL.floor(tick.mul(0.25))
        return TSL.mix(plazaHue(hr), plazaHue(hr.add(1)), TSL.smoothstep(3.82, 4.0, TSL.mod(tick, 4)))
      }

      const mat = new WebGPU.MeshLambertNodeMaterial({ map, side: DoubleSide, alphaTest: 0.42, fog: true })
      mat.customProgramCacheKey = () => 'harbour-survey-v15-' + interiors + '-' + lots
      const texNode = TSL.texture(map ?? dummy, TSL.uv())
      const SurveyOut = TSL.struct({ col: 'vec3', alpha: 'float', em: 'vec3' })
      const res = TSL.Fn(() => {
        const samp = texNode
        const ao = vSurvey.x, seed = vSurvey.y, kind = vSurvey.z
        const jardine = TSL.abs(kind.sub(17)).lessThan(0.1).and(vPoint.y.greaterThan(1.48)).and(vPoint.y.lessThan(32.52))
        const albedo = TSL.select(jardine, TSL.mix(samp.rgb, TSL.vec3(0.255, 0.272, 0.294), 0.87), samp.rgb)
        const wet = uClimate.w, night = uClimate.y, cloud = uClimate.x
        const evening = TSL.smoothstep(0.17, 0.7, night)
        const dark = TSL.smoothstep(0.66, 1.0, night)
        const dusk = TSL.smoothstep(0.42, 0.92, night)
        const daylight = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, night))
        const lamp = evening.mul(TSL.float(0.25).add(dark.mul(0.75)))
        const n = TSL.normalize(vNrm)
        const view = TSL.normalize(vPoint.sub(TSL.cameraPosition))
        const facing = TSL.max(0.04, TSL.abs(TSL.dot(n, view)))
        const fresnel = TSL.pow(TSL.float(1).sub(facing), 3.0)
        const range = TSL.length(vPoint.sub(TSL.cameraPosition))
        const height = TSL.max(vPoint.y.add(1), 0)
        const wall = TSL.float(1).sub(TSL.smoothstep(0.05, 0.39, TSL.abs(n.y)))
        const brightness = TSL.dot(albedo, TSL.vec3(0.2126, 0.7152, 0.0722))
        const col = albedo.mul(ao).mul(TSL.float(0.8).add(ao.mul(0.12))).toVar()
        const em = albedo.mul(TSL.vec3(0.09, 0.13, 0.18)).mul(TSL.float(0.6).add(ao.mul(0.4))).mul(TSL.float(1).sub(night.mul(0.93)))
          .add(albedo.mul(lamp).mul(TSL.exp(height.mul(-0.44))).mul(TSL.vec3(0.61, 0.30, 0.11)))
          .add(albedo.mul(uClimate.z).mul(TSL.vec3(0.48, 0.59, 0.85))).toVar()
        if (uNeon && uNeonArea) {
          const nUV = vPoint.xz.sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
          const nIn = TSL.step(0, uNeonArea.z.sub(0.01)).mul(TSL.smoothstep(0, 0.01, TSL.min(TSL.min(nUV.x, nUV.y), TSL.min(TSL.float(1).sub(nUV.x), TSL.float(1).sub(nUV.y)))))
          em.addAssign(uNeon.sample(nUV).rgb.mul(nIn).mul(night.mul(0.6)).mul(TSL.float(1).sub(TSL.smoothstep(2, 16, vPoint.y))))
        }
        const ifc = TSL.abs(kind.sub(6)).lessThan(0.1)
        const bank = TSL.abs(kind.sub(9)).lessThan(0.1)
        const icc = TSL.abs(kind.sub(10)).lessThan(0.1)
        const centre = TSL.abs(kind.sub(13)).lessThan(0.1)
        const plaza = TSL.abs(kind.sub(14)).lessThan(0.1)
        const mplus = TSL.abs(kind.sub(12)).lessThan(0.1)
        const tower = kind.greaterThan(4.5).and(TSL.abs(kind.sub(7)).greaterThan(0.1)).and(TSL.abs(kind.sub(8)).greaterThan(0.1))
        const fwY = TSL.fwidth(vPoint.y).toVar()
        const tanPre = TSL.normalize(TSL.vec2(n.z, n.x.negate()))
        const pitchPre = TSL.select(ifc, TSL.vec2(0.309, 0.877), TSL.select(icc, TSL.vec2(0.316, 0.797), TSL.vec2(TSL.float(0.33).add(seed.mul(0.09)), TSL.float(0.72).add(seed.mul(0.078)))))
        const uvPre = TSL.vec2(TSL.dot(vPoint.xz, tanPre), vPoint.y.negate()).div(pitchPre)
        const fpPre = TSL.max(TSL.fwidth(uvPre).mul(0.54), TSL.vec2(0.001)).toVar()

        // Central Plaza 4-band animated colour clock crown
        TSL.If(kind.greaterThan(13.5).and(kind.lessThan(15.5)).and(vPoint.y.greaterThan(52.1)), () => {
          const y = vPoint.y, w = TSL.max(0.021, fwY)
          const bands = TSL.vec4(61.24, 62.094, 62.948, 63.802)
          const mask = TSL.clamp(TSL.vec4(w.mul(0.5).add(0.296)).sub(TSL.abs(TSL.vec4(y).sub(bands))).div(w), 0, TSL.min(1, TSL.float(0.592).div(w)))
          const neon = plazaClock(0).mul(mask.x).add(plazaClock(1).mul(mask.y)).add(plazaClock(2).mul(mask.z)).add(plazaClock(3).mul(mask.w))
          em.addAssign(neon.mul(TSL.mix(0.045, 0.93, lamp)).mul(TSL.step(60.78, y)).mul(TSL.step(y, 64.52)))
          em.addAssign(TSL.vec3(1.0, 0.685, 0.264).mul(lamp).mul(TSL.step(y, 60.78)).mul(0.45))
        })
        // M+ Museum sunset LED harbour screen
        TSL.If(mplus.and(lamp.greaterThan(0.01)).and(n.z.greaterThan(0.94)), () => {
          const rel = vPoint.xz.sub(TSL.vec2(-162.44, -216.477))
          const uv = TSL.vec2(TSL.dot(rel, TSL.vec2(0.99761, -0.069)).div(22), vPoint.y.sub(5.16).div(13.16))
          const depth = TSL.dot(rel, TSL.vec2(0.069, 0.99761))
          TSL.If(depth.greaterThanEqual(-0.29).and(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))).lessThanEqual(0.499)), () => {
            const p = uv.sub(0.5).mul(TSL.vec2(1.67, 1))
            const x = p.x.add(0.36)
            const sun = TSL.float(1).sub(TSL.smoothstep(0.135, 0.146, TSL.length(TSL.vec2(x, p.y.sub(0.12)))))
            const rim = TSL.exp(TSL.length(TSL.vec2(x, p.y.sub(0.12))).mul(-5))
            const art = TSL.mix(TSL.vec3(0.83, 0.155, 0.071), TSL.vec3(0.02, 0.013, 0.13), TSL.smoothstep(-0.13, 0.57, p.y))
              .add(rim.mul(TSL.vec3(0.86, 0.29, 0.052))).add(sun.mul(TSL.vec3(1.42, 1.11, 0.48)))
            em.addAssign(art.mul(lamp).mul(1.1))
          })
        })
        // General facade glass reflections + night tenant windows + signature tower bands
        TSL.If(kind.greaterThanEqual(2.5).and(wall.greaterThan(0.01)).and(mplus.not()), () => {
          const blue = TSL.smoothstep(-0.046, 0.070, albedo.b.sub(albedo.r))
          const winMask = TSL.float(1).sub(TSL.smoothstep(0.125, 0.44, brightness)).mul(TSL.float(0.37).add(blue.mul(0.63)))
          const uv = uvPre
          const fp = fpPre
          const cell = TSL.floor(uv)
          const vari = hash21(cell.add(TSL.floor(seed.mul(307))))
          const ray = TSL.reflect(view, n)
          const az = TSL.atan(ray.z, ray.x).mul(0.15915494).add(0.5)
          const amb = TSL.select(
            uSampleSky.greaterThan(0.5),
            uSky.sample(TSL.vec2(TSL.fract(az.add(0.308).add(uDrift)), TSL.float(0.545).add(TSL.asin(TSL.clamp(ray.y, 0, 0.999)).mul(0.28)))).rgb,
            TSL.vec3(0.24, 0.42, 0.61)
          ).toVar()
          amb.assign(TSL.mix(amb.mul(TSL.mix(TSL.vec3(0.59, 0.82, 1.16), TSL.vec3(1.16, 0.36, 0.13), evening)), TSL.vec3(0.021, 0.052, 0.103), dark))
          amb.mulAssign(TSL.mix(1.0, 0.22, cloud).mul(TSL.mix(0.22, 1.0, TSL.smoothstep(-0.20, 0.23, ray.y))))
          if (uDistrict) {
            const probe = TSL.clamp(TSL.floor(vPoint.xz.div(120).add(TSL.vec2(5, 4))), TSL.vec2(0), TSL.vec2(9, 7))
            const dProbe = uDistrict.sample(TSL.vec2(az, probe.x.add(probe.y.mul(10)).add(0.5).div(80))).rgb
            amb.assign(TSL.mix(amb, dProbe, TSL.smoothstep(0, 1, uDetail.mul(0.5)).mul(0.35)))
          }
          const align = TSL.max(0.0, TSL.dot(TSL.normalize(ray), uSun))
          const flare = TSL.pow(align, TSL.mix(335, 116, wet))
          const refl = amb.mul(TSL.mix(0.29, 0.87, fresnel.add(wet.mul(0.06)))).mul(TSL.float(0.89).add(vari.mul(0.16)))
            .add(TSL.vec3(1, 0.76, 0.49).mul(flare).mul(TSL.float(1).sub(cloud)).mul(TSL.float(1).sub(dark)).mul(1.7))
          const occHash = hash21(TSL.vec2(TSL.floor(uv.x.mul(0.25)), TSL.floor(uv.y).add(seed.mul(200))))
          const winLit = TSL.mix(TSL.vec3(0.49, 0.79, 1.23), TSL.vec3(1.36, 0.57, 0.17), TSL.clamp(seed.add(occHash.sub(0.5).mul(0.5)), 0, 1))
            .mul(TSL.smoothstep(0.52, 0.85, occHash)).mul(dusk).mul(TSL.select(tower, 0.62, 0.4))
          em.addAssign(refl.mul(TSL.select(tower, 0.91, 0.41)).add(winLit).mul(wall).mul(winMask))
          // The Center animated horizontal LED strips
          TSL.If(centre.and(vPoint.y.greaterThan(5.1)).and(vPoint.y.lessThan(58.22)), () => {
            const row = vPoint.y.sub(50.24).div(0.740)
            const tube = nfLine(TSL.abs(TSL.fract(row.add(0.5)).sub(0.5)), TSL.float(0.039), TSL.max(0.014, fp.y.mul(0.55)))
            const cCol = TSL.mix(TSL.vec3(0.012, 0.56, 0.89), TSL.vec3(0.77, 0.019, 0.39), TSL.float(0.5).add(TSL.sin(TSL.floor(row.add(0.5)).mul(0.086).sub(uTime.mul(0.12))).mul(0.5)))
            em.addAssign(TSL.mix(cCol, TSL.vec3(0.37, 0.72, 1), TSL.smoothstep(49, 58, vPoint.y).mul(0.63)).mul(lamp).mul(tube.mul(1.92)))
          })
          // Bank of China diagonal truss highlight at night
          TSL.If(bank.and(vPoint.y.greaterThan(5.5)).and(vPoint.y.lessThan(62.38)), () => {
            const bp0 = vPoint.xz.sub(TSL.vec2(-101.568, 259.918))
            const bp = TSL.abs(TSL.vec2(bp0.x.mul(0.9621).add(bp0.y.mul(0.2727)), bp0.x.mul(-0.2727).add(bp0.y.mul(0.9621))))
            const u = TSL.min(bp.x, bp.y)
            const web = TSL.min(TSL.min(TSL.abs(TSL.float(5.20).sub(u)), TSL.max(bp.x, bp.y)), TSL.abs(TSL.abs(TSL.mod(vPoint.y.add(5.18), 10.4).sub(5.20)).sub(u)).mul(0.7071))
            const strip = nfLine(web, TSL.float(0.164), TSL.max(0.04, fp.y))
            em.addAssign(TSL.vec3(0.78, 0.91, 1.0).mul(lamp).mul(strip).mul(1.2))
          })
          // ICC & IFC accent light bands
          TSL.If(icc.and(vPoint.y.greaterThan(20)), () => {
            const wave = TSL.float(0.5).add(TSL.cos(vPoint.y.mul(0.091).sub(uTime.mul(0.249))).mul(0.5))
            const crown = nfLine(vPoint.y.sub(93.1), TSL.float(0.08), fp.y).add(nfLine(vPoint.y.sub(95.52), TSL.float(0.08), fp.y))
            em.addAssign(TSL.mix(TSL.vec3(0.19, 0.49, 1), TSL.vec3(0.58, 0.84, 1), wave).mul(dusk).mul(crown.mul(0.5).add(TSL.smoothstep(91.5, 94.4, vPoint.y).mul(0.04))))
          })
          TSL.If(ifc.and(vPoint.y.greaterThan(75.5)), () => {
            const wash = TSL.float(1).sub(TSL.smoothstep(0.2, 5.7, vPoint.y.sub(76.4)))
            em.addAssign(TSL.mix(TSL.vec3(0.56, 0.71, 0.89), TSL.vec3(1, 0.72, 0.41), wash).mul(lamp).mul(wash.mul(0.55).add(0.08)))
          })
          TSL.If(plaza.and(vPoint.y.greaterThan(51)), () => {
            em.addAssign(TSL.vec3(1, 0.66, 0.24).mul(dusk).mul(nfLine(vPoint.y.sub(51.88), TSL.float(0.14), fp.y).mul(0.85)))
          })
        })
        void daylight; void range
        return SurveyOut(col, samp.a, em)
      })()
      mat.colorNode = TSL.vec4(res.get('col'), res.get('alpha'))
      mat.emissiveNode = res.get('em')
      mat.userData.uniforms = uniforms
      return mat
    }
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
