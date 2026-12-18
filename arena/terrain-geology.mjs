import * as T from 'three'

// Wrapped joint network. Each stone face inclines independently. A sunken
// boundary, crossed by smaller joints at the second scale, catches runoff.
// RG are the signed relief gradient. BA carry the patina and crevices.
export function jointMap() {
  const n=256, layers=7
  let seed=1873
  const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
  const sites=Array.from({length:layers**2},()=>[
    .14+.72*random(),.11+.78*random(),random()-.5,random()-.5,random()])
  const offsets=new Float32Array(n*n), pixels=new Uint8Array(n*n*4)
  const at=(x,z)=>(x&255)+n*(z&255)
  for(let j=0;j<n;j++) for(let i=0;i<n;i++) {
    const k=at(i,j), u=i/n, v=j/n
    const x=u*layers+Math.sin(v*Math.PI*2)*.116+Math.sin((u+v*5)*Math.PI*2)*.03+random()*.019
    const z=v*layers+Math.sin(u*Math.PI*4)*.09+Math.sin((v-u*8)*Math.PI*2)*.021+random()*.019
    const a=Math.floor(x), b=Math.floor(z)
    let first=10, second=10, height=0, tone=0
    for(let h=b-1;h<=b+1;h++) for(let w=a-1;w<=a+1;w++) {
      const site=sites[(w+layers)%layers+layers*((h+layers)%layers)]
      const dx=x-w-site[0], dz=z-h-site[1]
      const d=dx*dx+dz*dz
      if(d<first) {
        second=first
        first=d
        tone=site[4]
        height=dx*site[2]+dz*site[3]
      } else second=Math.min(second,d)
    }
    const shell=Math.min(1,Math.sqrt(Math.max(0,(second-first)*9)))
    offsets[k]=height*.05+tone*.017+shell*.058+random()*.005
    pixels[k*4+2]=62+tone*96+random()*60
    pixels[k*4+3]=shell*255
  }
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const k=at(x,y)*4
    pixels[k]=T.MathUtils.clamp(128+(offsets[at(x-1,y)]-offsets[at(x+1,y)])*1890,0,255)
    pixels[k+1]=T.MathUtils.clamp(128+(offsets[at(x,y-1)]-offsets[at(x,y+1)])*1890,0,255)
  }
  const texture=new T.DataTexture(pixels,n,n)
  texture.name='Jointed granite and weathered tuff'
  texture.generateMipmaps=true
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.anisotropy=4
  texture.needsUpdate=true
  return texture
}
