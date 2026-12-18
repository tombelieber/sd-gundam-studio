// Geometry uses metres / 5 on both axes, including sloped or downward faces.
// Finish ids are shared by the static crowns and the close-range assemblies.
export const finish = {
  stone:11, alloy:12, steel:13, louvre:14, fan:15, glazing:16,
  lamp:17, plinth:18, foliage:19, soffit:20, condenser:21, coping:22, solar:23, reservoir:24, brass:25, contact:26
}

export const structureStyle = /* glsl */`
vec3 nearStructure(vec3 light, float detail, float seed) {
  float style = vFinish.x;
  vec2 extent = max(vec2(.001),vWall.zw);
  vec2 st = vWall.xy/extent;
  vec2 edge = min(st,1.-st);
  vec2 d = edge*extent;
  vec2 pixel = max(vec2(.0001),fwidth(vWall.xy));
  float lip = smoothstep(.002,.011+pixel.y,min(d.x,d.y));
  vec3 pale = mix(vec3(.185,.235,.275),vec3(.49,.405,.31),seed);
  vec3 tint = pale;
  float shine = .0;
  if (style<13.5) {
    if (style>11.5) {
      tint = style<12.5 ? vec3(.197,.242,.257) : vec3(.063,.083,.103);
      tint *= .73+.62*seed;
      shine = .19;
    } else {
      vec2 joint = abs(fract(vWall.xy*2.4)-.5);
      float seam = max(joint.x,joint.y);
      tint *= 1.-.28*smoothstep(.44,.49,seam)*detail;
    }
  } else if (style<14.5) {
    float slat = .5+.5*cos(vWall.y*94.);
    float filterY = 1.-smoothstep(.018,.075,pixel.y);
    tint = vec3(.19,.23,.255)*(.43+.67*mix(.5,slat,filterY));
    tint += .092*(1.-lip);
  } else if (style<15.5 || (style>20.5 && style<21.5)) {
    bool domestic=style>20.5;
    vec3 key=domestic?panelKey(seed):vec3(.5);
    vec2 q = (st-.5)*extent/min(extent.x,extent.y);
    if (domestic) q.x+=.116;
    float r = length(q);
    float ring = smoothstep(.342,.383,r);
    float frame = smoothstep(.395,.44,r);
    float guard = .5+.5*cos(r*167.);
    float blades = .5+.5*cos(atan(q.y,q.x)*9.+r*5.);
    float grille = 1.-smoothstep(.052,.19,length(fwidth(q)));
    vec3 interior = vec3(.073,.089,.094)*(.64+grille*(1.22*blades+.89*guard));
    interior += .16*(1.-smoothstep(.068,.09,r));
    tint = mix(mix(interior,vec3(.48),ring),pale*.58,frame);
    if (domestic) {
      vec3 enamel=mix(vec3(.31,.29,.24),vec3(.63,.67,.64),key.y);
      float divider=profile(st.x-.796,.009,pixel.x/extent.x);
      float slot=profile(st.x-.89,.066,pixel.x/extent.x);
      float vents=slot*profile((fract(st.y*6.)-.5)/6.,.036,pixel.y/extent.y);
      float rust=(1.-smoothstep(.0,.31,1.-st.y))*key.x;
      enamel*=1.-.59*divider-.4*vents-rust*vec3(.19,.35,.44);
      float slat=.34+.5*mix(.5,.5+.5*cos(st.y*47.),grille);
      vec3 cover=mix(tint,enamel*slat,smoothstep(.51,.8,key.x)*.68*(1.-ring));
      tint=mix(cover,enamel,frame);
      return tint*light*(.76+.24*lip);
    }
  } else if (style<16.5) {
    vec3 view = normalize(cameraPosition-vPoint);
    vec3 ray = reflect(-view,vFace);
    float fresnel = pow(1.-clamp(dot(view,vFace),0.,1.),4.);
    vec3 glass = reflectedSky(ray,distance(cameraPosition,vPoint))*(.16+.37*fresnel);
    glass *= mix(vec3(.69,.78,.87),vec3(.92,.88,.81),seed);
    glass += vec3(.006,.012,.018);
    // Only the full-height bay panels have a domestic interior. Transfer
    // walkways, shallow balcony guards and stadium glass remain reflective.
    if (extent.y>.25 && extent.y<.46) {
      return enclosedBay(glass*(.61+.46*light),light,st,extent,pixel,seed);
    }
    if (extent.y<.24 && extent.x>.4) {
      // Tinted guard panels with a narrow polished upper rail. Keep the
      // handrail over transfer galleries free of false room light.
      vec3 key=panelKey(seed);
      float count=max(2.,floor(extent.x/.32+.5));
      float bar=profile((fract(st.x*count+.5)-.5)*extent.x/count,.006,pixel.x);
      float sill=profile(d.y,.013,pixel.y);
      glass*=mix(vec3(.57,.81,.81),vec3(.96,.81,.67),key.y);
      glass+=light*vec3(.11,.131,.129)*(.33+.67*key.x)*(1.-st.y);
      return mix(glass,light*vec3(.29,.319,.31),max(bar,sill));
    }
    float rib = smoothstep(.415,.49,abs(fract(vWall.x*2.8)-.5));
    float mullion = rib*(1.-smoothstep(.09,.32,pixel.x));
    return mix(glass*(.61+.46*light),light*pale,mullion*.61);
  } else if (style<17.5) {
    return vec3(1.,.62,.29)*(.18+.93*climate.y)+light*.1;
  } else if (style<18.5) {
    float ao = smoothstep(.0,.091,min(d.x,d.y));
    return vec3(.149,.165,.172)*light*(.86-.46*ao);
  } else if (style<19.5) {
    tint = mix(vec3(.027,.074,.033),vec3(.157,.233,.064),seed);
  } else if (style<20.5) {
    tint = vec3(.041,.056,.063);
  } else if (style<22.5) {
    tint = vec3(.365,.421,.435);
    shine = .22;
  } else if (style<23.5) {
    vec2 module = abs(fract(vWall.xy*vec2(8.,5.))-.5);
    float frame = smoothstep(.43,.49,max(module.x,module.y));
    tint = mix(vec3(.02,.05,.105),vec3(.39,.46,.52),.46*frame*detail);
    shine = .36;
  } else if (style<24.5) {
    float corrugation = .5+.5*cos(vWall.y*185.);
    tint = mix(vec3(.106,.183,.177),vec3(.37,.335,.264),seed)*(.77+.35*corrugation);
    shine = .42;
  } else if (style>25.5) {
    float dist = min(d.x,d.y);
    float ao = smoothstep(.0,.155,dist);
    return roofSurface(light,seed,vPoint.xz)*(1.-.71*ao);
  } else {
    tint = vec3(.314,.169,.076);
    shine = .33;
  }
  // Irregular speckling, joint staining and streaks on exposed machinery.
  float grain = hash21(floor((vWall.xy+vPoint.xz*.213)*91.));
  float relief = 1.-smoothstep(.008,.036,length(pixel));
  float stain = hash21(vec2(floor((vWall.x+seed*17.)*17.),floor((vWall.y+vPoint.y)*.78)));
  float streak = smoothstep(.44,.96,stain)*(1.-smoothstep(.008,.058,pixel.x));
  tint *= .985 + .26*(grain-.5)*relief - streak*(.056+.21*(1.-smoothstep(.0,.24,d.y)));
  float ao = .55+.45*smoothstep(.0,.137,d.y);
  float glint = max(0.,dot(reflect(-normalize(cameraPosition-vPoint),vFace),sun));
  float spec = shine*pow(glint,32.)*(1.-climate.x)*(1.-climate.y);
  return tint * light * ao * (.65+.35*lip) + vec3(spec);
}
`
