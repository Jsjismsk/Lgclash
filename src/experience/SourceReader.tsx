import { saveVisual, useVisual } from "./preferencesReact"
import { useDeferredValue,useMemo,useState } from "react"
import { ChevronDown,ChevronUp,FileSearch,Eye,EyeOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { DetailSheet } from "./PathMap"
import { Options,StudioSwitch,type Translate } from "./Studio"
import { documentMap,lineMatches,differences } from "./documentMap"
import { displayVolume } from "../timeline"
import "./reader.css"

type Props={source:string;effective?:string; t:Translate}

export function SourceReader({t,...props}:Props) {
 const label=t("配置检查","Inspect profile")
 return <DetailSheet title={label} subtitle={t("结构视图只列出已知的顶层字段和行数。展开片段时可能包含凭据，请勿分享。","The outline lists known top-level keys and line counts. Revealed lines may contain credentials.")}
   trigger={<Button type="button" size="sm" variant="outline" aria-label={label} className="reader-trigger"><FileSearch data-icon="inline-start"/>{t("检查","Inspect")}</Button>}>
   {()=><Reader t={t} {...props}/>}
 </DetailSheet>
}

function Reader({t,source,effective}:Props){
 const {wrap,leading}=useVisual()
 const [tab,go]=useState<"source"|"merged"|"diff">("source")
 const original=useMemo(()=>documentMap(source),[source])
 const merged=useMemo(()=>effective && effective!==source ? documentMap(effective) : original,[effective,source,original])
 const doc=tab==="merged"?merged:original
 const [filter,set]=useState("")
 const [exact,match]=useState(false)
 const [index,focus]=useState(0)
 const [visible,reveal]=useState(false)
 const query=useDeferredValue(filter)
 const hits=useMemo(()=>lineMatches(doc.lines,query,exact),[doc,query,exact])
 const here=hits[index]??0
 const [changesOnly,restrict]=useState(true)
 const delta=useMemo(()=>tab==="diff"?differences(original,merged):[],[original,merged,tab])
 function find(text:string){focus(0);set(text);reveal(false)}
 const shifts:Record<string,string>={added:t("新增","New"),removed:t("移除","Removed"),changed:t("文本变化","Changed"),same:t("相同","Unchanged")}
 return <>
   <StudioSwitch label={t("配置原文自动换行","Wrap source lines")} value={wrap==="yes"} change={v=>saveVisual({wrap:v?"yes":"no"})}/>
   <Options label={t("原文行距","Line spacing")} value={leading} change={value=>saveVisual({leading:value})}
     items={[["dense",t("紧凑行距","Tight")],["normal",t("标准行距","Normal")],["loose",t("宽松行距","Open")]] as const}/>
   {original!==merged&&<Options label={t("检查范围","Inspection scope")} value={tab}
      items={[["source",t("原文","Source")],["merged",t("合并后","Merged")],["diff",t("比较","Compare")]] as const}
      change={value=>{go(value);find("")}}/>}
   {tab==="diff"?<>
     <StudioSwitch label={t("只看变化","Changes only")} value={changesOnly} change={restrict}/>
     <p className="design-note">{t("比较顶层区块的文本和行数。缩进、排序或注释变化也会计入。","Compares text and line counts by top-level key. Includes formatting and comment changes.")}</p>
     <div className="section-index">{delta.filter(row=>!changesOnly||row.kind!=="same").map(row=>
       <Button type="button" variant="outline" key={row.key} onClick={()=>{
         const ref=(row.to?merged:original).sections.find(item=>item.key===row.key)
         if(ref){go(row.to?"merged":"source");find("#"+ref.start)}
       }}>
         <b>{row.key}</b><small>{shifts[row.kind]}</small><small>{row.from} → {row.to}</small>
       </Button>)}</div>
     {!delta.some(row=>!changesOnly||row.kind!=="same") && <p>{t("当前范围没有可比较的变化。","No comparable changes in this view.")}</p>}
   </>:<>
    <div className="route-line"><span>{t(doc.lines.length+" 行",doc.lines.length+" lines")}</span><span>{displayVolume(doc.bytes,false)}</span></div>
    <Input type="search" className="reader-search" aria-label={t("查找内容或行号","Find text or line")} placeholder={t("关键词或 #行号","Text or #line")}
      spellCheck={false} autoCapitalize="none" autoComplete="off" value={filter} maxLength={128}
      onChange={e=>find(e.target.value)}
      onKeyDown={e=>{if(e.key==="Enter"&&!e.nativeEvent.isComposing&&hits.length){e.preventDefault();focus((index+(e.shiftKey?-1:1)+hits.length)%hits.length)}}}/>
    <StudioSwitch label={t("区分大小写","Case sensitive")} value={exact} change={v=>{focus(0);match(v);reveal(false)}}/>
    {filter && <div className="route-line">
      <small role="status">{here?t("第 "+here+" 行","Line "+here)+" ("+(index+1)+"/"+hits.length+")":t("无匹配","No results")}</small>
      <Button variant="ghost" type="button" size="icon-sm" disabled={hits.length<2} onClick={()=>focus((index+hits.length-1)%hits.length)} aria-label={t("上一个匹配","Previous match")}><ChevronUp/></Button>
      <Button variant="ghost" type="button" size="icon-sm" disabled={hits.length<2} onClick={()=>focus((index+1)%hits.length)} aria-label={t("下一个匹配","Next match")}><ChevronDown/></Button>
    </div>}
    {here>0&&<Button type="button" variant="outline" aria-pressed={visible} className="reader-reveal" onClick={()=>reveal(v=>!v)}>
     {visible?<EyeOff data-icon="inline-start"/>:<Eye data-icon="inline-start"/>}
     {visible?t("隐藏片段","Hide lines"):t("显示附近原文","Reveal nearby lines")}</Button>}
    {visible&&here>0&&<div className="reader-lines">
       {doc.lines.slice(Math.max(0,here-4),here+3).map((line,i)=>{
         const n=Math.max(1,here-3)+i
         return <div key={n} data-current={here===n}><small>{n}</small><code>{line.slice(0,4096)}{line.length>4096?"…":""}</code></div>
       })}
    </div>}
    <div className="section-index">
      {doc.sections.slice(0,64).map(section=><Button type="button" variant="outline" key={section.start}
        onClick={()=>find("#"+section.start)}>
        <b>{section.key}</b><small>{section.start}–{section.end}</small></Button>)}
    </div>
    <small>{t("行号按本地文本计算。行内 JSON 和自定义字段可用关键词定位。合并视图不含系统接管参数。","Line numbers refer to local text. Search for inline JSON and custom keys. Merged text excludes system-managed settings.")}</small>
   </>}
 </>
}
