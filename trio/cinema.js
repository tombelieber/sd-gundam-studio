import {Vector3} from 'three'
import shots from './cinema.json' with {type:'json'}

const rad=Math.PI/180

// Rows hold a cut time in seconds, world focus XYZ, radius, yaw and elevation,
// angular travel (degrees), final distance ratio, minimum aspect and overrides.
// The aspect is measured over the whole shot, including deployed wings, blade
// tips and thrust. A close-up uses its subject instead of the entire assembly.
// Keeping it fixed within a cut avoids zoom pulses when effects switch off.
export function cinema(unit,camera,controls,r){
  const clips=shots[unit],tracked=new Vector3()
  return function update(clip,t,rect){
    const cuts=clips?.[clip?.id]
    if(!Array.isArray(cuts)||!Number.isFinite(t)||!Number.isFinite(clip.duration))return false
    if(clip.duration<=cuts[cuts.length-1][0])return false
    // Absolute lookup also handles stepping backward across a cut and looping.
    let i=cuts.length-1
    while(i>0&&t+1e-8<cuts[i][0])i--
    const [start,x,y,z,radius,yaw,pitch,pan,tilt,scale,aspect,extra]=cuts[i]
    const end=cuts[i+1]?.[0]??clip.duration
    const k=Math.max(0,Math.min(1,(t-start)/(end-start)))
    const joint=extra?.follow&&r.n[extra.follow]
    if(extra?.follow&&!joint)return false
    const focus=controls.target.set(x,y,z)
    if(joint){
      tracked.setFromMatrixPosition(joint.matrixWorld)
      tracked.y+=extra.lift??0
      focus.lerp(tracked,extra.weight)
    }
    camera.position.setFromSphericalCoords(
      radius*(1+(scale-1)*k),Math.PI/2-(pitch+tilt*k)*rad,(yaw+pan*k)*rad
    ).add(focus)
    camera.lookAt(focus)

    // Leave the orbital camera's FOV and depth range intact. Insets are
    // fractions of the full viewport. Rebuild from scratch on every seek.
    const left=rect?.l??0,right=rect?.r??0,top=rect?.t??0,bottom=rect?.b??0
    const width=camera.aspect
    // Preserve the original edge crop in full screen. With a toolbar or
    // timeline, allow the full swept height of the widest banks and jets.
    const clearance=(top||bottom)?(extra?.clearance??1):1
    const height=(1-top-bottom)*clearance
    const fit=Math.max(.01,Math.min(height,width*(1-left-right)/aspect))
    const lens=extra?.fov?Math.tan(camera.fov*rad/2)/Math.tan(extra.fov*rad/2):1
    camera.zoom=fit*lens
    camera.setViewOffset(width,1,(right-left)*width/2,(bottom-top)/2,width,1)
    return true
  }
}
