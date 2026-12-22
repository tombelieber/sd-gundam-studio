import * as T from 'three'

// Draw only the visible sides of the nested panels. Narrow trolley poles,
// taxi roof signs and indicator boxes survive in the same instanced batch.
const sides=3, roof=4, front=16, rear=32, ends=front|rear, walls=sides|ends
const rubber=0x182126, glass=0x193344

function dingDing(box) {
  box(0,.46,0,.366,.792,1.696,0xffffff,1)
  box(0,.279,0,.373,.221,1.718,glass,.12,walls)
  box(0,.65,0,.374,.242,1.72,glass,.18,walls)
  box(0,.835,0,.383,.064,1.744,0xede5ce,0,walls|roof)
  box(0,.45,0,.379,.143,1.73,0xf6e7c5,0,walls)
  box(0,.794,0,.379,.029,1.73,0xe9e3d2,0,walls)
  for (const d of [-.872,.872]) {
    box(0,.44,d,.342,.093,.012,0x223f38,0,ends)
    box(0,.443,d,.204,.052,.016,0xffce7a,5,ends)
    box(0,.145,d,.098,.07,.024,0xffefaa,2,ends)
    box(0,.078,d,.34,.069,.033,0x262e2e,0,walls|roof)
    for (const x of [-.082,.082]) box(x,.491,d,.012,.55,.012,0x18362c,0,ends)
  }
  for (let i=-4;i<=4;i++) box(0,.487,i*.188,.38,.61,.019,0x22312d,0,sides)
  for (const d of [-.66,.65]) box(0,.26,d,.38,.368,.222,0x17372e,0,sides)
  box(0,.898,.55,.25,.12,.048,0xf9e5a4,.55)
  box(0,.907,0,.108,.08,.25,0x424437)
  // The trolley pole sweeps back from its pivot to the contact wire.
  box(0,1.07,-.274,.022,.297,.024,0x303b3d,0,walls,1,-.57)
  box(0,1.218,-.56,.064,.019,.118,0x253035)
  for (const z of [-.37,.37]) box(0,.068,z,.34,.125,.178,rubber,0,sides)
}

function doubleDecker(box) {
  box(0,.435,0,.49,.78,2.28,0xffffff,1)
  // Reuse the cabin and ad strips even in the compact LOD. The simple
  // sides and endcaps share the same far-vehicle submission.
  box(0,.263,0,.50,.174,2.292,0xc2d5db,12,sides)
  box(0,.642,0,.502,.234,2.294,0xc2d5db,12,sides)
  box(0,.642,0,.449,.234,2.294,0xbfc9cb,16,ends)
  box(0,.263,0,.445,.174,2.294,0xc3cdd2,17,front)
  box(0,.263,0,.445,.174,2.294,0xc3cdd2,18,rear)
  box(0,.641,0,.014,.241,2.302,0x19272d,0,ends)
  box(0,.078,0,.463,.035,2.302,0x303d44,0,ends)
  box(0,.844,.56,.32,.052,.30,0xffffff,1)
  box(0,.847,-.18,.35,.066,1.06,0x64717a)
  for (const zz of [-.48,.06]) {
    box(0,.881,zz,.24,.012,.25,0xc9d2d4,19,roof)
  }
  for (const s of [-1,1]) {
    box(s*.185,.795,1.148,.034,.022,.02,0xffb85c,2,front|roof)
    box(s*.185,.795,-1.148,.034,.022,.02,0xff2a14,2,rear|roof)
  }
  box(0,.129,-1.16,.105,.043,.04,0xffffff,10,rear)
  box(0,.435,0,.507,.131,2.108,0xffffff,8,sides)
  box(0,.432,0,.43,.107,2.324,0xffd290,9,ends)
  for (const z of [-.91,-.55,-.19,.17,.53,.89]) {
    box(0,.458,z,.506,.603,.026,0x222c31,0,sides)
  }
  for (const z of [-.858,-.55,.69]) box(0,.085,z,.512,.17,.17,rubber,7,sides)
}

function taxi(box) {
  box(0,.133,0,.36,.15,.926,0xffffff,1,walls|roof,.91)
  box(0,.077,0,.358,.038,.923,0x222a31,0,ends)
  box(0,.187,-.024,.355,.029,.523,0x8e999e,0,sides)
  box(0,.246,-.056,.342,.131,.618,glass,.022,sides,.61,-.028)
  box(0,.246,-.056,.342,.131,.618,0xb4cbdf,20,ends,.61,-.028)
  box(0,.252,-.086,.343,.116,.026,0x151e28,0,sides)
  box(0,.129,-.456,.11,.031,.009,0xe4b238,0,rear)
  box(0,.128,.456,.113,.042,.012,0x1c272d,0,front)
  box(0,.313,-.069,.303,.022,.385,0xe0e3dd,4,walls|roof,.96)
  box(0,.343,-.085,.123,.04,.071,0xfdf5e6,3,walls|roof)
  for (const z of [-.30,.29]) box(0,.064,z,.37,.128,.128,rubber,7,sides)
}

export function vehicleMesh(type,night,atlas) {
  const positions=[], colors=[], masks=[]
  const unit = new T.BoxGeometry().toNonIndexed()
  const body=unit.getAttribute('position'), uv=unit.getAttribute('uv'), tex=[]
  function box(x,y,z,w,h,d,rgb,paint=0,faces=walls|roof,taper=1,shear=0) {
    const color=new T.Color(rgb)
    for (let j=0;j<body.count;j++) {
      if (!(faces & (1<<Math.floor(j/6)))) continue
      const v=body.getY(j)
      const inset=v>0 && (rgb===glass || paint===20) ? 1-(1-taper)*.32 : 1
      positions.push(x+w*body.getX(j)*inset,y+h*v,z+v*shear+d*body.getZ(j)*(v>0?taper:1))
      tex.push(uv.getX(j),uv.getY(j))
      colors.push(color.r,color.g,color.b)
      masks.push(paint)
    }
  }
  const bus=type===1, tram=type===2
  if (tram) dingDing(box)
  else if (bus) doubleDecker(box)
  else taxi(box)
  const w=bus ? .17:.118, d=tram ? .88 : bus ? 1.14:.455
  if (!tram) for (const side of [-w,w]) {
    box(side,.138,d,.081,.052,.028,0xffe7b9,2,front|roof)
    box(side,.135,-d,.076,.062,.023,0xf70704,2,rear|roof)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(tex,2))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('paint',new T.Float32BufferAttribute(masks,1))
  geometry.computeVertexNormals()

  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  let material
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.needsUpdate = true
    const uNight = TSL.uniform(night?.value ?? 0)
    if (night) uNight.onUpdate(() => { uNight.value = night.value ?? 0; return uNight.value }, TSL.NodeUpdateType.OBJECT)
    const uAtlas = TSL.texture(atlas ?? dummy)
    const uReady = TSL.uniform(atlas ? 1 : 0)
    const paint = TSL.attribute('paint', 'float')
    const vLamp = TSL.varyingProperty('vec3', 'vFlLamp')
    const vPanel = TSL.vec3(TSL.uv(), paint).toVarying('vFlPanel')
    const vCol = TSL.varyingProperty('vec3', 'vFlCol')
    material = new WebGPU.MeshLambertNodeMaterial({ vertexColors: false })
    const origDiffuse = material.setupDiffuseColor
    if (typeof origDiffuse === 'function') {
      material.setupDiffuseColor = function setupDiffuseColorNoAutoInstance(builder) {
        const obj = builder.object, saved = obj?.instanceColor
        if (saved) obj.instanceColor = null
        try { return origDiffuse.call(this, builder) } finally { if (saved) obj.instanceColor = saved }
      }
    }
    material.positionNode = TSL.Fn((builder) => {
      const obj = builder.object
      const p = TSL.positionGeometry.toVar()
      const baseC = TSL.vertexColor().rgb
      const outC = baseC.toVar()
      const lamp = TSL.vec3(0).toVar()
      if (obj?.isInstancedMesh && obj.instanceMatrix) {
        let ic = TSL.vec3(1, 1, 1)
        if (obj.instanceColor) {
          const _cst = obj.userData._wgInstColorStorage || (obj.userData._wgInstColorStorage = new WebGPU.StorageBufferAttribute(obj.instanceColor.array, 1))
          const cb = TSL.storage(_cst, 'float', Math.max(obj.instanceColor.count * 3, 3)).toReadOnly()
          const bi = TSL.instanceIndex.mul(3)
          ic = TSL.vec3(cb.element(bi), cb.element(bi.add(1)), cb.element(bi.add(2)))
        }
        const nonRed = ic.r.lessThan(0.4).or(ic.g.greaterThan(0.12))
        TSL.If(paint.equal(3).and(nonRed), () => { p.y.subAssign(0.12) })
        TSL.If(paint.equal(1), () => { outC.mulAssign(ic) })
        TSL.If(paint.equal(2), () => { lamp.assign(baseC.mul(3)) })
        TSL.If(paint.equal(4).and(nonRed), () => { outC.assign(ic) })
        TSL.If(paint.equal(5), () => { lamp.assign(baseC) })
        TSL.If(paint.equal(3), () => {
          TSL.If(nonRed, () => { outC.assign(TSL.vec3(0.72)) }).Else(() => { lamp.assign(baseC.mul(0.8)) })
        })
        TSL.If(paint.greaterThan(0).and(paint.lessThan(1)), () => { lamp.assign(TSL.vec3(1.0, 0.75, 0.45).mul(paint)) })
        vCol.assign(outC); vLamp.assign(lamp)
        const _st = obj.userData._wgInstStorage || (obj.userData._wgInstStorage = new WebGPU.StorageBufferAttribute(obj.instanceMatrix.array, 16))
        const im = TSL.storage(_st, 'mat4', Math.max(obj.instanceMatrix.count, 1)).toReadOnly().element(TSL.instanceIndex)
        return im.mul(TSL.vec4(p, 1)).xyz
      }
      vCol.assign(outC); vLamp.assign(lamp)
      return p
    })()
    const FleetOut = TSL.struct({ col: 'vec3', em: 'vec3' })
    const res = TSL.Fn(() => {
      // Evaluate normalView unconditionally at top level so TSL never hoists
      // `normalView = NORMAL_normalView` inside the window-only `If` branch
      // (which otherwise leaves `normalView = vec3(0)` -> NaN lighting -> black car bodies).
      const nView = TSL.normalView.toVar()
      const vDir = TSL.normalize(TSL.positionView.negate()).toVar()
      const col = vCol.toVar()
      const em = vLamp.mul(TSL.float(0.025).add(uNight)).toVar()
      TSL.If(vPanel.z.greaterThan(7.5).and(uReady.greaterThan(0.5)), () => {
        const band = TSL.floor(vPanel.z.add(0.5)).sub(8.0)
        const luv = TSL.vec2(TSL.mix(0.012, 0.988, vPanel.x), TSL.float(1).sub(band.add(0.966).sub(vPanel.y.mul(0.932)).mul(0.0625)))
        col.mulAssign(uAtlas.sample(luv).level(0).rgb)
        const power = TSL.select(band.equal(1), 1.65, TSL.select(band.equal(4).or(band.equal(8)).or(band.equal(9)), 0.76, TSL.select(band.equal(12), 0.29, 0.062)))
        em.addAssign(col.mul(TSL.float(0.097).add(uNight)).mul(power))
      })
      TSL.If(vPanel.z.greaterThan(0.005).and(vPanel.z.lessThan(0.98)), () => {
        const fresnel = TSL.float(1).sub(TSL.abs(TSL.dot(nView, vDir)))
        em.addAssign(TSL.vec3(0.044, 0.088, 0.124).mul(TSL.float(0.22).add(fresnel)).mul(TSL.float(1).sub(uNight.mul(0.67))))
      })
      TSL.If(TSL.abs(vPanel.z.sub(5)).lessThan(0.1), () => {
        const cell = TSL.fract(vPanel.xy.mul(TSL.vec2(17, 4)))
        const led = TSL.step(0.24, cell.x).mul(TSL.step(0.21, cell.y)).mul(TSL.step(0.13, vPanel.x)).mul(TSL.step(vPanel.x, 0.89))
        col.assign(TSL.mix(TSL.vec3(0.012), col, led))
        em.mulAssign(TSL.float(0.1).add(led))
      })
      TSL.If(TSL.abs(vPanel.z.sub(7)).lessThan(0.1), () => {
        const r = TSL.length(vPanel.xy.sub(0.5))
        TSL.If(r.greaterThan(0.5), () => { TSL.Discard() })
        col.addAssign(TSL.vec3(0.176, 0.19, 0.196).mul(TSL.float(1).sub(TSL.smoothstep(0.18, 0.26, r))))
      })
      return FleetOut(col, em)
    })().toVar()
    material.colorNode = res.get('col')
    material.emissiveNode = res.get('em')
    material.userData.uniforms = { uRoadNight: night, uCabinAtlas: { value: atlas }, uCabinReady: { value: !!atlas } }
  } else {
    material = new T.MeshLambertMaterial({vertexColors:true})
    material.onBeforeCompile = shader => {
      shader.uniforms.uRoadNight=night
      shader.uniforms.uCabinAtlas={value:atlas}
      shader.uniforms.uCabinReady={value:!!atlas}
      shader.vertexShader = 'attribute float paint; varying vec3 vLamp,vPanel;\n'+shader.vertexShader
        .replace('#include <begin_vertex>',`
          #include <begin_vertex>
          if (paint == 3. && (instanceColor.r<.4 || instanceColor.g > .12)) transformed.y -= .12;
        `)
        .replace('#include <color_vertex>',`
          vColor = vec4(color,1.);
          vLamp = vec3(0.);
          vPanel=vec3(uv,paint);
          if (paint == 1.) vColor.rgb *= instanceColor;
          if (paint == 2.) vLamp = color * 3.;
          if (paint == 4. && (instanceColor.r<.4 || instanceColor.g>.12)) vColor.rgb=instanceColor;
          if (paint == 5.) vLamp=color;
          if (paint == 3.) {
            if (instanceColor.r<.4 || instanceColor.g > .12) {
              vColor = vec4(.72,.72,.72,1.);
            } else vLamp = color * .8;
          }
          if (paint > 0. && paint < 1.) vLamp = vec3(1.,.75,.45)*paint;
        `)
      shader.fragmentShader = 'uniform sampler2D uCabinAtlas; uniform bool uCabinReady; uniform float uRoadNight; varying vec3 vLamp,vPanel;\n'+shader.fragmentShader
        .replace('#include <emissivemap_fragment>',`
          totalEmissiveRadiance+=vLamp*(.025+uRoadNight);
          if (vPanel.z>7.5 && uCabinReady) {
            float band=floor(vPanel.z+.5)-8.;
            vec2 uv=vec2(mix(.012,.988,vPanel.x),1.-(band+.966-.932*vPanel.y)*.0625);
            diffuseColor.rgb*=texture2D(uCabinAtlas,uv).rgb;
            float power=band==1.?1.65:band==4.||band==8.||band==9.?.76:band==12.?.29:.062;
            totalEmissiveRadiance+=diffuseColor.rgb*(.097+uRoadNight)*power;
          }
          if (vPanel.z>.005 && vPanel.z<.98) {
            float fresnel=1.-abs(dot(normal,normalize(vViewPosition)));
            totalEmissiveRadiance+=vec3(.044,.088,.124)*(.22+fresnel)*(1.-uRoadNight*.67);
          }
          if (abs(vPanel.z-5.)<.1) {
            vec2 cell=fract(vPanel.xy*vec2(17.,4.));
            float led=step(.24,cell.x)*step(.21,cell.y)*step(.13,vPanel.x)*step(vPanel.x,.89);
            diffuseColor.rgb=mix(vec3(.012),diffuseColor.rgb,led);
            totalEmissiveRadiance*=.1+led;
          }
          if (abs(vPanel.z-7.)<.1) {
            float radius=length(vPanel.xy-.5);
            if (radius>.5) discard;
            diffuseColor.rgb+=vec3(.176,.19,.196)*(1.-smoothstep(.18,.26,radius));
          }
        `)
    }
  }
  const batch = new T.InstancedMesh(geometry,material,[416,96,32][type])
  batch.name = ['Harbour traffic','Double-decker buses','Island trams'][type]
  batch.userData.noReflection = true
  batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
  batch.setColorAt(0,new T.Color())
  batch.instanceColor.setUsage(T.DynamicDrawUsage)
  batch.frustumCulled = false
  batch.count=0
  return batch
}
