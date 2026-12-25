// Accents follow changes of plane from the surveyed Hong Kong buildings.
// Their palettes and motion are original in-game lighting designs.
export const nightLandmarks = /* glsl */`
  float nfBand(float distanceToAxis,float radius,float span) {
    if (abs(distanceToAxis)>radius*4.+.09+.5*span) return 0.;
    float far = smoothstep(.018,.22,span);
    float edge = mix(.36,.83,far);
    float core = nfLine(distanceToAxis,radius*edge,span);
    float rail = .43*nfLine(abs(distanceToAxis)-radius*1.59,.154*radius,span);
    return core+.073*(1.-smoothstep(.0,radius*4.+.09,abs(distanceToAxis)))+rail;
  }
  vec3 nfRoof(vec3 roof, vec3 n, vec3 view) {
    vec2 wing = mat2(.9972,.0744,-.0744,.9972)*(vPoint.xz-vec2(134.04,172.1));
    float fall = smoothstep(3.,16.,abs(wing.x));
    float kick = max(0.,dot(reflect(view,n),vec3(-.23,.89,.39)));
    float lamp = smoothstep(.32,.86,climate.y);
    float sweep = .5+.5*sin(programmeTime*.95+vPoint.x*.018+vPoint.z*.014);
    vec3 solTint = mix(vec3(.018,.045,.075),vec3(.055,.038,.095),sweep);
    vec3 lift = mix(vec3(.016,.033,.047),solTint,fall);
    lift += vec3(.14,.18,.22)*kick*kick*kick;
    return roof + lamp*n.y*lift*.68;
  }

  // Stone facades. Aim pools up the solid walls of the Cultural Centre
  // without opening any windows on the concert-hall side.
  vec3 nfStone(vec3 base, vec3 albedo, vec3 n, float kind, float ao) {
    float y = vPoint.y;
    if (abs(kind-7.)<.1) {
      float arch = smoothstep(4.05,4.32,y)*(1.-smoothstep(6.31,7.4,y));
      return base+ao*(.19+.87*arch)*vec3(1.,.46,.13)*albedo;
    }
    if (kind<1.5 && vPoint.x>61.6 && vPoint.x<91.2 && vPoint.z<-47. && vPoint.z>-73.) {
      float front = 1.-smoothstep(.18,.55,abs(n.y));
      float u = (vPoint.x+.22*vPoint.z)/2.5;
      float source = abs(fract(u)-.5);
      float cone = 1.-smoothstep(.041,.25+.064*max(0.,y),source);
      float energy = cone/(1.+.27*max(0.,y));
      vec3 light = vec3(.26,.12,.052)*energy;
      float tint = smoothstep(.35,9.,y);
      light += mix(vec3(.041,.018,.012),vec3(.111,.043,.018),tint);
      return base+front*light*(.38+albedo)*ao;
    }
    return base;
  }

  // Cast to two internal elevations through the HKCEC curtain wall. The
  // mezzanine and steel trusses shift against the curtain under flight.
  vec3 nfAtrium(vec3 office, vec3 n, vec3 view, vec2 pixel) {
    vec2 wing = mat2(.9972,.0744,-.0744,.9972)*(vPoint.xz-vec2(134.04,172.1));
    float angle = clamp(-dot(view,n),.39,1.);
    vec3 stepIn = view/angle;
    vec2 drift = mat2(.9972,.0744,-.0744,.9972)*stepIn.xz;
    float high = smoothstep(3.68,3.86,vPoint.y);
    float span = mix(1.16,2.34,high);
    float floorY = mix(.67,3.92,high);
    float depth = .36+.57*high;
    vec2 inside = wing+drift*depth;
    float x = inside.x+.24*inside.y;
    float back = x+.64*(drift.x+.24*drift.y);
    float fy = (vPoint.y-floorY+stepIn.y*depth)/span;
    float px = pixel.x;
    float py = pixel.y/span;
    float y = fract(fy);
    // Ceiling rails, projecting balcony fascia and luminous linear coves.
    float opening = nfLine(y-.49,.39,py);
    float cove = nfLine(y-.825,.021,py);
    float ceiling = max(0.,y-.55);
    float bay = floor((back+2.14)*.42);
    float show = hash21(vec2(bay,floor(fy)+53.));
    vec3 heat = mix(vec3(.43,.77,.95),vec3(1.,.53,.19),high);
    vec3 exhibition = heat*opening*(.071+.215*show+.77*ceiling);
    float slot = nfLine(fract(back*.42)-.5,.056,px*.42);
    float post = nfLine(fract(x*.57)-.5,.031,px*.57);
    float rib = nfLine(fract(back*4.2)-.5,.051,px*4.2);
    vec3 interior = exhibition*(1.-.78*slot-.18*rib);
    float soffit = nfLine(fract(back*1.21)-.5,.26,px*1.21);
    interior += (1.43*soffit+.21)*cove*vec3(1.,.73,.43);
    float ledge = nfLine(y-.22,.011,py)+.26*nfLine(y-.153,.043,py);
    interior += heat*.56*ledge;
    interior *= 1.-.81*post;
    float band = nfLine(y-.058,.012,py);
    interior += band*heat*.23;
    float activeArea = smoothstep(-.4,.98,vPoint.y)*(1.-smoothstep(10.42,11.37,vPoint.y));
    return mix(office,interior,activeArea*.84);
  }

  vec3 nfAccent(float kind, vec3 n, vec2 pixel, float clear) {
    float y = vPoint.y;
    vec3 warm = vec3(1.,.55,.19), ice = vec3(.58,.84,1.);
    float span = pixel.y;
    float across = pixel.x;
    float sides = .68+.32*abs(n.z);
    if (abs(kind-10.)<.1 && y>7.8) {
      // ICC. Three plant levels, a stepped double crown and the two
      // receding flanges each side of its subtly flared envelope.
      vec2 plan = mat2(.73743,-.67543,.67543,.73743)*(vPoint.xz-vec2(-129.335,-274.139));
      float corner = min(abs(plan.x),abs(plan.y));
      float taper = max(.0,y-40.9)*.011+.13*smoothstep(76.9,93.1,y);
      float edge = corner-(4.92-taper);
      float shaft = nfBand(edge,.086,across)+.42*nfBand(edge+.44,.041,across);
      float plant = min(min(abs(y-22.6),abs(y-40.9)),abs(y-76.9));
      float light = .47*nfBand(plant,.093,span);
      float crown = nfBand(y-93.1,.056,span)+nfBand(y-95.52,.058,span);
      float wave = .5+.5*cos(.091*y-.249*programmeTime+.31*corner);
      vec3 blade = mix(vec3(.19,.49,1.),ice,wave);
      vec3 spill = smoothstep(91.55,94.4,y)*vec3(.019,.037,.060);
      float bracket = .89+.11*clear;
      return bracket*sides*(.61*blade*shaft+ice*(.32*crown)+vec3(.86,.80,.66)*light+spill);
    }
    if (abs(kind-6.)<.1 && y>5.9) {
      // Two IFC. Scalloped shoulders return into concentric steel ribs.
      vec2 q = abs(mat2(.86350,-.50435,.50435,.86350)*(vPoint.xz-vec2(-148.782,126.281)));
      float cut = abs(q.x-q.y);
      float lift = min(min(abs(y-26.5),abs(y-47.5)),abs(y-59.5));
      float cap = smoothstep(70.,79.8,y);
      float shoulders = nfBand(cut-.53,.082,1.32*across)+.27*nfBand(cut-1.38,.062,1.32*across);
      float blade = .35*shoulders*(1.-cap);
      vec3 neck = mix(vec3(.27,.49,.84),vec3(.91,.96,1.),cap);
      return sides*(ice*blade+vec3(.68,.76,.74)*.29*nfBand(lift,.077,span)+neck*cap*.036);
    }
    if (abs(kind-14.)<.1 && y>3.55) {
      // The clock and the illuminated pyramid above 52.1 have their
      // own material and simulated time sequence.
      vec2 p = vPoint.xz-vec2(147.179,244.45);
      float apex = length(p);
      float rib = nfBand(apex-6.55,.047,across*.62);
      float lintel = nfBand(y-51.88,.115,span)+.61*nfBand(y-6.42,.081,span);
      return sides*(vec3(1.,.66,.24)*(.81*rib+.87*lintel)+(1.-clear)*vec3(.128,.052,.009));
    }
    if (abs(kind-11.)<.1) {
      // K11 Atelier. The stepped terraces share the same game-space
      // height as the real projecting slabs.
      float ledge = min(min(abs(y-21.2),abs(y-34.2)),min(abs(y-42.1),abs(y-44.2)));
      float cap = nfBand(y-52.74,.105,span);
      float spill = .081*smoothstep(43.,53.8,y)+.093*(1.-clear);
      return sides*warm*(.69*nfBand(ledge,.09,span)+.93*cap+spill);
    }
    if (abs(kind-8.)<.1) {
      float lower = min(abs(y-2.8),abs(y-3.9));
      float cove = min(abs(y-.7),abs(y-8.57));
      vec3 spill = mix(vec3(.002,.034,.045),vec3(.054,.017,.004),smoothstep(2.3,5.8,y));
      float interior = smoothstep(-.64,.9,y)*(1.-smoothstep(8.57,9.45,y));
      return sides*(warm*.48*nfBand(cove,.074,span)+vec3(.43,.90,.94)*.22*nfBand(lower,.06,span)+spill*interior*clear);
    }
    if (abs(kind-3.)<.1) {
      float eave = min(abs(y-21.93),abs(y-7.83));
      if (vPoint.z>206.) eave = min(abs(y-28.61),abs(y-23.1));
      if (vPoint.z>206. || (vPoint.x>99. && vPoint.x<119.)) {
        return warm*(.46*nfBand(eave,.073,span)+.037*(1.-clear));
      }
    }
    return vec3(0.);
  }
`
