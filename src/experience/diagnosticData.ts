type Platform="Android"|"macOS"|"iOS"|"web"
export type DeviceSnapshot={
 platform:Platform;version:string;profile:boolean;running:boolean;mode:string;problem:boolean;
 tun?:boolean;system?:boolean;conflict?:boolean;service?:string;rules?:boolean;
 graphics:string;reduced:boolean;webgl:string;networkFailed?:boolean;
 dns?:boolean;dnsHijack?:boolean;dns6?:boolean;ipv6?:boolean;access?:string;emptyList?:boolean
}

export function diagnosticKeys(s:DeviceSnapshot){
 const issues:string[]=[]
 if(!s.profile)issues.push("profile")
 if(s.problem)issues.push("runtime")
 if(s.networkFailed)issues.push("unavailable")
 if(s.mode==="direct")issues.push("direct")
 if(s.profile&&s.rules===false)issues.push("groups")
 if(s.tun===false&&s.system===false)issues.push("local")
 if(s.system&&!s.tun)issues.push("system")
 if(s.tun&&s.conflict)issues.push("conflict")
 if(s.tun&&!s.running&&s.service&&s.service!=="ready")issues.push("service")
 if(s.tun&&s.dnsHijack&&s.dns===false)issues.push("dns")
 if(s.tun&&s.ipv6===false&&s.dns6===true)issues.push("family")
 if(s.tun&&s.access==="only"&&s.emptyList)issues.push("empty")
 if(s.reduced||s.graphics==="static")issues.push("graphics")
 return issues
}

// Generate the public text from an explicit set of booleans and enum values.
// No host, subscription, file path, node, package or free-form error can be emitted.
export function supportText(s:DeviceSnapshot,details:boolean){
 const state=(v?:boolean)=>v===true?"on":v===false?"off":"unknown"
 const token=(v:string|undefined,choices:string[])=>v&&choices.includes(v)?v:"unknown"
 const version=/^\d{1,4}\.\d{1,4}\.\d{1,5}$/.test(s.version)?s.version:"unknown"
 const lines=[
   "Lgclash "+version+" / "+token(s.platform,["Android","macOS","iOS","web"]),
   "Profile = "+(s.profile?"selected":"none"),
   "Core = "+(s.running?"running":"stopped"),
   "Mode = "+token(s.mode,["rule","direct","global"]),
   "TUN = "+state(s.tun)+" / System proxy = "+state(s.system),
   "Status flag = "+state(s.problem),
 ]
 if(details){
   lines.push("Renderer = "+token(s.graphics,["static","balanced","full"])+" / WebGL = "+token(s.webgl,["off","checking","limited","available","unavailable"]),
    "Reduce motion = "+state(s.reduced),
    "Checks = "+(diagnosticKeys(s).join(", ")||"none"))
   if(s.platform==="Android")lines.push("DNS = "+state(s.dns)+" / IPv6 = "+state(s.ipv6)+" / DNS IPv6 = "+state(s.dns6),
     "App access = "+token(s.access,["all","only","except"]))
   if(s.platform==="macOS")lines.push("TUN service = "+token(s.service,["approval","repair","missing","ready"]))
 }
 return lines.join("\n")
}
