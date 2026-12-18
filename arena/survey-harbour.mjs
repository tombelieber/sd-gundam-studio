// Four quarter-hour lights on the Wan Chai mast, in simulation time.
// Sequence based on the building operator's colour clock demonstration
// at https://www.centralplaza.com.hk/#lightime
export const harbourLights = /* glsl */`
  vec3 plazaHue(float hour) {
    float h = mod(hour,6.);
    if (h<1.) return vec3(1.,.019,.011);
    if (h<2.) return vec3(.95,.94,1.);
    if (h<3.) return vec3(.74,.014,.93);
    if (h<4.) return vec3(.97,.82,.026);
    if (h<5.) return vec3(.93,.14,.42);
    return vec3(.037,.74,.12);
  }
  vec3 plazaClock(float band) {
    // One scene day lasts 234 seconds. The top band changes first.
    float tick = mod(programmeTime * (96./234.),24.) + band;
    float hour = floor(tick*.25);
    return mix(plazaHue(hour),plazaHue(hour+1.),smoothstep(3.82,4.,mod(tick,4.)));
  }

  vec3 plazaCrown(vec3 base, vec3 albedo, vec3 n, float lamp, bool panel) {
    float y = vPoint.y;
    float width = max(.021,fwidth(y));
    float gold = smoothstep(.016,.19,albedo.r-albedo.b);
    float shade = .76+.24*dot(n,vec3(.52,.32,-.78));
    float luma = dot(albedo,vec3(.2126,.7152,.0722));
    vec3 brass = vec3(1.,.685,.264);
    vec3 silver = vec3(.89,.96,1.);
    // The tapered aerial sits above the four illuminated spandrels.
    if (y>64.52) {
      float taper = smoothstep(64.42,64.99,y);
      return base + lamp*shade*mix(brass*.61,silver*.98,taper);
    }
    if (panel || y>60.78) {
      // Integrate coverage over the pixel. At distance, several colours
      // may be present in a single pixel on the actual model.
      vec4 bands = vec4(61.24,62.094,62.948,63.802);
      vec4 mask = clamp((.296+.5*width-abs(y-bands))/width,0.,min(1.,.592/width));
      vec3 neon = plazaClock(0.)*mask.x + plazaClock(1.)*mask.y
                + plazaClock(2.)*mask.z + plazaClock(3.)*mask.w;
      if (!panel) return base + brass*lamp*shade*(.19+.73*luma)+neon*.083*lamp;
      float separator = 1.-dot(mask,vec4(1.));
      float side = abs(dot(vec2(n.z,-n.x),vPoint.xz-vec2(147.179,244.45)));
      separator = max(separator,smoothstep(.35,.41,side));
      vec3 paint = mix(vec3(.012,.023,.038),brass*.43,separator)*shade;
      vec3 pulse = neon*(1.-smoothstep(.35,.41,side));
      float close = 1.-smoothstep(.018,.06,width);
      float tube = cos(75.*(y-61.24));
      return paint+mix(.045,.93,lamp)*pulse*(1.+close*.19*tube);
    }
    float roof = smoothstep(55.2,56.6,y);
    float lift = (.18+.16*roof)*(.43+1.75*luma);
    return base + lamp*shade*mix(silver*lift,brass*.82,gold);
  }

  // HKCEC. The source images already contain the central skylights,
  // outer slots and spine. Add small aluminium joints in the roof plane.
  vec3 hallRoof(vec3 base, vec3 albedo, vec3 n, vec3 view, float lamp) {
    vec2 d = vPoint.xz - vec2(134.04,172.1);
    vec2 local = vec2(dot(d, vec2(.9972,-.0744)),dot(d, vec2(.0744,.9972)));
    float white = min(albedo.r,min(albedo.g,albedo.b));
    float panel = smoothstep(.10,.43,white)*smoothstep(.44,.81,n.y);
    vec2 uv = local/vec2(.20,1.58);
    vec2 fw = max(.57*fwidth(uv),vec2(.001));
    float near = 1.-smoothstep(.19,.58,fw.x);
    vec2 px = fract(uv)-.5;
    vec2 seam = .5-abs(px);
    vec2 joint = 1.-smoothstep(vec2(.016,.006)-fw,vec2(.016,.006)+fw,seam);
    float grain = hash21(floor(uv))-.5;
    vec3 sky = mix(vec3(.33,.61,.91),vec3(.024,.084,.21),lamp);
    float wet = climate.w;
    vec3 ray = reflect(view,n);
    float glint = pow(max(.0,dot(ray,districtSun)),mix(73.,166.,wet))*(1.-climate.x)*(1.-climate.y);
    float sheen = pow(1.-max(.01,abs(dot(view,n))),3.);
    vec3 coat = base*vec3(.78,.82,.86);
    coat += sky*(.08+.44*sheen+.07*wet);
    coat += vec3(.86,.66,.41)*glint*(.52+near*.18*grain);
    coat += lamp*vec3(.014,.036,.065);
    coat *= 1.+near*(.08*grain-.36*joint.x-.28*joint.y);
    return mix(base,coat,panel);
  }
`
