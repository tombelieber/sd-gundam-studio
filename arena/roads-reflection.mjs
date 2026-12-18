import { DataTexture } from 'three'
import { buildings } from './skyline-collision.mjs'

// A low-frequency reflection proxy for wet roads. The first channel stores
// horizontal clearance to the nearest surveyed facade, the next two store
// its height and a tint seed. This also works where the harbour's reflection
// camera is underneath the land, without another scene render.
export function streetMap() {
  const w=896, h=672, step=1.4
  const pixels=new Uint8Array(w*h*4)
  for (let i=0;i<pixels.length;i+=4) pixels[i]=255
  for (const {x,z,w:width,d,h:top} of buildings) {
    const x0=Math.max(0,Math.round((x-width*.5)/step+w*.5))
    const x1=Math.min(w,Math.round((x+width*.5)/step+w*.5))
    const z0=Math.max(0,Math.round((z-d*.5)/step+h*.5))
    const z1=Math.min(h,Math.round((z+d*.5)/step+h*.5))
    const roof=Math.min(255,Math.max(1,Math.round((top+1)*2)))
    const seed=(Math.floor(x*51)^Math.floor(z*19))&255
    for (let j=z0;j<z1;j++) {
      for (let i=x0;i<x1;i++) {
        const k=4*(i+j*w)
        if (pixels[k+1]>=roof) continue
        pixels[k]=0
        pixels[k+1]=roof
        pixels[k+2]=seed
        pixels[k+3]=width>d ? 255 : 0
      }
    }
  }
  // Two chamfer sweeps give an inexpensive conservative step length.
  const stride=w*4
  for (let j=1;j<h-1;j++) {
    for (let k=j*stride+4;k<(j+1)*stride-4;k+=4) {
      pixels[k]=Math.min(pixels[k],pixels[k-4]+8,pixels[k-stride]+8,
        pixels[k-stride-4]+11,pixels[k-stride+4]+11)
    }
  }
  for (let j=h-2;j>0;j--) {
    for (let k=(j+1)*stride-8;k>j*stride;k-=4) {
      pixels[k]=Math.min(pixels[k],pixels[k+4]+8,pixels[k+stride]+8,
        pixels[k+stride-4]+11,pixels[k+stride+4]+11)
    }
  }
  const texture=new DataTexture(pixels,w,h)
  texture.name='Harbour roads · facade distances'
  texture.needsUpdate=true
  return texture
}

export const localReflection = /* glsl */ `
  uniform sampler2D uStreetMap;
  vec3 roadMirror(vec3 base,vec3 eye,float film,vec2 grain) {
    float close=1.-smoothstep(22.,66.,length(eye));
    if (film*close<.018 || eye.y<.08) return base;
    vec3 ray=normalize(vec3(-eye.x,eye.y,-eye.z));
    vec2 heading=ray.xz+grain*.048;
    float travel=.35;
    vec4 hit=vec4(0.);
    vec2 point;
    for (int i=0;i<8;i++) {
      point=vRoad.xz+travel*heading;
      hit=texture2D(uStreetMap,point/vec2(1254.4,940.8)+.5);
      if (hit.r<.01 || travel>48.) break;
      travel+=max(1.,hit.r*42.-.44);
    }
    float above=vRoad.y+travel*(ray.y+grain.x*.088);
    float cover=(1.-smoothstep(.0,1.5,above-(hit.g*127.5-1.)))*step(hit.r,.01);
    cover*=1.-smoothstep(34.,50.,travel);
    // Roughness stretches bright rooms along the reflected ray. Retain
    // vertical mullions without projecting hard window squares on asphalt.
    vec2 uv=vec2(mix(point.y,point.x,hit.a)*2.68,(above+1.)*.68)+grain*.56;
    vec2 frame=abs(fract(uv)-.5);
    float panes=(1.-smoothstep(.017,.465,frame.x))*(1.-smoothstep(.09,.5,frame.y));
    float lit=fract(52.982*fract(dot(floor(uv),vec2(.0671,.00584))+hit.b));
    float mixTemp=fract(hit.b*47.);
    vec3 tower=mix(vec3(.039,.063,.088),vec3(.121,.168,.208),hit.b);
    tower*=mix(1.,.19,uRoadNight)*(.47+.53*panes);
    vec3 flame=mix(vec3(1.,.475,.175),vec3(.55,.77,1.),mixTemp);
    tower+=flame*(.066+.69*uRoadNight)*smoothstep(.54,.98,lit)*panes;
    float grazing=pow(max(.0,1.-ray.y),3.);
    return mix(base,tower,(.14+.58*grazing)*film*cover*close);
  }
`
