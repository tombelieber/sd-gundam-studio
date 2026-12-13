import {banks} from './loadout.mjs'

const groups=['主力','左右手','機身']
const icons={
 twin:['雙槍','M3 15 14 4l2 2L5 17zm5 5L19 9l2 2-11 11M5 17l2 2m4-7 2 2m1 4 2 2'],
 linked:['合體','M10 13a4 4 0 0 0 6 0l4-4a4.2 4.2 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4.2 4.2 0 0 0 6 6l2-2'],
 blades:['雙劍','M5 19 19 5l2-2-1 5-10 10M5 14l5 5M3 21l3-3m13 1-5-5M10 10 3 3l1 5 4 4m11 2-5 5m4-1 3 3'],
 right:['右槍','M3 19 16 6l2 2L5 21Zm13-13 4-4M7 16l4 4m3-7 2 2M18 12v9m0-9q6 0 4 4l-4 1 4 4'],
 left:['左槍','M21 19 8 6 6 8l13 13ZM8 6 4 2m13 14-4 4m-3-7-2 2M2 12v9h5'],
 wings:['浮游炮','M11 17 8 6 2 3l3 10 6 5m2-1 3-11 6-3-3 10-6 5M5 16l6 5m8-5-6 5'],
 waist:['腰炮','M3 17 5 4h3L6 20H3zm18 0L19 4h-3l2 16h3zM10 11h4l-2 4z'],
 core:['胸炮','M5 5 2 10l3 5m14-10 3 5-3 5M8 7l4-2 4 2v5l-4 7-4-7zM12 9v3'],
 burst:['齊射','M4 20 20 4m-6 0h6v6M4 16l4-13m-4 4 4-4 2 5m-2 12 13-4m-5-2 5 2-4 4']
}
export function weaponRack(ui,bind,machine){
 const buttons=[...ui.slots.querySelectorAll('button')]
 ui.bank.onclick=bind(machine.cycleBank)
 buttons.forEach((button,i)=>{button.onclick=bind(()=>machine.digit(i+1))})
 let bank,slot
 return f=>{
   if(f.bank===bank&&slot===f.slot)return
   if(bank!==f.bank){
     bank=f.bank
     const title=groups[bank]
     ui.bankName.textContent=title
     ui.bank.setAttribute('aria-label','切換武裝組 · '+title+' · '+(bank+1)+'/'+banks.length)
     ui.bank.dataset.bank=bank
     buttons.forEach((button,i)=>{
       const choice=banks[bank][i]
       const [name,shape]=icons[choice]
       button.dataset.choice=choice
       button.querySelector('path').setAttribute('d',shape)
       button.querySelector('span').textContent=name
       button.setAttribute('aria-label',name+' · '+(i+1))
     })
   }
   slot=f.slot
   buttons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i+1===slot)))
 }
}
