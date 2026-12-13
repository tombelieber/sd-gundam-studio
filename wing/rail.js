import {Quaternion,Vector3} from 'three'
import {ramp,clamp} from './score'
import fan from '../fans.json'

// Each leaf has local +Y along the centre of the attached part. The initial
// separation, hover and first free length share exactly that axis and attitude.
// Independent curl only starts beyond one entire shell length. Reverse for dock.
export function rail(i,side,gate){
 const delay=i*.033+(side>0?0:.016)
 const release=ramp(gate,delay,.922+delay*.45)
 const u=clamp((gate-1-delay)/(.985-delay))
 const run=(13.56+1.15*(i%2))*u*(.52+.48*u)
 const advance=.794*release+run
 const clear=fan.length[i]-fan.socket+.11
 const r=Math.max(0,advance-clear)
 const k=side*(i%2===0?1:-1)
 // Limit converging curl to leave a gap between neighbouring exits.
 const curl=.019
 const x=k*curl*r*r,z=-.085*r*r
 const attitude=new Quaternion().setFromUnitVectors(new Vector3(0,1,0),
   new Vector3(2*curl*k*r,1,-.17*r).normalize())
 return {advance,release,u,clear,attitude,offset:new Vector3(x,fan.socket+advance,z)}
}
