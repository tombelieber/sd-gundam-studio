// Keep browser Back inside the open mobile sheet, including nested review.
export function sheetHistory() {
  const stack = []
  let returning = false
  const push = entry => {
    try { history.pushState({...history.state, imageNotes:entry.key}, '') }
    catch { return false }
    return true
  }
  addEventListener('popstate',()=>{
    if (returning) { returning=false;return }
    // Consecutive Back gestures may arrive before the asynchronous close event.
    while (stack.length && !stack.at(-1).dialog.open) stack.pop()
    const entry=stack.at(-1)
    if (!entry || history.state?.imageNotes===entry.key) return
    entry.cancel()
    if (entry.dialog.open) push(entry)
    else stack.pop()
  })
  return (dialog,cancel)=>{
    if (!matchMedia('(max-width:767px)').matches) return
    const entry={key:crypto.randomUUID(),dialog,cancel}
    if (!push(entry)) return
    stack.push(entry)
    dialog.addEventListener('close',()=>{
      const i=stack.indexOf(entry)
      if(i<0)return
      stack.splice(i,1)
      if (history.state?.imageNotes===entry.key) {
        returning=true
        history.back()
      }
    },{once:true})
  }
}
