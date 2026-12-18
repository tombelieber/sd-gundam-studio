// A small original generative artwork on the measured harbour-facing wall.
// The 110 m × 65.8 m screen and tube count come from the museum's fact sheet.
// The arrangement and programme below are artistic approximations.
// https://www.mplus.org.hk/en/the-building/facts-stats/
export const harbourScreen = /* glsl */`
  vec3 mediaFacade(vec3 stone,vec3 n,float strength) {
    vec2 relative = vPoint.xz-vec2(-162.44,-216.477);
    vec2 uv = vec2(dot(relative,vec2(.99761,-.069))/22.,(vPoint.y-5.16)/13.16);
    float depth = dot(relative,vec2(.069,.99761));
    if (strength<.01 || n.z<.94 || depth<-.29 || max(abs(uv.x-.5),abs(uv.y-.5))>.499) return stone;
    vec2 pitch = vec2(48.,118.);
    vec2 tile = uv*pitch;
    vec2 cell = floor(tile);
    vec2 p = (uv-.5)*vec2(1.67,1.);
    float time = programmeTime*.37;
    // A slow sunset over two ridgelines and its reflection in the harbour.
    float x = p.x+.36;
    float sun = 1.-smoothstep(.135,.146,length(vec2(x,p.y-.12)));
    float rim = exp(-5.*length(vec2(x,p.y-.12)));
    vec3 sky = mix(vec3(.83,.155,.071),vec3(.02,.013,.13),smoothstep(-.13,.57,p.y));
    vec3 art = sky + rim*vec3(.86,.29,.052) + sun*vec3(1.42,1.11,.48);
    float farRidge = .108*sin(4.1*p.x+.3)+.04*sin(9.75*p.x)+.017*cos(41.*p.x);
    float nearRidge = -.081+.059*sin(7.08*p.x+2.41)+.036*sin(19.5*p.x)+.014*cos(32.*p.x);
    art = mix(art,vec3(.115,.035,.18),smoothstep(-.006,.003,farRidge-p.y));
    art = mix(art,vec3(.008,.044,.119),smoothstep(-.006,.003,nearRidge-p.y));
    if (p.y<-.18) {
      float wave = .5+.5*sin(130.*p.y-time+4.*sin(14.*p.x+p.y*21.));
      float water = smoothstep(.0,.32,-.18-p.y);
      vec3 sea = mix(vec3(.005,.096,.125),vec3(.006,.013,.065),water);
      float reflection = exp(-9.*abs(x+.07*sin(time+33.*p.y)));
      art = sea + wave*(vec3(.009,.12,.17)+reflection*vec3(1.,.33,.094));
    }
    vec2 distanceToEdge = .5-abs(fract(tile)-.5);
    vec2 aa = max(fwidth(tile)*.48,vec2(.001));
    vec2 lit = smoothstep(vec2(.025,.23)-aa,vec2(.025,.23)+aa,distanceToEdge);
    float far = smoothstep(.35,1.05,aa.y);
    float tube = mix(lit.x*lit.y,.51,far)*(.87+.16*hash21(cell));
    return stone*.68 + art*tube*strength*1.53;
  }

  // The Center. The horizontal pitch follows the repeated windows in
  // the source facade. The colour sequence is original to the game.
  vec3 centreLights(vec3 glass, float height, float strength) {
    if (strength<.01 || height<5.1 || height>58.22) return glass;
    float row = (height-50.24)/.740;
    float distanceToLine = abs(fract(row+.5)-.5);
    float w = max(.014,.55*fwidth(row));
    float tube = 1.-smoothstep(.039-w,.039+w,distanceToLine);
    tube = mix(tube,.078,smoothstep(.28,.64,w));
    float halo = 1.-smoothstep(.01,.24,distanceToLine);
    float crown = smoothstep(49.,58.,height);
    float phase = floor(row+.5)*.086-programmeTime*.12;
    vec3 colours = mix(vec3(.012,.56,.89),vec3(.77,.019,.39),.5+.5*sin(phase));
    colours = mix(colours,vec3(.37,.72,1.),crown*.63);
    float emission = 1.92*tube + .21*halo;
    return glass*(1.-.20*strength) + colours*strength*emission;
  }
`
