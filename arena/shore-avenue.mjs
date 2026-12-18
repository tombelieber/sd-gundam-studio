import { fabrication, iron, steel, stone, bronze, enamel, lamp, teak, leaf } from './shore-builder.mjs'

const tau=Math.PI*2
const cream=0xe4d7c1, gold=0xc6a06c, pewter=0x828789, black=0x383b39

function parapet(b, point, length) {
  const frames = Math.max(2,Math.round(length/.435))
  const walk=(s,y,r,color,finish) => b.tube(point(.008,y,s),point(length-.008,y,s),r,color,finish,8)
  // The bronze lip leans out over tension cables, with no opaque panels.
  walk(.058,-.733,.026,gold,bronze)
  walk(.125,-.921,.014,pewter,steel)
  for (let row=1;row<=5;row++) {
    const y=-.921+row*.029
    const along=(u,k)=>point(u,y+k,.125-.011*row)
    b.quad(along(.02,-.0023),along(length-.02,-.0023),along(length-.02,.0023),along(.02,.0023),0xa3a29c,steel)
  }
  for (let i=0;i<=frames;i++) {
    const u=.012+(length-.024)*i/frames
    b.beam(point(u,-.93,.126),point(u,-.736,.058),.018,.026,pewter,steel,false)
    b.tube(point(u-.004,-.733,.058),point(u+.004,-.733,.058),.027,black,iron,8)
    if(i%3===1){
      b.tube(point(u+.031,-.733,.058),point(u+.252,-.733,.058),.0275,0xd5b480,bronze,8)
    }
  }
}

function lifeRing(b,at) {
  const arc=t=>at(.099*Math.cos(t),.099*Math.sin(t),0)
  for (let i=0;i<16;i++) {
    b.tube(arc(i*tau/16),arc((i+1)*tau/16),.024,i%4===1 ? cream : 0xe45124,enamel,6)
  }
  b.beam(at(-.126,.118,.02),at(.126,.118,.02),.027,.018,0x545958,iron)
}

// Sea access below the bluestone coping has a painted ladder and rub rail.
// The high-water step and each tread protrude far enough to cast shadows.
function tidal(b,point,length) {
  const dist=Math.max(1,Math.round(length/10.3))
  const outer=(u,y,z)=>point(u,y,-z)
  b.beam(outer(.01,-1.09,.017),outer(length-.01,-1.09,.017),.084,.071,0x847e70,stone)
  b.beam(outer(.01,-1.133,.014),outer(length-.01,-1.133,.014),.044,.036,black,iron)
  for (let j=0;j<dist;j++) {
    const u=length*(j+.5)/dist
    for(const sign of [-1,1]) {
      const x=u+sign*.096
      b.tube(outer(x,-2.83,.108), outer(x,-1.13,.108), .012,pewter,iron,6)
      b.tube(outer(x,-1.128,.108), outer(x,-.99,.108), .013,0xffb94b,enamel,6)
      b.tube(outer(x,-.991,.108), outer(x,-.991,.018), .013,0xffb94b,enamel,6)
      for (let i=0;i<3;i++) {
        const y=-1.092-i*.716
        b.tube(outer(x,y,.112),outer(x,y,.007),.014,pewter,iron,6)
      }
      const tie=4.13*sign+u
      if (tie>.34 && tie<length-.34) {
        b.beam(outer(tie,-1.029,.075),outer(tie,-2.945,.075),.105,.127,0x293031,teak)
        b.beam(outer(tie,-1.213,.075),outer(tie,-1.144,.075),.11,.132,0xc08430,enamel)
        b.beam(outer(tie,-1.33,.075),outer(tie,-1.263,.075),.11,.132,0xc08430,enamel)
      }
    }
    for(let i=0;i<24;i++) {
      const y=-1.087-.073*i
      b.tube(outer(u-.093,y,.108),outer(u+.093,y,.108),.0085,i<6?0xe8a044:pewter,iron,5)
    }
    lifeRing(b,(a,y,z)=>outer(u+.39+a,y-.871,z+.061))
  }
}

function seat(b,point,center,width) {
  const planks=Math.floor(width/.061)
  const p=(i,s,y)=>point(center+width*(i-.5),y,1.58-.145*Math.sin(i*tau)+s)
  for (let j=0;j<planks;j++) {
    const i=j/planks, u=(j+.947)/planks
    const ramp=1-Math.sin(i*Math.PI)
    const top=-.857+ramp*.036
    const color=[0xa3724f,0xa8744a,0x97644b,0xb57c52,0x916044][j%5]
    b.quad(p(i,-.145,top),p(u,-.145,top),p(u,.145,top),p(i,.145,top),color,teak,.88)
    for(const sign of [-1,1]) {
      b.quad(p(i,.145*sign,top-.049),p(u,.145*sign,top-.049),p(u,.145*sign,top),p(i,.145*sign,top),color,teak,.46)
      b.quad(p(i,.089*sign,-.974),p(u,.089*sign,-.974),p(u,.089*sign,top-.045),p(i,.089*sign,top-.045),black,steel)
    }
    // The continuous backing blocks light through the open seams.
    const next=(j+1)/planks
    const bed=-.861+.036*(1-Math.sin(next*Math.PI))
    b.quad(p(i,-.145,top-.004),p(next,-.145,bed),p(next,.145,bed),p(i,.145,top-.004),black,teak)
    b.quad(p(i,-.313,-.946),p(next,-.313,-.946),p(next,-.089,-.946),p(i,-.089,-.946),black,teak)
    // A lower timber apron makes a footrest along the seaward curve.
    b.quad(p(i,-.313,-.942),p(u,-.313,-.942),p(u,-.089,-.942),p(i,-.089,-.942),color,teak,.73)
    b.quad(p(i,-.313,-.979),p(u,-.313,-.979),p(u,-.313,-.942),p(i,-.313,-.942),0x765e4b,teak,.23)
    b.quad(p(i,-.329,-.969),p(u,-.329,-.969),p(u,.19,-.969),p(i,.19,-.969),0x504b45,stone)
  }
  for (const i of [0,1]) {
    b.beam(p(i,-.314,-.958),p(i,-.108,-.958),.082,.051,cream,stone)
    b.beam(p(i,-.15,-.904),p(i,.15,-.904),.082,.171,cream,stone)
  }
}

function planter(b,point,center) {
  const ring=(i,r,y)=>point(center+Math.cos(i*tau/20)*r,y,2.15+Math.sin(i*tau/20)*r*.81)
  for(let i=0;i<20;i++){
    b.quad(ring(i,.412,-.985),ring(i+1,.412,-.985),ring(i+1,.37,-.792),ring(i,.37,-.792),0xabaaa4,stone,.4)
    b.quad(ring(i,.37,-.792),ring(i+1,.37,-.792),ring(i+1,.326,-.792),ring(i,.326,-.792),cream,stone)
    b.quad(ring(i,.326,-.797),ring(i+1,.326,-.797),ring(i+1,.025,-.79),ring(i,.025,-.79),0x52463a,stone)
    b.quad(ring(i,.411,-.912),ring(i+1,.411,-.912),ring(i+1,.411,-.903),ring(i,.411,-.903),0xffc284,lamp)
  }
  // Arching leaves fan out from the rootstock in the sheltered pots.
  for(let i=0;i<78;i++){
    const a=i*2.3999, r=.109+.255*Math.sin(i*1.2)**2
    const color=[0x384b22,0x556c2e,0x8c9e48,0x485c2d,0x6b842b][i%5]
    const crown=.45-.79*r+.051*Math.cos(i*3.18)
    const bend=.068*Math.sin(i*.917)
    const u0=.085*Math.cos(i*.2574), v0=.119*Math.sin(i*.2574)
    const blade=(t,side)=>{
      const lift=1.-Math.cos(t*1.57)
      const u=r*lift
      const s=bend*lift*t+side*(.012+.004*Math.sin(i))*(1.-t**2)
      const y=-.814 + crown*Math.sin(t*2.024) - r*t*t*.5 + s*.4*t
      return point(center+u0+Math.cos(a)*u-Math.sin(a)*s,y,
        2.15+v0+Math.sin(a)*u+Math.cos(a)*s)
    }
    for(let j=0;j<5;j++){
      const t=j*.2
      b.quad(blade(t,-1),blade(t,1),blade(t+.2,1),blade(t+.2,-1),color,leaf,.38+.141*j)
    }
  }
}

function trellis(b,point,at,place) {
  // Curled stainless ribs support transverse shade fins that spread and
  // flatten over the walking path. An open centre keeps the skyline visible.
  const ribs=[
    [2.23,-.792],[2.32,-.514],[2.39,-.201],[2.39,.059],[2.31,.261],
    [2.12,.394],[1.89,.463],[1.582,.498],[1.28,.484],[.97,.429],[.63,.315],
  ]
  const pos=(i,j,v=0)=>{
    const [z,y]=ribs[i]
    const lateral=j*(.114+.048*(i/10)**1.4)
    return point(at+lateral,y+v-.0036*j*j,z+.002*j*j)
  }
  for (let j=-6;j<=6;j++) {
    for(let i=0;i<ribs.length-1;i++){
      b.beam(pos(i,j),pos(i+1,j),.013,.054,i<4 ? 0x888785:0xc4c2b9,steel,false)
    }
  }
  for (let i=1;i<ribs.length;i++) for (let k=-3;k<3;k++) {
    b.beam(pos(i,2*k,.024),pos(i,2*k+2,.024),.024,.025,0x8d908c,steel,false)
    if (i>=5&&k%2===0) b.beam(pos(i,2*k,-.029),pos(i,2*k+2,-.029),.011,.012,0xffd89e,lamp,false)
  }
  for (const k of [-.416,.416]) planter(b,point,at+k)
  for(const j of [-2,2]) place(at+j*.165,1.44,.381,.106,.032,.069,0xffd8a1,true)
}

// Keep one clear lane between the rail and the inland row of cantilevered
// roofs. The surveyed parcel narrows to less than six metres in three bays.
export function avenue(fittings,box,point,length,heading,clear) {
  const b = fabrication()
  function place(u,v,y,w,h,d,color,lit=false) {
    box(...point(u,y,v),w,h,d,color,heading,0,lit)
  }
  place(length*.5,.132,-.956,length,.078,.138,0xada190)
  place(length*.5,.061,-.735,length,.023,.027,0xb39161)
  parapet(b,point,length)
  tidal(b,point,length)
  const n=Math.max(1,Math.round(length/5.62))
  for(let i=0;i<n;i++) {
    const u=(i+.49)*length/n
    const free=(x,v,r)=>clear(point(x,-1,v),r)
    if (i%2===0&&free(u,2.14,1.021)) {
      trellis(b,point,u,place)
    } else if (free(u,1.61,.55)) {
      seat(b,point,u,Math.min(3.88,length/n*.75))
      if (free(u+1.78,2.15,.44)) planter(b,point,u+1.78)
      const x=u+1.41
      if(free(x,1.89,.19)){
        b.tube(point(x,-.984,1.949),point(x,.134,1.949),.021,0x595f60,steel,7,.014)
        b.tube(point(x,.13,1.949),point(x,.189,1.627),.018,pewter,steel,7,.02)
        place(x,1.586,.199,.112,.027,.239,0x555854)
        place(x,1.586,.181,.081,.018,.21,0xffdba3,true)
        b.tube(point(x,-.984,1.949),point(x,-.829,1.949),.037,0x5d5f59,iron,8,.026)
      }
    }
  }
  fittings.mount('Tsim Sha Tsui • curving rail and trellis',b,74,true)
}
