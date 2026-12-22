import * as T from 'three'
import { boxes } from './map.mjs'
import { coverAtlas, rect, tile } from './cover-atlas.mjs'

const white=0xffffff, metal=0xadbac0, dark=0x25323b, charcoal=0x3c4d55, yellow=0xefb957
const cargoPaint = [0x49849a,0x547c8b,0xbb5c3f,0x548993,0x689ca0,0x3f6884]
const pair = [-1,1]
const turns = [[1,0],[0,1],[-1,0],[0,-1]]

// A quad belongs to exactly one batch. Keep hard normals at each fold of
// the corrugated walls, and inset the UVs so the atlas survives minification.
function batch() {
  const points=[], colors=[], uvs=[], indices=[]
  const rgb = new T.Color()
  function quad(a,b,c,d,tint,id=tile.steel,u0=0,u1=1) {
    const n=points.length/3
    points.push(...a,...b,...c)
    if(c!==d) points.push(...d)
    rgb.set(tint)
    for(let i=0;i<(c===d?3:4);i++) colors.push(rgb.r,rgb.g,rgb.b)
    const [x,y,w,h]=rect(id)
    const left=(x+4+u0*(w-8))/2048, right=(x+4+u1*(w-8))/2048
    const bottom=1-(y+h-4)/2048, top=1-(y+4)/2048
    uvs.push(left,bottom,right,bottom,right,top)
    if (c!==d) uvs.push(left,top)
    indices.push(n,n+1,n+2)
    if(c!==d) indices.push(n,n+2,n+3)
  }
  function geometry() {
    const geometry = new T.BufferGeometry()
    geometry.setAttribute('position', new T.Float32BufferAttribute(points,3))
    geometry.setAttribute('color', new T.Float32BufferAttribute(colors,3))
    geometry.setAttribute('uv', new T.Float32BufferAttribute(uvs,2))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  return {quad,geometry}
}

// Work in facade coordinates, +X right and +Z outward.
function face(shell,lights,x,y,z,turn) {
  const [cos,sin]=turns[turn%4]
  const p=(u,v,w)=>[x+cos*u+sin*w,y+v,z+cos*w-sin*u]
  function panel(cx,cy,d,w,h,color,id,glow=false) {
    const a=cx-w/2, b=cx+w/2, l=cy-h/2, t=cy+h/2
    const target=glow?lights:shell
    target.quad(p(a,l,d),p(b,l,d),p(b,t,d),p(a,t,d),color,id)
  }
  function box(cx,cy,cz,w,h,d,color,id=tile.steel,lid=tile.steel) {
    const a=cx-w/2, b=cx+w/2, l=cy-h/2, t=cy+h/2, f=cz+d/2, r=cz-d/2
    panel(cx,cy,f,w,h,color,id)
    shell.quad(p(b,l,r),p(a,l,r),p(a,t,r),p(b,t,r),color)
    shell.quad(p(b,l,f),p(b,l,r),p(b,t,r),p(b,t,f),color)
    shell.quad(p(a,l,r),p(a,l,f),p(a,t,f),p(a,t,r),color)
    shell.quad(p(a,t,f),p(b,t,f),p(b,t,r),p(a,t,r),color,lid)
    shell.quad(p(a,l,r),p(b,l,r),p(b,l,f),p(a,l,f),color)
  }
  function pipe(u,l,d,length,r,color) {
    const at=(i,v)=>p(u+r*Math.sin(Math.PI*i/4),v,d+r*Math.cos(Math.PI*i/4))
    for(let i=0;i<8;i++) shell.quad(at(i,l),at(i+1,l),at(i+1,l+length),at(i,l+length),color)
  }
  return {panel,box,p,pipe}
}

function cargo(shell,lights,b,i) {
  const shift=b.w>b.d?1:0
  for(let layer=0;layer<b.h/4;layer++) {
    const paint=cargoPaint[(i+layer*3)%cargoPaint.length]
    const y=layer*4
    for(let j=0;j<4;j++) {
      const {panel,box,p,pipe}=face(shell,lights,b.x,y,b.z,j+shift)
      const end=j%2===0, d=end?6:3, w=end?6:12
      if (end) {
        panel(0,2,5.76,5.72,3.77,paint,j===0?tile.doors:tile.back)
        for(const u of [-2.42,-.47,.47,2.42]) {
          pipe(u,.17,5.83,3.66,.047,metal)
          for(const v of [.37,1.2,2.95,3.59]) box(u,v,5.83,.19,.098,.155,charcoal)
          box(u-Math.sign(u)*.22,1.13,5.913,.52,.08,.07,metal)
        }
        for(const s of pair) {
          box(s*2.855,2,5.84,.22,3.98,.25,paint)
          for(const v of [.15,3.85]) box(s*2.837,v,5.86,.30,.28,.28,metal,tile.casting)
          for(const v of [.77,2.03,3.18]) box(s*2.64,v,5.91,.45,.125,.088,metal,tile.hinge)
        }
        box(0,2,5.78,.07,3.8,.085,dark)
        for(const u of [-.85,.85]) box(u,1.14,5.945,.29,.125,.078,charcoal,tile.hinge)
      } else {
        const rib=(u,y,d)=>p((u-.5)*11.58,y,d)
        const profile=[0,.10,.42,.52,1]
        const v=[2.82,2.936,2.936,2.82,2.82]
        for(let k=0;k<20;k++) for(let m=0;m<4;m++) {
          const u0=(k+profile[m])/20, u1=(k+profile[m+1])/20
          shell.quad(rib(u0,.13,v[m]),rib(u1,.13,v[m+1]),rib(u1,3.87,v[m+1]),
            rib(u0,3.87,v[m]),paint,tile.side,u0,u1)
        }
        for(const u of [-3.6,3.6]) panel(u,.18,2.995,1.12,.17,dark)
        panel(-4.84,3.25,2.951,1.09,.49,white,tile.ident)
      }
      for (const h of [.135,3.865]) box(0,h,d-.142,w-.19,.22,.224,paint)
      if(j===0) {
        box(0,.095,0,5.93,.19,11.92,dark)
        box(0,3.92,0,5.93,.16,11.92,paint,tile.steel,tile.lid)
      }
    }
  }
}

function bunker(shell,lights,b,index) {
  for(let j=0;j<4;j++) {
    const {panel,box,p,pipe}=face(shell,lights,b.x,0,b.z,j)
    const half=(j%2?b.d:b.w)/2, d=(j%2?b.w:b.d)/2
    const u=half-.68, f=d-.19
    // Clipped structural corners meet the sloped edges of the roof.
    panel(0,3.56,f,2*u,7.12,white,index)
    shell.quad(p(u,0,f),p(half-.19,0,d-.68),p(half-.19,7.12,d-.68),p(u,7.12,f),0xb4baba)
    shell.quad(p(-u,7.12,f),p(u,7.12,f),p(u-.41,8,d-1.09),p(-u+.41,8,d-1.09),0xe0dfd4,tile.roof)
    const apex=p(u-.41,8,d-1.09)
    shell.quad(p(u,7.12,f),p(half-.19,7.12,d-.68),apex,apex,metal)
    box(0,.32,f,2*u,.63,.26,charcoal,tile.trim)
    box(0,7.02,f,2*u,.117,.19,metal)
    for(const s of pair) {
      box(s*(u-.14),3.7,f,.22,6.7,.19,metal)
      pipe(s*3.3,.44,f+.07,5.91,.063,0x9ca9a8)
      for(const h of [1,3.1,5.2,6.35]) box(s*3.3,h,f+.075,.21,.11,.18,charcoal)
    }
    box(0,5.95,f+.032,3.6,.67,.14,0x828689,tile.grille)
    for(const u of [-1.76,-.6,.6,1.76]) box(u,5.95,f+.077,.067,.69,.12,metal)
    box(0,6.325,f+.055,3.68,.096,.225,metal)
    if(j===1 || j===3) {
      panel(0,2.48,f+.016,5,3.83,white,tile.shutter)
      box(0,.41,f+.115,5,.24,.074,dark)
      box(0,2.66,f+.04,5,.088,.034,charcoal)
      box(0,.83,f+.04,5,.14,.043,metal,tile.trim)
      box(-3.34,1.68,f+.102,.74,.62,.165,white,tile.control)
      for(const s of pair) {
        box(s*2.54,2.1,f+.065,.28,4.19,.21,metal)
        panel(s*2.54,.83,f+.173,.25,1.16,yellow,tile.trim)
      }
      box(0,4.34,f+.061,5.39,.49,.22,charcoal)
      box(0,4.61,f+.068,5.53,.137,.245,metal)
      panel(0,4.34,f+.179,1.87,.16,0xffdda7,0,true)
    } else {
      box(0,2.49,f+.014,5.1,3.31,.11,0x838688,tile.trim)
      for (const s of pair) {
        box(s*1.24,2.5,f+.077,2.22,3,.095,white,tile.exhaust)
      }
      panel(0,4.34,f+.108,2.7,.16,white,tile.hazard)
      if ((j===0) === (index%2===0)) {
        // A ladder for the roof inspection hatch. The rails sit just proud
        // of the panel, leaving the collision envelope unchanged.
        const center=u-.99
        for(const s of pair) pipe(center+s*.38,.5,f+.126,6.51,.042,metal)
        for(let k=0;k<15;k++) box(center,.7+k*.445,f+.12,.83,.06,.087,metal)
      }
    }
    panel(u-.42,6.81,f+.077,.24,.13,0xff6140,0,true)
    if(j===0) {
      shell.quad(p(1.09-half,8,d-1.09),p(half-1.09,8,d-1.09),
        p(half-1.09,8,1.09-d),p(1.09-half,8,1.09-d),0xbec4c2,tile.roof)
      for(const s of pair) {
        box(s*2.4,7.985,.74,2,.09,5.6,metal,tile.trim,tile.exhaust)
      }
    }
  }
}

function barrier(shell,lights,b) {
  const {box}=face(shell,lights,b.x,0,b.z,0)
  box(0,.21,0,b.w,.42,2,charcoal)
  box(0,1.25,0,b.w-.14,2,1.5,metal)
  box(0,2.21,0,b.w,.18,1.61,yellow,tile.trim)
  for(const j of [0,2]) {
    const side=face(shell,lights,b.x,0,b.z,j)
    side.panel(0,1.28,.76,b.w-.43,1.74,white,tile.barrier)
    for(const s of pair) {
      side.box(s*(b.w/2-.72),1.17,.82,.33,1.87,.28,charcoal,tile.trim)
      side.panel(s*(b.w/2-.72),1.64,.972,.17,.18,0xffae4b,0,true)
    }
  }
}

// Retain every silhouette and the big painted markings from across the
// harbour. Leave out the folded ribs, latch bars, beacons and contact shadows.
function distant(shell,b,i,index) {
  const cargo=b.kind==='cargo', bunker=b.kind==='bunker'
  const rows=cargo ? b.h/4 : 1
  let color
  for(let row=0;row<rows;row++) {
    color=cargo ? cargoPaint[(i+row*3)%cargoPaint.length] : white
    for(let j=0;j<4;j++) {
      const {panel,p}=face(shell,null,b.x,b.h*row/rows,b.z,j)
      const width=j%2?b.d:b.w, depth=(j%2?b.w:b.d)/2
      const id=cargo ? (width===6?tile.doors:tile.side) : bunker ? index : tile.barrier
      panel(0,b.h/rows/2,depth,width,b.h/rows,color,id)
      if(bunker) panel(0,2.3,depth+.03,5.2,4.1,white,j%2?tile.shutter:tile.exhaust)
      if(j===0 && row===rows-1) {
        const w=width/2, d=depth, h=b.h/rows
        shell.quad(p(-w,h,d),p(w,h,d),p(w,h,-d),p(-w,h,-d),color,cargo?tile.lid:tile.roof)
      }
    }
  }
}

function contact() {
  const points=[],colors=[],indices=[]
  const ring=16
  for(const b of boxes) {
    const n=points.length/3
    for(const [r,alpha] of [[.08,.93],[.64,.74],[.91,.4],[1.5,.115],[2.2,0]]) {
      for(const [j,[x,z]] of [[-1,1],[1,1],[1,-1],[-1,-1]].entries()) {
        for(let i=0;i<4;i++) {
          const a=Math.PI*(1-j/2-i/6)
          points.push(b.x+x*(b.w/2-.67)+r*Math.cos(a),.032,b.z+z*(b.d/2-.67)+r*Math.sin(a))
          colors.push(.004,.008,.015,alpha)
        }
      }
    }
    for(let j=0;j<4*ring;j++) {
      const a=n+j,b=j%ring===ring-1?a-ring+1:a+1
      indices.push(a,a+ring,b+ring,a,b+ring,b)
    }
  }
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,4))
  geometry.setIndex(indices)
  return new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}))
}

export function coverGeometry() {
  const shell=batch(), lights=batch(), far=batch()
  let index=0
  for (const [i,b] of boxes.entries()) {
    distant(far,b,i,index)
    if (b.kind==='cargo') cargo(shell,lights,b,i)
    if (b.kind==='bunker') bunker(shell,lights,b,index++)
    if (b.kind==='barrier') barrier(shell,lights,b)
  }
  return {close:shell.geometry(),far:far.geometry(),lights:lights.geometry()}
}

export function cover(scene) {
  const {close,far,lights}=coverGeometry()
  const texture=coverAtlas()
  const coat=new T.MeshStandardMaterial({vertexColors:true,map:texture,roughness:.66,metalness:.23,side:T.DoubleSide})
  const trim=new T.MeshBasicMaterial({vertexColors:true})
  const structure=new T.Mesh(close,coat), glow=new T.Mesh(lights,trim)
  const shadow=contact()
  const breaches=scene.userData.breachField
  breaches?.mesh(structure)
  breaches?.patch(trim)
  breaches?.patch(shadow.material)
  shadow.userData.noReflection=true
  structure.castShadow=structure.receiveShadow=true
  const group=new T.Group()
  group.name='Harbour terminal'
  group.add(structure,glow,shadow)
  scene.add(group)
  let distance=164
  return {
    setQuality(value) { distance=[110,135,164][value] ?? 164 },
    update(t,dt,camera,weather={}) {
      const {wet=0,night=0}=weather
      const near=camera.position.lengthSq() < (distance+(glow.visible?12:0))**2
      structure.geometry=near?close:far
      shadow.visible=glow.visible=near
      coat.roughness=.66-.37*wet
      coat.color.setScalar(1-.18*wet)
      trim.color.setScalar(1.9+night*3)
    },
    dispose() {
      scene.remove(group)
      structure.customDepthMaterial?.dispose()
      for(const resource of [close,far,lights,coat,trim,shadow.geometry,shadow.material,texture]) {
        resource.dispose()
      }
    }
  }
}
