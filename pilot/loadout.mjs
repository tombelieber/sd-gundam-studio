// The shared fourth slot is always the full burst. Direct selection keeps
// the current bank when possible, including the two places that offer twins.
export const banks=[
 ['twin','linked','blades','burst'],
 ['right','left','twin','burst'],
 ['wings','waist','core','burst']
]
const shortcuts={5:'waist',6:'core',7:'burst',8:'right',9:'left'}

export function loadout(){
 let bank=0
 const slots=banks.map(()=>0)
 const current=()=>banks[bank][slots[bank]]
 function choose(id){
    const at=banks[bank].includes(id)?bank:banks.findIndex(ids=>ids.includes(id))
    if(at<0)return
    bank=at
    slots[bank]=banks[bank].indexOf(id)
    return current()
 }
 function cycle(){
    bank=(bank+1)%banks.length
    return current()
 }
 return {
   choose,cycle,
   digit(number){
      if(Number.isInteger(number))return choose(banks[bank][number-1]??shortcuts[number])
   },
   get selected(){return current()},
   state(){return {bank,slot:slots[bank]+1,selected:current()}}
 }
}
