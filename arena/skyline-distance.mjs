export const rangeMaterials = /* glsl */`
uniform sampler2D outskirts;
uniform vec4 outskirtsArea;

// Reuse the registered outer ground mosaic already resident for the hills.
// The inner atlas stops just beyond the flight boundary.
vec3 outerRoof(vec3 original,vec3 light,float range) {
  if (outskirtsArea.z<=.0) return original;
  vec2 uv=(vPoint.xz-outskirtsArea.xy)/outskirtsArea.zw;
  vec2 rim=min(uv,1.-uv);
  float coverage=smoothstep(.0,.012,min(rim.x,rim.y));
  if (coverage<=0.) return original;
  vec4 photo=texture2D(outskirts,vec2(uv.x,1.-uv.y));
  vec3 albedo=clamp(photo.rgb*vec3(1.27,1.23,1.24),vec3(.023),vec3(.61));
  float strength=mix(.14,.86,smoothstep(74.,236.,range));
  return mix(original,albedo*light,strength*coverage*photo.a);
}

// Pearl panels change from blue to rose around the convex bowl. Resolve
// the diagonal joins only while their pitch exceeds a screen pixel.
vec3 stadiumSkin(vec3 light,float range) {
  if(vFinish.x>27.5) return outerRoof(light*vec3(.49,.5,.52),light,range);
  vec3 eye=normalize(cameraPosition-vPoint);
  float rim=1.-clamp(dot(eye,vFace),0.,1.);
  float glint=max(0.,dot(reflect(-eye,vFace),sun));
  vec2 p=(vPoint.xz-vec2(635.88,-691.64))/vec2(22.88,28.);
  float unit=atan(p.y,p.x)*RECIPROCAL_PI2;
  vec2 sheets=unit*76.+vec2(1.,-1.)*vPoint.y*.68;
  vec2 pixel=fwidth(sheets);
  float detail=1.-smoothstep(.45,1.,max(pixel.x,pixel.y));
  vec2 grid=fract(sheets);
  vec2 gap=min(grid,1.-grid);
  float seam=1.-smoothstep(.012,.03+.36*pixel.x,min(gap.x,gap.y));
  float panel=hash21(floor(sheets));
  float lip=max(0.,vFace.y);
  float hue=.5+.5*cos(18.85*unit+.78*vPoint.y);
  vec3 prism=mix(vec3(.094,.212,.344),vec3(.345,.143,.214),.62*hue+.38*rim);
  vec3 pearl=prism*light+mix(vec3(.028,.046,.087),vec3(.18,.2,.24),lip);
  float dusk=smoothstep(.38,.99,climate.y);
  vec3 event=mix(vec3(.02,.048,.26),vec3(.34,.059,.145),hue);
  vec3 body=mix(pearl,event*(.44+.69*lip),dusk);
  body+=vec3(.72,.72,.84)*pow(glint,21.)*(1.-climate.x)*(1.-dusk);
  body*=1.+detail*(.36*(panel-.5)-.21*seam);
  return body;
}
`

export const rangeFog = /* glsl */`
  #if defined(USE_FOG) && defined(FOG_EXP2)
    float thickness = fogDensity*vFogDepth;
    vec3 air = fogColor;
    if (range>105. && fogDensity<.0021) {
      // Match the compressed sight lines of the farther ridges. A clear
      // day still separates the last layer of buildings from the hillside.
      float region = smoothstep(105.,530.,range);
      float farAir = max(0.,range-649.);
      float depth = range-farAir+farAir/(1.+farAir/815.);
      float clearAir = 1.-smoothstep(.00135,.0021,fogDensity);
      float correction = .167*smoothstep(556.,1090.,depth);
      float dry = region*clearAir;
      // The average of exp(-height/H) along the ray. Use its limit
      // when the flight path is close to horizontal.
      vec2 h = max(vec2(cameraPosition.y,vPoint.y),vec2(0.))/(30.+16.*climate.x);
      float rise = abs(h.x-h.y);
      float mist = exp(-min(h.x,h.y))*(rise>.02 ? (1.-exp(-rise))/rise : 1.-.5*rise);
      float veil = (1.-smoothstep(.0,20.,vPoint.y))*smoothstep(740.,1470.,range);
      float column = .935+.196*mist+.265*veil;
      thickness = fogDensity*mix(vFogDepth,depth*column*(1.-correction),dry);
      float forward = .5+.5*dot((vPoint-cameraPosition)/range,sun);
      float sunset = smoothstep(.08,.68,climate.y);
      float direct = forward*forward*(1.-night)*(1.-climate.x);
      vec3 sunlit = mix(vec3(1.,.98,.92),vec3(1.15,.99,.81),sunset);
      vec3 scatter = mix(vec3(.815,.908,1.01),sunlit,direct);
      air *= mix(vec3(1.),scatter,dry*(1.-.38*mist)*(1.-.85*veil));
    }
    gl_FragColor.rgb = mix(air,gl_FragColor.rgb,exp(-thickness*thickness));
  #else
    #include <fog_fragment>
  #endif
`
