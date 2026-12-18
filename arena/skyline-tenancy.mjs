// Existing walls and their projecting bay panels use the same light, weather
// and sky reflections. Keep tenant changes below one storey in height and
// constant across adjoining windows, with smaller repairs at individual bays.
export const tenancy = /* glsl */`
float profile(float x,float radius,float pixel) {
  // The box-filtered coverage of a thin rail falls with its projected width.
  return clamp((radius+pixel-abs(x))*(.5/pixel),0.,min(1.,radius/pixel));
}

vec3 tenantKey(vec2 grid,float seed,bool home,float bay) {
  // Opposite elevations have separate tenants. All inputs are constant across a bay.
  vec2 wall=floor(vec2(seed*157.,dot(vFace.xz,vec2(7.,13.)))+.47);
  float span=home?2.+step(.45,fract(wall.x*.361)):4.;
  vec2 tenantId=vec2(floor((grid.x+wall.x)/span),grid.y)+wall;
  float upgrade=hash21(tenantId);
  return vec3(upgrade,fract(upgrade*17.32),bay);
}

// Replaced glass can have a translucent lower light. Preserve room
// illumination and the existing sky reflection through the film.
vec3 casement(vec3 pane,vec3 light,vec2 at,vec2 margin,vec2 foot,
              vec3 key,float amount,bool home) {
  float top=clamp(1.-6.2*(at.y-margin.y),.0,1.);
  float privacy=step(home?.71:.86,key.z);
  float shade=step(home?.856:.93,key.y);
  float hem=.62-.24*margin.y;
  float opal=smoothstep(hem-foot.y,hem+foot.y,at.y)*privacy;
  vec3 tint=mix(vec3(1.04,.92,.79),vec3(.7,.98,1.06),key.y);
  tint=mix(tint,vec3(.49,.865,.696),shade);
  vec3 glass=pane*mix(vec3(1.),tint*(.70+.54*key.x),1.-.51*climate.y);
  glass*=1.-(.44*top+.16*shade)*(1.-.56*climate.y);
  return mix(pane,mix(glass,glass*.43+vec3(.209,.226,.215)*light,opal*(home?.86:.59)),amount);
}

vec3 spandrel(vec3 facing,vec2 p,vec2 margin,vec2 foot,
              vec3 key,float core,float amount) {
  // A repaired sill remains darker at its two drip points. Vertical runoff
  // on the service shaft stays continuous across adjoining storeys.
  float corner=abs(min(p.x,1.-p.x)-margin.x);
  float drain=max(.0,1.-11.*corner);
  float shadow=profile(p.y-1.+margin.y,.028,foot.y*1.2);
  float stain=(.14+.27*drain)*shadow*(1.37-key.x);
  vec3 skin=mix(vec3(1.05,.995,.93),vec3(.93,.98,1.04),key.z);
  skin*=.94+.14*key.y-stain;
  vec3 shaft=vec3(.96,.946,.91)*(.84+.32*abs(p.x-.5));
  return facing*mix(vec3(1.),mix(skin,shaft,core),amount);
}

// Projecting bay windows and air conditioners are separate quads. Their
// vertical coordinate plus world height is the top of the physical panel,
// independent of the eye and the orientation of each surveyed edge.
vec3 panelKey(float seed) {
  float level=(vPoint.y+vWall.y)+.53*vWall.z;
  return .5+.5*cos(vec3(4.19,8.65,6.81)*level+vec3(23.,18.,11.)*seed);
}

vec3 enclosedBay(vec3 reflection,vec3 light,vec2 st,vec2 extent,vec2 pixel,float seed) {
  vec3 key=panelKey(seed);
  vec2 px=pixel*.84;
  float detail=1.-smoothstep(.007,.029,max(pixel.x,pixel.y));
  float count=max(2.,floor(extent.x/.18+.5));
  float stepX=extent.x/count;
  float bar=profile((fract(st.x*count+.5)-.5)*stepX,.0055,px.x);
  float crossbar=profile((st.y-.23)*extent.y,.005,px.y)*key.z;
  vec2 d=min(st,1.-st)*extent;
  float rim=max(profile(d.x,.011,px.x),profile(d.y,.012,px.y));
  float top=1.-smoothstep(.0,.19,st.y);
  float linen=1.-smoothstep(key.z-.018-px.y,key.z+.018+px.y,st.y);
  float stripe=.5+.5*cos(vWall.x*(70.+29.*key.y));
  float gauze=.67+.33*mix(.5,stripe,detail);
  vec3 blind=mix(vec3(.37,.31,.24),vec3(.44,.515,.53),key.y);
  float occupied=smoothstep(.58,.78,key.x)*climate.y;
  vec3 interior=blind*(light*gauze+vec3(.76,.47,.25)*occupied)*(.19+.64*linen);
  vec3 glass=reflection*mix(vec3(.56,.92,.86),vec3(1.12,.94,.77),key.y)+interior*.72;
  glass*=1.-.54*top;
  float frame=max(rim,max(bar,crossbar)*detail);
  vec3 metal=light*mix(vec3(.102,.117,.128),vec3(.62,.60,.55),step(.38,key.y));
  return mix(glass,metal,frame);
}
`
