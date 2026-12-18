import * as T from 'three'
import {terrainHeight} from './terrain-height.mjs'
import {estates} from './terrain-estates.mjs'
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
  const m=new T.MeshLambertMaterial()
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
  const mesh=new T.Mesh(g,m)
  mesh.name='Outer district shorelines'
  mesh.userData.noReflection=true
  return mesh
}

function tenements(twilight) {
  const material=new T.MeshLambertMaterial()
  material.onBeforeCompile=shader=>{
    matchHorizonContrast(shader)
    shader.uniforms.twilight=twilight
    const common='varying vec4 apartments; varying vec2 slab;\n'
    shader.vertexShader=common+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 dim=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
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
      `)
  }
  material.customProgramCacheKey=()=>'hillside-districts'
  return material
}

// Secondary housing estates use measured height, bearing and dimensions.
// Split broad blocks into recessed wings and a stair core, keeping the pieces
// inside the surveyed envelope. Foundations descend to the uphill road cut.
function housing(twilight,shade) {
  const records=Uint8Array.from(atob(estates),c=>c.charCodeAt(0))
  const data=new DataView(records.buffer)
  const parts=[],trim=[]
  const facade=[0xbeb3a1,0xc5c3b8,0xbabfc2,0xc4a493,0xa2b3ab,0xd2c0a6,0x8f9ea9]
  for(let i=0;i<data.byteLength;i+=9) {
    const x=data.getInt16(i,true), z=data.getInt16(i+2,true)
    // A small party-wall recess keeps the half-unit quantised footprints
    // of adjacent terraces from sharing the same wall plane.
    const w=records[i+4]*.5-.025, d=records[i+5]*.5-.025, angle=data.getInt8(i+6)/45
    const h=records[i+7]*.5, occupancy=records[i+8]
    const dx=Math.cos(angle), dz=Math.sin(angle)
    const ground=terrainHeight(x,z)
    const base=Math.max(-1.1,ground-Math.min(8,w*.55+d*.42))
    const top=ground+h
    shade.roof(x,z,w*.46,d*.46,top)
    const seed=Math.abs(x*11+z*23)
    const color=facade[seed%facade.length]
    function block(u,v,width,depth,lo,hi,tint,batch=parts) {
      const matrix=new T.Matrix4().makeRotationY(-angle)
      matrix.scale(new T.Vector3(width,hi-lo,depth))
      matrix.setPosition(x+u*dx-v*dz,(lo+hi)/2,z+u*dz+v*dx)
      batch.push([matrix,new T.Color(tint)])
    }
    if(occupancy<=7 && h>7 && d>3) {
      block(0,0,w,d*.52,base,top,color)
      block(0,0,w*.46,d,base,top-.46,color)
    } else block(0,0,w,d,base,top,color)
    if (h>=4 || w>=5) block((seed%5-2)*w*.095,0,w*.28,d*.46,top,top+.43+seed%4*.08,0xaca799,trim)
    // Recessed service shaft on the broad side of longer blocks.
    if(occupancy>7 && w>=4 && h>4) {
      block((seed%2-.5)*w*.52,d*.494,.18*w,.048*d,base,top+.13,0x76838b,trim)
    }
  }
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

export function districts(group,ortho,twilight,shade) {
  const {mesh,bodies}=housing(twilight,shade)
  const all=mesh.count
  group.add(lowlands(ortho),mesh)
  return {setQuality(q){mesh.count=q===0?bodies:all}}
}
