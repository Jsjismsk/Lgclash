// Text index for the reader, not a YAML parser. The overview returns
// only known field names and counts. No profile text is copied into it.
const headings=new Set(["proxies","proxy-providers","proxy-groups","rules","rule-providers","ruleset","rule-set","rule-sets","rulesets","sub-rules","dns","tun","hosts","sniffer","profile","ipv6","tcp-concurrent","mode","mixed-port","allow-lan","listeners","geodata-mode","geo-auto-update"])
export function documentMap(text:string) {
 const sections:{key:string;start:number;end:number}[]=[]
 const lines=text.replace(/^\uFEFF/,"").split(/\r?\n/)
 if(lines.length>1 && !lines[lines.length-1])lines.pop()
 for(let i=0;i<lines.length;i++){
  const match=/^([a-zA-Z][a-zA-Z0-9_-]{0,50})\s*:/.exec(lines[i])
  if(!match)continue
  const prev=sections[sections.length-1]
  if(prev)prev.end=i
  const key=match[1].toLowerCase()
  if(headings.has(key))sections.push({key,start:i+1,end:lines.length})
  else sections.push({key:"",start:i+1,end:lines.length})
 }
 return {lines,bytes:new TextEncoder().encode(text).length,sections:sections.filter(s=>s.key)}
}
export function lineMatches(lines:string[],text:string,exact=false){
 const query=text.trim()
 if(!query)return []
 const hits:number[]=[]
 if(/^#\d+$/.test(query)){
  const index=Number(query.substring(1))
  return index>=1 && index<=lines.length?[index]:[]
 }
 const needle=exact?query:query.toLowerCase()
 for(let i=0;i<lines.length;i++)if((exact?lines[i]:lines[i].toLowerCase()).includes(needle))hits.push(i+1)
 return hits
}
export function differences(before:ReturnType<typeof documentMap>,after:ReturnType<typeof documentMap>){
 const keys=[...new Set([...before.sections,...after.sections].map(s=>s.key))]
 return keys.map(key=>{
  const a=before.sections.find(s=>s.key===key),b=after.sections.find(s=>s.key===key)
  const length=(v:typeof a)=>v?v.end-v.start+1:0
  const changed=!!(a&&b&&(length(a)!==length(b)||before.lines.slice(a.start-1,a.end).some((v,i)=>v!==after.lines[b.start-1+i])))
  return {key,from:length(a),to:length(b),kind:!a?"added":!b?"removed":changed?"changed":"same"}
 })
}
