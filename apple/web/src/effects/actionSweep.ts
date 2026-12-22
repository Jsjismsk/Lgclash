import { actionRipple, stopActionRipple } from "../../../../src/experience/actionRipple"

let enabled=false
export function enableActionSweep() {
  enabled=true
  return ()=>{enabled=false;stopActionRipple()}
}

export async function sweepAction<T>(button: Element | null, work: Promise<T>, commit: (value: T) => void) {
  stopActionRipple()
  const box=enabled && button?.isConnected ? button.getBoundingClientRect() : undefined
  const value=await work
  const play=enabled && box && button?.isConnected
  commit(value)
  if(play && box)actionRipple(box)
}
