// Concourse, Gloucester Road filter lanes, Wan Chai helipad and crossover
// gardens traced against TDOP 2025 (HKSAR Government, Lands Department).
// Markings, coping and revetment stay at or below the existing paved grade.
export function wanChai({ landscape,area,site,bed,stone }) {
  landscape([105.57,165.72,107.83,162.81,111.46,160.01,110.14,163.58,107.14,166.13])
  landscape([115.04,145.14,119.74,140.57,122,139.49,119.42,142.02,116.39,145.63])
  landscape([123.17,139.39,127.38,137.64,130.32,136.96,128.85,138.28,123.82,140.44])
  landscape([113.24,157.27,115.63,150.3,116.96,149.83,114.08,157.19])
  // The public planter itinerary follows the Expo Promenade arc.
  for(const b of [[115.23,145.36,119.8,141.12],[122.88,139.71,129.26,137.39],
    [134.1,137.02,140.2,137.94],[141,138.63,145.89,140.44],[149.22,140.7,155.14,140.74],
    [113.04,158.37,115.23,151.48],[94.44,181.45,99.69,176.69]]) {
    bed(...b,1.9,1.21,true)
    bed(...b,3.8,2.06)
  }
  // These strips are on grade, below the lanes and tram lines.
  for(const front of [
    [273.62,196.98,277.47,196.38,283.15,196.32,287.55,196.09,277.9,200.55,275.81,199.81],
    [285.27,202.91,290.08,199.44,294.91,198.05,297.04,198.25,301.47,199.89,299.37,203.5,291.83,202.98],
    [300.89,191.44,303.45,189.73,306.59,188.76,310.55,190.28,312.02,194.4,306.79,192.41],
    [289.03,205.94,304.18,201.59,300.36,207.82,295.27,210.92,291.67,211.15],
    [282.63,211.52,284.05,207.74,287.95,206.91,290.11,210.56,291.67,214.64,286.21,213.4],
    [316.78,184.58,318.84,180.07,321.45,178.31,317.93,186.58,320.18,190.97,317.02,189.07],
    [249.34,179.32,254.84,179.43,260.21,178.47,257.05,180.35,251.66,181.01],
  ]) landscape(front)
  for(const b of [[277,197.26,281.97,197.24],[286.97,202.38,298.32,201.22],
    [288.88,211,301.78,203.11],[296.55,203.74,292.43,205.13],[300.89,191.49,308.84,191.57],
    [305.32,190.63,310.12,191.43],
    [286.11,212.2,292.11,213.01],[316.91,186.76,319.99,183.01]]) {
    bed(...b,1.67,1.56,true)
    bed(...b,3.47,2.72)
  }
  // Pier landing pavement. Leave the running lanes to roads-surface.
  area([260.04,177.39,293.96,149.22,295.58,148.91,297.48,149.46,
    298.33,151.85,297.56,153.14,276.19,171.28,274.3,173.68,269.22,175.97],0x9b9285,-.989)
  // A staggered service strip and utility bays run parallel to the pier.
  // Pigments stay below the public path and the y=-.952 carriageway.
  const apron=site(277.7,167.42,.694)
  for(const v of [-1.61,-.7,.71,1.64]){
    apron.tile(1.67,v,35.3,.048,-.978,0xadad9a)
  }
  for(let i=0;i<8;i++){
    apron.tile(1.58+i*2.28,1.16,.031,.87,-.979,0xc8b680)
    apron.tile(1.81+i*2.28,1.55,.35,.048,-.978,0xc8b680)
  }
  for(const sign of [-1,1]){
    apron.tile(2.35,sign*2.12,34.3,.18,-.976,0x464d47)
    apron.tile(2.35,sign*2.27,34.3,.105,-.973,0xbdb7a2)
  }
  const pad=site(160.53,131.81,.263)
  function roundel(v,r) {
    const at=(i,s,y)=>pad.at(Math.cos(i*Math.PI/16)*s,y,v+Math.sin(i*Math.PI/16)*s)
    for(let i=0;i<32;i++) {
      stone.gable(pad.at(0,-.966,v),at(i,r,-.966),at(i+1,r,-.966),0x686865)
      stone.strip(at(i,r,-.96),at(i+1,r,-.96),at(i+1,r*.931,-.96),at(i,r*.931,-.96),.15,.1,0xf3ebd6)
    }
    for(const sign of [-1,1])pad.tile(sign*r*.203,v,r*.109,r*.67,-.959,0xefebde)
    pad.tile(0,v,r*.31,r*.117,-.959,0xefebde)
  }
  roundel(0,2.49)
  roundel(7.16,1.51)
}

export function promenade(stone,box,edge,point,heading) {
  const { length }=edge
  const a=Math.min(.07,length*.06)
  // Overhanging granite nosing, chamfer, dark groove and splash band.
  for(const [lo,d0,hi,d1,paint,tint] of [
    [-1.25,-.009,-1.17,-.009,0x46535a,0x202d30],
    [-1.17,-.009,-1.139,-.059,0x373832,0x716f63],
    [-1.139,-.059,-1.011,-.059,0x87897e,0xb6b5a6],
    [-1.011,-.059,-.971,-.006,0xb6b5a6,0xdbd4be],
    [-.971,-.006,-.971,.142,0xe3dccb,0xbcb8a8],
  ]) {
    stone.strip(point(a,lo,d0),point(length-a,lo,d0),point(length-a,hi,d1),point(a,hi,d1),
      length/3.7,(hi-lo)/2,paint,tint,3)
  }
  if(length<9.5)return
  // Recessed rescue ladder and its two rubber wear pads on long bays.
  const u=length*.34
  for(const sign of [-1,1]){
    box(...point(u+.115*sign,-1.925,-.072),.026,1.71,.089,0xc69136,heading,0,false,4)
    box(...point(u+.206*sign,-2.04,-.031),.128,1.5,.089,0x292d2c,heading,0,false,3)
  }
  for(let n=0;n<8;n++)box(...point(u,-1.175-n*.17,-.101),.223,.029,.029,0xe8b246,heading,0,false,4)
}
