import {Color,MathUtils,Vector3} from 'three'

// The three lenses use different pigments and even different head pivots.
// Capture them before surface batching. The local emitter stays in its
// authored frame, including when the artist turns the head in the editor.
const pairs={
 destiny:['AOptic_L___Eye_light','AOptic_R___Eye_light'],
 'infinite-justice':['OcularLEmerald','OcularREmerald'],
 legend:['TempleLEyeLight','TempleREyeLight']
}

// Offsets from the glass box center to the visible emitter centroids,
// measured from the front and both obliques. The blue brow on Legend
// occludes the upper part of its panes.
const center={destiny:[.005,-.011,.008],'infinite-justice':[.008,-.004,-.001],legend:[.010,-.029,.007]}
export function ocular(unit,model){
 const [x,y,z]=center[unit]
 const tint=new Color()
 const anchors=pairs[unit].map((id,i)=>{
  const light=model.getObjectByName(id)
  if(!light?.isMesh||light.userData.plate!=='A')throw Error('Missing eye glass '+id)
  const g=light.geometry
  if(!g.boundingBox)g.computeBoundingBox()
  light.updateMatrix()
  const point=g.boundingBox.getCenter(new Vector3()).applyMatrix4(light.matrix)
  point.x+=i?-x:x;point.y+=y;point.z+=z
  tint.copy(light.material.emissive)
  return {point,pivot:light.parent}
 })
 const p=new Vector3(),head=anchors[0].pivot
 function update(camera,u,parts,o,power){
  u.headOn.value=u.gleam.value=0
  if(o.clay||o.explode||!o.showFX||o.solid||!parts.visible(head,'A'))return
  const forward=head.worldToLocal(p.copy(camera.position)).normalize().z
  if(forward<=.18)return
  u.headOn.value=MathUtils.smoothstep(forward,.18,.79)*(o.paper?.77:1)
  u.gleam.value=Math.min(1,Math.max(0,power))
  for(let i=0;i<2;i++){
   const a=anchors[i]
   p.copy(a.point).applyMatrix4(a.pivot.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
   const dist=-p.z
   if(dist<camera.near){u.eyes.value[i].set(-1,-1,0);continue}
   p.applyMatrix4(camera.projectionMatrix)
   u.eyes.value[i].set(p.x*.5+.5,p.y*.5+.5,dist)
  }
 }
 return {tint,update}
}

// Apply the same depth-occluded lens response as the Studio compositor.
// The lamp powers its own halo. Only the current armament or engine flash
// adds the short streak, so seeking a take reproduces the same reflection.
export const glassLight=`
 uniform vec3 eyes[2],lampTint;
 uniform float gleam,headOn;
 vec3 lens(vec2 uv){
  vec2 pixelAspect=vec2(res.x/res.y,1.);
  float width=clamp(length((eyes[0].xy-eyes[1].xy)*pixelAspect),.014,.335);
  vec3 light=vec3(0.);
  for(int i=0;i<2;i++){
   vec3 o=eyes[i];
   if(min(min(o.x,o.y),min(1.-o.x,1.-o.y))<0.)continue;
   vec2 d=(uv-o.xy)*pixelAspect/width;
   float r=dot(d,d);
   if(r>.96)continue;
   float visible=1.-smoothstep(.028,.11,o.z-depth(o.xy));
   float field=exp(-r*14.);
   float core=exp(-r*43.);
   float line=exp(-abs(d.y+d.x*.042)*89.-abs(d.x)*3.4);
   light+=visible*(lampTint*((.139+gleam*.096)*field+.067*core)+
    gleam*(.37*line+.11*core)*mix(lampTint,vec3(1.),.42));
  }
  return headOn*light;
 }`
