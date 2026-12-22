import {glassLight} from './ocular.js'
import {Vector2} from 'three'

// Restore linear depth when a small screw moves the near plane inward. The
// composite uses 80 as its background sentinel. All useful depth lies below it.
const depth=`
 uniform vec2 lensClip;
 float depth(vec2 p){
  float z=texture2D(zbuf,p).x;
  if(z>=1.)return 80.;
  return min(78.,lensClip.x*lensClip.y/(lensClip.y-(lensClip.y-lensClip.x)*z));
 }
`

// A white sweep reflects some of the emitted light. Recover a colored edge
// from the same spectral bloom buffers without tinting the opaque paint.
const finish=`
 if(paper>.5&&plain<.5){
  vec3 burn=texture2D(radiance,t).rgb;
  vec3 fog=texture2D(mist,t).rgb;
  if(z>79.){
   vec3 source=color+burn*.66+fog*.37;
   float peak=max(source.r,max(source.g,source.b));
   vec3 hue=source/max(.04,peak);
   float wash=smoothstep(.01,.74,peak);
   float hot=smoothstep(1.41,2.35,peak);
   vec3 lit=mix(sky,vec3(.066,.10,.146)+hue*.84,wash);
   lit=mix(lit,vec3(1.),.93*hot);
   col=mix(col,lit,smoothstep(.005,.26,peak));
  }else{
   // Behind a transparent guard the depth still belongs to the armor.
   // Do not blend the white backdrop through its negative alpha mask.
   vec3 through=color+(.46*burn+.27*fog)*(1.-color);
   float mask=smoothstep(.03,.32,1.-rgba.a);
   col=mix(col,through,mask);
  }
 }`

export function displayGrade(camera,tint){
 const lensClip={value:new Vector2(camera.near,camera.far)}
 return {depth,finish,sparkle:glassLight,uniforms:{lensClip,lampTint:{value:tint}},update(){
  lensClip.value.set(camera.near,camera.far)
 }}
}
