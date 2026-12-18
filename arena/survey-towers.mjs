// Profiles in survey units (5 m). Use the same coordinates in the streaming
// base and detail meshes, independent of atlas resolution and UV islands.
export const towerProfiles = /* glsl */`
  // On the four perimeter planes the diagonals cross at midspan.
  // On the cut faces they meet the vertical spine on the tower axis.
  // Those junctions recur every 10.4 world units on the measured mesh.
  const vec2 bankCentre = vec2(-101.568,259.918);
  float bankWeb() {
    vec2 p = abs(mat2(.9621,-.2727,.2727,.9621)*(vPoint.xz-bankCentre));
    float u = min(p.x,p.y);
    float end = abs(5.20-u);
    float spine = max(p.x,p.y);
    float rise = abs(mod(vPoint.y+5.18,10.4)-5.20);
    return min(min(end,spine),.7071*abs(rise-u));
  }

  vec3 bankTruss(vec3 glass, float web, vec3 n, vec3 base, float lamp, float pixel, vec2 uv, vec2 footprint) {
    float cover = nfLine(web,.164,pixel);
    float sun = max(0.,dot(n,districtSun))*(1.-climate.x);
    float edge = nfLine(web-.139,.018,pixel);
    float core = nfLine(web,.046,pixel);
    float joint = nfLine(mod(vPoint.y+.01,1.30)-.65,.007,pixel);
    float bead = nfLine(web-.091,.009,pixel);
    vec3 alloy = vec3(.64,.67,.68)*(.40+.79*sun);
    alloy = mix(alloy,base,.23);
    alloy *= .97+.12*edge-.13*joint-.17*bead+.046*core;
    vec3 strip = vec3(.78,.91,1.)*(.12+1.81*core+.28*edge-.08*bead);
    // A narrow, satin grid follows the same sun as the braces. Fade it
    // before the panel spacing falls below the pixel footprint.
    float post = nfLine(fract(uv.x+.5)-.5,.018,footprint.x*1.85);
    float rail = nfLine(fract(uv.y*2.+.5)-.5,.014,footprint.y*3.7);
    float fine = 1.-smoothstep(.05,.29,max(footprint.x,2.*footprint.y));
    vec3 mullion = mix(alloy*.68,vec3(.018,.025,.032),lamp);
    glass = mix(glass,mullion,max(post,rail)*fine*.34);
    return mix(glass,mix(alloy,strip,lamp),cover);
  }

  // The ICC steps back from the exposed face into glazed returns.
  // Follow the outer envelope so the metal stops before the recess.
  vec3 iccFrame(vec3 glass, float sun, float lamp, vec2 pixel, float elevation) {
    vec2 q = abs(mat2(.73743,-.67543,.67543,.73743)*(vPoint.xz-vec2(-129.335,-274.139)));
    float y = vPoint.y;
    float taper = max(0.,y-59.);
    float depth = 6.-.0215*taper-max(q.x,q.y);
    float front = 1.-smoothstep(.10,.46,depth);
    float inner = smoothstep(.13,1.24,depth);
    float jamb = min(q.x,q.y)-(5.17-.0365*taper);
    float trim = nfLine(jamb,.046,pixel.x);
    float sill = mod(y+.3985,.797)-.3985;
    float lip = nfLine(sill,.018,pixel.y);
    // Seen from below, the folded rim occludes a little more glass.
    float lower = smoothstep(-.14,.69,elevation);
    float seal = nfLine(sill+.051+.018*lower,.028+.018*lower,pixel.y);
    float transom = nfLine(.3985-abs(sill),.010,pixel.y);
    float crown = min(abs(y-92.2),abs(y-95.4));
    float rim = nfLine(crown,.043,pixel.y);
    float light = sun*(1.-climate.x);
    vec3 steel = vec3(.32,.36,.38)*(.55+.64*light);
    steel = mix(steel,vec3(.018,.036,.048),lamp);
    float edge = max(trim*.44,max(lip*(.32+.13*lower),rim*.32))*front;
    float shade = max(.17*inner,seal*front*(.11+.16*light+.16*lower));
    vec3 pane = mix(glass*(1.-shade),steel,edge);
    pane = mix(pane,steel*.40,transom*.43);
    float fold = front*(1.-lamp)*(1.-smoothstep(.09,.34,pixel.y));
    pane *= 1.-fold*(.048-.13*sill);
    pane += vec3(.008,.018,.024)*lamp*front*smoothstep(91.8,95.4,y);
    return mix(glass,pane,smoothstep(8.,13.,y));
  }

  // Light from the base of each IFC blade falls off towards its tip.
  // The inner machinery sits in shade even when the outside is floodlit.
  vec3 ifcBlades(vec3 base, vec3 albedo, vec3 n, float lamp, float pixel) {
    float rise = vPoint.y-76.4;
    float t = smoothstep(-.9,1.6,rise);
    float silver = smoothstep(.12,.50,min(albedo.r,albedo.g));
    vec2 plan = vPoint.xz-vec2(-148.782,126.281);
    float side = abs(dot(n.xz,plan))/max(.001,length(plan));
    float facet = .26+.74*side;
    float joint = nfLine(fract(rise*1.17)-.5,.012,pixel*1.17);
    float wash = 1.-smoothstep(.2,5.7,rise);
    vec3 pearl = mix(vec3(.56,.71,.89),vec3(1.,.72,.41),wash);
    vec3 steel = mix(base*.46,vec3(.48,.54,.58)*facet,silver*.74);
    vec3 light = pearl*facet*(.08+.81*wash)*(.018+.982*silver);
    return mix(base,mix(steel,light,lamp)*(1.-.46*joint),t);
  }

  // An extruded mullion covers a different strip of glass at oblique
  // angles. Integrate the front and return separately over the pixel.
  vec3 ifcFrame(vec3 glass, float flank, float sun, float lamp, vec2 pixel) {
    float y = vPoint.y;
    vec2 q = abs(mat2(.86350,-.50435,.50435,.86350)*(vPoint.xz-vec2(-148.782,126.281)));
    float u = min(q.x,q.y);
    float offset = mod(u+.1545,.309)-.1545;
    float recess = clamp(flank,-2.,2.)*.055;
    float side = nfLine(offset-.5*recess,.5*abs(recess),pixel.x);
    float rib = nfLine(offset,.012,pixel.x);
    float cap = smoothstep(64.,73.,y);
    float cut = abs(q.x-q.y)-1.96;
    float corner = nfLine(cut,.086,pixel.x);
    float bevel = nfLine(cut-.067,.014,pixel.x);
    float shadow = nfLine(cut+.151,.073,pixel.x);
    float ledge = min(abs(y-68.34),abs(y-74.64));
    float rim = nfLine(ledge,.042,pixel.y);
    float reveal = nfLine(ledge-.17,.105,pixel.y);
    vec3 nickel = vec3(.32,.385,.41)*(.53+.74*sun);
    vec3 light = vec3(1.,.73,.48);
    vec3 metal = mix(nickel,light*(.023+.073*cap),lamp);
    vec3 pane = glass*mix(vec3(.74,.92,1.04),vec3(.50,.72,.86),cap);
    float sill = mod(y-.173+.4385,.877)-.4385;
    float stepDown = nfLine(sill+.067,.061,pixel.y);
    float lip = nfLine(sill,.013,pixel.y);
    // The last setback ends at the feet of the open blades. The
    // texture here is too coarse to resolve the blade seats or posts.
    float belt = smoothstep(72.4,74.64,y)*(1.-smoothstep(77.25,77.48,y));
    float slot = mod(u+.275,.55)-.275;
    float post = nfLine(slot,.029,pixel.x);
    float rail = nfLine(y-77.20,.044,pixel.y);
    float pool = 1.-smoothstep(.0,.24+pixel.x,abs(slot));
    float wash = (1.-smoothstep(74.64,76.94,y))*pool;
    vec3 inner = mix(vec3(.043,.076,.112),vec3(.008,.014,.023),lamp);
    inner += light*lamp*wash*.23;
    pane = mix(pane,inner,.88*belt);
    rib = mix(rib,post,belt);
    rim = max(rim,rail);
    metal += lamp*belt*light*(.10+.31*wash);
    pane *= (1.-.51*side)*(1.-.52*reveal)*(1.-.66*shadow)*(1.-.57*stepDown);
    pane = mix(pane,metal,lip*.46);
    pane = mix(pane,metal,rib*(.52+.45*cap));
    pane = mix(pane,metal,clamp(max(corner,rim),0.,1.));
    pane += light*bevel*(.13+.31*sun);
    pane += lamp*light*(.28*corner+rim*.17)*(.19+.81*cap);
    float coverage = smoothstep(8.,12.,y)*(1.-smoothstep(77.25,77.48,y));
    return mix(glass,pane,coverage);
  }
`
