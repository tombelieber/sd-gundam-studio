import * as T from 'three'

// studioPoint.xyz is the local, pre-skin position. Its w is 1 for Helmet,
// 2 for a detachable Plume and 0 elsewhere. studioFinish is UNORM8.
// Multiply x by 255 in the vertex shader. Helmet IDs are 2 gold/trim,
// 3 optic/core and 4 sensor. Plume IDs are 1 cobalt, 2 ultramarine,
// 3 glacier and 4 reflex. y is roughness and z is mirrored shell width.
export function rigPaint(head,position,rig,paint) {
  // Allocate the half-float backing store once for all LODs.
  const studioPoint=new T.Float16BufferAttribute(rig.length*4,4)
  const data=new Uint8Array(rig.length*3)
  const studioFinish=new T.BufferAttribute(data,3,true)
  const marks=head.shellPaint
  if(!marks)return {studioPoint,studioFinish}

  // New browsers can round to the nearest half directly in the backing store.
  const half=typeof Float16Array==='function'?new Float16Array(studioPoint.array.buffer):null
  const bind=head.poses.bind??head.poses.rest
  const v=new T.Vector3(),q=new T.Quaternion(),s=new T.Vector3()
  const transforms=[],sheets=[]
  for(const [id,[name,parent]] of head.links.entries()){
    const b=bind[id]
    const m=new T.Matrix4().compose(v.fromArray(b),q.fromArray(b,3).normalize(),s.fromArray(b,7))
    if(parent>=0)m.premultiply(transforms[parent])
    transforms.push(m)
    if(Object.hasOwn(marks,name)){
      const family=name==='Helmet'?1:2
      sheets[id]={family,inverse:m.clone().invert(),bytes:atob(marks[name]),cursor:0}
    }
  }
  for(let i=0;i<rig.length;i++){
    const sheet=sheets[rig[i]]
    if(!sheet)continue
    const j=i*3
    v.fromArray(position,j).multiplyScalar(1/1024).applyMatrix4(sheet.inverse)
    if(half){
      half[i*4]=v.x
      half[i*4+1]=v.y
      half[i*4+2]=v.z
      half[i*4+3]=sheet.family
    }else studioPoint.setXYZW(i,v.x,v.y,v.z,sheet.family)
    data[j]=sheet.bytes.charCodeAt(sheet.cursor++)
    data[j+1]=paint[i*6+4]
    if(sheet.family===2)data[j+2]=sheet.bytes.charCodeAt(sheet.cursor++)
  }
  for(const sheet of sheets)if(sheet&&sheet.cursor!==sheet.bytes.length)throw Error('Incomplete coating')
  return {studioPoint,studioFinish}
}
