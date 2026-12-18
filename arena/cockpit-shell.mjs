import { casting } from './cockpit-frame.mjs'

// Matte gasket, midnight enamel, pale enamel, steel, polished edge, laminate,
// brass, optical blue, amber, black recess, pewter, red key, ivory key and LCD.
const seal=0,navy=1,pale=2,steel=3,bright=4,carbon=5,gold=6
const cyan=7,amber=8,black=9,tin=10,ruby=11,ivory=12,lcd=13
const cx=836

function socket(b,x,y,z,r=2.4) {
  b.cylinder(black,[x,y,z-.42],[x,y,z+.19],r*1.34,r*1.12,10)
  b.cylinder(steel,[x,y,z+.2],[x,y,z+.78],r,r*.78,10)
  b.cylinder(black,[x,y,z+.72],[x,y,z+.93],r*.49,r*.49,6)
}

// The forward display and the peripheral display meet at a narrow angled
// joint. No glass canopy or thick load-bearing pillars cross the sightline.
export function pillar() {
  const b=casting()
  b.plate(seal,[[-147,-91],[8,28],[3,415],[5,790],[105,867],[-124,918]],-8,1,1.2)
  b.plate(navy,[[-145,-24],[140,-125],[77,1],[3,73],[-123,138]],0,19,5)
  b.plate(tin,[[-15,12],[123,-73],[89,-79],[-72,-17]],18,21,1)
  b.plate(steel,[[-29,69],[75,-33],[92,-30],[-16,76]],20,23,1)
  b.plate(black,[[18,26],[49,-4],[55,0],[23,31]],23,25,.6)
  b.plate(amber,[[22,24],[46,1],[49,3],[25,26]],24,26,.5)
  b.plate(black,[[-113,278],[-4,194],[2,465],[-94,610]],-5,4,1.2)
  b.plate(navy,[[-43,516],[13,736],[84,819],[144,909],[-67,1005]],-6,13,3)
  b.plate(tin,[[-37,659],[35,794],[192,843],[136,985],[-43,982]],6,28,4)
  b.plate(black,[[-26,699],[39,813],[189,848],[179,950],[-45,961]],21,36,3)
  b.plate(carbon,[[-95,887],[144,818],[267,836],[267,1061],[-63,1037]],17,52,6)
  b.plate(navy,[[-71,885],[132,811],[237,828],[213,989],[-89,1017]],31,65,5)
  b.plate(steel,[[16,856],[126,817],[173,826],[166,830],[133,826],[24,864]],64,68,1.2)
  for(let i=0;i<7;i++){
    const x=51+i*14, y=866-i*5
    b.rect(black,x,y,8,26,64,6,1)
    b.rect(cyan,x+2,y+1,4,19,69,2,.6)
  }
  return b.geometry()
}

export function sill(){
  const b=casting()
  // Continue the split waist rails around ultrawide cameras.
  for(const side of [-1,1]){
    const a=Math.min(cx,cx+side*2480)
    b.rect(black,a,900,2480,308,-48,24,2)
    b.rect(navy,a,865,2480,188,-32,33,4)
    b.rect(steel,a,868,2480,7,-6,9,1.6)
    b.rect(tin,a,877,2480,4,-9,13,.5)
  }
  return b.geometry()
}

function wing(b,side){
  const x=(d,w=0)=>cx+(side>0?d:-d-w)
  const rect=(id,d,y,w,...args)=>b.rect(id,x(d,w),y,w,...args)
  const plate=(id,points,...args)=>b.plate(id,points.map(([d,y])=>[x(d),y]),...args)
  // The return on the outboard panel turns the gauge and keys toward the pilot.
  plate(black,[[80,826],[286,802],[375,857],[471,875],[467,960],[75,1047]],-36,-8,4.5)
  plate(navy,[[235,807],[309,801],[341,813],[386,843],[560,880],[563,1018],[244,998]],-19,14,5)
  plate(tin,[[332,818],[384,840],[560,872],[560,881],[375,848]],13,16,1.2)
  plate(carbon,[[325,858],[381,850],[564,887],[569,977],[302,988]],7,27,4)
  for(let i=0;i<5;i++){
    const d=384+i*22, y=868+i*4
    rect(seal,d,y,13,83,25,5,1.4)
    rect(steel,d+2,y+1,7,79,29,3,1)
  }
  b.fold(x(100),849,0,.24,-side*.135,()=>{
    plate(navy,[[66,862],[90,789],[216,789],[242,806],[240,923],[197,975],[72,995]],-38,-6,4.4)
    plate(tin,[[89,791],[216,791],[240,806],[234,809],[213,795],[92,795]],-8,1,1.5)
    rect(steel,96,801,136,108,-11,13,2)
    rect(black,98,805,132,102,1,5,1)
    rect(seal,100,816,128,88,5,3,1)
    // LCD behind the raised rails, machined in a single folded workpiece.
    rect(lcd,107,821,114,76,7.6,.85,.28)
    for(const y of [817,898]){
      rect(steel,130,y-1,68,6,8,3,.85)
      rect(amber,140,y,48,3,10,2,.5)
    }
    rect(carbon,102,799,124,17,0,9,2.5)
    rect(black,112,803,104,9,8.4,2,1)
    rect(cyan,116,805,35,5,10,2,.65)
    rect(ruby,157,805,14,5,10,2,.65)
    rect(cyan,177,805,35,5,10,2,.65)
    for(const y of [822,894]){
      socket(b,x(103),y,8,1.7)
      socket(b,x(225),y,8,1.7)
    }
    rect(steel,231,830,6,51,-5,11,1.1)
  })
  b.fold(x(219),862,9,.33,-side*.195,()=>{
    plate(navy,[[231,816],[245,803],[306,799],[335,821],[333,933],[241,944]],-31,4,3.6)
    plate(tin,[[237,817],[248,806],[302,802],[328,821],[329,895],[241,905]],2,8,1.6)
    rect(black,244,823,79,69,7,4,1.2)
    rect(lcd,248,826,71,62,10.7,1,.3)
    for(const d of [248,311])socket(b,x(d),817,8,1.9)
    rect(steel,251,893,59,5,2,7,1)
  })
  // Plungers, rocker guards and knurled volume trim sit on the inclined shelf.
  b.fold(x(110),901,18,.72,-side*.135,()=>{
    rect(navy,94,898,218,103,-18,29,4)
    rect(black,106,906,125,32,8,7,1.7)
    const colors=side>0?[ivory,ivory,steel,ruby]:[steel,ivory,black,amber]
    for(let i=0;i<4;i++){
      const d=113+29*i
      rect(seal,d,908,25,27,14,3,1.5)
      rect(colors[i],d+1,910,23,23,15,9,1.65)
      if(i===0||i===3)rect(tin,d+6,920,13,2,23,2,.35)
    }
    for(const d of [251,284]){
      const knob=(id,z0,z1,r0,r1,n=14)=>b.cylinder(id,[x(d),920,z0],[x(d),920,z1],r0,r1,n)
      knob(black,10,16,14,14)
      knob(gold,15,26,11,10.5,22)
      knob(steel,26,28,10.5,8.8)
      knob(black,28,28.5,7.7,7.7)
      rect(ivory,d-1,912,2,6,28,1.4,.35)
    }
  })
}

export function consoleShell(){
  const b=casting()
  b.rect(black,507,841,658,194,-55,24,4)
  b.rect(navy,711,839,250,595,-51,32,4.3)
  for(const side of [-1,1])wing(b,side)
  return b.geometry()
}
