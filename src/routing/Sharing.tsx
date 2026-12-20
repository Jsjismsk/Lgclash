import { useCallback, useEffect, useRef, useState } from "react"
import { Eye, EyeOff, RefreshCw, Wifi } from "lucide-react"
import { Button } from "@/components/ui/button"
import { FieldDescription } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Help } from "./Help"
import type { SharingState, Translate } from "./model"

type SharingAPI = (action: "status" | "start" | "stop" | "rotate" | "block" | "allow", address:string, port:number) => Promise<SharingState>
export function Sharing({call, running, t}: {call: SharingAPI; running:boolean; t:Translate}) {
  const [state,setState]=useState<SharingState>({addresses:[]})
  const [chosen,choose]=useState("")
  const [port,setPort]=useState("7891")
  const [visible,reveal]=useState(false)
  const [busy,setBusy]=useState(false)
  const [failure,setFailure]=useState(false)
  const [confirm,setConfirm]=useState("")
  const pending=useRef(0)
  const address=state.addresses.includes(chosen)?chosen:state.addresses[0] || ""
  const change=useCallback(async(operation:Parameters<SharingAPI>[0],link="",number=0) => {
    const token=++pending.current
    setBusy(true); setFailure(false); reveal(false); setConfirm("")
    try {
      let data=await call(operation,link,number)
      if (operation==="stop") {
        if (token===pending.current) setState(data)
        data=await call("status","",0)
      }
      if (token!==pending.current) return
      setState(data)
      if (data.port) setPort(String(data.port))
      if (data.address) choose(data.address)
    } catch {
      if (token===pending.current) setFailure(true)
    } finally { if(token===pending.current) setBusy(false) }
  },[call])
  useEffect(()=>{
    if(running) void change("status")
    else {setState({addresses:[]});setFailure(false);setBusy(false);reveal(false)}
    const hide=()=>{if(document.hidden)reveal(false)}
    document.addEventListener("visibilitychange",hide)
    return ()=>{pending.current++;document.removeEventListener("visibilitychange",hide)}
  },[running,change])
  useEffect(()=>{
    if (!running || !state.address || busy) return
    let active=true
    let reading=false
    async function refreshPeers(){
      if(document.hidden||reading)return
      const current=pending.current
      reading=true
      try {
        const next=await call("status","",0)
        if(!active||pending.current!==current)return
        if(!next.address||next.password!==state.password) {reveal(false);setConfirm("")}
        setState(next)
      } catch {if(active && pending.current===current)setFailure(true)}
      finally{reading=false}
    }
    const timer=setInterval(()=>void refreshPeers(),3500)
    return ()=>{active=false;clearInterval(timer)}
  },[call,running,busy,state.address,state.password])
  const title=t("局域网代理","LAN proxy")
  const valid=!!address && Number(port)>=1024 && Number(port)<=65535
  return <section className="lan-panel" aria-label={title}>
    <div className="route-line">
      <div className="route-subtitle"><Wifi aria-hidden/><strong>{title}</strong><Help label={title} topic="sharing" t={t}/></div>
      {running && <Button type="button" size="icon-sm" variant="ghost" disabled={busy} aria-label={t("刷新局域网地址","Refresh LAN addresses")}
        onClick={()=>void change("status")}><RefreshCw aria-hidden/></Button>}
    </div>
    <FieldDescription>{!running?t("启动代理后，可共享给同一私有网络内的设备。","Connect first to share with devices on a private network.") :
      state.address?t("在另一台设备上选择手动 HTTP 代理。停止或重启后密码失效。","Use a manual HTTP proxy on the other device. Stopping or restarting expires the password.") :
      t("仅限可信 Wi-Fi 或有线网络。需使用支持账号认证的 HTTP 代理客户端。","Use trusted Wi-Fi or Ethernet and a client supporting HTTP proxy credentials.")}</FieldDescription>
    {running && <>
      {state.address ? <dl className="share-details">
        <dt>{t("服务器","Server")}</dt><dd>{state.address.split("/")[0]}</dd>
        <dt>{t("端口","Port")}</dt><dd>{state.port}</dd>
        <dt>{t("账号","User")}</dt><dd>{state.username}</dd>
        <dt>{t("临时密码","Password")}</dt><dd>{visible?state.password:"••••••••"}
          <Button type="button" size="icon-sm" variant="ghost" aria-pressed={visible} onClick={()=>reveal(!visible)}
            aria-label={t("显示临时密码","Show temporary password")}>{visible?<EyeOff/>:<Eye/>}</Button>
        </dd>
      </dl>:state.addresses.length ? <div className="route-columns lan-inputs">
        <Select value={address} onValueChange={choose} disabled={busy}>
          <SelectTrigger aria-label={t("共享地址","Share address")}><SelectValue/></SelectTrigger>
          <SelectContent position="popper" className="route-select profile-popup"><SelectGroup>
            {state.addresses.map(ip=><SelectItem key={ip} value={ip}>{ip}</SelectItem>)}
          </SelectGroup></SelectContent>
        </Select>
        <Input disabled={busy} aria-label={t("共享端口","Share port")} value={port} inputMode="numeric" aria-invalid={!valid} onChange={e=>{if(/^\d{0,5}$/.test(e.target.value))setPort(e.target.value)}}/>
      </div>:!busy && !failure && <FieldDescription>{t("没有可用的私网 IPv4 地址，连接 Wi-Fi 后点刷新。","No private IPv4 address. Join Wi-Fi and refresh.")}</FieldDescription>}
      {state.address && <div className="sharing-clients">
        <div className="route-line">
          <strong>{t("来源地址","Client IPs")} · {state.peers?.length??0}</strong>
          <Button variant="outline" size="sm" type="button" disabled={busy} onClick={()=>setConfirm("rotate")}>
            {t("更换密码","Rotate password")}
          </Button>
        </div>
        <FieldDescription>{t("只记录本次共享中通过认证的地址。阻止会断开该 IP 的所有连接，停止共享后解除。","Only authenticated IPs in this session appear. Blocking disconnects all clients on that IP until allowed or sharing stops.")}</FieldDescription>
        {confirm && <div className="share-confirm" role="group" aria-label={t("确认共享操作","Confirm sharing change")}>
          <span>{confirm==="rotate"?t("更换密码会断开所有共享连接。","Rotating disconnects all shared connections."):t("阻止并断开 ","Block and disconnect ")+confirm+"?"}</span>
          <div className="route-line">
            <Button type="button" variant="ghost" size="sm" onClick={()=>setConfirm("")}>{t("取消","Cancel")}</Button>
            <Button type="button" variant="destructive" size="sm" onClick={()=>void (confirm==="rotate"?change("rotate",state.address):change("block",confirm))}>
              {confirm==="rotate"?t("确认更换","Rotate"):t("确认阻止","Block IP")}
            </Button>
          </div>
        </div>}
        {state.peers?.map(peer=><div className="share-peer" key={peer.ip}>
          <div><strong>{peer.ip}</strong>
            <small>{peer.blocked?t("已阻止","Blocked"):t(peer.active+" 条活动连接",peer.active+" active")} · {new Date(peer.seen).toLocaleTimeString()}</small>
          </div>
          <Button variant="outline" type="button" size="sm" disabled={busy} aria-label={(peer.blocked?t("允许 ","Allow "):t("阻止 ","Block "))+peer.ip}
            onClick={()=>peer.blocked?void change("allow",peer.ip):setConfirm(peer.ip)}>
            {peer.blocked?t("允许","Allow"):t("阻止","Block")}
          </Button>
        </div>)}
      </div>}
      {failure && <p role="alert">{t("请检查连接、局域网权限和端口，然后刷新。","Check the connection, local network permission and port, then refresh.")}</p>}
      {(address || state.address) && <Button type="button" variant={state.address?"destructive":"outline"} disabled={busy || !state.address && !valid}
        onClick={()=>void (state.address?change("stop"):change("start",address,Number(port)))}>
        {state.address?t("停止共享","Stop sharing"):t("开始共享","Start sharing")}
      </Button>}
    </>}
  </section>
}
