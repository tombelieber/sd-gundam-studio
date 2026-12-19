import * as T from 'three'
import { terrainHeight } from './terrain-height.mjs'
import { roadLegend, signAtlas } from './roads-lettering.mjs'
import { sportsGround } from './roads-sports.mjs'
import { transitFurniture } from './roads-stops.mjs'
import { kerbs, railMask } from './roads-kerbs.mjs'
import { portals } from './roads-portals.mjs'

// Position lamps and the wet pavement directly beneath them from one plan.
export function lightingPlan({path,length,elevated,lanes,speed}) {
  if (lanes<2 || speed<1 || length<14) return null
  const interval = elevated ? 9:16
  const start = (path[0].z * 19 % 3)+7
  return {interval,start,last:Math.floor((length-1.5-start)/interval)}
}

// Lightweight silhouettes stay in a single batch. All local axes follow
// the source alignment. A single solid at each tunnel mouth closes the view.
export function streetscape(group,network,night,bulbs,trams,transit,clock) {
  const positions=[],colors=[],lamps=[],labels=[]
  const atlas=signAtlas()
  let x,y,z,dx,dz
  function origin(px,py,pz,ux,uz) {
    x=px; y=py; z=pz; dx=ux; dz=uz
  }
  function vec(along,height,across) {
    return [x+along*dx+across*dz,y+height,z+along*dz-across*dx]
  }
  const color=new T.Color()
  function face(a,b,c,d,tint,glow=0,label=-1) {
    if (label===-2) {
      labels.push(-2,0,-2,1,-3,1,-3,1,-3,0,-2,0)
    } else if (label<0 || !atlas) {
      labels.push(-1,0,-1,0,-1,0,-1,0,-1,0,-1,0)
    } else {
      const t=1-label/16-.001, b=t-.0605
      labels.push(.999,b,.999,t,.001,t,.001,t,.001,b,.999,b)
    }
    positions.push(...a,...b,...c,...c,...d,...a)
    color.setHex(tint)
    for(let i=0;i<6;i++) {
      colors.push(color.r,color.g,color.b)
      lamps.push(glow)
    }
  }
  function sign(u,v,l,w,h,tint,glow=0) {
    face(vec(u,v,l),vec(u,v+h,l),vec(u,v+h,l+w),vec(u,v,l+w),tint,glow)
  }
  for (const [px,pz,angle,count] of portals) {
    origin(px,terrainHeight(px,pz)+.05,pz,Math.cos(angle),Math.sin(angle))
    const r=count*.33+.066
    sign(.37,0,-r,2*r,1.11,0x13191c)
    face(vec(-.08,0,-r),vec(.38,0,-r),vec(.38,0,r),vec(-.08,0,r),0x3b4346)
    face(vec(0,1.14,-r),vec(.44,1.14,-r),vec(.44,1.14,r),vec(0,1.14,r),0x9ea39e)
    // The inset below the fascia stays behind the crown, even when viewed
    // from above and behind the ramp on a low pass.
    face(vec(.44,1.14,-r),vec(2.3,0,-r),vec(2.3,0,r),vec(.44,1.14,r),0x78847d)
    for (const u of [.62,1,1.38,1.76,2.14]) {
      const h=1.16-(u-.44)*(1.14/1.86)
      face(vec(u,h,-r),vec(u+.05,h-.03,-r),vec(u+.05,h-.03,r),vec(u,h,r),0xa5ada7)
    }
    sign(0,.99,-r,r*2,.15,0xc7c5ae)
    for(const side of [r,-r]) {
      face(vec(-.52,0,side),vec(0,1.14,side),vec(.44,1.14,side),vec(2.3,0,side),0x878980)
      sign(0,0,side-.05,.1,1.14,0xc7c5ae)
    }
    for(let j=0;j<count;j++) {
      const mid=-r+2*r*(j+.5)/count
      sign(-.015,1,mid-.097,.194,.127,0x2a353d)
      sign(-.018,1.026,mid-.052,.104,.07,0x43e1ad,.78)
    }
  }

  for (const road of network) {
    const plan=lightingPlan(road)
    if (!plan) continue
    const {path,length,width,elevated,lanes,speed}=road
    const {interval}=plan
    let next=plan.start
    for (let i=1;i<path.length;i++) {
      const p=path[i-1], b=path[i]
      const ux=(b.x-p.x)/(b.s-p.s), uz=(b.z-p.z)/(b.s-p.s)
      for (;next<=b.s && next<length-1.5; next+=interval) {
        const u=next-p.s, ax=p.x+ux*u, az=p.z+uz*u
        if (Math.abs(ax)>505 || Math.abs(az)>405) continue
        origin(ax,p.y+(b.y-p.y)*u/(b.s-p.s),az,ux,uz)
        const r=width/2+.036
        sign(0,0,r-.017,.034,1.72,0x5b6870)
        face(vec(-.017,0,r),vec(.017,0,r),vec(.017,1.72,r),vec(-.017,1.72,r),0x636e75)
        sign(0,1.686,r-.38,.38,.034,0x687780)
        face(vec(-.07,1.672,r-.38),vec(.07,1.672,r-.38),vec(.07,1.672,r-.21),vec(-.07,1.672,r-.21),0xffdeb0,3)
        bulbs.push(vec(0,1.682,r-.30))
        if (!elevated || next>10 || length<25 || speed<2) continue
        sign(0,0,-r+.061,.038,1.72,0x5b6870)
        face(vec(-.017,0,-r+.08),vec(.017,0,-r+.08),vec(.017,1.72,-r+.08),vec(-.017,1.72,-r+.08),0x636e75)
        sign(0,1.36,-r+0.08,2*r-.08,.436,0x597078)
        const panel=lanes>=3 ? 0x136452:0x285e86
        sign(-.02,1.389,-r+.11,2*r-.14,.381,panel)
        const name=roadLegend(road)
        if (name>=0) {
          const inset=Math.max(-r+.12,-.89)
          face(vec(-.026,1.558,inset),vec(-.026,1.758,inset),
            vec(-.026,1.758,-inset),vec(-.026,1.558,-inset),panel,.09,name)
        }
        // Directional chevrons remain legible on the flight camera.
        for(let j=0;j<lanes;j++) {
          const m=(j+.5)*width/lanes-width/2
          const tip=vec(-.027,1.413,m),base=vec(-.027,1.444,m)
          for(const side of [-.098,.098]) {
            face(tip,vec(-.027,1.49,m+side),vec(-.027,1.52,m+side),base,0xe2f0f1)
          }
          sign(-.027,1.442,m-.016,.032,.108,0xf2f6f6)
        }
      }
    }
  }
  const batch={origin,vec,face,sign,bulbs}
  transitFurniture(transit,trams,batch)
  kerbs(transit.rails,batch)
  sportsGround(batch)
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geo.setAttribute('lettering',new T.Float32BufferAttribute(labels,2))
  geo.setAttribute('lamp',new T.Float32BufferAttribute(lamps,1))
  geo.computeVertexNormals()
  const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uRoadNight=night
    shader.uniforms.uSignalTime=clock
    shader.uniforms.uLegend={value:atlas}
    shader.vertexShader='attribute vec2 lettering; varying vec2 vLegend; attribute float lamp; varying float vLamp; uniform float uSignalTime;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        vLegend=lettering;
        vLamp=lamp;
        if (lamp<0.) {
          float phase=mod(-lamp-1.,20.);
          float cycle=mod(uSignalTime+phase,18.);
          float activeLight=cycle<8.4 ? 2. : cycle<10. ? 1. : 0.;
          vLamp=abs(floor((-lamp-1.)*.05)-activeLight)<.5 ? -2. : -1.;
        }
      `)
    shader.fragmentShader='uniform sampler2D uLegend; varying vec2 vLegend; uniform float uRoadNight; varying float vLamp;\n'+shader.fragmentShader
      .replace('#include <emissivemap_fragment>',`
        ${railMask}
        if(vLegend.x>=0.) {
          float white=texture2D(uLegend,vLegend).r;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.93,.98,1.),white);
          totalEmissiveRadiance+=vec3(white)*(.12+.35*uRoadNight);
        }
        if(vLamp<0.) {
          if (vLamp< -1.5) totalEmissiveRadiance+=diffuseColor.rgb*(1.6+uRoadNight);
          else diffuseColor.rgb*=.048;
        } else totalEmissiveRadiance+=diffuseColor.rgb*vLamp*uRoadNight;
      `)
  }
  if (atlas) mat.addEventListener('dispose',()=>atlas.dispose())
  let breachField=group?.userData?.breachField
  if (!breachField) {
    let root=group
    while (root?.parent) root=root.parent
    breachField=root?.userData?.breachField
  }
  breachField?.patch(mat,undefined,false,'fixture')
  const mesh=new T.Mesh(geo,mat)
  mesh.name='Tunnel portals · guide signs · streetlights'
  group.add(mesh)
  return mesh
}
