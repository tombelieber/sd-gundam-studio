import * as T from 'three'
import {population,travel} from './crowd-paths.mjs'
import {figures, bone, dye} from './crowd-tailor.mjs'
import {animator, wardrobe, width} from './crowd-motion.mjs'
import {shadows} from './crowd-shade.mjs'
import {shopLight} from './roads-lighting.mjs'

function garments(texture,lighting) {
  const rt = globalThis.__ARENA_WEBGPU_RUNTIME__ || null
  if (rt) {
    const { TSL, WebGPU } = rt
    const dummy = new WebGPU.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dummy.magFilter = dummy.minFilter = WebGPU.LinearFilter; dummy.needsUpdate = true
    const uSync = (box, fb) => { const n = TSL.uniform(box?.value ?? fb); if (box) n.onUpdate(() => { n.value = box.value ?? fb; return n.value }, TSL.NodeUpdateType.OBJECT); return n }
    const texSync = (box) => { const n = TSL.texture(box?.value ?? dummy); const prev = n.update !== WebGPU.Node.prototype.update ? n.update.bind(n) : null; if (box) n.onUpdate((f) => { n.value = box.value ?? dummy; return prev?.(f) }, TSL.NodeUpdateType.OBJECT); return n }
    const uNeon = texSync(lighting.uRoadNeon)
    const uRect = uSync(lighting.uRoadRect, new T.Vector4(0, 0, 1, 1))
    const uShops = uSync(lighting.uRoadShops, 0)
    const uDusk = uSync(lighting.streetDusk, 0)
    const uPeople = TSL.texture(texture)
    const panel = TSL.attribute('panel', 'vec2')
    const vTailor = TSL.varyingProperty('vec4', 'vCwTailor')
    const vBody = TSL.positionGeometry.toVarying('vCwBody')
    const vStreet = TSL.varyingProperty('vec2', 'vCwStreet')
    const vCol = TSL.varyingProperty('vec3', 'vCwCol')
    const vCwNorm = TSL.varyingProperty('vec3', 'vCwNorm')
    const pose = (i) => TSL.textureLoad(uPeople, TSL.ivec2(i, TSL.instanceIndex))
    const drapeZ = (p) => {
      const l = pose(3 * bone.count + dye.trousers).a
      const r = pose(3 * bone.count + dye.leather).a
      return TSL.max(0.0, p.y.negate()).mul(TSL.mix(l, r, TSL.smoothstep(-0.076, 0.076, p.x))).mul(0.74)
    }
    const mat = new WebGPU.MeshStandardNodeMaterial({
      vertexColors: false, roughness: 0.78, metalness: 0.018, envMapIntensity: 0.55, side: T.DoubleSide
    })
    mat.positionNode = TSL.Fn(() => {
      const part = TSL.int(panel.x).mul(3)
      const a = pose(part), b = pose(part.add(1)), c = pose(part.add(2))
      const origin = TSL.vec3(a.w, b.w, c.w)
      const pLocal = TSL.positionGeometry
      const size = TSL.vec3(TSL.dot(a.xyz, a.xyz), TSL.dot(b.xyz, b.xyz), TSL.dot(c.xyz, c.xyz))
      const ns = TSL.normalGeometry.div(TSL.max(size, TSL.vec3(1e-5)))
      const rotN = a.xyz.mul(ns.x).add(b.xyz.mul(ns.y)).add(c.xyz.mul(ns.z))
      vCwNorm.assign(TSL.select(size.x.equal(0.0), TSL.vec3(0, 1, 0), rotN))
      const tr = origin.add(a.xyz.mul(pLocal.x)).add(b.xyz.mul(pLocal.y)).add(c.xyz.mul(pLocal.z)).toVar()
      const pal = pose(TSL.int(3 * bone.count).add(TSL.int(panel.y)))
      vCol.assign(TSL.vertexColor().rgb.mul(pal.rgb))
      vTailor.assign(TSL.vec4(panel, pose(3 * bone.count).a, pal.a))
      TSL.If(part.equal(0).and(pLocal.y.lessThan(0.105)), () => {
        const coat = pose(3 * bone.hem).xyz
        TSL.If(TSL.dot(coat, coat).greaterThan(0), () => {
          const taper = TSL.float(0.58).add(TSL.smoothstep(-0.025, 0.105, pLocal.y).mul(0.42))
          const s = pLocal.mul(TSL.vec3(taper, 1, taper))
          tr.assign(TSL.select(panel.y.equal(1), origin, origin.add(a.xyz.mul(s.x)).add(b.xyz.mul(s.y)).add(c.xyz.mul(s.z))))
        })
      }).ElseIf(part.equal(3 * bone.hem), () => {
        tr.addAssign(c.xyz.mul(drapeZ(pLocal)))
      }).ElseIf(part.equal(3 * bone.leg).or(part.equal(3 * (bone.leg + 3))), () => {
        const ih = TSL.int(3 * bone.hem)
        const x = pose(ih).toVar(), y = pose(ih.add(1)).toVar(), z = pose(ih.add(2)).toVar()
        const isCoat = TSL.dot(x.xyz, x.xyz).greaterThan(0.0)
        TSL.If(isCoat.not(), () => { x.assign(pose(0)); y.assign(pose(1)); z.assign(pose(2)) })
        TSL.If(isCoat.or(pLocal.y.greaterThan(-0.21)), () => {
          const sz = TSL.max(TSL.vec3(TSL.dot(x.xyz, x.xyz), TSL.dot(y.xyz, y.xyz), TSL.dot(z.xyz, z.xyz)), TSL.vec3(1e-5))
          const delta = tr.sub(TSL.vec3(x.w, y.w, z.w))
          const local = TSL.vec3(TSL.dot(delta, x.xyz), TSL.dot(delta, y.xyz), TSL.dot(delta, z.xyz)).div(sz)
          const fold = TSL.select(isCoat, drapeZ(local), TSL.float(0))
          const radial = TSL.vec2(local.x, local.z.sub(fold))
          const radius = TSL.length(radial.div(TSL.vec2(0.169, 0.126)))
          const under = TSL.select(isCoat, TSL.smoothstep(-0.362, -0.247, local.y), TSL.smoothstep(-0.17, -0.074, local.y))
          const push = TSL.float(1).sub(TSL.float(1).div(TSL.max(1.0, radius))).mul(under)
          tr.subAssign(x.xyz.mul(radial.x).add(z.xyz.mul(radial.y)).mul(push))
        })
      })
      vStreet.assign(tr.xz)
      return tr
    })()
    const vm3 = TSL.mat3(TSL.modelViewMatrix.element(0).xyz, TSL.modelViewMatrix.element(1).xyz, TSL.modelViewMatrix.element(2).xyz)
    mat.normalNode = TSL.normalize(vm3.mul(vCwNorm))
    const lineBandAA = (d, w, fw) => {
      const aa = TSL.max(0.00073, fw)
      return TSL.float(1).sub(TSL.smoothstep(w.sub(aa), w.add(aa), TSL.abs(d)))
    }
    const CrowdOut = TSL.struct({ col: 'vec3', em: 'vec3' })
    const res = TSL.Fn(() => {
      const col = vCol.toVar()
      const p = vBody
      const joint = TSL.floor(vTailor.x.add(0.5))
      const d = TSL.floor(vTailor.y.add(0.5))
      const st = TSL.floor(vTailor.z.add(0.5))
      const fwBody = TSL.fwidth(p).toVar()
      const fwPx = TSL.max(fwBody.x, fwBody.y).toVar()
      const aa = TSL.length(fwBody)
      const close = TSL.float(1).sub(TSL.smoothstep(0.025, 0.09, aa))
      TSL.If(close.greaterThan(0.001), () => {
        const fabric = TSL.float(1).toVar(), seam = TSL.float(0).toVar()
        const drape = p.y.add(TSL.sin(p.x.mul(14).sub(p.y.mul(18))).mul(0.014)).add(TSL.cos(p.z.mul(34).add(p.y.mul(14))).mul(0.009))
        TSL.If(d.lessThan(1.5).or(d.equal(12).and(st.notEqual(2))), () => {
          const fold = TSL.sin(drape.mul(129).add(TSL.sin(p.x.mul(37).add(p.y.mul(19)).add(TSL.cos(p.y.mul(12)).mul(2.5))).mul(3)))
          fabric.subAssign(TSL.select(d.equal(1), 0.11, 0.077).mul(TSL.max(0, fold)).mul(TSL.float(1).sub(TSL.smoothstep(0.009, 0.025, aa))))
          fabric.mulAssign(TSL.float(0.96).add(TSL.sin(p.y.mul(60).add(p.x.mul(24))).mul(0.052)))
          TSL.If(d.equal(1), () => {
            fabric.mulAssign(TSL.float(0.94).add(TSL.sin(p.z.mul(78).add(p.y.mul(16))).mul(0.064)))
            seam.addAssign(lineBandAA(p.z, TSL.float(0.002), fwBody.z).mul(0.31))
          }).ElseIf(d.equal(0).and(st.equal(2)), () => {
            const stripe = TSL.fract(drape.mul(14).add(0.21))
            fabric.mulAssign(TSL.float(1).sub(lineBandAA(stripe.sub(0.5).div(14), TSL.float(0.006), fwBody.y).mul(0.39)))
          })
        })
        TSL.If(joint.equal(0).and(d.equal(0)), () => {
          const panelAbs = TSL.abs(p.x)
          const chest = TSL.step(0.09, p.z).mul(TSL.step(0.132, p.y))
          TSL.If(st.equal(1), () => {
            seam.addAssign(chest.mul(lineBandAA(p.x, TSL.float(0.004), fwBody.x)).mul(0.53))
            const btn = TSL.length(TSL.vec2(p.x, TSL.fract(p.y.mul(11.4).add(0.13)).div(11.4).sub(0.043)))
            fabric.addAssign(chest.mul(lineBandAA(btn, TSL.float(0.005), fwPx)).mul(0.78))
            const sq = TSL.max(TSL.abs(p.x.sub(0.094)), TSL.abs(p.y.sub(0.364)))
            seam.addAssign(chest.mul(lineBandAA(sq.sub(0.044), TSL.float(0.002), fwPx)).mul(0.31))
          }).ElseIf(st.equal(3).or(st.equal(4)), () => {
            const cord = panelAbs.sub(0.048).sub(TSL.sin(p.y.mul(42)).mul(0.005))
            seam.addAssign(chest.mul(lineBandAA(p.x, TSL.float(0.008), fwBody.x)).mul(0.88))
            fabric.addAssign(chest.mul(lineBandAA(p.x, TSL.float(0.002), fwBody.x)).mul(0.45))
            fabric.addAssign(chest.mul(lineBandAA(cord, TSL.float(0.003), fwBody.x)).mul(TSL.step(0.347, p.y)).mul(0.63))
            seam.addAssign(TSL.step(0.07, p.z).mul(lineBandAA(panelAbs.add(p.y.mul(0.48)).sub(0.189), TSL.float(0.006), fwPx)).mul(TSL.step(0.046, p.y)).mul(TSL.step(p.y, 0.175)).mul(0.55))
          })
          fabric.mulAssign(TSL.float(1).sub(lineBandAA(p.y.sub(0.004), TSL.float(0.008), fwBody.y).mul(0.21)))
        })
        TSL.If(joint.equal(1).and(d.equal(3)).and(p.z.greaterThan(0.03)), () => {
          const cheek = TSL.length(TSL.vec2(TSL.abs(p.x).sub(0.044), p.y.add(0.029)))
          const orbital = TSL.length(TSL.vec2(TSL.abs(p.x).sub(0.032), p.y.sub(0.001).mul(1.7)))
          const nose = TSL.length(TSL.vec2(p.x, p.y.add(0.04)))
          col.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(1.0, 0.83, 0.8), TSL.float(1).sub(TSL.smoothstep(0.008, 0.032, cheek))))
          seam.addAssign(TSL.float(1).sub(TSL.smoothstep(0.002, 0.024, orbital)).mul(0.23))
          seam.addAssign(TSL.float(1).sub(TSL.smoothstep(0.006, 0.016, nose)).mul(0.18))
          TSL.If(p.z.greaterThan(0.087), () => {
            const mouth = TSL.length(TSL.vec2(p.x, p.y.add(0.062).sub(TSL.smoothstep(0, 0.02, TSL.abs(p.x)).mul(0.004)).mul(3)))
            col.mulAssign(TSL.mix(TSL.vec3(1), TSL.vec3(0.88, 0.57, 0.53), TSL.float(1).sub(TSL.smoothstep(0.011, 0.023, mouth))))
            seam.addAssign(TSL.float(1).sub(TSL.smoothstep(0.006, 0.022, mouth)).mul(0.25))
          })
        })
        TSL.If(d.equal(5), () => {
          const ang = TSL.atan(p.x, p.z)
          fabric.mulAssign(TSL.float(0.94).sub(TSL.smoothstep(0.988, 1.0, TSL.cos(ang.mul(8))).mul(0.21)).add(TSL.cos(ang.mul(16)).mul(0.088)))
        })
        TSL.If(d.equal(4), () => {
          fabric.mulAssign(TSL.float(0.93).add(TSL.cos(p.x.mul(490).add(p.y.mul(17)).add(TSL.sin(p.z.mul(111)))).mul(0.13).mul(TSL.float(1).sub(TSL.smoothstep(0.003, 0.018, aa)))))
        })
        col.mulAssign(TSL.mix(1.0, fabric.mul(TSL.float(1).sub(TSL.min(seam, 0.92))), close))
      })
      const em = TSL.vec3(0).toVar()
      // Evaluate normalView & normalWorld unconditionally before the dusk-only If
      // so daytime pedestrians never get uninitialized vec3(0) normals (black silhouettes).
      const nView = TSL.normalView.toVar()
      const nWorld = TSL.normalWorld.toVar()
      const vDir = TSL.normalize(TSL.positionView.negate()).toVar()
      TSL.If(uShops.greaterThan(0.5).and(uDusk.greaterThan(0.01)), () => {
        const uv = vStreet.add(nWorld.xz.mul(0.58)).sub(uRect.xy).div(uRect.zw)
        const b = TSL.min(uv, TSL.vec2(1).sub(uv))
        const glow = uNeon.sample(uv).level(0).rgb.mul(TSL.smoothstep(0, 0.006, TSL.min(b.x, b.y)))
        const rim = TSL.pow(TSL.float(1).sub(TSL.abs(TSL.dot(nView, vDir))), 3.0)
        const varnish = TSL.select(d.equal(5).or(d.equal(10)), 0.22, 0.043)
        em.addAssign(glow.mul(uDusk).mul(col.mul(0.94).add(rim.mul(varnish))))
      })
      return CrowdOut(col, em)
    })()
    mat.colorNode = res.get('col')
    mat.emissiveNode = res.get('em')
    mat.userData.uniforms = { ...lighting, people: { value: texture } }
    return mat
  }
  const mat = new T.MeshStandardMaterial({
    vertexColors:true, roughness:.78, metalness:.018, envMapIntensity:.55, side:T.DoubleSide
  })
  mat.onBeforeCompile = program => {
    Object.assign(program.uniforms,lighting,{people:{value:texture}})
    program.vertexShader = /* glsl */`
      uniform highp sampler2D people;
      varying vec4 tailoring;
      varying vec3 bodyLocal;
      varying vec2 crowdStreet;
      attribute vec2 panel;
      vec4 pose(int i) { return texelFetch(people,ivec2(i,gl_InstanceID),0); }
      float drapeZ(vec3 p){
        float l=pose(`+ (3*bone.count+dye.trousers) +`).a;
        float r=pose(`+ (3*bone.count+dye.leather) +`).a;
        return max(0.,-p.y)*mix(l,r,smoothstep(-.076,.076,p.x))*.74;
      }
    ` + program.vertexShader
      .replace('#include <color_vertex>', /* glsl */`
        #include <color_vertex>
        vec4 palette=pose(`+3*bone.count+` + int(panel.y));
        vColor.rgb *= palette.rgb;
        tailoring=vec4(panel,pose(`+3*bone.count+`).a,palette.a);
        bodyLocal=position;
      `)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        #include <beginnormal_vertex>
        int part=int(panel.x)*3;
        vec4 a=pose(part), b=pose(part+1), c=pose(part+2);
        mat3 suit=mat3(a.xyz,b.xyz,c.xyz);
        vec3 size=vec3(dot(a.xyz,a.xyz),dot(b.xyz,b.xyz),dot(c.xyz,c.xyz));
        objectNormal=suit*(objectNormal/max(size,vec3(.00001)));
        if(size.x==0.) objectNormal=vec3(0.,1.,0.);
      `)
      .replace('#include <begin_vertex>', /* glsl */`
        vec3 origin=vec3(a.w,b.w,c.w);
        vec3 transformed=suit*position+origin;
        if(part==0 && position.y<.105){
          vec3 coat=pose(`+3*bone.hem+`).xyz;
          if(dot(coat,coat)>0.) {
            // Fit the shirt inside the moving lower layer.
            float taper=.58+.42*smoothstep(-.025,.105,position.y);
            transformed=panel.y==1. ? origin : origin+suit*(position*vec3(taper,1.,taper));
          }
        }else if(part==`+3*bone.hem+`){
          transformed += c.xyz*drapeZ(position);
        }else if(part==`+3*bone.leg+` || part==`+3*(bone.leg+3)+`){
          // Compress the hidden portion of each trouser leg in the
          // moving garment's local frame during the knee's forward sweep.
          int i=`+3*bone.hem+`;
          vec4 x=pose(i),y=pose(i+1),z=pose(i+2);
          bool coat=dot(x.xyz,x.xyz)>0.;
          if(!coat){ x=pose(0); y=pose(1); z=pose(2); }
          if(coat || position.y>-.21) {
            mat3 skirt=mat3(x.xyz,y.xyz,z.xyz);
            vec3 size=vec3(dot(x.xyz,x.xyz),dot(y.xyz,y.xyz),dot(z.xyz,z.xyz));
            vec3 delta=transformed-vec3(x.w,y.w,z.w);
            vec3 local=(delta*skirt)/size;
            float fold=coat ? drapeZ(local) : 0.;
            vec2 radial=vec2(local.x,local.z-fold);
            float radius=length(radial/vec2(.169,.126));
            float under=coat ? smoothstep(-.362,-.247,local.y) : smoothstep(-.17,-.074,local.y);
            transformed -= skirt*vec3(radial.x,0.,radial.y)*(1.-1./max(1.,radius))*under;
          }
        }
        crowdStreet=transformed.xz;
      `)
    program.fragmentShader = shopLight + `
      uniform float streetDusk;
      varying vec4 tailoring;
      varying vec3 bodyLocal;
      varying vec2 crowdStreet;
      float lineBand(float d,float width){
        float aa=max(.00073,fwidth(d));
        return 1.-smoothstep(width-aa,width+aa,abs(d));
      }
    ` + program.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 p=bodyLocal;
        float joint=floor(tailoring.x+.5);
        float dye=floor(tailoring.y+.5);
        float style=floor(tailoring.z+.5);
        float aa=length(fwidth(bodyLocal));
        float closeDetail=1.-smoothstep(.025,.09,aa);
        if(closeDetail>.001){
          // Uneven bands and folds run around the sleeve rather than
          // staying in screen space as the wearer swings their arm.
          float seam=0.;
          float fabric=1.;
          float drape=p.y+.014*sin(p.x*14.-p.y*18.)+.009*cos(p.z*34.+p.y*14.);
          if(dye<1.5 || (dye==12. && style!=2.)) {
            float fold=sin(129.*drape+3.*sin(p.x*37.+p.y*19.+2.5*cos(p.y*12.)));
            float weight=dye==1. ? .11 : .077;
            fabric-=weight*max(0.,fold)*(1.-smoothstep(.009,.025,aa));
            fabric*=.96+.052*sin(p.y*60.+p.x*24.);
            if(dye==1.) {
              fabric*=.94+.064*sin(p.z*78.+p.y*16.);
              seam+=.31*lineBand(p.z,.002);
            }else if(dye==0.&&style==2.){
              float stripe=fract(drape*14.+.21);
              fabric*=1.-.39*lineBand((stripe-.5)/14.,.006);
            }
          }
          if(joint==.0 && dye==.0){
            float panel=abs(p.x);
            float chest=step(.09,p.z)*step(.132,p.y);
            if(style==1.) {
              seam+=.53*chest*lineBand(p.x,.004);
              float button=length(vec2(p.x,fract(p.y*11.4+.13)/11.4-.043));
              fabric+=.78*chest*lineBand(button,.005);
              float square=max(abs(p.x-.094),abs(p.y-.364));
              seam+=.31*chest*lineBand(square-.044,.002);
            }else if(style==3. || style==4.){
              float cord = panel-.048-.005*sin(p.y*42.);
              seam+=.88*chest*lineBand(p.x,.008);
              fabric+=chest*lineBand(p.x,.002)*.45;
              fabric+=chest*lineBand(cord,.003)*step(.347,p.y)*.63;
              seam+=.55*step(.07,p.z)*lineBand(panel+.48*p.y-.189,.006)*step(.046,p.y)*step(p.y,.175);
            }
            fabric *= 1.-.21*lineBand(p.y-.004,.008);
          }
          if(joint==1. && dye==3. && p.z>.03) {
            // Cheek colour and eyelids follow the face in local space.
            float cheek=length(vec2(abs(p.x)-.044,p.y+.029));
            float orbital=length(vec2(abs(p.x)-.032,(p.y-.001)*1.7));
            float nose=length(vec2(p.x,p.y+.04));
            diffuseColor.rgb*=mix(vec3(1.),vec3(1.,.83,.8),1.-smoothstep(.008,.032,cheek));
            seam+=.23*(1.-smoothstep(.002,.024,orbital));
            seam+=.18*(1.-smoothstep(.006,.016,nose));
            if(p.z>.087) {
              float mouth=length(vec2(p.x,(p.y+.062-.004*smoothstep(.0,.02,abs(p.x)))*3.));
              diffuseColor.rgb*=mix(vec3(1.),vec3(.88,.57,.53),1.-smoothstep(.011,.023,mouth));
              seam+=.25*(1.-smoothstep(.006,.022,mouth));
            }
          }
          if(dye==5.) {
            float angle=atan(p.x,p.z);
            float gore=cos(angle*8.);
            fabric*=.94-.21*smoothstep(.988,1.,gore)+.088*cos(angle*16.);
          }
          if(dye==4.){
            fabric*=.93+.13*cos(p.x*490.+17.*p.y+sin(p.z*111.))*(1.-smoothstep(.003,.018,aa));
          }
          diffuseColor.rgb*=mix(1.,fabric*(1.-min(seam,.92)),closeDetail);
        }
      `)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if(uRoadShops>.5 && streetDusk>.01){
          // The same shop lights warm passing coats and sheen the rain
          // canopies as they move through the pools of sign light.
          vec3 n=inverseTransformDirection(normal,viewMatrix);
          vec3 glow=streetIrradiance(crowdStreet+n.xz*.58);
          float rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
          float varnish=(dye==5. || dye==10.) ? .22 : .043;
          totalEmissiveRadiance+=glow*streetDusk*(diffuseColor.rgb*.94+rim*varnish);
        }
      `)
  }
  return mat
}

function batch(group,detailed,capacity,shade,lighting) {
  const data = new Float32Array(capacity * width * 4)
  const texture = new T.DataTexture(data,width,capacity,T.RGBAFormat,T.FloatType)
  const dress = animator(data)
  const g = figures(detailed)
  const mesh = new T.Mesh(g,garments(texture,lighting))
  mesh.name = detailed ? 'Walkers · street' : 'Walkers · distance'
  mesh.frustumCulled=false
  mesh.receiveShadow=true
  mesh.raycast=()=>{}
  group.add(mesh)
  return {
    draw(list,start,end,t,weather) {
      const n = Math.min(capacity,end-start)
      mesh.visible = n>0
      g.instanceCount = n
      if (!n) return
      for (let i=0;i<n;i++) {
        const p=list[start+i]
        p.colors ??= wardrobe(p.seed,p.style)
        const open=dress(i,p,p.at,t,weather,p.shelter)
        shade.add(p,open,data,i*4*width+(bone.leg+2)*12)
      }
      mesh.material.roughness=.83-.23*weather.wet
      texture.needsUpdate=true
    },
    dispose(){ texture.dispose() }
  }
}

function footTraffic(group) {
  const spots = population()
  for (const site of spots) {
    const r=site.route
    site.x = r.x+r.dx*r.length*.5
    site.z = r.z+r.dz*r.length*.5
    site.radius = r.length*.5 + 4
    for (const p of site.people) {
      p.at={}
      p.colors=null
      p.shelter = r.name==='Pier' || r.name==='Footbridge'
    }
  }
  group.userData.noReflection=true
  return spots
}

function depthOrder(a,b) { return a.distance-b.distance }
const CROWD_DISTANCE = [20,38,62]
const DETAIL_LIMIT2 = [2.5**2,5**2,7**2]
const CROWD_CAP = [34,82,144]

export function crowds(scene) {
  const group = new T.Group()
  group.name = 'Victoria Harbour · shore leave'
  group.visible = false
  scene.add(group)
  const spots = footTraffic(group)
  const shade=shadows(group,144)
  const lighting={
    uRoadNeon:{value:null},uRoadRect:{value:new T.Vector4(0,0,1,1)},
    uRoadShops:{value:0},streetDusk:{value:0}
  }
  const detail=batch(group,true,32,shade,lighting)
  const distant=batch(group,false,144,shade,lighting)
  const screen = new T.Frustum(), matrix = new T.Matrix4()
  const ball = new T.Sphere(new T.Vector3(),.302)
  const visible = []
  let quality = 2
  return {
    setQuality(q){quality=q},
    update(t,dt,camera,weather,state,me) {
      // Ambient people never enter the simulation, lock-on search, weapon
      // raycasts or matches. Skip the entire system above their visible range.
      group.visible=false
      if (state?.flight !== true ||
        (me && Math.abs(me.x)<48 && Math.abs(me.z)<64)) return
      const {x,y,z} = camera.position
      const distance = CROWD_DISTANCE[quality]
      if (y>distance) return
      screen.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse), camera.coordinateSystem)
      visible.length=0
      for(const site of spots) {
        const {route,people,radius}=site
        if ((site.x-x)**2+(site.z-z)**2 > (distance+radius)**2) continue
        for(const p of people) {
          const at=travel(route,p,t,p.at)
          ball.center.set(at.x,at.y+.18,at.z)
          p.distance = camera.position.distanceToSquared(ball.center)
          if (p.distance > distance*distance || !screen.intersectsSphere(ball)) continue
          // Give the chassis and its feet clear space on low passes.
          if (me && me.y < .24 && (me.x-at.x)**2+(me.z-at.z)**2 < 1.38) continue
          visible.push(p)
        }
      }
      if (!visible.length) return
      group.visible=true
      const field=scene.userData.neonMap
      const lit=!!(field?.texture && field.rect?.[2]>0 && field.rect?.[3]>0)
      lighting.uRoadShops.value=+lit
      lighting.uRoadNeon.value=lit ? field.texture : null
      if (lit) lighting.uRoadRect.value.fromArray(field.rect)
      lighting.streetDusk.value=weather.night+.19*weather.rain
      visible.sort(depthOrder)
      const limit = DETAIL_LIMIT2[quality]
      const count = Math.min(visible.length,CROWD_CAP[quality])
      let near=0
      while (near<count && near<32 && visible[near].distance<=limit) near++
      detail.draw(visible,0,near,t,weather)
      distant.draw(visible,near,count,t,weather)
      shade.flush(weather)
    },
    dispose() {
      scene.remove(group)
      detail.dispose()
      distant.dispose()
      for (const mesh of group.children) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
    }
  }
}
