// The five pier edges remain in the coastline for the deck, land queries
// and flight contacts. They stand over water rather than on a granite quay.
const pier = [[203.8,175.5],[202.4,161.6],[201.6,160.9],[197.4,161.3],[196.8,161.8],[198.3,176.1]]

export function wanChaiPierEdge({x,z,dx,dz,length}) {
  if(x<196.7||x>203.9||z<160.8||z>176.2)return false
  const i=pier.findIndex(([a,b])=>a===x && b===z)
  if(i<0||i===pier.length-1)return false
  const [a,b]=pier[i+1]
  return Math.hypot(x+dx*length-a,z+dz*length-b)<.001
}

// Edge of the ferry landing, traced on LandsD B362041605301063A1.
// The survey ends above game water. Extend the timber fenders down
// to low tide, with open gaps, a ring beam and recessed supports.
const landing = [
  [204.929,176.214],[203.954,175.589],[203.817,174.277],[202.868,165.175],
  [202.43,161.05],[202.03,160.725],[196.983,161.287],[196.646,161.662],
  [197.208,166.925],[198.07,175.127],[198.183,176.152],[197.383,177.014],
]
export function wanChaiFenders(stone,box) {
  for(let i=0;i<landing.length-1;i++) {
    const [x,z]=landing[i], [x1,z1]=landing[i+1]
    const length=Math.hypot(x1-x,z1-z), dx=(x1-x)/length, dz=(z1-z)/length
    const yaw=Math.atan2(-dz,dx)
    const fit=(u,inset,y,w,h,d,color,finish=3)=>box(x+u*dx+inset*dz,y,z+u*dz-inset*dx,w,h,d,color,yaw,0,false,finish)
    fit(length/2,.051,-1.016,length+.029,.123,.166,0x293238)
    fit(length/2,.157,-1.364,length+.037,.138,.136,0x353a39)
    // A flat rubbing face and two tapered returns. Tops meet the beam
    // and toes are below low tide, so neither needs closing triangles.
    function timber(u,width) {
      const shapes=[[u-width/2,-.058],[u+width/2,-.058],[u,.061]]
      const at=([v,t],y)=>[x+v*dx+t*dz,y,z+v*dz-t*dx]
      for(let k=0;k<3;k++){
        const a=shapes[k],b=shapes[(k+1)%3]
        stone.strip(at(a,-3.654),at(b,-3.654),at(b,-.968),at(a,-.968),
          .083,1.52,0x18282a,0x343942,3)
      }
    }
    const berth=i===2?6.315:i===8?1.792:Infinity
    // Tighter row at the bow. Flank fenders follow the one-metre rhythm.
    const count=Math.round(length/(i===5?.171:.22))
    for(let j=0;j<count;j++){
      const u=(j+.5)*length/count
      if(Math.abs(u-berth)<.552)continue
      timber(u,i===5?.081:.101)
    }
    if(Number.isFinite(berth)){
      for(const side of [-1,1])fit(berth+side*.596,.025,-1.2,.111,.45,.124,0xb98326,4)
      fit(berth,.039,-1.273,1.11,.126,.215,0x32393d)
    }
    if(length<2)continue
    const supports=Math.round(length/1.49)
    for(let j=0;j<supports;j++){
      const u=(j+.5)*length/supports
      if(Math.abs(u-berth)<.734)continue
      fit(u,.592,-2.32,.243,2.7,.286,0x505857,0)
    }
  }
}
