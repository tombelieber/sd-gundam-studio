export function build(b) {
  // Short unpowered skiff, a plank seat and a pair of oars laid inside.
  const stations=[[-1.77,.48,.38],[-.9,.68,.32],[.68,.67,.33],[1.49,.39,.4],[1.82,.035,.49]]
  for(const s of [-1,1]){
    for(let i=1;i<stations.length;i++){
      const [z,x,y]=stations[i-1], [v,w,h]=stations[i]
      const a=[s*x,y,z],d=[s*w,h,v]
      b.quad(a,d,[s*w*.63,-.16,v],[s*x*.63,-.16,z],0xad352e)
      b.quad([s*x*.63,.06,z],[s*w*.63,.06,v],[0,.06,v],[0,.06,z],0xbc9364)
      b.beam(a,d,.047,0xe9d5b2)
    }
    b.beam([s*.22,.32,-1.36],[s*.34,.34,.99],.041,0xd6bc8d)
  }
  b.box(0,.12,-1.77,.91,.51,.09,0x714d37)
  for(const z of [-.92,.59])b.box(0,.28,z,1.26,.07,.27,0xdbc491)
}
