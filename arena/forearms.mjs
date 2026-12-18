import * as T from 'three'
import {setSortBounds} from './sort-bounds.mjs'
import {coatLights} from './armament-optics-coat.mjs'
import {irises} from '../stage/iris.js'
import {layer} from '../stage/effects.js'
import {sleeve} from './sleeve.mjs'
import {enamel} from './model.mjs'
import {localPaint,markPanels,envelope} from './panel-paint.mjs'
import {gripShade} from './grip-shade.mjs'

const region=/^(Upper arm|Elbow|Guard|Halo|Wrist|Finger [1-5]\.[1-3]|Petal|Bloom|Set|Clasp|Slide|Extension|Blade|Saber|Offset|Sash|Plume[0-3])\.([LR])$/
const parts=['hand','rifle','rail','cuff','upper','pod']

// These are index views of the real pilot's top-detail mesh. The bind and
// skeleton still belong to the actor. No extra pose solver or animation clock.
function sections(asset){
  const full=asset.lod[0]
  const tags=asset.links.map(([name])=>{
    const part=name.match(region)
    if(!part)return ''
    const key=/^(Offset|Sash)$/.test(part[1])?'rail':
      /^Plume[0-3]$/.test(part[1])?'pod':
      /^(Set|Clasp|Slide|Extension)$/.test(part[1])?'rifle':
      /^(Elbow|Guard|Halo)$/.test(part[1])?'cuff':
      part[1]==='Upper arm'?'upper':'hand'
    return key+part[2]
  })
  const skin=full.getAttribute('skinIndex').array
  const groups={}
  const ids=full.index.array
  for(let i=0;i<ids.length;i+=3){
    const id=tags[skin[4*ids[i]]]
    if(id)(groups[id]??=[]).push(ids[i],ids[i+1],ids[i+2])
  }
  const geometry={}
  for(const [id,indices] of Object.entries(groups)){
    const g=geometry[id]=new T.BufferGeometry()
    for(const [key,a] of Object.entries(full.attributes))g.setAttribute(key,a)
    g.setIndex(new T.Uint32BufferAttribute(indices,1))
  }
  return geometry
}

export function forearms(world,assets){
  const scene=new T.Scene()
  const paints=enamel(false)
  coatLights(paints,world.userData.armamentLights)
  markPanels(paints)
  const grips=gripShade(paints)
  const sky=new T.HemisphereLight(0xe4f4ff,0xa6b9d4,1.1)
  const sun=new T.DirectionalLight(0xfff4e1,2.4)
  const rim=new T.DirectionalLight(0x8ccfff,1)
  const target=new T.Object3D()
  sun.target=rim.target=target
  scene.add(sky,sun,rim,target)
  const geometries=new Map()
  const axes=new T.Vector3(),inv=new T.Matrix4(),compensate=new T.Matrix4()
  const identity=new T.Matrix4(),cam=new T.Matrix4()
  const arms={},connect=sleeve(),shoulder=new T.Vector3()
  const nodes={}
  for(const key of ['Halo.L','Halo.R']){
    const guard=nodes[key]=new T.Group()
    guard.matrixAutoUpdate=false
    scene.add(guard)
  }
  const panel=irises({nodes},(...args)=>{
    const fx=layer(...args)
    fx.item.layers.set(0)
    return fx
  })
  function shields(pilot,gear,time,quiet){
    for(const side of ['L','R']){
      const part=arms[side].cuff,node=nodes['Halo.'+side]
      const socket=pilot.byName['Halo.'+side]
      node.scale.x=part.visible&&socket?socket.scale.x:0
      if(node.scale.x>.003){
        node.matrix.multiplyMatrices(part.matrix,socket.matrixWorld)
        node.matrixWorldNeedsUpdate=true
      }
    }
    panel(quiet?0:Math.min(.40,gear.shield*.30),time)
  }
  for(const asset of assets)if(asset)geometries.set(asset,sections(asset))
  for(const side of ['L','R']){
    const partsForSide=arms[side]={}
    for(const part of parts){
      const mesh=new T.SkinnedMesh(geometries.get(assets[0])[part+side],paints)
      mesh.bindMode=T.DetachedBindMode
      mesh.frustumCulled=mesh.matrixAutoUpdate=false
      mesh.visible=false
      mesh.name='First person '+part+' '+side
      partsForSide[part]=mesh
      scene.add(mesh)
    }
  }
  const seats={}
  let current
  function bind(pilot){
    current=pilot
    const subset=geometries.get(pilot.asset)
    if(!Object.values(subset)[0]?.getAttribute('panelPosition')){
      const attribute=localPaint(pilot.asset.lod[0],pilot.asset.links,pilot.mesh.skeleton.boneInverses)
      for(const g of Object.values(subset))g.setAttribute('panelPosition',attribute)
    }
    for(const [side,meshes] of Object.entries(arms)){
      const socket=pilot.byName['Set.'+side]
      const rest=socket&&pilot.byName['ZGMF-X20A']&&pilot.asset.poses?.rest?.[pilot.bones?.indexOf(socket)]
      seats[side]=rest&&socket.parent===pilot.byName['Wrist.'+side]
        ?new T.Matrix4().compose(rest.p,rest.q,rest.s).invert():null
      for(const part of parts){
        const mesh=meshes[part]
        mesh.geometry=subset[part+side]
        if(mesh.geometry){
          mesh.bind(current.mesh.skeleton,identity)
          setSortBounds(mesh)
        }
        mesh.visible=false
      }
    }
  }
  function begin(pilot,view,weather,ammo=0){
    if(current!==pilot)bind(pilot)
    grips.clear()
    for(const side of ['L','R'])for(const kind of parts)arms[side][kind].visible=false
    cam.copy(view.matrixWorld)
    const night=weather.night??0,cloud=weather.cloud??0
    const flash=weather.lightning??0
    sky.intensity=1.12-.58*night-.46*cloud+flash*1.65
    rim.intensity=.78+night*.69+flash*1.7
    envelope(paints.userData.envelope.value,weather)
    sun.intensity=2.4*(1-.83*night)*(1-.48*cloud)
    target.position.copy(view.position)
    sun.position.copy(weather.sun??axes.set(1,2,0)).add(view.position)
    rim.position.set(-.7,.55,-.7).applyQuaternion(view.quaternion).add(view.position)
    scene.environment=world.environment
    scene.environmentIntensity=world.environmentIntensity*(.93-.37*cloud-.31*night)
    paints.userData.ammo.value=ammo
    paints.userData.panelWet.value=weather.rain??0
    paints.userData.edgeLight.value.copy(pilot.mat.userData.edgeLight.value)
  }
  function place(side,part,frame,base){
    const mesh=arms[side][part]
    if(!mesh.geometry||!base||base.matrixWorld.determinant()<1e-10)return
    mesh.matrix.multiplyMatrices(cam,frame)
    // The third-person transfer moves Set relative to its wrist and fades
    // it by scaling. In the cockpit use the seated wrist, even mid-transfer.
    const seat=base===current.byName['Set.'+side]&&seats[side]
    if(seat&&part==='hand'){
      mesh.matrix.multiply(seat).multiply(inv.copy(base.parent.matrixWorld).invert())
    }else{
      if(!seat)mesh.matrix.multiply(compensate.makeScale(base.scale.x,base.scale.y,base.scale.z))
      mesh.matrix.multiply(inv.copy(base.matrixWorld).invert())
    }
    mesh.matrixWorldNeedsUpdate=true
    mesh.visible=true
    if(part==='hand'){
      if(current.byName['ZGMF-X20A']&&base===current.byName['Set.'+side])grips.hold(side,frame,seat?1:base.scale.x)
      const {cuff,upper}=arms[side]
      const n=current.byName
      const elbow=n['Elbow.'+side],wrist=n['Wrist.'+side],bicep=n['Upper arm.'+side]
      if(cuff.geometry){
        cuff.matrix.copy(mesh.matrix)
        cuff.matrixWorldNeedsUpdate=cuff.visible=true
        if(base===n['Petal.'+side]&&elbow&&wrist&&bicep&&upper.geometry){
          const sign=side==='R'?1:-1
          shoulder.set(sign*.702,-.72,-.23).applyMatrix4(cam)
          connect(cuff.matrix,mesh.matrix,elbow,wrist,shoulder)
          shoulder.set(sign*.59,-.86,-.055).applyMatrix4(cam)
          connect(upper.matrix,cuff.matrix,bicep,elbow,shoulder)
          upper.matrixWorldNeedsUpdate=upper.visible=true
        }
      }
    }
    return mesh.matrix
  }
  function render(renderer,view){
    const clear=renderer.autoClear
    try{
      renderer.autoClear=false
      renderer.clearDepth()
      renderer.render(scene,view)
    }finally{renderer.autoClear=clear}
  }
  async function prepare(renderer,camera,pilot){
    begin(pilot,camera,{})
    for(const side of ['L','R'])for(const kind of parts)arms[side][kind].visible=!!arms[side][kind].geometry
    await renderer.compileAsync(scene,camera)
    const rect=renderer.getScissor(new T.Vector4()),enabled=renderer.getScissorTest()
    try{
      renderer.setScissor(0,0,0,0)
      renderer.setScissorTest(true)
      render(renderer,camera)
    }finally{
      renderer.setScissor(rect)
      renderer.setScissorTest(enabled)
    }
  }
  return {begin,place,render,prepare,shields}
}
