// Nearby panels and recessed lighting on under-resolved facades.
export const surveyPanels = /* glsl */`
  // Derive real panel widths in world space. At pedestrian distance even
  // the 4K atlas may have fewer than one source texel per display pixel.
  vec3 cladding(vec3 base, vec3 n, float coverage, float seed, bool commercial) {
    vec2 t = normalize(vec2(n.z,-n.x));
    vec2 p = vec2(dot(t,vPoint.xz),vPoint.y+1.);
    vec2 pitch = commercial ? vec2(.59,.23) : vec2(.29,.124);
    vec2 uv = p/pitch;
    vec2 cell = floor(uv), f = fract(uv);
    vec2 border = .5-abs(f-.5);
    vec2 footprint = max(.66*fwidth(uv),vec2(.001));
    float detail = 1.-smoothstep(.19,.72,max(footprint.x,footprint.y));
    vec2 bevel = smoothstep(.021-footprint,.021+footprint,border);
    float split = 1.-bevel.x*bevel.y;
    vec2 face = smoothstep(.044-footprint,.044+footprint,border);
    float ridge = max(0.,bevel.y-face.y)*step(.5,f.y);
    float tint = hash21(cell+31.*seed);
    float fleck = hash21(floor(p*82.))-.5;
    float grain = 1.-smoothstep(.002,.019,fwidth(p.x));
    vec3 plate = base * (.884+.2*tint+.143*fleck*grain);
    if (commercial) {
      float value = dot(plate,vec3(.21,.72,.07));
      vec3 satin = vec3(.75,.91,1.) * (.028+.72*value);
      plate = mix(plate,satin,.46);
    }
    plate *= 1.-.70*split;
    plate += vec3(.19,.20,.21)*ridge*(1.-.85*climate.y);
    return mix(base,plate,coverage*detail);
  }
  // The underside of deep shopping arcades often contains stretched
  // aerial colour. Give the soffit recessed joints and warm light rails.
  vec3 canopy(vec3 base, float strength, float seed, float lamp) {
    vec2 p = mat2(.85,-.526,.526,.85)*vPoint.xz;
    vec2 uv = p / vec2(1.18,.25);
    vec2 aa = max(vec2(.001),.54*fwidth(uv));
    vec2 tile = fract(uv);
    vec2 seam = .5-abs(tile-.5);
    vec2 panel = smoothstep(.019-aa,.019+aa,seam);
    float bay = hash21(floor(uv)+seed*29.);
    float luma = dot(base,vec3(.21,.72,.07));
    float shade = mix(.022,.005,lamp)+min(.10,luma*.42);
    vec3 metal = vec3(.78,.89,.98)*shade*(.84+.28*bay);
    metal *= .56+.44*panel.x*panel.y;
    vec2 rail = smoothstep(vec2(.14,.44)-aa,vec2(.14,.44)+aa,seam);
    float lit = step(.85,bay) * rail.x*rail.y;
    metal += vec3(1.,.69,.39)*lit*(.35+lamp*.97);
    return mix(base,metal,strength);
  }
`
