// The Central concourse keeps its surveyed roof line. The four clocks
// share a porcelain dial, surrounded by individual raised plaster rings.
const ivory=0xe7e0cf, ash=0xb2a994, warm=0xcdc6b5, bronze=0x564f41
const azimuth=-.394

function turret({site,stone}) {
  const face=i=>site(-110.71,101,azimuth+i*Math.PI*.5)
  const {at,part}=face(0)
  const cap=(y,width,height,tint)=>part(0,y,0,width,height,width,tint)
  cap(1.677,2.014,.164,ash)
  cap(1.778,1.932,.054,ivory)
  cap(1.821,1.834,.052,bronze)
  cap(2.418,1.638,1.153,ivory)
  cap(2.997,1.836,.083,warm)
  cap(3.048,1.927,.046,bronze)
  cap(3.116,1.984,.095,ivory)
  cap(3.166,2.031,.037,warm)
  for (let i=0;i<4;i++){
    const {at,part}=face(i)
    // Concentric mouldings cast a narrow shadow on the lens.
    const rr=[[.416,-.845],[.428,-.854],[.447,-.894],[.478,-.89],[.492,-.873],[.536,-.85],[.55,-.82]]
    const palette=[bronze,ash,ivory,ash,warm,ash]
    const ring=(j,k)=>at(Math.cos(j*Math.PI/18)*rr[k][0],2.383+Math.sin(j*Math.PI/18)*rr[k][0],rr[k][1])
    for(let j=0;j<36;j++) for(let k=0;k<palette.length;k++){
      stone.strip(ring(j,k),ring(j+1,k),ring(j+1,k+1),ring(j,k+1),.023,.019,palette[k])
    }
    part(0,2.383,-.841,.901,.901,.014,0xfff8f0,{gate:11})
    part(0,2.90,-.863,.097,.17,.126,warm)
    part(0,2.962,-.888,.135,.031,.141,ivory)
    for (let j=-3;j<=3;j++){
      const h=2.976-.014*(j%2)**2
      part(j*.242,h,-.91,.074,.131,.149,j%2 ? warm:ivory)
    }
    part(.754,2.417,-.754,.194,1.141,.194,warm)
    part(.765,1.908,-.765,.236,.127,.236,ash)
    part(.771,1.99,-.771,.224,.048,.224,ivory)
    part(.777,2.847,-.777,.211,.085,.211,ash)
    part(.782,2.913,-.782,.247,.074,.247,ivory)
    part(.782,3.187,-.782,.386,.101,.386,ivory)
    part(.795,3.241,-.795,.309,.048,.309,warm)
  }
  // Raised seams pick out the sweep of the copper dome.
  const bell=(i,j)=>{
    const u=i*Math.PI/8,v=j*Math.PI/12
    const r=.949*Math.cos(v)
    return at(Math.cos(u)*r,3.183+.462*Math.sin(v),Math.sin(u)*r)
  }
  for(let i=0;i<16;i++) for(let j=0;j<6;j++){
    const color=i%2?0xb8b5a6:0xcfccbf
    stone.strip(bell(i,j),bell(i+1,j),bell(i+1,j+1),bell(i,j+1),.23,.032,color)
  }
  cap(3.625,.32,.077,ash)
  cap(3.689,.214,.088,warm)
  cap(3.818,.066,.278,bronze)
  cap(3.881,.105,.067,ivory)
  cap(4.052,.025,.304,bronze)
  part(0,4.21,0,.055,.04,.055,0xf8cd7f,true)
}

// The original concourse footprint is stepped along the landward face.
// A broad glazed arch and two flanking porticoes enclose its main entrance.
function facade({site,stone}) {
  const {at,part}=site(-105.2,103.3,azimuth)
  const u=-6.7
  const lintel=(x,y,z,w,h,d,tint,lit=false)=>part(u+x,y,z,w,h,d,tint,lit)
  const width=6.83
  lintel(0,.776,1.893,width,1.786,.138,warm)
  lintel(0,.09,1.972,width+.072,.087,.13,ivory)
  lintel(0,-.078,1.922,width+.078,.104,.312,ash)
  lintel(0,1.683,1.893,width+.167,.093,.347,ash)
  lintel(0,1.764,1.872,width+.247,.078,.474,ivory)
  lintel(0,1.816,1.931,width+.271,.029,.427,bronze)
  for(let j=-12;j<=12;j++) lintel(j*.267,1.598,1.988,.056,.111,.127,ivory)
  function arch(center,width,sill,spring,rise) {
    const pos=(i,r,z)=>{
      const a=Math.PI*i/16
      return at(u+center+width*Math.cos(a)*r,spring+rise*Math.sin(a)*r,z)
    }
    const glass=0x40555b
    lintel(center,(sill+spring)*.5,1.985,width*2,spring-sill,.038,glass)
    lintel(center,sill,2.024,width*2+.132,.047,.138,ash)
    for(let i=0;i<16;i++){
      stone.strip(pos(i,1,2.007),pos(i+1,1,2.007),pos(i+1,.01,2.007),pos(i,.01,2.007),.038,.09,glass)
      stone.strip(pos(i,1,2.036),pos(i+1,1,2.036),pos(i+1,1.102,2.036),pos(i,1.102,2.036),.036,.071,ivory)
    }
    for (const side of [-1,1]){
      lintel(center+side*(width+.032),(sill+spring)*.5,2.008,.065,spring-sill,.078,ivory)
    }
    const bars=Math.ceil(width*3.8)
    for(let i=1-bars;i<bars;i++){
      const t=i/bars, high=spring+rise*Math.sqrt(1-t*t)
      lintel(center+t*width,(sill+high)*.5,2.019,.019,high-sill,.022,bronze)
    }
    for(let i=0;i<4;i++) lintel(center,spring-i*(spring-sill)/4,2.015,width*2,.02,.016,bronze)
  }
  arch(0,1.331,.203,.853,.371)
  lintel(0,1.46,1.986,1.718,.288,.045,0xffefe1,{gate:12})
  for(const sign of [-1,1]){
    const center=2.49*sign
    lintel(center,.876,1.95,1.779,1.524,.065,ivory)
    arch(center,.313,.202,1.132,.212)
    for(const i of [-1,1]){
      const x=center+.739*i
      lintel(x,.41,2.031,.226,2.812,.227,warm)
      lintel(x,-.906,2.027,.361,.149,.346,bronze)
      lintel(x,-.797,2.027,.314,.073,.294,ash)
      lintel(x,1.835,2.027,.344,.108,.331,ivory)
      lintel(x,1.982,2.03,.141,.242,.14,ash)
      lintel(x,2.117,2.03,.258,.044,.247,ivory)
    }
    for (let j=0;j<3;j++){
      lintel(center,.287+j*.479,2.004,1.491,.052,.05,warm)
    }
  }
}

export function quayClock(plan){
  turret(plan)
  facade(plan)
}
