import { Color, DoubleSide, Group, Mesh, DynamicDrawUsage, Frustum, InstancedMesh, MathUtils, Matrix4, MeshStandardMaterial, Object3D, Sphere } from 'three'
import { uploadRange } from './zero-copy.mjs'
import { buildHull } from './boats-hulls.mjs'
import { wash } from './boats-wash.mjs'
import { moorings } from './mooring.mjs'
import { hulls, lanes } from './boats-routes.mjs'
import { seaLevel, waveHeight } from './water-height.mjs'
import { chunkById } from './destruction.mjs'
import { damageRow } from './impact-body.mjs'
import { capsize, hitTime, reaction, sinceHit } from './impact-support.mjs'
import {
  BOAT_ID_BASE,
  BOAT_ID_END,
  boatChunkId,
  boatHp,
  hasDamageInRange
} from './dynamic-destructibles.mjs'

const SINK_DURATION = 5.5
const SINK_DEPTH = 2.5
const WHITE = new Color(0xffffff)
const CHAR_COLOR = new Color(0x161412)

function shipPaint(night,flutter) {
  const material = new MeshStandardMaterial({
    vertexColors:true, side:DoubleSide, metalness:.14, roughness:.54
  })
  material.onBeforeCompile = shader => {
    shader.uniforms.harbourDusk = night
    shader.uniforms.harbourFlutter = flutter
    shader.vertexShader = `
      attribute float lamp;
      varying float lightLevel;
      varying vec3 hullPosition;
      uniform float harbourFlutter;
      ` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        lightLevel = lamp;
        hullPosition = position;
        if (lamp < 0. && lamp > -2.5) {
          transformed.x += harbourFlutter * sin(position.z*7.1+position.y*3.)*position.x;
        }`)
    shader.fragmentShader = `
      uniform float harbourDusk;
      varying float lightLevel;
      varying vec3 hullPosition;
      float salt(vec3 p) {
        vec3 q = fract(p*.1031);
        q += dot(q,q.zyx+31.32);
        return fract((q.x+q.y)*q.z);
      }
      ` + shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float dist = length(vViewPosition);
        float detail = 1. - smoothstep(9.,50.,dist);
        vec3 panel = hullPosition * vec3(8.,14.,7.);
        float patina = salt(floor(panel*5.))*.12 + salt(floor(panel*vec3(2.,.42,2.)))*.13;
        diffuseColor.rgb *= mix(.95,.78+patina,detail);
        if (lightLevel < -3.5) {
          float edge = salt(floor(hullPosition*14.))*0.14;
          float damp = 1.-smoothstep(-2.67,-1.86,hullPosition.y+edge);
          float grain = .52+.17*salt(floor(hullPosition*58.));
          diffuseColor.rgb *= grain*mix(vec3(1.),vec3(.56,.65,.53),damp);
        } else if (lightLevel < -2.5) {
          float crease = dot(hullPosition, vec3(21.,0.,29.92));
          diffuseColor.rgb *= 1. - .32*detail*smoothstep(.44,.88,cos(crease));
        } else if (lightLevel < -.5 && lightLevel > -1.5) {
          diffuseColor.rgb *= .90 + .12*sin(hullPosition.y*16. + hullPosition.z*4.);
        }
        if (lightLevel == 0.) diffuseColor.rgb *= mix(.56,1.,smoothstep(.05,.4,hullPosition.y));
      `).replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        if (lightLevel > 0. && lightLevel < 1.) roughnessFactor = .2;
        if (lightLevel < -3.5) roughnessFactor = mix(.25,.92,smoothstep(-2.78,-2.,hullPosition.y));
      `).replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        if (lightLevel > 1.) totalEmissiveRadiance += vColor.rgb*(1.+harbourDusk*3.);
        else if (lightLevel > 0.) totalEmissiveRadiance += lightLevel*vec3(1.65,.81,.29)*harbourDusk;
        else if (lightLevel < -.5 && lightLevel > -1.5)
          totalEmissiveRadiance += vec3(.09,.006,.001)+harbourDusk*vec3(.53,.04,.008);
      `)
  }
  return material
}

export function boats(scene) {
  const night = {value:0}, flutter = {value:0}
  const paint = shipPaint(night,flutter)
  const shelter = moorings(scene,paint)
  const laneEntries = lanes.map((lane, index) => ({
    lane,
    index,
    id: boatChunkId(index),
    hp: boatHp(lane.type)
  }))
  const sinkSlots = lanes.map((_, index) => ({
    sinking: false,
    sunk: false,
    elapsed: 0,
    respawnElapsed: undefined,
    x: 0,
    z: 0,
    yaw: 0,
    rollSign: (index & 1) === 0 ? 1 : -1
  }))
  let affectedSlots = 0
  const fleet = Object.keys(hulls).map(type => {
    const paths = laneEntries.filter(entry => entry.lane.type === type)
    const geometry = buildHull(type)
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    // Include rotation about the waterline (including capsize) and wave heave.
    const radius=geometry.boundingSphere.radius+geometry.boundingSphere.center.length()+.85
    const hullH = geometry.boundingBox ? geometry.boundingBox.max.y : 3
    const mesh = new InstancedMesh(geometry,paint,paths.length)
    mesh.name = 'Harbour • '+type
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    for (let i=0;i<paths.length;i++) mesh.setColorAt(i,WHITE)
    mesh.instanceColor.setUsage(DynamicDrawUsage)
    scene.userData.breachField?.instances(mesh)
    scene.add(mesh)
    return { mesh, paths, hullH, radius, colorDirty: false, ...hulls[type] }
  })
  const wake = wash(lanes)
  scene.add(wake.mesh)
  const transform = new Object3D(), pose = {}, visible = [], tintColor = new Color()
  const screen = new Frustum(), projected = new Matrix4(), volume = new Sphere()
  let quality = 2, frameParity = 0, lastSimTime = NaN
  // Include mirror overscan and the trailing wash in the visibility test.
  function update(t,dt,camera,weather,state) {
    const simTime = Number.isFinite(state?.time) ? state.time : t
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0
    const damageChunks = state?.damageChunks
    const hasDamage = hasDamageInRange(damageChunks, BOAT_ID_BASE, BOAT_ID_END)
    const checkDamage = affectedSlots > 0 || hasDamage
    const continuous = simTime > lastSimTime && simTime - lastSimTime < 0.05
    const parity = frameParity++
    if (quality === 0 && !checkDamage && continuous && parity > 0 && (parity & 1) === 1) return
    lastSimTime = simTime
    visible.length = 0
    camera.updateMatrixWorld()
    projected.copy(camera.projectionMatrix)
    projected.elements[0] *= .84
    projected.elements[5] *= .84
    screen.setFromProjectionMatrix(projected.multiply(camera.matrixWorldInverse))
    night.value = Math.max(weather.night, (weather.cloud ?? 0) * .55)
    const breeze = Math.min(1,Math.hypot(weather.windX,weather.windZ)/15)
    flutter.value = (.02+.075*breeze)*Math.sin(t*4)
    for (let f=0;f<fleet.length;f++) {
      const group = fleet[f]
      const {mesh,paths,length,beam,hullH} = group
      mesh.count = 0
      let colorUpdated = false
      const along = length*.33, across = beam*.47
      for (let i=0;i<paths.length;i++) {
        const entry = paths[i]
        const slot = sinkSlots[entry.index]
        let response
        if (checkDamage) {
          const row = hasDamage ? damageRow(damageChunks,entry.id) : undefined
          const dmg = row?.[1] ?? 0
          if (row?.[2]) response=reaction(chunkById(entry.id),row[2])
          if (slot.sinking || slot.sunk) {
            if (dmg === 0) {
              slot.sinking = false
              slot.sunk = false
              slot.elapsed = 0
              slot.respawnElapsed = 0
              affectedSlots--
            }
          } else if (dmg >= entry.hp) {
            entry.lane.sample(hitTime(row,simTime), pose)
            slot.x = pose.x
            slot.z = pose.z
            slot.yaw = Math.atan2(pose.dx, pose.dz)
            slot.sinking = true
            slot.sunk = false
            slot.elapsed = sinceHit(row,simTime)
            affectedSlots++
          }
          if (slot.sinking) {
            slot.elapsed = row?.[3]==null ? slot.elapsed+step : sinceHit(row,simTime)
            if (slot.elapsed >= SINK_DURATION) {
              slot.sinking = false
              slot.sunk = true
              continue
            }
            const p = slot.elapsed / SINK_DURATION
            const ease = p * p * (3 - 2 * p)
            const y = MathUtils.lerp(seaLevel, seaLevel - hullH - SINK_DEPTH, ease)
            volume.center.set(slot.x, y, slot.z)
            volume.radius=group.radius
            if (!screen.intersectsSphere(volume)) continue
            transform.position.set(slot.x, y, slot.z)
            capsize(transform.rotation,slot.yaw,response,slot.rollSign,ease)
            transform.updateMatrix()
            const instanceIdx = mesh.count++
            mesh.userData.bindCut?.(instanceIdx,entry.id)
            mesh.setMatrixAt(instanceIdx, transform.matrix)
            tintColor.lerpColors(WHITE, CHAR_COLOR, Math.min(1, 0.35 + 0.65 * ease))
            mesh.setColorAt(instanceIdx, tintColor)
            group.colorDirty = true
            colorUpdated = true
            continue
          }
          if (slot.sunk) continue
        }
        if (slot.respawnElapsed !== undefined) {
          slot.respawnElapsed += step
          if (slot.respawnElapsed >= 0.55) slot.respawnElapsed = undefined
        }
        entry.lane.sample(simTime,pose)
        const {x,z,dx,dz} = pose
        volume.center.set(x,seaLevel,z)
        volume.radius=30
        if (!screen.intersectsSphere(volume)) continue
        visible.push(entry.lane)
        volume.radius=group.radius
        if (!screen.intersectsSphere(volume)) continue
        const fade = quality === 0 ? 0 : 1-MathUtils.smoothstep(Math.hypot(x-camera.position.x,z-camera.position.z),7,34)
        if (fade > 0) {
          const bow = waveHeight(x+along*dx,z+along*dz,t,weather)
          const stern = waveHeight(x-along*dx,z-along*dz,t,weather)
          const port = waveHeight(x+across*dz,z-across*dx,t,weather)
          const starboard = waveHeight(x-across*dz,z+across*dx,t,weather)
          const pitch = Math.atan2(stern-bow,2*along)
          const roll = Math.atan2(port-starboard,2*across)
          transform.position.set(x,MathUtils.lerp(seaLevel,.25*(bow+stern+port+starboard),fade),z)
          transform.rotation.set(pitch*.8*fade, Math.atan2(dx,dz), roll*.56*fade,'YXZ')
        } else {
          transform.position.set(x,seaLevel,z)
          transform.rotation.set(0,Math.atan2(dx,dz),0,'YXZ')
        }
        if (response) {
          transform.position.y-=response.sink
          transform.rotation.x+=response.trim
          transform.rotation.z+=response.list
        }
        if (slot.respawnElapsed !== undefined) {
          transform.scale.setScalar(Math.max(0.001, MathUtils.smoothstep(slot.respawnElapsed, 0, 0.55)))
        } else {
          transform.scale.setScalar(1)
        }
        transform.updateMatrix()
        const instanceIdx = mesh.count++
        mesh.userData.bindCut?.(instanceIdx,entry.id)
        mesh.setMatrixAt(instanceIdx,transform.matrix)
        if (group.colorDirty) {
          mesh.setColorAt(instanceIdx, WHITE)
          colorUpdated = true
        }
      }
      let fullColorReset = false
      if (affectedSlots === 0 && group.colorDirty) {
        for (let i=0;i<paths.length;i++) mesh.setColorAt(i,WHITE)
        group.colorDirty = false
        colorUpdated = true
        fullColorReset = true
      }
      mesh.visible = mesh.count > 0
      if (mesh.visible) {
        uploadRange(mesh.instanceMatrix, mesh.count * 16)
        // The broad visibility test includes long wakes and mirror overscan.
        // Only draw the hull when its moving batch reaches this camera.
        mesh.computeBoundingSphere()
        mesh.boundingSphere.radius+=.25 // sail flutter
      }
      if (colorUpdated && mesh.instanceColor) {
        uploadRange(mesh.instanceColor, (fullColorReset ? paths.length : mesh.count) * 3)
      }
    }
    shelter.update(t,camera,weather,screen,breeze,damageChunks,step,simTime)
    wake.update(t,weather,visible,simTime)
  }
  function prepareFlight(renderer,camera) {
    // The breakwater is plain and the moored launches use instance colour.
    // Both share the ferry paint. Keep these two samples off the live scene.
    const geometry = fleet[0].mesh.geometry
    const tinted = new InstancedMesh(geometry,paint,1)
    tinted.setColorAt(0,new Color())
    const samples = new Group().add(new Mesh(geometry,paint),tinted)
    try { renderer.compile(samples,camera,scene) }
    finally { samples.clear(); tinted.dispose() }
  }
  async function prepareFlightAsync(renderer,camera) {
    if (!renderer.compileAsync) return prepareFlight(renderer,camera)
    const geometry = fleet[0].mesh.geometry
    const tinted = new InstancedMesh(geometry,paint,1)
    tinted.setColorAt(0,new Color())
    const samples = new Group().add(new Mesh(geometry,paint),tinted)
    try { await renderer.compileAsync(samples,camera,scene) }
    finally { samples.clear(); tinted.dispose() }
    await shelter.prepareFlightAsync?.(renderer,camera)
  }
  function dispose() {
    for (const {mesh} of fleet) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
    }
    shelter.dispose()
    paint.dispose()
    wake.mesh.removeFromParent()
    wake.mesh.geometry.dispose()
    wake.mesh.material.dispose()
  }
  function setQuality(q) {
    quality = Math.max(0, Math.min(2, Math.round(Number(q) || 0)))
    frameParity = 0
    shelter.setQuality(quality)
  }
  return { update, prepareFlight, prepareFlightAsync, dispose, setQuality }
}
