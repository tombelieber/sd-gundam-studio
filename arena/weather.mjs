// The clock is the simulation time in battle. A late join sees the same
// storm front as the rest of the pilots. After overtime, dawn closes the loop.
const fixed={
  sun:[.03,0,0,.5], sunset:[.13,0,.7,.69],
  night:[.045,0,1,.73], storm:[.99,1,.12,1]
}
const ramp=(a,b,x)=>{
  const f=Math.max(0,Math.min((x-a)/(b-a),1))
  return f*f*(3-2*f)
}
export function climateAt(time,mode){
  if(Object.hasOwn(fixed,mode))return fixed[mode]
  const t=time%234
  const rain=ramp(43,62,t)*(1-ramp(82,105,t))
  const mist=ramp(35,62,t)*(1-ramp(83,114,t))
  const evening=(.7*ramp(102,128,t)+.3*ramp(138,162,t))*(1-ramp(205,233,t))
  const wet=.55+.45*ramp(45,67,t)-.18*ramp(99,146,t)-.27*ramp(198,233,t)
  return [.065+.92*mist,rain,evening,wet]
}
export function thunderAt(t){
  const interval=7
  const elapsed=t%interval
  const shift=Math.sin(Math.floor(t/interval)*81)*1.1
  const delay=elapsed-3.1-shift
  return Math.exp(-Math.abs(delay)*18)+.67*Math.exp(-Math.abs(delay-.19)*31)
}
