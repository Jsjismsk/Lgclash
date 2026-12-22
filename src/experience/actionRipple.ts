// A confirmation should not block a click while the whole page is rasterized.
// Use one small gradient texture on the compositor. It never takes focus or input.
let active: (()=>void) | undefined

export function stopActionRipple() {
  active?.()
}

export function actionRipple(box: DOMRect) {
  stopActionRipple()
  const reduced=matchMedia("(prefers-reduced-motion: reduce)")
  const root=document.documentElement
  if (reduced.matches || document.hidden || root.dataset.pace==="still" || root.dataset.frameBudget==="still") return
  const x=box.left+box.width/2, y=box.top+box.height/2
  const span=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y))
  const el=document.createElement("div")
  el.setAttribute("aria-hidden","true")
  el.dataset.glassSkip=""
  el.className="action-ripple"
  el.style.left=x+"px";el.style.top=y+"px"
  const cleanup=new AbortController()
  function finish() {
    cleanup.abort()
    el.remove()
    if(active===finish)active=undefined
  }
  active=finish
  for (const type of ["pointerdown","keydown","wheel","resize","hashchange","pagehide","visibilitychange"]) {
    window.addEventListener(type,finish,{capture:true,passive:true,signal:cleanup.signal})
  }
  reduced.addEventListener("change",finish,{signal:cleanup.signal})
  document.body.append(el)
  try {
    const animation=el.animate([
      {transform:"scale(.08)",opacity:0},
      {opacity:.8,offset:.19},
      {transform:"scale("+span/96+")",opacity:0},
    ],{duration:700,easing:"cubic-bezier(.16,.7,.24,1)"})
    animation.onfinish=animation.oncancel=finish
  }catch{finish()}
  return finish
}
