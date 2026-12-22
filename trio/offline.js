// Send only the current model's small catalog to its active Studio worker.
// Let GLB decoding, shader warm-up and the first interactive paint finish first.
export function saveCatalog(actions){
 const {serviceWorker,connection}=navigator
 if(!serviceWorker||connection?.saveData||navigator.onLine===false)return
 const run=()=>{
  if(!serviceWorker.controller||connection?.saveData||navigator.onLine===false)return
  serviceWorker.controller.postMessage({type:'cache-catalog',clips:actions.map(a=>a.id)})
 }
 if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:2200})
 else setTimeout(run,600)
}
