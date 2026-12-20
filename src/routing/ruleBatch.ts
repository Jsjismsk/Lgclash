// This builder handles common simple rules only. Free-form rules remain editable
// in the original field, with the full syntax checked by the native engine.
export const patterns=["DOMAIN-SUFFIX","DOMAIN","DOMAIN-KEYWORD","IP-CIDR","IP-CIDR6","DST-PORT","PROCESS-NAME","RULE-SET"] as const
export type Pattern=typeof patterns[number]
export function validValue(type:Pattern,text:string){
  if(!text || text.length>512 || /[,\u0000-\u001f\u007f]/.test(text))return false
  if(type==="DST-PORT")return /^[1-9]\d{0,4}$/.test(text)&&Number(text)<=65535
  if(type==="IP-CIDR"||type==="IP-CIDR6"){
    const [ip,prefix,extra]=text.split("/")
    if(extra!=null||!prefix||!/^(0|[1-9]\d{0,2})$/.test(prefix))return false
    if(type==="IP-CIDR")return +prefix<=32&&ip.split(".").length===4&&ip.split(".").every(n=>/^(0|[1-9]\d{0,2})$/.test(n)&&+n<=255)
    if(+prefix>128||!ip.includes(":")||!/^[\da-f:.]+$/i.test(ip))return false
    try{return !!new URL("http://["+ip+"]/").hostname}catch{return false}
  }
  if(type==="DOMAIN"||type==="DOMAIN-SUFFIX"){
    if(/[\s@\\:/?#%*]/.test(text)||text.length>253)return false
    return text.split(".").every(s=>s.length>0&&s.length<=63&&!s.startsWith("-")&&!s.endsWith("-")&&/^[\p{L}\p{N}_-]+$/u.test(s))
  }
  return true
}
export function ruleBatch(type:Pattern,raw:string,policy:string,noResolve:boolean,existing:string){
  const rules:string[]=[],bad:number[]=[]
  const known=new Set(existing.split(/\r?\n/).map(r=>r.trim()))
  let repeats=0
  const extra=noResolve && (type==="IP-CIDR"||type==="IP-CIDR6") ? ",no-resolve":""
  raw.split(/\r?\n/).forEach((s,i)=>{
    const x=s.trim()
    if(!x)return
    if(!validValue(type,x)||!policy||/[,\r\n]/.test(policy)){bad.push(i+1);return}
    const rule=[type,x,policy].join(",")+extra
    if(known.has(rule)){repeats++;return}
    known.add(rule);rules.push(rule)
  })
  return {rules,repeats,bad}
}

export function reviewRules(source:string){
  const lines=source.split("\n")
  const seen=new Set<string>(), duplicates:number[]=[]
  let terminal=-1,shadowed=0
  lines.forEach((row,i)=>{
    const value=row.trim()
    if(!value)return
    if(seen.has(value))duplicates.push(i)
    seen.add(value)
    if(terminal>=0)shadowed++
    else if(/^MATCH\s*,\s*[^,]+$/i.test(value))terminal=i
  })
  return {lines,duplicates,terminal,shadowed}
}
