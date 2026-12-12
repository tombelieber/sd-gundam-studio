import {Vector3,Box2,Box3,Matrix4} from 'three'

// Match the square study lens on demand. Iterate actual projected vertices once
// per tile change, never while the animation or orbit controls are running.
export function stillLens({joints,wings},camera){
 const pieces=[]
 for(const root of [joints.Backpack,...wings.map(w=>w.carrier)]){
    if(!root.visible)continue
    root.traverseVisible(o=>{
       if(!o.isMesh||!o.layers.isEnabled(0)||o.material.transparent)return
       if(!o.geometry.boundingBox)o.geometry.computeBoundingBox()
       pieces.push(o)
    })
 }
 if(!pieces.length)return null
 const direction=camera.getWorldDirection(new Vector3()).negate()
 const box=new Box3(),b=new Box3(),center=new Vector3()
 for(const o of pieces)box.union(b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld))
 box.getCenter(center)
 const view=new Matrix4().lookAt(direction,new Vector3(),camera.up).invert()
 view.multiply(new Matrix4().makeTranslation(-center.x,-center.y,-center.z))
 const m=new Matrix4(),tan=Math.tan(13*Math.PI/180)
 let radius=24
 for(const o of pieces){
   m.multiplyMatrices(view,o.matrixWorld)
   b.copy(o.geometry.boundingBox).applyMatrix4(m)
   const bound=Math.max(-b.min.x,b.max.x,-b.min.y,b.max.y)
   radius=Math.max(radius,bound/(tan*.91)+b.max.z)
 }
 radius=Math.min(radius,48)
 const screen=new Box2(),v=new Vector3(),offset=new Vector3()
 for(let i=0;i<3;i++){
    screen.makeEmpty()
    for(const o of pieces){
       const position=o.geometry.attributes.position
       m.multiplyMatrices(view,o.matrixWorld)
       for(let n=0;n<position.count;n++){
          v.fromBufferAttribute(position,n).applyMatrix4(m).sub(offset)
          v.multiplyScalar(radius/(radius-v.z))
          screen.expandByPoint(v)
       }
    }
    if(i<2){
       offset.x+=(screen.min.x+screen.max.x)*.5
       offset.y+=(screen.min.y+screen.max.y)*.5
    }
 }
 const span=2*Math.max(-screen.min.x,screen.max.x,-screen.min.y,screen.max.y)/.888
 return {target:offset.applyMatrix4(view.invert()),span,radius,direction}
}
