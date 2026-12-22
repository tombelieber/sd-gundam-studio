// Rounded down from the clear radius at each exported lip. The light can
// expand beyond the metal, but its luminous core starts inside the opening.
function throat(name,rig){
 if(name==='RifleTip')return rig.JetUpperL?.082:rig.CannonTipL?.046:.037
 if(name==='CannonTip')return .102
 if(name.startsWith('CannonTip'))return .061
 if(name.startsWith('Palma'))return .019
 if(name.startsWith('Vent'))return .0059
 if(name.startsWith('Spike'))return .012
 if(name.startsWith('Tip'))return .0337
 if(name.startsWith('Vernier'))return .028
 if(name.startsWith('Tail'))return name==='Tail0'||name==='Tail1'?.078:.053
 if(name.startsWith('MantleOutlet'))return .054
 if(name.startsWith('Calf'))return name.startsWith('CalfSide')?.074:.107
 if(name.startsWith('Jet'))return rig.CannonTipL?.162:rig.JetUpperL?.091:name==='JetL'?.102:.097
 if(name.startsWith('Sole')){
   if(rig.Sole0L)return name.startsWith('Sole0')?.064:.072
   if(rig.JetUpperL)return name.startsWith('SoleRear')?.048:name.length===5?.059:.070
   return name.startsWith('SoleRear')?.073:.054
 }
 return .052
}

// A nozzle keeps its own flicker through staggered volleys and reverse scrubs.
// Resolve legacy drive commands once. Never render a plume between two mouths.
export function opticalPorts(rig){
 const ports=Object.create(null)
 for(const name of Object.keys(rig)){
   let seed=0
   for(let i=0;i<name.length;i++)seed=(seed*31+name.charCodeAt(i))%8191
   const foot=name.startsWith('Sole')
   const radius=throat(name,rig)
   // The closely spaced pair flanks an unlit nose. Limit the corona only,
   // so the two green ignition discs never merge into one white patch.
   const haloLimit=name==='CannonTipL'||name==='CannonTipR'?10*radius:2.35
   ports[name]={
     node:rig[name],radius,haloLimit,seed:(seed*2.39996323)%(2*Math.PI),
     sole:+foot,drive:+name.startsWith('Jet'),
     grouped:+/^(?:Tip|Spike|Vent)\d/.test(name),pod:+name.startsWith('Tail'),
     y:foot?-1:0,z:foot?0:name.startsWith('MantleOutlet')?1:-1
   }
 }
 for(const side of ['L','R']){
   const upper=ports['JetUpper'+side],lower=ports['JetLower'+side]
   if(upper&&lower)ports['Jet'+side]={upper,lower}
 }
 return ports
}
