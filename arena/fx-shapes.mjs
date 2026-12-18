import { Vector3 } from 'three'

export const ice=[.036,.61,1],blue=[.052,.22,1],coral=[1,.055,.08]
export const rose=[1,.025,.42],jade=[.01,1,.28],mint=[.24,1,.65]
export const gold=[1,.47,.036],fire=[1,.151,.01],cream=[1,.85,.51]
export const smoke=[.045,.061,.084],fog=[.69,.77,.87]
export const up=new Vector3(0,1,0),east=new Vector3(1,0,0),north=new Vector3(0,0,-1)
export const tau=2*Math.PI
export const clamp=x=>Math.max(0,Math.min(1,x))
export const ease=x=>1-(1-clamp(x))**3
export const V=()=>new Vector3()

// Stable per-particle randomness, independent of frame rate and view angle.
export function seed(n) {
  let bits=Math.imul(n+324199,0x5bd1e995)
  bits=Math.imul(bits^(bits>>>13),0x85ebca6b)
  return ((bits^(bits>>>16))>>>0)/4294967296
}

export function local(out,p,x,y,z){
  const c=Math.cos(p.yaw),s=Math.sin(p.yaw)
  return out.set(p.x+c*x+s*z,p.y+y,p.z+s*x-c*z)
}

export function shapes(brush) {
  const {line,sprite}=brush
  const a=V(),b=V(),ta=V(),tb=V()
  function ring(center,r,w,color,opacity,x=east,y=north,start=0,span=tau) {
    if(opacity<.012||r<.01)return
    const steps=Math.ceil(Math.max(22,Math.min(64,16+r*4))*Math.abs(span)/tau)
    for(let i=0;i<=steps;i++){
      const angle=start+span*i/steps
      b.copy(center).addScaledVector(x,r*Math.cos(angle)).addScaledVector(y,r*Math.sin(angle))
      tb.copy(y).multiplyScalar(Math.cos(angle)).addScaledVector(x,-Math.sin(angle))
      if(i>0)line(a,b,w,w,color,opacity,opacity,ta,tb)
      a.copy(b)
      ta.copy(tb)
    }
  }
  return {...brush,ring}
}
