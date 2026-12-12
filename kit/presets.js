import {defaultMode} from './poses'
import {adjustment} from './mounts'
const standard=[[0,0],[32,1],[90,0],[137,-7],[180,-4],[-137,-7],[-90,0],[-32,1],[0,89.6],[0,-89.6],[26,31],[-14,-19]]
const profile={
  L:[[-90,19],[-37,25],[0,0],[137,16],[90,1],[-143,25],[180,0],[43,16],[0,89.6],[0,-89.6],[39,34],[-29,-21]],
  H:[[0,19],[33,17],[90,1],[145,17],[180,1],[-145,17],[-90,1],[-33,17],[0,89.6],[0,-89.6],[27,39],[-153,-27]],
  I:[[180,0],[-146,6],[-90,0],[-41,0],[0,0],[38,2],[90,0],[146,4],[180,89.6],[180,-89.6],[-154,27],[151,-22]],
  J:[[0,7],[-47,14],[-76,-22],[0,81],[180,5],[154,19],[-36,-42],[39,9],[0,0],[180,0],[-37,11],[17,15]],
  K:[[0,0],[90,0],[27,5],[180,0],[148,4],[-40,8],[-90,0],[-150,0],[0,73],[180,64],[43,22],[-21,-9]],
  E:[[0,0],[38,3],[90,0],[132,1],[180,0],[-143,0],[-90,0],[-38,0],[0,89.6],[0,-89.6],[29,32],[-27,-31]]
}
export function studyState(code,index,{split,bend,side,bare,clay=false,mode}={}){
    const plate=code[0],part=code.length>1?code:''
    const angles=profile[plate]||standard
    const state={plate,bare,mode:mode||defaultMode(plate),part,side:side??('DEFGHKLMN'.includes(plate)?'L':''),context:false,split:split??0,
      bend:bend??(plate==='F'?7:adjustment[plate]?.[1]??0),angle:angles[index],paper:false,clay}
    return state
}
