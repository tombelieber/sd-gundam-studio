// A session cookie can change in a second tab. Read fresh server state
// on notification without sending any pilot or session details between tabs.
export function onSessionChanges(refresh){
  let channel
  const attach=()=>{
    try{
      channel=new BroadcastChannel('pilot-session')
      channel.onmessage=e=>{if(e.data==='changed')refresh()}
    }catch{}
  }
  attach()
  addEventListener('online',refresh)
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')refresh()})
  addEventListener('pagehide',()=>{channel?.close();channel=null})
  addEventListener('pageshow',event=>{
    if(event.persisted){attach();refresh()}
  })
  return {changed(){
    try{channel?.postMessage('changed')}catch{}
  }}
}
