export const streetLight=/* glsl */ `
  vec3 eye=cameraPosition-vRoad;
  vec3 direction=normalize(eye);
  float grazing=pow(1.-clamp(direction.y,0.,1.),2.);
  float nearStreet=1.-smoothstep(28.,77.,length(eye));
  vec2 ripple=vec2(0.);
  if (uRoadQuality>1.5 && uRoadRain>.018 && nearStreet>.01) {
    vec2 field=ground*4.26;
    vec2 id=floor(field);
    float seed=fract(52.982*fract(dot(id,vec2(.0713,.00583))));
    vec2 cell=fract(field)-.29-.421*fract(seed*vec2(9.1,3.7));
    float tide=fract(seed+uRoadTime*1.7);
    float ring=(length(cell)-tide*.32);
    ripple=cell*exp(-ring*ring*751.)*(1.-tide)*uRoadRain*nearStreet;
  }
  vec2 shine=breakup+aggregate*.69+ripple;
  float flecks=clamp(1.+1.42*shine.x+.94*shine.y,.62,1.38);
  if (uRoadNight>.01 && vPool.y>=0. && vPool.x>-.46 && vPool.x<vPool.y+.46) {
    float along=fract(vPool.x+.5)-.5;
    float lateral=vLane.x*vLane.w-.272;
    float light=exp(-along*along*59.-lateral*lateral*1.05);
    vec2 tangent=normalize(vPool.zw);
    vec2 reflected=eye.xz*(1.67/max(.7,eye.y));
    float station=vPool.x+dot(reflected,vPool.zw);
    float side=lateral+dot(reflected,vec2(-tangent.y,tangent.x))+shine.x*.86;
    float reach=station-clamp(floor(station+.5),.0,vPool.y);
    float sparkle=exp(-reach*reach*164.-side*side*8.4);
    vec3 sodium=vec3(1.,.564,.223);
    totalEmissiveRadiance+=sodium*uRoadNight*(light*.079+sparkle*(.034+film*.66)*flecks);
  }
  if (uRoadShops>.5 && nearStreet>.001 && uRoadQuality>.5) {
    vec3 localShop=streetIrradiance(ground);
    vec3 spill=localShop*vec3(.164,.158,.153);
    if (uRoadQuality>1.5 && eye.y>0.) {
      // Sample the measured field at the reflected heights of the canopy
      // and blade signs. The reflected colour follows the actual shop.
      vec2 bank=eye.xz/max(eye.y,.57);
      bank*=min(1.,3.21/max(.01,length(bank)));
      vec2 wobble=shine*(.57+.73*grazing);
      vec3 veranda=streetIrradiance(ground-bank*.743+wobble);
      vec3 projecting=streetIrradiance(ground-bank*1.92+wobble*1.7);
      vec3 gallery=streetIrradiance(ground-bank*2.92+wobble*2.32);
      vec3 mirror=(veranda*.33+projecting*.7+gallery*.43);
      mirror=max(vec3(0.),mirror-.37*vec3(min(mirror.r,min(mirror.g,mirror.b))));
      mirror*=.051+.27*grazing+film*(.41+.59*grazing);
      if (uSignCount>.5 && film>.04 && nearStreet>.05) {
        vec3 letters=brokenLetters(vRoad,direction,shine,footprint);
        mirror+=letters*film*(1.69+2.1*grazing);
      }
      spill+=mirror*flecks;
    }
    totalEmissiveRadiance+=spill*nearStreet*(.048+uRoadNight*.957)*(.84-.32*coating);
  }
`
