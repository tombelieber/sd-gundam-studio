// The Studio and the game share an explicit "activate" message. A controller
// change from another tab may offer an update, but must never reload a match.
export async function gameUpdates(hangar,button){
  if(!window.gameWorker)return
  const service=navigator.serviceWorker
  const reg=await window.gameWorker??await service.getRegistration('/')
  const version=document.querySelector('meta[name=game-revision]')?.content
  if(!reg||reg.scope!==location.origin+'/'||!version)return
  let ready=false,lastCheck=Date.now(),controller=service.controller
  const display=()=>{button.hidden=!ready||!navigator.onLine}
  function query(worker){
    if(worker&&worker.state!=='redundant')worker.postMessage({type:'play-revision'})
  }
  function observe(){
    const worker=reg.installing
    if(!worker)return query(reg.waiting)
    const onState=()=>{
      if(worker.state==='installing')return
      worker.removeEventListener('statechange',onState)
      if(worker.state==='installed')query(worker)
    }
    worker.addEventListener('statechange',onState)
    onState()
  }
  // Read the build stamp from the worker itself. This also detects new styles
  // or maps without requesting a second copy of the page.
  service.addEventListener('message',({data,source})=>{
    if(data?.type!=='play-revision'||!/^[0-9a-f]{16}$/.test(data.revision))return
    if(source!==(reg.waiting??reg.active))return
    ready=data.revision!==version
    display()
  })
  service.addEventListener('controllerchange',()=>{
    controller=service.controller
    query(reg.waiting??controller)
  })
  reg.addEventListener('updatefound',observe)
  observe()
  function refresh(){
    display()
    if(hangar.hidden||!navigator.onLine)return
    if(controller!==service.controller)query(controller=service.controller)
    query(reg.waiting)
    if(Date.now()-lastCheck<60000)return
    lastCheck=Date.now()
    reg.update().catch(()=>{})
  }
  addEventListener('online',refresh)
  addEventListener('offline',display)
  addEventListener('pageshow',e=>{if(e.persisted)refresh()})
  addEventListener('popstate',refresh)
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()})
  new MutationObserver(()=>{if(!hangar.hidden)refresh()}).observe(hangar,{attributes:true,attributeFilter:['hidden']})
  button.onclick=()=>{
    if(!ready||button.disabled||hangar.hidden||!navigator.onLine)return
    button.disabled=true
    button.setAttribute('aria-busy','true')
    const finish=()=>{
      service.removeEventListener('controllerchange',finish)
      clearTimeout(timer)
      button.removeAttribute('aria-busy')
      button.disabled=false
      if(!hangar.hidden&&!document.querySelector('dialog[open]')&&navigator.onLine)location.reload()
    }
    const timer=setTimeout(finish,4500)
    if(!reg.waiting)return finish()
    service.addEventListener('controllerchange',finish,{once:true})
    try{reg.waiting.postMessage('activate')}catch{finish()}
  }
}
