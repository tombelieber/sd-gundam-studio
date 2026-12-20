import * as T from 'three'

// A gallery beam leaves the frame. A playable beam may reach a wall 600 m
// away. Keep its original nozzle profile, then collimate the fan and carry
// the centreline to the finite hit instead of fading out a quarter early.
function focus(source){
  return source
    .replace('.138*x+', '.138*x/(1.+.224*x*scale)+')
    .replace('.051*x+', '.051*x/(1.+.105*x*scale)+')
    .replace('float front=1.-smoothstep(.53,1.,u);',
      'float front=1.-smoothstep(.993,1.,u);')
    .replace('smoothstep(.764,.995,u)', 'smoothstep(.994,1.,u)')
}

// Studio renders light in its own linear compositor. The arena draws in the
// depth-tested scene. Apply the output transform on direct-to-screen GPUs,
// leaving HDR in scene space for the lens pass.
export function lightRig(scene,name='Pilot light'){
  const group=new T.Group()
  group.name=name
  group.userData.noReflection=true
  scene.add(group)
  const gain={value:1}
  let linked=0
  function connect(){
    for(;linked<group.children.length;linked++){
      const mesh=group.children[linked]
      mesh.layers.set(0)
      mesh.userData.noReflection=true
      const material=mesh.material
      material.uniforms.radiance=gain
      if(mesh.name==='Colour ribbon'){
        material.uniforms.aperture={value:1}
        material.vertexShader='uniform float aperture;\n'+material.vertexShader
          .replace('span.y*paper.y','span.y*paper.y*aperture')
      }
      const shader=mesh.name==='Colour ribbon'?focus(material.fragmentShader):material.fragmentShader
      material.fragmentShader='#define main paint\n'+shader+`
        #undef main
        uniform float radiance;
        void main(){
          paint();
          // The Studio paints display RGB into an 8-bit target. Restore
          // channel contrast before the wider HDR exposure and ACES film
          // shoulder, retaining the bright pin and partially covered edge.
          vec3 rgb=max(vec3(0.),gl_FragColor.rgb);
          float peak=max(rgb.r,max(rgb.g,rgb.b));
          vec3 dye=rgb/max(.0001,peak);
          vec3 hue=dye*(.13+.87*dye);
          // Preserve the cyan-green separation of a mint edge from the
          // white filament after the display gamut transform.
          float jade=clamp(1.46*(dye.g-max(dye.b,dye.r)),0.,1.);
          hue.b+=jade*.238;
          hue.r*=1.-jade*.19;
          float light=peak*(.46+.54*smoothstep(.0,.87,peak))/(1.+.166*peak);
          gl_FragColor.rgb=hue*light*radiance;
          gl_FragColor.a=clamp(gl_FragColor.a,0.,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    }
  }
  function dispose(){
    const geometries=new Set()
    for(const mesh of group.children){
      geometries.add(mesh.geometry)
      mesh.material.dispose()
    }
    for(const g of geometries)g.dispose()
    group.removeFromParent()
  }
  return {group,gain,connect,dispose}
}
