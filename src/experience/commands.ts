export type Place = "home"|"profiles"|"proxy"|"requests"|"rules"|"theme"|"settings"|"usage"|"advanced"|"resources"|"access"|"backup"|"about"|"logs"
export type CommandItem={place:Place;zh:string;en:string;tags:string;panel?:string;system?:"android"|"mac"}
export const actions:CommandItem[]=[
 {place:"home",zh:"主页",en:"Overview",tags:"首页 仪表 计时 连接 home"},
 {place:"proxy",zh:"代理节点",en:"Proxies",tags:"策略组 测速 对比 收藏 proxy"},
 {place:"profiles",zh:"配置文件",en:"Profiles",tags:"订阅 文件 导入 规则集 覆写 subscribe ruleset"},
 {place:"requests",zh:"请求与连接",en:"Connections",tags:"日志 DNS 目标 查询 request"},
 {place:"rules",zh:"分流规则",en:"Rules",tags:"命中 试算 规则集 更新 route test"},
 {place:"theme",zh:"主题与背景",en:"Appearance",tags:"外观 背景 墙纸 wallpaper theme"},
 {place:"settings",zh:"设置",en:"Settings",tags:"偏好 通用 局域网 系统代理 高级 诊断 问题报告 diagnostics preferences"},
 {place:"usage",zh:"流量使用情况",en:"Data usage",tags:"今日 流量 统计 traffic",system:"android"},
 {place:"advanced",zh:"高级配置",en:"Advanced",tags:"TUN 局域网 系统代理 路由 共享 network lan",system:"android"},
 {place:"access",zh:"访问控制",en:"App access",tags:"应用 分流 绕过",system:"android"},
 {place:"resources",zh:"资源",en:"Resources",tags:"GeoIP GeoSite 数据库",system:"android"},
 {place:"backup",zh:"备份与恢复",en:"Backup",tags:"导出 加密 restore",system:"android"},
 {place:"about",zh:"关于",en:"About",tags:"版本 更新 Github",system:"android"},
 {place:"logs",zh:"运行日志",en:"Logs",tags:"错误 诊断",system:"mac"},
 {place:"theme",panel:"performance",zh:"流畅度检测",en:"Frame timing",tags:"帧率 帧时 性能 画质 fps p95"},
 {place:"theme",panel:"motion",zh:"界面动效",en:"Interface motion",tags:"动画 动效 速度 点按 rhythm"},
 {place:"theme",panel:"scenes",zh:"动态场景",en:"Live scenes",tags:"光场 星际 背景 速度 立体"},
 {place:"theme",panel:"looks",zh:"外观方案与日夜",en:"Looks and daylight",tags:"深色 日夜 计划 时间表 schedule 外观码 导入外观 分享外观 share code"},
 {place:"theme",panel:"halo",zh:"光球外环",en:"Orb halo",tags:"星轨 旋转 声纹"},
 {place:"theme",panel:"glyphs",zh:"图标与布局",en:"Icons and layout",tags:"菜单 导航 间距 线宽"},
 {place:"theme",panel:"reading",zh:"数字与阅读",en:"Numbers and reading",tags:"字体 字号 文字 行距 font"},
 {place:"theme",panel:"library",zh:"配色库",en:"Color library",tags:"色板 色彩 主色 HEX palette"},
]
export const keyFor=(action:CommandItem)=>action.place+"/"+(action.panel??"")
export const readHistory=(raw:string|null)=>{
 try{
  const values=JSON.parse(raw||"[]")
  if(!Array.isArray(values))return []
  return [...new Set(values.filter(s=>actions.some(a=>keyFor(a)===s)))].slice(0,6) as string[]
 }catch{return []}
}
export function searchActions(query:string,system:"mac"|"android",hasProfile:boolean,pins:string[],recent:string[]){
 const items=actions.filter(item=>(!item.system||system===item.system) && (item.place!=="proxy"||hasProfile))
 const tokens=query.trim().toLowerCase().split(/\s+/)
 const rank=(item:CommandItem)=>{
   const id=keyFor(item)
   if(pins.includes(id))return pins.indexOf(id)
   if(recent.includes(id))return recent.indexOf(id)+10
   return 20
 }
 return items.filter(a=>tokens.every(word=>[a.zh,a.en,a.tags].join(" ").toLowerCase().includes(word))).sort((a,b)=>rank(a)-rank(b))
}
