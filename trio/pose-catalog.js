// One row per physical control, with the actual left and right names.
// Outlet, grip, stow and trail markers move with their owning assemblies.
export function poseCatalog(unit,tr=en=>en){
 const destiny=unit==='destiny',legend=unit==='legend',justice=unit==='infinite-justice'
 const groups=[]
 let rows
 function group(title){rows=[];groups.push({title,rows})}
 function single(plates,name,label){rows.push({name,plates,label})}
 function pair(plates,stem,label,other){
  rows.push({plates,label,name:other?stem:stem+'L',right:other||stem+'R'})
 }

 group(tr('Body','機身'))
 single('A','Head',tr('Head','頭部'))
 if(destiny)single('A','HeadShell',tr('Helmet shell','頭盔外殼'))
 single(legend?'BI':'B','Torso',tr('Torso','胸部'))
 if(justice)single('B','Dock',tr('Back mount','背部接座'))
 single(legend?'CK':justice?'C':'','Unit',tr('Whole model','整部機'))

 group(tr('Arms','手臂'))
 pair('D','Shoulder',tr('Shoulder armor','肩甲'))
 pair('E','Arm',tr('Upper arm','上臂'))
 pair('E','Elbow',tr('Elbow','手肘'))
 pair('F','Hand',tr('Wrist','手腕'))
 pair('F',justice?'PalmSeat':'PalmFrame',tr('Palm','手掌'))

 group(tr('Fingers','手指'))
 const fingers=[tr('Index','食指'),tr('Middle finger','中指'),tr('Ring finger','無名指'),tr('Little finger','尾指'),tr('Thumb','拇指')]
 const links=[tr('Base','指根'),tr('Middle joint','中節'),tr('Tip','指尖')]
 for(const [f,finger] of fingers.entries()){
  if(destiny&&f===4){pair('F','Thumb',finger);continue}
  for(const [j,link] of links.entries()){
   const stem=destiny?['Finger','Knuckle','Tip'][j]+f:'Finger'+(f+1)+(legend?'_':'')+(j+1)
   pair('F',stem,finger+' · '+link)
  }
 }

 group(tr('Waist','腰部'))
 if(destiny)single('C','Waist',tr('Waist frame','腰架'))
 pair('C',destiny?'SkirtFront':'Skirt',tr('Front skirt','前裙甲'))
 if(justice)single('C','RearSkirt',tr('Rear skirt','後裙甲'))
 else pair('C',destiny?'SkirtRear':'RearSkirt',tr('Rear skirt','後裙甲'))
 if(destiny)pair('K','SkirtSide',tr('Side skirt','側裙甲'))
 if(justice)pair('K','Carrier',tr('Saber rack','劍架'))
 if(legend)pair('K','Socket',tr('Hip launcher','腰側發射座'))

 group(tr('Legs','腿部'))
 pair('G','Hip',tr('Hip','髖關節'))
 pair('G','Knee',tr('Knee','膝頭'))
 if(destiny){
  pair('G','CalfHood',tr('Thruster cover','噴嘴護蓋'))
  pair('G','CalfPivot',tr('Calf thruster','小腿推進器'))
  pair('G','Cuff',tr('Ankle armor','腳踝護甲'))
 }
 if(legend){
  pair('G','CalfMount',tr('Saber housing','小腿劍艙'))
  pair('G','Bay',tr('Bay door','劍艙門'))
 }
 pair('H','Foot',tr('Ankle','腳踝'))

 group(tr('Guns','槍炮'))
 single('L','Rifle',tr('Beam rifle','光束步槍'))
 if(destiny){
  single('L','Scope',tr('Scope','瞄準鏡'))
  single('L','Foregrip',tr('Foregrip','前握把'))
  single('L','Cannon',tr('Long-range cannon','長射程光束砲'))
  single('L','CannonFold',tr('Barrel hinge','炮管鉸位'))
  single('L','CannonGrip',tr('Cannon grip','炮柄'))
 }
 if(justice)pair('I','Cannon',tr('Hyper Fortis','雙管光束炮'))
 if(legend){
  single('L','RifleSlide',tr('Sliding barrel','伸縮槍管'))
  single('L','RifleGrip',tr('Folding grip','摺疊握把'))
 }

 group(tr('Shield','盾牌'))
 if(legend)pair('N','Guard',tr('Shield emitter','光盾發射器'),'GuardR')
 else single(justice?'LN':'N','Shield',tr('Left shield','左臂盾牌'))
 if(destiny){
  single('N','ShieldTop',tr('Upper shield','盾牌上段'))
  single('N','ShieldBottom',tr('Lower shield','盾牌下段'))
 }
 if(justice){
  single('L','Grapple',tr('Grapple Stinger','線爪'))
  pair('L','Jaw',tr('Pincer','鉗爪'))
  single('L','Boomerang',tr('Shining Edge','光束迴旋鏢'))
  pair('L','BoomWing',tr('Boomerang blade','迴旋鏢翼片'))
 }

 group(tr('Blades','刀劍'))
 if(destiny){
  single('M','Sword',tr('Arondight','斬艦刀'))
  single('M','SwordFold',tr('Blade hinge','刀身鉸位'))
  single('M','SwordGuardFront',tr('Front guard','前護手'))
  single('M','SwordGuardRear',tr('Rear guard','後護手'))
  pair('J','Boom',tr('Flash Edge 2','閃光刃二式'))
 }else{
  pair('M','Saber',tr('Saber hilt','劍柄'))
  if(legend)pair('M','SaberKey',tr('Hilt coupler','劍柄接頭'))
  else pair('M','SaberBand',tr('Hilt collar','劍柄扣環'))
 }

 group(tr('Backpack','背包'))
 single('I','Pack',justice?tr('Fatum-01','飛行器'):legend?tr('DRAGOON rack','龍騎兵背盤'):tr('Wing mount','背翼支架'))
 if(legend){
  pair('I','Disc',tr('Split rack','分體背盤'))
  group(tr('Remote units','龍騎兵'))
  const mounts=[tr('X7 · Crown','X7 · 頂部'),tr('X5 · Upper','X5 · 上層'),tr('X5 · Middle','X5 · 中層'),tr('X5 · Lower','X5 · 下層'),tr('X5 · Waist','X5 · 腰側')]
  for(const [i,label] of mounts.entries())pair(i?'J':'JO','Pod'+(2*i),label,'Pod'+(2*i+1))
 }else{
  pair(justice?'JO':'O','Wing',tr('Main wing','主翼'))
  if(justice){
   single('I','Nose',tr('Nose blade','機鼻刀刃'))
   single('I','Fin',tr('Tail fin','尾翼'))
  }else{
   for(let i=0;i<4;i++)pair('O','Vane'+i,tr('Wing vane','翼片')+' '+(i+1))
  }
 }
 return groups
}
