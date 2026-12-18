import { groupShells } from '../enamel.js'

// Store one finish ID per vertex plus a width byte on wings. Studio groups
// primitives at their original pivots before the first animation is sampled.
// Keep the source meshes intact for the ordinary geometry and motion bake.
export function bakePaint(scene) {
  // Several rigs share the same animation pivots. Only the original
  // airframe has these specific swatches and mirrored shell stations.
  if(!scene.getObjectByName('ZGMF-X20A'))return
  const model=scene.clone()
  const omit=[]
  model.traverse(o=>{
    if(!o.isMesh)return
    let pivot=o.parent
    while(pivot.parent&&pivot.isGroup&&pivot!==model)pivot=pivot.parent
    const name=pivot.userData.name||pivot.name
    if(!/^(Helmet|Plume[0-3]\.[LR])$/.test(name)||o.material.name.startsWith('Light '))omit.push(o)
    else{
      o.geometry=o.geometry.clone()
      o.material=o.material.clone()
    }
  })
  for(const mesh of omit)mesh.removeFromParent()
  const marks={}
  for(const panel of groupShells(model,null)){
    const pivot=panel.parent
    const name=pivot.userData.name||pivot.name
    const {zone,paint}=panel.geometry.attributes
    const helmet=name==='Helmet'
    const data=Buffer.alloc(paint.count*(helmet?1:2))
    for(let i=0;i<paint.count;i++){
      if(helmet){
        const dye=paint.getW(i)
        data[i]=dye>=2?dye:0
      }else{
        data[2*i]=zone.getY(i)
        data[2*i+1]=zone.getW(i)
      }
    }
    marks[name]=data.toString('base64')
    panel.geometry.dispose()
  }
  return Object.keys(marks).length?marks:undefined
}
