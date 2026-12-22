import {Vector3} from 'three'
import {ramp} from '../wing/score.js'

const axis=new Vector3()

// The exported origin is above the spherical seat. Rotate about its actual
// centre or the inner bell will sweep through the edge of the atlas.
export function seatJusticeHead(r,lift=0,amount=1){
 axis.set(0,.635,0).applyQuaternion(r.n.Head.quaternion)
 r.move('Head',amount*axis.x,amount*(axis.y-.635+lift),amount*axis.z)
}

// The fixed collars have different ranges. Let the torso carry the rest
// of the incline instead of pitching the nape through the rear equipment.
export function flightGaze(r,dy,ij,incline,yaw,roll){
 const limit=dy?.133:ij?.103:.377
 const nod=limit*Math.tanh(incline/limit)
 const pitch=-.014+nod
 if(dy){
  const cant=.47*roll
  r.rot('Head',pitch,.79*yaw,cant)
  // Keep the lower saddle over the .124 radius ball during extension.
  const lift=ramp(-pitch,.032,.141)
  r.move('Head',0,.092*lift+.016*Math.abs(cant),.011*lift)
 }else if(ij){
  const cant=.27*roll
  r.rot('Head',pitch,.62*yaw,cant)
  seatJusticeHead(r,.062*ramp(-pitch,.028,.115)+.022*ramp(Math.abs(cant),0,.043))
 }else{
  r.rot('Head',pitch,.79*yaw,.68*roll)
 }
}
