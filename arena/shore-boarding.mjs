import { enamel, grille, iron, lamp, porcelain, steel, window } from './shore-builder.mjs'

const plaster=0xe1dccf, zinc=0x879597, forest=0x284d48

// A half-round return, flanked by separate stair flights, wraps the
// landward corner. The shelters stand on the original pier footprint.
function staircase(b,{at,w,d,bay,eaves}) {
  const end=d*.5-.285, x=w*.5+.451
  const p=(u,y,v)=>at(x+u,y,end+v)
  const post=(u,v,a,c,r)=>b.tube(p(u,a,v),p(u,c,v),r,plaster,porcelain,8,r,.54)
  post(.005,-.304,-1.13,eaves+.268,.086)
  post(-.184,.198,-1.13,eaves+.168,.064)
  for(let j=0;j<2;j++) {
    const y=-.92+j*bay
    const side=j===0?1:-1
    const start=j===0?.374:-.944
    const stair=(x,t,dy=0)=>p(x+.223*side,y+t*bay+dy,start-1.318*side*t)
    for(let i=0;i<17;i++) {
      const t=i/17, next=(i+1)/17
      b.quad(stair(-.209,t),stair(.209,t),stair(.209,next,-bay/17),stair(-.209,next,-bay/17),0xb4b0a9,porcelain)
      b.quad(stair(-.209,next,-bay/17),stair(.209,next,-bay/17),stair(.209,next),stair(-.209,next),0x81888a,porcelain,.57)
    }
    const landing=y+bay, z=start-1.318*side
    for (const sign of [-1,1]){
      const u=sign*.217
      b.beam(stair(u,0,-.036),stair(u,1,-.036),.044,.14,plaster,porcelain)
      b.quad(stair(u,0),stair(u,1),stair(u,1,.211),stair(u,0,.211),forest,grille)
      b.tube(stair(u,0,.211),stair(u,1,.211),.013,forest,enamel,6)
    }
    const arc=(i,h)=>p(.452*Math.cos(i*Math.PI/12),landing+h,z-.358*side*Math.sin(i*Math.PI/12))
    const mid=p(0,landing,z)
    for(let i=0;i<12;i++) {
      b.quad(arc(i,0),arc(i+1,0),mid,mid,0x9b9d92,porcelain)
      b.quad(arc(i,-.102),arc(i+1,-.102),arc(i+1,0),arc(i,0),plaster,porcelain,.73)
      b.quad(arc(i,0),arc(i+1,0),arc(i+1,.207),arc(i,.207),forest,grille)
      b.tube(arc(i,.209),arc(i+1,.209),.014,forest,enamel,6)
      if(!(i%3))b.tube(arc(i,0),arc(i,.209),.017,forest,steel,6)
    }
    b.beam(p(-.475,landing-.042,z),p(.477,landing-.042,z),.091,.092,plaster,porcelain)
  }
  for(const side of [-1,1]){
    b.quad(p(side*.512,eaves-.02,.488),p(side*.512,eaves-.02,-1.444),
      p(0,eaves+.282,-1.444),p(0,eaves+.282,.488),0x69938b,enamel)
    b.beam(p(side*.536,eaves-.027,.489),p(0,eaves+.298,.489),.096,.075,plaster,porcelain)
    post(side*.459,.378,-.973,eaves-.009,.044)
  }
  for (const v of [-1.338,-.304,.378]){
    b.beam(p(-.497,eaves-.035,v),p(.498,eaves-.035,v),.098,.082,plaster,porcelain)
  }
  b.beam(p(-.032,-.97,.398),p(.482,-.97,.398),.128,.112,0x948f83,porcelain)
  // The lower flight has a narrow tinted-glass awning.
  b.quad(p(.014,-.355,.561),p(.469,-.355,.561),p(.469,-.009,-.228),p(.014,-.009,-.228),0x456d71,window)
  b.beam(p(.012,-.337,.561),p(.481,-.337,.561),.022,.022,forest,steel)
  for(const u of [.014,.469])b.beam(p(u,-.344,.57),p(u,-.003,-.232),.022,.029,forest,steel)
}

// Retraction frame and a closed loading bridge on each face. Guide ropes
// clear the lower guardrail and meet the outer corners of the deck.
function gangways(b,{at,w,d,bay}){
  for(const sign of [-1,1]){
    const z=(d-.48)*.15
    const p=(t,u,dy=0)=>at(sign*(w*.5-.124+t*1.411),-.916-.578*t+dy,z+u)
    for(let j=0;j<15;j++){
      const t=j/15,u=(j+.974)/15
      for(const [left,right,color] of [[-.37,-.117,0xdfa52d],[-.117,.37,0x982b20]]){
        b.quad(p(t,left),p(t,right),p(u,right),p(u,left),color,enamel)
      }
      if(j%3===0)b.beam(p(t,-.381,-.032),p(t,.381,-.032),.038,.044,forest,iron)
    }
    for(const side of [-1,1]){
      const u=side*.381
      b.beam(p(0,u,-.031),p(1,u,-.031),.046,.096,forest,iron)
      b.beam(p(.062,u,-.141),p(.062,u,bay+.148),.063,.069,forest,enamel)
      b.tube(p(.062,u,bay+.129),p(.946,u,.006),.007,0x545755,iron,5)
      for(let i=0;i<=4;i++){
        const t=i/4
        b.tube(p(t,u),p(t,u,.257),.012,forest,enamel,6)
        if(i>0)b.tube(p(0,u,i*.064),p(1,u,i*.064),i===4?.016:.007,forest,enamel,6)
      }
      b.tube(p(.067,u,.217),p(.067,u,.262),.026,0xffb372,lamp)
    }
    b.beam(p(.062,-.431,bay+.16),p(.062,.431,bay+.16),.081,.087,forest,iron)
    b.beam(p(1,-.421,-.031),p(1,.421,-.031),.082,.093,zinc,iron)
  }
}

export function boarding(b,site) {
  staircase(b,site)
  gangways(b,site)
}
