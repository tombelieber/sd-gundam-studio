import { nearBuildings } from './skyline-collision.mjs'

// A narrow raised kerb, steel pedestrian rail and inset reflectors along
// selected shopping streets. Keep every lane, crossing and bus door clear.
export function kerbLayout(network,street,stops,crossings) {
  const rows=[]
  function free(x,z,y) {
    return !nearBuildings(x,z,.076).length && street(x,z,.009,y+.41)<y-.52
  }
  for (const road of network) {
    const {lanes,path,speed,elevated,width,length}=road
    if (elevated || !speed || lanes<2 || length<14) continue
    const walks=crossings.get(road)??[]
    const stop=stops.filter(p=>p.road===road && p.offset>0)
    for (let i=1;i<path.length;i++) {
      const a=path[i-1],b=path[i]
      const len=b.s-a.s
      if (len<.8 || Math.abs(b.y-a.y)>.014) continue
      const dx=(b.x-a.x)/len,dz=(b.z-a.z)/len
      const radius=width*.5+.031
      const n=Math.ceil(len/1.5),span=len/n
      for (let j=0;j<n;j++) {
        const u=(j+.5)*span,s=a.s+u
        if (s<span*.5+.84 || length-s<span*.5+1.56) continue
        const x=a.x+dx*u+dz*radius,z=a.z+dz*u-dx*radius
        const nathan=z< -108 && z> -285 && Math.abs(x-126-.067*z)<4 && Math.abs(dz)>.92
        const wanChai=x> -50 && x<128 && z>256 && z<296 && Math.abs(dx)>.74
        if (!nathan && !wanChai) continue
        if (walks.some(d=>Math.abs(length-s-Math.abs(d))<span*.5+.56)) continue
        if (stop.some(p=>Math.abs(s-p.along)<span*.5+1.19)) continue
        const y=a.y+(b.y-a.y)*u/len
        const half=span*.5-.009
        if (!free(x,z,y) || !free(x+dx*half,z+dz*half,y) || !free(x-dx*half,z-dz*half,y)) continue
        rows.push({x,y,z,dx,dz,half,s,road})
      }
    }
  }
  return rows
}

export function kerbs(rows,{origin,vec,face}) {
  for (const {x,y,z,dx,dz,half,s} of rows) {
    origin(x,y,z,dx,dz)
    const a=-half,b=half
    const post=0x4a5559
    face(vec(a,-.05,-.036),vec(b,-.05,-.036),vec(b,.024,-.036),vec(a,.024,-.036),0x6e6d69)
    face(vec(a,.024,-.036),vec(a,.024,.018),vec(b,.024,.018),vec(b,.024,-.036),0xb1a897)
    face(vec(a,.024,0),vec(a,.193,0),vec(b,.193,0),vec(b,.024,0),post,.047,-2)
    face(vec(a,.194,-.009),vec(a,.194,.009),vec(b,.194,.009),vec(b,.194,-.009),0xc1bdb1,.126)
    face(vec(a,.179,-.009),vec(b,.179,-.009),vec(b,.194,-.009),vec(a,.194,-.009),0x7c878a,.063)
    if (Math.floor(s)%4===0) {
      face(vec(a,.132,-.011),vec(b*.95,.132,-.011),vec(b*.95,.143,-.011),vec(a,.143,-.011),0x858c8b,.041)
      face(vec(a,.121,-.012),vec(a+.057,.121,-.012),vec(a+.057,.147,-.012),vec(a,.147,-.012),0xf7cc61,.41)
    }
  }
}

// Thin bars resolve only on close passes. Retain the uprights and top rail
// past that range to avoid a shimmering subpixel mesh at speed.
export const railMask=/* glsl */ `
  if (vLegend.x< -1.5) {
    float t=(-vLegend.x-2.)*3.;
    float post=abs(fract(t+.5)-.5);
    float bar=abs(fract(t*6.+.5)-.5);
    float scale=fwidth(t);
    bool between=vLegend.y>.092 && vLegend.y<.922;
    if ((between && post>.024 && (bar>.063 || scale>.12)) ||
        (vLegend.y<.091 && post>.024 && vLegend.y<.05)) discard;
    diffuseColor.rgb*=post<.029?1.4:.68;
  }
`
