/*! Building data © The Government of the Hong Kong Special Administrative
 * Region, Lands Department and relevant organisations. Source: CSDI Portal.
 * https://portal.csdi.gov.hk/csdi-webpage/dataset/landsd_rcd_1637211194312_35158
 * https://portal.csdi.gov.hk/csdi-webpage/doc/TNC
 * Bearings derived from the minimum-area boxes of the surveyed footprints. */

// Measured rotation around +Y, in radians. The museum spans several lots
// so the bearing of the dome alone would be misleading for its wider podium.
const yaw = {
  ifc:-.528631, icc:-.741544, bank:-.276216, plaza:.078793, centre:-.584128,
  convention:.081295, clock:-.718307, hsbc:-.268515, k11:.079504, hopewell:-.45652,
}

export function orientation(site) {
  const angle = yaw[site.key] ?? 0
  return {cos:Math.cos(angle),sin:Math.sin(angle)}
}

// The game uses the same lot format for both ordinary and landmark buildings.
// Perimeter coordinates are offsets from the building centre in tenths of
// a unit, retaining the chamfers of the two large towers and the harbour hall.
export function landmarkLot(site) {
  const {cos,sin} = orientation(site)
  if (!sin) return null
  const {x,z,w,d,h,key} = site
  const cut = key==='icc' ? .12 : key==='ifc' ? .085 : key==='convention' ? .16 :
    key==='hopewell' ? .26 : 0
  const inner = .5-cut
  const corners = cut ? [
    [-inner,-.5],[inner,-.5],[.5,-inner],[.5,inner],
    [inner,.5],[-inner,.5],[-.5,inner],[-.5,-inner],
  ] : [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]]
  const lot = [x*10,z*10,(h+1)*10,0,0]
  for (const [u,v] of corners) {
    lot.push(10*(u*w*cos+v*d*sin),10*(v*d*cos-u*w*sin))
  }
  return {x,z,h,lot}
}
