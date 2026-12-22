import * as T from 'three'
import {groupShells} from '../enamel.js'
import {appendPrimitive,alignIndices,catalog,counterpart} from './part-catalog.js'
import {annotate,hitSolid,section} from './part-view.js'
import {explodedView} from './part-explode.js'

const parts=Symbol('surface parts')

// Preserve each animated transform, even when a Blender solid has a single
// glTF primitive. Never batch across plates or a moving joint.
export function surfaces(model,material){
  const groups=new Map(),batches=new Map(),primitives=[]
  model.traverse(o=>{if(o.isMesh)primitives.push(o)})
  model.updateMatrixWorld(true)
  const worldToModel=model.matrixWorld.clone().invert()
  for(const m of primitives){
    const holder=m.userData.plate?m:m.parent
    const plate=holder.userData.plate
    if(!/^[A-O]$/.test(plate))throw Error('Missing part ID on '+m.name)
    const joint=holder.parent
    const key=joint.uuid+plate
    let anchor=groups.get(key)
    if(!anchor){
      anchor=new T.Object3D()
      anchor.name=plate==='A'?'Helmet':joint.name+'_'+plate
      anchor.userData.plate=plate
      joint.add(anchor)
      groups.set(key,anchor)
      batches.set(anchor,{model,rows:[],length:0,vertices:0})
    }
    appendPrimitive(batches.get(anchor),holder,m)
    anchor.attach(m)
  }
  alignIndices(batches.values())
  const list=groupShells(model,material,false,true)
  for(const m of list){
    m.userData.plate=m.parent.userData.plate
    m.geometry.computeBoundingBox()
    m.updateMatrixWorld(true)
    m[parts]=catalog(m,batches.get(m.parent),worldToModel)
  }
  return list
}

const split={A:[0,2,0],B:[0,.35,.4],C:[0,-.3,0],D:[2,1,0],E:[2,0,0],F:[2,-1,0],G:[.5,-1.2,0],H:[.6,-2,0],I:[0,.5,-2],J:[1,.6,-2],K:[1.1,-.3,0],L:[2.4,0,1],M:[1.5,-1.4,1],N:[2.2,0,.8],O:[1,.6,-2]}
export function inspection(meshes){
  const a=new T.Box3(),b=new T.Box3(),center=new T.Vector3(),delta=new T.Vector3(),q=new T.Quaternion()
  const ray=new T.Raycaster(),point=new T.Vector2()
  const solids=[],byId=new Map(),joints=new Map(),batches=new Map(),shown=[]
  for(const mesh of meshes){
    const {rows,arm,bind}=mesh[parts],{index,boundingBox,drawRange}=mesh.geometry
    const full={rows,index,box:boundingBox,...drawRange}
    const batch={mesh,bind,full,view:full,sides:new Map()}
    batches.set(mesh,batch)
    const joint=mesh.parent.parent
    if(!joints.has(joint.name))joints.set(joint.name,[])
    joints.get(joint.name).push(mesh)
    for(const row of rows){
      if(byId.has(row.id))throw Error('Duplicate part ID '+row.id)
      byId.set(row.id,{...row,mesh,arm})
      solids.push(row.solid)
    }
  }

  let spread
  function separate(amount){
    if(last.plates!=null){
      if(amount&&!spread&&!last.solid)spread=explodedView(batches.values())
      spread?.(amount)
      return
    }
    for(const mesh of meshes){
      const [x,y,z]=split[mesh.userData.plate]
      mesh.position.set(0,0,0)
      if(!amount||!mesh.visible)continue
      batches.get(mesh).view.box.getCenter(center).applyMatrix4(mesh.parent.matrixWorld)
      delta.set(center.x<0?-x:x,y,z).multiplyScalar(amount)
      mesh.position.copy(delta).applyQuaternion(mesh.parent.getWorldQuaternion(q).invert())
    }
  }
  function bounds(id){
    a.makeEmpty()
    if(id==null&&last.plates!=null&&last.solid!=null&&shown.length)id=last.solid
    if(id!=null){
      const row=byId.get(id)
      if(!row)return a
      // Rotating the batch AABB over-frames long, oblique parts. Bound only
      // the referenced vertices, including when another side is on screen.
      const {mesh,start,count}=row,index=batches.get(mesh).full.index
      const position=mesh.geometry.attributes.position
      for(let i=start;i<start+count;i++){
        center.fromBufferAttribute(position,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld)
        a.expandByPoint(center)
      }
      return a
    }
    for(const mesh of shown){
      const batch=batches.get(mesh)
      const box=mesh.geometry.boundingBox===batch.buffer?.moved?batch.buffer.moved:batch.view.box
      b.copy(box).applyMatrix4(mesh.matrixWorld)
      a.union(b)
    }
    return a
  }
  // Camera queries share the display's current side filter and split offsets.
  function visitBoxes(visit){
    for(const mesh of shown){
      const {view,buffer}=batches.get(mesh)
      const moved=mesh.geometry.boundingBox===buffer?.moved
      visit(mesh.matrixWorld,view.rows,moved)
    }
  }
  function visible(joint,plate){
    const group=joints.get(typeof joint==='string'?joint:joint?.name)
    if(group)for(const mesh of group){
      if(typeof joint!=='string'&&mesh.parent.parent!==joint)continue
      if(mesh.visible&&(!plate||mesh.userData.plate===plate))return true
    }
    return false
  }

  // A selection without a plate is mounted for context. An unknown ID or
  // incompatible side never falls back to the whole model.
  function filter(plates,armOnly,side,solid,kitJoints){
    if(plates==null&&solid!=null&&byId.has(solid))return ()=>true
    return part=>(plates==null||plates.includes(part.plate))
      &&(!armOnly||byId.get(part.id).arm)&&(!side||part.side===side)
      &&(solid==null||part.id===solid)&&(!kitJoints||kitJoints.includes(part.joint))
  }
  function list(plates,armOnly=false,side='',solid=null,kitJoints=null){
    return solids.filter(filter(plates,armOnly,side,solid,kitJoints))
  }
  let last,unmark
  function show(plates,armOnly=false,side='',solid=null,kitJoints=null){
    if(last&&last.plates===plates&&last.armOnly===armOnly&&last.side===side
       &&last.solid===solid&&last.kitJoints===kitJoints)return shown.length
    last={plates,armOnly,side,solid,kitJoints}
    spread?.(0)
    spread=null
    unmark?.()
    unmark=null
    shown.length=0
    const accepts=filter(plates,armOnly,side,solid,kitJoints)
    for(const batch of batches.values()){
      const {mesh,full,sides}=batch
      mesh.position.set(0,0,0)
      const rows=full.rows.filter(row=>accepts(row.solid))
      mesh.visible=rows.length>0
      let view=full
      if(mesh.visible){
        shown.push(mesh)
        if(rows.length!==full.rows.length){
          if(solid!=null)view=section(full,rows)
          else{
            if(!sides.has(side))sides.set(side,section(full,rows))
            view=sides.get(side)
          }
        }
      }
      if(batch.view!==view){
        mesh.geometry.setIndex(view.index)
        mesh.geometry.setDrawRange(view.start,view.count)
        batch.view=view
      }
    }
    const mounted=plates==null&&byId.get(solid)
    if(mounted)unmark=annotate(mounted.mesh,mounted)
    return shown.length
  }
  function pick(camera,x,y){
    if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>1||Math.abs(y)>1)return null
    ray.layers.mask=camera.layers.mask
    ray.setFromCamera(point.set(x,y),camera)
    for(const hit of ray.intersectObjects(shown,false)){
      const mesh=hit.object
      if(!mesh.material.visible)continue
      let at=mesh
      while(at&&at.visible)at=at.parent
      if(at||Math.abs(hit.point.project(camera).z)>1)continue
      return hitSolid(batches.get(mesh).view,hit.faceIndex)
    }
    return null
  }
  show(null)
  const opposite=id=>counterpart(byId.get(id)?.solid,byId)
  return {bounds,visitBoxes,show,separate,solids,list,visible,pick,opposite}
}
