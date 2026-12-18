// Projected profiles of the surveyed curtain walls.
export const curtainOptics = /* glsl */`
  // A sealed pane bows toward its middle, with a smaller set near the
  // clamped edges. Its slope moves with the panel, never with the camera.
  vec3 panelRay(vec3 incident,vec3 n,vec3 tangent,vec2 uv,vec2 foot,float pane,float seed) {
    vec2 p = fract(uv)*2.-1.;
    vec2 pp = p*p;
    vec2 edge = p*pp*pp;
    vec2 bow = p*(1.-pp.yx);
    vec2 drift = fract(uv*vec2(.145,.099)+seed)*2.-1.;
    drift *= 4.*(1.-abs(drift));
    vec3 atten = 1./(1.+dot(foot,foot)*vec3(68.,143.,4.));
    float pressure = (seed<.5 ? -1. : 1.)*(.67+.33*pane);
    vec2 fit = vec2(pane,fract(pane*11.23))-.5;
    vec2 slope = pressure*(.45*bow*atten.x+.19*edge*atten.y)
               + .25*fit*atten.x+.24*drift*atten.z;
    float width = .0051*smoothstep(.0,.31,abs(dot(incident,n)));
    vec3 normal = normalize(n+(tangent*slope.x+cross(tangent,n)*slope.y)*width);
    return reflect(incident,normal);
  }

  // Integrate a narrow sun core and the film's wider reflection lobe.
  // A more oblique projected footprint widens and dims the peak.
  float panelGlint(float cosine,vec2 footprint,float range,float wet) {
    float angle = max(.0,2.-2.*cosine);
    float spread = .000128 + .000097*(1.-wet);
    float projected = dot(footprint,footprint)/max(1.,range*range);
    float w = spread+min(.001,projected*1.35);
    vec2 lobe = 1./(1.+angle/vec2(w,.00167));
    float core = (1.83*spread/w)*lobe.x*lobe.x;
    float shoulder = .84*lobe.y*lobe.y;
    return core+shoulder;
  }

  // Area of the projected metal profile inside this pixel. The enclosing
  // profiles share one filter width, so a cap never also counts as gasket.
  vec2 plateCoverage(vec2 x,vec2 halfWidth,vec2 pixel) {
    vec2 a = smoothstep(-pixel,pixel,-halfWidth-x);
    vec2 b = smoothstep(-pixel,pixel,halfWidth-x);
    return b-a;
  }

  float unionCoverage(vec2 area) {
    return area.x+area.y-area.x*area.y;
  }

  vec3 insetFabric(vec3 glass,vec3 trim,vec2 uv,vec2 pitch,vec2 foot,vec3 eye,
                   vec3 lamp,float cloud,float kind) {
    vec2 x = (fract(uv+.5)-.5)*pitch;
    vec2 px = max(foot*pitch*2.27,.00064);
    bool ifc = abs(kind-6.)<.1;
    bool icc = abs(kind-10.)<.1;
    vec2 head = ifc ? vec2(.0079,.0125) : icc ? vec2(.0065,.009) : vec2(.007,.0106);
    vec2 lift = vec2(.013,ifc?.022:icc?.013:.016);
    vec2 fine = 1.-smoothstep(head*.86,head*3.09,px);
    vec2 parallax = clamp(lift*eye.xy/max(.30,eye.z),-.044,.044)*fine;
    vec2 projection = clamp(lift*lamp.xy/max(.25,lamp.z),-.052,.052);
    vec2 cap = plateCoverage(x,head,px);
    vec2 lip = plateCoverage(x-.5*parallax,head+.5*abs(parallax),px);
    vec2 bead = plateCoverage(x-.5*parallax,head+.5*abs(parallax)+.0038*fine,px);
    vec2 shade = plateCoverage(x-parallax+.5*projection,head+.5*abs(projection),px+.001);
    float direct = smoothstep(.02,.36,lamp.z)*(1.-cloud);
    vec3 body = glass*(1.-.32*unionCoverage(shade*fine)*direct);
    float belt = ifc ? .043 : icc ? .027 : .032;
    float spandrel = plateCoverage(x,vec2(.0,belt),px).y;
    body = mix(body,glass*.46+trim*.29,spandrel);

    float front = unionCoverage(cap);
    float extrusion = unionCoverage(lip);
    float seal = unionCoverage(bead);
    vec3 metal = mix(trim,vec3(.156,.177,.19),.23);
    vec2 lit = max(vec2(.0),sign(eye.xy)*lamp.xy);
    vec3 side = metal*(.33+.64*dot(lit,lip)*direct);
    vec3 gasket = trim*.14+vec3(.006,.008,.011);
    vec2 bevel = cap-plateCoverage(x,head*.68,px);
    vec2 halfVector = normalize(lamp+eye+vec3(0.,0.,.001)).xy;
    vec2 ridge = max(vec2(.0),.08+sign(x)*halfVector);
    vec3 glint = vec3(.184,.16,.116)*dot(bevel*fine,ridge)*direct;
    vec3 plate = metal*(.77+.53*max(.0,lamp.z)*direct);
    return body*(1.-seal)+gasket*(seal-extrusion)+side*(extrusion-front)+plate*front+glint;
  }
`
