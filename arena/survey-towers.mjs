// Profiles in survey units (5 m). Use the same coordinates in the streaming
// base and detail meshes, independent of atlas resolution and UV islands.
export const towerProfiles = /* glsl */`
  // On the four perimeter planes the diagonals cross at midspan.
  // On the cut faces they meet the vertical spine on the tower axis.
  // Those junctions recur every 10.4 world units on the measured mesh.
  vec3 bankTruss(vec3 glass, vec3 n, float lamp, float pixel) {
    vec2 p = abs(mat2(.9621,-.2727,.2727,.9621)*(vPoint.xz-vec2(-101.58,259.90))-vec2(.016,.014));
    float u = min(p.x,p.y);
    float end = abs(5.20-u);
    float spine = max(p.x,p.y);
    float rise = abs(mod(vPoint.y+5.18,10.4)-5.20);
    float web = min(min(end,spine),.7071*abs(rise-u));
    float sun = max(0.,dot(n,districtSun));
    float edge = nfLine(web-.142,.023,pixel);
    float core = nfLine(web,.037,pixel);
    float joint = nfLine(mod(vPoint.y+.01,1.30)-.65,.009,pixel);
    float bead = nfLine(web-.091,.011,pixel);
    vec3 alloy = vec3(.61,.65,.67)*(.32+.77*sun);
    alloy *= .90+.40*edge-.39*joint-.52*bead+.13*core;
    vec3 strip = vec3(.78,.91,1.)*(.12+1.81*core+.28*edge-.08*bead);
    vec3 steel = mix(alloy,strip,lamp);
    glass *= 1.-.64*nfLine(web,.206,pixel);
    return mix(glass,steel,nfLine(web,.164,pixel));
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
  vec3 towerFrame(vec3 glass, bool ifc, float flank, float sun, float lamp, vec2 pixel) {
    float y = vPoint.y;
    vec2 q = ifc
      ? abs(mat2(.86350,-.50435,.50435,.86350)*(vPoint.xz-vec2(-148.782,126.281)))
      : abs(mat2(.73743,-.67543,.67543,.73743)*(vPoint.xz-vec2(-129.335,-274.139)));
    float u = min(q.x,q.y);
    float pitch = ifc ? .309 : .632;
    float offset = mod(u+.5*pitch,pitch)-.5*pitch;
    float recess = clamp(flank,-2.,2.)*(ifc?.055:.041);
    float side = nfLine(offset-.5*recess,.5*abs(recess),pixel.x);
    float rib = nfLine(offset,ifc?.012:.009,pixel.x);
    float cap = ifc ? smoothstep(64.,73.,y) : smoothstep(89.,93.,y);
    // Keep the return inside the ICC notch dark instead of extending
    // the horizontal sill highlights across the recessed corner glass.
    float face = ifc ? 1. : smoothstep(.19,.60,abs(q.x-q.y));
    float cut = ifc ? abs(q.x-q.y)-1.96
      : u-(5.26-.0365*max(0.,y-59.));
    float corner = nfLine(cut,.086,pixel.x);
    float bevel = nfLine(cut-.067,.014,pixel.x);
    float shadow = nfLine(cut+.151,.073,pixel.x);
    float ledge = ifc ? min(abs(y-68.34),abs(y-74.64)) : min(abs(y-92.2),abs(y-95.4));
    float rim = nfLine(ledge,.042,pixel.y);
    float reveal = nfLine(ledge-.17,.105,pixel.y);
    vec3 nickel = vec3(.32,.385,.41)*(.53+.74*sun);
    vec3 light = ifc ? vec3(1.,.73,.48) : vec3(.52,.83,1.);
    vec3 metal = mix(nickel,light*(.023+.073*cap),lamp);
    vec3 pane = glass*mix(vec3(.74,.92,1.04),vec3(.50,.72,.86),cap);
    // Recessed spandrel behind the slab nose. Deeper folds on the ICC
    // catch the sky above and leave a narrow shadow on the storey below.
    float floorPitch = ifc ? .877 : .797;
    float sill = mod(y-(ifc?.173:0.)+.5*floorPitch,floorPitch)-.5*floorPitch;
    float stepDown = nfLine(sill+.067,.061,pixel.y);
    float lip = nfLine(sill,ifc?.013:.024,pixel.y);
    if (ifc) {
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
    } else {
      pane *= mix(vec3(.25,.39,.49),vec3(1.),face);
    }
    pane *= (1.-.51*side)*(1.-.52*reveal)*(1.-.66*shadow)*(1.-.57*stepDown);
    pane = mix(pane,metal,lip*(ifc?.46:.59)*face);
    pane = mix(pane,metal,rib*(.52+.45*cap));
    pane = mix(pane,metal,clamp(max(corner,rim*face),0.,1.));
    pane += light*bevel*(.13+.31*sun);
    pane += lamp*light*(.28*corner+rim*.17*face)*(.19+.81*cap);
    float coverage = smoothstep(8.,12.,y)*(ifc ? 1.-smoothstep(77.25,77.48,y) : 1.);
    return mix(glass,pane,coverage);
  }
`
