// Extract original buffer ranges, material slots and all ancestor transforms.
// Never export a camera offset, explosion displacement or a hidden neighbouring piece.
export function subset(bytes,ids,pose=new Map(),uncovered=false){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.length)
 const length=view.getUint32(12,true),start=28+length
 const source=JSON.parse(new TextDecoder().decode(bytes.subarray(20,20+length)))
 const dst={asset:source.asset,scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[]}
 if(source.extensionsUsed)dst.extensionsUsed=source.extensionsUsed
 const pieces=[],index=new Map()
 let count=0,written=0
 function copy(type,i){
   const key=type+':'+i
   if(index.has(key))return index.get(key)
   const entry=source[type][i]
   const target=dst[type].length
   dst[type].push(entry)
   index.set(key,target)
   if(type==='materials'&&uncovered&&entry.extras?.uncovered){
      entry.pbrMetallicRoughness.baseColorFactor=[...entry.extras.uncovered]
      entry.pbrMetallicRoughness.metallicFactor=.73
   }
   if(type==='meshes'){
      for(const p of entry.primitives){
         p.indices=copy('accessors',p.indices)
         p.material=copy('materials',p.material)
         for(const name in p.attributes)p.attributes[name]=copy('accessors',p.attributes[name])
      }
   }else if(type==='accessors')entry.bufferView=copy('bufferViews',entry.bufferView)
   else if(type==='bufferViews'){
      const pos=start+(entry.byteOffset||0)
      pieces.push([count,bytes.subarray(pos,pos+entry.byteLength)])
      entry.byteOffset=count
      count=(count+entry.byteLength+3)&~3
   }
   return target
 }
 function visit(i){
   const node=source.nodes[i]
   if(node.mesh==null&&pose.has(node.name)){
      delete node.matrix
      Object.assign(node,pose.get(node.name))
   }
   const children=(node.children||[]).map(visit).filter(j=>j>=0)
   if(node.mesh!=null && ids.has(node.extras?.partId)){
      node.mesh=copy('meshes',node.mesh)
      written++
   }else if(!children.length)return -1
   else delete node.mesh
   if(children.length)node.children=children
   else delete node.children
   return dst.nodes.push(node)-1
 }
 dst.scenes[0].nodes=source.scenes[0].nodes.map(visit).filter(j=>j>=0)
 if(!written||written!==ids.size)throw new Error('Incomplete selection')
 dst.buffers=[{byteLength:count}]
 const json=new TextEncoder().encode(JSON.stringify(dst)),n=(json.length+3)&~3
 const result=new Uint8Array(28+n+count)
 const out=new DataView(result.buffer)
 const word=(p,v)=>out.setUint32(p,v,true)
 word(0,0x46546c67);word(4,2);word(8,result.length);word(12,n);word(16,0x4e4f534a)
 result.fill(32,20,20+n);result.set(json,20)
 word(n+20,count);word(n+24,0x004e4942)
 for(const [offset,part]of pieces)result.set(part,28+n+offset)
 return result
}
