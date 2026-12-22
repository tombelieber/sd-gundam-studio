import {Box3,DynamicDrawUsage,Sphere,Vector3} from 'three'

// Separate a selected assembly in its bind frame. Each rigid translation
// stays local to the authored pivot as the pose changes. Nothing is baked
// into the original vertices, normals or enamel attributes.
export function explodedView(batches){
  const active=[],bounds=new Box3(),box=new Box3()
  let count=0
  for(const batch of batches)if(batch.mesh.visible){
    active.push(batch)
    count+=batch.view.rows.length
    bounds.union(box.copy(batch.view.box).applyMatrix4(batch.bind))
  }
  if(count<2)return ()=>{}

  const center=bounds.getCenter(new Vector3())
  for(const batch of active){
    const {view,bind,mesh}=batch,g=mesh.geometry
    const origin=center.clone().applyMatrix4(bind.clone().invert())
    const pivot=view.box.getCenter(new Vector3())
    const stacks=new Map(),centers=new Box3()
    for(const row of view.rows){
      const point=row.box.getCenter(new Vector3())
      centers.expandByPoint(point)
      row.delta=point.clone().sub(origin).multiplyScalar(.72).addScaledVector(point.clone().sub(pivot),.45)
      const key=[point.x,point.y,point.z].map(v=>Math.round(v*1e5)).join('/')
      if(!stacks.has(key))stacks.set(key,[])
      stacks.get(key).push(row)
    }
    // A stack of nested covers has very little centre travel. Pull those
    // apart along the shallow dimension, preserving the original depth order.
    const extent=view.box.getSize(new Vector3()).length()
    if(view.rows.length>1&&centers.getSize(new Vector3()).length()<extent*.1){
      stacks.clear()
      stacks.set('',view.rows.slice())
    }
    for(const stack of stacks.values())if(stack.length>1){
      box.makeEmpty()
      for(const row of stack)box.union(row.box)
      const size=box.getSize(new Vector3())
      const axis=size.z<=Math.min(size.x,size.y)?'z':size.x<=size.y?'x':'y'
      const step=Math.max(size.length()*.22,size[axis]*.8)
      const depth=({box})=>box.min[axis]+box.max[axis]
      stack.sort((a,b)=>depth(a)-depth(b))
      stack.forEach((row,i)=>{row.delta[axis]+=(i-(stack.length-1)/2)*step})
    }
    batch.buffer??={
      source:g.attributes.position,position:g.attributes.position.clone().setUsage(DynamicDrawUsage),
      bounds:g.boundingBox,sphere:g.boundingSphere,moved:new Box3(),extent:new Sphere()
    }
    // A side change may expose a different subset of the same vertex buffer.
    batch.buffer.position.array.set(batch.buffer.source.array)
  }

  let previous=0
  const offset=new Vector3()
  return amount=>{
    if(amount===previous)return
    previous=amount
    for(const {mesh,buffer,view} of active){
      const g=mesh.geometry,{source,position,moved,extent}=buffer
      if(!amount){
        g.setAttribute('position',source)
        g.boundingBox=buffer.bounds
        g.boundingSphere=buffer.sphere
        continue
      }
      moved.makeEmpty()
      const src=source.array,dst=position.array
      let start=dst.length,end=0
      for(const row of view.rows){
        offset.copy(row.delta).multiplyScalar(amount)
        moved.union(box.copy(row.box).translate(offset))
        const first=row.vertex*3
        start=Math.min(start,first)
        end=first+row.vertices*3
        for(let i=first;i<end;i+=3){
          dst[i]=src[i]+offset.x
          dst[i+1]=src[i+1]+offset.y
          dst[i+2]=src[i+2]+offset.z
        }
      }
      position.clearUpdateRanges()
      position.addUpdateRange(start,end-start)
      position.needsUpdate=true
      g.setAttribute('position',position)
      g.boundingBox=moved.expandByScalar(1e-6)
      g.boundingSphere=moved.getBoundingSphere(extent)
    }
  }
}
