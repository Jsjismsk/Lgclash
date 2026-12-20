// The original 2D and projected scenes don't use a WebGL preview context.
// Share their initialization slots across the full gallery and scene picker.
type Start=()=>Promise<void>
export function makeSceneQueue(next:(run:()=>void)=>void){
  const pending=new Set<Start>()
  let running=0,scheduled=false
  function pump(){
    if(!pending.size||scheduled||running>=2)return
    scheduled=true
    next(()=>{
      scheduled=false
      const job=pending.values().next().value
      if(!job)return
      pending.delete(job)
      running++
      const done=()=>{running--;pump()}
      job().then(done,done)
      pump()
    })
  }
  return (job:Start)=>{
    pending.add(job)
    pump()
    return ()=>pending.delete(job)
  }
}
export const scheduleScene=makeSceneQueue(run=>{
  // Offscreen WKWebViews sometimes withhold their frame clock.
  const frame=requestAnimationFrame(()=>{clearTimeout(watchdog);run()})
  const watchdog=window.setTimeout(()=>{cancelAnimationFrame(frame);run()},160)
})
