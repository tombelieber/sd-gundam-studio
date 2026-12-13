// Two shared hinges per side. All four shells remain separate for inspection.
import fan from './fans.json'
export function spreadWing(put,k,aperture=0){
    const mix=(a,b)=>a+(b-a)*k
    put('Dorsal',0,mix(fan.fold[0][0],fan.open[0][0]),0)
    for(let layer=0;layer<2;layer++){
       // Change both slots on each folded leaf. The counter-rotating
       // crest holds its world angle while the lower rails fan apart.
       const angle=i=>mix(fan.fold[i][1]-aperture*(i%2?5:13),fan.open[i][1])
       const a=angle(layer*2),b=angle(layer*2+1),mid=(a+b)/2
       put('Leaf'+layer,0,0,-mid)
       put('Crest'+layer,0,0,mid-k*fan.tab[layer])
       put('Fan'+(2*layer),0,0,mid-a)
       put('Fan'+(2*layer+1),0,0,mid-b)
    }
}
export const centre=(i,state)=>.5*(fan[state][2*(i>>1)][1]+fan[state][2*(i>>1)+1][1])
