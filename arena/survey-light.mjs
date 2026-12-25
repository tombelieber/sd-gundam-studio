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
import { tslLocalFn } from './tsl-local-fn.mjs'
import { surveyPanels } from './survey-panels.mjs'
import { centralLights } from './survey-central.mjs'
import { harbourScreen } from './survey-screen.mjs'

// Original stonework and signs are carried by the photographs. Motion parallax,
// occupancy, glass reflections and sunlight come from the active environment.
const varying = /* glsl */`
  varying vec3 vPoint;
  varying vec3 vSurveyFace;
`

// Pre-allocated 4-slot local high-energy bounce light cluster (beam clashes,
// Wings of Light bursts, tower explosions). Zero BindGroup churn, zero recompiles.
export const BOUNCE_LIGHT_SLOTS = 4

export function createBounceLightCluster() {
  const posRadius = [new Vector4(), new Vector4(), new Vector4(), new Vector4()]
  const colorIntensity = [new Vector4(), new Vector4(), new Vector4(), new Vector4()]
  const cluster = {
    count: 0,
    posRadius,
    colorIntensity,
    clear() {
      cluster.count = 0
      for (let i = 0; i < BOUNCE_LIGHT_SLOTS; i++) {
        posRadius[i].set(0, 0, 0, 0)
        colorIntensity[i].set(0, 0, 0, 0)
      }
    },
    push(x, y, z, radius, r, g, b, intensity) {
      if (!(radius > 0 && intensity > 0)) return false
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false
      let slot = cluster.count
      if (slot >= BOUNCE_LIGHT_SLOTS) {
        // Evict weakest slot so explosions/Full Burst never lose lighting priority.
        let weakest = 0
        let weakScore = colorIntensity[0].w * posRadius[0].w
        for (let i = 1; i < BOUNCE_LIGHT_SLOTS; i++) {
          const s = colorIntensity[i].w * posRadius[i].w
          if (s < weakScore) { weakScore = s; weakest = i }
        }
        if (intensity * radius <= weakScore) return false
        slot = weakest
      } else {
        cluster.count = slot + 1
      }
      posRadius[slot].set(x, y, z, radius)
      colorIntensity[slot].set(r, g, b, intensity)
      return true
    },
    setSlot(i, x, y, z, radius, r, g, b, intensity) {
      if (i < 0 || i >= BOUNCE_LIGHT_SLOTS) return
      posRadius[i].set(x, y, z, radius)
      colorIntensity[i].set(r, g, b, intensity)
      if (radius > 0 && intensity > 0 && i + 1 > cluster.count) cluster.count = i + 1
    },
  }
  return cluster
}

const inputs = /* glsl */`
  uniform sampler2D harbourSky;
  uniform bool sampleSky;
  uniform vec3 districtSun;
  uniform vec4 climate; // cloud, darkening, lightning, wetness
  uniform float detailLevel;
  uniform float drift;
  uniform float programmeTime;
  uniform int bounceCount;
  uniform vec4 bouncePos[4];
  uniform vec4 bounceCol[4];
  vec3 evalBounceLights(vec3 pos, vec3 n, vec3 albedo) {
    if (bounceCount <= 0) return vec3(0.);
    vec3 acc = vec3(0.);
    for (int i = 0; i < 4; i++) {
      if (i >= bounceCount) break;
      vec4 pr = bouncePos[i];
      if (pr.w <= 0.) continue;
      vec3 toL = pr.xyz - pos;
      float d2 = dot(toL, toL);
      float r2 = max(pr.w * pr.w, 1e-4);
      if (d2 >= r2) continue;
      float t = max(0., 1. - d2 / r2);
      float invD = inversesqrt(max(d2, 1e-4));
      float ndl = max(0.2, dot(n, toL * invD));
      float att = (t * t) / (1. + d2 * 0.04);
      acc += bounceCol[i].rgb * (ndl * att * bounceCol[i].w);
    }
    return acc * (albedo + vec3(0.18));
  }
  float hash21(vec2 p) {
    vec3 r = fract(p.xyx * vec3(.1031, .1030, .0973));
    r += dot(r, r.yzx + 33.33);
    return fract((r.x + r.y) * r.z);
  }
`
const light = /* glsl */`
  vec3 weathered(vec3 colour, vec3 albedo, vec3 n, float texels, vec3 footprint3) {
    if (!gl_FrontFacing) {
      float floorF = fract(vPoint.y / .88);
      float slab = 1. - smoothstep(.0, .11, abs(floorF - .5));
      float bay = 1. - smoothstep(.0, .09, abs(fract((vPoint.x + vPoint.z) * .52) - .5));
      float grime = hash21(floor(vec2(vPoint.x + vPoint.z, vPoint.y) * 3.5));
      float soot = hash21(floor(vec2(vPoint.x * 1.3 - vPoint.z, vPoint.y * 1.7) * 1.4));
      float frame = max(slab, bay * .78);
      float nightFade = 1. - smoothstep(.28, .81, climate.y) * .68;
      vec3 cavity = vec3(.018, .020, .024) * (.75 + .45 * soot);
      vec3 concrete = vec3(.048, .045, .042) * (.68 + .52 * grime);
      return mix(cavity, concrete, frame) * nightFade;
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

export function districtWeather(shared, options = null) {
  const coarseMobile = Boolean(options?.coarseMobile)
  const interiors = !!(shared?.rooms?.value && shared?.district?.value)
  const lots = !!shared?.lots?.value
  const uniforms = {
    harbourSky: { value: null }, sampleSky: { value: false },
    districtSun: { value: new Vector3(100,53,-130).normalize() },
    detailLevel: shared?.detailLevel ?? { value: 0 },
    drift: shared?.drift ?? { value: 0 },
    programmeTime: { value: 0 },
    climate: { value: new Vector4() },
    mobileDiet: { value: coarseMobile && ((shared?.detailLevel?.value ?? 0) <= 1) ? 1 : 0 },
    bounceCount: { value: 0 },
    bouncePos: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] },
    bounceCol: { value: [new Vector4(), new Vector4(), new Vector4(), new Vector4()] }
  }
  if (interiors) Object.assign(uniforms, { rooms: shared.rooms, district: shared.district })
  if (lots) Object.assign(uniforms, {
    lots: shared.lots, aerial: shared.aerial, aerialArea: shared.aerialArea,
    neon: shared.neon, neonArea: shared.neonArea, sun: uniforms.districtSun
  })
  const tslSyncs = []
  function syncTslUniforms() {
    uniforms.mobileDiet.value = (coarseMobile && (uniforms.detailLevel.value ?? 0) <= 1) ? 1 : 0
    for (let i = 0; i < tslSyncs.length; i++) tslSyncs[i]()
  }
  function setQuality(q) {
    if (!shared?.detailLevel) uniforms.detailLevel.value = q
    syncTslUniforms()
  }
  function update(scene, weather, time) {
    uniforms.programmeTime.value = time
    const sky = scene.environment
    const available = sky?.isTexture && !sky.isCubeTexture && !sky.isRenderTargetTexture
    uniforms.harbourSky.value = available ? sky : null
    uniforms.sampleSky.value = !!available
    if (weather?.sun) uniforms.districtSun.value.copy(weather.sun)
    uniforms.climate.value.set(weather?.cloud ?? 0, weather?.night ?? 0,
      weather?.lightning ?? 0, weather?.wet ?? 0)
    const bounce = scene?.userData?.bounceLights
    const nextCount = bounce ? Math.min(BOUNCE_LIGHT_SLOTS, Math.max(0, bounce.count | 0)) : 0
    uniforms.bounceCount.value = nextCount
    for (let i = 0; i < BOUNCE_LIGHT_SLOTS; i++) {
      if (i < nextCount && bounce.posRadius?.[i] && bounce.colorIntensity?.[i]) {
        uniforms.bouncePos.value[i].copy(bounce.posRadius[i])
        uniforms.bounceCol.value[i].copy(bounce.colorIntensity[i])
      } else {
        uniforms.bouncePos.value[i].set(0, 0, 0, 0)
        uniforms.bounceCol.value[i].set(0, 0, 0, 0)
      }
    }
    syncTslUniforms()
  }

  const slotDummies = []
  function material(map) {
    const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
    if (rt) {
      const { TSL, WebGPU } = rt
      let slotIdx = 0
      const makeDummy = () => {
        const idx = slotIdx++
        let d = slotDummies[idx]
        if (!d) {
          d = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
          d.magFilter = d.minFilter = WebGPU.LinearFilter
          d.userData.shared = true
          d.needsUpdate = true
          slotDummies[idx] = d
        }
        return d
      }
      // Update frame-level uniforms directly from update()/setQuality() (0 per-draw-call onUpdate polling).
      const uSync = (box, fb) => {
        const n = TSL.uniform(box?.value ?? fb)
        if (box) tslSyncs.push(() => { n.value = box.value ?? fb })
        return n
      }
      const texSync = (box) => {
        const fb = makeDummy()
        const n = TSL.texture(box?.value ?? fb)
        if (box) {
          Object.defineProperty(n, '_value', {
            configurable: true,
            get() { return box.value ?? fb },
            set() {},
          })
        }
        return n
      }
      const uSun = uSync(uniforms.districtSun, new Vector3(100, 53, -130).normalize())
      const uClimate = uSync(uniforms.climate, new Vector4())
      const uDetail = uSync(uniforms.detailLevel, 0)
      const uDrift = uSync(uniforms.drift, 0)
      const uTime = uSync(uniforms.programmeTime, 0)
      const uMobileDiet = uSync(uniforms.mobileDiet, coarseMobile ? 1 : 0)
      const uSampleSky = TSL.uniform(uniforms.sampleSky.value ? 1 : 0)
      tslSyncs.push(() => { uSampleSky.value = uniforms.sampleSky.value ? 1 : 0 })
      const uBounceCount = TSL.uniform(uniforms.bounceCount.value | 0)
      const uBouncePos0 = TSL.uniform(uniforms.bouncePos.value[0])
      const uBouncePos1 = TSL.uniform(uniforms.bouncePos.value[1])
      const uBouncePos2 = TSL.uniform(uniforms.bouncePos.value[2])
      const uBouncePos3 = TSL.uniform(uniforms.bouncePos.value[3])
      const uBounceCol0 = TSL.uniform(uniforms.bounceCol.value[0])
      const uBounceCol1 = TSL.uniform(uniforms.bounceCol.value[1])
      const uBounceCol2 = TSL.uniform(uniforms.bounceCol.value[2])
      const uBounceCol3 = TSL.uniform(uniforms.bounceCol.value[3])
      tslSyncs.push(() => {
        uBounceCount.value = uniforms.bounceCount.value | 0
        uBouncePos0.value = uniforms.bouncePos.value[0]
        uBouncePos1.value = uniforms.bouncePos.value[1]
        uBouncePos2.value = uniforms.bouncePos.value[2]
        uBouncePos3.value = uniforms.bouncePos.value[3]
        uBounceCol0.value = uniforms.bounceCol.value[0]
        uBounceCol1.value = uniforms.bounceCol.value[1]
        uBounceCol2.value = uniforms.bounceCol.value[2]
        uBounceCol3.value = uniforms.bounceCol.value[3]
      })
      const uSky = texSync(uniforms.harbourSky)
      const uDistrict = interiors ? texSync(uniforms.district) : null
      const uRooms = interiors ? texSync(uniforms.rooms) : null
      const uLots = lots ? texSync(uniforms.lots) : null
      const uAerial = lots ? texSync(uniforms.aerial) : null
      const uAerialArea = lots ? uSync(uniforms.aerialArea, new Vector4()) : null
      const uNeon = lots ? texSync(uniforms.neon) : null
      const uNeonArea = lots ? uSync(uniforms.neonArea, new Vector4()) : null

      const expSeed = TSL.attribute('exposureSeed', 'float')
      const surfCls = TSL.attribute('surfaceClass', 'float')
      const vPoint = TSL.modelWorldMatrix.mul(TSL.vec4(TSL.positionGeometry, 1)).xyz.toVarying('vSlPoint')
      const vSurvey = TSL.vec3(TSL.mod(expSeed, 256).div(255), TSL.floor(expSeed.div(256)).div(255), surfCls).toVarying('vSlFace')
      const rawSlNrm = TSL.modelWorldMatrix.mul(TSL.vec4(TSL.normalGeometry, 0)).xyz
      const vNrm = rawSlNrm.div(TSL.max(TSL.length(rawSlNrm), 1e-4)).toVarying('vSlNrm')
      const LOT_SPAN_X = 2048 * 0.625, LOT_SPAN_Z = 1536 * 0.625
      const SOURCE_VIEWS = [
        [6, 80.5], [8, 81.5], [9, 82.5], [10, 83.5], [11, 84.5],
        [13, 85.5], [14, 86.5], [16, 87.5], [17, 88.5], [18, 89.5],
        [19, 90.5], [20, 91.5], [21, 92.5]
      ]
      const hash21 = TSL.Fn(([p]) => {
        const r = TSL.fract(p.xyx.mul(TSL.vec3(0.1031, 0.1030, 0.0973))).toVar()
        r.addAssign(TSL.dot(r, r.yzx.add(33.33)))
        return TSL.fract(r.x.add(r.y).mul(r.z))
      }).setLayout({ name: 'slHash21', type: 'float', inputs: [{ name: 'p', type: 'vec2' }] })
      const nfLine = TSL.Fn(([d, r, px]) => {
        const span = TSL.max(0.002, px)
        return TSL.clamp(r.add(span.mul(0.5)).sub(TSL.abs(d)).div(span), 0, TSL.min(1, r.mul(2).div(span)))
      }).setLayout({
        name: 'slNfLine', type: 'float',
        inputs: [{ name: 'd', type: 'float' }, { name: 'r', type: 'float' }, { name: 'px', type: 'float' }]
      })
      const nfBand = TSL.Fn(([distAxis, r, s]) => {
        const far = TSL.smoothstep(0.018, 0.22, s)
        const edge = TSL.mix(0.36, 0.83, far)
        const core = nfLine(distAxis, r.mul(edge), s)
        const rail = nfLine(TSL.abs(distAxis).sub(r.mul(1.59)), r.mul(0.154), s).mul(0.43)
        const out = core.add(TSL.float(1).sub(TSL.smoothstep(0, r.mul(4).add(0.09), TSL.abs(distAxis))).mul(0.073)).add(rail)
        return TSL.select(TSL.abs(distAxis).greaterThan(r.mul(4).add(0.09).add(s.mul(0.5))), 0.0, out)
      }).setLayout({
        name: 'slNfBand', type: 'float',
        inputs: [{ name: 'distAxis', type: 'float' }, { name: 'r', type: 'float' }, { name: 's', type: 'float' }]
      })
      const plazaHue = TSL.Fn(([hour]) => {
        const h = TSL.mod(hour, 6.0)
        return TSL.select(h.lessThan(1), TSL.vec3(1, 0.019, 0.011),
          TSL.select(h.lessThan(2), TSL.vec3(0.95, 0.94, 1),
            TSL.select(h.lessThan(3), TSL.vec3(0.74, 0.014, 0.93),
              TSL.select(h.lessThan(4), TSL.vec3(0.97, 0.82, 0.026),
                TSL.select(h.lessThan(5), TSL.vec3(0.93, 0.14, 0.42), TSL.vec3(0.037, 0.74, 0.12))))))
      }).setLayout({ name: 'slPlazaHue', type: 'vec3', inputs: [{ name: 'hour', type: 'float' }] })
      const plazaClock = tslLocalFn(TSL, ([band]) => {
        const tick = TSL.mod(uTime.mul(96 / 234), 24).add(band)
        const hr = TSL.floor(tick.mul(0.25))
        return TSL.mix(plazaHue(hr), plazaHue(hr.add(1)), TSL.smoothstep(3.82, 4.0, TSL.mod(tick, 4)))
      }, { name: 'slPlazaClock', type: 'vec3', inputs: [{ name: 'band', type: 'float' }] })
      const surveyTint = TSL.Fn(([kind, seed]) => {
        return TSL.select(TSL.abs(kind.sub(6)).lessThan(0.1), TSL.vec3(0.57, 0.81, 0.93),
          TSL.select(TSL.abs(kind.sub(8)).lessThan(0.1), TSL.vec3(0.52, 0.81, 0.82),
            TSL.select(TSL.abs(kind.sub(9)).lessThan(0.1), TSL.vec3(0.51, 0.68, 0.85),
              TSL.select(TSL.abs(kind.sub(10)).lessThan(0.1), TSL.vec3(0.77, 0.90, 0.99),
                TSL.select(TSL.abs(kind.sub(11)).lessThan(0.1), TSL.vec3(0.74, 0.86, 0.86),
                  TSL.select(TSL.abs(kind.sub(13)).lessThan(0.1), TSL.vec3(0.52, 0.82, 0.81),
                    TSL.select(TSL.abs(kind.sub(14)).lessThan(0.1), TSL.vec3(0.92, 0.79, 0.62),
                      TSL.select(TSL.abs(kind.sub(16)).lessThan(0.1), TSL.vec3(0.69, 0.81, 0.79),
                        TSL.select(TSL.abs(kind.sub(19)).lessThan(0.1), TSL.vec3(0.47, 0.61, 0.88),
                          TSL.select(TSL.abs(kind.sub(20)).lessThan(0.1), TSL.vec3(0.62, 0.79, 0.87),
                            TSL.select(TSL.abs(kind.sub(21)).lessThan(0.1), TSL.vec3(0.73, 0.83, 0.91),
                              TSL.mix(TSL.vec3(0.71, 0.84, 0.92), TSL.vec3(0.89, 0.90, 0.85), seed))))))))))))
      }).setLayout({ name: 'slSurveyTint', type: 'vec3', inputs: [{ name: 'kind', type: 'float' }, { name: 'seed', type: 'float' }] })
      const daylightProbe = tslLocalFn(TSL, ([skyCol, ray, solar]) => {
        const y = TSL.max(0, ray.y), cloud = uClimate.x, sunset = TSL.smoothstep(0.04, 0.7, uClimate.y)
        const noon = TSL.max(0, TSL.dot(ray, solar)), val = TSL.dot(skyCol, TSL.vec3(0.2126, 0.7152, 0.0722))
        const blue = TSL.mix(TSL.vec3(0.56, 0.747, 0.964), TSL.vec3(0.047, 0.186, 0.473), TSL.smoothstep(0.05, 0.56, y))
        const day = TSL.mix(blue, TSL.mix(skyCol.mul(TSL.vec3(0.75, 1, 1.14)), skyCol, TSL.smoothstep(0.16, 0.5, val)).mul(1.27), noon.mul(0.13).add(0.58))
        const eve = TSL.mix(TSL.vec3(1.20, 0.35, 0.14), TSL.vec3(0.115, 0.135, 0.324), TSL.smoothstep(0.02, 0.57, y))
        const amb = TSL.mix(TSL.mix(day, eve.mul(val.mul(0.96).add(0.29)), sunset), TSL.vec3(0.14, 0.205, 0.262).mul(val.mul(0.54).add(0.54)), TSL.smoothstep(0.06, 1, cloud))
        const gnd = TSL.mix(TSL.vec3(0.101, 0.134, 0.155), TSL.vec3(0.148, 0.089, 0.062), sunset)
        const sp = noon.mul(noon), sp4 = sp.mul(sp)
        return TSL.mix(gnd, amb.add(TSL.mix(TSL.vec3(0.39, 0.30, 0.22), TSL.vec3(0.81, 0.29, 0.075), sunset).mul(sp4.mul(sp4).mul(sp4)).mul(TSL.float(1).sub(cloud))), TSL.smoothstep(-0.16, 0.024, ray.y))
      }, {
        name: 'slDaylightProbe', type: 'vec3',
        inputs: [{ name: 'skyCol', type: 'vec3' }, { name: 'ray', type: 'vec3' }, { name: 'solar', type: 'vec3' }]
      })
      const districtSample = tslLocalFn(TSL, ([hit, ray, skyColor, night, ptY]) => {
        const distXZ = hit.g.mul(510)
        const intercept = ptY.add(distXZ.mul(ray.y).div(TSL.max(0.1, TSL.length(ray.xz))))
        const roofline = hit.r.mul(127.5)
        const cover = TSL.smoothstep(-1, 1, roofline.sub(intercept)).mul(TSL.step(0.01, hit.g))
        const rim = TSL.smoothstep(0.02, 0.15, TSL.min(hit.b, TSL.float(1).sub(hit.b)))
        const strip = TSL.float(0.5).add(TSL.cos(hit.b.mul(37)).mul(0.5))
        const band = TSL.float(0.5).add(TSL.cos(intercept.mul(4.3)).mul(0.5))
        const refl = TSL.vec3(skyColor).toVar()
        TSL.If(night.greaterThan(0.58), () => {
          const clad = TSL.mix(TSL.vec3(0.046, 0.097, 0.136), TSL.vec3(0.28, 0.31, 0.36), hit.a).mul(TSL.float(0.43).add(rim.mul(0.19)).add(strip.mul(0.09)).add(band.mul(0.12))).mul(TSL.float(1).sub(night.mul(0.84))).add(TSL.vec3(0.22, 0.14, 0.09).mul(night.mul(strip).mul(band).mul(hit.a)))
          refl.assign(TSL.mix(skyColor, TSL.mix(TSL.vec3(0.028, 0.067, 0.091), clad, TSL.smoothstep(-1, 2, intercept)), cover.mul(TSL.float(1).sub(TSL.float(0.069).add(distXZ.mul(0.0012))))))
        })
        TSL.If(night.lessThan(0.95), () => {
          const sill = TSL.max(0, intercept).div(TSL.max(0.5, roofline))
          const downdraft = TSL.float(1).sub(TSL.abs(hit.b.sub(0.5)).mul(0.86))
          const body = TSL.mix(TSL.mix(TSL.vec3(0.132, 0.182, 0.201), TSL.vec3(0.088, 0.115, 0.169), hit.a).mul(0.42), TSL.mix(TSL.vec3(0.312, 0.401, 0.462), TSL.vec3(0.39, 0.251, 0.152), TSL.smoothstep(0.14, 0.72, night)), TSL.smoothstep(0.12, 0.98, sill).mul(hit.a.mul(0.32).add(0.60)))
            .mul(TSL.float(0.83).add(rim.mul(0.19)).add(strip.mul(0.061)).add(band.mul(0.027))).mul(downdraft)
          const bodyC = TSL.mix(body, TSL.vec3(0.13, 0.169, 0.19), TSL.smoothstep(0.13, 0.93, uClimate.x).mul(0.47))
          const day = TSL.mix(skyColor, bodyC, cover.mul(TSL.smoothstep(-2.59, 0.3, intercept)).mul(TSL.float(1).sub(TSL.clamp(TSL.float(0.037).add(distXZ.mul(0.00087)), 0, 0.48))))
          refl.assign(TSL.mix(day, refl, TSL.smoothstep(0.58, 0.95, night)))
        })
        return refl
      }, {
        name: 'slDistrictSample', type: 'vec3',
        inputs: [
          { name: 'hit', type: 'vec4' }, { name: 'ray', type: 'vec3' },
          { name: 'skyColor', type: 'vec3' }, { name: 'night', type: 'float' }, { name: 'ptY', type: 'float' }
        ]
      })
      const reflectedCity = uDistrict ? tslLocalFn(TSL, ([ray, skyColor, az, night, kind, pt]) => {
        const probeSl = TSL.clamp(TSL.floor(pt.xz.div(120).add(TSL.vec2(5, 4))), TSL.vec2(0), TSL.vec2(9, 7))
        const row = probeSl.x.add(probeSl.y.mul(10)).add(0.5)
        const viewRow = row.toVar()
        TSL.If(kind.greaterThan(5.5).and(night.lessThan(0.81)), () => {
          for (const [id, rVal] of SOURCE_VIEWS) {
            TSL.If(TSL.abs(kind.sub(id)).lessThan(0.1), () => { viewRow.assign(rVal) })
          }
        })
        const col = districtSample(uDistrict.sample(TSL.vec2(az, viewRow.div(93))).level(0), ray, skyColor, night, pt.y).toVar()
        TSL.If(night.greaterThan(0.28).and(viewRow.notEqual(row)), () => {
          col.assign(TSL.mix(col, districtSample(uDistrict.sample(TSL.vec2(az, row.div(93))).level(0), ray, skyColor, night, pt.y), TSL.smoothstep(0.28, 0.81, night)))
        })
        TSL.If(uDetail.lessThan(0.5), () => { col.assign(TSL.mix(col, skyColor, TSL.smoothstep(0.28, 0.81, night))) })
        return col
      }, {
        name: 'slReflectedCity', type: 'vec3',
        inputs: [
          { name: 'ray', type: 'vec3' }, { name: 'skyColor', type: 'vec3' }, { name: 'az', type: 'float' },
          { name: 'night', type: 'float' }, { name: 'kind', type: 'float' }, { name: 'pt', type: 'vec3' }
        ]
      }) : (ray, skyColor) => skyColor
      const surfaceBounce = uLots ? tslLocalFn(TSL, ([ray, image, direction, ptV]) => {
        const out = TSL.vec3(image).toVar()
        TSL.If(ray.y.lessThanEqual(-0.015).and(uClimate.y.lessThan(0.95)), () => {
          const travel = ptV.y.add(2.6).div(ray.y.negate())
          TSL.If(travel.greaterThanEqual(0).and(travel.lessThanEqual(712)), () => {
            const pt = ptV.xz.add(ray.xz.mul(travel))
            const pos = pt.div(TSL.vec2(LOT_SPAN_X, LOT_SPAN_Z)).add(0.5)
            TSL.If(TSL.max(TSL.abs(pos.x.sub(0.5)), TSL.abs(pos.y.sub(0.5))).lessThanEqual(0.49999), () => {
              const data = uLots.sample(pos).level(0).rg
              const mask = data.g.mul(TSL.float(1).sub(TSL.smoothstep(0.001, 0.023, data.r)))
              const grazing = TSL.smoothstep(-0.49, -0.025, ray.y)
              const lit = TSL.max(0, TSL.dot(TSL.vec3(ray.x, ray.y.negate(), ray.z), direction))
              const sunset = TSL.smoothstep(0.19, 0.70, uClimate.y)
              const sea = TSL.mix(
                TSL.mix(TSL.mix(TSL.vec3(0.018, 0.093, 0.123), TSL.vec3(0.177, 0.372, 0.409), grazing), TSL.mix(TSL.vec3(0.054, 0.062, 0.093), TSL.vec3(0.39, 0.137, 0.071), grazing), sunset)
                  .add(TSL.mix(TSL.vec3(1, 0.89, 0.69), TSL.vec3(1, 0.44, 0.21), sunset).mul(TSL.pow(lit, 26)).mul(0.52).mul(TSL.float(1).sub(uClimate.x))),
                TSL.vec3(0.043, 0.082, 0.11), uClimate.x.mul(0.83))
              out.assign(TSL.mix(image, sea, mask.mul(TSL.float(1).sub(TSL.smoothstep(475, 705, travel))).mul(TSL.float(1).sub(TSL.smoothstep(0.72, 0.95, uClimate.y)))))
            })
          })
        })
        return out
      }, {
        name: 'slSurfaceBounce', type: 'vec3',
        inputs: [
          { name: 'ray', type: 'vec3' }, { name: 'image', type: 'vec3' },
          { name: 'direction', type: 'vec3' }, { name: 'ptV', type: 'vec3' }
        ]
      }) : (ray, image) => image
      const ortho = (uAerial && uAerialArea) ? tslLocalFn(TSL, ([point, base, strength]) => {
        const uv = point.sub(uAerialArea.xy).div(TSL.max(uAerialArea.zw, TSL.vec2(0.001)))
        const gap = TSL.float(0.5).sub(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))))
        const survey = TSL.clamp(uAerial.sample(TSL.vec2(uv.x, TSL.float(1).sub(uv.y))).level(0).rgb.mul(TSL.vec3(1.31, 1.17, 1.04)), TSL.vec3(0.021), TSL.vec3(0.62))
        return TSL.select(uAerialArea.z.greaterThan(0).and(strength.greaterThan(0.005)).and(gap.greaterThan(0)), TSL.mix(base, survey, strength.mul(TSL.smoothstep(0, 0.015, gap))), base)
      }, {
        name: 'slOrtho', type: 'vec3',
        inputs: [{ name: 'point', type: 'vec2' }, { name: 'base', type: 'vec3' }, { name: 'strength', type: 'float' }]
      }) : (point, base) => base
      const sampleLot = uLots ? tslLocalFn(TSL, ([p]) => {
        const uv = p.div(TSL.vec2(LOT_SPAN_X, LOT_SPAN_Z)).add(0.5)
        const at = TSL.ivec2(TSL.floor(TSL.clamp(uv, TSL.vec2(0), TSL.vec2(0.99999)).mul(TSL.vec2(2048, 1536))))
        const cell = TSL.textureLoad(uLots, at, 0).rg
        const inside = TSL.step(TSL.max(TSL.abs(uv.x.sub(0.5)), TSL.abs(uv.y.sub(0.5))), 0.5)
        return TSL.vec2(cell.x.mul(127.5).mul(inside).sub(3.0), TSL.select(cell.x.greaterThan(0), cell.y, 0.0))
      }, { name: 'slSampleLot', type: 'vec2', inputs: [{ name: 'p', type: 'vec2' }] }) : () => TSL.vec2(0)
      const nearbyReflection = uLots ? tslLocalFn(TSL, ([ray, n, distant, range, ptV]) => {
        const ownId = sampleLot(ptV.xz.sub(n.xz.mul(0.55))).y
        const reach = TSL.select(uDetail.greaterThan(1.5), 116.0, 43.0)
        const out = TSL.vec3(distant).toVar()
        TSL.If(range.lessThan(reach).and(uDetail.greaterThanEqual(0.5)), () => {
          const strength = TSL.float(1).sub(TSL.smoothstep(reach.mul(0.56), reach, range))
          const stepLen = TSL.float(0.74).toVar(), start = ptV.add(n.mul(0.56))
          const hit = TSL.vec2(0).toVar(), found = TSL.float(0).toVar(), loc = start.toVar()
          TSL.Loop(12, () => {
            loc.assign(start.add(ray.mul(stepLen)))
            hit.assign(sampleLot(loc.xz))
            TSL.If(hit.x.greaterThan(loc.y).and(hit.x.greaterThan(-0.5)).and(TSL.abs(hit.y.sub(ownId)).greaterThan(0.004)), () => {
              found.assign(1.0); TSL.Break()
            })
            TSL.If(loc.y.lessThan(-0.1).or(loc.y.greaterThan(106)), () => { TSL.Break() })
            stepLen.mulAssign(1.55)
          })
          const night = uClimate.y
          const gnd = TSL.mix(TSL.vec3(0.13, 0.15, 0.16), TSL.vec3(0.22, 0.21, 0.18), TSL.float(0.5).add(TSL.cos(loc.x.mul(0.73)).mul(0.5))).toVar()
          TSL.If(found.lessThan(0.5).and(ray.y.lessThan(-0.115)), () => {
            gnd.assign(ortho(ptV.xz.add(ray.xz.mul(ptV.y.add(1).div(ray.y.negate()))), gnd, TSL.float(0.8)))
          })
          gnd.mulAssign(TSL.float(1).sub(night.mul(0.91)).mul(TSL.float(0.49).add(TSL.smoothstep(0, 16, ptV.y).mul(0.58))))
          TSL.If(found.lessThan(0.5), () => {
            out.assign(TSL.mix(distant, gnd, strength.mul(TSL.mix(0.23, 0.62, TSL.smoothstep(0.69, 0.96, night))).mul(TSL.float(1).sub(TSL.smoothstep(-0.85, -0.11, ray.y)))))
          }).Else(() => {
            const a = stepLen.div(1.55).toVar(), b = stepLen.toVar()
            TSL.Loop(3, () => {
              const tm = a.add(b).mul(0.5), q = start.add(ray.mul(tm)), other = sampleLot(q.xz)
              TSL.If(other.x.greaterThan(q.y).and(TSL.abs(other.y.sub(hit.y)).lessThan(0.002)), () => { b.assign(tm) }).Else(() => { a.assign(tm) })
            })
            loc.assign(start.add(ray.mul(b)))
            const coord = TSL.vec2(loc.x.sub(loc.z.mul(0.57)).mul(1.78), hit.x.sub(loc.y).mul(1.38))
            const p = TSL.abs(TSL.fract(coord).sub(0.5)), grid = TSL.smoothstep(0.27, 0.46, TSL.max(p.x, p.y)), id = hit.y
            const clad = TSL.mix(TSL.mix(TSL.vec3(0.043, 0.078, 0.096), TSL.vec3(0.159, 0.22, 0.23), id), TSL.mix(TSL.vec3(0.14, 0.16, 0.17), TSL.vec3(0.56, 0.49, 0.39), id), grid).toVar()
            const lit = hash21(TSL.vec2(TSL.floor(coord.x.div(3)), TSL.floor(coord.y).add(id)))
            clad.mulAssign(TSL.float(1).sub(night.mul(0.90)).mul(TSL.float(1).sub(uClimate.x.mul(0.67))))
            clad.addAssign(TSL.vec3(0.73, 0.6, 0.42).mul(night).mul(TSL.float(1).sub(grid)).mul(TSL.smoothstep(0.72, 0.94, lit)))
            clad.mulAssign(TSL.float(0.48).add(TSL.smoothstep(0, 19, loc.y).mul(0.52)))
            if (uNeon && uNeonArea) {
              TSL.If(night.greaterThan(0.24).and(loc.y.lessThan(6)).and(uNeonArea.z.greaterThan(0)), () => {
                const st = loc.xz.sub(ray.xz.mul(0.82)).sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
                TSL.If(TSL.max(TSL.abs(st.x.sub(0.5)), TSL.abs(st.y.sub(0.5))).lessThan(0.5), () => {
                  clad.addAssign(uNeon.sample(st).level(0).rgb.mul(night).mul(TSL.float(1).sub(TSL.smoothstep(1.5, 6, loc.y))).mul(TSL.float(0.27).add(grid.mul(0.65))))
                })
              })
            }
            TSL.If(night.lessThan(0.95), () => {
              const up = TSL.smoothstep(-0.9, TSL.max(1, hit.x), loc.y)
              const sky = TSL.mix(TSL.vec3(0.106, 0.168, 0.213), TSL.vec3(0.223, 0.169, 0.132), TSL.smoothstep(0.15, 0.70, night))
              clad.assign(TSL.mix(clad, TSL.mix(clad, sky.mul(TSL.float(0.73).add(up.mul(0.58)).add(TSL.max(0, TSL.dot(ray.xz, uSun.xz).negate()).mul(0.67))), TSL.float(0.36).add(up.mul(0.30))), TSL.float(1).sub(TSL.smoothstep(0.42, 0.95, night))))
            })
            out.assign(TSL.mix(distant, clad, TSL.float(1).sub(TSL.smoothstep(23, 88, b)).mul(strength).mul(0.91)))
          })
        })
        return out
      }, {
        name: 'slNearbyRefl', type: 'vec3',
        inputs: [
          { name: 'ray', type: 'vec3' }, { name: 'n', type: 'vec3' },
          { name: 'distant', type: 'vec3' }, { name: 'range', type: 'float' }, { name: 'ptV', type: 'vec3' }
        ]
      }) : (ray, n, distant) => distant
      const nfSkyline = TSL.Fn(([ray, height, seed]) => {
        const above = TSL.smoothstep(-0.19, 0.32, ray.y)
        const warm = TSL.smoothstep(-0.71, 0.63, ray.x.mul(0.69).sub(ray.z.mul(0.74)).add(seed.sub(0.5).mul(0.35)))
        const hor = TSL.max(0, TSL.float(1).sub(TSL.abs(ray.y.add(0.041)).mul(4.71)))
        return TSL.mix(TSL.mix(TSL.vec3(0.009, 0.035, 0.061), TSL.vec3(0.037, 0.022, 0.021), warm), TSL.mix(TSL.vec3(0.011, 0.035, 0.069), TSL.vec3(0.042, 0.062, 0.084), warm), above)
          .mul(TSL.float(0.17).add(TSL.smoothstep(-0.9, 29, height).mul(0.32)))
          .add(TSL.mix(TSL.vec3(0.008, 0.021, 0.044), TSL.vec3(0.044, 0.021, 0.022), warm).mul(hor).mul(hor).mul(0.59))
      }).setLayout({
        name: 'slNfSkyline', type: 'vec3',
        inputs: [{ name: 'ray', type: 'vec3' }, { name: 'height', type: 'float' }, { name: 'seed', type: 'float' }]
      })
      const nfTenants = TSL.Fn(([uv, fw, seed, clockTime, hotel, variation]) => {
        const zone = TSL.mix(TSL.vec2(12, 4), TSL.vec2(7, 3), hotel)
        const cov = TSL.clamp(TSL.vec2(1).sub(fw.div(zone).mul(1.42)), 0, 1), wz = cov.x.mul(cov.y)
        const hz = hash21(TSL.floor(uv.div(zone)).add(TSL.vec2(seed.mul(37.3), hotel.mul(11.7))))
        const occ = TSL.mix(1.0, TSL.float(0.59).add(hz.mul(0.82)), wz)
        const tint = TSL.clamp(TSL.mix(0.28, 0.79, hotel).add(TSL.fract(seed.mul(31.3)).sub(0.5).mul(0.51)).add(TSL.fract(hz.mul(7.13)).sub(0.5).mul(0.53).mul(wz)), 0, 1)
        const cool = TSL.vec3(0.49, 0.79, 1.23), warm = TSL.vec3(1.36, 0.57, 0.17), mean = TSL.mix(0.105, 0.088, hotel)
        const resY = TSL.float(1).sub(TSL.smoothstep(0.11, 0.67, fw.y))
        const floorID = TSL.floor(uv.y), fy = TSL.fract(uv.y)
        const fH = hash21(TSL.vec2(floorID, seed.mul(71.3).add(hotel.mul(19.1))))
        const pwr = occ.mul(TSL.mix(1.0, TSL.select(fH.lessThan(0.21), 0.071, TSL.float(0.54).add(fH.mul(0.87))), resY))
        const suiteW = TSL.mix(4.0, 1.0, hotel), suites = TSL.clamp(TSL.float(1).sub(fw.x.mul(1.54).div(suiteW)), 0, 1).mul(resY)
        const glass = nfLine(fy.sub(0.46), TSL.float(0.38), fw.y.mul(1.84))
        const grad = TSL.mix(1.0, glass.mul(TSL.float(1.81).sub(fy.mul(1.23))), TSL.float(1).sub(TSL.smoothstep(0.12, 0.46, fw.y)))
        const id = TSL.vec2(TSL.floor(uv.x.add(TSL.floor(TSL.fract(fH.mul(17.3)).mul(suiteW))).div(suiteW)), floorID)
        const hr = hash21(id.add(TSL.vec2(seed.mul(53.7), hotel.mul(29.3))))
        const blind = hash21(id.add(TSL.vec2(seed.mul(91.1).add(17.3), 41.7)))
        const drop = TSL.float(0.08).add(TSL.max(0, blind.sub(0.32)).mul(0.74 / 0.68))
        const band = TSL.smoothstep(drop.sub(fw.y), drop.add(fw.y), fy)
        const prof = TSL.mix(TSL.float(1).sub(drop.mul(0.70)), grad.mul(TSL.mix(TSL.mix(0.23, 0.14, hotel), 1.0, band)), TSL.float(1).sub(TSL.smoothstep(0.07, 0.42, fw.y)))
        const troffer = nfLine(fy.sub(0.207), TSL.float(0.044), fw.y.mul(1.84)).mul(TSL.smoothstep(0.05, 0.35, band))
        const emit = TSL.float(0.35).add(TSL.fract(hr.mul(11.37)).mul(0.32)).mul(prof).add(troffer.mul(0.5))
        const lit = pwr.mul(0.377), pas = pwr.mul(0.48)
        const a = TSL.select(hr.lessThan(lit), emit, TSL.select(hr.lessThan(pas), grad.mul(0.115), 0.003))
        const b = TSL.select(TSL.fract(hr.add(0.5)).lessThan(lit), emit, TSL.select(TSL.fract(hr.add(0.5)).lessThan(pas), grad.mul(0.115), 0.003))
        const trig = TSL.abs(TSL.fract(clockTime.div(234).add(blind.mul(47.19))).sub(0.5))
        const lights = TSL.mix(a, b, TSL.select(TSL.fract(blind.mul(13.73)).lessThan(0.16), TSL.smoothstep(0.22, 0.262, trig), 0))
          .mul(TSL.mix(1.0, TSL.float(0.71).add(variation.mul(0.58)), TSL.float(1).sub(TSL.smoothstep(0.11, 0.67, fw.x)).mul(resY)))
        return TSL.mix(cool, warm, TSL.clamp(tint.add(TSL.fract(hr.mul(31.17)).sub(0.5).mul(TSL.mix(0.81, 0.46, hotel)).mul(suites)), 0, 1))
          .mul(TSL.mix(pwr.mul(mean).mul(grad), lights, suites))
      }).setLayout({
        name: 'slNfTenants', type: 'vec3',
        inputs: [
          { name: 'uv', type: 'vec2' }, { name: 'fw', type: 'vec2' }, { name: 'seed', type: 'float' },
          { name: 'clockTime', type: 'float' }, { name: 'hotel', type: 'float' }, { name: 'variation', type: 'float' }
        ]
      })
      const roomUV = (point, tile) => {
        const st = TSL.clamp(point, TSL.vec2(0), TSL.vec2(1)).mul(0.96).add(0.02)
        return TSL.vec2(tile.x.add(1).sub(st.x).mul(0.25), TSL.float(1).sub(tile.y.add(st.y).mul(0.125)))
      }
      const reflectedOr = (refl, rm, blind, lowered, total, tint, tier, cosine) =>
        refl.add(TSL.mix(rm, blind, lowered).mul(TSL.vec3(1).sub(total)).mul(TSL.mix(TSL.vec3(0.92, 1, 0.96), tint, 0.25).mul(TSL.mix(0.47, 0.32, tier).mul(TSL.float(0.76).add(cosine.mul(0.24))))))
      const sunGlass = tslLocalFn(TSL, ([ext, interior, coating, uv, fw, ray, nv, ndl, seed, pane, litSun, wet]) => {
        const out = TSL.vec3(0).toVar()
        // On coarseMobile q<=1 (uMobileDiet > 0.5), switch distant panes (fw.y > 0.16) to the
        // lightweight Fresnel branch while preserving full crisp detail on close-up buildings.
        const fastPath = uDetail.lessThan(0.5).or(fw.y.greaterThan(0.29)).or(uMobileDiet.greaterThan(0.5).and(fw.y.greaterThan(0.16)))
        TSL.If(fastPath, () => {
          const ang = TSL.float(1).sub(nv), fr = ang.mul(ang).mul(ang)
          out.assign(ext.mul(TSL.mix(coating.mul(TSL.float(0.28).add(seed.mul(0.13))), TSL.vec3(0.89), fr)).add(TSL.mix(interior, TSL.vec3(TSL.float(0.043).add(ndl.mul(litSun).mul(0.072))), 0.35).mul(TSL.float(0.32).sub(fr.mul(0.25)))))
        }).Else(() => {
          const floorVis = TSL.float(1).sub(TSL.smoothstep(0.06, 0.36, fw.y))
          const paneVis = TSL.float(1).sub(TSL.smoothstep(0.035, 0.22, TSL.max(fw.x, fw.y)))
          const sunlight = ndl.mul(litSun), lvl = TSL.floor(uv.y)
          const story = hash21(TSL.vec2(lvl.add(13.7), seed.mul(53.1).add(7.3))).sub(0.5)
          const zone = hash21(TSL.vec2(TSL.floor(lvl.mul(0.25)).add(3.1), seed.mul(29.7).add(19.3))).sub(0.5)
          const shift = TSL.mix(story, zone, 0.45).mul(floorVis), choice = pane.sub(0.5).mul(paneVis)
          const tilt = story.mul(0.045).mul(floorVis).add(choice.mul(0.065))
          const cosine = TSL.clamp(nv.add(tilt), 0.03, 1.0)
          const rough = TSL.clamp(TSL.mix(0.042, 0.125, TSL.fract(seed.mul(7.31))).add(shift.mul(0.055)).add(choice.mul(0.045)).mul(TSL.float(1).sub(wet.mul(0.58))), 0.018, 0.22)
          const x = TSL.float(1).sub(cosine), x3 = x.mul(x).mul(x)
          const outer = TSL.mix(TSL.mix(0.045, 0.024, wet), TSL.float(0.95).sub(rough.mul(0.85)), TSL.mix(x3.mul(x).mul(x), x3, 0.22))
          const lum = TSL.dot(coating, TSL.vec3(0.2126, 0.7152, 0.0722))
          const tint = TSL.clamp(coating.div(TSL.max(lum, 0.25)), TSL.vec3(0.57), TSL.vec3(1.37))
          const tier = TSL.clamp(lum.sub(0.5).mul(0.65).add(seed.mul(0.55)), 0, 1)
          const inner = TSL.min(tint.mul(TSL.mix(TSL.vec3(1), TSL.vec3(0.91, 1.015, 1.07), cosine.mul(x).mul(2.6))).mul(TSL.mix(TSL.mix(0.162, 0.311, tier), 0.70, x3.mul(0.65))).mul(TSL.float(1).add(shift.mul(0.083)).add(choice.mul(0.093))), TSL.vec3(0.75))
          const total = outer.add(TSL.float(1).sub(outer).mul(TSL.float(1).sub(outer)).mul(inner).div(TSL.vec3(1).sub(inner.mul(outer))))
          const refl = ext.mul(total).mul(TSL.float(1).add(tilt.mul(TSL.float(1.1).add(TSL.float(1.9).div(TSL.float(1).add(ray.y.mul(ray.y).mul(7))))))).mul(TSL.float(1).sub(rough.mul(0.38)))
          const drop = TSL.clamp(TSL.mix(0.23, 0.53, TSL.fract(seed.mul(3.71))).add(sunlight.mul(0.14)).add(shift.mul(0.38)).add(choice.mul(0.72)), 0, 0.87)
          const aa = TSL.max(fw.y.mul(1.35), 0.021)
          const lowered = TSL.mix(drop, TSL.float(1).sub(TSL.smoothstep(drop.sub(aa), drop.add(aa), TSL.fract(uv.y))), floorVis)
          const slat = TSL.abs(TSL.fract(uv.y.mul(9)).mul(2).sub(1)).sub(0.5).mul(0.42).mul(TSL.float(1).sub(TSL.smoothstep(0.004, 0.031, fw.y)))
          const rm = TSL.mix(TSL.vec3(TSL.float(0.026).add(litSun.mul(0.015))), interior, TSL.mix(0.21, 1.0, paneVis))
          const blind = TSL.vec3(0.025, 0.028, 0.032).add(TSL.vec3(0.137, 0.123, 0.097).mul(sunlight)).add(rm.mul(0.22)).mul(TSL.float(1).add(slat)).mul(TSL.float(1).add(zone.mul(0.21).mul(floorVis)))
          out.assign(reflectedOr(refl, rm, blind, lowered, total, tint, tier, cosine))
        })
        return out
      }, {
        name: 'slSunGlass', type: 'vec3',
        inputs: [
          { name: 'ext', type: 'vec3' }, { name: 'interior', type: 'vec3' }, { name: 'coating', type: 'vec3' },
          { name: 'uv', type: 'vec2' }, { name: 'fw', type: 'vec2' }, { name: 'ray', type: 'vec3' },
          { name: 'nv', type: 'float' }, { name: 'ndl', type: 'float' }, { name: 'seed', type: 'float' },
          { name: 'pane', type: 'float' }, { name: 'litSun', type: 'float' }, { name: 'wet', type: 'float' }
        ]
      })
      const brPulse = (x, w, fw) => {
        const xf = TSL.fract(x), a = xf.sub(fw.mul(0.5)), b = xf.add(fw.mul(0.5))
        return TSL.floor(b).mul(w).add(TSL.min(TSL.fract(b), w)).sub(TSL.floor(a).mul(w).add(TSL.min(TSL.fract(a), w))).div(fw)
      }
      const brNoise = TSL.Fn(([q]) => {
        const i = TSL.floor(q), f0 = TSL.fract(q), f = f0.mul(f0).mul(TSL.vec2(3).sub(f0.mul(2)))
        const i1 = i.add(1)
        const c0 = i.sub(TSL.floor(i.div(512)).mul(512)), c1 = i1.sub(TSL.floor(i1.div(512)).mul(512))
        return TSL.mix(TSL.mix(hash21(c0), hash21(TSL.vec2(c1.x, c0.y)), f.x), TSL.mix(hash21(TSL.vec2(c0.x, c1.y)), hash21(c1), f.x), f.y)
      }).setLayout({ name: 'slBrNoise', type: 'float', inputs: [{ name: 'q', type: 'vec2' }] })
      const plateCov = (x, hw, px) => TSL.smoothstep(px.negate(), px, hw.sub(x)).sub(TSL.smoothstep(px.negate(), px, hw.negate().sub(x)))
      const unionCov = (a) => a.x.add(a.y).sub(a.x.mul(a.y))

      const fallbackMap = makeDummy()
      const mat = new WebGPU.MeshLambertNodeMaterial({ map: map ?? fallbackMap, side: DoubleSide, alphaTest: 0.42, fog: true })
      mat.customProgramCacheKey = () => 'harbour-survey-v15-' + interiors + '-' + lots
      // CRITICAL: All 20+ HK survey districts (and fallingSurvey collapse slots) share one
      // customProgramCacheKey so WebGPU compiles ONE WGSL pipeline. Using materialReference('map', 'texture')
      // binds each rendered object's own `material.map` per draw call instead of closing over
      // District #1's `mat` (which caused cross-district atlas bleed and mipLevelCount crashes on eviction).
      const texNode = TSL.materialReference('map', 'texture')
      texNode.reference = mat
      texNode.setNodeType('texture')
      texNode.reference = null
      const baseTexNode = TSL.nodeObject(texNode.node)
      const sampleMapLod0 = (uvNode) => baseTexNode.sample(uvNode).level(0)
      // normalize(vec2(0)) is NaN in WGSL/MSL; a flat roof normal must yield a zero tangent instead.
      const safeDir2 = (v) => v.div(TSL.max(TSL.length(v), 1e-4))
      const evalSurvey = tslLocalFn(TSL, ([samp, texels, fp3, ptV, surveyV, nrmV, frontF]) => {
        const fwY = fp3.y
        const ao = surveyV.x, seed = surveyV.y, kind = surveyV.z
        const jardine = TSL.abs(kind.sub(17)).lessThan(0.1).and(ptV.y.greaterThan(1.48)).and(ptV.y.lessThan(32.52))
        const albedo = TSL.select(jardine, TSL.mix(samp.rgb, TSL.vec3(0.255, 0.272, 0.294), 0.87), samp.rgb)
        const wet = uClimate.w, night = uClimate.y, cloud = uClimate.x
        const evening = TSL.smoothstep(0.17, 0.7, night)
        const dark = TSL.smoothstep(0.66, 1.0, night)
        const dusk = TSL.smoothstep(0.42, 0.92, night)
        const daylight = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, night))
        const lamp = evening.mul(TSL.float(0.25).add(dark.mul(0.75)))
        // Zero-length survey normals (degenerate triangles) must never poison the facade with NaN black.
        const n = nrmV.div(TSL.max(TSL.length(nrmV), 1e-4))
        const view = TSL.normalize(ptV.sub(TSL.cameraPosition))
        const facing = TSL.max(0.04, TSL.abs(TSL.dot(n, view)))
        const fresnel = TSL.pow(TSL.float(1).sub(facing), 3.0)
        const range = TSL.length(ptV.sub(TSL.cameraPosition))
        const height = TSL.max(ptV.y.add(1), 0)
        const wall = TSL.float(1).sub(TSL.smoothstep(0.05, 0.39, TSL.abs(n.y))).toVar()
        const pavement = TSL.smoothstep(0.54, 0.98, n.y)
        const brightness = TSL.dot(albedo, TSL.vec3(0.2126, 0.7152, 0.0722))
        const ifc = TSL.abs(kind.sub(6)).lessThan(0.1)
        const bank = TSL.abs(kind.sub(9)).lessThan(0.1)
        const icc = TSL.abs(kind.sub(10)).lessThan(0.1)
        const atelier = TSL.abs(kind.sub(11)).lessThan(0.1)
        const mplus = TSL.abs(kind.sub(12)).lessThan(0.1)
        const centre = TSL.abs(kind.sub(13)).lessThan(0.1)
        const plaza = TSL.abs(kind.sub(14)).lessThan(0.1)
        const hall = TSL.abs(kind.sub(8)).lessThan(0.1)
        const admiralty = kind.greaterThan(18.5).and(kind.lessThan(21.5))
        const hsbc = TSL.abs(kind.sub(18)).lessThan(0.1)
        const hotel = TSL.abs(kind.sub(3)).lessThan(0.1)
        const hotelEast = hotel.and(TSL.abs(seed.sub(8 / 255)).lessThan(0.001)).and(TSL.max(TSL.abs(ptV.x.sub(146.6)), TSL.abs(ptV.z.sub(213))).lessThan(6.76)).and(ptV.y.greaterThan(9))
        const exchange = TSL.abs(kind.sub(16)).lessThan(0.1)
        const market = TSL.abs(kind.sub(22)).lessThan(0.1)
        const feature = TSL.abs(kind.sub(7)).lessThan(0.1).or(market).or(TSL.abs(kind.sub(23)).lessThan(0.1)).or(TSL.abs(kind.sub(24.5)).lessThan(0.6))
        const tower = kind.greaterThan(4.5).and(feature.not()).and(hall.not())
        const sunLitEst = TSL.max(0, TSL.dot(n, uSun)).mul(TSL.float(1).sub(cloud.mul(0.85))).mul(daylight)
        const ambEst = TSL.mix(TSL.vec3(0.35, 0.42, 0.52), TSL.vec3(0.04, 0.06, 0.11), night)
        const col = albedo.mul(ao).mul(TSL.float(0.8).add(ao.mul(0.12))).mul(TSL.float(1).sub(wet.mul(pavement).mul(0.11))).toVar()
        const em = albedo.mul(TSL.vec3(0.09, 0.13, 0.18)).mul(TSL.float(0.6).add(ao.mul(0.4))).mul(TSL.float(1).sub(night.mul(0.93)))
          .add(albedo.mul(lamp).mul(TSL.exp(height.mul(-0.44))).mul(TSL.vec3(0.61, 0.30, 0.11)))
          .add(albedo.mul(uClimate.z).mul(TSL.vec3(0.48, 0.59, 0.85))).toVar()
        const done = TSL.float(0).toVar()
        const mixOut = (target, k) => {
          const w = TSL.clamp(k, 0, 1)
          col.mulAssign(TSL.float(1).sub(w))
          em.assign(em.mul(TSL.float(1).sub(w)).add(target.mul(w)))
        }
        const setOut = (target) => { col.assign(TSL.vec3(0)); em.assign(target); done.assign(1) }
        const estBase = () => col.mul(ambEst.add(TSL.vec3(1.15, 1.02, 0.85).mul(sunLitEst))).add(em)
        TSL.If(frontF.lessThan(0.5), () => {
          const floorF = TSL.fract(ptV.y.div(0.88))
          const slab = TSL.float(1).sub(TSL.smoothstep(0, 0.11, TSL.abs(floorF.sub(0.5))))
          const bay = TSL.float(1).sub(TSL.smoothstep(0, 0.09, TSL.abs(TSL.fract(ptV.x.add(ptV.z).mul(0.52)).sub(0.5))))
          const grime = hash21(TSL.floor(TSL.vec2(ptV.x.add(ptV.z), ptV.y).mul(3.5)))
          const soot = hash21(TSL.floor(TSL.vec2(ptV.x.mul(1.3).sub(ptV.z), ptV.y.mul(1.7)).mul(1.4)))
          const frame = TSL.max(slab, bay.mul(0.78))
          const nightFade = TSL.float(1).sub(TSL.smoothstep(0.28, 0.81, night).mul(0.68))
          const cavity = TSL.vec3(0.018, 0.020, 0.024).mul(TSL.float(0.75).add(soot.mul(0.45)))
          const concrete = TSL.vec3(0.048, 0.045, 0.042).mul(TSL.float(0.68).add(grime.mul(0.52)))
          setOut(TSL.mix(cavity, concrete, frame).mul(nightFade))
        })
        // surveyDiffuse daylight rebalancing on walls + close-up architectural micro-grain on non-glass concrete/cladding
        TSL.If(done.lessThan(0.5).and(daylight.greaterThan(0)).and(wall.greaterThan(0.01)).and(mplus.not()).and(feature.not()), () => {
          const lift = TSL.float(0.56).add(TSL.smoothstep(0, 23, ptV.y).mul(0.44))
          const late = TSL.smoothstep(0.05, 0.70, night)
          const skyD = TSL.mix(TSL.vec3(0.204, 0.271, 0.334), TSL.vec3(0.16, 0.151, 0.172), late)
          const sunD = TSL.mix(TSL.vec3(1.26, 1.124, 0.932), TSL.vec3(1.44, 0.704, 0.357), late)
          const microClose = TSL.float(1).sub(TSL.smoothstep(0.30, 0.88, texels)).mul(TSL.float(1).sub(TSL.smoothstep(18, 46, range))).mul(TSL.step(0.5, uDetail))
          const chromaWall = TSL.max(albedo.r, TSL.max(albedo.g, albedo.b)).sub(TSL.min(albedo.r, TSL.min(albedo.g, albedo.b)))
          const matteMask = microClose.mul(TSL.float(1).sub(TSL.smoothstep(0.07, 0.19, chromaWall))).mul(TSL.smoothstep(0.24, 0.48, brightness))
          const fwMicro = TSL.max(TSL.max(fp3.x, fp3.z), fp3.y)
          const grainBand = TSL.float(1).sub(TSL.smoothstep(0.004, 0.028, fwMicro))
          const tWall = safeDir2(TSL.vec2(n.z, n.x.negate()))
          const uvMicro = TSL.vec2(TSL.dot(tWall, ptV.xz), ptV.y).mul(28.0)
          const gi = TSL.floor(uvMicro), gf = TSL.fract(uvMicro), gs = gf.mul(gf).mul(TSL.vec2(3).sub(gf.mul(2)))
          const gVal = TSL.mix(TSL.mix(hash21(gi), hash21(gi.add(TSL.vec2(1, 0))), gs.x), TSL.mix(hash21(gi.add(TSL.vec2(0, 1))), hash21(gi.add(TSL.vec2(1, 1))), gs.x), gs.y)
          const fineGrain = gVal.sub(0.5).mul(0.065).mul(grainBand).mul(matteMask)
          const body = albedo.mul(TSL.float(1).add(fineGrain)).mul(skyD.mul(lift).add(sunD.mul(TSL.max(0, TSL.dot(n, uSun))).mul(TSL.float(1).sub(cloud.mul(0.87)))).add(TSL.max(0, TSL.dot(n.xz, TSL.vec2(-0.75, -0.59))).mul(lift).mul(0.062))).mul(ao)
          mixOut(body, daylight.mul(wall).mul(0.56))
        })
        if (uNeon && uNeonArea) {
          TSL.If(done.lessThan(0.5), () => {
            const nUV = ptV.xz.sub(uNeonArea.xy).div(TSL.max(uNeonArea.zw, TSL.vec2(0.001)))
            const nIn = TSL.step(0, uNeonArea.z.sub(0.01)).mul(TSL.step(TSL.max(TSL.abs(nUV.x.sub(0.5)), TSL.abs(nUV.y.sub(0.5))), 0.5)).mul(TSL.float(1).sub(TSL.step(7, ptV.y))).mul(TSL.float(1).sub(TSL.step(190, range)))
            em.addAssign(uNeon.sample(nUV).level(0).rgb.mul(nIn).mul(TSL.mix(0.063, 0.40, night)).mul(TSL.float(1).sub(TSL.smoothstep(1.45, 7, ptV.y))).mul(TSL.float(1).sub(TSL.smoothstep(115, 190, range))))
          })
        }
        // HKCEC roof standing seams + night lift + foyer soffit
        TSL.If(done.lessThan(0.5).and(hall).and(ptV.y.greaterThan(6.4)).and(ptV.z.lessThan(201)), () => {
          TSL.If(n.y.greaterThan(0.43), () => {
            const b = estBase()
            const d = ptV.xz.sub(TSL.vec2(134.04, 172.1))
            const local = TSL.vec2(TSL.dot(d, TSL.vec2(0.9972, -0.0744)), TSL.dot(d, TSL.vec2(0.0744, 0.9972)))
            const white = TSL.min(albedo.r, TSL.min(albedo.g, albedo.b))
            const panel = TSL.smoothstep(0.10, 0.43, white).mul(TSL.smoothstep(0.44, 0.81, n.y))
            const spread = TSL.float(1).add(TSL.smoothstep(3, 30, local.y.negate()).mul(0.24))
            const uvR = TSL.vec2(local.x.div(spread), local.y.add(local.x.mul(local.x).mul(0.018))).div(TSL.vec2(0.20, 1.58))
            const fwR = TSL.max(TSL.vec2(fp3.x, fp3.z).div(TSL.vec2(0.20, 1.58)).mul(0.57), TSL.vec2(0.001))
            const near = TSL.float(1).sub(TSL.smoothstep(0.19, 0.58, fwR.x))
            const seam = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(uvR).sub(0.5)))
            const joint = TSL.vec2(1).sub(TSL.smoothstep(TSL.vec2(0.016, 0.006).sub(fwR), TSL.vec2(0.016, 0.006).add(fwR), seam))
            const grain = hash21(TSL.floor(uvR)).sub(0.5)
            const skyR = TSL.mix(TSL.vec3(0.33, 0.61, 0.91), TSL.vec3(0.024, 0.084, 0.21), lamp)
            const rayR = TSL.reflect(view, n)
            const glint = TSL.pow(TSL.max(0, TSL.dot(rayR, uSun)), TSL.mix(73, 166, wet)).mul(TSL.float(1).sub(cloud)).mul(TSL.float(1).sub(night))
            const sheen = TSL.pow(TSL.float(1).sub(TSL.max(0.01, TSL.abs(TSL.dot(view, n)))), 3.0)
            const course = TSL.mod(uvR.x.add(4), 8).sub(4)
            const valley = nfLine(course, TSL.float(0.125), fwR.x.mul(2)), fold = nfLine(course.sub(0.16), TSL.float(0.055), fwR.x.mul(2)), ridge = nfLine(local.x, TSL.float(0.40), fwR.x.mul(0.4))
            const coat = b.mul(TSL.vec3(0.78, 0.82, 0.86)).add(skyR.mul(TSL.float(0.08).add(sheen.mul(0.44)).add(wet.mul(0.07)))).add(TSL.vec3(0.86, 0.66, 0.41).mul(glint).mul(TSL.float(0.52).add(near.mul(grain).mul(0.18)))).add(lamp.mul(TSL.vec3(0.014, 0.036, 0.065)))
              .mul(TSL.float(0.62).add(TSL.dot(n, TSL.vec3(-0.53, 0.66, 0.53)).mul(0.31))).mul(TSL.float(1).add(near.mul(grain.mul(0.14).sub(joint.x.mul(0.49)).sub(joint.y.mul(0.35))))).mul(TSL.float(1).sub(valley.mul(0.48)).sub(ridge.mul(0.19)))
              .add(fold.add(ridge.mul(0.21)).mul(TSL.mix(TSL.vec3(0.32, 0.36, 0.41), TSL.vec3(0.049, 0.088, 0.121), lamp)))
              .add(TSL.vec3(0.32, 0.147, 0.048).mul(lamp).mul(TSL.pow(TSL.float(1).sub(TSL.smoothstep(6.65, 9.7, ptV.y)), 2)))
            const fall = TSL.smoothstep(3, 16, TSL.abs(local.x))
            const kick = TSL.max(0, TSL.dot(rayR, TSL.vec3(-0.23, 0.89, 0.39)))
            const lift = TSL.mix(TSL.vec3(0.016, 0.033, 0.047), TSL.vec3(0.031, 0.053, 0.081), fall).add(TSL.vec3(0.12, 0.16, 0.18).mul(kick.mul(kick).mul(kick)))
            setOut(TSL.mix(b, coat, panel).add(lift.mul(TSL.smoothstep(0.32, 0.86, night)).mul(n.y).mul(0.61)))
          }).ElseIf(n.y.lessThan(-0.36), () => {
            const b = estBase()
            const d = ptV.xz.sub(TSL.vec2(134.04, 172.1))
            const qx = d.x.mul(0.9972).add(d.y.mul(-0.0744)), qy = d.x.mul(0.0744).add(d.y.mul(0.9972))
            const bay = qx.add(qy.mul(qy).mul(0.013))
            const px = TSL.max(0.002, fp3.x.add(TSL.abs(qy).mul(fp3.z).mul(0.026)))
            const seam = nfLine(TSL.mod(bay.add(0.16), 0.32).sub(0.16), TSL.float(0.011), px)
            const rib = nfLine(TSL.mod(bay.add(1.28), 2.56).sub(1.28), TSL.float(0.06), px)
            const wash = TSL.smoothstep(5, 11, ptV.y).mul(TSL.smoothstep(3, 23, qy.negate())).mul(TSL.float(0.18).add(TSL.smoothstep(-31, -20, qy).mul(TSL.float(0.32).add(TSL.abs(n.y).mul(0.68))).mul(0.82)))
            const fill = TSL.mix(TSL.vec3(0.052, 0.067, 0.085), TSL.vec3(0.32, 0.146, 0.061), evening)
            const lining = b.mul(0.64).add(fill.mul(TSL.float(0.12).add(wash.mul(0.88)))).add(TSL.vec3(0.28, 0.134, 0.049).mul(rib).mul(evening).mul(wash))
            setOut(TSL.mix(b, lining.mul(TSL.float(1).sub(seam.mul(0.31)).sub(rib.mul(0.35))), TSL.smoothstep(0.36, 0.62, n.y.negate())))
          })
        })
        // Central Plaza 4-band animated colour clock crown + tapered aerial
        TSL.If(done.lessThan(0.5).and(kind.greaterThan(13.5)).and(kind.lessThan(15.5)).and(ptV.y.greaterThan(52.1)), () => {
          const b = estBase(), y = ptV.y, w = TSL.max(0.021, fwY)
          const isPanel = kind.greaterThan(14.5)
          const gold = TSL.smoothstep(0.016, 0.19, albedo.r.sub(albedo.b))
          const shade = TSL.float(0.76).add(TSL.dot(n, TSL.vec3(0.52, 0.32, -0.78)).mul(0.24))
          const brass = TSL.vec3(1.0, 0.685, 0.264), silver = TSL.vec3(0.89, 0.96, 1.0)
          TSL.If(y.greaterThan(64.52), () => {
            setOut(b.add(TSL.mix(brass.mul(0.61), silver.mul(0.98), TSL.smoothstep(64.42, 64.99, y)).mul(lamp).mul(shade)))
          }).ElseIf(isPanel.or(y.greaterThan(60.78)), () => {
            const bands = TSL.vec4(61.24, 62.094, 62.948, 63.802)
            const mask = TSL.clamp(TSL.vec4(w.mul(0.5).add(0.296)).sub(TSL.abs(TSL.vec4(y).sub(bands))).div(w), 0, TSL.min(1, TSL.float(0.592).div(w)))
            const neon = plazaClock(TSL.float(0)).mul(mask.x).add(plazaClock(TSL.float(1)).mul(mask.y)).add(plazaClock(TSL.float(2)).mul(mask.z)).add(plazaClock(TSL.float(3)).mul(mask.w))
            TSL.If(isPanel.not(), () => {
              setOut(b.add(brass.mul(lamp).mul(shade).mul(TSL.float(0.19).add(brightness.mul(0.73)))).add(neon.mul(lamp).mul(0.083)))
            }).Else(() => {
              const side = TSL.abs(TSL.dot(TSL.vec2(n.z, n.x.negate()), ptV.xz.sub(TSL.vec2(147.179, 244.45))))
              const sep = TSL.max(TSL.float(1).sub(TSL.dot(mask, TSL.vec4(1))), TSL.smoothstep(0.35, 0.41, side))
              const paint = TSL.mix(TSL.vec3(0.012, 0.023, 0.038), brass.mul(0.43), sep).mul(shade)
              const pulse = neon.mul(TSL.float(1).sub(TSL.smoothstep(0.35, 0.41, side)))
              const close = TSL.float(1).sub(TSL.smoothstep(0.018, 0.06, w))
              setOut(paint.add(pulse.mul(TSL.mix(0.045, 0.93, lamp)).mul(TSL.float(1).add(close.mul(0.19).mul(TSL.cos(y.sub(61.24).mul(75)))))))
            })
          }).Else(() => {
            const lift = TSL.float(0.18).add(TSL.smoothstep(55.2, 56.6, y).mul(0.16)).mul(TSL.float(0.43).add(brightness.mul(1.75)))
            setOut(b.add(TSL.mix(silver.mul(lift), brass.mul(0.82), gold).mul(lamp).mul(shade)))
          })
        })
        TSL.If(done.lessThan(0.5).and(feature), () => { em.addAssign(albedo.mul(lamp).mul(TSL.vec3(0.35, 0.27, 0.16))) })
        // Two IFC crown blades
        TSL.If(done.lessThan(0.5).and(ifc).and(ptV.y.greaterThan(75.5)), () => {
          const rise = ptV.y.sub(76.4), t = TSL.smoothstep(-0.9, 1.6, rise)
          const silver = TSL.smoothstep(0.12, 0.50, TSL.min(albedo.r, albedo.g))
          const plan = ptV.xz.sub(TSL.vec2(-148.782, 126.281))
          const facet = TSL.float(0.26).add(TSL.abs(TSL.dot(n.xz, plan)).div(TSL.max(0.001, TSL.length(plan))).mul(0.74))
          const joint = nfLine(TSL.fract(rise.mul(1.17)).sub(0.5), TSL.float(0.012), fwY.mul(1.17))
          const wash = TSL.float(1).sub(TSL.smoothstep(0.2, 5.7, rise))
          const b = estBase()
          const steel = TSL.mix(b.mul(0.46), TSL.vec3(0.48, 0.54, 0.58).mul(facet), silver.mul(0.74))
          const lit = TSL.mix(TSL.vec3(0.56, 0.71, 0.89), TSL.vec3(1, 0.72, 0.41), wash).mul(facet).mul(TSL.float(0.08).add(wash.mul(0.81))).mul(TSL.float(0.018).add(silver.mul(0.982)))
          mixOut(TSL.mix(steel, lit, lamp).mul(TSL.float(1).sub(joint.mul(0.46))), t)
        })
        // HSBC steel support masts & trusses
        const steel = TSL.float(0).toVar()
        TSL.If(done.lessThan(0.5).and(hsbc), () => {
          const pos = ptV.xz.sub(TSL.vec2(-143.4, 237.3))
          const u = TSL.dot(pos, TSL.vec2(0.963, 0.269)).sub(0.105)
          const v = TSL.dot(pos, TSL.vec2(-0.269, 0.963)).add(0.26)
          const tube = TSL.float(1).sub(TSL.smoothstep(0.095, 0.17, TSL.abs(TSL.abs(TSL.abs(u).sub(3.80)).sub(0.472))))
          const modM = TSL.float(1).sub(TSL.smoothstep(0.52, 0.65, TSL.abs(TSL.mod(v, 3.25).sub(1.625))))
          const rise = TSL.max(0, TSL.abs(u).sub(0.23)).mul(0.465)
          const cb = TSL.vec4(7.36, 14.40, 20.65, 26.10)
          const edges = TSL.min(TSL.abs(TSL.vec4(ptV.y).sub(cb)), TSL.abs(TSL.vec4(ptV.y).sub(cb).sub(rise)))
          const arm = TSL.min(TSL.min(edges.x, edges.y), TSL.min(edges.z, edges.w))
          const trussM = TSL.float(1).sub(TSL.smoothstep(0.115, 0.236, arm)).mul(TSL.float(1).sub(TSL.smoothstep(3.08, 3.6, TSL.abs(u))))
          const silver = TSL.smoothstep(0.074, 0.45, TSL.min(albedo.r, TSL.min(albedo.g, albedo.b)))
          const structure = TSL.max(modM.mul(tube), TSL.smoothstep(5.12, 5.21, TSL.abs(v)).mul(trussM))
          steel.assign(TSL.max(structure, silver).mul(TSL.smoothstep(1, 3, ptV.y)))
          em.addAssign(TSL.vec3(0.67, 0.86, 1).mul(lamp).mul(steel).mul(TSL.float(0.024).add(structure.mul(0.246)).add(TSL.smoothstep(0.12, 0.36, TSL.abs(n.y)).mul(0.059))).mul(TSL.float(0.43).add(silver.mul(0.88))))
        })
        const truss = bank.and(ptV.y.greaterThan(5.5)).and(ptV.y.lessThan(62.38)).and(TSL.abs(n.y).lessThan(0.06))
        const bankP0 = ptV.xz.sub(TSL.vec2(-101.568, 259.918))
        const bankP = TSL.abs(TSL.vec2(bankP0.x.mul(0.9621).add(bankP0.y.mul(0.2727)), bankP0.x.mul(-0.2727).add(bankP0.y.mul(0.9621))))
        const bankU = TSL.min(bankP.x, bankP.y)
        const bankWebVal = TSL.min(TSL.min(TSL.abs(TSL.float(5.20).sub(bankU)), TSL.max(bankP.x, bankP.y)), TSL.abs(TSL.abs(TSL.mod(ptV.y.add(5.18), 10.4).sub(5.20)).sub(bankU)).mul(0.7071))
        const web = TSL.select(truss, bankWebVal, 1.0)
        // Ferry landing piers (kind 24 / 25)
        TSL.If(done.lessThan(0.5).and(kind.greaterThan(23.5)).and(kind.lessThan(25.5)).and(uDetail.greaterThan(0.5)), () => {
          const b = estBase()
          const q = ptV.xz.sub(TSL.vec2(199.50675, 161.00585))
          const lp = TSL.vec3(TSL.dot(q, TSL.vec2(0.99455, -0.10426)), ptV.y, TSL.dot(q, TSL.vec2(0.10426, 0.99455)))
          const face = TSL.abs(lp.x), raw = brightness
          TSL.If(kind.lessThan(24.5), () => {
            const up = TSL.smoothstep(0.35, 0.85, n.y), sof = TSL.smoothstep(0.35, 0.85, n.y.negate()), wP = TSL.clamp(TSL.float(1).sub(up).sub(sof), 0, 1)
            const y = lp.y, bay = lp.z, r2 = TSL.smoothstep(7.15, 7.35, bay)
            const dFlr = TSL.min(TSL.min(TSL.abs(y.add(0.935)), TSL.abs(y.add(0.221))), TSL.min(TSL.abs(y.sub(1.207)), TSL.abs(y.sub(1.963)).add(TSL.float(1).sub(r2).mul(2))))
            const dJnt = TSL.min(TSL.min(dFlr, TSL.min(TSL.abs(y.add(0.293)), TSL.abs(y.sub(1.077)))), TSL.abs(y.sub(1.44)))
            const jAo = TSL.mix(0.64, 1.0, TSL.smoothstep(0, 0.085, dJnt)).mul(TSL.mix(0.84, 1.0, TSL.smoothstep(0, 0.28, dJnt)))
            const pilAo = TSL.mix(0.75, 1.0, TSL.smoothstep(0, 0.11, TSL.abs(TSL.fract(bay.sub(0.69).div(1.23).add(0.5)).sub(0.5)).mul(1.25))).mul(TSL.mix(0.80, 1.0, TSL.smoothstep(0, 0.18, TSL.abs(face.sub(2.6)))))
            const aoP = TSL.mix(1.0, jAo, wP.mul(0.86).add(0.14)).mul(TSL.mix(1.0, pilAo, wP.mul(0.72).add(sof.mul(0.45)).add(up.mul(0.25)))).mul(TSL.mix(1.0, 0.85, TSL.float(1).sub(TSL.smoothstep(-0.34, -0.22, y)).mul(TSL.float(0.65).add(sof.mul(0.35)))))
            const pCol = b.mul(TSL.vec3(1.035, 0.991, 0.866)).mul(aoP).mul(TSL.mix(0.95, 1.05, TSL.clamp(raw, 0, 1))).toVar()
            const cavity = TSL.float(1).sub(TSL.smoothstep(1.90, 2.64, face)).mul(TSL.smoothstep(0.45, 1, bay)).mul(TSL.float(1).sub(TSL.smoothstep(13.9, 14.5, bay))).mul(TSL.step(y, 1.09))
            pCol.mulAssign(TSL.float(1).sub(cavity.mul(0.29)))
            const patio = TSL.smoothstep(14.55, 15.72, bay).mul(TSL.smoothstep(-0.36, 0, y)).mul(TSL.float(1).sub(TSL.smoothstep(1.28, 1.53, y)))
            pCol.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.65, 1.07, 0.89), patio.mul(0.82)))
            const dLamp = TSL.abs(TSL.fract(bay.sub(1.32).div(2.47).add(0.5)).sub(0.5)).mul(2.47)
            const wash = TSL.float(1).sub(TSL.smoothstep(0, 0.33, TSL.abs(face.sub(2.25)))).mul(TSL.exp(dLamp.mul(dLamp).mul(-2))).mul(TSL.exp(TSL.abs(y.sub(0.96)).mul(-6)).add(TSL.exp(TSL.abs(y.add(0.43)).mul(-7))))
            pCol.addAssign(TSL.vec3(1, 0.80, 0.56).mul(wash).mul(TSL.float(0.09).add(lamp.mul(0.71))))
            pCol.addAssign(albedo.mul(lamp).mul(cavity).mul(0.19).mul(TSL.vec3(0.91, 0.82, 0.55)))
            setOut(TSL.max(pCol, TSL.vec3(0)))
          }).Else(() => {
            const isWin = albedo.b.greaterThan(0.046).and(albedo.g.greaterThan(0.052)).and(albedo.r.lessThan(0.035)).and(lp.z.lessThan(15))
            TSL.If(isWin, () => {
              const rayP = TSL.reflect(view, n), azi = TSL.atan(rayP.z, rayP.x).mul(0.15915494).add(0.5)
              const skyP = TSL.select(uSampleSky.greaterThan(0.5), uSky.sample(TSL.vec2(TSL.fract(azi.add(0.308).add(uDrift)), TSL.float(0.545).add(TSL.asin(TSL.clamp(rayP.y, 0, 0.999)).mul(0.28)))).level(0).rgb, TSL.vec3(0.36, 0.46, 0.56))
              const rCity = reflectedCity(rayP, TSL.mix(daylightProbe(skyP, rayP, uSun), TSL.vec3(0.026, 0.053, 0.102), night).mul(TSL.float(1).sub(cloud.mul(0.66))), azi, night, TSL.float(25), ptV)
              const reflP = TSL.mix(TSL.mix(TSL.vec3(0.065, 0.113, 0.133), TSL.vec3(0.007, 0.016, 0.029), night), rCity, TSL.smoothstep(-0.067, 0.056, rayP.y))
              const glP = TSL.mix(TSL.vec3(0.06, 0.10, 0.11).mul(TSL.float(0.45).add(night.mul(0.55))), reflP.mul(TSL.vec3(0.54, 0.70, 0.74)), TSL.mix(TSL.float(0.29).add(wet.mul(0.08)), TSL.float(0.73).add(wet.mul(0.10)), TSL.pow(TSL.float(1).sub(facing), 4)))
              setOut(TSL.mix(glP, TSL.mix(TSL.vec3(0.038, 0.065, 0.079), TSL.vec3(0.091, 0.099, 0.088), night), TSL.smoothstep(39, 104, range)))
            }).ElseIf(raw.greaterThan(0.48).and(face.greaterThan(1.94)).and(face.lessThan(2.408)).and(TSL.abs(ptV.y.sub(0.983)).lessThan(0.021).or(TSL.abs(ptV.y.add(0.397)).lessThan(0.018))), () => {
              setOut(b.add(TSL.vec3(1.65, 1.38, 0.96).mul(TSL.float(0.38).add(night.mul(1.38)))))
            }).ElseIf(lp.z.greaterThan(16.24).and(TSL.abs(lp.x).lessThan(1.083)).and(ptV.y.greaterThan(-0.55)).and(ptV.y.lessThan(-0.31)), () => {
              setOut(b.add(albedo.mul(TSL.float(0.36).add(night.mul(1.55)))))
            }).Else(() => {
              const bronze = TSL.float(1).sub(TSL.smoothstep(0.13, 0.26, raw))
              setOut(b.add(TSL.vec3(0.062, 0.052, 0.039).mul(bronze).mul(TSL.pow(TSL.float(1).sub(facing), 4)).mul(TSL.float(0.25).add(wet.mul(0.75)))))
            })
          })
        })
        // Red brick market (kind 22)
        TSL.If(done.lessThan(0.5).and(market).and(uDetail.greaterThan(0.5)), () => {
          const hn = n.xz.div(TSL.max(TSL.length(n.xz), 1e-4)), T = TSL.vec3(hn.y, 0, hn.x.negate())
          const mp = TSL.vec2(TSL.dot(ptV.xz, T.xz), ptV.y).mul(5.0)
          const uvB = mp.div(TSL.vec2(0.225, 0.073))
          const fwB = TSL.max(TSL.vec2(TSL.dot(fp3.xz, TSL.abs(T.xz)), fp3.y).mul(5).div(TSL.vec2(0.225, 0.073)), TSL.vec2(1e-4))
          const rMax = TSL.max(albedo.r, 1e-4), gr = albedo.g.div(rMax), br = albedo.b.div(rMax)
          const clay = TSL.float(1).sub(TSL.smoothstep(0.12, 0.28, TSL.abs(n.y))).mul(TSL.smoothstep(0.02, 0.065, albedo.r)).mul(TSL.smoothstep(0.016, 0.05, albedo.r.sub(TSL.max(albedo.g, albedo.b)))).mul(TSL.smoothstep(0.025, 0.08, gr)).mul(TSL.float(1).sub(TSL.smoothstep(0.43, 0.56, gr))).mul(TSL.float(1).sub(TSL.smoothstep(0.36, 0.50, br))).mul(TSL.float(1).sub(TSL.smoothstep(0.46, 0.66, albedo.r))).mul(TSL.float(1).sub(TSL.smoothstep(0.25, 0.40, brightness)))
          const lod = TSL.float(1).sub(TSL.smoothstep(0.22, 0.63, fwB.x)).mul(TSL.float(1).sub(TSL.smoothstep(0.22, 0.63, fwB.y)))
          const uvs = TSL.vec2(uvB.x.add(TSL.mod(TSL.floor(uvB.y), 2).mul(0.5)), uvB.y)
          const mw = TSL.vec2(0.009 / 0.225, 0.009 / 0.073), m = brPulse(uvs, mw, fwB)
          const mortar = TSL.clamp(m.x.add(m.y).sub(m.x.mul(m.y)).mul(lod), 0, 1)
          const cellF = TSL.floor(uvs)
          const cellB = cellF.sub(TSL.floor(cellF.div(512)).mul(512))
          const h1 = hash21(cellB).sub(0.5), h2 = hash21(cellB.add(TSL.vec2(37.1, 17.3))).sub(0.5)
          const macro = brNoise(mp.mul(TSL.vec2(1.4, 1.8))).sub(0.5).mul(TSL.float(1).sub(TSL.smoothstep(0.25, 0.85, TSL.max(fwB.x, fwB.y))))
          const kiln = TSL.vec3(TSL.float(1).add(h2.mul(0.08).add(0.11).mul(lod)), TSL.float(1).add(TSL.float(0.171).sub(h2.mul(0.055)).mul(lod)), TSL.float(1).sub(TSL.float(0.14).add(h2.mul(0.075)).mul(lod)))
          const b = estBase()
          const brickCol = b.mul(TSL.float(1).add(h1.mul(0.24).mul(lod)).add(macro.mul(TSL.float(0.16).add(wet.mul(0.04))))).mul(kiln).mul(TSL.mix(1, 1.04, lod)).mul(TSL.float(1).sub(wet.mul(lod).mul(0.04)))
          const limeCol = TSL.mix(b.mul(0.45), TSL.vec3(TSL.dot(b, TSL.vec3(0.2126, 0.7152, 0.0722))).mul(TSL.vec3(1.04, 1, 0.96)).mul(1.44), 0.71).mul(TSL.float(1).sub(wet.mul(0.2)))
          mixOut(TSL.mix(brickCol, limeCol, mortar).add(TSL.vec3(0.067, 0.041, 0.037).mul(TSL.float(1).sub(night)).mul(TSL.float(1).sub(wet.mul(0.44)))), clay)
        })
        // Heritage glazing (kind 23)
        TSL.If(done.lessThan(0.5).and(TSL.abs(kind.sub(23)).lessThan(0.1)).and(uDetail.greaterThan(0.5)), () => {
          const ch = TSL.max(albedo.r, TSL.max(albedo.g, albedo.b)).sub(TSL.min(albedo.r, TSL.min(albedo.g, albedo.b)))
          const m = TSL.smoothstep(0.55, 0.85, TSL.dot(n, TSL.vec3(0.258, 0, -0.966))).mul(TSL.float(1).sub(TSL.smoothstep(0.09, 0.15, brightness))).mul(TSL.float(1).sub(TSL.smoothstep(0.012, 0.032, ch))).mul(TSL.float(1).sub(TSL.smoothstep(0.004, 0.022, albedo.r.sub(albedo.b))))
          TSL.If(m.greaterThan(0.001), () => {
            const t = TSL.vec3(0.966, 0, 0.258), uvC = TSL.vec2(TSL.dot(ptV.mul(5), t), ptV.y.mul(5))
            const aa = TSL.float(1).div(TSL.float(1).add(TSL.length(fp3).mul(20)))
            const wv = TSL.vec2(TSL.sin(uvC.x.mul(3.1).add(uvC.y.mul(1.7))), TSL.cos(uvC.y.mul(2.7).sub(uvC.x.mul(1.9)))).mul(aa.mul(0.025))
            const gN = TSL.normalize(n.add(t.mul(wv.x)).add(TSL.vec3(0, wv.y, 0))), R = TSL.reflect(view, gN)
            const k = TSL.float(1).sub(TSL.clamp(TSL.dot(gN, view.negate()), 0, 1)), k2 = k.mul(k), fr = TSL.mix(TSL.float(0.04).add(wet.mul(0.02)), 1.0, k2.mul(k2).mul(k))
            const az = TSL.atan(R.z, R.x.add(1e-5)), up = TSL.smoothstep(-0.08, 0.42, R.y)
            const sky = TSL.mix(TSL.vec3(0.44, 0.53, 0.61), TSL.vec3(0.025, 0.04, 0.075), night).mul(TSL.float(0.85).add(TSL.sin(az.mul(2).add(R.y.mul(3))).mul(0.15)))
            const glint = TSL.pow(TSL.float(0.5).add(TSL.sin(az.mul(7).add(1.1)).mul(0.49)), 8).mul(TSL.smoothstep(-0.45, -0.05, R.y))
            const st = TSL.mix(TSL.vec3(0.092, 0.105, 0.116), TSL.vec3(0.28, 0.17, 0.08), TSL.float(0.3).add(night.mul(0.7)).mul(glint))
            const loc = TSL.abs(TSL.fract(uvC.div(TSL.vec2(1.5, 2.4))).sub(0.5))
            const win = TSL.step(0.501, hash21(TSL.floor(uvC.div(TSL.vec2(1.5, 2.4))))).mul(TSL.float(1).sub(TSL.smoothstep(0.2, 0.46, loc.x))).mul(TSL.float(1).sub(TSL.smoothstep(0.2, 0.46, loc.y)))
            const b = estBase()
            mixOut(b.mul(0.66).add(TSL.vec3(0.019, 0.023, 0.025).mul(TSL.float(1).sub(night))).add(TSL.vec3(0.22, 0.11, 0.035).mul(win.mul(TSL.smoothstep(0.15, 0.85, night)).mul(TSL.float(1).sub(fr)).mul(aa))).add(TSL.mix(st, sky, up).mul(fr).mul(TSL.float(0.65).add(wet.mul(0.25)))), m)
          })
        })
        // M+ Museum sunset LED harbour screen (complete ridgelines + harbour wave + tube grid)
        TSL.If(done.lessThan(0.5).and(mplus), () => {
          const rel = ptV.xz.sub(TSL.vec2(-162.44, -216.477))
          const uvM = TSL.vec2(TSL.dot(rel, TSL.vec2(0.99761, -0.069)).div(22), ptV.y.sub(5.16).div(13.16))
          const depth = TSL.dot(rel, TSL.vec2(0.069, 0.99761))
          TSL.If(lamp.greaterThanEqual(0.01).and(n.z.greaterThanEqual(0.94)).and(depth.greaterThanEqual(-0.29)).and(TSL.max(TSL.abs(uvM.x.sub(0.5)), TSL.abs(uvM.y.sub(0.5))).lessThanEqual(0.499)), () => {
            const tile = uvM.mul(TSL.vec2(48, 118)), p = uvM.sub(0.5).mul(TSL.vec2(1.67, 1)), x = p.x.add(0.36), tm = uTime.mul(0.37)
            const sunD = TSL.length(TSL.vec2(x, p.y.sub(0.12)))
            const art = TSL.mix(TSL.vec3(0.83, 0.155, 0.071), TSL.vec3(0.02, 0.013, 0.13), TSL.smoothstep(-0.13, 0.57, p.y))
              .add(TSL.exp(sunD.mul(-5)).mul(TSL.vec3(0.86, 0.29, 0.052)))
              .add(TSL.float(1).sub(TSL.smoothstep(0.135, 0.146, sunD)).mul(TSL.vec3(1.42, 1.11, 0.48))).toVar()
            const farR = TSL.sin(p.x.mul(4.1).add(0.3)).mul(0.108).add(TSL.sin(p.x.mul(9.75)).mul(0.04)).add(TSL.cos(p.x.mul(41)).mul(0.017))
            const nearR = TSL.float(-0.081).add(TSL.sin(p.x.mul(7.08).add(2.41)).mul(0.059)).add(TSL.sin(p.x.mul(19.5)).mul(0.036)).add(TSL.cos(p.x.mul(32)).mul(0.014))
            art.assign(TSL.mix(art, TSL.vec3(0.115, 0.035, 0.18), TSL.smoothstep(-0.006, 0.003, farR.sub(p.y))))
            art.assign(TSL.mix(art, TSL.vec3(0.008, 0.044, 0.119), TSL.smoothstep(-0.006, 0.003, nearR.sub(p.y))))
            TSL.If(p.y.lessThan(-0.18), () => {
              const wave = TSL.float(0.5).add(TSL.sin(p.y.mul(130).sub(tm).add(TSL.sin(p.x.mul(14).add(p.y.mul(21))).mul(4))).mul(0.5))
              const sea = TSL.mix(TSL.vec3(0.005, 0.096, 0.125), TSL.vec3(0.006, 0.013, 0.065), TSL.smoothstep(0, 0.32, TSL.float(-0.18).sub(p.y)))
              const reflS = TSL.exp(TSL.abs(x.add(TSL.sin(tm.add(p.y.mul(33))).mul(0.07))).mul(-9))
              art.assign(sea.add(wave.mul(TSL.vec3(0.009, 0.12, 0.17).add(reflS.mul(TSL.vec3(1, 0.33, 0.094))))))
            })
            const aaM = TSL.max(TSL.vec2(fp3.x.mul(48 / 22), fp3.y.mul(118 / 13.16)).mul(0.48), TSL.vec2(0.001))
            const lit = TSL.smoothstep(TSL.vec2(0.025, 0.23).sub(aaM), TSL.vec2(0.025, 0.23).add(aaM), TSL.vec2(0.5).sub(TSL.abs(TSL.fract(tile).sub(0.5))))
            const tube = TSL.mix(lit.x.mul(lit.y), 0.51, TSL.smoothstep(0.35, 1.05, aaM.y)).mul(TSL.float(0.87).add(hash21(TSL.floor(tile)).mul(0.16)))
            setOut(estBase().mul(0.68).add(art.mul(tube).mul(lamp).mul(1.53)))
          }).Else(() => { done.assign(1) })
        })
        // Under-resolved podium cladding + arcade canopy light rails
        // Mobile ALU diet tightens distant cladding range while keeping close facades crisp.
        const softNear = TSL.select(uMobileDiet.greaterThan(0.5), 18.0, 31.0)
        const softFar = TSL.select(uMobileDiet.greaterThan(0.5), 36.0, 69.0)
        const soft = TSL.float(1).sub(TSL.smoothstep(0.26, 1.04, texels)).mul(TSL.float(1).sub(TSL.smoothstep(softNear, softFar, range))).mul(TSL.step(0.5, uDetail))
        const podium = kind.greaterThan(3.5).and(kind.lessThan(6.5)).and(height.lessThan(8))
        TSL.If(done.lessThan(0.5).and(podium), () => {
          wall.assign(TSL.mix(wall, TSL.float(1).sub(TSL.smoothstep(0.28, 0.49, TSL.abs(n.y))), soft))
          TSL.If(n.y.lessThan(-0.75).and(soft.greaterThan(0.01)), () => {
            const cp = TSL.vec2(ptV.x.mul(0.85).add(ptV.z.mul(0.526)), ptV.x.mul(-0.526).add(ptV.z.mul(0.85)))
            const cuv = cp.div(TSL.vec2(1.18, 0.25)), aaC = TSL.max(TSL.vec2(fp3.x, fp3.z).div(TSL.vec2(1.18, 0.25)).mul(0.54), TSL.vec2(0.001))
            const seam = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(cuv).sub(0.5)))
            const panC = TSL.smoothstep(TSL.vec2(0.019).sub(aaC), TSL.vec2(0.019).add(aaC), seam)
            const bayC = hash21(TSL.floor(cuv).add(seed.mul(29)))
            const b = estBase()
            const shade = TSL.mix(0.022, 0.005, lamp).add(TSL.min(0.10, TSL.dot(b, TSL.vec3(0.21, 0.72, 0.07)).mul(0.42)))
            const rail = TSL.smoothstep(TSL.vec2(0.14, 0.44).sub(aaC), TSL.vec2(0.14, 0.44).add(aaC), seam)
            const metal = TSL.vec3(0.78, 0.89, 0.98).mul(shade).mul(TSL.float(0.84).add(bayC.mul(0.28))).mul(TSL.float(0.56).add(panC.x.mul(panC.y).mul(0.44))).add(TSL.vec3(1, 0.69, 0.39).mul(TSL.step(0.85, bayC).mul(rail.x).mul(rail.y)).mul(TSL.float(0.35).add(lamp.mul(0.97))))
            mixOut(metal, soft.mul(TSL.smoothstep(0.75, 0.98, n.y.negate())))
          })
        })
        TSL.If(done.lessThan(0.5).and(soft.greaterThan(0.01)).and(wall.greaterThan(0.15)).and(kind.lessThan(6.5)), () => {
          const tC = safeDir2(TSL.vec2(n.z, n.x.negate())), pC = TSL.vec2(TSL.dot(tC, ptV.xz), ptV.y.add(1))
          const pitchC = TSL.select(podium, TSL.vec2(0.59, 0.23), TSL.vec2(0.29, 0.124))
          const uvC = pC.div(pitchC), fC = TSL.fract(uvC), border = TSL.vec2(0.5).sub(TSL.abs(fC.sub(0.5)))
          const fwC = TSL.max(TSL.vec2(TSL.dot(fp3.xz, TSL.abs(tC)), fp3.y).div(pitchC).mul(0.66), TSL.vec2(0.001))
          const detC = TSL.float(1).sub(TSL.smoothstep(0.19, 0.72, TSL.max(fwC.x, fwC.y)))
          const bevel = TSL.smoothstep(TSL.vec2(0.021).sub(fwC), TSL.vec2(0.021).add(fwC), border)
          const faceC = TSL.smoothstep(TSL.vec2(0.044).sub(fwC), TSL.vec2(0.044).add(fwC), border)
          const b = estBase()
          const plate = b.mul(TSL.float(0.884).add(hash21(TSL.floor(uvC).add(seed.mul(31))).mul(0.2)).add(hash21(TSL.floor(pC.mul(82))).sub(0.5).mul(0.143).mul(TSL.float(1).sub(TSL.smoothstep(0.002, 0.019, fp3.x))))).toVar()
          TSL.If(podium, () => { plate.assign(TSL.mix(plate, TSL.vec3(0.75, 0.91, 1).mul(TSL.float(0.028).add(TSL.dot(plate, TSL.vec3(0.21, 0.72, 0.07)).mul(0.72))), 0.46)) })
          plate.mulAssign(TSL.float(1).sub(TSL.float(1).sub(bevel.x.mul(bevel.y)).mul(0.70)))
          plate.addAssign(TSL.vec3(0.19, 0.20, 0.21).mul(TSL.max(0, bevel.y.sub(faceC.y)).mul(TSL.step(0.5, fC.y))).mul(TSL.float(1).sub(night.mul(0.85))))
          mixOut(plate, soft.mul(wall).mul(detC))
        })
        // Stone / Cultural Centre warm uplights
        TSL.If(done.lessThan(0.5).and(kind.lessThan(2.5).or(feature).or(wall.lessThan(0.01))), () => {
          TSL.If(dusk.greaterThan(0), () => {
            TSL.If(TSL.abs(kind.sub(7)).lessThan(0.1), () => {
              const arch = TSL.smoothstep(4.05, 4.32, ptV.y).mul(TSL.float(1).sub(TSL.smoothstep(6.31, 7.4, ptV.y)))
              em.addAssign(albedo.mul(TSL.vec3(1, 0.46, 0.13)).mul(ao).mul(TSL.float(0.19).add(arch.mul(0.87))).mul(dusk))
            }).ElseIf(kind.lessThan(1.5).and(ptV.x.greaterThan(61.6)).and(ptV.x.lessThan(91.2)).and(ptV.z.lessThan(-47)).and(ptV.z.greaterThan(-73)), () => {
              const front = TSL.float(1).sub(TSL.smoothstep(0.18, 0.55, TSL.abs(n.y)))
              const cone = TSL.float(1).sub(TSL.smoothstep(0.041, TSL.float(0.25).add(TSL.max(0, ptV.y).mul(0.064)), TSL.abs(TSL.fract(ptV.x.add(ptV.z.mul(0.22)).div(2.5)).sub(0.5))))
              const lt = TSL.vec3(0.26, 0.12, 0.052).mul(cone.div(TSL.float(1).add(TSL.max(0, ptV.y).mul(0.27)))).add(TSL.mix(TSL.vec3(0.041, 0.018, 0.012), TSL.vec3(0.111, 0.043, 0.018), TSL.smoothstep(0.35, 9, ptV.y)))
              em.addAssign(lt.mul(albedo.add(0.38)).mul(front).mul(ao).mul(dusk))
            })
          })
          done.assign(1)
        })
        // Glazed facades, landmark profiles, curtain optics, sunGlass, rooms, portholes, trusses, fins & LEDs
        TSL.If(done.lessThan(0.5), () => {
          const blue = TSL.smoothstep(-0.046, 0.070, albedo.b.sub(albedo.r))
          const darkPanel = TSL.float(1).sub(TSL.smoothstep(0.125, 0.44, brightness))
          const winMask = darkPanel.mul(TSL.float(0.37).add(blue.mul(0.63))).toVar()
          TSL.If(tower, () => { winMask.assign(TSL.max(winMask, TSL.float(0.47).add(blue.mul(0.39)).mul(TSL.float(1).sub(TSL.smoothstep(0.22, 0.56, brightness))))) })
          TSL.If(ifc, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(6, 8, ptV.y).mul(0.93)).mul(TSL.float(1).sub(TSL.smoothstep(73, 79, ptV.y)))) })
          TSL.If(icc, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(7, 13, height).mul(0.96))) })
          TSL.If(centre, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(5, 8, height).mul(0.85))) })
          TSL.If(plaza, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(3, 6, height).mul(0.90))) })
          TSL.If(exchange, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(4.2, 5.6, height).mul(0.92))) })
          TSL.If(admiralty, () => { winMask.assign(TSL.max(winMask, TSL.smoothstep(3.7, 5.9, height).mul(0.89))) })
          TSL.If(hsbc, () => { winMask.mulAssign(TSL.float(1).sub(steel)) })
          TSL.If(hotelEast, () => { winMask.assign(0.96) })
          TSL.If(jardine, () => { winMask.assign(1.0) })
          TSL.If(hall, () => { winMask.assign(TSL.max(winMask, darkPanel.mul(0.87))) })
          TSL.If(truss, () => { winMask.assign(TSL.mix(1.0, TSL.max(winMask, 0.50), TSL.smoothstep(0.21, 0.44, web))) })
          const lobby = podium.and(height.lessThan(1.13))
          TSL.If(podium, () => { winMask.assign(TSL.max(winMask, soft.mul(TSL.select(lobby, 0.94, blue.mul(0.15).add(0.78))))) })
          const layer = wall.mul(TSL.mix(TSL.smoothstep(0.36, 1.9, height), TSL.smoothstep(0.01, 0.10, height), TSL.select(podium, soft, 0.0))).mul(winMask)
          const skipEarly = daylight.greaterThanEqual(1).and(layer.lessThanEqual(0)).and(centre.not()).and(jardine.not())
          const tan = safeDir2(TSL.vec2(n.z, n.x.negate()))
          const alignedJ = TSL.abs(TSL.dot(tan, TSL.vec2(0.8481, 0.5298)))
          const jardineSkip = jardine.and(alignedJ.greaterThan(0.127)).and(alignedJ.lessThan(0.988))
          TSL.If(skipEarly.not().and(jardineSkip.not()), () => {
            const origin = TSL.select(ifc, TSL.vec2(-148.78, 126.28), TSL.select(icc, TSL.vec2(-129.33, -274.14), TSL.select(truss, TSL.vec2(-101.568, 259.918), TSL.select(exchange, TSL.vec2(-168.2, 162.5), TSL.select(jardine, TSL.vec2(-151.39, 177.31), TSL.vec2(0))))))
            const admSide = TSL.abs(n.x).greaterThan(TSL.abs(n.z))
            const admPhase = TSL.select(kind.lessThan(19.5), TSL.select(admSide, TSL.select(n.x.lessThan(0), 0.653, 0.501), TSL.select(n.z.lessThan(0), 0.611, 0.776)), TSL.select(kind.lessThan(20.5), 0.150, TSL.select(n.z.greaterThan(0.70), 0.533, 0.729)))
            const pitch = TSL.select(lobby, TSL.vec2(0.59, 1.13),
              TSL.select(hall, TSL.vec2(0.425, 0.75),
                TSL.select(hotelEast, TSL.vec2(0.371, 0.601),
                  TSL.select(hsbc, TSL.vec2(0.343, 0.780),
                    TSL.select(admiralty, TSL.select(kind.lessThan(19.5), TSL.vec2(0.321, 0.839), TSL.select(kind.lessThan(20.5), TSL.vec2(0.369, 0.836), TSL.vec2(0.314, 0.914))),
                      TSL.select(jardine, TSL.vec2(0.779, 0.671),
                        TSL.select(exchange, TSL.vec2(0.260, 0.665),
                          TSL.select(plaza, TSL.vec2(0.318, 0.723),
                            TSL.select(atelier, TSL.vec2(0.301, 0.689),
                              TSL.select(centre, TSL.vec2(0.361, 0.740),
                                TSL.select(truss, TSL.vec2(5.20 / 18, 0.65),
                                  TSL.select(ifc, TSL.vec2(0.309, 0.877),
                                    TSL.select(icc, TSL.vec2(0.316, 0.797),
                                      TSL.select(hotel, TSL.vec2(0.53, 0.70), TSL.vec2(TSL.float(0.33).add(seed.mul(0.09)), TSL.float(0.72).add(seed.mul(0.078)))))))))))))))))
            const uv = TSL.vec2(TSL.dot(ptV.xz.sub(origin), tan), TSL.select(lobby, 0.13, TSL.select(ifc, 0.173, TSL.select(atelier, 0.103, 0.0))).sub(ptV.y)).div(pitch).toVar()
            TSL.If(truss, () => { uv.y.addAssign(0.02 / 0.65) })
            TSL.If(exchange, () => { uv.y.assign(TSL.select(ptV.y.lessThan(15.2), 5.175, TSL.select(ptV.y.lessThan(25.52), 15.570, 25.804)).sub(ptV.y).div(0.665)) })
            TSL.If(jardine, () => {
              TSL.If(alignedJ.lessThan(0.127), () => { uv.x.addAssign(0.5) })
              uv.y.assign(TSL.float(17.076).sub(ptV.y).div(0.671))
            })
            TSL.If(admiralty, () => { uv.y.addAssign(admPhase.div(pitch.y)) })
            TSL.If(hsbc, () => { uv.y.addAssign(0.32 / 0.780) })
            TSL.If(hotelEast, () => { uv.y.addAssign(0.306 / 0.601) })
            TSL.If(plaza, () => { uv.y.addAssign(0.109 / 0.723) })
            TSL.If(centre, () => { uv.y.addAssign(50.24 / 0.740) })
            const cell = TSL.floor(uv)
            const fp = TSL.max(TSL.vec2(TSL.dot(fp3.xz, TSL.abs(tan)), fp3.y).div(pitch).mul(0.54), TSL.vec2(0.001))
            const detail = TSL.float(1).sub(TSL.smoothstep(0.24, 0.78, TSL.max(fp.x, fp.y)))
            const edge = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(uv).sub(0.5)))
            const joint = TSL.mix(TSL.vec2(TSL.select(tower, 0.048, 0.06), TSL.select(tower, 0.089, 0.127)), TSL.vec2(0.033, 0.053), TSL.select(tower, daylight, 0.0))
            const pane = TSL.smoothstep(joint.sub(fp), joint.add(fp), edge)
            const clear = TSL.mix(TSL.float(1).sub(joint.x.mul(2)).mul(TSL.float(1).sub(joint.y.mul(2))), pane.x.mul(pane.y), detail)
            const vari = hash21(cell.add(TSL.floor(seed.mul(307))))
            const curtain = ifc.or(icc).or(exchange).or(admiralty).or(bank).or(plaza).or(centre).or(atelier)
            const optics = TSL.select(curtain.and(uDetail.greaterThan(1.5)), daylight.mul(TSL.float(1).sub(TSL.smoothstep(36, 78, range))), 0.0)
            const ray = TSL.reflect(view, n).toVar()
            const tan3 = TSL.vec3(tan.x, 0, tan.y)
            TSL.If(daylight.greaterThan(0), () => {
              const sharp = TSL.float(1).sub(TSL.smoothstep(0.13, 0.49, TSL.max(fp.x, fp.y)))
              const dP = TSL.fract(uv).sub(0.5).mul(TSL.float(0.009).add(vari.mul(0.01))).add(TSL.vec2(vari, TSL.fract(vari.mul(12.17))).sub(0.5).mul(0.012)).mul(sharp)
              const bent = TSL.normalize(ray.add(tan3.mul(dP.x)).add(TSL.vec3(0, dP.y, 0))).toVar()
              TSL.If(optics.greaterThan(0), () => {
                const pq = TSL.fract(uv).mul(2).sub(1), pp = pq.mul(pq), drift = TSL.fract(uv.mul(TSL.vec2(0.145, 0.099)).add(seed)).mul(2).sub(1)
                const att = TSL.vec3(1).div(TSL.vec3(1).add(TSL.dot(fp, fp).mul(TSL.vec3(68, 143, 4))))
                const pres = TSL.select(seed.lessThan(0.5), -1.0, 1.0).mul(TSL.float(0.67).add(vari.mul(0.33)))
                const sl = pq.mul(TSL.vec2(1).sub(pp.yx)).mul(pres.mul(0.45).mul(att.x)).add(pq.mul(pp).mul(pp).mul(pres.mul(0.19).mul(att.y))).add(TSL.vec2(vari, TSL.fract(vari.mul(11.23))).sub(0.5).mul(att.x.mul(0.25))).add(drift.mul(TSL.vec2(1).sub(TSL.abs(drift))).mul(att.z.mul(0.96)))
                const wN = TSL.smoothstep(0, 0.31, TSL.abs(TSL.dot(view, n))).mul(0.0051)
                bent.assign(TSL.mix(bent, TSL.reflect(view, TSL.normalize(n.add(tan3.mul(sl.x).add(TSL.cross(tan3, n).mul(sl.y)).mul(wN)))), optics))
              })
              ray.assign(TSL.mix(ray, bent, daylight))
            })
            ray.xz.addAssign(tan.mul(vari.sub(0.5).mul(0.017).mul(detail).mul(TSL.float(1).sub(daylight))))
            const az = TSL.atan(ray.z, ray.x).mul(0.15915494).add(0.5)
            const skyS = TSL.select(uSampleSky.greaterThan(0.5), uSky.sample(TSL.vec2(TSL.fract(az.add(0.308).add(uDrift)), TSL.float(0.545).add(TSL.asin(TSL.clamp(ray.y, 0, 0.999)).mul(0.28)))).level(0).rgb, TSL.vec3(0.24, 0.42, 0.61))
            const amb = TSL.mix(skyS.mul(TSL.mix(TSL.vec3(0.59, 0.82, 1.16), TSL.vec3(1.16, 0.36, 0.13), evening)), TSL.vec3(0.021, 0.052, 0.103), dark).mul(TSL.mix(1.0, 0.22, cloud)).mul(TSL.mix(0.22, 1.0, TSL.smoothstep(-0.20, 0.23, ray.y))).toVar()
            TSL.If(daylight.greaterThan(0), () => {
              const probe = daylightProbe(skyS, ray, uSun).toVar()
              // On coarseMobile q<=1, skip distant heightmap sea-bounce lookup beyond 65u.
              TSL.If(uMobileDiet.lessThan(0.5).or(range.lessThan(65)), () => {
                probe.assign(surfaceBounce(ray, probe, uSun, ptV))
              })
              amb.assign(TSL.mix(amb, probe, daylight))
            })
            const gaze = TSL.vec3(TSL.dot(view.xz, tan), view.y.negate(), facing)
            const shift = TSL.select(lobby.or(centre).or(hall), 0.0, dusk.mul(TSL.smoothstep(28, 70, range)))
            const room = TSL.vec3(0).toVar()
            if (uDistrict) {
              // On coarseMobile q<=1, skip distant 13-branch reflectedCity lookup beyond 75u.
              TSL.If(uDetail.greaterThan(0.5).or(daylight.greaterThan(0)).and(uMobileDiet.lessThan(0.5).or(range.lessThan(75))), () => {
                amb.assign(reflectedCity(ray, amb, az, night, kind, ptV))
              })
              const distantRoom = TSL.select(lobby, 0.0, daylight.mul(TSL.select(uDetail.lessThan(0.5), 1.0, TSL.smoothstep(32, 71, range))))
              room.assign(TSL.select(shift.greaterThanEqual(1), TSL.vec3(0), TSL.vec3(TSL.float(0.051).add(cloud.mul(0.024))).mul(TSL.float(0.82).add(vari.mul(0.36)))))
              if (uRooms) {
                TSL.If(shift.lessThan(1).and(distantRoom.lessThan(1)), () => {
                  const spanR = TSL.select(hotel.or(lobby.and(seed.greaterThan(0.37))), 1.0, TSL.select(lobby, 2.0, 4.0))
                  const gridR = TSL.vec2(uv.x.div(spanR), uv.y), sec = TSL.floor(gridR)
                  const unitR = hash21(TSL.vec2(sec.x, sec.y.add(TSL.floor(seed.mul(843)))))
                  const occR = TSL.smoothstep(TSL.select(hotel, 0.63, 0.465), TSL.select(hotel, 0.795, 0.63), TSL.select(hotel, unitR, hash21(TSL.vec2(sec.y.add(TSL.floor(seed.mul(843))), seed)).mul(0.55).add(unitR.mul(0.45))))
                  const lampR = TSL.mix(TSL.vec3(1, 0.47, 0.17), TSL.vec3(0.68, 0.85, 1), TSL.smoothstep(0.22, 0.71, hash21(TSL.vec2(sec.x, TSL.floor(sec.y.mul(0.33)).add(TSL.floor(seed.mul(321)))))))
                  const act = occR.mul(TSL.float(0.55).add(TSL.fract(unitR.mul(33.47)).mul(0.68))).mul(TSL.float(0.024).add(cloud.mul(0.12)).add(night.mul(0.24)).add(TSL.smoothstep(0.57, 1, night).mul(0.42)))
                  const stockR = TSL.float(0.068).add(unitR.mul(0.131)).mul(TSL.float(1).sub(night.mul(0.92)))
                  const rmC = lampR.mul(TSL.mix(TSL.float(0.006).add(cloud.mul(0.019)).add(night.mul(0.11)), act, detail)).mul(TSL.float(0.39).add(vari.mul(0.61))).add(TSL.vec3(0.31, 0.34, 0.36).mul(stockR)).toVar()
                  const extR = TSL.select(uDetail.greaterThan(1.5), 60.0, TSL.select(uMobileDiet.greaterThan(0.5), 16.0, 27.0))
                  TSL.If(uDetail.greaterThan(0.5).and(range.lessThan(extR)).and(detail.greaterThan(0.06)), () => {
                    const tileR = TSL.vec2(TSL.floor(TSL.fract(unitR.mul(19)).mul(4)), TSL.select(lobby.and(seed.greaterThan(0.37)), 2.0, TSL.select(lobby, 3.0, TSL.select(hotel, 1.0, 0.0))))
                    const rayR = TSL.vec3(gaze.x.negate().div(pitch.x.mul(spanR)), gaze.y.div(pitch.y), gaze.z.div(pitch.y.mul(1.63)))
                    const org = TSL.vec3(TSL.fract(gridR), 0), trv = TSL.vec3(0.5).sub(TSL.sign(rayR).mul(org.sub(0.5))).div(TSL.max(TSL.abs(rayR), TSL.vec3(1e-5)))
                    const rch = TSL.min(trv.z, TSL.min(trv.x, trv.y)), ptR = TSL.clamp(org.add(rayR.mul(rch)), TSL.vec3(0), TSL.vec3(1))
                    const lodR = TSL.clamp(TSL.log2(TSL.max(0.012, fp.y).mul(127)), 0, 4.9)
                    const back = uRooms.sample(roomUV(ptR.xy, tileR)).level(lodR).rgb
                    const obj = uRooms.sample(roomUV(TSL.fract(gridR).add(rayR.xy.mul(0.42).div(TSL.max(rayR.z, 1e-5))), tileR.add(TSL.vec2(0, 4)))).level(lodR)
                    const solid = obj.a.mul(TSL.smoothstep(0.415, 0.435, rch.mul(rayR.z)))
                    const paint = TSL.mix(TSL.select(rch.greaterThanEqual(trv.z.sub(0.0001)), back, TSL.vec3(0.24)), obj.rgb, solid)
                    rmC.assign(TSL.mix(rmC, paint.mul(stockR).add(lampR.mul(act).mul(paint.mul(1.28).add(TSL.smoothstep(0.66, 0.99, paint.r).mul(2.6)))), TSL.float(1).sub(TSL.smoothstep(extR.mul(0.42), extR, range)).mul(TSL.smoothstep(0.06, 0.41, detail))))
                  })
                  room.assign(TSL.mix(rmC, room, distantRoom))
                })
              }
            } else {
              room.assign(TSL.vec3(0.92, 0.68, 0.48).mul(TSL.smoothstep(0.52, 0.8, hash21(TSL.vec2(TSL.floor(uv.x.mul(0.25)), TSL.floor(uv.y).add(seed.mul(200))))).mul(lamp).mul(0.30)))
            }
            if (uLots) {
              TSL.If(uDetail.greaterThan(1.5).and(tower).and(range.lessThan(52)).and(layer.greaterThan(0.30)), () => {
                const nb = nearbyReflection(ray, n, amb, range, ptV)
                const trace = TSL.smoothstep(0.30, 0.61, layer).mul(TSL.float(1).sub(TSL.smoothstep(35, 52, range))).mul(TSL.float(1).sub(optics.mul(TSL.float(0.12).add(TSL.smoothstep(0.042, 0.36, TSL.dot(TSL.abs(amb.sub(nb)), TSL.vec3(0.2126, 0.7152, 0.0722))).mul(0.55)))))
                amb.assign(TSL.mix(amb, nb, trace))
              })
            }
            const align = TSL.max(0, TSL.dot(TSL.normalize(ray), uSun))
            const flare = TSL.pow(align, TSL.mix(335, 116, wet)).toVar()
            TSL.If(optics.greaterThan(0), () => {
              const spr = TSL.float(0.000128).add(TSL.float(1).sub(wet).mul(0.000097))
              const wF = spr.add(TSL.min(0.001, TSL.dot(fp.mul(pitch), fp.mul(pitch)).div(TSL.max(1, range.mul(range))).mul(1.35)))
              const ang = TSL.max(0, TSL.float(2).sub(align.mul(2)))
              const l0 = TSL.float(1).div(TSL.float(1).add(ang.div(wF))), l1 = TSL.float(1).div(TSL.float(1).add(ang.div(0.00167)))
              flare.assign(TSL.mix(flare, spr.mul(1.83).div(wF).mul(l0).mul(l0).add(l1.mul(l1).mul(0.84)).add(flare.mul(0.162)), optics))
            })
            const refl = amb.mul(TSL.mix(0.29, 0.87, fresnel.add(wet.mul(0.06)))).mul(TSL.float(0.89).add(vari.mul(0.16).mul(detail)))
              .add(TSL.vec3(1, 0.76, 0.49).mul(flare).mul(TSL.select(podium, 0.41, 1.0)).mul(TSL.float(1).sub(cloud)).mul(TSL.float(1).sub(dark)).mul(1.7)).toVar()
            const pixel2 = TSL.vec2(TSL.min(TSL.max(fp.x.mul(1.85), 0.002).mul(pitch.x), TSL.max(0.024, range.mul(0.00162))), TSL.max(fp.y.mul(1.85), 0.002).mul(pitch.y))
            TSL.If(dusk.greaterThan(0), () => {
              refl.addAssign(nfSkyline(ray, ptV.y, seed).mul(dusk).mul(TSL.float(0.58).add(fresnel.mul(0.44))))
              TSL.If(hall, () => {
                // HKCEC atrium interior parallax
                const dH = ptV.xz.sub(TSL.vec2(134.04, 172.1))
                const wing = TSL.vec2(dH.x.mul(0.9972).add(dH.y.mul(0.0744)), dH.x.mul(-0.0744).add(dH.y.mul(0.9972)))
                const stepIn = view.div(TSL.clamp(TSL.dot(view, n).negate(), 0.39, 1.0))
                const driftH = TSL.vec2(stepIn.x.mul(0.9972).add(stepIn.z.mul(0.0744)), stepIn.x.mul(-0.0744).add(stepIn.z.mul(0.9972)))
                const high = TSL.smoothstep(3.68, 3.86, ptV.y), spanH = TSL.mix(1.16, 2.34, high), dpH = TSL.float(0.36).add(high.mul(0.57))
                const ins = wing.add(driftH.mul(dpH)), xH = ins.x.add(ins.y.mul(0.24)), back = xH.add(driftH.x.add(driftH.y.mul(0.24)).mul(0.64))
                const fyH = ptV.y.sub(TSL.mix(0.67, 3.92, high)).add(stepIn.y.mul(dpH)).div(spanH), yH = TSL.fract(fyH), pyH = pixel2.y.div(spanH)
                const heat = TSL.mix(TSL.vec3(0.43, 0.77, 0.95), TSL.vec3(1, 0.53, 0.19), high)
                const show = hash21(TSL.vec2(TSL.floor(back.add(2.14).mul(0.42)), TSL.floor(fyH).add(53)))
                const inter = heat.mul(nfLine(yH.sub(0.49), TSL.float(0.39), pyH)).mul(TSL.float(0.071).add(show.mul(0.215)).add(TSL.max(0, yH.sub(0.55)).mul(0.77)))
                  .mul(TSL.float(1).sub(nfLine(TSL.fract(back.mul(0.42)).sub(0.5), TSL.float(0.056), pixel2.x.mul(0.42)).mul(0.78)).sub(nfLine(TSL.fract(back.mul(4.2)).sub(0.5), TSL.float(0.051), pixel2.x.mul(4.2)).mul(0.18)))
                  .add(TSL.vec3(1, 0.73, 0.43).mul(nfLine(yH.sub(0.825), TSL.float(0.021), pyH)).mul(nfLine(TSL.fract(back.mul(1.21)).sub(0.5), TSL.float(0.26), pixel2.x.mul(1.21)).mul(1.43).add(0.21)))
                  .add(heat.mul(nfLine(yH.sub(0.22), TSL.float(0.011), pyH).add(nfLine(yH.sub(0.153), TSL.float(0.043), pyH).mul(0.26))).mul(0.56))
                  .mul(TSL.float(1).sub(nfLine(TSL.fract(xH.mul(0.57)).sub(0.5), TSL.float(0.031), pixel2.x.mul(0.57)).mul(0.81)))
                  .add(heat.mul(nfLine(yH.sub(0.058), TSL.float(0.012), pyH)).mul(0.23))
                room.assign(TSL.mix(room, TSL.mix(room, inter, TSL.smoothstep(-0.4, 0.98, ptV.y).mul(TSL.float(1).sub(TSL.smoothstep(10.42, 11.37, ptV.y))).mul(0.84)), dusk))
              }).ElseIf(shift.greaterThan(0).and(layer.greaterThan(0.05)), () => {
                // On coarseMobile q<=1 beyond 95u, skip per-suite/blind/troffer synthesis for a fast warm-lit facade tone.
                TSL.If(uMobileDiet.greaterThan(0.5).and(range.greaterThan(95)), () => {
                  const fastLit = TSL.mix(TSL.vec3(0.49, 0.79, 1.23), TSL.vec3(1.36, 0.57, 0.17), TSL.mix(0.32, 0.78, TSL.select(hotel, 1.0, 0.0))).mul(TSL.float(0.075).add(vari.mul(0.095)))
                  room.assign(TSL.mix(room, fastLit, shift))
                }).Else(() => {
                  const occN = nfTenants(uv, fp, seed, uTime, TSL.select(hotel, TSL.float(1.0), TSL.float(0.0)), vari).toVar()
                  occN.mulAssign(TSL.select(hotel, 0.84, TSL.select(bank, 0.56, TSL.select(tower, 0.92, 0.8))))
                  TSL.If(plaza.or(hotel), () => { occN.mulAssign(TSL.vec3(1.21, 0.92, 0.53)) })
                  TSL.If(bank.or(icc), () => { occN.mulAssign(TSL.vec3(0.69, 0.93, 1.14)) })
                  room.assign(TSL.mix(room, occN, shift))
                })
              })
            })
            const b = estBase()
            const glazing = TSL.select(icc, b.mul(TSL.vec3(0.12, 0.16, 0.20)).add(refl.mul(1.09)),
              TSL.select(centre.or(plaza), b.mul(TSL.vec3(0.16, 0.24, 0.33)).add(refl.mul(TSL.select(centre, 1.04, 0.99))),
                TSL.select(exchange, b.mul(TSL.vec3(0.22, 0.25, 0.26)).add(refl.mul(0.92)),
                  TSL.select(admiralty, b.mul(TSL.vec3(0.18, 0.24, 0.29)).add(refl.mul(0.96)),
                    TSL.select(hotelEast, b.mul(0.15).add(refl.mul(0.92)),
                      TSL.select(hall, b.mul(TSL.vec3(0.32, 0.42, 0.48)).add(refl.mul(0.81)),
                        b.mul(TSL.select(tower, TSL.vec3(0.28, 0.39, 0.52), TSL.vec3(0.61, 0.70, 0.75))).add(refl.mul(TSL.select(tower, 0.91, 0.41))))))))).toVar()
            TSL.If(podium, () => { glazing.assign(TSL.mix(glazing, b.mul(TSL.vec3(0.18, 0.26, 0.34)).add(refl.mul(0.80)), soft)) })
            glazing.addAssign(room.mul(TSL.mix(0.23, 0.63, TSL.max(lamp, cloud.mul(0.27)))).mul(TSL.float(0.51).add(ao.mul(0.49))))
            // Jardine House circular portholes
            TSL.If(jardine, () => {
              const glassJ = refl.mul(0.97).add(room.mul(TSL.float(0.42).add(lamp.mul(1.47))).mul(ao)).add(b.mul(0.089))
              const qJ = TSL.fract(uv).sub(0.5).mul(pitch), aaJ = TSL.max(0.001, TSL.length(fp.mul(pitch)).mul(0.51))
              const sunW = TSL.vec2(TSL.dot(uSun.xz, tan), uSun.y.negate())
              const halfSpan = TSL.select(alignedJ.greaterThan(0.9), 6.0, 3.5), end = TSL.abs(uv.x.sub(TSL.select(alignedJ.greaterThan(0.9), 0.0, 0.5)))
              const bd = TSL.vec2(0.5).sub(TSL.abs(TSL.fract(uv).sub(0.5)))
              const stn = b.mul(0.91).add(amb.mul(0.058)).mul(TSL.float(1).add(detail.mul(vari.mul(0.092).sub(0.046))).sub(TSL.float(1).sub(TSL.smoothstep(TSL.float(0.014).sub(aaJ), TSL.float(0.014).add(aaJ), TSL.min(bd.x, bd.y))).mul(detail).mul(0.39)))
              TSL.If(end.greaterThan(halfSpan).or(TSL.abs(uv.y).greaterThan(23)), () => {
                setOut(stn)
              }).Else(() => {
                const rJ = TSL.length(qJ), inset = qJ.add(gaze.xy.mul(0.026).div(TSL.max(0.27, gaze.z)))
                const glint = TSL.clamp(TSL.dot(qJ.div(TSL.max(0.001, rJ)), sunW).mul(0.62).add(0.49), 0, 1)
                const cone = stn.mul(TSL.float(0.38).add(glint.mul(0.94))).add(TSL.vec3(0.23, 0.20, 0.15).mul(TSL.pow(glint, 4)).mul(TSL.float(1).sub(night)).mul(TSL.float(1).sub(cloud)))
                const maskP = TSL.float(3.14159265).div(pitch.x.mul(pitch.y))
                const avg = TSL.mix(stn, cone, maskP.mul(0.191 * 0.191)).add(glassJ.sub(cone).mul(maskP.mul(0.164 * 0.164)))
                const coreJ = TSL.mix(cone, glassJ, TSL.float(1).sub(TSL.smoothstep(TSL.float(0.164).sub(aaJ), TSL.float(0.164).add(aaJ), TSL.length(inset))))
                setOut(TSL.mix(avg, TSL.mix(stn, coreJ, TSL.float(1).sub(TSL.smoothstep(TSL.float(0.191).sub(aaJ), TSL.float(0.191).add(aaJ), rJ))), TSL.float(1).sub(TSL.smoothstep(0.078, 0.28, aaJ))))
              })
            }).Else(() => {
              const trim = TSL.mix(b.mul(0.68), TSL.vec3(0.14, 0.17, 0.18).mul(TSL.float(1).sub(night.mul(0.88))), TSL.select(tower, 0.57, 0.2)).toVar()
              TSL.If(hotelEast, () => { trim.assign(TSL.mix(trim, TSL.vec3(0.11, 0.14, 0.169).mul(TSL.float(1).sub(night.mul(0.82))), 0.79)) })
              TSL.If(exchange, () => { trim.assign(TSL.mix(trim, b.mul(1.07).add(TSL.vec3(0.040, 0.031, 0.022).mul(lamp)), 0.52)) })
              TSL.If(podium, () => { trim.assign(TSL.mix(trim, TSL.vec3(0.096, 0.115, 0.123).mul(TSL.float(1).sub(night.mul(0.87))), soft.mul(0.71))) })
              TSL.If(daylight.greaterThan(0), () => {
                const ndl = TSL.max(0, TSL.dot(n, uSun))
                const chroma = TSL.clamp(albedo.add(0.019).div(brightness.add(0.019)), TSL.vec3(0.49), TSL.vec3(1.58))
                const tintS = surveyTint(kind, seed).mul(TSL.mix(TSL.vec3(1), chroma, TSL.select(ifc.or(icc), 0.10, 0.36)))
                const vision = sunGlass(amb, room, tintS, uv, fp, ray, facing, ndl, seed, vari, TSL.float(1).sub(cloud), wet)
                  .mul(TSL.float(0.72).add(ndl.mul(0.28))).add(b.mul(TSL.select(tower, 0.065, 0.17))).add(TSL.vec3(1, 0.83, 0.61).mul(flare).mul(TSL.float(1).sub(cloud)).mul(1.24))
                const gAmt = TSL.select(ifc.or(icc), 0.89, TSL.select(admiralty, 0.76, TSL.select(bank.or(hsbc), 0.54, TSL.select(tower, 0.63, TSL.select(hall, 0.68, TSL.select(hotel, 0.49, 0.56))))))
                glazing.assign(TSL.mix(glazing, vision, gAmt.mul(daylight)))
                const metal = TSL.vec3(0.106, 0.118, 0.121).mul(TSL.float(0.51).add(ndl.mul(0.52))).mul(TSL.select(TSL.abs(kind.sub(21)).lessThan(0.1), 1.64, 1.0))
                trim.assign(TSL.mix(trim, TSL.mix(glazing.mul(0.42).add(metal), glazing.mul(0.93), TSL.smoothstep(0.10, 0.42, fp.x).mul(0.81)), daylight.mul(TSL.select(ifc.or(icc), 0.91, TSL.select(tower, 0.58, 0.44)))))
                // Waterfront offices + mechanical service floors
                TSL.If(tower, () => {
                  const yW = ptV.y
                  const dP = TSL.select(ifc.and(yW.greaterThan(5.9)), TSL.min(TSL.min(TSL.abs(yW.sub(26.5)), TSL.abs(yW.sub(47.5))), TSL.abs(yW.sub(59.5))),
                    TSL.select(icc.and(yW.greaterThan(7.8)), TSL.min(TSL.min(TSL.abs(yW.sub(22.6)), TSL.abs(yW.sub(40.9))), TSL.abs(yW.sub(76.9))),
                      TSL.select(atelier, TSL.min(TSL.min(TSL.abs(yW.sub(21.2)), TSL.abs(yW.sub(34.2))), TSL.min(TSL.abs(yW.sub(42.1)), TSL.abs(yW.sub(44.2)))), 200.0)))
                  const slit = nfLine(dP, TSL.float(0.37), pixel2.y)
                  const finS = TSL.float(0.82).add(TSL.float(1).sub(TSL.smoothstep(0.03, 0.12, pixel2.y)).mul(TSL.cos(yW.mul(63))).mul(0.18))
                  const topS = TSL.select(ifc, TSL.smoothstep(71, 80, yW), TSL.select(icc, TSL.smoothstep(91.74, 95.15, yW), 0.0))
                  glazing.assign(TSL.mix(glazing, TSL.mix(TSL.mix(glazing, glazing.mul(0.37).add(TSL.vec3(0.016, 0.027, 0.031)).mul(finS), slit.mul(0.78)), TSL.vec3(0.37, 0.401, 0.412).mul(TSL.float(0.52).add(ndl.mul(0.48))), TSL.clamp(nfLine(dP.sub(0.34), TSL.float(0.037), pixel2.y).mul(0.61).add(topS.mul(0.26)), 0, 0.72)), daylight))
                })
              })
              const finish = TSL.mix(trim, glazing, clear).toVar()
              TSL.If(optics.greaterThan(0), () => {
                const relief = optics.mul(0.85).mul(TSL.float(1).sub(TSL.smoothstep(0.005, 0.0175, TSL.max(fp.x.mul(pitch.x), fp.y.mul(pitch.y)))))
                TSL.If(relief.greaterThan(0), () => {
                  const xF = TSL.fract(uv.add(0.5)).sub(0.5).mul(pitch), pxF = TSL.max(fp.mul(pitch).mul(2.27), TSL.vec2(0.00064))
                  const hd = TSL.select(ifc, TSL.vec2(0.0079, 0.0125), TSL.select(icc, TSL.vec2(0.0065, 0.009), TSL.vec2(0.007, 0.0106)))
                  const fineF = TSL.vec2(1).sub(TSL.smoothstep(hd.mul(0.86), hd.mul(3.09), pxF))
                  const sunW3 = TSL.vec3(TSL.dot(tan, uSun.xz), uSun.y.negate(), TSL.dot(n, uSun))
                  const par = TSL.clamp(TSL.vec2(0.013, TSL.select(ifc, 0.022, TSL.select(icc, 0.013, 0.016))).mul(TSL.vec2(gaze.x.negate(), gaze.y.negate())).div(TSL.max(0.30, facing)), TSL.vec2(-0.044), TSL.vec2(0.044)).mul(fineF)
                  const cap = plateCov(xF, hd, pxF), lip = plateCov(xF.sub(par.mul(0.5)), hd.add(TSL.abs(par).mul(0.5)), pxF), bead = plateCov(xF.sub(par.mul(0.5)), hd.add(TSL.abs(par).mul(0.5)).add(fineF.mul(0.0038)), pxF)
                  const frontF = unionCov(cap), extr = unionCov(lip), sealF = unionCov(bead), direct = TSL.smoothstep(0.02, 0.36, sunW3.z).mul(TSL.float(1).sub(cloud))
                  const metalF = TSL.mix(trim, TSL.vec3(0.156, 0.177, 0.19), 0.23)
                  const spF = plateCov(xF, TSL.vec2(0, TSL.select(ifc, 0.043, TSL.select(icc, 0.027, 0.032))), pxF).y
                  const bodyF = TSL.mix(glazing, glazing.mul(0.46).add(trim.mul(0.29)), spF)
                  finish.assign(TSL.mix(finish, bodyF.mul(TSL.float(1).sub(sealF)).add(trim.mul(0.14).add(TSL.vec3(0.006, 0.008, 0.011)).mul(sealF.sub(extr))).add(metalF.mul(0.33).mul(extr.sub(frontF))).add(metalF.mul(TSL.float(0.77).add(TSL.max(0, sunW3.z).mul(direct).mul(0.53))).mul(frontF)), relief))
                })
              })
              mixOut(finish, layer)
              // Landmark night accents (ICC, Two IFC, Central Plaza, K11 Atelier, HKCEC, hotel)
              TSL.If(dusk.greaterThan(0).and(centre.not()), () => {
                const y = ptV.y, sides = TSL.float(0.68).add(TSL.abs(n.z).mul(0.32)), acc = TSL.vec3(0).toVar()
                TSL.If(icc.and(y.greaterThan(7.8)), () => {
                  const pI = TSL.vec2(ptV.x.sub(-129.335).mul(0.73743).add(ptV.z.sub(-274.139).mul(0.67543)), ptV.x.sub(-129.335).mul(-0.67543).add(ptV.z.sub(-274.139).mul(0.73743)))
                  const corner = TSL.min(TSL.abs(pI.x), TSL.abs(pI.y)), edgeI = corner.sub(TSL.float(4.92).sub(TSL.max(0, y.sub(40.9)).mul(0.011).add(TSL.smoothstep(76.9, 93.1, y).mul(0.13))))
                  const shaft = nfBand(edgeI, TSL.float(0.086), pixel2.x).add(nfBand(edgeI.add(0.44), TSL.float(0.041), pixel2.x).mul(0.42))
                  const plant = TSL.min(TSL.min(TSL.abs(y.sub(22.6)), TSL.abs(y.sub(40.9))), TSL.abs(y.sub(76.9)))
                  const crown = nfBand(y.sub(93.1), TSL.float(0.056), pixel2.y).add(nfBand(y.sub(95.52), TSL.float(0.058), pixel2.y))
                  const blade = TSL.mix(TSL.vec3(0.19, 0.49, 1), TSL.vec3(0.58, 0.84, 1), TSL.float(0.5).add(TSL.cos(y.mul(0.091).sub(uTime.mul(0.249)).add(corner.mul(0.31))).mul(0.5)))
                  acc.assign(sides.mul(TSL.float(0.89).add(clear.mul(0.11))).mul(blade.mul(shaft).mul(0.61).add(TSL.vec3(0.58, 0.84, 1).mul(crown).mul(0.32)).add(TSL.vec3(0.86, 0.80, 0.66).mul(nfBand(plant, TSL.float(0.093), pixel2.y)).mul(0.47)).add(TSL.smoothstep(91.55, 94.4, y).mul(TSL.vec3(0.019, 0.037, 0.060)))))
                }).ElseIf(ifc.and(y.greaterThan(5.9)), () => {
                  const qI = TSL.abs(TSL.vec2(ptV.x.sub(-148.782).mul(0.86350).add(ptV.z.sub(126.281).mul(0.50435)), ptV.x.sub(-148.782).mul(-0.50435).add(ptV.z.sub(126.281).mul(0.86350))))
                  const cut = TSL.abs(qI.x.sub(qI.y)), cap = TSL.smoothstep(70, 79.8, y)
                  const lift = TSL.min(TSL.min(TSL.abs(y.sub(26.5)), TSL.abs(y.sub(47.5))), TSL.abs(y.sub(59.5)))
                  const sh = nfBand(cut.sub(0.53), TSL.float(0.082), pixel2.x.mul(1.32)).add(nfBand(cut.sub(1.38), TSL.float(0.062), pixel2.x.mul(1.32)).mul(0.27))
                  acc.assign(sides.mul(TSL.vec3(0.58, 0.84, 1).mul(sh.mul(0.35).mul(TSL.float(1).sub(cap))).add(TSL.vec3(0.68, 0.76, 0.74).mul(0.29).mul(nfBand(lift, TSL.float(0.077), pixel2.y))).add(TSL.mix(TSL.vec3(0.27, 0.49, 0.84), TSL.vec3(0.91, 0.96, 1), cap).mul(cap).mul(0.036))))
                }).ElseIf(plaza.and(y.greaterThan(3.55)), () => {
                  const rib = nfBand(TSL.length(ptV.xz.sub(TSL.vec2(147.179, 244.45))).sub(6.55), TSL.float(0.047), pixel2.x.mul(0.62))
                  const lintel = nfBand(y.sub(51.88), TSL.float(0.115), pixel2.y).add(nfBand(y.sub(6.42), TSL.float(0.081), pixel2.y).mul(0.61))
                  acc.assign(sides.mul(TSL.vec3(1, 0.66, 0.24).mul(rib.mul(0.81).add(lintel.mul(0.87))).add(TSL.vec3(0.128, 0.052, 0.009).mul(TSL.float(1).sub(clear)))))
                }).ElseIf(atelier, () => {
                  const ledge = TSL.min(TSL.min(TSL.abs(y.sub(21.2)), TSL.abs(y.sub(34.2))), TSL.min(TSL.abs(y.sub(42.1)), TSL.abs(y.sub(44.2))))
                  acc.assign(sides.mul(TSL.vec3(1, 0.55, 0.19)).mul(nfBand(ledge, TSL.float(0.09), pixel2.y).mul(0.69).add(nfBand(y.sub(52.74), TSL.float(0.105), pixel2.y).mul(0.93)).add(TSL.smoothstep(43, 53.8, y).mul(0.081)).add(TSL.float(1).sub(clear).mul(0.093))))
                }).ElseIf(hall, () => {
                  const lower = TSL.min(TSL.abs(y.sub(2.8)), TSL.abs(y.sub(3.9))), cove = TSL.min(TSL.abs(y.sub(0.7)), TSL.abs(y.sub(8.57)))
                  acc.assign(sides.mul(TSL.vec3(1, 0.55, 0.19).mul(0.48).mul(nfBand(cove, TSL.float(0.074), pixel2.y)).add(TSL.vec3(0.43, 0.90, 0.94).mul(0.22).mul(nfBand(lower, TSL.float(0.06), pixel2.y))).add(TSL.mix(TSL.vec3(0.002, 0.034, 0.045), TSL.vec3(0.054, 0.017, 0.004), TSL.smoothstep(2.3, 5.8, y)).mul(TSL.smoothstep(-0.64, 0.9, y).mul(TSL.float(1).sub(TSL.smoothstep(8.57, 9.45, y)))).mul(clear))))
                }).ElseIf(hotel.and(ptV.z.greaterThan(206).or(ptV.x.greaterThan(99).and(ptV.x.lessThan(119)))), () => {
                  const eave = TSL.select(ptV.z.greaterThan(206), TSL.min(TSL.abs(y.sub(28.61)), TSL.abs(y.sub(23.1))), TSL.min(TSL.abs(y.sub(21.93)), TSL.abs(y.sub(7.83))))
                  acc.assign(TSL.vec3(1, 0.55, 0.19).mul(nfBand(eave, TSL.float(0.073), pixel2.y).mul(0.46).add(TSL.float(1).sub(clear).mul(0.037))))
                })
                em.addAssign(acc.mul(dusk).mul(wall).mul(TSL.float(0.54).add(ao.mul(0.46))))
              })
              // Extruded IFC & ICC frames
              TSL.If(ifc.or(icc).and(ptV.y.greaterThan(8)), () => {
                const pxF = TSL.max(fp.mul(pitch).mul(1.85), TSL.vec2(0.002)), sunF = TSL.max(0, TSL.dot(n, uSun))
                TSL.If(ifc, () => {
                  const qF = TSL.abs(TSL.vec2(ptV.x.sub(-148.782).mul(0.86350).add(ptV.z.sub(126.281).mul(0.50435)), ptV.x.sub(-148.782).mul(-0.50435).add(ptV.z.sub(126.281).mul(0.86350))))
                  const cut = TSL.abs(qF.x.sub(qF.y)).sub(1.96), ledge = TSL.min(TSL.abs(ptV.y.sub(68.34)), TSL.abs(ptV.y.sub(74.64))), cap = TSL.smoothstep(64, 73, ptV.y)
                  const corner = nfLine(cut, TSL.float(0.086), pxF.x), rimF = nfLine(ledge, TSL.float(0.042), pxF.y), bevel = nfLine(cut.sub(0.067), TSL.float(0.014), pxF.x)
                  const metal = TSL.mix(TSL.vec3(0.32, 0.385, 0.41).mul(TSL.float(0.53).add(sunF.mul(0.74))), TSL.vec3(1, 0.73, 0.48).mul(TSL.float(0.023).add(cap.mul(0.073))), lamp)
                  mixOut(metal, TSL.clamp(TSL.max(corner, rimF), 0, 1).mul(TSL.smoothstep(8, 12, ptV.y).mul(TSL.float(1).sub(TSL.smoothstep(77.25, 77.48, ptV.y)))))
                  em.addAssign(TSL.vec3(1, 0.73, 0.48).mul(bevel.mul(TSL.float(0.13).add(sunF.mul(0.31))).add(lamp.mul(corner.mul(0.28).add(rimF.mul(0.17))).mul(TSL.float(0.19).add(cap.mul(0.81))))).mul(TSL.smoothstep(8, 12, ptV.y)))
                }).Else(() => {
                  const qF = TSL.abs(TSL.vec2(ptV.x.sub(-129.335).mul(0.73743).add(ptV.z.sub(-274.139).mul(0.67543)), ptV.x.sub(-129.335).mul(-0.67543).add(ptV.z.sub(-274.139).mul(0.73743))))
                  const taper = TSL.max(0, ptV.y.sub(59)), front = TSL.float(1).sub(TSL.smoothstep(0.10, 0.46, TSL.float(6).sub(taper.mul(0.0215)).sub(TSL.max(qF.x, qF.y))))
                  const trimI = nfLine(TSL.min(qF.x, qF.y).sub(TSL.float(5.17).sub(taper.mul(0.0365))), TSL.float(0.046), pxF.x)
                  const rimI = nfLine(TSL.min(TSL.abs(ptV.y.sub(92.2)), TSL.abs(ptV.y.sub(95.4))), TSL.float(0.043), pxF.y)
                  const steelI = TSL.mix(TSL.vec3(0.32, 0.36, 0.38).mul(TSL.float(0.55).add(sunF.mul(TSL.float(1).sub(cloud)).mul(0.64))), TSL.vec3(0.018, 0.036, 0.048), lamp)
                  mixOut(steelI, TSL.max(trimI.mul(0.44), rimI.mul(0.32)).mul(front).mul(TSL.smoothstep(8, 13, ptV.y)))
                  em.addAssign(TSL.vec3(0.008, 0.018, 0.024).mul(lamp).mul(front).mul(TSL.smoothstep(91.8, 95.4, ptV.y)))
                })
              })
              // Bank of China diagonal steel lattice replacement
              TSL.If(truss, () => {
                const pxW = TSL.max(fp3.y, TSL.max(fp3.x, fp3.z)), cover = nfLine(web, TSL.float(0.164), pxW)
                const core = nfLine(web, TSL.float(0.046), pxW), edgeB = nfLine(web.sub(0.139), TSL.float(0.018), pxW), bead = nfLine(web.sub(0.091), TSL.float(0.009), pxW)
                const alloy = TSL.mix(TSL.vec3(0.64, 0.67, 0.68).mul(TSL.float(0.40).add(TSL.max(0, TSL.dot(n, uSun)).mul(TSL.float(1).sub(cloud)).mul(0.79))), estBase(), 0.23)
                  .mul(TSL.float(0.97).add(edgeB.mul(0.12)).sub(nfLine(TSL.mod(ptV.y.add(0.01), 1.30).sub(0.65), TSL.float(0.007), pxW).mul(0.13)).sub(bead.mul(0.17)).add(core.mul(0.046)))
                const strip = TSL.vec3(0.78, 0.91, 1).mul(TSL.float(0.12).add(core.mul(1.81)).add(edgeB.mul(0.28)).sub(bead.mul(0.08)))
                const fine = TSL.float(1).sub(TSL.smoothstep(0.05, 0.29, TSL.max(fp.x, fp.y.mul(2))))
                mixOut(TSL.mix(alloy.mul(0.68), TSL.vec3(0.018, 0.025, 0.032), lamp), TSL.max(nfLine(TSL.fract(uv.x.add(0.5)).sub(0.5), TSL.float(0.018), fp.x.mul(1.85)), nfLine(TSL.fract(uv.y.mul(2).add(0.5)).sub(0.5), TSL.float(0.014), fp.y.mul(3.7))).mul(fine).mul(0.34))
                mixOut(TSL.mix(alloy, strip, lamp), cover)
              })
              // The Center animated horizontal LED strips
              TSL.If(centre.and(lamp.greaterThanEqual(0.01)).and(ptV.y.greaterThanEqual(5.1)).and(ptV.y.lessThanEqual(58.22)), () => {
                const row = ptV.y.sub(50.24).div(0.740), dLine = TSL.abs(TSL.fract(row.add(0.5)).sub(0.5))
                const w = TSL.max(0.014, fp3.y.mul(0.55 / 0.740))
                const tube = TSL.mix(TSL.float(1).sub(TSL.smoothstep(TSL.float(0.039).sub(w), TSL.float(0.039).add(w), dLine)), 0.078, TSL.smoothstep(0.28, 0.64, w))
                const halo = TSL.float(1).sub(TSL.smoothstep(0.01, 0.24, dLine))
                const cCol = TSL.mix(TSL.mix(TSL.vec3(0.012, 0.56, 0.89), TSL.vec3(0.77, 0.019, 0.39), TSL.float(0.5).add(TSL.sin(TSL.floor(row.add(0.5)).mul(0.086).sub(uTime.mul(0.12))).mul(0.5))), TSL.vec3(0.37, 0.72, 1), TSL.smoothstep(49, 58, ptV.y).mul(0.63))
                col.mulAssign(TSL.float(1).sub(lamp.mul(0.20)))
                em.assign(em.mul(TSL.float(1).sub(lamp.mul(0.20))).add(cCol.mul(lamp).mul(tube.mul(1.92).add(halo.mul(0.21)))))
              })
            })
          })
        })
        // Fixed 4-slot dynamic beam/explosion bounce light cluster.
        // Short-circuits completely via TSL.If(uBounceCount > 0) when idle (0 ALU, 0 BindGroup churn).
        TSL.If(uBounceCount.greaterThan(0).and(frontF.greaterThan(0.5)), () => {
          const bAcc = TSL.vec3(0).toVar()
          const evalSlot = (pr, ci) => {
            const toL = pr.xyz.sub(ptV)
            const d2 = TSL.dot(toL, toL)
            const r2 = TSL.max(pr.w.mul(pr.w), 1e-4)
            const tW = TSL.max(0.0, TSL.float(1.0).sub(d2.div(r2)))
            const invD = TSL.inversesqrt(TSL.max(d2, 1e-4))
            const ndl = TSL.max(0.2, TSL.dot(n, toL.mul(invD)))
            const att = tW.mul(tW).div(TSL.float(1.0).add(d2.mul(0.04))).mul(TSL.step(0.001, pr.w))
            bAcc.addAssign(ci.xyz.mul(ndl.mul(att).mul(ci.w)))
          }
          evalSlot(uBouncePos0, uBounceCol0)
          TSL.If(uBounceCount.greaterThan(1), () => { evalSlot(uBouncePos1, uBounceCol1) })
          TSL.If(uBounceCount.greaterThan(2), () => { evalSlot(uBouncePos2, uBounceCol2) })
          TSL.If(uBounceCount.greaterThan(3), () => { evalSlot(uBouncePos3, uBounceCol3) })
          em.addAssign(bAcc.mul(albedo.add(0.18)))
        })
        return TSL.mat3(TSL.max(col, TSL.vec3(0)), TSL.max(em, TSL.vec3(0)), TSL.vec3(samp.a, 0, 0))
      }, {
        name: 'slEval', type: 'mat3',
        inputs: [
          { name: 'samp', type: 'vec4' }, { name: 'texels', type: 'float' }, { name: 'fp3', type: 'vec3' },
          { name: 'ptV', type: 'vec3' }, { name: 'surveyV', type: 'vec3' }, { name: 'nrmV', type: 'vec3' },
          { name: 'frontF', type: 'float' }
        ]
      })
      const evalOut = TSL.Fn(() => {
        const samp = texNode.toVar()
        const texSz = TSL.vec2(TSL.textureSize(baseTexNode))
        const span = TSL.uv().mul(texSz)
        const dxS = TSL.dFdx(span), dyS = TSL.dFdy(span)
        const texels = TSL.abs(dxS.x.mul(dyS.y).sub(dxS.y.mul(dyS.x))).mul(TSL.inversesqrt(TSL.max(0.0001, TSL.dot(dxS, dxS).add(TSL.dot(dyS, dyS)).mul(0.5))))
        const fp3 = TSL.max(TSL.fwidth(vPoint), TSL.vec3(0.0002))
        const range0 = TSL.length(vPoint.sub(TSL.cameraPosition))
        const magFar = TSL.select(uMobileDiet.greaterThan(0.5), 24.0, 52.0)
        const magBlend = TSL.float(1).sub(TSL.smoothstep(0.30, 0.86, texels)).mul(TSL.float(1).sub(TSL.smoothstep(magFar.mul(0.56), magFar, range0))).mul(TSL.step(0.5, uDetail))
        TSL.If(magBlend.greaterThan(0.01), () => {
          // Jimenez 5-tap C1-continuous High-Acutance Cardinal Bicubic (tau = 0.85, zero extra ReferenceNodes):
          // sharper negative lobes than Catmull-Rom with 100% smooth C1 curves and 0ms CPU NodeFrame overhead.
          const tau = 0.85
          const p = span.sub(0.5), tc = TSL.floor(p), f = p.sub(tc)
          const f2 = f.mul(f), f3 = f2.mul(f), omf = TSL.vec2(1).sub(f)
          const w0 = f.mul(omf).mul(omf).mul(-tau)
          const w1 = TSL.vec2(1).add(f2.mul(tau - 3)).add(f3.mul(2 - tau))
          const w2 = f.mul(tau).add(f2.mul(3 - 2 * tau)).add(f3.mul(tau - 2))
          const w3 = f2.mul(omf).mul(-tau)
          const w12 = w1.add(w2)
          const invSz = TSL.vec2(1).div(TSL.max(texSz, TSL.vec2(1)))
          const uv12 = tc.add(0.5).add(w2.div(TSL.max(w12, TSL.vec2(1e-4)))).mul(invSz)
          const uv0 = tc.sub(0.5).mul(invSz)
          const uv3 = tc.add(2.5).mul(invSz)
          const sC = sampleMapLod0(uv12)
          const cC = sC.mul(w12.x.mul(w12.y))
          const cL = sampleMapLod0(TSL.vec2(uv0.x, uv12.y)).mul(w0.x.mul(w12.y))
          const cR = sampleMapLod0(TSL.vec2(uv3.x, uv12.y)).mul(w3.x.mul(w12.y))
          const cD = sampleMapLod0(TSL.vec2(uv12.x, uv0.y)).mul(w12.x.mul(w0.y))
          const cU = sampleMapLod0(TSL.vec2(uv12.x, uv3.y)).mul(w12.x.mul(w3.y))
          const wSum = w12.x.mul(w12.y).add(w0.x.add(w3.x).mul(w12.y)).add(w12.x.mul(w0.y.add(w3.y)))
          const rawCard = cC.add(cL).add(cR).add(cD).add(cU).div(TSL.max(wSum, 1e-4))
          const peakC = TSL.max(sC.r, TSL.max(sC.g, sC.b))
          const antiHalo = TSL.float(1).sub(TSL.smoothstep(0.84, 0.98, peakC).mul(0.55))
          const cardinal = TSL.clamp(TSL.mix(sC, rawCard, antiHalo), TSL.vec4(0), TSL.vec4(1))
          samp.assign(TSL.mix(samp, cardinal, magBlend))
        })
        return evalSurvey(samp, texels, fp3, vPoint, vSurvey, vNrm, TSL.select(TSL.frontFacing, TSL.float(1), TSL.float(0)))
      })().toVar()
      mat.colorNode = evalOut.element(0)
      mat.emissiveNode = evalOut.element(1)
      mat.opacityNode = evalOut.element(2).x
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
        if (bounceCount > 0 && gl_FrontFacing) outgoingLight += evalBounceLights(vPoint, inverseTransformDirection(normal, viewMatrix), diffuseColor.rgb);
        #include <opaque_fragment>
      `)
    }
    return mat
  }
  return { material, update, setQuality }
}
