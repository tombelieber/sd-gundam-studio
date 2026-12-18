import { buildings,structures } from './skyline-collision.mjs'
import { gridForId,gridOf } from './chunk-layout.mjs'

// Pick the actual structural column just inside a door. Testing the centre
// of a projecting sign would select an empty lane or the opposite building.
export function serviceCells() {
  const grids=new Map()
  for(const {site,start} of structures){
    if(site.lot)grids.set(site,gridOf(buildings[start]))
  }
  return function cell(site,x,z,nx,nz){
    const g=grids.get(site)
    if(!g)return 0
    for(const d of [.021,.12,.36]){
      const i=Math.max(0,Math.min(g.nx-1,Math.floor((x-nx*d-g.left)/g.cw)))
      const j=Math.max(0,Math.min(g.nz-1,Math.floor((z-nz*d-g.back)/g.cd)))
      const slot=i+j*g.nx
      if(g.columns?.[slot]!==0)return g.base+slot
    }
    return 0
  }
}

// Damage rows use copy-on-write in the simulation. Only a transition across
// a support cell's failure threshold changes lights or visible geometry.
export function outages(map) {
  const tenants=new Map()
  for(const s of map.stores){
    s.dark=false
    if(!s.support)continue
    let group=tenants.get(s.support)
    if(!group){
      group={hp:gridForId(s.support).hp,stores:[]}
      tenants.set(s.support,group)
    }
    group.stores.push(s)
  }
  let previous
  let dark=new Set()
  return function sync(rows) {
    if(previous===rows)return false
    previous=rows
    if(!rows?.length&&!dark.size)return false
    const next=new Set(),changes=[]
    function mark(group,value){
      for(const s of group.stores){
        s.dark=value
        changes.push(s)
      }
    }
    for(const [key,damage] of rows??[]){
      const group=tenants.get(key)
      if(!group||damage<group.hp)continue
      next.add(group)
      if(!dark.has(group))mark(group,true)
    }
    for(const group of dark)if(!next.has(group))mark(group,false)
    dark=next
    if(!changes.length)return false
    map.relight(changes)
    map.revision++
    return true
  }
}
