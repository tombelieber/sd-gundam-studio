import { DataTexture, FloatType, RGBAFormat, RGFormat } from 'three'

// A nearest-projector lookup in two bytes per cell. Only actual perpendicular
// signs enter this table. The shop system keeps its lettering atlas and
// irradiance texture. Roads own and release only the two lookup textures.
export function projectors(field) {
  const {stores,rect}=field
  const list=stores.filter(s=>s.projecting && s.height>.1 && s.reach>.1)
  const [x0,z0,w,h]=rect,size=512
  const ids=new Uint8Array(size*size*2),depth=new Float32Array(size*size)
  depth.fill(8.41)
  const stride=256
  const heights=new Float32Array(list.length)
  const lamps=new Float32Array(8*stride*Math.ceil((list.length+1)/stride))
  for (let i=0;i<list.length;i++) {
    const {x,y,z,nx,nz,reach,lift,height,seed,w:width,style}=list[i]
    const id=i+1
    const shift=width*(.17-.32*seed)+.017*seed*(lift+.5*height)
    const a=x+nz*shift,b=z-nx*shift
    heights[i]=y+lift
    lamps.set([a,b,list[i].dark ? -999:heights[i],reach,nx,nz,height,style],8*id)
    const centreX=a+.57*reach*nx,centreZ=b+.57*reach*nz
    const px=Math.floor((centreX-x0)*size/w),py=Math.floor((centreZ-z0)*size/h)
    for (let t=Math.max(py-2,0);t<=Math.min(py+2,size-1);t++) {
      const dz=(t+.5)*h/size+z0-centreZ
      for (let s=Math.max(px-2,0);s<=Math.min(px+2,size-1);s++) {
        const dx=(s+.5)*w/size+x0-centreX,k=t*size+s
        const d=dx*dx+dz*dz
        if (d<depth[k]) {
          depth[k]=d
          ids[2*k]=id&255
          ids[2*k+1]=id>>8
        }
      }
    }
  }
  const cells=new DataTexture(ids,size,size,RGFormat)
  const poses=new DataTexture(lamps,stride*2,lamps.length/(8*stride),RGBAFormat,FloatType)
  cells.name='Street signs • location index'
  poses.name='Street signs • mounting planes'
  cells.needsUpdate=poses.needsUpdate=true
  // Destruction edits the existing shop records. Keep cell IDs stable and
  // invalidate only the compact pose texture when a blade goes dark.
  let revision=field.revision
  function refresh() {
    if (revision===field.revision) return
    revision=field.revision
    let changed=false
    for (let i=0;i<list.length;i++) {
      const k=8*(i+1)+2
      const height=list[i].dark ? -999:heights[i]
      if (lamps[k]===height) continue
      lamps[k]=height
      changed=true
    }
    if (changed) poses.needsUpdate=true
  }
  return {cells,poses,refresh,dispose() { cells.dispose(); poses.dispose() }}
}

export const reflectedLettering=/* glsl */ `
  uniform sampler2D uSignIndex,uSignPlanes,uSignLetters;
  uniform float uSignCount;
  vec3 brokenLetters(vec3 road,vec3 direction,vec2 rough,float footprint) {
    // Find the most likely blade at the height of a second-storey shop.
    vec2 probe=road.xz-direction.xz*(2.21/max(.27,direction.y));
    vec2 lookup=(probe-uRoadRect.xy)/uRoadRect.zw;
    if (min(min(lookup.x,lookup.y),min(1.-lookup.x,1.-lookup.y))<0.) return vec3(0.);
    ivec2 id=ivec2(texture2D(uSignIndex,lookup).rg*255.+.5);
    if (id.x+id.y==0) return vec3(0.);
    id.x*=2;
    vec4 p=texelFetch(uSignPlanes,id,0);
    if (p.z< -900.) return vec3(0.);
    vec4 panel=texelFetch(uSignPlanes,id+ivec2(1,0),0);
    vec2 front=panel.xy,side=vec2(front.y,-front.x);
    vec3 ray=vec3(-direction.x,direction.y,-direction.z);
    ray.xz+=rough*.214;
    ray.y=max(.015,ray.y+.31*rough.x);
    float den=dot(side,ray.xz);
    float travel=dot(side,p.xy-road.xz)*sign(den)/max(.015,abs(den));
    if (travel<0. || travel>13.) return vec3(0.);
    vec2 hit=road.xz+ray.xz*travel-p.xy;
    float y=road.y+ray.y*travel-p.z;
    vec2 st=vec2((dot(front,hit)/p.w-.19)/.8,1.-y/panel.z);
    vec2 edge=min(st,1.-st);
    float fade=smoothstep(-.015,.056,min(edge.x,edge.y));
    if (fade<.01) return vec3(0.);
    if (den<0.) st.x=1.-st.x;
    vec2 tile=vec2(mod(panel.w,4.)*512.,floor(panel.w*.25)*340.);
    vec2 uv=(tile+4.+vec2(161.,331.)*clamp(st,.009,.991))/2048.;
    float blur=clamp(log2(max(1.,footprint*654.))+1.16,2.4,5.);
    vec3 colour=textureLod(uSignLetters,vec2(uv.x,1.-uv.y),blur).rgb;
    return colour*fade*smoothstep(.07,.45,abs(den));
  }
`
