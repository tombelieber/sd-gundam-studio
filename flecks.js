import * as T from 'three'

// Short frozen-crystal fragments drifting away from each radiating hinge.
// Their geometric centres, launch velocity and lifetime belong to that hinge.
export function fragments(node, seed, time, blend) {
 const g=new T.BufferGeometry()
 const count=38,pts=[],random=[]
 let n=seed*91347|0
 const rnd=()=>((n=Math.imul(n,1664525)+1013904223>>>0)/4294967296)
 for(let i=0;i<count;i++){
   const params=[rnd(),rnd(),rnd(),rnd()]
   for(const [u,v] of [[-1,0],[0,1],[1,.23],[-1,0],[1,.23],[0,-1]]){
      pts.push(u,v,0);random.push(...params)
   }
 }
 g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
 g.setAttribute('rand',new T.Float32BufferAttribute(random,4))
 const mat=new T.ShaderMaterial({...blend,
   uniforms:{time,shock:{value:0},level:{value:0}},
   vertexShader:`
   attribute vec4 rand;
   varying vec3 c;
   uniform float time,shock,level;
   void main(){
      // Monotone radial drift with a small transverse curl and exponential drag.
      float phase=fract(rand.y+time*(.32+.446*rand.w));
      float a=rand.x*6.283+.73*phase;
      float travel=1.-exp(-1.7*phase);
      float size=(.007+.021*rand.z*rand.z)*(.77+shock*.84);
      float lateral=.14+travel*(.84+rand.w*2.);
      vec3 vel=vec3(cos(a)*lateral,(1.63+3.03*rand.y)*travel+1.08,sin(a)*lateral-.73*travel);
      vec4 p=modelViewMatrix*vec4(vel,1.);
      vec2 d=(modelViewMatrix*vec4(vel.x,vel.y-.934,vel.z,0.)).xy;
      d=normalize(d+vec2(.001));
      vec2 r=vec2(-d.y,d.x);
      p.xy+=size*(d*position.y*(1.37+rand.z*2.66+5.75*shock)+r*position.x*(.42+.46*cos(phase*19.)));
      gl_Position=projectionMatrix*p;
      float shine=sin(phase*3.141593)*smoothstep(.011,.19,phase)*(.198+.82*rand.w);
      c=mix(vec3(.01,.489,1.),vec3(.514,1.,1.),rand.x)*shine*(.58+shock)*level;
   }`,
   fragmentShader:`
   varying vec3 c;
   void main(){gl_FragColor=vec4(c,0.);}
   `
 })
 const mesh=new T.Mesh(g,mat)
 mesh.layers.set(1);mesh.frustumCulled=false;node.add(mesh)
 return mesh
}
