// These IDs are part of saved themes and cross-device appearance codes.
export const iconSets=[
  "lucide","tabler","feather","hero","hero-mini","ion-line","ion","ion-sharp",
  "fluent","fluent-fill","material-round","material-duo","symbols","symbols-sharp","mdi","awesome",
] as const
export type IconSet=typeof iconSets[number]
export const family:Record<IconSet,string>={
  lucide:"Lucide",tabler:"Tabler",feather:"Feather",hero:"Heroicons","hero-mini":"Hero Mini",
  "ion-line":"Ion Outline",ion:"Ion", "ion-sharp":"Ion Sharp",
  fluent:"Fluent","fluent-fill":"Fluent Filled","material-round":"Material Round",
  "material-duo":"Material Duo",symbols:"Symbols","symbols-sharp":"Symbols Sharp",
  mdi:"MDI",awesome:"Font Awesome",
}
export const styleNames:Record<IconSet,[string,string]>={
  lucide:["默认","Default"],tabler:["几何线条","Geometric"],feather:["轻盈线条","Light"],
  hero:["细线轮廓","Fine lines"],"hero-mini":["紧凑实心","Compact"],
  "ion-line":["圆角轮廓","Round lines"],ion:["圆润实心","Soft fill"],"ion-sharp":["锐角实心","Sharp fill"],
  fluent:["柔和轮廓","Soft lines"],"fluent-fill":["柔和实心","Soft fill"],
  "material-round":["圆角","Rounded"],"material-duo":["双色","Two tone"],
  symbols:["简约轮廓","Simple outline"],"symbols-sharp":["方角","Square"],
  mdi:["经典实心","Classic"],awesome:["粗体实心","Bold"],
}
