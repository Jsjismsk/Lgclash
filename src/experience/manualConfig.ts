export type DraftNode={
 label:string;host:string;port:string;protocol:"socks5"|"http"|"https"
 username:string;password:string;udp:boolean;bypass:boolean
}
export const blankNode:DraftNode={
 label:"",host:"",port:"1080",protocol:"socks5",username:"",password:"",udp:true,bypass:true
}
export function serverName(raw:string){
 const host=raw.trim()
 if(!host||host.length>255||/[\s\\/?#@%]/.test(host))return ""
 try{
   const bracket=host.includes(":")&&!host.startsWith("[")?"["+host+"]":host
   if(bracket.endsWith(":")||bracket.startsWith("[")&&!bracket.endsWith("]"))return ""
   const parsed=new URL("http://"+bracket+"/")
   const name=parsed.hostname.replace(/^\[|\]$/g,"")
   if(parsed.port||!name||name.includes(":")&&!bracket.startsWith("["))return ""
   // Reject shorthand, octal and hex IPv4 forms which the URL API silently expands.
   if(/^\d+\.\d+\.\d+\.\d+$/.test(name)&&name!==host)return ""
   if(!name.includes(":")&&!name.replace(/\.$/,"").split(".").every(part=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(part)))return ""
   return name
 }catch{return ""}
}

export function prepareNode(node:DraftNode){
 const host=serverName(node.host)
 const port=Number(node.port)
 if(node.label.length>90||/[\u0000-\u001f\u007f]/.test(node.label))return
 if(node.protocol==="socks5"&&[node.username,node.password].some(s=>new TextEncoder().encode(s).length>255))return
 if(!host||!/^\d{1,5}$/.test(node.port)||port<1||port>65535||
  !["socks5","https","http"].includes(node.protocol)||
  !!node.username!==!!node.password||node.username.includes(":")||/[\r\n\0]/.test(node.username+node.password))return
 const auth=node.username?{username:node.username,password:node.password}:{}
 const rules=node.bypass?
  ["10.0.0.0/8","172.16.0.0/12","192.168.0.0/16"].map(cidr=>"IP-CIDR,"+cidr+",DIRECT,no-resolve"):[]
 if(node.bypass)rules.push("IP-CIDR6,fc00::/7,DIRECT,no-resolve","IP-CIDR6,fe80::/10,DIRECT,no-resolve")
 rules.push("MATCH,Proxy")
 const label=node.label.trim()||node.protocol.toUpperCase()
 const name=["global","proxy","direct","reject","reject-drop","dns","compatible","pass","pass-rule","rematch"].includes(label.toLowerCase())?"Node "+label:label
 const option=node.protocol==="socks5"?{type:"socks5",udp:node.udp}:{type:"http",tls:node.protocol==="https"}
 return {name:label,content:JSON.stringify({
  proxies:[{name,server:host,port,...option,...auth}],
  "proxy-groups":[{name:"Proxy",type:"select",proxies:[name,"DIRECT"]}],rules
 },null,2)}
}
