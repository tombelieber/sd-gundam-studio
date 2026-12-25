import * as T from 'three'
import {understorey} from './terrain-understorey.mjs'
import {mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'

// Every crown has volume. The centre, stem, uneven lobes and wind forces
// live in world space so the same branches show from the side and above.
function leaves(map,breeze,sunlight) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL } = rt
    const uSway = TSL.uniform(breeze.value)
    uSway.onUpdate(() => { uSway.value = breeze.value; return uSway.value }, TSL.NodeUpdateType.OBJECT)
    const uLight = TSL.uniform(sunlight.value)
    uLight.onUpdate(() => { uLight.value = sunlight.value; return uLight.value }, TSL.NodeUpdateType.OBJECT)
    const uFoliage = TSL.texture(map)
    const crown = TSL.attribute('crown', 'vec4')
    const occ = TSL.attribute('occlusion', 'vec2')
    const pos = TSL.positionGeometry
    const variant = TSL.fract(TSL.dot(crown.xz, TSL.vec2(0.21734, 0.38436)))
    const angle = variant.mul(6.283185)
    const ca = TSL.cos(angle), sa = TSL.sin(angle)
    const local0 = pos.mul(TSL.vec3(TSL.float(0.91).add(variant.mul(0.21)), TSL.float(0.84).sub(variant.mul(0.14)), TSL.float(0.81).add(variant.mul(0.16))))
    const limb = TSL.dot(local0, TSL.vec3(3.9, 5.7, 2.79)).add(angle)
    const local = local0.mul(TSL.float(0.99).add(TSL.sin(limb).mul(0.16))).toVar()
    const lx = ca.mul(local.x).sub(sa.mul(local.z))
    const lz = sa.mul(local.x).add(ca.mul(local.z))
    const attachment = TSL.smoothstep(-0.54, 0.65, local.y)
    const gust = TSL.sin(uSway.z.add(TSL.dot(crown.xz, TSL.vec2(0.17, -0.079)))).add(TSL.cos(uSway.z.mul(3.2).add(limb)).mul(0.38))
    const windXZ = uSway.xy.mul(gust).mul(attachment)
    const transformed = crown.xyz.add(TSL.vec3(lx.add(windXZ.x), local.y, lz.add(windXZ.y)).mul(crown.w))
    const vCoord = crown.xyz.add(pos.mul(crown.w)).toVarying('canopyCoord')
    const vAxis = pos.toVarying('leafAxis')
    const grade = uLight.y.div(TSL.max(TSL.length(uLight.xz), 0.001))
    const slope = TSL.mix(occ.y, occ.x, TSL.smoothstep(-0.48, 0.48, uLight.x))
    const shadow = TSL.smoothstep(grade.sub(0.08), grade.add(0.18), slope).mul(uLight.w)
    const vLight = TSL.mix(0.31, 1.16, TSL.smoothstep(-0.58, 0.76, pos.y)).mul(TSL.float(1).sub(shadow.mul(0.56))).toVarying('foliageLight')
    const material = new rt.WebGPU.MeshLambertNodeMaterial({ vertexColors: false })
    material.positionNode = transformed
    material.customProgramCacheKey = () => 'peak-hardwoods-v3'
    material.colorNode = TSL.Fn(() => {
      const fCross = TSL.cross(TSL.dFdx(vCoord), TSL.dFdy(vCoord))
      const fLen = TSL.length(fCross)
      const lAxis = TSL.normalize(vAxis)
      const fAxisRaw = fCross.div(TSL.max(fLen, 1e-10))
      const fAxis = fAxisRaw.mul(TSL.select(TSL.dot(fAxisRaw, lAxis).lessThan(0), -1.0, 1.0))
      const nBlend = TSL.normalize(TSL.mix(lAxis, fAxis, TSL.step(1e-10, fLen).mul(0.8)))
      const a0 = TSL.pow(TSL.max(TSL.abs(nBlend), TSL.vec3(1e-4)), TSL.vec3(4.0))
      const axes = a0.div(TSL.dot(a0, TSL.vec3(1.0)))
      const p = vCoord.mul(0.183)
      const branch = uFoliage.sample(p.zy).mul(axes.x).add(uFoliage.sample(p.xz).mul(axes.y)).add(uFoliage.sample(p.xy).mul(axes.z))
      const q0 = vCoord.mul(0.347)
      const q = TSL.vec3(
        q0.x.mul(0.666667).add(q0.y.mul(-0.666667)).add(q0.z.mul(0.333333)),
        q0.x.mul(0.333333).add(q0.y.mul(0.666667)).add(q0.z.mul(0.666667)),
        q0.x.mul(0.666667).add(q0.y.mul(0.333333)).add(q0.z.mul(-0.666667))
      ).add(TSL.vec3(0.37, 0.61, 0.19))
      const oN = TSL.vec3(
        nBlend.x.mul(0.666667).add(nBlend.y.mul(-0.666667)).add(nBlend.z.mul(0.333333)),
        nBlend.x.mul(0.333333).add(nBlend.y.mul(0.666667)).add(nBlend.z.mul(0.666667)),
        nBlend.x.mul(0.666667).add(nBlend.y.mul(0.333333)).add(nBlend.z.mul(-0.666667))
      )
      const oW0 = TSL.pow(TSL.max(TSL.abs(oN), TSL.vec3(1e-4)), TSL.vec3(4.0))
      const oW = oW0.div(TSL.dot(oW0, TSL.vec3(1.0)))
      const leaf = uFoliage.sample(q.zy).mul(oW.x).add(uFoliage.sample(q.xz).mul(oW.y)).add(branch.mul(oW.z))
      const coverage = branch.a.mul(0.73).add(leaf.a.mul(0.23)).add(leaf.b.mul(0.09))
      const fine = TSL.float(1).sub(TSL.smoothstep(100.0, 360.0, TSL.length(TSL.positionView)))
      const edge = TSL.float(1).sub(TSL.max(0.0, TSL.dot(TSL.normalize(TSL.normalView), TSL.normalize(TSL.positionView.negate()))))
      TSL.If(coverage.lessThan(TSL.mix(0.09, 0.42, fine).add(edge.mul(0.42))), () => { TSL.Discard() })
      const density = TSL.float(0.026).add(branch.r.mul(0.72)).add(leaf.r.mul(0.67)).add(leaf.b.mul(0.16))
      return TSL.vertexColor().rgb.mul(density.mul(density)).mul(vLight).mul(TSL.mix(TSL.vec3(0.87, 0.99, 1.08), TSL.vec3(1.15, 1.02, 0.77), branch.g))
    })()
    material.userData.uniforms = { sway: breeze, lightDir: sunlight, foliageMap: { value: map } }
    material.addEventListener('dispose', () => map.dispose())
    return material
  }
  const material=new T.MeshLambertMaterial({vertexColors:true})
  const fields='varying vec3 canopyCoord,leafAxis; varying float foliageLight;\n'
  material.onBeforeCompile=shader=>{
    shader.uniforms.sway=breeze
    shader.uniforms.lightDir=sunlight
    shader.uniforms.foliageMap={value:map}
    shader.vertexShader=fields+
      'attribute vec4 crown; attribute vec2 occlusion; uniform vec4 sway,lightDir;\n'+shader.vertexShader
        .replace('#include <beginnormal_vertex>',`
          #include <beginnormal_vertex>
          float variant=fract(dot(crown.xz,vec2(.21734,.38436)));
          float angle=6.283185*variant;
          mat2 bearing=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
          objectNormal.xz=bearing*objectNormal.xz;
          objectNormal.y+=.24;
        `)
        .replace('#include <begin_vertex>',`
          #include <begin_vertex>
          vec3 local=position*vec3(.91+.21*variant,.84-.14*variant,.81+.16*variant);
          float limb=dot(local,vec3(3.9,5.7,2.79))+angle;
          local*=.99+.16*sin(limb);
          local.xz=bearing*local.xz;
          float attachment=smoothstep(-.54,.65,local.y);
          float gust=sin(sway.z+dot(crown.xz,vec2(.17,-.079)))+.38*cos(3.2*sway.z+limb);
          local.xz+=sway.xy*gust*attachment;
          transformed=crown.xyz+crown.w*local;
          canopyCoord=crown.xyz+crown.w*position;
          leafAxis=position;
          float grade=lightDir.y/max(length(lightDir.xz),.001);
          float slope=mix(occlusion.y,occlusion.x,smoothstep(-.48,.48,lightDir.x));
          float shadow=smoothstep(grade-.08,grade+.18,slope)*lightDir.w;
          foliageLight=mix(.31,1.16,smoothstep(-.58,.76,position.y))*(1.-shadow*.56);
        `)
    shader.fragmentShader=fields+'uniform sampler2D foliageMap;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        // Blend the triangle normal into radial weights to avoid streaks on vertical crown faces.
        vec3 fCross = cross(dFdx(canopyCoord), dFdy(canopyCoord));
        float fLen = length(fCross);
        vec3 lAxis = normalize(leafAxis);
        vec3 fAxis = fCross / max(fLen, 1e-10);
        fAxis *= dot(fAxis, lAxis) < 0.0 ? -1.0 : 1.0;
        vec3 nBlend = normalize(mix(lAxis, fAxis, step(1e-10, fLen) * 0.8));
        vec3 axes = pow(max(abs(nBlend), vec3(1e-4)), vec3(4.0));
        axes /= dot(axes, vec3(1.0));
        vec3 p = canopyCoord * 0.183;
        vec4 branch = texture2D(foliageMap, p.zy) * axes.x + texture2D(foliageMap, p.xz) * axes.y + texture2D(foliageMap, p.xy) * axes.z;
        mat3 obl = mat3(0.666667, 0.333333, 0.666667, -0.666667, 0.666667, 0.333333, 0.333333, 0.666667, -0.666667);
        vec3 q = obl * (canopyCoord * 0.347) + vec3(0.37, 0.61, 0.19);
        vec3 oW = pow(max(abs(obl * nBlend), vec3(1e-4)), vec3(4.0));
        oW /= dot(oW, vec3(1.0));
        vec4 leaf = texture2D(foliageMap, q.zy) * oW.x + texture2D(foliageMap, q.xz) * oW.y + branch * oW.z;
        float coverage=branch.a*.73+leaf.a*.23+leaf.b*.09;
        float fine=1.-smoothstep(100.,360.,length(vViewPosition));
        float edge=1.-max(0.,dot(normalize(vNormal),normalize(vViewPosition)));
        if(coverage < mix(.09,.42,fine)+edge*.42) discard;
        float density=.026+branch.r*.72+leaf.r*.67+leaf.b*.16;
        diffuseColor.rgb*=density*density*foliageLight;
        diffuseColor.rgb*=mix(vec3(.87,.99,1.08),vec3(1.15,1.02,.77),branch.g);
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        normal=normalize(normal+mat3(viewMatrix)*vec3(branch.r-.5,leaf.r-.5,leaf.b-.5)*.56);
      `)
  }
  material.customProgramCacheKey=()=>'peak-hardwoods-v3'
  material.addEventListener('dispose',()=>map.dispose())
  return material
}

function shell() {
  const shape=new T.IcosahedronGeometry(1,0)
  shape.deleteAttribute('uv')
  // Flat face normals split every corner. Weld before rebuilding normals
  // to share twelve shaded vertices across all twenty leaf triangles.
  shape.deleteAttribute('normal')
  const solid=mergeVertices(shape)
  solid.computeVertexNormals()
  const g=new T.InstancedBufferGeometry()
  g.setIndex(solid.index)
  g.setAttribute('position',solid.attributes.position)
  g.setAttribute('normal',solid.attributes.normal)
  return g
}

// Cull small spatial groups on the CPU before dispatching the instance
// buffer. Copy only when a tile enters or leaves view, never per-frame.
export function canopyMesh(crowns,colors,shade,map,sunlight) {
  const breeze={value:new T.Vector4()}
  const g=shell(), count=crowns.length/4
  const material=leaves(map,breeze,sunlight)
  const patches=new Map()
  for(let i=0;i<count;i++) {
    const x=crowns[i*4],z=crowns[i*4+2]
    const a=Math.floor(x/48),b=Math.floor(z/48)
    const id=a+128*b
    if(!patches.has(id)) patches.set(id,{sites:[],min:Infinity,max:-Infinity,a,b})
    const tile=patches.get(id),y=crowns[i*4+1]
    tile.sites.push(i)
    tile.min=Math.min(tile.min,y)
    tile.max=Math.max(tile.max,y)
  }
  const layout=[['crown',4],['color',3],['occlusion',2]].map(([name,width])=>{
    const src=new Float32Array(count*width)
    const attr=new T.InstancedBufferAttribute(new Float32Array(src.length),width)
    attr.setUsage(T.DynamicDrawUsage)
    g.setAttribute(name,attr)
    return {src,attr,width}
  })
  let offset=0
  const patchList=[]
  for(const tile of patches.values()) {
    tile.from=offset
    tile.visible=-1
    tile.sphere=new T.Sphere(new T.Vector3(tile.a*48+24,(tile.min+tile.max)*.5,tile.b*48+24),
      Math.hypot(36,(tile.max-tile.min)*.5)+6)
    for(const i of tile.sites) {
      const k=i*4,x=crowns[k],y=crowns[k+1],z=crowns[k+2]
      for(let u=0;u<4;u++) layout[0].src[offset*4+u]=crowns[k+u]
      for(let u=0;u<3;u++) layout[1].src[offset*3+u]=colors[i*3+u]
      layout[2].src[offset*2]=shade.horizon(x,z,y,.957,-.289)
      layout[2].src[offset*2+1]=shade.horizon(x,z,y,-.917,.399)
      offset++
    }
    tile.count=offset-tile.from
    delete tile.sites
    patchList.push(tile)
  }
  patches.clear()
  const posSrc=layout[0].src, posArr=layout[0].attr.array, posAttr=layout[0].attr
  const colSrc=layout[1].src, colArr=layout[1].attr.array, colAttr=layout[1].attr
  const shdSrc=layout[2].src, shdArr=layout[2].attr.array, shdAttr=layout[2].attr
  const mesh=new T.Mesh(g,material)
  const detail=understorey(breeze,sunlight)
  mesh.add(detail.mesh)
  mesh.name='Peak canopy'
  mesh.frustumCulled=false
  mesh.userData.noReflection=true
  const clip=new T.Matrix4(), frustum=new T.Frustum()
  let quality=2, dirty=true, baseN=0, prevOut=0
  function setQuality(q) {
    quality=q
    dirty=true
    posArr.set(posSrc)
    colArr.set(colSrc)
    shdArr.set(shdSrc)
    g.instanceCount=q===0 ? Math.floor(count*.36) : count
  }
  setQuality(2)
  return {
    mesh,setQuality,
    surveyPeak(active, id = 17) {
      detail.surveyPeak(active, id)
      dirty=true
    },
    update(t,camera,weather) {
      breeze.value.set((weather?.windX??1)*.008,(weather?.windZ??0)*.012,t*1.68,0)
      clip.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      frustum.setFromProjectionMatrix(clip)
      const camPos=camera.position
      const fraction=quality===0 ? .36 : quality===1 ? .71 : 1
      for(let i=0;i<patchList.length;i++) {
        const tile=patchList[i]
        const range=tile.sphere.distanceToPoint(camPos)
        let visible=0
        if(range<820 && frustum.intersectsSphere(tile.sphere)) {
          const lod=range<260 ? 1 : range<440 ? .75 : range<625 ? .5 : .25
          visible=Math.ceil(tile.count*lod*fraction)
        }
        if(visible!==tile.visible) {tile.visible=visible; dirty=true}
      }
      if(!dirty && detail.eye.distanceToSquared(camPos)<36) return
      const fullRebuild=dirty
      dirty=false
      if(fullRebuild) {
        let n=0
        for(let i=0;i<patchList.length;i++) {
          const tile=patchList[i]
          const vis=tile.visible
          if(!vis) continue
          const from=tile.from
          let s4=from*4, d4=n*4
          let s3=from*3, d3=n*3
          let s2=from*2, d2=n*2
          for(let k=0;k<vis;k++) {
            posArr[d4++]=posSrc[s4++]
            posArr[d4++]=posSrc[s4++]
            posArr[d4++]=posSrc[s4++]
            posArr[d4++]=posSrc[s4++]
            colArr[d3++]=colSrc[s3++]
            colArr[d3++]=colSrc[s3++]
            colArr[d3++]=colSrc[s3++]
            shdArr[d2++]=shdSrc[s2++]
            shdArr[d2++]=shdSrc[s2++]
          }
          n+=vis
        }
        baseN=n
        detail.resetTouches()
        const out=detail.update(layout,patchList,camera,quality,baseN)
        prevOut=out
        posAttr.clearUpdateRanges()
        posAttr.addUpdateRange(0,out*4)
        posAttr.needsUpdate=out>0
        colAttr.clearUpdateRanges()
        colAttr.addUpdateRange(0,out*3)
        colAttr.needsUpdate=out>0
        shdAttr.clearUpdateRanges()
        shdAttr.addUpdateRange(0,out*2)
        shdAttr.needsUpdate=out>0
        g.instanceCount=out
        mesh.visible=out>0
        return
      }
      const prev=detail.restoreTouches(posArr,posSrc,colArr,colSrc)
      const out=detail.update(layout,patchList,camera,quality,baseN)
      const cur=detail.lastDirtyBounds
      const tailMax=prevOut>out?prevOut:out
      const hasTail=tailMax>baseN
      const minPos=Math.min(prev.minPos,cur.minPos,hasTail?baseN:Infinity)
      const maxPos=Math.max(prev.maxPos,cur.maxPos,hasTail?tailMax-1:-1)
      posAttr.clearUpdateRanges()
      if(maxPos>=minPos && out>0) {
        posAttr.addUpdateRange(minPos*4,(maxPos-minPos+1)*4)
        posAttr.needsUpdate=true
      }
      const minCol=Math.min(prev.minCol,cur.minCol,hasTail?baseN:Infinity)
      const maxCol=Math.max(prev.maxCol,cur.maxCol,hasTail?tailMax-1:-1)
      colAttr.clearUpdateRanges()
      if(maxCol>=minCol && out>0) {
        colAttr.addUpdateRange(minCol*3,(maxCol-minCol+1)*3)
        colAttr.needsUpdate=true
      }
      shdAttr.clearUpdateRanges()
      if(hasTail && out>0) {
        shdAttr.addUpdateRange(baseN*2,(tailMax-baseN)*2)
        shdAttr.needsUpdate=true
      }
      prevOut=out
      g.instanceCount=out
      mesh.visible=out>0
    }
  }
}
