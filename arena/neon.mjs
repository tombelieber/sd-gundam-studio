import {
  DynamicDrawUsage, Frustum, Group, InstancedInterleavedBuffer, InterleavedBufferAttribute,
  Matrix4, Mesh, Quaternion, Sphere, Vector3
} from 'three'
import { panes,shopGlass } from './neon-glass.mjs'
import { counter,hasCounter,plumes,steam } from './neon-stalls.mjs'
import { script } from './neon-bending.mjs'
import { catwalk,emblem } from './neon-service.mjs'
import { shape } from './neon-trade.mjs'
import { spillSurface,pavement } from './neon-spill.mjs'
import { outages } from './neon-outages.mjs'
import { shopfronts } from './neon-lots.mjs'
import { shops,streetLighting } from './neon-signs.mjs'
import { lettering } from './neon-lettering.mjs'
import { marketSurface } from './neon-surface.mjs'
import { shop, windowFrame, cabinet, condenser, plants, lanterns, blade, bracket, tubing, pawn } from './neon-patterns.mjs'

// One instanced submission per level of physical detail. Keep previously
// allocated GPU buffers, changing only the visible prefix when crossing cells.
function batches(group,material,pattern,name,maxRows,radii){
  const geometry=pattern().geometry()
  const buffer=new InstancedInterleavedBuffer(new Float32Array(16*maxRows),16)
  buffer.setUsage(DynamicDrawUsage)
  for(const [i,key] of ['locationScale','streetEdge','tenancy','pigment'].entries()){
    geometry.setAttribute(key,new InterleavedBufferAttribute(buffer,4,4*i))
  }
  const mesh=new Mesh(geometry,material)
  mesh.frustumCulled=false
  mesh.visible=false
  mesh.name=name
  mesh.userData.noReflection=true
  group.add(mesh)
  let n=0
  return {
    radius:0,
    populated:geometry.index.count>0,
    reset(q){n=0;this.radius=radii[q]**2},
    add(record,d){
      if(!this.radius||d>this.radius||n>=maxRows)return
      buffer.array.set(record,n*16)
      n++
    },
    upload(){
      geometry.instanceCount=n
      mesh.visible=n>0
      if(!n)return
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0,n*16)
      buffer.needsUpdate=true
    }
  }
}

function blocks(stores){
  const grid=new Map()
  for(const store of stores){
    const {x,y,z,nx,nz,height,w,depth,style,seed,lift,reach,clearance,projecting}=store
    const c=shops[style].sign
    store.row=new Float32Array([x,y,z,projecting?height:0, nx,nz,w,depth, style,seed,lift,reach, c.r,c.g,c.b,clearance])
    const sx=Math.floor(x/16),sz=Math.floor(z/16),key=sx+256*sz
    if(!grid.has(key))grid.set(key,{x:sx*16+8,z:sz*16+8,leases:[]})
    grid.get(key).leases.push(store)
  }
  return [...grid.values()]
}

export function neon(scene) {
  const stores=shopfronts()
  const zones=blocks(stores)
  const map=streetLighting(stores)
  const atlas=lettering()
  map.atlas=atlas
  map.stores=stores
  const sync=outages(map)
  scene.userData.neonMap=map
  const material=marketSurface(atlas,map)
  const group=new Group()
  group.name='Market streets · 九龍 / 灣仔 / 上環'
  group.userData.noReflection=true
  scene.add(group)
  const main=batches(group,material,shop,'Shop windows',2048,[47,83,116])
  const signs=batches(group,material,blade,'Enamel blade signs',1024,[74,115,147])
  const brace=batches(group,material,bracket,'Steel gantries',320,[13,27,47])
  const trim=batches(group,material,windowFrame,'Canopies and window frames',400,[13,26,37])
  const cases=batches(group,material,cabinet,'Light cabinets and menu stands',88,[0,7,12])
  const fan=batches(group,material,condenser,'Ventilated condenser units',240,[8,21,30])
  const lamps=batches(group,material,lanterns,'Festival lanterns',100,[0,13,26])
  const pots=batches(group,material,plants,'Potted plants',80,[0,10,19])
  const tubes=batches(group,material,tubing,'Return bends',150,[14,32,45])
  const icon=batches(group,material,pawn,'Pawnshop bat',45,[26,38,60])
  const ledges=batches(group,material,catwalk,'Service ledges',130,[7,16,24])
  const logos=batches(group,material,emblem,'Bent-glass seahorse',24,[7,15,26])
  const letters=batches(group,material,script,'Raised lettering',8,[0,0,10])
  const light=spillSurface(material.uniforms)
  const spill=batches(group,light,pavement,'Pavement light pools',500,[0,23,42])
  const glass=shopGlass(material.uniforms)
  const panesLayer=batches(group,glass,panes,'Plate glass',180,[0,12,19])
  const catering=batches(group,material,counter,'Hot counters',32,[0,6,10])
  const vapour=steam(material.uniforms)
  const wisps=batches(group,vapour,plumes,'Steam from bamboo baskets',32,[0,6,9])
  const layers=[catering,wisps,letters,ledges,logos,panesLayer,lamps,pots,spill,main,signs,brace,trim,cases,fan,tubes,icon]
  const last=new Vector3(0,1e6,0)
  const facing=new Quaternion(),screen=new Frustum(),projection=new Matrix4(),bound=new Sphere()
  let quality=2,aspect=0,fov=0
  const u=material.uniforms
  u.relief.value=Number(letters.populated)

  function activate(camera){
    const {position}=camera
    const {x,y,z}=position
    last.copy(position)
    facing.copy(camera.quaternion)
    aspect=camera.aspect
    fov=camera.fov
    screen.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    for(const layer of layers)layer.reset(quality)
    const cutoff=(Math.sqrt(signs.radius)+12)**2
    for(const block of zones){
      const range=(block.x-x)**2+(block.z-z)**2
      if(range>cutoff)continue
      bound.center.set(block.x,1,block.z)
      bound.radius=18+Math.sqrt(range)*.11
      if(!screen.intersectsSphere(bound))continue
      for(const s of block.leases){
        if(s.dark)continue
        const dx=s.x-x,dz=s.z-z
        const d=dx*dx+dz*dz+(s.y+2-y)**2
        if(d>signs.radius)continue
        // Radius includes a complete dry-goods tenancy, cantilever and
        // light spill, plus a margin for motion between streaming updates.
        bound.center.set(s.x+s.nx,s.y+1.9,s.z+s.nz)
        bound.radius=5.42+Math.sqrt(d)*.11
        if(!screen.intersectsSphere(bound))continue
        spill.add(s.row,d)
        main.add(s.row,d)
        trim.add(s.row,d)
        if(s.seed<.48)fan.add(s.row,d)
        // A solid shop back and overhang occlude small goods when seen
        // from behind. Keep clearance for a pass across a corner.
        if(dx*s.nx+dz*s.nz<1.24+s.w*.5){
          panesLayer.add(s.row,d)
          cases.add(s.row,d)
          if(d<=catering.radius && hasCounter(s)){
            catering.add(s.row,d)
            wisps.add(s.row,d)
          }
          if(shape.food.has(s.style)&&s.seed>.13)lamps.add(s.row,d)
          else if(s.seed>.56)pots.add(s.row,d)
        }
        if(!s.projecting)continue
        signs.add(s.row,d)
        if(s.style===shape.kirin){
          logos.add(s.row,d)
          if(letters.populated)letters.add(s.row,d)
        }
        if(s.ceiling>3.2&&s.reach>1.11&&s.w>1.44)ledges.add(s.row,d)
        if(s.style===shape.pawn)icon.add(s.row,d)
        else{
          if(!shape.disc.has(s.style))brace.add(s.row,d)
          if(!shape.disc.has(s.style)&&!shape.banner.has(s.style)&&!shape.ceramic.has(s.style))tubes.add(s.row,d)
        }
      }
    }
    for(const layer of layers)layer.upload()
  }

  return {
    setQuality(q){
      quality=Math.max(0,Math.min(2,Math.round(q)))
      u.relief.value=Number(quality===2 && letters.populated)
      last.y=1e6
    },
    update(t,dt,camera,weather,state){
      if(sync(state?.damageChunks) || last.distanceToSquared(camera.position)>1.5 || Math.abs(facing.dot(camera.quaternion))<.99925 ||
        Math.abs(fov-camera.fov)>1.5 || aspect!==camera.aspect)activate(camera)
      u.time.value=t
      u.draft.value.set(weather?.windX??0,weather?.windZ??0)
      if(weather?.sun)u.sun.value.copy(weather.sun)
      u.climate.value.set(weather?.cloud??0,weather?.night??0,weather?.wet??0,weather?.lightning??0)
    },
    dispose(){
      if(scene.userData.neonMap===map)delete scene.userData.neonMap
      group.removeFromParent()
      for(const child of group.children)child.geometry.dispose()
      material.dispose()
      light.dispose()
      glass.dispose()
      vapour.dispose()
      map.texture.dispose()
      atlas?.dispose()
    }
  }
}
