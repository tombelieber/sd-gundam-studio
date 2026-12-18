import { Matrix4, Quaternion, Vector3, MathUtils } from 'three'
import { worldAim } from './aim-swing.mjs'

// Forearms are drawn on a separate depth layer at the camera. Keep the
// authored palm, recoil translation, roll and slide. Re-aim the grip using
// the *same* socket and camera-space mapping that will draw its barrel.
export function viewAim(){
  const q=new Quaternion(),identity=new Quaternion()
  const relative=new Matrix4()
  const tip=new Vector3(),axis=new Vector3(),target=new Vector3(),ahead=new Vector3(0,0,-38)
  const solve=worldAim()

  return function aim(frame,pilot,camera,contacts,side,rail,offset=0){
    const {gear,cue}=pilot.mesh.userData
    if(gear.draw<.74||!pilot.byName['ZGMF-X20A'])return
    const linked=!rail&&gear.id==='linked'
    const hand=linked?'R':side
    const base=pilot.byName[(rail?(pilot.byName['Sash.'+hand]?'Sash.':'Offset.'):'Set.')+hand]
    const muzzle=pilot.anchors[(rail?'rail':'gun')+hand]
    if(!base||!muzzle||base.scale.x<.01)return
    const which=(rail?2:0)+(hand==='L'?1:0)
    const fired=cue&&(cue.weapon===4||rail&&cue.weapon===7||!rail&&(
      linked||hand===(cue.key==='rifleL'||cue.weapon===10?'L':'R')))
    const contact=fired&&contacts?.length?contacts[which%contacts.length]:null
    target.copy(ahead)
    if(contact){
      target.copy(contact).applyMatrix4(camera.matrixWorldInverse)
      target.lerp(ahead,1-cue.weight)
    }
    relative.copy(base.matrixWorld).invert().multiply(muzzle.matrixWorld)
    tip.setFromMatrixPosition(relative)
    if(rail)tip.multiply(base.scale)
    tip.y+=offset
    tip.multiply(frame.scale).applyQuaternion(frame.quaternion).add(frame.position)
    axis.set(0,rail?-1:1,0).transformDirection(relative).applyQuaternion(frame.quaternion)
    if(!solve(q,frame.position,tip,axis,target))return
    // Taper into the draw while keeping the release fully registered.
    const weight=MathUtils.smoothstep(gear.draw,.74,1)
    frame.quaternion.premultiply(q.slerp(identity,1-weight))
  }
}
