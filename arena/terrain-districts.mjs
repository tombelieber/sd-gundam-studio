import * as T from 'three'
import {rangeFog} from './skyline-distance.mjs'
import {housingPlan} from './estate-plan.mjs'
import {outerCoast} from './terrain-coast.mjs'
import {matchHorizonContrast} from './terrain-horizon.mjs'
import {orthoShader,orthoKey} from './terrain-ortho.mjs'

// Narrow belts of low land continue beyond the detailed city. Retain the
// Aberdeen and Ap Lei Chau channels between the individual surveyed rings.
function lowlands(ortho) {
  const points=[], indices=[]
  for (const contour of outerCoast) {
    const outline=[], start=points.length/3
    for(let i=0;i<contour.length;i+=2) {
      const x=contour[i],z=contour[i+1]
      outline.push(new T.Vector2(x,-z))
      points.push(x,-1.04,z)
    }
    for(const [a,b,c] of T.ShapeUtils.triangulateShape(outline,[])) indices.push(start+a,start+b,start+c)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let m
  if (rt) {
    const { TSL, WebGPU } = rt
    const inner = ortho?.texture ? ortho : ortho?.outer
    const outer = ortho?.texture && ortho?.outer?.texture ? ortho.outer : null
    const sampleLayer = (layer, xz) => {
      const z0 = layer.texture.flipY ? layer.south : layer.north
      const sx = 1 / (layer.east - layer.west)
      const sy = (layer.texture.flipY ? -1 : 1) / (layer.south - layer.north)
      const u = xz.sub(TSL.vec2(layer.west, z0)).mul(TSL.vec2(sx, sy))
      const border = TSL.min(u, TSL.vec2(1).sub(u))
      const g = TSL.texture(layer.texture, u)
      return TSL.vec4(g.rgb, g.a.mul(TSL.smoothstep(0.0, 0.012, TSL.min(border.x, border.y))))
    }
    const coastXZ = TSL.positionGeometry.xz.toVarying('coastXZ')
    m = new WebGPU.MeshLambertNodeMaterial()
    m.colorNode = TSL.Fn(() => {
      const ground = !inner?.texture
        ? TSL.vec4(0)
        : outer
          ? (() => {
              const c = sampleLayer(inner, coastXZ), h = sampleLayer(outer, coastXZ)
              const fw = h.a.mul(TSL.float(1).sub(c.a)), w = c.a.add(fw)
              return TSL.vec4(c.rgb.mul(c.a).add(h.rgb.mul(fw)).div(TSL.max(0.0001, w)), w)
            })()
          : sampleLayer(inner, coastXZ)
      const rx = coastXZ.x.mul(0.94).add(coastXZ.y.mul(-0.342)).mul(0.043)
      const ry = coastXZ.x.mul(0.342).add(coastXZ.y.mul(0.94)).mul(0.043)
      const grain = TSL.fract(TSL.sin(TSL.dot(TSL.floor(TSL.vec2(rx, ry)), TSL.vec2(77.11, 23.41))).mul(1375.0))
      const gravel = TSL.mix(TSL.vec3(0.082, 0.122, 0.104), TSL.vec3(0.165, 0.164, 0.145), grain)
      return TSL.mix(gravel, ground.rgb.mul(TSL.vec3(1.72, 1.28, 1.03)), ground.a.mul(0.81))
    })()
    m.customProgramCacheKey = () => 'outlying-land-' + orthoKey(ortho)
  } else {
    m=new T.MeshLambertMaterial()
    m.onBeforeCompile=shader=>{
      orthoShader(shader,ortho)
      matchHorizonContrast(shader)
      shader.vertexShader='varying vec2 coastXZ;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n coastXZ=position.xz;')
      shader.fragmentShader='varying vec2 coastXZ;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`
          #include <color_fragment>
          vec4 ground=sampleOrtho(coastXZ);
          vec2 tract=floor(mat2(.94,.342,-.342,.94)*coastXZ*.043);
          float grain=fract(sin(dot(tract,vec2(77.11,23.41)))*1375.);
          vec3 gravel=mix(vec3(.082,.122,.104),vec3(.165,.164,.145),grain);
          diffuseColor.rgb=mix(gravel,ground.rgb*vec3(1.72,1.28,1.03),ground.a*.81);
        `)
    }
    m.customProgramCacheKey=()=>'outlying-land-'+orthoKey(ortho)
  }
  const mesh=new T.Mesh(g,m)
  mesh.name='Outer district shorelines'
  mesh.userData.noReflection=true
  return mesh
}

function tenements(twilight) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const uTwilight = TSL.uniform(twilight?.value ?? 0)
    if (twilight) uTwilight.onUpdate(() => { uTwilight.value = twilight.value ?? 0; return uTwilight.value }, TSL.NodeUpdateType.OBJECT)
    const vApt = TSL.vec4(0).toVarying('vDistApt')
    const vSlab = TSL.vec2(0).toVarying('vDistSlab')
    const material = new WebGPU.MeshLambertNodeMaterial()
    material.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const nrm = TSL.normalGeometry
      const baseUV = TSL.uv()
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        const dim = TSL.vec3(TSL.length(im.element(0).xyz), TSL.length(im.element(1).xyz), TSL.length(im.element(2).xyz))
        const lot = im.element(3).xyz
        const seed = TSL.fract(TSL.dot(lot.xz, TSL.vec2(0.17631, 0.61026)))
        const axis = TSL.select(TSL.abs(nrm.x).greaterThan(0.5), dim.z, dim.x)
        vApt.assign(TSL.vec4(baseUV.mul(TSL.vec2(TSL.max(2.0, TSL.floor(axis.mul(1.32))), TSL.max(1.0, TSL.floor(dim.y.mul(1.57))))), seed, nrm.y))
        vSlab.assign(TSL.vec2(baseUV.y, dim.y))
        return im.mul(TSL.vec4(TSL.positionGeometry, 1.0)).xyz
      }
      vApt.assign(TSL.vec4(baseUV.mul(2.0), 0.5, nrm.y))
      vSlab.assign(TSL.vec2(baseUV.y, 4.0))
      return TSL.positionGeometry
    })()
    const computeWin = TSL.Fn(() => {
      const cell = vApt.xy
      const fp = TSL.fwidth(cell).toVar()
      const detail = TSL.float(1).sub(TSL.smoothstep(0.38, 1.34, TSL.max(fp.x, fp.y)))
      const win = TSL.abs(TSL.fract(cell).sub(0.5))
      const pane = TSL.vec2(1).sub(TSL.smoothstep(TSL.vec2(0.197, 0.208).sub(fp.mul(0.4)), TSL.vec2(0.337, 0.323).add(fp.mul(0.4)), win))
      const glass = TSL.mix(0.44, pane.x.mul(pane.y), detail)
      const weathering = TSL.mix(0.31, 0.76, TSL.smoothstep(0.01, 0.72, vSlab.x))
      const accent = TSL.smoothstep(0.16, 0.28, win.y).mul(detail)
      const railing = TSL.step(0.69, TSL.fract(cell.y)).mul(detail)
      const band = TSL.step(0.44, TSL.fract(cell.x.mul(0.38).add(vApt.z)))
      const nightCell = TSL.fract(TSL.sin(TSL.dot(TSL.floor(cell), TSL.vec2(5.11, 13.53)).add(vApt.z.mul(3.1))).mul(651.1))
      const baseCol = TSL.vertexColor().rgb
      const wall = TSL.abs(vApt.w).lessThan(0.5).and(vSlab.y.greaterThan(1.5))
      const concrete = baseCol.mul(weathering).mul(TSL.float(0.67).add(band.mul(0.26)).add(accent.mul(0.11)).sub(railing.mul(0.16)))
      const tint = TSL.mix(TSL.vec3(0.036, 0.063, 0.082), TSL.vec3(0.081, 0.099, 0.109), nightCell)
      const edge = TSL.min(TSL.fract(cell.mul(0.5)), TSL.vec2(1).sub(TSL.fract(cell.mul(0.5))))
      const seam = TSL.float(1).sub(TSL.smoothstep(0.01, 0.048, TSL.min(edge.x, edge.y)))
      const col = TSL.select(
        wall,
        TSL.mix(concrete, tint.mul(TSL.float(0.52).add(vSlab.x.mul(0.43))), glass),
        baseCol.mul(TSL.vec3(0.235, 0.281, 0.318)).mul(TSL.float(0.91).sub(detail.mul(seam).mul(0.24)).add(nightCell.mul(0.19)))
      )
      const windows = TSL.select(wall, TSL.mix(0.09, TSL.step(0.74, nightCell).mul(glass), detail), TSL.float(0))
      return TSL.vec4(col, windows)
    })()
    material.colorNode = computeWin.rgb
    material.emissiveNode = TSL.mix(TSL.vec3(1.0, 0.57, 0.24), TSL.vec3(0.52, 0.78, 1.0), vApt.z).mul(uTwilight).mul(computeWin.a).mul(0.71)
    material.customProgramCacheKey = () => 'hillside-districts-air'
    material.userData.uniforms = { twilight }
    return material
  }
  const material=new T.MeshLambertMaterial()
  material.onBeforeCompile=shader=>{
    shader.uniforms.twilight=twilight
    const common='varying vec4 apartments; varying vec2 slab; varying vec3 vPoint;\n'
    shader.vertexShader=common+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 dim=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      vPoint=(instanceMatrix*vec4(position,1.)).xyz;
      vec3 lot=instanceMatrix[3].xyz;
      float seed=fract(dot(lot.xz,vec2(.17631,.61026)));
      float axis=abs(normal.x)>.5 ? dim.z:dim.x;
      apartments=vec4(uv*vec2(max(2.,floor(axis*1.32)),max(1.,floor(dim.y*1.57))),seed,normal.y);
      slab=vec2(uv.y,dim.y);
    `)
    shader.fragmentShader=common+'uniform float twilight;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec2 cell=apartments.xy;
        vec2 footprint=fwidth(cell);
        float detail=1.-smoothstep(.38,1.34,max(footprint.x,footprint.y));
        vec2 window=abs(fract(cell)-.5);
        vec2 pane=1.-smoothstep(vec2(.197,.208)-footprint*.4,vec2(.337,.323)+footprint*.4,window);
        float glass=mix(.44,pane.x*pane.y,detail);
        float weathering=mix(.31,.76,smoothstep(.01,.72,slab.x));
        float accent=smoothstep(.16,.28,window.y)*detail;
        float railing=step(.69,fract(cell.y))*detail;
        float band=step(.44,fract(cell.x*.38+apartments.z));
        float nightCell=fract(sin(dot(floor(cell),vec2(5.11,13.53))+apartments.z*3.1)*651.1);
        float windows=0.;
        if(abs(apartments.w)<.5 && slab.y>1.5) {
          vec3 concrete=diffuseColor.rgb*weathering*(.67+.26*band+.11*accent-.16*railing);
          vec3 tint=mix(vec3(.036,.063,.082),vec3(.081,.099,.109),nightCell);
          diffuseColor.rgb=mix(concrete,tint*(.52+slab.x*.43),glass);
          windows=mix(.09,step(.74,nightCell)*glass,detail);
        } else {
          vec2 edge=min(fract(cell*.5),1.-fract(cell*.5));
          float seam=1.-smoothstep(.01,.048,min(edge.x,edge.y));
          diffuseColor.rgb*=vec3(.235,.281,.318)*(.91-.24*detail*seam+.19*nightCell);
        }
      `).replace('#include <emissivemap_fragment>', `
        #include <emissivemap_fragment>
        totalEmissiveRadiance+=mix(vec3(1.,.57,.24),vec3(.52,.78,1.),apartments.z)*twilight*windows*.71;
      `).replace('#include <fog_fragment>', `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          float range=distance(cameraPosition,vPoint);
          vec3 sun=vec3(0.,1.,0.);
          #if NUM_DIR_LIGHTS > 0
            sun=inverseTransformDirection(directionalLights[0].direction,viewMatrix);
          #endif
          // twilight tracks the evening transition. The fog density carries
          // the cloud cover used for the scene's dry-to-storm transition.
          float cloud=clamp((fogDensity-.00089-.00015*twilight)/.00124,0.,1.);
          vec2 climate=vec2(cloud,twilight);
          float night=smoothstep(.5,1.,twilight);
        #endif
        ${rangeFog}
      `)
  }
  material.customProgramCacheKey=()=>'hillside-districts-air'
  return material
}

function housing(twilight,shade) {
  const parts=[],trim=[]
  housingPlan((x,z,w,d,lo,hi,angle,tint,detail)=>{
    const matrix=new T.Matrix4().makeRotationY(-angle)
    matrix.scale(new T.Vector3(w,hi-lo,d))
    matrix.setPosition(x,(lo+hi)/2,z)
    const batch=detail?trim:parts
    batch.push([matrix,new T.Color(tint)])
  },shade)
  const bodies=parts.length
  parts.push(...trim)
  const mesh=new T.InstancedMesh(new T.BoxGeometry(),tenements(twilight),parts.length)
  for(let i=0;i<parts.length;i++) {
    mesh.setMatrixAt(i,parts[i][0])
    mesh.setColorAt(i,parts[i][1])
  }
  mesh.name='Hillside housing estates'
  mesh.userData.noReflection=true
  return {mesh,bodies}
}

export function districts(group,ortho,twilight,shade,field) {
  const {mesh,bodies}=housing(twilight,shade)
  if (globalThis.__ARENA_WEBGPU_RUNTIME__) field?.patch?.(mesh.material,'vPoint',true)
  else field?.patch(mesh.material,'vPoint',true)
  const all=mesh.count
  group.add(lowlands(ortho),mesh)
  return {setQuality(q){mesh.count=q===0?bodies:all}}
}
