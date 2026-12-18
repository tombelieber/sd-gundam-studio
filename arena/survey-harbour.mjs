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
    // Fan the standing seams from the spine towards the harbour eaves.
    float spread = 1.+.24*smoothstep(3.,30.,-local.y);
    vec2 uv = vec2(local.x/spread,local.y+.018*local.x*local.x)/vec2(.20,1.58);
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
    // A folded seam has a dark return and a separate sky-facing edge.
    float course = mod(uv.x+4.,8.)-4.;
    float valley = nfLine(course,.125,2.*fw.x);
    float fold = nfLine(course-.16,.055,2.*fw.x);
    float ridge = nfLine(local.x,.40,fw.x*.4);
    float roll = dot(n,vec3(-.53,.66,.53));
    coat *= (.62+.31*roll)*(1.+near*(.14*grain-.49*joint.x-.35*joint.y));
    coat *= 1.-.48*valley-.19*ridge;
    coat += (fold+.21*ridge)*mix(vec3(.32,.36,.41),vec3(.049,.088,.121),lamp);
    // Warm spill on the lower perimeter of the outer shell.
    float eave = 1.-smoothstep(6.65,9.7,vPoint.y);
    coat += lamp*vec3(.32,.147,.048)*eave*eave;
    return mix(base,coat,panel);
  }
  // Only the underside of the harbour shell faces the warm foyer.
  vec3 hallSoffit(vec3 base, vec3 n, float evening, vec3 footprint) {
    vec2 q = mat2(.9972,.0744,-.0744,.9972)*(vPoint.xz-vec2(134.04,172.1));
    float bay = q.x+.013*q.y*q.y;
    float pixel = max(.002,footprint.x+.026*abs(q.y)*footprint.z);
    float seam = nfLine(mod(bay+.16,.32)-.16,.011,pixel);
    float rib = nfLine(mod(bay+1.28,2.56)-1.28,.06,pixel);
    float head = smoothstep(5.,11.,vPoint.y)*smoothstep(3.,23.,-q.y);
    float bounce = smoothstep(-31.,-20.,q.y)*(.32+.68*abs(n.y));
    float wash = head*(.18+.82*bounce);
    vec3 fill = mix(vec3(.052,.067,.085),vec3(.32,.146,.061),evening);
    vec3 lining = base*.64+fill*(.12+.88*wash);
    lining += vec3(.28,.134,.049)*rib*evening*wash;
    return mix(base,lining*(1.-.31*seam-.35*rib),smoothstep(.36,.62,-n.y));
  }
`
