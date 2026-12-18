import * as T from 'three'
import {relief, terrainHeight} from './terrain-height.mjs'
import {mountainMaterial} from './terrain-surface.mjs'
import {horizon,rimHeight} from './terrain-horizon.mjs'
import {port} from './terrain-port.mjs'
import {reliefShade} from './terrain-shade.mjs'
import {approaches} from './terrain-routes.mjs'
import {districts} from './terrain-districts.mjs'
import {outcrops} from './terrain-outcrop.mjs'
import {hillDetails} from './terrain-details.mjs'

const clamp = T.MathUtils.clamp

// Bake relief-dependent occlusion. Low sun leaves wet gullies in blue shade
// and picks out the eastern ridges even when the shadow map follows a pilot.
function tint(x,z,y,p) {
  const k = Math.max(12,p)
  const cavity = (terrainHeight(x+k,z) + terrainHeight(x-k,z) +
    terrainHeight(x,z+k) + terrainHeight(x,z-k) - 4*y) / (4*k)
  const light=clamp(1-cavity*1.54,.48,1.32)
  const lush=clamp(.8-(y-39)*.004,.31,.92)
  return [
    (.036 + .021*lush)*light,
    (.055 + .068*lush)*light,
    (.045 + .016*lush)*(light*.78+.22)
  ]
}

function mountainMesh(level,material,shade) {
  const {width,depth,pitch} = relief[level]
  const columns = 1 + 2*width/pitch
  const ids = new Int32Array(columns*(1+2*depth/pitch)).fill(-1)
  const positions=[], colors=[], indices=[], headings=[]
  function vertex(x,z,y) {
    const k = ((x+width) + columns*(z+depth)) / pitch
    let id = ids[k]
    if (id < 0) {
      ids[k] = id = positions.length/3
      // Cliffs beyond the city coastline need a submerged apron.
      const rim = y === -1 && (Math.abs(x)>1200 || Math.abs(z)>910)
      positions.push(x,rim ? -3.4 : y,z)
      colors.push(...tint(x,z,y,pitch))
      headings.push(shade.horizon(x,z,y,.957,-.289),shade.horizon(x,z,y,-.917,.399))
    }
    return id
  }
  const core=relief[0]
  const elevation=level ? rimHeight : terrainHeight
  for (let z=-depth;z<depth;z+=pitch) {
    for (let x=-width;x<width;x+=pitch) {
      if (level && x>=-core.width && x<core.width && z>=-core.depth && z<core.depth) continue
      const x1=x+pitch, z1=z+pitch
      const a=elevation(x,z), b=elevation(x1,z)
      const c=elevation(x,z1), d=elevation(x1,z1)
      if (Math.max(a,b,c,d)<=-1) continue
      const east=vertex(x1,z,b), south=vertex(x,z1,c)
      // Skip flat triangles: shore art already covers the flat city floor.
      if (Math.max(a,b,c)>-1) indices.push(vertex(x,z,a),south,east)
      if (Math.max(b,c,d)>-1) indices.push(east,south,vertex(x1,z1,d))
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('skylineHorizon',new T.Float32BufferAttribute(headings,2))
  g.setIndex(indices)
  g.computeVertexNormals()
  const mesh=new T.Mesh(g,material)
  mesh.name=level ? 'Kowloon and outlying ridges' : 'Victoria Harbour foothills'
  mesh.receiveShadow=!level
  return mesh
}

export function terrain(scene, ortho) {
  const shade = reliefShade()
  const {material, rain, sunlight, stone} = mountainMaterial(ortho,shade.canopy)
  const twilight = {value:0}
  const group = new T.Group()
  group.name = 'Hong Kong relief'
  const housing=districts(group,ortho,twilight,shade)
  const roads=approaches(twilight,shade)
  group.add(roads.mesh)
  group.add(mountainMesh(0,material,shade), mountainMesh(1,material,shade), horizon(material), port(twilight))
  const details = hillDetails(group,shade,sunlight)
  const cliffs = outcrops(shade,stone,sunlight,rain)
  group.add(cliffs)
  scene.add(group)
  return {
    setQuality(q) {
      cliffs.visible=q!==0
      roads.mesh.visible=q!==0
      housing.setQuality(q)
      details.setQuality(q)
    },
    update(t,dt,camera,weather) {
      rain.value=weather?.wet ?? 0
      roads.clock.value=t
      if(weather?.sun) sunlight.value.set(weather.sun.x,weather.sun.y,weather.sun.z,1-(weather.cloud??0)*.74)
      twilight.value=T.MathUtils.smoothstep(weather?.night ?? 0,.46,.94)
      details.update(t,camera,weather)
    },
    dispose() {
      scene.remove(group)
      const materials=new Set()
      group.traverse(o=>{
        if (!o.isMesh) return
        if (o.isInstancedMesh) o.dispose()
        o.geometry.dispose()
        materials.add(o.material)
      })
      materials.forEach(m=>m.dispose())
    }
  }
}
