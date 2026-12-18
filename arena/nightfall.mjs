// At harbour distances a floor can be several pixels high while each
// bay is subpixel. Resolve tenancy independently along the two axes.
export const nightGlass = /* glsl */`
  float nfLine(float distanceToAxis, float radius, float pixel) {
    float span = max(.002,pixel);
    return clamp((radius+.5*span-abs(distanceToAxis))/span,0.,min(1.,2.*radius/span));
  }

  // Blend office suites, hotel rooms and lift lobbies into one floor,
  // and unresolved floors into larger blocks of occupied space.
  vec3 nfTenants(vec2 uv, vec2 fw, float seed, float clockTime, float hotel, float variation) {
    vec2 zone = mix(vec2(12.,4.),vec2(7.,3.),hotel);
    vec2 coverage = clamp(1.-fw/zone*1.42,0.,1.);
    float wz = coverage.x * coverage.y;
    float hz = hash21(floor(uv/zone)+vec2(seed*37.3,hotel*11.7));
    float occupied = mix(1.,.59+.82*hz,wz);
    float tint = clamp(mix(.28,.79,hotel)+(fract(seed*31.3)-.5)*.51+(fract(hz*7.13)-.5)*.53*wz,0.,1.);
    vec3 cool = vec3(.49,.79,1.23), warm = vec3(1.36,.57,.17);
    float mean = mix(.105,.088,hotel);
    vec2 resolution = 1.-smoothstep(vec2(.11),vec2(.67),fw);
    if (resolution.y<=0.) return mix(cool,warm,tint)*(occupied*mean);
    float floorID = floor(uv.y), fy = fract(uv.y);
    float floorHash = hash21(vec2(floorID,seed*71.3+hotel*19.1));
    float power = occupied*mix(1.,floorHash<.21 ? .071 : .54+.87*floorHash,resolution.y);
    float suiteWidth = mix(4.,1.,hotel);
    float suites = clamp(1.-fw.x*1.54/suiteWidth,0.,1.)*resolution.y;
    float glass = nfLine(fy-.46,.38,1.84*fw.y);
    float grad = mix(1.,glass*(1.81-1.23*fy),1.-smoothstep(.12,.46,fw.y));
    float row = power*mean*grad;
    if (suites<=0.) return mix(cool,warm,tint)*row;
    vec2 id = vec2(floor((uv.x+floor(fract(floorHash*17.3)*suiteWidth))/suiteWidth),floorID);
    float hr = hash21(id+vec2(seed*53.7,hotel*29.3));
    float blind = hash21(id+vec2(seed*91.1+17.3,41.7));
    // Most occupancies stay fixed. A few independently change during
    // a round. Raised blinds reveal a sharper troffer along the ceiling.
    float drop = .08+.74*max(0.,blind-.32)/.68;
    float shade = mix(.23,.14,hotel);
    float band = smoothstep(drop-fw.y,drop+fw.y,fy);
    float profile = mix(1.-.70*drop,grad*mix(shade,1.,band),1.-smoothstep(.07,.42,fw.y));
    float troffer = nfLine(fy-.207,.044,1.84*fw.y)*smoothstep(.05,.35,band);
    float emit = (.35+.32*fract(hr*11.37))*profile+.5*troffer;
    float lit = .377*power;
    float passage = .48*power;
    float a = hr<lit ? emit : hr<passage ? .115*grad : .003;
    float openNext = fract(hr+.5);
    float b = openNext<lit ? emit : openNext<passage ? .115*grad : .003;
    float trigger = abs(fract(clockTime/234.+blind*47.19)-.5);
    float lights = mix(a,b,fract(blind*13.73)<.16 ? smoothstep(.22,.262,trigger) : 0.);
    lights *= mix(1.,.71+.58*variation,resolution.x*resolution.y);
    tint += (fract(hr*31.17)-.5)*mix(.81,.46,hotel)*suites;
    return mix(cool,warm,clamp(tint,0.,1.))*mix(row,lights,suites);
  }

  // Broad reflected street colour stays coherent across storeys. Actual
  // district imagery is retained, including nearby building occlusion.
  vec3 nfSkyline(vec3 ray, float height, float seed) {
    float above = smoothstep(-.19,.32,ray.y);
    float warm = smoothstep(-.71,.63,.69*ray.x-.74*ray.z+.35*(seed-.5));
    vec3 lower = mix(vec3(.009,.035,.061),vec3(.037,.022,.021),warm);
    vec3 upper = mix(vec3(.011,.035,.069),vec3(.042,.062,.084),warm);
    float horizon = max(0.,1.-abs(ray.y+.041)*4.71);
    vec3 haze = mix(vec3(.008,.021,.044),vec3(.044,.021,.022),warm);
    float altitude = smoothstep(-.9,29.,height);
    return mix(lower,upper,above)*(.17+.32*altitude)+haze*horizon*horizon*.59;
  }
`
