// The ribbon coordinate is continuous through bends and ramps. All paint
// dimensions and their antialiasing widths are expressed in world units.
export const stripeHelpers=/* glsl */ `
  float lineInk(float d,float halfWidth,float aa) {
    return 1.-smoothstep(halfWidth-aa,halfWidth+aa,abs(d));
  }
  float crossingAt(float s) {
    vec4 distanceTo=abs(s-abs(vWalk))+step(abs(vWalk),vec4(.001))*1.e4;
    vec2 first=distanceTo.x<distanceTo.y?vec2(distanceTo.x,vWalk.x):vec2(distanceTo.y,vWalk.y);
    vec2 last=distanceTo.z<distanceTo.w?vec2(distanceTo.z,vWalk.z):vec2(distanceTo.w,vWalk.w);
    return first.x<last.x?first.y:last.y;
  }
`
export const pavement=/* glsl */ `
  float s=vLane.y, lanes=vLane.z;
  float edge=min(vLane.x,1.-vLane.x)*vLane.w;
  float across=vLane.x*abs(lanes);
  float strip=abs(fract(across+.5)-.5);
  vec2 ground=vRoad.xz;
  float footprint=length(fwidth(ground));
  float aa=clamp(.46*footprint,.002,.051);
  float detail=1.-smoothstep(.092,.38,footprint);
  float macroDetail=1.-smoothstep(.014,.082,footprint);
  vec2 laneUV=vec2(s,vLane.x*vLane.w);
  float fleck=fract(52.982*fract(dot(floor(ground*121.),vec2(.0671,.00583))));
  float grain=.234,stain=.234,pepper=.234,crust=.234;
  if (uPaved) {
    grain=texture2D(uRoadGrain,ground*.317).g;
    stain=texture2D(uRoadGrain,vec2(ground.x-ground.y,ground.x+ground.y)*.067).g;
    if (uRoadQuality>.5 && detail>.001) {
      pepper=texture2D(uRoadGrain,ground*1.113).g;
      crust=texture2D(uRoadGrain,laneUV*vec2(.115,.797)).g;
    }
  }
  vec2 breakup=vec2(grain,stain)-.234;
  vec2 aggregate=vec2(pepper,crust)-.234;
  float grit=aggregate.x*.81+macroDetail*(fleck-.5)*.096;
  float wear=clamp(1.+1.21*breakup.x+.76*breakup.y+grit*1.66,.63,1.41);
  float roadWet=smoothstep(.43,.91,uRoadWet);
  float drift=.014*sin(s*1.38+floor(across)*3.1)+.013*sin(s*.51)+.091*aggregate.y;
  float track=abs(abs(fract(across+drift)-.5)-.22);
  float groove=(1.-smoothstep(.029,.113,track))*detail;
  float rough=.7*breakup.y+.31*breakup.x+.41*aggregate.y;
  float standing=smoothstep(-.057,.108,rough+.071*roadWet+.01*groove-.038);
  float film=(.049+.96*roadWet)*(.184+.816*standing);
  float rail=0.,coating=0.,gutter=0.;
  if (lanes< -5.5) {
    diffuseColor.rgb=vec3(.062,.071,.079);
  } else if (lanes<0.) {
    vec3 base=lanes>-1.5 ? vec3(.252,.236,.208) : vec3(.198,.182,.154);
    if (lanes<-3.5) base=vec3(.091,.098,.109);
    vec2 paverGrid=laneUV*vec2(4.1,6.2)+vec2(step(.5,fract(laneUV.y*3.1))*.5,.5);
    vec2 seam=abs(fract(paverGrid)-.5);
    float mortar=smoothstep(.005,.058,min(seam.x,seam.y));
    if (lanes>=-3.5) {
      float paver=fract(52.982*fract(dot(floor(paverGrid),vec2(.0713,.00583))));
      base*=mix(vec3(.91,.90,.88),vec3(1.07,1.03,.97),paver);
      float kerb=1.-smoothstep(.022,.088,edge);
      base=mix(base,vec3(.22,.225,.232),kerb*.55);
      if (lanes>-1.5) {
        float tactile=smoothstep(.095,.115,edge)*(1.-smoothstep(.165,.185,edge))*detail;
        base=mix(base,vec3(.30,.265,.175),tactile*.28*(.8+.2*sin(s*38.)));
      }
    }
    if (lanes<-4.5) {
      float slot=lineInk(edge-.122,.019,.01);
      rail=lineInk(edge-.122,.012,.006);
      base=mix(vec3(.072,.077,.08),vec3(.017,.022,.027),slot);
      base=mix(base,vec3(.46,.5,.5),rail);
      mortar=.9+.1*step(.16,fract(s*1.14));
    }
    diffuseColor.rgb=base*(.74+.19*mortar+.12*grain);
    film*=lanes< -3.5?.89:.74*(.82+.36*mortar);
  } else {
    float laneWidth=vLane.w/lanes;
    float inside=(.5-strip)*laneWidth;
    float joint=.013*sin(s*1.24)+.01*sin(s*4.3)+.086*aggregate.y;
    float blocks=floor((s+.097*breakup.x+vLane.x*.09)*.32);
    float seed=fract(81.32*fract(blocks*.335+floor(across)*.5219));
    float seal=lineInk(inside-.161-joint,.003,.004)*step(.75,seed);
    float rut=groove*(.145+.081*step(.3,seed))+.063*lineInk(track-.032,.009,.009)*detail;
    float mottled=.19*breakup.x+1.11*breakup.y+.66*aggregate.y+.089*(seed-.5);
    vec3 surface=mix(vec3(.071,.08,.088),vec3(.077,.074,.067),smoothstep(.04,.15,mottled));
    surface*=1.+mottled-rut-.37*seal*macroDetail;
    float curb=(1.-smoothstep(.044,.072,edge))*detail;
    float slots=lineInk(fract(s*.134)-.5,.016,.004);
    float grate=(1.-smoothstep(.045,.061,edge))*slots;
    surface=mix(surface,vec3(.129,.13,.13),curb);
    surface*=1.-grate*detail*(.57+.34*step(.36,fract(s*37.)));
    gutter=curb;
    float dash=lineInk(fract(s*.417)-.5,.163,.009);
    float laneLine=lineInk(strip*laneWidth,.012,aa)*dash*step(.17,edge);
    if (vCentre>.001) {
      float divider=abs(vLane.x-vCentre)*vLane.w;
      if (divider<.082) laneLine=lineInk(divider-.031,.011,aa);
    }
    float amber=lineInk(edge-.083,.012,aa);
    if (lanes>1.) amber=max(amber,lineInk(edge-.13,.011,aa));
    float white=laneLine;
    float marker=crossingAt(s);
    if (abs(marker)>.001 && edge>.142) {
      float ahead=s-abs(marker);
      if (vCentre>.001 && vLane.x>vCentre) ahead=-ahead;
      float walk=lineInk(ahead,.387,aa);
      float bands=lineInk(fract(across*3.5)-.5,.238,min(.168,aa*4.7));
      float approach=step(.57,abs(ahead));
      white*=approach;
      if (marker>0.) amber=max(amber,walk*bands);
      else white=max(white,walk*bands);
      white=max(white,lineInk(ahead-.624,.031,aa));
      if (ahead>1.03 && ahead<2.56) {
        float shaft=lineInk(inside,.032,aa)*lineInk(ahead-2.144,.325,aa);
        float wing=clamp((ahead-1.37)*.36,0.,.138);
        float arrow=step(1.37,ahead)*lineInk(inside,wing,aa)*step(ahead,1.776+inside*.83);
        white=max(white,max(arrow,shaft));
      }
    }
    // Tyres preferentially abrade the raised thermoplastic, leaving a soft
    // grey ghost outside chipped paint and intermittent exposed blacktop.
    float age=grain+.74*grit+.62*aggregate.y-.06*groove+.047*(seed-.5);
    float flake=smoothstep(.096,.25,age);
    float line=max(white,amber);
    coating=line*detail*(.28+.59*flake);
    vec3 ink=mix(vec3(.643,.651,.623),vec3(.81,.494,.081),step(.001,amber));
    diffuseColor.rgb=mix(surface,ink,coating);
    diffuseColor.rgb*=mix(.55,1.,smoothstep(.0,.24,edge));
    film*=1.-.6*coating-.59*curb;
  }
  diffuseColor.rgb*=wear*(1.-.19*roadWet-.27*film);
`
