// Most markers sit under their visible shell. A few have a separate
// mount, or share a joint with hardware on another plate.
export function emitters(unit,n,parts,options) {
 const dy=unit==='destiny',ij=unit==='infinite-justice'
 const links=Object.create(null)
 for(const name in n){
  const parent=n[name].parent
  let joint=name,plate,side
  if(/^Spike\d/.test(name)){joint=parent.name;plate='O'}
  else if(/^(Vent|Tip|Vernier|Tail)\d/.test(name)){joint=parent.name;plate='J'}
  else if(/^Pod\d/.test(name))plate='J'
  else if(/^Wing(Root|End)/.test(name)){joint=parent.name;plate='O'}
  else if(/^Toe/.test(name))joint=n['Shin'+name.at(-1)].parent.name
  else if(/^Jet(Upper|Lower)/.test(name))joint=parent.parent.name
  else if(/^(RifleTip|Grip|Grapple(Tip|Tail)|BoomerangTip|Calf(Aft|Side)?[LR]|MantleOutlet|Sword(Base|End)|SaberTip|Palma|CannonTip|Jet|Vulcan|Sole|Shin|BoomTip)/.test(name))joint=parent.name
  else if(name==='CableBase'){joint='Shield';plate='L'}
  else if(name==='RifleStore')joint='Rifle'
  else if(name==='Clamp')joint='Pack'
  else if(dy&&name==='Head')joint='HeadShell'
  else if(dy&&name.startsWith('Guard'))joint=name==='GuardR'?'PalmFrameR':'PalmFrameL'
  else if(ij&&name==='Guard'){joint='Shield';plate='N'}
  // These shells share a central joint, even when Kit has isolated one
  // half. Destiny's two stacked outlets are both on the centreline.
  if(/^Vulcan/.test(name)||ij&&/^Jet[LR]$/.test(name))side=name.at(-1)
  if(dy&&/^Jet[LR]$/.test(name))side='center'
  links[name]={joint,plate,side}
 }
 function visible(name) {
  const source=links[name]
  if(!source||source.side&&options.side&&source.side!==options.side)return false
  return parts.visible(source.joint,source.plate)
 }
 function audible(type,name,mode) {
  if(!name){
   if(ij&&type==='deploy')return visible('WingL')||visible('WingR')
   return unit==='legend'&&(type==='deploy'||type==='jet')&&visible('Pack')
  }
  if(dy&&name==='Pack'&&(type==='burst'||mode==='wings'))return visible('WingL')||visible('WingR')
  if(ij&&(name==='WingL'||name==='WingR')&&(type==='slash'||mode==='blade'))return parts.visible(name,'O')
  return visible(name)
 }
 return {visible,audible}
}
