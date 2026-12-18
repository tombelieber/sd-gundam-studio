import {mount} from './neon-trade.mjs'
import {serviceCells} from './neon-outages.mjs'
import {sites} from './skyline-sites.mjs'
import {roadLines} from './roads-data.mjs'
import {terrainHeight} from './terrain-height.mjs'

// Curated shopping streets, in the same survey coordinates as the city.
// These windows limit the theatrically dense older signs to commercial areas.
export function precinct(x,z) {
  if(z< -89 && z> -438) {
    if(Math.abs(x-126-z*.067)<12) return 1 // Nathan Road
    if(z< -118 && z> -221 && x>96 && x<172) return 1 // Tsim Sha Tsui
    if(z< -267 && x>55 && x<131) return 2 // Jordan & Temple Street
  }
  if(z>207 && z<333 && x>27 && x<374) {
    const mid=x>170 ? 284-.285*(x-170) : 282
    if(z>mid-21 && z<mid+28) return 3 // Wan Chai & Causeway Bay
    if(x>65 && x<199 && z>292) return 3 // Johnston Road
  }
  if(z>55 && z<225 && x< -175 && x> -381) {
    const h=x< -278?114+.44*(x+278):114+.83*(x+278)
    if(z>h-19 && z<h+32) return 4 // Sheung Wan & Central
  }
  return 0
}

function seed(i,j,k) {
  let h=Math.imul(19260817,i+13)^Math.imul(73856093,j+27)^Math.imul(19349663,k+7)
  h=Math.imul(h^(h>>>16),0x7feb352d)
  h=Math.imul(h^(h>>>15),0x846ca68b)
  return ((h^(h>>>16))>>>0)/4294967296
}

const cell=v=>Math.floor(v/8)
const key=(x,z)=>cell(x)+256*cell(z)
function fill(grid,x0,z0,x1,z1,item) {
  for(let i=cell(x0);i<=cell(x1);i++) for(let j=cell(z0);j<=cell(z1);j++){
    const id=i+256*j
    let entries=grid.get(id)
    if(!entries)grid.set(id,entries=[])
    entries.push(item)
  }
}

function frontageIndex() {
  const roads=new Map(), lots=new Map()
  for(const {points,width,elevated} of roadLines){
    if(elevated)continue
    for(let j=1;j<points.length;j++){
      const [x,z]=points[j-1],[ex,ez]=points[j]
      const dx=ex-x,dz=ez-z,l=Math.hypot(dx,dz)
      if(l<.01)continue
      fill(roads,Math.min(x,ex)-6,Math.min(z,ez)-6,Math.max(x,ex)+6,Math.max(z,ez)+6,
        {x,z,l,dx:dx/l,dz:dz/l,r:width/2})
    }
  }
  for(const {lot,x,z} of sites){
    let l=Infinity,r=-Infinity,t=Infinity,b=-Infinity
    for(let i=5;i<lot.length;i+=2){
      l=Math.min(l,lot[i]);r=Math.max(r,lot[i])
      t=Math.min(t,lot[i+1]);b=Math.max(b,lot[i+1])
    }
    fill(lots,x+l/10,z+t/10,x+r/10,z+b/10,lot)
  }
  // Reject enclosed courtyards and faces hidden inside a neighbouring
  // podium. An overhanging sign should never point into another building.
  function occupied(x,z) {
    const bin=lots.get(key(x,z))
    if(!bin)return false
    for(const lot of bin){
      const u=x*10-lot[0],v=z*10-lot[1]
      let inside=false
      for(let i=5,j=lot.length-2;i<lot.length;j=i,i+=2){
        const a=lot[i+1],b=lot[j+1]
        if((a>v)!==(b>v) && u<lot[i]+(lot[j]-lot[i])*(v-a)/(b-a))inside=!inside
      }
      if(inside)return true
    }
    return false
  }
  return function frontage(x,z,nx,nz,w) {
    const bin=roads.get(key(x,z))
    if(!bin)return null
    let near=Infinity,clear
    for(const road of bin){
      const u=x-road.x,v=z-road.z
      const t=Math.max(0,Math.min(road.l,u*road.dx+v*road.dz))
      const dx=t*road.dx-u,dz=t*road.dz-v
      const depth=dx*nx+dz*nz
      if(depth<.54 || depth>5.6 || Math.abs(dx*nz-dz*nx)>depth*.68)continue
      if(Math.abs(nx*road.dx+nz*road.dz)>.63)continue
      const d=depth-road.r
      if(d<near){
        near=d
        clear=depth
      }
    }
    if(!clear || near<.17 || near>3.38)return null
    const reach=Math.min(1.68,clear-.17)
    for(const t of [.12,reach*.57,reach]){
      if(occupied(x+nx*t,z+nz*t))return null
    }
    for(const s of [-.41,.41]){
      if(occupied(x+nx*.12+nz*w*s,z+nz*.12-nx*w*s))return null
    }
    return {near,reach}
  }
}

// Position and width come from actual building edges. Tenancy, finish,
// business names and the historic projecting signs are artistic inventions.
export function shopfronts() {
  const face=frontageIndex(),support=serviceCells()
  const stores=[]
  for(const site of sites){
    const {lot,x,z,h}=site
    if(lot[4]<0 || !precinct(x,z))continue
    for(let i=5,j=lot.length-2;i<lot.length;j=i,i+=2){
      const ax=x+lot[j]/10,az=z+lot[j+1]/10
      const dx=(lot[i]-lot[j])/10,dz=(lot[i+1]-lot[j+1])/10
      const l=Math.hypot(dx,dz)
      if(l<.9)continue
      const nx=dz/l,nz=-dx/l
      const count=Math.max(1,Math.round(l/(1.38+.99*seed(lot[0],lot[1],i))))
      const w=l/count
      for(let part=0;part<count;part++){
        const px=ax+dx*(part+.5)/count,pz=az+dz*(part+.5)/count
        const district=precinct(px,pz)
        if(!district)continue
        const room=face(px,pz,nx,nz,w)
        if(!room)continue
        const base=terrainHeight(px,pz)
        if(h-base<1.25)continue
        const a=seed(lot[0],lot[1],i*17+part)
        const b=seed(lot[1],lot[0],i*13+part)
        const c=seed(lot[1]+77,lot[0]-39,i*23+part)
        const style=Math.floor(a*24)
        const projecting=h-base>2.45 && room.reach>.59 && b<(district===4?.38:.6)
        const depth=Math.min(.18+(.2+.13*b)*a,room.near*.61)
        const reach=Math.min(.79+b*1.04+.31*c,room.reach)
        stores.push({x:px,y:base,z:pz,nx,nz,support:support(site,px,pz,nx,nz),w:w-.011,depth,district,style,seed:c,clearance:room.near,
          reach,lift:0,height:0,projecting,ceiling:h-base})
      }
    }
  }
  return leases(stores)
}

// A podium, its tower and a subdivision can share the same edge in the
// survey. Use a single run of tenancies along each occupied frontage.
function leases(candidates) {
  const letByBlock=new Map(), result=[]
  candidates.sort((a,b)=>b.w-a.w)
  for(const store of candidates) {
    const {x,z,nx,nz,w}=store
    const neighbours=letByBlock.get(key(x,z))||[]
    let used=0,overlap=false
    for(const other of neighbours){
      const dx=other.x-x,dz=other.z-z
      const d=nx*dx+nz*dz,u=Math.abs(nz*dx-nx*dz)
      if(Math.abs(d)<.28 && u<(w+other.w)*.47 && nx*other.nx+nz*other.nz>.9){
        overlap=true
        break
      }
      if(Math.abs(dx)<6 && Math.abs(dz)<6)used|=1<<other.style
    }
    if(overlap)continue
    for(let i=0;i<24 && (used&(1<<store.style));i++)store.style=(store.style+7)%24
    mount(store,store.ceiling)
    fill(letByBlock,x-6,z-6,x+6,z+6,store)
    result.push(store)
  }
  return result
}
