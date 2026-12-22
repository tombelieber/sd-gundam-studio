// Keep Back local to the active sheet. Store only a small index in browser
// history. Mesh selection and its parent rows stay in this document.
export function studioNavigation(history,inspector,show){
 const visits=[null]
 let index=0,restoring=false,travel=false,queued
 function set(id){
  if(restoring)return
  if(travel){queued=id;return}
  const current=visits[index]
  const kit=id==='menu'&&inspector?inspector.bookmark():null
  const item={id,kit}
  const record=i=>({studioTool:id,studioIndex:i})
  if(!id&&!index)return
  if(!id||(kit&&current?.kit&&kit.depth<current.kit.depth&&index>1)){
   const target=id?index-1:0
   if(id)visits[target]=item
   travel=true
   history.go(target-index)
  }else if(!index||kit&&current.kit&&kit.depth>current.kit.depth){
   visits.splice(++index,Infinity,item)
   history.pushState(record(index),'')
  }else{
   visits[index]=item
   if(current.id!==id)history.replaceState(record(index),'')
  }
 }
 function pop(state){
  const before=visits[index]
  index=state?.studioTool&&visits[state.studioIndex]?.id===state.studioTool?state.studioIndex:0
  const item=visits[index]
  if(travel){
   travel=false
   const next=queued
   queued=undefined
   if(next!==undefined)set(next)
   return
  }
  restoring=true
  try{
   if(item?.kit&&before?.kit&&before.kit.depth===item.kit.depth+1)inspector.back()
   else item?.kit?.restore()
   show(item?.id||'')
  }finally{restoring=false}
 }
 return {set,pop}
}
