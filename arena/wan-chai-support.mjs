import { chunkById, gridForId } from './chunk-layout.mjs'
import { outlines } from './skyline-data.mjs'

// Each range belongs to the same survey object as its supporting lot.
// Contacts are append-only on the wire. Never transfer damage to an
// adjacent tower, even where its outer wall intersects the podium.
const harbour = [30340,30343]
const panels = new Map([
  [outlines[1226],[30301,30311]], // Ferry canopy
  [outlines[4159],[30321,30323]], // Causeway landing
  [outlines[4158],[30324,30334]], // Sun Hung Kai roof pavilion
  [outlines[1177],harbour]  // Harbour Centre podium
])
const crown = [30311,30311]

export const TOWER_COLUMN_COUNT = 12

// These four measured infill panels sit between occupied towers. Applying
// the mast overhang would cut a second hole up through the adjacent storey.
export function enclosedPanel(id) {
  return id>=harbour[0] && id<=harbour[1]
}
export function isTowerCascadeIsolated(id) {
  return enclosedPanel(id)
}
export function hasMeasuredPanels(lot) {
  return panels.has(lot)
}

const overlap = (x,w,u,d)=>Math.max(0,Math.min(x+w/2,u+d/2)-Math.max(x-w/2,u-d/2))
function bearing(a,b) {
  return overlap(a.x,a.w,b.x,b.w)*overlap(a.z,a.d,b.z,b.d)
}

// Apply the storey's two-thirds failure rule to the supported area.
// A hit on the roof alone never travels down through the deck.
export function dropPanels(g,id,support,write) {
  const range=id===30310 ? crown : panels.get(g.site.lot)
  if(!range) return
  const lost=chunkById(id)
  for(let i=range[0];i<=range[1];i++) {
    const roof=chunkById(i)
    if(!bearing(lost,roof)) continue
    let total=0, remaining=0
    for(let j=g.base;j<g.end;j++) {
      const bay=chunkById(j)
      if(!bay) continue
      const area=bearing(bay,roof)
      total+=area
      if(area) remaining+=area*support(bay,roof)
    }
    if(remaining*3<=total) write(i,roof.hp,gridForId(i))
  }
}
