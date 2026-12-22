// Return through the actual score before starting the next take. In particular
// the glow must recede before a fin folds and a detached pod has to reseat.
export function changeover(){
  let move=null,marker=null
  function queue(clip,at,next,target=null){
    const end=clip.type==='state'||at<clip.duration*.5?0:clip.duration
    const distance=Math.abs(at-end)
    if(distance<.055){move=null;next();return}
    move={target,from:at,to:end,dt:0,length:Math.min(.88,distance*.52),next}
  }
  function advance(dt){
    const m=move
    if(!m)return null
    m.dt+=dt
    if(m.dt>=m.length){
      move=null
      m.next()
      return null
    }
    const k=m.dt/m.length
    return m.from+(m.to-m.from)*(k*k*(3-2*k))
  }
  function hold(clip){marker=clip}
  function reached(clip,time){
    if(marker!==clip||time<clip.hero)return false
    marker=null
    return true
  }
  function cancel(){move=marker=null}
  return {queue,advance,hold,reached,cancel,get target(){return move?.target??null},get active(){return !!move}}
}
