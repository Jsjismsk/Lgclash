import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from "react"
import {ArrowDown,ArrowUp,ChevronsUpDown} from "@/icons"
import {orderRows,trafficValue,type Sample,type SortValue,type TrafficOrder} from "../connectionRates"
import {meanDuration,type BreakdownRow} from "../connectionInsights"
import type {Translate} from "./Studio"
import "./flow-table.css"

export type FlowColumn<Row>={
 id:string; label:string; width:number; text?:boolean
 read?:(row:Row)=>SortValue
 cell?:(row:Row)=>ReactNode
}
type Props<Row>={
 rows:readonly Row[]; columns:FlowColumn<Row>[]; rowKey:(row:Row)=>string
 initialOrder:string; title:string; hold?:(paused:boolean)=>void
}

// A native table keeps column and header semantics. Only the viewport and
// overscan rows are mounted; spacers stand in for the rest of the sorted data.
export function FlowTable<Row>({rows,columns,rowKey,initialOrder,title,hold}:Props<Row>){
 const [{id,descending},sort]=useState({id:initialOrder,descending:true})
 const column=columns.find(c=>c.id===id)
 const widths=columns.map(({width},i)=>`var(--flow-col-${i},${i?width+"rem":`min(${width}rem,45vw)`})`)
 const list=useRef<HTMLDivElement>(null)
 const probe=useRef<HTMLSpanElement>(null)
 const [height,measure]=useState(64)
 const [size,resize]=useState(16)
 const [offset,from]=useState(0)
 const ordered=useMemo(()=>column?.read?orderRows(rows,column.read,descending):rows,[rows,column,descending])
 const first=Math.min(offset,Math.max(0,rows.length-size))
 const after=Math.min(rows.length,first+size)
 useLayoutEffect(()=>{
   const scroller=list.current!, sample=probe.current!
   const observer=new ResizeObserver(()=>{
     const h=Number.parseFloat(getComputedStyle(sample).height)
     if(h<=0)return
     measure(h)
     resize(Math.max(10,Math.ceil(scroller.clientHeight/h)+10))
     from(Math.max(0,Math.floor(scroller.scrollTop/h)-5))
   })
   observer.observe(scroller);observer.observe(sample)
   return ()=>observer.disconnect()
 },[])
 function select(key:FlowColumn<Row>){
   sort({id:key.id,descending:id===key.id?!descending:!key.text})
   if(list.current)list.current.scrollTop=0
   from(0);hold?.(false)
 }
 function spacer(count:number){
   return <tr aria-hidden="true" className="flow-spacer"><td colSpan={columns.length} style={{height:height*count}}/></tr>
 }
 return <div className="flow-scroller" ref={list} role="region" aria-label={title} tabIndex={0} data-glass-skip=""
   onScroll={e=>{
     const y=e.currentTarget.scrollTop
     hold?.(y>1)
     from(Math.max(0,Math.floor(y/height)-5))
   }}>
   <span aria-hidden="true" className="flow-measure" ref={probe}/>
   {/* WebKit clamps scrollTop when rows are removed before the new window
       is inserted. Keep the scroll extent stable for the entire update. */}
   <div style={{minHeight:height*rows.length}}>
   <table className="flow-table" aria-label={title} aria-rowcount={rows.length+1}
     style={{minWidth:"calc("+widths.join(" + ")+")"}}>
     <colgroup>{columns.map((c,i)=><col key={c.id} style={i?{width:widths[i]}:undefined}/>)}</colgroup>
     <thead><tr aria-rowindex={1}>{columns.map(c=>{
       const active=c.id===id
       const Icon=active?(descending?ArrowDown:ArrowUp):ChevronsUpDown
       return <th key={c.id} scope="col" data-metric={c.id} data-text={c.text}
          aria-sort={active?(descending?"descending":"ascending"):undefined}>
          {c.read?<button type="button" onClick={()=>select(c)}><span>{c.label}</span><Icon aria-hidden size={14}/></button>:c.label}
       </th>
     })}</tr></thead>
     <tbody>
       {spacer(first)}
       {ordered.slice(first,after).map((row,i)=>
         <tr key={rowKey(row)} aria-rowindex={first+i+2} className="flow-record">
           {columns.map(c=><td key={c.id} data-metric={c.id} data-text={c.text}>
             {c.cell?c.cell(row):<span className="flow-value" title={String(c.read?.(row)??"")}>{c.read?.(row)??"—"}</span>}
           </td>)}
         </tr>)}
       {spacer(rows.length-after)}
     </tbody>
   </table>
   </div>
 </div>
}

type Traffic={upload?:number;download?:number}
export function trafficColumns<Row extends Traffic>(t:Translate,format:(value:number)=>string,
 sample:(item:Row)=>Sample|undefined,start:(item:Row)=>number,clock:(item:Row)=>string):FlowColumn<Row>[]{
 const metrics: [TrafficOrder,string,number][]=[
   ["total",t("总流量","Total"),6.5],
   ["download",t("下载量","Down"),7.35],["upload",t("上传量","Up"),6.85],
   ["downloadRate",t("下载速率","Down/s"),7.8],["uploadRate",t("上传速率","Up/s"),7.8],
   ["start",t("开始时间","Started"),7.3]
 ]
 return metrics.map(([id,label,width])=>{
   const read=(item:Row)=>trafficValue(item,sample(item),id,id==="start"?start(item):0)
   return {id,label,width,read,cell:(item:Row)=>{
     if(id==="start")return clock(item)||"—"
     const value=read(item)
     return Number.isFinite(value)?format(Math.round(value))+(id.endsWith("Rate")?"/s":""):"—"
   }}
 })
}

type GroupProps={
 t:Translate;rows:BreakdownRow[];label:string;total:BreakdownRow
 format:(amount:number)=>string;name:(item:BreakdownRow)=>string;drill:(item:BreakdownRow)=>void
 duration?:(ms:number)=>string;failures?:boolean
}
export function GroupTable({t,rows,label,total,format,name,drill,duration,failures}:GroupProps){
 const amount=(row:BreakdownRow)=>row.download+row.upload
 const fraction=(row:BreakdownRow)=>duration||!amount(total)?row.count/total.count:amount(row)/amount(total)
 const columns:FlowColumn<BreakdownRow>[]=[
   {id:"group",label,width:10.5,text:true,read:name,cell:row=>
    <button className="flow-target" type="button" title={name(row)} onClick={()=>drill(row)}>
     <span><b>{name(row)}</b><span className="flow-share"><i style={{width:fraction(row)*100+"%"}}/></span></span>
    </button>},
   {id:"count",label:t("数量","Count"),width:5,read:r=>r.count,cell:r=>r.count}
 ]
 if(duration)columns.push({id:"duration",label:t("平均耗时","Mean time"),width:7.4,read:row=>row.timed?row.duration/row.timed:undefined,
   cell:r=>r.timed?duration(meanDuration(r)!):"—"})
 else columns.push(
   {id:"total",label:t("总流量","Total"),width:6.5,read:amount,cell:r=>format(amount(r))},
   {id:"download",label:t("下载量","Downloaded"),width:7.35,read:r=>r.download,cell:r=>format(r.download)},
   {id:"upload",label:t("上传量","Uploaded"),width:6.85,read:r=>r.upload,cell:r=>format(r.upload)})
 if(failures)columns.push({id:"failures",label:t("异常","Issues"),width:5,read:r=>r.failures,cell:r=>r.failures})
 return <FlowTable title={label} columns={columns} rows={rows} initialOrder={duration?"count":"total"} rowKey={r=>r.key}/>
}
