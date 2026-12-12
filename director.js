import * as T from 'three'
const {degToRad:rad,smoothstep:ease,lerp:mix}=T.MathUtils
const guide=new T.Vector3()
const eye=new T.Vector3()

// Camera tracks never modify model coordinates, so the whole study can be inspected freely.
export function shot(camera,model,t) {
 const place=(yaw,pitch,height,width,distance,roll)=>{
    const theta=rad(yaw),phi=rad(pitch)
    camera.up.set(0,1,0)
    camera.position.set(Math.sin(theta)*Math.cos(phi),Math.sin(phi),Math.cos(theta)*Math.cos(phi)).multiplyScalar(distance).add(guide)
    camera.lookAt(guide)
    camera.rotateZ(rad(roll))
    camera.zoom=2*distance*Math.tan(rad(camera.fov*.5))/Math.max(height,width/camera.aspect)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
 }
 if(t<1.2){
    const k=ease(t,-.4,1.69)
    guide.set(-.16*k,.273+.168*k,0)
    place(14+26*k,6-12*k,9.465-k*1.23,11.8-3.37*k,18-3*k,3*k)
 }else if(t<1.967){
    const k=ease(t,1.02,2.16)
    guide.set(-.15+.21*k,.08,-1.34)
    place(221-47*k,17-16*k,6.83-.87*k,8.42,13,-3.4+5.9*k)
 }else if(t<2.7){
    const k=ease(t,1.83,2.86)
    model.updateMatrixWorld(true)
    eye.set(0,-.061,.938).applyMatrix4(model.getObjectByName('Helmet').matrixWorld)
    guide.copy(eye);guide.x+=.19*(1.-k)
    place(23-30*k,17-15*k,3.35-1.32*k,3.08-k*.53,10-1.2*k,-8+4*k)
 }else if(t<5.4){
    const launch=ease(t,2.68,3.108)
    const k=ease(t,2.71,5.86)
    const impulse=Math.exp(-Math.abs(t-3.018)*9.3)
    guide.set(-.204+.24*k+impulse*.051*Math.sin(t*99),1.21*(1.-launch)+.08+.044*Math.cos(t*115)*impulse,.43-.97*launch)
    const height=3.156+launch*(11.484+.91*(1.-ease(t,3.047,3.671)))-.179*k
    place(-8+launch*28-41*k,6-8*launch+13*k,height,4.1+15.257*launch-.519*k,10.6+9.45*launch-k*3.47,3.1+launch*3.2-9*k+impulse*1.19)
 }else if(t<6.6){
    const k=ease(t,5.14,6.79)
    guide.set(.1-.14*k,-.23+.4*k,-1.315)
    place(218-72*k,14-21*k,10.421-1.561*k,12.38-1.71*k,17.3,-6.8+10*k)
 }else{
    const k=ease(t,6.4,8.)
    guide.set(-.057,.314-.041*k,0)
    place(34-20*k,0+6*k,8.16+1.305*k,9.23+2.57*k,16+2*k,3.-3.*k)
 }
}
export function cue(t) {
 const rise=ease(t,2.795,2.997)
 const back=ease(t,5.813,6.12)
 const intensity=rise*(1.-back)
 const shock=Math.exp(-Math.abs(t-2.998)*14.)+.46*Math.exp(-Math.abs(t-6.06)*18.)
 const charge=Math.exp(-Math.abs(t-2.421)*11.)
 const release=ease(t,2.784,3.212)*(1.-ease(t,5.57,6.118))
 return {intensity,shock,charge,release}
}
