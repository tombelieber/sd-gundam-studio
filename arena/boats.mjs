import { Color, DoubleSide, Group, Mesh, DynamicDrawUsage, Frustum, InstancedMesh, MathUtils, Matrix4, MeshStandardMaterial, Object3D, Sphere } from 'three'
import { buildHull } from './boats-hulls.mjs'
import { wash } from './boats-wash.mjs'
import { moorings } from './mooring.mjs'
import { hulls, lanes } from './boats-routes.mjs'
import { seaLevel, waveHeight } from './water-height.mjs'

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
  const fleet = Object.keys(hulls).map(type => {
    const paths = lanes.filter(lane => lane.type === type)
    const mesh = new InstancedMesh(buildHull(type),paint,paths.length)
    mesh.name = 'Harbour • '+type
    mesh.frustumCulled = false
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    scene.add(mesh)
    return { mesh, paths, ...hulls[type] }
  })
  const wake = wash(lanes)
  scene.add(wake.mesh)
  const transform = new Object3D(), pose = {}, visible = []
  const screen = new Frustum(), projected = new Matrix4(), volume = new Sphere()
  // Include mirror overscan and the trailing wash in the visibility test.
  volume.radius = 30
  function update(t,dt,camera,weather) {
    visible.length = 0
    camera.updateMatrixWorld()
    projected.copy(camera.projectionMatrix)
    projected.elements[0] *= .84
    projected.elements[5] *= .84
    screen.setFromProjectionMatrix(projected.multiply(camera.matrixWorldInverse))
    night.value = Math.max(weather.night, (weather.cloud ?? 0) * .55)
    const breeze = Math.min(1,Math.hypot(weather.windX,weather.windZ)/15)
    flutter.value = (.02+.075*breeze)*Math.sin(t*4)
    for (const {mesh,paths,length,beam} of fleet) {
      mesh.count = 0
      const along = length*.33, across = beam*.47
      for (let i=0;i<paths.length;i++) {
        paths[i].sample(t,pose)
        const {x,z,dx,dz} = pose
        volume.center.set(x,seaLevel,z)
        if (!screen.intersectsSphere(volume)) continue
        visible.push(paths[i])
        const fade = 1-MathUtils.smoothstep(Math.hypot(x-camera.position.x,z-camera.position.z),7,34)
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
        transform.updateMatrix()
        mesh.setMatrixAt(mesh.count++,transform.matrix)
      }
      mesh.visible = mesh.count > 0
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true
    }
    shelter.update(t,camera,weather,screen,breeze)
    wake.update(t,weather,visible)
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
  return { update, prepareFlight, dispose, setQuality:shelter.setQuality }
}
