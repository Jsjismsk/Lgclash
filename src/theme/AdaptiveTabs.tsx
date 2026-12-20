import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control"
import { GlassTabs, type GlassTabsProps } from "@/components/liquid-glass"
import { useAppearance } from "./appearance"

// These two rails divide the available space equally. Preserve the same
// segmented-control semantics on the static renderer without resampling
// a large scroll surface through a travelling WebGL lens on every tap.
export function AdaptiveTabs<T extends string>(props:GlassTabsProps<T>){
  const {graphics}=useAppearance()
  if(graphics!=="static")return <GlassTabs {...props}/>
  const {options,value,onValueChange}=props
  const current=options.findIndex(item=>item.value===value)
  const n=Math.max(1,options.length)
  return <SegmentedControl<T> aria-label={props["aria-label"]} value={value}
    onValueChange={next=>{if(next!==null)onValueChange(next)}} data-glass-host=""
    className={"fallback-tabs relative isolate inline-flex items-center rounded-full gap-1 p-1 "+(props.className??"")}>
    {current>=0&&<span aria-hidden className="fallback-rail">
      <span aria-hidden data-glass-highlight="" className={props.highlightClassName} style={{
        width:"calc(100% / "+n+" - 4px)",transform:"translate3d(calc("+current+" * (100% + 4px)),0,0)"
      }}/>
    </span>}
    {options.map(item=><SegmentedControlItem key={item.value} aria-label={item["aria-label"]} value={item.value}
      className="relative inline-flex min-w-0 h-10 px-4 gap-2 items-center justify-center font-semibold text-sm rounded-full [&_svg]:size-4 select-none whitespace-nowrap">
      {item.icon&&<span className="flex">{item.icon}</span>}
      <span>{item.label}</span>
    </SegmentedControlItem>)}
  </SegmentedControl>
}
