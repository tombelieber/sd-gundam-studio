import {BufferGeometry,Color,DoubleSide,Float32BufferAttribute,Mesh,MeshStandardMaterial} from 'three'
import {crown,drop,ribs} from './roads-ribs.mjs'
import {deckY,fortressRoads,roofY,section} from './roads-shelter.mjs'

const at=(p,n,y=p.y)=>[p.x+n*p.dx,y,p.z+n*p.dz]
const asphalt=0x464b51,inner=0x22292e,concrete=0x91989b,seal=0x303d45,trim=0xcdd1d2
const sheets=[0x516165,0x738186,0x7f8d91,0x667b84,0x5c6d78]

export function fortressCover() {
  const {north,south,open,piers,slot,passages,bend,cover}=fortressRoads()
  const xyz=[],rgb=[],indices=[],color=new Color()
  function quad(a,b,c,d,tint) {
    const i=xyz.length/3
    color.setHex(tint)
    xyz.push(...a,...b,...c,...d)
    for(let j=0;j<4;j++)rgb.push(color.r,color.g,color.b)
    indices.push(i,i+1,i+2,i,i+2,i+3)
  }
  function floor(path) {
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i]
      const y=path===open ? .004 : 0
      quad(at(a,-1,a.y+y),at(b,-1,b.y+y),at(b,1,b.y+y),at(a,1,a.y+y),path===open?asphalt:inner)
      quad(at(a,-1,a.y-.2),at(b,-1,b.y-.2),at(b,1,b.y-.2),at(a,1,a.y-.2),inner)
      for(const side of [-1,1]){
        quad(at(a,side,a.y-.2),at(b,side,b.y-.2),at(b,side,b.y+.045),at(a,side,a.y+.045),seal)
        quad(at(a,side,a.y+.045),at(b,side,b.y+.045),at(b,side*.958,b.y+.045),at(a,side*.958,a.y+.045),trim)
      }
    }
  }
  for(const path of [north,south,open,slot,bend])floor(path)

  // Shadowed service channel, twin drain covers and edge conduits.
  for(let i=1;i<slot.length;i++){
    const a=slot[i-1],b=slot[i]
    for(const side of [-1,1]){
      const dark=side*.92,edge=side*.68
      quad(at(a,dark,deckY+.016),at(b,dark,deckY+.016),at(b,edge,deckY+.016),at(a,edge,deckY+.016),0x464847)
      const u=side*.725,v=side*.78
      quad(at(a,u,deckY+.027),at(b,u,deckY+.027),at(b,v,deckY+.027),at(a,v,deckY+.027),0x8b8067)
    }
    if(i%3===0){
      const d=section(slot,a.s+.18)
      quad(at(a,-.63,deckY+.02),at(a,.63,deckY+.02),at(d,.63,deckY+.02),at(d,-.63,deckY+.02),0x1a2022)
    }
  }
  for(const {outline,base,h} of piers){
    for(let i=0;i<outline.length;i++){
      const [x,z]=outline[i],[u,v]=outline[(i+1)%outline.length]
      for(const [lo,hi,tint] of [[base,-2.74,0x3f4542],[-2.74,-2.64,0x6f6d60],[-2.64,h-.13,0x707b81],[h-.13,h,0x414952]]){
        quad([x,lo,z],[u,lo,v],[u,hi,v],[x,hi,z],tint)
      }
    }
  }
  function screen(path) {
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i]
      const pt=(v,j)=>at(v,crown[j],roofY-drop[j])
      for(let j=1;j<crown.length;j++){
        const panel=(i+j)%3===0?sheets[j-1]-0x030405:sheets[j-1]
        quad(pt(a,j-1),pt(a,j),pt(b,j),pt(b,j-1),panel)
      }
      for(const side of [-1,1]){
        const strip=(lo,hi,tint,offset=0)=>{
          const s=side*(1+offset)
          quad(at(a,s,lo),at(b,s,lo),at(b,s,hi),at(a,s,hi),tint)
        }
        strip(deckY+.035,deckY+.35,concrete)
        strip(deckY+.037,deckY+.093,seal,.004)
        strip(deckY+.35,deckY+.43,inner)
        strip(deckY+.43,roofY-.45,(i*13)%3===0?0x394f5e:0x426073)
        strip(roofY-.64,roofY-.58,0x547487,.002)
        strip(roofY-.84,roofY-.807,seal,.002)
        strip(roofY-.47,roofY-.38,trim,.002)
        strip(roofY-.38,roofY-.36,seal)
      }
    }
    const n=Math.round(path.at(-1).s/.8)
    for(let i=0;i<=n;i++){
      const s=i*path.at(-1).s/n
      const a=section(path,s-.028),b=section(path,s+.028)
      for(const side of [-1.004,1.004]){
        quad(at(a,side,deckY+.04),at(b,side,deckY+.04),at(b,side,roofY-.355),at(a,side,roofY-.355),trim)
      }
    }
    ribs(path,section,quad,roofY,path===cover)
    // The dark soffit sets off a narrow row of entrance luminaires.
    const entrances=(path===cover||path===south)?[path.at(-1).s]:[0,path.at(-1).s]
    for(const s of entrances){
      const p=section(path,s)
      const direction=s===0 ? 1 : -1
      for(let i=1;i<crown.length;i++) {
        const l=crown[i-1],r=crown[i]
        quad(at(p,l,roofY-drop[i-1]),at(p,r,roofY-drop[i]),at(p,r,roofY-.42),at(p,l,roofY-.42),concrete)
      }
      // Receding strip lights, painted lane dashes and a dark soffit
      // keep the portal open to traffic, projectiles and oblique views.
      for(let k=0;k<7;k++){
        const a=section(path,s+direction*k),b=section(path,s+direction*(k+1))
        quad(at(a,-.985,roofY-.42),at(b,-.985,roofY-.42),at(b,.985,roofY-.42),at(a,.985,roofY-.42),inner)
        if(k%2!==0)continue
        const d=section(path,s+direction*(k+.61))
        for(const u of path===cover?[-.92,-.5,0,.5,.92]:[-.88,-.34,.34,.88]){
          const c=Math.abs(u)>.7?0xc7974c:0xb8bcb9
          quad(at(a,u-.007,deckY+.009),at(d,u-.007,deckY+.009),at(d,u+.007,deckY+.009),at(a,u+.007,deckY+.009),c)
        }
        for(const u of [-.7,0,.7])quad(at(a,u-.018,roofY-.435),at(d,u-.018,roofY-.435),at(d,u+.018,roofY-.435),at(a,u+.018,roofY-.435),0xffebb5)
      }
      for(const u of [-.7,-.35,0,.35,.7]){
        quad(at(p,u-.05,roofY-.394),at(p,u+.05,roofY-.394),at(p,u+.05,roofY-.361),at(p,u-.05,roofY-.361),0xffedb8)
      }
    }
  }
  screen(north)
  screen(south)
  screen(cover)

  // Steel service walkways run over both tubes.
  for(const {base,h,outline} of passages){
    const point=(i,y)=>[outline[i][0],y,outline[i][1]]
    const top=h-.026
    const blend=(i,j,t,y)=>[outline[i][0]*(1-t)+outline[j][0]*t,y,outline[i][1]*(1-t)+outline[j][1]*t]
    quad(point(0,top),point(1,top),point(2,top),point(3,top),0xb7ad99)
    quad(point(0,base),point(1,base),point(2,base),point(3,base),seal)
    for(let i=0;i<4;i++){
      const j=(i+1)%4
      quad(point(i,base),point(j,base),point(j,h),point(i,h),concrete)
    }
    for(const [i,j] of [[0,1],[3,2]]){
      quad(point(i,h),point(j,h),blend(j,3-j,.08,h),blend(i,3-i,.08,h),0xf2eee3)
    }
    for(let i=1;i<=12;i++){
      const t=i/13
      quad(blend(0,1,t,top+.004),blend(0,1,t+.006,top+.004),blend(3,2,t+.006,top+.004),blend(3,2,t,top+.004),0x655e55)
    }
  }

  // Mark the uncovered approach in the same local frame as moving traffic.
  for(const lane of [-.9,-.34,.34,.9])for(let i=1;i<open.length;i++){
    if(Math.abs(lane)<.8&&i%3!==0)continue
    const a=open[i-1],b=open[i]
    quad(at(a,lane-.009,a.y+.010),at(b,lane-.009,b.y+.010),at(b,lane+.009,b.y+.010),at(a,lane+.009,a.y+.010),Math.abs(lane)<.8?trim:0xe4c46c)
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(xyz,3))
  geo.setAttribute('color',new Float32BufferAttribute(rgb,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const mesh=new Mesh(geo,new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.80,metalness:.12}))
  mesh.name='Fortress Hill • acoustic enclosure'
  return mesh
}
