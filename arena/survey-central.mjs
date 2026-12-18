// Measured facade rhythms for the Central waterfront.
export const centralLights = /* glsl */`
  bool jardineWindows(float kind) {
    return abs(kind-17.)<.1 && vPoint.y>1.48 && vPoint.y<32.52;
  }
  float hsbcMasts(inout vec3 base, vec3 albedo, vec3 n, float lamp) {
    // Cast steel masts mark the two rows of four measured support frames.
    vec2 pos = vPoint.xz-vec2(-143.4,237.3);
    float u = dot(pos,vec2(.963,.269))-.105;
    float v = dot(pos,vec2(-.269,.963))+.26;
    float span = abs(abs(u)-3.80);
    float front = smoothstep(5.12,5.21,abs(v));
    float tube = 1.-smoothstep(.095,.17,abs(span-.472));
    float module = 1.-smoothstep(.52,.65,abs(mod(v,3.25)-1.625));
    float mast = module*tube;
    float rise = .465*max(0.,abs(u)-.23);
    vec4 crossbar = vec4(7.36,14.40,20.65,26.10);
    vec4 edges = min(abs(vPoint.y-crossbar),abs(vPoint.y-crossbar-rise));
    float arm = min(min(edges.x,edges.y),min(edges.z,edges.w));
    float truss = (1.-smoothstep(.115,.236,arm))*(1.-smoothstep(3.08,3.6,abs(u)));
    float silver = smoothstep(.074,.45,min(albedo.r,min(albedo.g,albedo.b)));
    float top = smoothstep(1.,3.,vPoint.y);
    float structure = max(mast,front*truss);
    float steel = max(structure,silver)*top;
    float rim = smoothstep(.12,.36,abs(n.y));
    vec3 cool = vec3(.67,.86,1.);
    base += lamp*steel*cool*(.024+.246*structure+.059*rim)*(.43+.88*silver);
    return steel;
  }

  // Each mechanical level restarts the pattern of smaller panes.
  float exchangeLevel(float y) {
    return ((y<15.2?5.175:y<25.52?15.570:25.804)-y)/.665;
  }
  // Cheung Kong Center, the Government Offices and CCB Tower.
  // The third component is the measured phase of the pale transom.
  vec3 admiraltyGrid(float kind, vec3 n) {
    bool side = abs(n.x)>abs(n.z);
    if (kind<19.5) {
      float phase = side ? (n.x<0.?.653:.501) : (n.z<0.?.611:.776);
      return vec3(.321,.839,phase);
    }
    if (kind<20.5) return vec3(.369,.836,.150);
    return vec3(.314,.914,n.z>.70?.533:.729);
  }
  // Jardine House's four measured planes have twelve or seven columns
  // of circular apertures. Recess the glass behind a silver bevel.
  vec3 porthole(vec3 stone, vec3 pane, vec2 uv, vec2 pitch, vec2 tangent,
                vec3 gaze, float detail, float variation) {
    vec2 q = (fract(uv)-.5)*pitch;
    vec2 delta = fwidth(uv)*pitch;
    float aa = max(.001,.51*length(delta));
    vec2 sunward = vec2(dot(districtSun.xz,tangent),-districtSun.y);
    float narrow = abs(dot(tangent,vec2(.8481,.5298)));
    float halfSpan = narrow>.9 ? 6.:3.5;
    float end = abs(uv.x-(narrow>.9?0.:.5));
    vec2 border = .5-abs(fract(uv)-.5);
    float edge = min(border.x,border.y);
    float seam = (1.-smoothstep(.014-aa,.014+aa,edge))*detail;
    stone *= 1.+detail*(variation*.092-.046)-.39*seam;
    if (end>halfSpan || abs(uv.y)>23.) return stone;
    float r = length(q);
    vec2 inset = q+.026*gaze.xy/max(.27,gaze.z);
    float aperture = 1.-smoothstep(.191-aa,.191+aa,r);
    float inner = 1.-smoothstep(.164-aa,.164+aa,length(inset));
    float glint = clamp(dot(q/max(.001,r),sunward)*.62+.49,0.,1.);
    float film = 1.-smoothstep(.078,.28,aa);
    vec3 cone = stone*(.38+.94*glint);
    cone += vec3(.23,.20,.15)*pow(glint,4.)*(1.-climate.y)*(1.-climate.x);
    vec3 core = mix(cone,pane,inner);
    // Conserve projected luminous area as individual apertures disappear.
    float mask = 3.14159265/(pitch.x*pitch.y);
    vec3 avg = mix(stone,cone,.191*.191*mask) + (pane-cone)*.164*.164*mask;
    return mix(avg,mix(stone,core,aperture),film);
  }

`
