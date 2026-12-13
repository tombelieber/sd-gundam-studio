// One stateless timing model for seeking, playback and the contact sheets.
// Times are in seconds relative to the onset, including negative anticipation.
const profiles={
 mint: {edge:[.018,.984,.121],tint:[.373,1,.49],radius:1},
 jade: {edge:[.038,1,.347],tint:[.493,1,.789],radius:.84},
 veil: {edge:[.023,.94,.317],tint:[.527,1,.734],radius:1.54},
 ruby: {edge:[.332,.74,1],tint:[.954,.168,.285],radius:1.32},
 rose: {edge:[1,.084,.457],tint:[1,.662,.879],radius:1},
 amber:{edge:[1,.329,.027],tint:[1,.882,.484],radius:.74}
}
export function ease(t,a,b){
 const u=Math.max(0,Math.min(1,(t-a)/(b-a)))
 return u*u*(3-2*u)
}
export const bell=(t,c,w)=>Math.exp(-(((t-c)/w)**2))
export function moment(kind,t,hold,seed=0,scale=1){
 if(!Number.isFinite(t)||t<-.43||t>hold+.54)return null
 const {edge,tint,radius}=profiles[kind]
 const ruby=kind==='ruby',veil=kind==='veil',rose=kind==='rose',amber=kind==='amber'
 const lead=ruby?.32:veil?.29:amber?.12:.19
 const charge=ease(t,-lead,-.025)*(1-ease(t,.004,.084))
 const ball=bell(t,ruby?-.038:.049,ruby?.054:rose?.032:.037)
 const rush=ease(t,.019,.082)*(1-ease(t,.129,veil?.391:.289))
 const out=t-hold
 const heat=ease(t,-.023,.056)*(1-ease(out,-.015,.117))
 const tail=ease(t,.047,.094)*(1-ease(out,.09,.212))
 const base=1+.044*Math.sin(29*t+seed)+.028*Math.sin(47*t-seed)
 const flash=amber?bell(t,.024,.075):bell(t,.069,.064)
 const power=amber?flash+.12*charge:.15*charge+.68*ball+.62*heat+.27*flash
 const size=radius*scale
 return {kind,t,seed,scale,edge,tint,size,ruby,rose,veil,amber,lead,charge,ball,rush,out,
         heat,tail,base,flash,power,hold}
}
export const study={
 // [pre-roll, hold, loop, still exposure]
 flash:[.20,.259,1.03,.332],
 volley:[.211,.267,1.21,.347],
 link:[.221,.09,1.19,.293],
 burst:[.316,.928,1.65,.496],
 glint:[.201,.42,1.21,.329],
 ray:[.176,.508,1.285,.367],
 plasma:[.215,.594,1.39,.444],
 ruby:[.322,.712,1.676,.477]
}
export const elapsed=(mode,seconds)=>{
 const [pre,,cycle,poster]=study[mode]
 // A multiple of a fractional period can wrap to one ulp before the end.
 const phase=seconds===undefined?poster:seconds%cycle
 return (cycle-phase<1e-9?0:phase)-pre
}
