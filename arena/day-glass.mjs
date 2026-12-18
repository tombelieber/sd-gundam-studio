// Shared by the surveyed glass and the surrounding streets.
export const dayGlass = /* glsl */`
  // Share the sky orientation and weather response of the painted sky
  // with the former district reflection strips and local roof trace.
  vec3 daylightProbe(vec3 sky, vec3 ray, vec3 solar) {
    float y = max(0.,ray.y);
    float cloud = climate.x;
    float sunset = smoothstep(.04,.7,climate.y);
    float noon = max(0.,dot(ray,solar));
    float value = dot(sky,vec3(.2126,.7152,.0722));
    vec3 day = mix(sky*vec3(.75,1.,1.14),sky,smoothstep(.16,.5,value))*1.27;
    vec3 blue = mix(vec3(.56,.747,.964),vec3(.047,.186,.473),smoothstep(.05,.56,y));
    day = mix(blue,day,.58+.13*noon);
    vec3 eve = mix(vec3(1.20,.35,.14),vec3(.115,.135,.324),smoothstep(.02,.57,y));
    vec3 ambient = mix(day,eve*(.29+.96*value),sunset);
    ambient = mix(ambient,vec3(.14,.205,.262)*(.54+.54*value),smoothstep(.06,1.,cloud));
    vec3 ground = mix(vec3(.101,.134,.155),vec3(.148,.089,.062),sunset);
    float spec = noon*noon;
    spec *= spec;
    ambient += mix(vec3(.39,.30,.22),vec3(.81,.29,.075),sunset)*spec*spec*spec*(1.-cloud);
    return mix(ground,ambient,smoothstep(-.16,.024,ray.y));
  }

  // Distort at the scale of a pane, never per vertex or screen pixel.
  vec3 paneRay(vec3 ray, vec3 tangent, vec2 uv, vec2 footprint, float choice) {
    float sharp = 1.-smoothstep(.13,.49,max(footprint.x,footprint.y));
    vec2 delta = (fract(uv)-.5)*(.009+.01*choice);
    vec2 shim = vec2(choice,fract(choice*12.17))-.5;
    vec2 offset = (delta+.012*shim)*sharp;
    return normalize(ray+tangent*offset.x+vec3(0.,offset.y,0.));
  }


  // Two interfaces. The outer lite has ordinary Fresnel response. A
  // coloured film on the inner surface returns the tinted second image.
  vec3 sunGlass(vec3 exterior, vec3 interior, vec3 coating, vec2 uv, vec2 fw,
                vec3 ray, float nv, float ndl, float seed, float pane,
                float litSun, float wet) {
    // Use a single effective film when the projected pane is subpixel.
    if (detailLevel<.5 || fw.y>.29) {
      float angle = 1.-nv;
      float fresnel = angle*angle*angle;
      vec3 film = mix(coating*(.28+.13*seed),vec3(.89),fresnel);
      vec3 room = mix(interior,vec3(.043+.072*ndl*litSun),.35);
      return exterior*film+room*(.32-.25*fresnel);
    }
    float floorVis = 1.-smoothstep(.06,.36,fw.y);
    float paneVis = 1.-smoothstep(.035,.22,max(fw.x,fw.y));
    float sunlight = ndl*litSun;
    float level = floor(uv.y);
    float story = hash21(vec2(level+13.7,seed*53.1+7.3))-.5;
    float zone = hash21(vec2(floor(level*.25)+3.1,seed*29.7+19.3))-.5;
    float shift = mix(story,zone,.45)*floorVis;
    float choice = (pane-.5)*paneVis;
    float tilt = .045*story*floorVis+.065*choice;
    float cosine = clamp(nv+tilt,.03,1.);
    float rough = mix(.042,.125,fract(seed*7.31))+.055*shift+.045*choice;
    rough = clamp(rough*(1.-.58*wet),.018,.22);
    float x = 1.-cosine;
    float x3 = x*x*x;
    float outer = mix(mix(.045,.024,wet),.95-.85*rough,mix(x3*x*x,x3,.22));
    float lum = dot(coating,vec3(.2126,.7152,.0722));
    vec3 tint = clamp(coating/max(lum,.25),.57,1.37);
    float tier = clamp((lum-.5)*.65+seed*.55,.0,1.);
    float factor = mix(mix(.162,.311,tier),.70,x3*.65);
    vec3 film = mix(vec3(1.),vec3(.91,1.015,1.07),cosine*x*2.6);
    vec3 inner = min(factor*tint*film*(1.+shift*.083+.093*choice),vec3(.75));
    vec3 total = outer+((1.-outer)*(1.-outer))*inner/(1.-outer*inner);
    float horizon = 1./(1.+7.*ray.y*ray.y);
    vec3 reflected = exterior*total*(1.+tilt*(1.1+1.9*horizon))*(1.-.38*rough);

    float avg = mix(.23,.53,fract(seed*3.71))+.14*sunlight;
    float drop = clamp(avg+shift*.38+choice*.72,.0,.87);
    float aa = max(fw.y*1.35,.021);
    float lowered = mix(drop,1.-smoothstep(drop-aa,drop+aa,fract(uv.y)),floorVis);
    float slat = abs(fract(uv.y*9.)*2.-1.)-.5;
    slat *= .42*(1.-smoothstep(.004,.031,fw.y));
    vec3 room = mix(vec3(.026+.015*litSun),interior,mix(.21,1.,paneVis));
    vec3 blind = vec3(.025,.028,.032)+vec3(.137,.123,.097)*sunlight+room*.22;
    blind *= (1.+slat)*(1.+zone*.21*floorVis);
    vec3 transmission = mix(vec3(.92,1.,.96),tint,.25)*(mix(.47,.32,tier)*(.76+.24*cosine));
    return reflected+mix(room,blind,lowered)*(vec3(1.)-total)*transmission;
  }
`

export const daySurvey = /* glsl */`
  // Survey colour already includes illumination from the survey flight.
  // Recover broad present-time orientation without losing signs, stonework
  // or the on-site shadow data near columns and overhangs.
  vec3 surveyDiffuse(vec3 colour, vec3 albedo, vec3 normal, float ao, float daylight) {
    float light = max(0.,dot(normal,districtSun));
    float lift = .56+.44*smoothstep(.0,23.,vPoint.y);
    float late = smoothstep(.05,.70,climate.y);
    vec3 sky = mix(vec3(.204,.271,.334),vec3(.16,.151,.172),late);
    vec3 sunlit = mix(vec3(1.26,1.124,.932),vec3(1.44,.704,.357),late);
    float clear = 1.-.87*climate.x;
    float flank = dot(normal.xz,vec2(-.75,-.59));
    float bounce = max(.0,flank)*lift;
    vec3 body = albedo*(sky*lift+sunlit*light*clear+.062*bounce)*ao;
    return mix(colour,body,daylight*.56);
  }

  // Window coating and pressure plates vary with the actual material.
  vec3 surveyTint(float kind,float seed) {
    if (abs(kind-6.)<.1) return vec3(.57,.81,.93);
    if (abs(kind-8.)<.1) return vec3(.52,.81,.82);
    if (abs(kind-9.)<.1) return vec3(.51,.68,.85);
    if (abs(kind-10.)<.1) return vec3(.77,.90,.99);
    if (abs(kind-11.)<.1) return vec3(.74,.86,.86);
    if (abs(kind-13.)<.1) return vec3(.52,.82,.81);
    if (abs(kind-14.)<.1) return vec3(.92,.79,.62);
    if (abs(kind-16.)<.1) return vec3(.69,.81,.79);
    if (abs(kind-19.)<.1) return vec3(.47,.61,.88);
    if (abs(kind-20.)<.1) return vec3(.62,.79,.87);
    if (abs(kind-21.)<.1) return vec3(.73,.83,.91);
    return mix(vec3(.71,.84,.92),vec3(.89,.90,.85),seed);
  }

  // The newer Cheung Kong Center and AIA Central are both general office
  // glass in the survey. Identify the two surfaces by their registered
  // material seed and footprint. Keep the measured pitch and phase in
  // world coordinates, even when a pane falls below one pixel.
  vec3 waterfrontOffices(vec3 glass, float seed, vec3 normal, float footprint, float sunlight) {
    bool cobalt = abs(seed-254./255.)<.001 && length(vPoint.xz-vec2(-80.8,220.1))<6.9;
    bool silver = abs(seed-181./255.)<.001 && length(vPoint.xz-vec2(-96.2,214.7))<6.1;
    if (!cobalt && !silver) return glass;
    bool front = abs(normal.z)>.7;
    float pitch = cobalt ? .957 : .911;
    float phase = cobalt ? .636 : .147;
    if (front) {
      pitch = cobalt ? (normal.z<0.?.962:.956) : (normal.z<0.?.899:.915);
      phase = cobalt ? (normal.z<0.?.528:.647) : (normal.z<0.?.425:.069);
    }
    float vertical = (vPoint.y-phase)/pitch;
    float scale = max(.002,footprint/pitch);
    float rib = nfLine(fract(vertical+.5)-.5,.055,scale);
    rib = mix(rib,.11,smoothstep(.20,.45,scale));
    vec3 tint = cobalt ? vec3(.59,.68,.85) : vec3(.86,.94,.92);
    vec3 frame = vec3(.159,.184,.208)*(.74+.66*sunlight);
    vec3 result = mix(glass*tint,frame,rib*.77);
    return mix(glass,result,smoothstep(3.7,5.3,vPoint.y));
  }

  // Service floors align to envelope transitions in the survey, which
  // have distinct louvre banks and silver mechanical pressure plates.
  vec3 serviceDay(vec3 glass, float kind, vec2 width, float sunlight) {
    float y = vPoint.y;
    float distanceToPlant = 200.;
    float edge = 0.;
    float top = 0.;
    if (abs(kind-6.)<.1 && y>5.9) {
      vec2 q = abs(mat2(.86350,-.50435,.50435,.86350)*(vPoint.xz-vec2(-148.782,126.281)));
      distanceToPlant = min(min(abs(y-26.5),abs(y-47.5)),abs(y-59.5));
      edge = nfLine(abs(q.x-q.y)-.53,.072,width.x);
      top = smoothstep(71.,80.,y);
    } else if (abs(kind-10.)<.1 && y>7.8) {
      vec2 q = abs(mat2(.73743,-.67543,.67543,.73743)*(vPoint.xz-vec2(-129.335,-274.139)));
      float taper = max(.0,y-40.9)*.011+.13*smoothstep(76.9,93.1,y);
      distanceToPlant = min(min(abs(y-22.6),abs(y-40.9)),abs(y-76.9));
      edge = nfLine(min(q.x,q.y)-(4.92-taper),.095,width.x);
      top = smoothstep(91.74,95.15,y);
    } else if (abs(kind-11.)<.1) {
      distanceToPlant = min(min(abs(y-21.2),abs(y-34.2)),min(abs(y-42.1),abs(y-44.2)));
    } else return glass;
    float slit = nfLine(distanceToPlant,.37,width.y);
    float detail = 1.-smoothstep(.03,.12,width.y);
    float fin = .82+detail*.18*cos(y*63.);
    float lip = nfLine(distanceToPlant-.34,.037,width.y);
    vec3 glow = vec3(.37,.401,.412)*(.52+.48*sunlight);
    vec3 screen = (glass*.37+vec3(.016,.027,.031))*fin;
    glass = mix(glass,screen,slit*.78);
    return mix(glass,glow,clamp(.61*lip+edge*.47+top*.26,.0,.72));
  }
`

export const dayFins = /* glsl */`
  // Integrate both faces of a vertical sunshade, its cast shade and one
  // spandrel over a pixel. Physical widths approach average coverage at
  // distance instead of blinking as the camera crosses panes.
  vec3 sunFins(vec3 glass, vec3 metal, vec2 uv, vec2 fw, vec2 modules,
               float flank, float seed, float shadow, float visibility) {
    float family = fract(seed*4.83);
    float count = family<.33 ? 1. : family<.67 ? 2. : 3.;
    float side = flank<.0 ? -1. : 1., incidence = abs(flank);
    float halfFin = family<.33 ? .012 : family<.67 ? .051 : .029;
    float shade = (.11+.075*count)*incidence/count;
    float spandrel = family<.33 ? .24 : family<.67 ? .05 : .135;
    float x = -side*uv.x/count;
    vec4 phase = vec4(x+halfFin,x,x-halfFin,uv.y+.5*spandrel);
    vec4 width = vec4(halfFin,halfFin,shade,spandrel);
    vec4 stepSize = vec4(vec3(fw.x/count),fw.y);
    vec4 a = phase-stepSize, b = phase+stepSize;
    vec4 area = (floor(b)-floor(a))*width+min(fract(b),width)-min(fract(a),width);
    vec4 cover = clamp(area/(2.*stepSize),0.,1.);
    cover = mix(cover,width,smoothstep(.25,.5,stepSize));
    float shine = .61+.39*fract(seed*3.73);
    vec3 alloy = family<.33 ? vec3(.37,.41,.445) : family<.67
      ? vec3(.418,.391,.34) : vec3(.178,.198,.216);
    vec3 anodised = mix(metal,alloy*(.21+.72*visibility*shadow),.45)*shine;
    float power = smoothstep(.02,.32,visibility)*shadow;
    vec3 spandrelColor = family<.33 ? glass*.32+anodised*.27 : glass*.62+anodised*.09;
    vec3 result = mix(glass,spandrelColor,cover.w);
    vec2 rib = cover.xy;
    float shadowArea = max(0.,min(cover.z,1.-rib.x-rib.y));
    result *= 1.-.38*shadowArea*power;
    vec3 profile = anodised*(1.+.47*incidence*power);
    result = mix(result,profile,rib.x);
    result = mix(result,anodised*.66,rib.y);
    // Existing mechanical recesses and service cores are modelled
    // separately. Terminate fins cleanly against the parapet.
    float trim = smoothstep(.37,.84,uv.y)*smoothstep(.21,.64,modules.y-uv.y);
    return mix(glass,result,trim);
  }
`
