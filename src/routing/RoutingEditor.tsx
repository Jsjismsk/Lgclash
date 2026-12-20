import { useRef, useState, type PointerEvent } from "react"
import { ChevronDown, ChevronUp, FolderSync, GripVertical, ListPlus, Network, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { ChainShelf } from "./ChainShelf"
import { Help } from "./Help"
import { move, newSource, type Catalog, type RouteEdits, type RuleSource, type Translate } from "./model"

interface Props {
  profileId:string
  draft: RouteEdits
  catalog: Catalog
  update: (patch: Partial<RouteEdits>) => void
  disabled: boolean
  t: Translate
}

export function Pick({label, value, options, set}: {
  label: string; value: string; options: [string,string][]; set: (value: string) => void
}) {
  return <Select value={value} onValueChange={set}>
    <SelectTrigger aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
    <SelectContent position="popper" collisionPadding={12} className="profile-popup route-select" data-glass-skip="">
      <SelectGroup>{options.map(([id,text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}</SelectGroup>
    </SelectContent>
  </Select>
}

function Chain({profileId,draft:{chain}, catalog, update, disabled, t}:Props) {
  const [picked, setPicked] = useState("")
  const [drag,setDrag] = useState<{source: number; index: number} | null>(null)
  const [limit,setLimit] = useState(80)
  const list = useRef<HTMLOListElement>(null)
  const remaining = catalog.nodes.filter(n => !chain.includes(n))
  const chosen = remaining.includes(picked) ? picked : remaining[0]
  const label = t("链式代理","Proxy chain")
  function nearest(event: PointerEvent) {
    const rows = Array.from(list.current!.children)
    const distance = rows.map(row => {
      const rect = row.getBoundingClientRect()
      return Math.abs(rect.top + rect.height / 2 - event.clientY)
    })
    return distance.indexOf(Math.min(...distance))
  }
  function insertion(e:PointerEvent) {
    const rail=list.current
    if (!rail) return -1
    const bounds=rail.getBoundingClientRect()
    if(e.clientX<bounds.left-6 || e.clientX>bounds.right+6 || e.clientY<bounds.top-8 || e.clientY>bounds.bottom+6)return -1
    for(let i=0;i<chain.length;i++){
      const row=rail.children[i].getBoundingClientRect()
      if(e.clientY<row.top+row.height/2)return i
    }
    return chain.length
  }
  function insert(i:number) {
    if(disabled || !chosen || i<0 || i>chain.length || chain.length>=8 || chain.includes(chosen))return
    update({chain:[...chain.slice(0,i),chosen,...chain.slice(i)]})
    setPicked("")
  }
  function reorder(source:number,index:number) { update({chain: move(chain,source,index)}) }
  return <details className="routing-panel route-chain">
    <summary><Network aria-hidden /><span>{label}</span><small>{chain.length ? t(chain.length+" 跳",chain.length+" hops") : t("未启用","Off")}</small><ChevronDown aria-hidden /></summary>
    <div className="route-body">
      <div className="route-subtitle"><strong>{t("从入口到出口","Entry to exit")}</strong><Help t={t} label={label} topic="chain"/></div>
      <FieldDescription>{disabled ? t("启用本配置覆写后可编辑。","Enable overrides to edit.") :
        t("拖入候选节点或拖动手柄排序。保存后选用最后一跳，连接会经过上方各跳。","Drag a candidate into the chain, then reorder with the handles. Select the exit after saving.")}</FieldDescription>
      <fieldset disabled={disabled} className="route-stack">
        {catalog.nodes.length < 2 && <FieldDescription>{t("至少需要两个未绑定前置代理的静态节点。","Two static nodes without a dialer are required.")}</FieldDescription>}
        {(chain.length>0 || !!chosen) && <ol ref={list} className="hop-list" data-adding={drag?.source===-1}>
          {!chain.length && <li className="hop-start" data-drop={drag?.index===0}>{t("把入口节点拖到这里","Drop the entry node here")}</li>}
          {chain.map((name,i) => <li key={name} data-origin={drag?.source===i} data-drop={drag?.source!==-1 && drag?.index===i}
            data-before={drag?.source===-1 && drag.index===i}
            data-after={drag?.source===-1 && drag.index===chain.length && i===chain.length-1}
            data-missing={!catalog.nodes.includes(name)}>
            <Button type="button" variant="ghost" size="icon" className="hop-grip" aria-label={t("拖动排序 ","Drag to sort ")+name}
              onPointerDown={e => {
                if (!e.isPrimary || e.button !== 0 || disabled) return
                e.currentTarget.setPointerCapture(e.pointerId)
                setDrag({source:i,index:i})
              }}
              onPointerMove={e => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                const index = nearest(e)
                setDrag(prev => prev && prev.index!==index ? {...prev,index} : prev)
              }}
              onPointerUp={e => {
                if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
                e.currentTarget.releasePointerCapture(e.pointerId)
                setDrag(null)
                if (!disabled) reorder(i,nearest(e))
              }}
              onPointerCancel={()=>setDrag(null)} onLostPointerCapture={()=>setDrag(null)}
              onKeyDown={e=>{
                if (e.key==="ArrowUp" || e.key==="ArrowDown") {
                  e.preventDefault()
                  reorder(i,i+(e.key==="ArrowUp"?-1:1))
                }
              }}><GripVertical aria-hidden /></Button>
            <div className="hop-copy">
              <small>{i===0?t("入口","Entry"):i===chain.length-1?t("出口","Exit"):t("中继","Relay")} · {i+1}</small>
              <strong title={name}>{name}</strong>
            </div>
            <Button type="button" size="icon-sm" variant="ghost" disabled={!i} aria-label={t("上移 ","Move up ")+name} onClick={()=>reorder(i,i-1)}><ChevronUp /></Button>
            <Button type="button" size="icon-sm" variant="ghost" disabled={i===chain.length-1} aria-label={t("下移 ","Move down ")+name} onClick={()=>reorder(i,i+1)}><ChevronDown /></Button>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("移除 ","Remove ")+name} onClick={()=>update({chain:chain.filter(n=>n!==name)})}><Trash2 /></Button>
          </li>)}
        </ol>}
        {chosen && chain.length < 8 && <div className="route-line hop-palette">
          <Button type="button" size="icon" variant="ghost" className="hop-grip" aria-label={t("拖入 ","Drag in ")+chosen}
            onPointerDown={e=>{
              if(disabled || !e.isPrimary || e.button!==0)return
              e.currentTarget.setPointerCapture(e.pointerId)
              setDrag({source:-1,index:-1})
            }}
            onPointerMove={e=>{
              if(!e.currentTarget.hasPointerCapture(e.pointerId))return
              const index=insertion(e)
              setDrag(prev=>prev && prev.index!==index?{source:-1,index}:prev)
            }}
            onPointerUp={e=>{
              if(!e.currentTarget.hasPointerCapture(e.pointerId))return
              e.currentTarget.releasePointerCapture(e.pointerId)
              insert(insertion(e));setDrag(null)
            }}
            onPointerCancel={()=>setDrag(null)} onLostPointerCapture={()=>setDrag(null)}
            onClick={e=>{if(!e.detail)insert(chain.length)}}><GripVertical aria-hidden/></Button>
          <Pick label={t("选择节点","Choose node")} value={chosen} options={remaining.slice(0,limit).map(n=>[n,n])} set={setPicked}/>
          <Button type="button" variant="outline" onClick={()=>insert(chain.length)}>
            <Plus data-icon="inline-start"/>{t("加一跳","Add hop")}</Button>
        </div>}
        {remaining.length>limit && chain.length<8 && <Button type="button" variant="ghost" onClick={()=>setLimit(remaining.length)}>
          {t("显示全部可选节点","Include all available nodes")} · {remaining.length}</Button>}
        {chain.length>0 && <div className="route-line">
          <FieldDescription aria-live="polite">{[t("本机","Device"),...chain,t("目标","Destination")].join(" → ")}</FieldDescription>
          <Button type="button" variant="ghost" size="sm" onClick={()=>update({chain:[]})}>{t("清空","Clear")}</Button>
        </div>}
        <ChainShelf key={profileId} id={profileId} nodes={catalog.nodes} t={t} hops={chain} load={next=>update({chain:next})}/>
      </fieldset>
    </div>
  </details>
}

function Source({source:s, change, catalog, remove, t}:{
  source: RuleSource; change: (patch: Partial<RuleSource>)=>void; catalog:Catalog; remove:()=>void; t:Translate
}) {
  const [inline,setInline]=useState(Boolean(s.payload))
  const [url,setURL]=useState(s.url)
  const [payload,setPayload]=useState(s.payload)
  const existing=catalog.sources.includes(s.name)
  const targets=[...new Set([...catalog.targets,...catalog.nodes])]
  const behaviors:[string,string][]=[["classical",t("常规规则","Classical")],["domain",t("域名","Domain")],["ipcidr",t("IP 网段","IP ranges")]]
  return <FieldGroup className="source-fields">
    <div className="route-line">
      <Input value={s.name} spellCheck={false} autoCapitalize="none" aria-label={t("规则集名称","Rule set name")} placeholder={t("规则集名称","Rule set name")} onChange={e=>change({name:e.target.value})}/>
      <Button type="button" variant="ghost" size="icon" onClick={remove} aria-label={t("移除来源","Remove source")}><Trash2 /></Button>
    </div>
    <div className="route-columns">
      <Pick value={inline?"inline":"https"} label={t("来源","Source")} options={[["https","HTTPS"],["inline",t("内联","Inline")]]}
        set={v=>{setInline(v==="inline");change({payload:v==="inline"?payload:"",url:v==="inline"?"":url,format:"yaml"})}}/>
      <Pick label={t("匹配类型","Match type")} value={s.behavior} options={behaviors}
        set={v=>change({behavior:v as RuleSource["behavior"],noResolve:v==="domain"?false:s.noResolve,format:v==="classical" && s.format==="mrs"?"yaml":s.format})}/>
    </div>
    {inline ? <Textarea rows={4} autoCapitalize="none" spellCheck={false} value={s.payload}
      placeholder={s.behavior==="domain"?"+.example.org":s.behavior==="ipcidr"?"192.0.2.0/24":"DOMAIN-SUFFIX,example.org"}
      aria-label={t("每行一条","One rule per line")} onChange={e=>{setPayload(e.target.value);change({payload:e.target.value})}}/> :
      <>
        <Input type="url" spellCheck={false} autoComplete="off" autoCapitalize="none" value={s.url} placeholder="https://…" aria-label={t("规则集地址","Rule set URL")}
          onChange={e=>{setURL(e.target.value);change({url:e.target.value.trim()})}} />
        <div className="route-columns">
          <Field><FieldLabel>{t("格式","Format")}</FieldLabel>
            <Pick label={t("规则格式","Source format")} value={s.format} options={(s.behavior==="classical"?["yaml","text"]:["yaml","text","mrs"]).map(v=>[v,v.toUpperCase()])}
              set={v=>change({format:v as RuleSource["format"]})}/></Field>
          <Field><FieldLabel>{t("间隔（秒）","Interval (s)")}</FieldLabel>
            <Input inputMode="numeric" value={s.interval||""} aria-label={t("更新间隔","Update interval")}
              onChange={e=>{if(/^\d{0,7}$/.test(e.target.value))change({interval:Number(e.target.value)})}}/></Field>
        </div>
      </>}
    <Field>
      <FieldLabel>{t("命中策略","Policy")}</FieldLabel>
      <Pick label={t("命中策略","Policy")} value={s.target||"::keep"} set={v=>change({target:v==="::keep"?"":v})}
        options={[...(existing?[["::keep",t("沿用已有规则","Keep existing rules")] as [string,string]]:[]),...targets.map(n=>[n,n] as [string,string])]}/>
    </Field>
    {s.target && s.behavior!=="domain" && <Field orientation="horizontal"><FieldLabel>{t("跳过 IP 解析","Skip IP resolution")}</FieldLabel>
      <Switch aria-label="no-resolve" checked={s.noResolve} onCheckedChange={noResolve=>change({noResolve})}/></Field>}
    <FieldDescription>{s.target ? ["RULE-SET",s.name||"…",s.target].join(",")+(s.noResolve?",no-resolve":"") : t("仅替换来源，沿用原有匹配顺序。","Replace only the source and keep rule order.")}</FieldDescription>
  </FieldGroup>
}

export function RoutingEditor(props: Props) {
  const { t, draft:{ruleSources}, catalog, update, disabled } = props
  const label=t("规则集来源","Rule set sources")
  const available=catalog.sources.filter(name=>!ruleSources.some(s=>s.name===name))
  const [selected,select]=useState("")
  const replacement=available.includes(selected)?selected:available[0]
  const ids = useRef(ruleSources.map((_,i)=>i))
  const seq = useRef(ruleSources.length)
  function add(name:string) {
    ids.current.push(seq.current++)
    update({ruleSources:[...ruleSources,newSource(name)]})
  }
  return <div className="route-editor">
    <Chain {...props}/>
    <details className="routing-panel route-sets">
      <summary><FolderSync aria-hidden/><span>{label}</span><small>{catalog.sources.length} + {ruleSources.length}</small><ChevronDown aria-hidden/></summary>
      <div className="route-body">
        <div className="route-subtitle"><strong>{t("添加或替换","Add or replace")}</strong><Help label={label} topic="rules" t={t}/></div>
        <FieldDescription>{disabled?t("启用本配置覆写后可编辑。","Enable overrides to edit."):t("原有规则集可更换来源。新规则按下列顺序优先于订阅规则。","Replace sources or add rules before subscription rules in this order.")}</FieldDescription>
        <fieldset disabled={disabled} className="route-stack">
          {replacement && <div className="route-line">
            <Pick label={t("配置中的规则集","Profile sets")} options={available.map(n=>[n,n])} value={replacement} set={select}/>
            <Button type="button" variant="outline" onClick={()=>add(replacement)} disabled={ruleSources.length>=64}>{t("替换来源","Replace")}</Button>
          </div>}
          {ruleSources.map((s,i)=><Source key={ids.current[i]} source={s} t={t} catalog={catalog}
            change={patch=>update({ruleSources:ruleSources.map((item,j)=>i===j?{...item,...patch}:item)})}
            remove={()=>{ids.current.splice(i,1);update({ruleSources:ruleSources.filter((_,j)=>i!==j)})}}/>)}
          <Button type="button" variant="outline" disabled={ruleSources.length>=64} onClick={()=>add("")}>
            <ListPlus data-icon="inline-start"/>{t("添加规则集","Add rule set")}
          </Button>
        </fieldset>
      </div>
    </details>
  </div>
}
