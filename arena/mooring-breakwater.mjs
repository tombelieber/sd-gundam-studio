// The detached shore polygon continues to provide land and collision. These
// sloping courses cover its vertical sea wall without closing the two openings.
const west=[340.42,116.31], east=[432.43,90.04]
const length=Math.hypot(east[0]-west[0],west[1]-east[1])
const yaw=Math.atan2(west[1]-east[1],east[0]-west[0]), c=Math.cos(yaw), s=Math.sin(yaw)
function loc(u,h,v) {
  return [west[0]+c*u+s*v,h,west[1]-s*u+c*v]
}

function beacon(b,x,z,light) {
  const ochre=0xdca143, galvanized=0xc0bbaf, footing=0xaba696
  b.cylinder(x,-.94,z,.47,.53,.31,footing,8)
  b.cylinder(x,-.74,z,.39,.39,.1,0x625245,8)
  for(const sign of [-1,1]){
    for(const cross of [-1,1]){
      const a=[x+sign*.28,-.76,z+cross*.28], d=[x+sign*.19,.24,z+cross*.19]
      b.beam(a,d,.054,ochre)
      b.beam(a,[x-sign*.19,.24,d[2]],.025,galvanized)
      b.beam(a,[d[0],.24,z-cross*.19],.025,galvanized)
      b.beam(d,[d[0],.55,d[2]],.02,ochre)
    }
    b.box(x,.54,z+sign*.19,.41,.024,.021,ochre)
    b.box(x+sign*.19,.54,z,.021,.024,.41,ochre)
  }
  for(let i=0;i<8;i++) b.box(x,-.68+i*.12,z+.28-i*.011,.33,.018,.021,galvanized)
  b.box(x,.245,z,.53,.062,.53,ochre)
  b.box(x,.375,z-.1,.39,.023,.27,0x29435b,yaw,.39)
  b.cylinder(x,.525,z,.091,.11,.45,0xede3cd,8)
  b.cylinder(x,.744,z,.16,.13,.08,0x484848,8)
  b.glow(x,.862,z,.186,.195,.186,light)
  b.cylinder(x,.972,z,.05,.14,.058,0xe1d1b1,8)
}

// The detached ends carry tall, tapered white boards on steel outriggers.
// Each lower course wraps around the head in a shallow arc.
function roundhead(b,end) {
  const at=(u,h,v)=>loc((end<0?0:length)+end*u,h,v)
  const radial=(a,r,h)=>at(Math.sin(a)*r,h,Math.cos(a)*r)
  const ring=(a,r,h,jitter)=>radial(a,r+.057*Math.sin(a*17+end)-jitter,h)
  for(let j=0;j<17;j++){
    const a=j*Math.PI/17, f=(j+1)*Math.PI/17
    b.tri(at(0,-.929,0),radial(a,1.77,-.929),radial(f,1.77,-.929),0xa49b8c)
    for(let row=0;row<5;row++){
      const r=1.77+row*.426, y=-.937-row*.478, tone=(j+row*7)%3
      const color=(row<3?[0xb6a692,0xb7b0a0,0xa2998c]:[0x655849,0x635f54,0x5d584a])[tone]
      const u=ring(a,r,y,0),v=ring(f,r,y,0)
      const p=ring(a,r+.426,y-.478,0),q=ring(f,r+.426,y-.478,0)
      const peak=ring((a+f)/2,r+.27,y-.19,-.062*tone)
      b.tri(u,v,peak,color)
      b.tri(v,q,peak,color)
      b.tri(p,q,peak,color)
      b.tri(p,u,peak,color)
    }
  }
  const steel=0x624e3e, enamel=0xf3f0e7
  const mark=(u,h,v)=>at(u+.55,h,v-.77)
  b.box(...mark(0,-.892,0),.52,.123,.45,0x726a5c,yaw)
  for(const sign of [-1,1]){
    b.beam(mark(.15*sign,-.86,0),mark(.144*sign,-.04,0),.052,steel)
    b.beam(mark(.15*sign,-.86,.41),mark(.144*sign,-.04,0),.033,steel)
    b.beam(mark(.15*sign,-.67,.34),mark(.142*sign,-.67,0),.031,steel)
    b.beam(mark(.15*sign,-.37,.18),mark(.142*sign,-.37,0),.031,steel)
    const a=.183*sign,c=.081*sign
    b.quad(mark(a,-.064,-.107),mark(a,-.064,.107),mark(c,.764,.061),mark(c,.764,-.061),enamel)
    b.quad(mark(-.183,-.064,.107*sign),mark(.183,-.064,.107*sign),mark(.081,.764,.061*sign),mark(-.081,.764,.061*sign),enamel)
  }
  b.beam(mark(-.151,-.83,0),mark(.151,-.064,0),.023,steel)
  b.box(...mark(0,.079,-.109),.251,.142,.021,0xb8b8ae,yaw)
  b.box(...mark(0,.153,-.121),.248,.016,.019,0x565249,yaw)
  b.cylinder(...mark(0,.783,0),.105,.112,.057,0x343533,7)
  b.glow(...mark(0,.865,0),.121,.129,.121,end<0?0x42e9ab:0xf94c34,yaw)
  b.cylinder(...mark(0,.955,0),.055,.111,.059,0xdad9d4,7)
  // Grab rail descending the inside slope towards the landing.
  for(const u of [.17,.55]){
    b.beam(at(u,-.683,1.59),at(u,-2.177,3.11),.024,steel)
    for(let i=0;i<4;i++)b.beam(at(u,-.683-i*.498,1.59+i*.507),at(u,-1.1-i*.494,1.59+i*.507),.026,steel)
  }
}

export function breakwater(b) {
  // Light positions inset to the tips of the matching surveyed shoreline.
  beacon(b,326.94,121.12,0xf95032)
  roundhead(b,-1)
  roundhead(b,1)
  beacon(b,432.91,66.69,0x45efaa)
  const slabs=[0xafa797,0xb2aca0,0xb9b19e,0xa39e96]
  const strip=(u,h,v,w,d,f,color)=>b.box(...loc(u,h,v),w,d,f,color,yaw)
  const count=52,span=length/count
  for(let i=0;i<count;i++){
    const u=(i+.5)*span
    strip(u,-.967,0,span-.014,.076,3.53,slabs[(i*13+(i>>2))%slabs.length])
    for(const sign of [-1,1]){
      strip(u,-.934,1.515*sign,span-.019,.128,.50,slabs[(i+1)%slabs.length])
      strip(u,-.907,1.659*sign,span-.021,.144,.22,slabs[(i+3)%slabs.length])
      strip(u,-.813,1.084*sign,span-.008,.33,.28,0xbeb7ac)
      strip(u,-.645,1.084*sign,span-.018,.075,.34,slabs[i%slabs.length])
      if(i%7===0){
        const [x,y,z]=loc(u,-.829,.57*sign)
        b.cylinder(x,y,z,.074,.099,.206,0x504e48,7)
        b.cylinder(x,y+.105,z,.112,.111,.044,0x865230,8)
      }
    }
    if(i%9===3){
      strip(u,-.918,-.35,.36,.021,.55,0x666764)
      for(let j=0;j<6;j++)strip(u-.143+j*.057,-.903,-.35,.028,.012,.47,0x373d3e)
    }
  }
  for(const sign of [-1,1]) {
    // Dark tide stain at the base of the granite armour.
    const line=(u,h,v)=>loc(u,h,sign*v)
    b.quad(line(0,-.915,1.49),line(length,-.915,1.49),line(length,-2.36,2.68),line(0,-2.36,2.68),0x847a6a)
    b.quad(line(0,-2.36,2.68),line(length,-2.36,2.68),line(length,-3.55,3.71),line(0,-3.55,3.71),0x514e41)
    for(const u of [6.3,39.8,76.1,91.5]){
      for(const dx of [-.123,.123]){
        b.beam(line(u+dx,-.66,1.185),line(u+dx,-.775,1.79),.043,0xa7b4b0)
        b.beam(line(u+dx,-.775,1.79),line(u+dx,-3.34,3.99),.043,0xb2b9b7)
      }
      for(let i=0;i<19;i++)strip(u,-.79-.13*i,sign*(1.8+.112*i),.282,.025,.07,0xa89b79)
    }
  }
}

export function masonry(b) {
  let seed=9213
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const stone=[0xab9c88,0x958978,0xb7ab9c,0xa39484,0x96897c,0x948878]
  const wet=[0x5d574c,0x665c4e,0x857766,0x675e51,0x514f42,0x57574f]
  // Polygonal caps share a locally tilted bedding plane, with chipped
  // corners. Shorter rough courses near the tide line catch the foam.
  for(const side of [-1,1])for(let row=0;row<5;row++){
    const depth=row*.52
    for(let u=0;u<length;){
      const w=.45+random()*.66, h=.46+random()*.21
      const colors=depth+random()*.63>1.69?wet:stone
      const tint=colors[Math.floor(random()*colors.length)]
      const rise=.055+random()*.16,shear=random()*.42-.21,tilt=random()*.17-.085
      const cut=random()*.28+.085
      const leading=depth+random()*.15-.095
      const corner=(a,r,f)=>{
        const along=u+(a+(r-.5)*shear)*w, d=leading+r*h
        const n=(rise+a*tilt+random()*.056)*f
        return loc(along,-1.036-d+.72*n,side*(1.693+.849*d+.76*n))
      }
      const a=corner(-.04,cut*.72,1), c=corner(cut,.025,1)
      const d=corner(.91,.015+random()*.23,.95), e=corner(.91,1-cut*.73,1)
      const f=corner(.94-cut*.81,1.013,.8), g=corner(.08,.98,1)
      const j=corner(-.09,-.13,-.45),k=corner(1.03,-.13,-.62)
      const m=corner(1.09,1.07,-.44),n=corner(-.08,1.14,-.55)
      b.quad(a,c,d,e,tint)
      b.quad(a,e,f,g,tint)
      b.tri(j,c,a,tint)
      b.quad(j,k,d,c,tint)
      b.quad(k,m,e,d,tint)
      b.tri(m,f,e,tint)
      b.quad(m,n,g,f,tint)
      b.quad(n,j,a,g,tint)
      u+=w
    }
  }
}
