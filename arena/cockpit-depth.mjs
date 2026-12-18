import {DataTexture,RedFormat,LinearFilter} from 'three'

// The folded console is rigid and seen from one seat. Rasterize its front
// profile once. An eight-bit texel stores the highest surface in millimetres.
// The shader can then shade close seams without a per-frame shadow pass.
const width=640,height=256,scale=.8
const base=560,bias=96

export function reliefMap(assemblies){
  const pixels=new Uint8Array(width*height)
  for(const piece of assemblies){
    const p=piece.attributes.position.array
    const faces=piece.index.array
    for(let i=0;i<faces.length;i+=3){
      const a=3*faces[i],b=3*faces[i+1],c=3*faces[i+2]
      const x=p[a]*scale+width/2-.5,y=(p[a+1]+base)*scale-.5,z=p[a+2]+bias
      const u=(p[b]-p[a])*scale,v=(p[b+1]-p[a+1])*scale,du=p[b+2]-p[a+2]
      const r=(p[c]-p[a])*scale,s=(p[c+1]-p[a+1])*scale,dr=p[c+2]-p[a+2]
      const area=u*s-v*r
      if(Math.abs(area)<.04)continue
      const left=Math.max(0,Math.ceil(x+Math.min(0,u,r)))
      const right=Math.min(width-1,Math.floor(x+Math.max(0,u,r)))
      const top=Math.max(0,Math.ceil(y+Math.min(0,v,s)))
      const bottom=Math.min(height-1,Math.floor(y+Math.max(0,v,s)))
      for(let row=top;row<=bottom;row++){
        for(let col=left;col<=right;col++){
          const i=((col-x)*s-(row-y)*r)/area
          const j=((row-y)*u-(col-x)*v)/area
          if(i<0||j<0||i+j>1)continue
          const index=row*width+col
          pixels[index]=Math.max(pixels[index],Math.round(z+du*i+dr*j))
        }
      }
    }
  }
  const map=new DataTexture(pixels,width,height,RedFormat)
  map.minFilter=map.magFilter=LinearFilter
  map.needsUpdate=true
  return map
}

export const reliefShader=`
  uniform sampler2D emboss;
  float shelter(vec3 p,vec3 n,vec2 offset){
    vec2 uv=(p.xy+offset+vec2(400.,560.))/vec2(800.,320.);
    float z=texture2D(emboss,uv).r*255.-96.;
    float gap=dot(n,vec3(offset,z-p.z));
    return smoothstep(.74,5.1,gap)*(1.-smoothstep(26.,69.,gap));
  }
  float visibility(vec3 p,vec3 n){
    if(detail<.5||abs(p.x)>384.||p.y> -254.||p.y< -530.)return 1.;
    float near=shelter(p,n,vec2(4.,0.))+shelter(p,n,vec2(-4.,0.))
      +shelter(p,n,vec2(0.,4.))+shelter(p,n,vec2(0.,-4.));
    float far=shelter(p,n,vec2(8.))+shelter(p,n,vec2(8.,-8.))
      +shelter(p,n,vec2(-8.,8.))+shelter(p,n,vec2(-8.));
    return clamp(1.-.17*near-.095*far,.35,1.);
  }
`
