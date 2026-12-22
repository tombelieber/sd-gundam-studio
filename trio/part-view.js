import {Box3,BufferAttribute,BufferGeometry,EdgesGeometry,LineBasicMaterial,LineSegments} from 'three'

// A solid is contiguous even on a multi-material node. Only a side filter
// on a shared pivot can need several disjoint sections of the index.
export function section(full,rows){
  const first=rows[0],last=rows.at(-1)
  const box=new Box3()
  let count=0
  for(const row of rows){
    count+=row.count
    box.union(row.box)
  }
  if(first.start+count===last.start+last.count)return {rows,box,index:full.index,start:first.start,count}
  const source=full.index?.array
  const indices=source?new source.constructor(count):new Uint32Array(count)
  let offset=0
  for(const row of rows){
    if(source)indices.set(source.subarray(row.start,row.start+row.count),offset)
    else for(let i=0;i<row.count;i++)indices[offset+i]=row.start+i
    offset+=row.count
  }
  return {rows,box,index:new BufferAttribute(indices,1),start:0,count}
}

// Three reports an absolute faceIndex for drawRange and a compact one for
// a filtered index. Walk the rendered sequence, never a spatial guess.
export function hitSolid(view,faceIndex){
  let offset=faceIndex*3-view.start
  if(offset<0)return null
  for(const row of view.rows){
    if(offset<row.count)return row.solid
    offset-=row.count
  }
  return null
}

// Trace creases on the exact mounted part. The line never writes to the
// enamel shadow pass and stays legible even for a recessed mechanism.
export function annotate(mesh,row){
  const {attributes,index}=mesh.geometry,{start,count}=row
  const g=new BufferGeometry()
  if(index){
    g.setAttribute('position',attributes.position)
    g.setIndex(new BufferAttribute(index.array.subarray(start,start+count),1))
  }else{
    const xyz=attributes.position.array.subarray(start*3,(start+count)*3)
    g.setAttribute('position',new BufferAttribute(xyz,3))
  }
  // A smooth ball joint can have no hard creases at all.
  let edges=new EdgesGeometry(g,24)
  if(!edges.attributes.position.count){
    edges.dispose()
    edges=new EdgesGeometry(g,1)
  }
  const ink=new LineBasicMaterial({color:0x21c8ee,transparent:true,opacity:.8,
    depthWrite:false,depthTest:false,allowOverride:false})
  const outline=new LineSegments(edges,ink)
  outline.renderOrder=1000
  mesh.add(outline)
  return ()=>{
    outline.removeFromParent()
    edges.dispose()
    ink.dispose()
  }
}
