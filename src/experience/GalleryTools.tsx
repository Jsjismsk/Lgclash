import { useEffect,useState } from "react"
import { Bookmark,Check,History,LocateFixed,Shuffle,X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Options,type Translate } from "./Studio"
import { decodeGallery,eligibleWallpaper,favorite,findPapers,galleryKey,visit,type ShowMode } from "./galleryState"
import "./gallery-tools.css"

export function useGallery<T extends string>(all:T[],id:T){
  const [memory,setMemory]=useState(()=>decodeGallery(localStorage.getItem(galleryKey)))
  const [mode,show]=useState<ShowMode>("all")
  const [query,search]=useState("")
  useEffect(()=>setMemory(state=>visit(state,id)),[id])
  useEffect(()=>{localStorage.setItem(galleryKey,JSON.stringify(memory))},[memory])
  const items=findPapers(all,memory,mode,query)
  function locate(){
    search("");show("all")
    requestAnimationFrame(()=>document.querySelector<HTMLElement>('[data-background="'+id+'"],[data-wallpaper-id="'+id+'"]')?.scrollIntoView({block:"center"}))
  }
  return {mode,show,query,search,items,memory,locate,
    order:(name:T)=>items.indexOf(name),
    mark:()=>setMemory(p=>favorite(p,id)),
    clear:()=>setMemory(p=>({...p,recent:[]})),
    previous:memory.recent.find(n=>n!==id && all.includes(n as T)) as T|undefined,
  }
}

export function GalleryTools<T extends string>({state,id,t,onChoose,disabled=false,input=false}:{
  state:ReturnType<typeof useGallery<T>>;id:T;t:Translate;onChoose:(n:T)=>void;disabled?:boolean;input?:boolean
}){
  const {memory,mode,show,items,query,search,previous}=state
  const bookmarked=memory.saved.includes(id)
  const pool=items.filter(name=>name!==id && name!=="photo" && name!=="solid")
  return <div className="gallery-tools">
    {input&&<div className="route-line"><Input type="search" aria-label={t("搜索动态背景","Search animated backgrounds")}
      placeholder={t("输入中文或英文名称","Chinese or English name")} spellCheck={false} value={query} maxLength={80}
      onChange={e=>search(e.target.value)}/>{!!query&&<Button type="button" size="icon-sm" variant="ghost" aria-label={t("清除关键词","Clear search")} onClick={()=>search("")}><X/></Button>}</div>}
    <Options label={t("背景列表","Background list")} value={mode} change={show}
      items={[["all",t("全部","All")],["saved",t("收藏","Saved")+" "+memory.saved.length],["recent",t("最近","Recent")+" "+memory.recent.length]] as const}/>
    <div className="gallery-commands">
      <Button type="button" size="sm" variant="outline" aria-pressed={bookmarked} disabled={disabled||!eligibleWallpaper(id)} onClick={state.mark}>
        {bookmarked?<Check data-icon="inline-start"/>:<Bookmark data-icon="inline-start"/>}
        {bookmarked?t("已收藏","Saved"):t("收藏当前","Save current")}</Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("换回上一个背景","Previous wallpaper")}
        disabled={!previous||disabled} onClick={()=>previous&&onChoose(previous)}><History/></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("随机切换","Shuffle")}
        disabled={disabled||!pool.length} onClick={()=>onChoose(pool[Math.floor(Math.random()*pool.length)])}><Shuffle/></Button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t("定位当前背景","Locate current")} onClick={state.locate}><LocateFixed/></Button>
    </div>
    <div className="route-line"><small className="design-note" role="status">{t("匹配 "+items.length+" 项",items.length+" matches")}</small>
      {mode==="recent"&&<Button type="button" variant="ghost" size="sm" disabled={!memory.recent.length} onClick={state.clear}>{t("清空最近","Clear recent")}</Button>}
    </div>
    {!items.length&&<p className="design-note">{mode==="saved"&&!query?t("选择背景后点「收藏当前」。","Choose a wallpaper, then save it."):t("没有匹配项，试试其他关键词。","No matches. Try a different search.")}</p>}
  </div>
}
