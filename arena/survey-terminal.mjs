// Pilaster, platform and lantern heights follow the measured ferry landing.
export const terminal = /* glsl */`
vec3 pierWall(vec3 lit, vec3 n, vec3 p, vec3 fp, float wet, float night, float raw) {
    float up = smoothstep(0.35, 0.85, n.y), sof = smoothstep(0.35, 0.85, -n.y);
    float wall = clamp(1.0 - up - sof, 0.0, 1.0);
    float au = abs(p.x), y = p.y, v = p.z, r2 = smoothstep(7.15, 7.35, v);
    float dFlr = min(min(abs(y + 0.935), abs(y + 0.221)), min(abs(y - 1.207), abs(y - 1.963) + (1.0 - r2) * 2.0));
    float dJnt = min(min(dFlr, min(abs(y + 0.293), abs(y - 1.077))), abs(y - 1.44));
    float jAo = mix(0.64, 1.0, smoothstep(0.0, 0.085, dJnt)) * mix(0.84, 1.0, smoothstep(0.0, 0.28, dJnt));
    float dv = abs(fract((v-.69)/1.23+.5) - 0.5) * 1.25;
    float pilAo = mix(0.75, 1.0, smoothstep(0.0, 0.11, dv)) * mix(0.80, 1.0, smoothstep(0.0, 0.18, abs(au - 2.6)));
    float ao = mix(1.,jAo,wall*.86+.14) * mix(1.0, pilAo, 0.72 * wall + 0.45 * sof + 0.25 * up);
    ao *= mix(1.0, 0.85, (1.0 - smoothstep(-0.34, -0.22, y)) * (0.65 + 0.35 * sof));
    float hAx = step(0.5, up + sof), xAx = step(abs(n.z), abs(n.x)) * (1.0 - hAx);
    vec2 uv = mix(mix(p.xy, p.zy, xAx), p.xz, hAx);
    vec2 fw = max(mix(mix(fp.xy, fp.zy, xAx), fp.xz, hAx), vec2(1e-4));
    vec2 cell = vec2(0.48, 0.32), q = uv / cell;
    vec2 g = abs(fract(q + 0.5) - 0.5) * cell;
    vec2 sm = (1.0 - smoothstep(vec2(0.0025), vec2(0.0025) + fw * 1.4, g)) * (1.0 - smoothstep(cell * 0.18, cell * 0.45, fw));
    float seam = max(sm.x, sm.y);
    float pan = (hash21(floor(q) + vec2(3.1, 7.7)) - 0.5) * 0.08;
    vec2 nc = vec2(uv.x * 1.45, y * 1.15 + uv.y * 0.35);
    vec2 ni = floor(nc), nf = fract(nc);
    nf *= nf * (3.0 - 2.0 * nf);
    float n0 = mix(mix(hash21(ni), hash21(ni + vec2(1.0, 0.0)), nf.x),
                   mix(hash21(ni + vec2(0.0, 1.0)), hash21(ni + vec2(1.0, 1.0)), nf.x), nf.y);
    float sx = uv.x * 9.5 + n0 * 0.35, si = floor(sx), sf = fract(sx);
    sf *= sf * (3.0 - 2.0 * sf);
    float st = mix(hash21(vec2(si, 1.9)), hash21(vec2(si + 1.0, 1.9)), sf);
    float dLip = min(min(y < -0.221 ? -0.221 - y : 9.0, y < 1.207 ? 1.207 - y : 9.0),
                     min(y < 1.44 ? 1.44 - y : 9.0, (y < 1.963 && v > 7.25) ? 1.963 - y : 9.0));
    float stain = wall * exp(-dLip * 3.8) * smoothstep(0.35, 0.85, st * 0.7 + n0 * 0.5);
    float splash = wall * (exp(-max(0.0, y + 0.935) * 7.0) * 0.85 + exp(-max(0.0, y + 0.221) * 9.0) * 0.45) * (0.45 + 0.55 * n0);
    float rust = wall * exp(-dLip * 8.5) * smoothstep(0.76, 0.96, st * n0 * 1.45);
    float lowZ = 1.0 - smoothstep(-0.90, 0.15, y);
    float salt = (wall + 0.5 * up) * (lowZ * 0.75 + smoothstep(1.8, 2.6, au) * 0.35) * smoothstep(0.54, 0.86, n0 * 0.75 + raw * 0.35) * (1.0 - 0.65 * wet);
    float lum = dot(lit, vec3(0.299, 0.587, 0.114));
    vec3 col = lit * ao * (1.0 + pan*.80) * (1.0 - seam * (0.19 + 0.11 * wet)) * mix(0.95, 1.05, clamp(raw, 0.0, 1.0));
    col *= mix(vec3(1.0), vec3(0.84, 0.89, 0.92), sof);
    col *= mix(vec3(1.0), vec3(0.76, 0.77, 0.73), clamp(stain * 0.52 + splash * 0.45, 0.0, 0.65));
    col = mix(col, col * vec3(0.62, 0.34, 0.20), rust * 0.72);
    col = mix(col, vec3(lum * 1.14 + 0.015 * (1.0 - night)) * vec3(1.02, 1.01, 0.97), salt * 0.36);
    float wetStr = wet * wall * smoothstep(0.58, 0.92, st) * (0.45 + 0.55 * smoothstep(0.2, 0.8, n0));
    col *= (1.0 - clamp(wet * up * (0.30 + 0.10 * n0) + wetStr * 0.28 + wet * 0.07 * (1.0 - sof), 0.0, 0.46));
    col *= mix(vec3(1.0), vec3(0.93, 0.96, 0.99), wet * (0.35 * up + 0.25 * wetStr));
    float wMask = (sof + 0.20 * wall * lowZ) * exp(-max(0.0, y + 0.55) * 0.72) * (0.68 + 0.32 * smoothstep(1.0, 2.6, au));
    col += vec3(0.15, 0.34, 0.26) * (0.10 * (1.0 - night) + 0.52 * lum) * wMask * (1.0 - 0.85 * night) * (0.30 + 0.12 * wet);
    return max(col, vec3(0.0));
}

vec3 pierGlass(vec3 lit, vec3 n, vec3 p, vec3 view, vec3 fp, float night, float wet) {
    float fy = max(fp.y, 1e-4), wall = 1.0 - smoothstep(0.15, 0.35, abs(n.y));
    float lo = smoothstep(-0.953 - fy, -0.953 + fy, p.y) * (1.0 - smoothstep(-0.294 - fy, -0.294 + fy, p.y));
    float hi = smoothstep(-0.22 - fy, -0.22 + fy, p.y) * (1.0 - smoothstep(1.10 - fy, 1.10 + fy, p.y));
    float band = clamp(lo + hi, 0.0, 1.0) * wall;
    if (band < 1e-3) return lit;
    vec2 tx = vec2(n.z, -n.x);
    float u = dot(p.xz, tx), fu = max(dot(fp.xz, abs(tx)), 1e-4), isUp = step(-0.255, p.y);
    float y0 = mix(-0.935, -0.221, isUp), y1 = mix(-0.293, 1.077, isUp), ndv = clamp(dot(-view,n),.02,1.);
    vec2 par = vec2(dot(view.xz, tx), view.y) / max(ndv, 0.22);
    vec2 in1 = vec2(u, p.y) + par * 0.28, in2 = vec2(u, p.y) + par * 0.56;
    float vy = clamp((in1.y - y0) / (y1 - y0), 0.0, 1.0), vy2 = (in2.y - y0) / (y1 - y0);
    float bay = floor(in1.x * 0.72), bx = fract(in1.x * 0.72);
    float h=hash21(vec2(bay,isUp+37.));
    float pillar = 1.0 - smoothstep(0.06, 0.09 + fu, abs(bx - 0.5));
    float desk = (1.0 - smoothstep(0.24, 0.30, vy)) * step(0.25, fract(h * 3.7));
    float poster = (1.0 - smoothstep(0.13, 0.16 + fu, abs(bx - 0.22))) * smoothstep(0.34, 0.38, vy) * (1.0 - smoothstep(0.68, 0.72, vy)) * step(0.45, h);
    float strip = smoothstep(0.80, 0.86, vy2) * (1.0 - smoothstep(0.92, 0.97, vy2)) * (0.45 + 0.55 * smoothstep(0.15, 0.30, abs(fract(in2.x * 1.1) - 0.5)));
    vec3 room = mix(vec3(0.08, 0.10, 0.095), vec3(0.21, 0.19, 0.16), desk * 0.7);
    room = mix(room, mix(vec3(0.42, 0.35, 0.27), vec3(0.26, 0.37, 0.35), fract(h * 7.3)), poster * 0.75);
    room += vec3(0.95, 0.86, 0.70) * strip * mix(0.28, 1.05, night);
    room = mix(room, vec3(0.05, 0.055, 0.054), pillar * 0.88) * mix(0.45, 1., night);
    float pane = floor(u / 0.34);
    float rain = wet * (0.5 + 0.5 * sin(u * 52.0 + sin(p.y * 16.0) * 1.3)) * smoothstep(0.1, 0.6, fract(u * 11.0 + p.y * 0.6));
    vec3 rn = normalize(n + vec3(tx.x, 0.0, tx.y) * (sin(pane * 4.3) * 0.012 + rain * 0.026) + vec3(0.0, rain * 0.032, 0.0));
    vec3 r = reflect(view, rn);
    float azi = atan(r.z,r.x)*.15915494+.5;
    vec3 sky=vec3(.36,.46,.56);
    if(sampleSky) sky=texture2D(harbourSky,vec2(fract(azi+.308+drift), .545+asin(clamp(r.y,.0,.999))*.28)).rgb;
    sky=mix(daylightProbe(sky,r,districtSun),vec3(.026,.053,.102),night);
    sky*=1.-.66*climate.x;
    vec3 reflected=sky;
    #ifdef SURVEY_WINDOWS
      reflected=reflectedCity(r,sky,azi,night,25.);
    #endif
    vec3 sea=mix(vec3(.065,.113,.133),vec3(.007,.016,.029),night);
    vec3 refl=mix(sea,reflected,smoothstep(-.067,.056,r.y));
    refl=mix(refl,vec3(.023,.026,.026),smoothstep(.51-isUp*.074,.76-isUp*.12,r.y));
    float blinds=1.-smoothstep(.019,.027+fy,abs(fract(vy*13.+.2)-.5));
    float luminaire=smoothstep(.66,.79,vy)*(1.-smoothstep(.84,.89,vy))*smoothstep(.07,.115,bx)*(1.-smoothstep(.80,.87,bx));
    room*=mix(.76,.58,night)*(1.-.3*blinds);
    room+=vec3(.99,.862,.66)*luminaire*(.11+1.38*night)*smoothstep(.17,.57,h);
    room+=vec3(.60,.416,.203)*night*(.1+.43*h)*smoothstep(.05,.4,vy);
    float fres = mix(0.29 + 0.08 * wet, 0.73 + 0.10 * wet, pow(1.0 - ndv, 4.0));
    vec3 glass = mix(room * vec3(0.54, 0.77, 0.72), refl * vec3(0.54, 0.70, 0.74), fres) + vec3(0.002, 0.005, 0.006) * (1.0 - night * 0.7);
    float du = abs(fract(u / 0.34 + 0.5) - 0.5) * 0.34;
    float dy = min(min(abs(p.y - y0), abs(p.y - y1)), abs(fract((p.y - y0) / 0.43 + 0.5) - 0.5) * 0.43);
    float mul = max((1.0 - smoothstep(max(0.007 - fu, 0.0), 0.007 + fu, du)) * clamp(0.014 / max(fu, 0.014), 0.15, 1.0), (1.0 - smoothstep(max(0.009 - fy, 0.0), 0.009 + fy, dy)) * clamp(0.018 / max(fy, 0.018), 0.15, 1.0));
    vec3 bronze = mix(vec3(0.14, 0.11, 0.085) * (0.45 + 0.65 * lit), refl * vec3(0.55, 0.51, 0.429), 0.24 + 0.18 * wet);
    return mix(lit, mix(glass, bronze, mul), band);
}

vec3 landing(vec3 base,vec3 albedo,vec3 n,vec3 view,vec3 p,float night,float wet,vec3 fp,float kind,float range) {
  vec2 q=p.xz-vec2(199.50675,161.00585);
  vec2 port=vec2(.99455,-.10426), tangent=vec2(.10426,.99455);
  vec3 localP=vec3(dot(q,port),p.y,dot(q,tangent));
  float face=abs(localP.x);
  float raw=dot(albedo,vec3(.2126,.7152,.0722));
  if(kind<24.5){
    float bay=localP.z;
    base=pierWall(base*vec3(1.035,.991,.866),n,localP,fp,wet,night,raw);
    float y=localP.y;
    float lengthwise=smoothstep(.45,1.,bay)*(1.-smoothstep(13.9,14.5,bay));
    float cavity=(1.-smoothstep(1.90,2.64,face))*lengthwise*step(y,1.09);
    base*=1.-.29*cavity;
    float moss=(1.-smoothstep(.2,.82,n.y))*smoothstep(1.9,2.28,face)*smoothstep(14.6,15.28,bay);
    float lamp=smoothstep(.24,.8,night);
    float patio=smoothstep(14.55,15.72,bay)*smoothstep(-.36,.0,y)*(1.-smoothstep(1.28,1.53,y));
    base*=mix(vec3(1.),vec3(.65,1.07,.89),patio*.82);
    float cover=1.-smoothstep(.0,.33,abs(face-2.25));
    float d=abs(fract((bay-1.32)/2.47+.5)-.5)*2.47;
    float wash=cover*exp(-2.*d*d)*(exp(-6.*abs(y-.96))+exp(-7.*abs(y+.43)));
    base+=vec3(1.,.80,.56)*wash*(.09+.71*lamp);
    if(y<-.895&&face>2.48&&bay<14.9)base=mix(base,vec3(.087,.083,.069)*(1.-.77*night),.66);
    base*=mix(vec3(1.),vec3(.82,1.06,1.01),moss*.56);
    base+=albedo*lamp*cavity*.19*vec3(.91,.82,.55);
    return base;
  }
  bool window=albedo.b>.046 && albedo.g>.052 && albedo.r<.035 && localP.z<15.;
  if(window){
    vec3 glass=pierGlass(base,n,p,view,fp,night,wet);
    return mix(glass,mix(vec3(.038,.065,.079),vec3(.091,.099,.088),night),smoothstep(39.,104.,range));
  }
  if(raw>.48 && face>1.94 && face<2.408 && (abs(p.y-.983)<.021 || abs(p.y+.397)<.018)){
    return base+vec3(1.65,1.38,.96)*(.38+night*1.38);
  }
  if(localP.z>16.24&&abs(localP.x)<1.083&&p.y>-.55&&p.y<-.31)
    return base+albedo*(.36+1.55*night);
  float bronze=1.-smoothstep(.13,.26,raw);
  float light=pow(1.-clamp(-dot(n,view),.0,1.),4.);
  return base + vec3(.062,.052,.039)*bronze*light*(.25+.75*wet);
}
`
