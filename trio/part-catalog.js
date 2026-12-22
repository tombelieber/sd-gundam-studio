import {Box3,Matrix4,Vector3} from 'three'

function words(name,plate){
  const clean=name[0]===plate&&/[A-Z_]/.test(name[1])?name.slice(1):name
  return clean.replace(/_{2,}/g,' · ').replace(/[._]/g,' ')
    .replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2')
    .replace(/([a-z])(\d)/g,'$1 $2').trim()
}

// Record the same primitive order that groupShells passes to mergeGeometries.
// A material split creates several primitives under one named glTF node.
export function appendPrimitive(batch,holder,primitive){
  if(primitive.material.name.startsWith('Light '))return
  const {index,attributes}=primitive.geometry
  const count=index?.count??attributes.position.count
  if(index)batch.indexed=true
  else (batch.plain??=[]).push(primitive)
  if(batch.previous!==holder){
    batch.previous=holder
    const id=holder.userData.name||holder.name
    batch.rows.push({id,family:holder.userData.family,start:batch.length,count:0,vertex:batch.vertices,vertices:0})
  }
  batch.rows.at(-1).vertices+=attributes.position.count
  batch.vertices+=attributes.position.count
  batch.rows.at(-1).count+=count
  batch.length+=count
}

// mergeGeometries requires a uniform index layout. Preserve already uniform
// batches verbatim, including a fully non-indexed batch.
export function alignIndices(batches){
  for(const {indexed,plain} of batches)if(indexed&&plain){
    for(const primitive of plain){
      const g=primitive.geometry.clone()
      g.setIndex(Array.from({length:g.attributes.position.count},(_,i)=>i))
      primitive.geometry=g
    }
  }
}

export function catalog(mesh,batch,worldToModel){
  const {rows,length}=batch,{geometry:g,parent:anchor}=mesh
  const {plate}=anchor.userData,joint=anchor.parent
  if(length!==(g.index?.count??g.attributes.position.count))throw Error('Part ranges do not match '+mesh.name)
  // A right jaw on a left-hand shield is still part of the left loadout.
  // For shells on a shared pivot, read the family or the rest-pose half-space.
  let mount='',arm=false
  for(let at=joint;at&&at!==batch.model;at=at.parent){
    if(/[LR]$/.test(at.name))mount=at.name.at(-1)
    if(/^Elbow[LR]$/.test(at.name))arm=true
  }
  const point=new Vector3(),box=new Box3(),bind=new Matrix4().multiplyMatrices(worldToModel,anchor.matrixWorld)
  for(const row of rows){
    const {id,start,count}=row
    if(!id||!count||count%3)throw Error('Invalid part in '+mesh.name)
    row.box=new Box3()
    for(let i=start;i<start+count;i++){
      point.fromBufferAttribute(g.attributes.position,g.index?g.index.getX(i):i)
      row.box.expandByPoint(point)
    }
    // Some models have no family tags. Use an existing parent name only
    // within the same plate and joint.
    let family=row.family
    if(!family){
      family=id
      for(const other of rows)if(other.id.length<family.length&&id.startsWith(other.id))family=other.id
    }
    let side=mount||(/[LR]$/.test(family)?family.at(-1):'')
    if(!side){
      box.copy(row.box).applyMatrix4(bind)
      if(box.min.x>=-1e-5&&box.max.x>1e-5)side='L'
      if(box.max.x<=1e-5&&box.min.x< -1e-5)side='R'
    }
    row.solid={id,name:id,plate,side,joint:joint.name,tris:count/3,family,
      label:words(id,plate),familyLabel:words(family,plate)}
  }
  return {rows,arm,bind}
}

// Resolve actual mirror partners only. The numbered pod pairs carry their
// slot on the assembly itself, not on the local left/right nozzle details.
export function counterpart(solid,byId){
  if(!solid?.side)return null
  const {id,plate,side,joint}=solid,other=side==='L'?'R':'L'
  const check=name=>{
    const match=byId.get(name)?.solid
    return match?.side===other&&match.plate===plate?match:null
  }
  if(/^Pod\d$/.test(joint)){
    const peer=id.replace(/(Assembly|SpikeArray)(\d)/,(_,name,n)=>name+(Number(n)^1))
    return check(peer)
  }
  let pair=null
  for(let i=id.indexOf(side);i>=0;i=id.indexOf(side,i+1)){
    const match=check(id.slice(0,i)+other+id.slice(i+1))
    if(match&&pair)return null
    if(match)pair=match
  }
  return pair
}
