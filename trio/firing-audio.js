import {sampleRate,synthCached} from '../arena/audio-patches.mjs'

// Bake each onset and its pressure tail together. Ten live pod mounts require
// ten mono sources, independent of the number of partials or illuminated rays.
function bake(seconds,layers){
 const pcm=new Float32Array(Math.round(seconds*sampleRate))
 for(const [patch,gain,rate=1,offset=0] of layers){
  const raw=synthCached(patch)
  for(let i=Math.round(offset*sampleRate),p=0;i<pcm.length&&p<raw.length-1;i++,p+=rate){
   const j=Math.floor(p)
   pcm[i]+=gain*(raw[j]+(raw[j+1]-raw[j])*(p-j))
  }
 }
 // End short mechanical transients before the next barrel cycles.
 const release=sampleRate*Math.min(.085,.22*seconds)
 for(let i=0;i<pcm.length;i++){
  const fade=Math.min(1,(pcm.length-1-i)/release)
  pcm[i]=Math.tanh(pcm[i])*fade*fade*(3-2*fade)
 }
 return pcm
}

export function firingAudio(unit){
 const legend=unit==='legend',justice=unit==='infinite-justice'
 const pitch=legend ? .93 : justice ? 1.072 : 1
 const recipes=new Map(),ports=new Map(),rack=new Map()
 function patch(id,seconds,...layers){recipes.set(id,()=>bake(seconds,layers))}
 function port(name,id,gain,rate=1,charge=null,chargeGain=.39,bank=ports){
  bank.set(name,{shot:[[id,gain,rate,0,0,0]],charge:charge&&[[charge,chargeGain,1,0,0,0]]})
 }

 // Leading green star to release at 60fps in the selected rifle takes.
 const wind=(justice?6:legend?7:10)/60
 patch('rifleWind',wind,['prime6',.86,.1/wind])
 patch('rifle',.83,['shot',.94,pitch],['sniperShot',legend ? .53 : .37,pitch*.91],
       ['airfoil',.41,pitch,.056])
 port('RifleTip','rifle',1.07,1,'rifleWind')
 for(const side of ['L','R']){
  const left=side==='L',id='ciws'+side
  patch(id,.128,[left?'repeatLeft':'repeater',.93,1.44*pitch],['sniperShot',.49,1.71])
  port('Vulcan'+side,id,.65)
  if(justice)port('VulcanLower'+side,id,.56,1.116)
 }
 if(unit==='destiny'){
  // M2000GX f798–840. Let the pressure swell 150ms into the discharge.
  patch('boreWind',.7,['prime4',.7,.4/.7],['prime8',.46,.59,.19])
  patch('bore',1.66,['core',.91,.97],['sniperShot',.71],['linked',.58,.86,.125])
  port('CannonTip','bore',1.13,1,'boreWind')
  patch('palm',.53,['sidearm',.88,1.18],['airfoil',.63,1.1,.057],['inertial',.56,1.22,.09])
  port('PalmaR','palm',1.07)
  port('PalmaL','palm',1.07,1.034)
 }
 if(justice){
  patch('fortisWind',7/60,['prime7',1,6/7])
  patch('fortis',1.3,['linked',.74,.91],['core',.5,1.16],['sniperShot',.46,1.2])
  port('CannonTipL','fortis',.82,1,'fortisWind')
  port('CannonTipR','fortis',.82,1.014,'fortisWind')
 }
 if(legend){
  // One impulse per *pod*. The two lateral vents of one X5 share a housing.
  patch('x5',.34,['remoteGun',.84,1.19],['repeater',.66,1.42],['inertial',.3,1.1,.092])
  patch('x5Net',.76,['remoteGun',.84,1.19],['repeater',.57,1.42],['inertial',.35,.86,.16])
  // Mounted pack f3604–3642–3764. The six chambers build pressure
  // together and release a single long wash behind the initial snap.
  patch('rackWind',38/60,['prime6',.38,.74],['prime4',.61,24/38],['prime8',.51,.76,.238])
  patch('rack',122/60,['remoteGun',.87,1.13],['linked',.53,.78],['core',.47,.75,.045])
  patch('x7',.63,['linked',.77,1.1],['remoteGun',.52,.95])
  patch('prongs',.59,['slash',.77,1.11],['airfoil',.52,1.24])
  for(let i=0;i<10;i++){
   // Stagger partials in pitch, never in time, even for one-frame volleys.
   const detune=.95+((i*7)%11)*.012
   if(i<2){
    port('Tip'+i,'x7',.82,detune)
    port('Spike'+i+'A','prongs',.77,detune)
   }else{
    for(const side of ['L','R']){
     const name='Vent'+i+side
     // The same vent has a different resonance in its mount. Keep
     // the acoustic state independent of camera and physical side.
     if(i<8)port(name,'rack',.45,1+(detune-1)*.09,'rackWind',.124,rack)
     port(name,'x5',.46,detune,'rifleWind',.14)
     ports.get(name).burst=[['x5Net',.43,detune,0,0,0]]
    }
   }
  }
 }
 function resolve(type,marker,mode){
  const slot=(mode==='rack'?rack:ports).get(marker)
  if(!slot)return
  if(type==='charge')return slot.charge
  if(type==='burst'&&slot.burst)return slot.burst
  if(type==='beam'||type==='burst'||type==='gun'||(type==='slash'&&marker.startsWith('Spike')))return slot.shot
 }
 return {recipes,resolve}
}
