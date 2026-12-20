import { useEffect,useId,useRef,useState } from "react"
import { Activity,Archive,ClipboardList,CloudCog,FileSliders,Home,Info,LayoutGrid,Palette,Pin,Search,Settings,Shuffle,SlidersHorizontal,Waypoints,Wifi } from "lucide-react"
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription } from "../components/ui/dialog"
import {Button} from "@/components/ui/button"
import {Input} from "@/components/ui/input"
import {keyFor,readHistory,searchActions,type Place,type CommandItem} from "./commands"
import type {Translate} from "./Studio"
import "./commands.css"

const icons={home:Home,profiles:FileSliders,proxy:Waypoints,requests:Activity,rules:Shuffle,theme:Palette,settings:Settings,usage:Activity,advanced:Wifi,resources:Archive,backup:CloudCog,access:ClipboardList,about:Info,logs:LayoutGrid}
const pinsKey="lg.quick.pins",recentKey="lg.quick.recent"
export function openCommands(){ window.dispatchEvent(new Event("lg:commands")) }

function openPanel(id:string){
  // Wait for the destination to mount, even when the WebView is not drawing frames.
  const observer=new MutationObserver(locate)
  const timer=window.setTimeout(stop,2500)
  function stop(){observer.disconnect();clearTimeout(timer)}
  function locate(){
    const box=document.querySelector<HTMLDetailsElement>('[data-panel="'+id+'"]')
    if(!box || box.closest("[inert]") || document.querySelector(".command-sheet"))return
    stop()
    box.open=true
    requestAnimationFrame(()=>{
      if(!box.isConnected)return
      box.scrollIntoView({block:"start"})
      box.querySelector<HTMLElement>("summary")?.focus({preventScroll:true})
    })
  }
  observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:["inert"]})
  locate()
}

export function CommandPalette({system,t,hasProfile,navigate}:{
  t:Translate;system:"mac"|"android";hasProfile:boolean;navigate:(page:Place)=>void
}){
  const [open,setOpen]=useState(false)
  const [search,filter]=useState("")
  const [pins,setPins]=useState(()=>readHistory(localStorage.getItem(pinsKey)))
  const [recent,setRecent]=useState(()=>readHistory(localStorage.getItem(recentKey)))
  const [cursor,move]=useState(0)
  const field=useRef<HTMLInputElement>(null)
  const list=useRef<HTMLDivElement>(null)
  const id=useId()
  const matches=searchActions(search,system,hasProfile,pins,recent)
  const selected=Math.min(matches.length-1,cursor)
  useEffect(()=>{
    function show(){
      if(document.querySelector('[role=dialog],[role=alertdialog]'))return
      move(0);filter("");setOpen(true)
    }
    function key(event:KeyboardEvent){
      if((event.metaKey||event.ctrlKey) && !event.altKey && !event.isComposing && event.key.toLowerCase()==="k"){
        event.preventDefault();show()
      }
    }
    window.addEventListener("lg:commands",show)
    window.addEventListener("keydown",key)
    return ()=>{window.removeEventListener("lg:commands",show);window.removeEventListener("keydown",key)}
  },[])
  function visit(item:CommandItem){
    const key=keyFor(item)
    const next=[key,...recent.filter(x=>x!==key)].slice(0,6)
    localStorage.setItem(recentKey,JSON.stringify(next));setRecent(next)
    setOpen(false)
    navigate(item.place)
    if(item.panel)openPanel(item.panel)
  }
  function pin(key:string){
    const next=pins.includes(key)?pins.filter(k=>k!==key):[key,...pins].slice(0,6)
    setPins(next);move(0)
    localStorage.setItem(pinsKey,JSON.stringify(next))
    field.current?.focus()
  }
  function jump(i:number){
    move(i)
    list.current?.children[i]?.scrollIntoView({block:"nearest"})
  }
  return <Dialog open={open} onOpenChange={setOpen}>
    {open&&<DialogContent className="command-sheet" data-glass-skip="" onOpenAutoFocus={e=>{e.preventDefault();field.current?.focus()}}>
      <DialogHeader>
        <DialogTitle>{t("快速前往","Quick open")}</DialogTitle>
        <DialogDescription>{t("只跳转页面，不会更改连接状态。可固定六个常用入口。","Navigate without changing your connection. Pin up to six shortcuts.")}</DialogDescription>
      </DialogHeader>
      <div className="command-query"><Search aria-hidden/>
        <Input ref={field} type="search" role="combobox" aria-expanded aria-autocomplete="list" aria-controls={id} aria-label={t("查找功能","Find features")}
          aria-activedescendant={matches.length?id+selected:undefined} autoCapitalize="none" autoComplete="off" maxLength={80} value={search}
          placeholder={t("输入功能或设置名","Feature or setting")}
          onChange={e=>{filter(e.target.value);move(0);if(list.current)list.current.scrollTop=0}}
          onKeyDown={e=>{
            if(e.nativeEvent.isComposing || !matches.length)return
            if(e.key==="ArrowDown"||e.key==="ArrowUp"){
              e.preventDefault();jump((selected+(e.key==="ArrowDown"?1:-1)+matches.length)%matches.length)
            }
            if(e.key==="Enter"){e.preventDefault();visit(matches[selected])}
          }}/>
      </div>
      <div id={id} ref={list} className="command-results" role="listbox" aria-label={t("匹配功能","Matches")}>
        {matches.map((item,i)=>{
          const key=keyFor(item)
          const pinned=pins.includes(key)
          const Icon=item.panel?SlidersHorizontal:icons[item.place]
          const label=t(item.zh,item.en)
          return <div className="command-entry" key={key} data-current={i===selected}>
            <Button id={id+i} variant="ghost" role="option" type="button" aria-selected={i===selected} aria-label={label}
              onClick={()=>visit(item)}>
              <Icon data-icon="inline-start" className="nav-symbol" aria-hidden/>
              <span>{label}</span>
              {!pinned&&recent.includes(key)&&<small>{t("最近","Recent")}</small>}
            </Button>
            <Button type="button" size="icon" variant="ghost" onClick={()=>pin(key)} aria-pressed={pinned}
              aria-label={(pinned?t("取消固定 ","Unpin "):t("固定 ","Pin "))+label}><Pin/></Button>
          </div>
        })}
        {!matches.length&&<p role="status">{t("未找到入口，试试主题、规则或流量。","Try theme, rules or traffic.")}</p>}
      </div>
      <div className="command-end"><small>{system==="mac"?"⌘ K":"Ctrl K"}　↑ ↓　{t("回车打开","Enter")}</small>
        {recent.length>0&&<Button variant="ghost" type="button" size="sm" onClick={()=>{
          localStorage.removeItem(recentKey);setRecent([])
        }}>{t("清空最近","Clear recent")}</Button>}</div>
    </DialogContent>}
  </Dialog>
}
