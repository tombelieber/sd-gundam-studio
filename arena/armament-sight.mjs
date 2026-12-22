export function sightEnvelope() {
  let value = 0
  let lastTime = NaN

  function sample(timeInSeconds, aimedBoolean) {
    const target = aimedBoolean ? 1 : 0
    const dt = timeInSeconds - lastTime
    if (dt === 0) return value
    lastTime = timeInSeconds
    if (!(dt > 0) || dt > 0.25) {
      value = target
      return value
    }
    value = target + (value - target) * Math.exp(-(aimedBoolean ? 33 : 16) * dt)
    if (Math.abs(target - value) <= 0.002) value = target
    return value
  }

  const reset = () => { lastTime = NaN }

  return { sample, reset }
}

// Apply only to the local light sheet and its luminous spine. Both pass
// through the same lens. Colour and coverage must ease together or a dim
// fan still hides the opponent behind its alpha.
export function sightMask(){
  const envelope=sightEnvelope()
  const sight={value:{x:1,y:0}}
  function attach(material){
    material.uniforms.fanSight=sight
    material.vertexShader='#define main fanVertex\n'+material.vertexShader+`
      #undef main
      varying vec3 fanClip;
      void main(){
        fanVertex();
        fanClip=gl_Position.xyw;
      }`
    // Fade in the layer's destination space, including on the low preset
    // where there is no intermediate HDR target. Clip w is perspective
    // corrected so the falloff remains circular at every depth and aspect.
    material.fragmentShader='uniform vec2 fanSight; varying vec3 fanClip;\n'+material.fragmentShader.replace(
      '#include <colorspace_fragment>',`#include <colorspace_fragment>
        vec2 ray=fanClip.xy*vec2(max(1.,fanSight.x),1.)/max(fanClip.z,.0001);
        float centre=1.-smoothstep(.085*.085,.285*.285,dot(ray,ray));
        gl_FragColor*=1.-.922*centre*fanSight.y;`)
  }
  function update(t,aimed,aspect=1){
    sight.value.x=aspect
    sight.value.y=envelope.sample(t,aimed)
  }
  return {attach,update,reset:envelope.reset}
}
