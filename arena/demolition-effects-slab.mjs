// One opaque pass for the rigid, buckling and settling phases. The first
// floors to touch are compressed while the top of the section keeps falling.
export const compressBay=`
vec3 compressBay(vec3 rigidOffset, float clearance, vec3 localUV, float t) {
  float u = clamp(t, 0.0, 1.0);
  float c = max(clearance, 1e-4);
  float h = max(rigidOffset.y + c, 0.0);
  float front = 2.48 * c * u * (1.6 - u * (0.2 + 0.4 * u));
  float comp = mix(0.16, 0.06, u);
  float drop = (1.0 - comp) * min(h, front);
  float cAmt = smoothstep(0.0, 0.35 * c, front - h);
  float anchor = smoothstep(0.0, 0.15 * c, h);
  float fold = sin(localUV.y * 18.85 + localUV.x * 3.14);
  vec2 dir = rigidOffset.xz / max(length(rigidOffset.xz), 0.25 * c);
  vec2 splay = dir * (cAmt * anchor * (0.045 + 0.035 * fold) * c);
  return vec3(rigidOffset.x + splay.x, max(-c, rigidOffset.y - drop), rigidOffset.z + splay.y);
}
`

// Cut through the outer shear plate to expose the actual lift core and
// recessed floor below. The moving camera sees different sides of the shaft.
export const exposedSlab=`
vec3 exposedSlab(vec2 uv, float exterior, vec3 light, float variant, float crush) {
  float px = max(max(fwidth(uv.x), fwidth(uv.y)), 1e-4);
  float aa = px * 0.7, fade = 1.0 - smoothstep(0.012, 0.048, px);
  float sd = floor(variant * 97.0), rp = length(uv) * 16.0, rf = floor(rp);
  vec2 a = abs(uv), jp = vec2(uv.y * 14.0 + uv.x * 3.0, uv.x * 14.0 - uv.y * 3.0), jf = floor(jp), jt = jp - jf;
  float jx = mix(grain(vec3(jf.x, 1.0, sd)), grain(vec3(jf.x + 1.0, 1.0, sd)), jt.x);
  float jy = mix(grain(vec3(jf.y, 2.0, sd)), grain(vec3(jf.y + 1.0, 2.0, sd)), jt.y);
  float jr = mix(grain(vec3(rf, 3.0, sd)), grain(vec3(rf + 1.0, 3.0, sd)), rp - rf);
  vec2 holeD = a - (vec2(0.21, 0.165) + (vec2(jx, jy) - 0.5) * vec2(0.048, 0.038));
  float rimD = max(holeD.x, holeD.y) + (jr - 0.5) * 0.012;
  // A torn bay runs out to a different corner on each exposed deck.
  vec2 side = mix(vec2(-1.), vec2(1.), step(vec2(.5), fract(variant * vec2(23., 7.))));
  vec2 p = uv * side;
  float flank = p.x * (.6 + .5 * variant) - p.y + .12 * (jy - .5);
  float torn = max(.22 - p.x + .06 * (jr - .5), abs(flank) - .22 * p.x - .07 * (jx - .5));
  rimD = min(rimD, torn - .06 * crush);
  if (exterior > 0.5 && rimD < 0.0) discard;
  if (exterior <= 0.5) {
    float wall = smoothstep(0.185, 0.215, a.x) + smoothstep(0.14, 0.17, a.y);
    float mid = 1.0 - smoothstep(0.016, 0.016 + aa, a.x);
    float rail = 1.0 - smoothstep(0.008, 0.008 + aa, abs(fract(uv.y * 12.0 + 0.5) - 0.5) / 12.0);
    float guide = 1.0 - smoothstep(0.007, 0.007 + aa, abs(a.x - 0.095));
    float well = clamp(mid * 0.9 + wall * 0.7 + (rail * 0.55 + guide * 0.45) * fade, 0.0, 1.0);
    return mix(vec3(0.025, 0.024, 0.026), vec3(0.11, 0.10, 0.095), well) * (1.0 - 0.28 * crush) * light;
  }
  float octRim = max(0.50 - max(max(a.x, a.y), (a.x + a.y) * 0.5952), 0.0);
  vec2 colD = abs(a - vec2(0.35, 0.27));
  float col = 1.0 - smoothstep(0.028, 0.028 + aa, max(colD.x, colD.y));
  float colSh = 1.0 - smoothstep(0.032, 0.055, max(abs(a.x - 0.362), abs(a.y - 0.282)));
  float beam = 1.0 - smoothstep(0.014, 0.014 + aa, min(colD.x, colD.y));
  float part = 1.0 - smoothstep(0.009, 0.009 + aa, min(abs(a.y - 0.085), abs(uv.x + (variant - 0.5) * 0.12 - 0.28)));
  vec2 agUv = vec2(uv.x * 0.8 - uv.y * 0.6, uv.x * 0.6 + uv.y * 0.8);
  float agg = (grain(vec3(floor(agUv * 38.0), sd + 4.0)) * 0.6 + grain(vec3(floor(agUv * 19.0), sd + 5.0)) * 0.4 - 0.5) * fade;
  float fault = dot(p, vec2(1.-.45*variant, .5+.65*variant)) + (jr-.5)*.08;
  float crack = (1.0 - smoothstep(.002, .008 + aa, abs(fault))) * fade;
  float bar = (1.0 - smoothstep(0.0, 0.026 + aa, min(rimD, octRim))) * step(0.42, grain(vec3(floor((uv.x + uv.y) * 34.0), 6.0, sd))) * fade;
  float sh = smoothstep(0.0, 0.042, rimD) * smoothstep(0.0, 0.036, octRim) * (1.0 - 0.35 * colSh * (1.0 - col));
  float ch = clamp((0.35 * jx + 0.35 * jy + 0.3 * jr - 0.25) * (0.45 + 0.75 * crush) + crack * 0.35, 0.0, 1.0);
  vec3 c = vec3(.21, .19, .18) * (.9 - .35 * beam + .31 * col - .32 * part + .39 * agg);
  c = mix(c, vec3(.075, .063, .052), clamp(bar * .85 + crack * .86, 0., 1.));
  return mix(c, vec3(0.055, 0.05, 0.048), ch * 0.65) * (0.45 + 0.55 * sh) * light;
}
`
