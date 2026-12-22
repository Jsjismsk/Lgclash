import { RoleEditor } from "../experience/RoleEditor";
import { defaultColors, readRoles, type ColorRole } from "./palette";
import { HaloPanel } from "../experience/Halo";
import { ColorLibrary } from "../experience/ColorLibrary";
import { GlyphPanel } from "../experience/GlyphPanel";
import { useHours } from "../experience/useDaylight";
import { Looks } from "../experience/Looks";
import { PerformancePanel } from "../experience/PerformancePanel";
import { MotionPanel } from "../experience/Studio";
import { t } from "@/locale";
import { useCallback, useRef, useState } from "react";
import { ImagePlus, Moon, RotateCcw, Smartphone, Sun, Trash2 } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { HeaderButton } from "@/Toolbar";
import { Choices, Toggle } from "@/SettingControls";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { FieldDescription, FieldGroup } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FontEditor } from "./FontEditor";
import { PaletteEditor } from "./PaletteEditor";
import { PercentSlider } from "./PercentSlider";
import { useAppearance } from "./appearance";
import { BackgroundGallery } from "./BackgroundGallery";
import { backgroundName, type Background } from "./catalog";
import "./theme.css";

const modes = [
  { value: "light", get label() { return t("浅色", "Light"); }, Icon: Sun },
  { value: "dark", get label() { return t("深色", "Dark"); }, Icon: Moon },
  { value: "system", get label() { return t("跟随系统", "System"); }, Icon: Smartphone },
] as const;

export function ThemePanel({ back }: { back: () => void }) {
  const { prefs, update, dark, reset, pending, error, photo, setWallpaper, reduceMotion, budget, graphics, accelerated, support } = useAppearance();
  const [index, select] = useState(0);
  const [editor, setEditor] = useState<"font" | "color" | ColorRole | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const schedule=useHours();
  const selected = prefs.background;
  const choose = useCallback((background: Background) => {
    if (background === "photo" && !photo) file.current?.click();
    else update({ background });
  }, [photo, update]);

  return (
    <section className="page theme-panel settings-ui" data-stagger="" data-glass-skip="">
      <DetailHeader title={t("主题", "Theme")} back={editor ? () => setEditor(null) : back}>
        <HeaderButton icon={<RotateCcw aria-hidden />} iconPosition="start" className="px-3!"
          onClick={() => { select(0); reset(); }} disabled={pending}>
          {t("恢复默认", "Reset")}
        </HeaderButton>
      </DetailHeader>
      <ToggleGroup disabled={schedule.enabled} type="single" className="settings-choices theme-modes" aria-label={t("外观", "Appearance")}
        value={prefs.mode} onValueChange={mode => {
          if (mode === "light" || mode === "dark" || mode === "system") update({ mode });
        }}>
        {modes.map(({ value, label, Icon }) =>
          <ToggleGroupItem key={value} value={value}><Icon aria-hidden />{label}</ToggleGroupItem>)}
      </ToggleGroup>
      {schedule.enabled && <p className="hint">{t("正在按日夜时间表切换，请在「外观方案与日夜」管理。","Scheduled appearance is enabled. Update it in Looks and daylight.")}</p>}
      <MotionPanel t={t}/>
      <PerformancePanel t={t} graphics={graphics} automatic={prefs.graphicsAcceleration==="auto"}/>
      <Looks t={t} value={prefs.background} colors={prefs.colors} roles={prefs.roles} apply={look=>{select(0);update({background:look.background,colors:look.colors,roles:look.roles??readRoles(undefined,look.colors)})}}/>
      <GlyphPanel t={t} />
      <ColorLibrary t={t} colors={prefs.colors} apply={colors=>{select(0);update({colors})}}/>
      <HaloPanel t={t}/>
      <PaletteEditor index={index} select={select} open={editor === "color"} setOpen={open => setEditor(open ? "color" : null)} />
      <RoleEditor t={t} defaults={defaultColors} value={prefs.roles} change={roles=>update({roles})}
        active={editor&&editor!=="font"&&editor!=="color"?editor:undefined} choose={key=>setEditor(key??null)}/>
      <FontEditor open={editor === "font"} setOpen={open => setEditor(open ? "font" : null)} />
      <Card className="theme-transparency">
        <CardContent>
          <PercentSlider name="glassTransparency" label={t("玻璃透明度", "Glass transparency")}
            min={0} value={prefs.glassTransparency} onChange={glassTransparency => update({ glassTransparency })} />
        </CardContent>
        <CardFooter>
          <FieldDescription>{t("调节导航、标签栏、卡片和菜单的底色透明度。",
            "Adjust the transparency of navigation, tabs, cards and menus.")}</FieldDescription>
        </CardFooter>
      </Card>
      <section className="theme-section" aria-label={t("硬件加速", "Hardware acceleration")}>
        <div className="theme-heading">
          <h2>{t("硬件加速", "Hardware acceleration")}</h2>
          {accelerated !== undefined && <span className="text-xs text-muted">
            {accelerated ? t("窗口已加速", "Window accelerated") : t("窗口未加速", "Window not accelerated")}
          </span>}
        </div>
        <Choices label={t("图形渲染", "Graphics rendering")} value={prefs.graphicsAcceleration}
          choices={[["auto", t("自动", "Auto")], ["on", t("开启", "On")], ["off", t("关闭", "Off")]] as const}
          onChange={graphicsAcceleration => update({ graphicsAcceleration })} />
        {budget!=="normal" && <div className="route-line">
          <span className="hint">{t("原画质下连续掉帧，已降低绘制开销。","Sustained slow frames detected. Rendering load reduced.")}</span>
          <Button variant="outline" size="sm" type="button" onClick={()=>window.dispatchEvent(new Event("lg:retry-performance"))}>{t("重新检测","Retest")}</Button>
        </div>}
        <p className="hint">{prefs.graphicsAcceleration === "off"
          ? t("静态显示背景、预览和光球。", "Use still backgrounds, previews and orb.")
          : graphics === "static"
            ? t("当前图形加速不可用或性能受限，已使用静态画面。", "Graphics acceleration is unavailable or limited. Using still images.")
            : graphics === "balanced"
              ? t("WebGL 2 可用。自动控制渲染分辨率，仅播放选中的预览。", "WebGL 2 available. Limit resolution and animate only the selected preview.")
              : support === "limited" ? t("WebGL 2 性能受限，建议使用自动模式。", "WebGL 2 is limited. Auto is recommended.")
              : t("WebGL 2 可用。按原画质绘制动态效果。", "WebGL 2 available. Render effects at full quality.")}</p>
      </section>
      <section className="theme-section" aria-label={t("背景", "Background")} data-stagger="">
        <div className="theme-heading">
          <h2>{t("背景", "Background")}</h2>
          <span className="text-sm text-ink">{backgroundName(selected)}</span>
        </div>
        {selected !== "solid" && (
          <FieldGroup className="wallpaper-controls">
            <PercentSlider name="intensity" label={t("背景强度", "Intensity")} min={10} value={prefs.intensity}
              onChange={intensity => update({ intensity })} />
            {selected !== "photo" && <>
              <Separator />
              <Toggle label={t("背景动效", "Animate background")} checked={prefs.motion && !reduceMotion && graphics !== "static"}
                set={motion => update({ motion })} disabled={reduceMotion || graphics === "static"}
                description={reduceMotion ? t("系统已开启减少动态效果", "Reduce motion is on in system settings") : undefined} />
            </>}
          </FieldGroup>
        )}
        <input type="file" ref={file} hidden accept="image/*" aria-label={t("选择背景图片", "Choose a background image")}
          onChange={event => {
            const choice = event.target.files?.[0];
            event.target.value = "";
            if (choice) void setWallpaper(choice);
          }} />
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {photo && (
          <div className="flex items-center gap-2">
            <Button className="flex-1" variant="outline" disabled={pending} onClick={() => file.current?.click()}>
              <ImagePlus data-icon="inline-start" />{t("更换图片", "Change image")}
            </Button>
            <Button size="icon-lg" variant="outline" aria-label={t("移除图片", "Remove image")} disabled={pending}
              onClick={() => void setWallpaper(null)}><Trash2 /></Button>
          </div>
        )}
        <BackgroundGallery selected={selected} dark={dark} colors={prefs.colors} full={prefs.intensity === 100}
          graphics={graphics} animate={prefs.motion && !reduceMotion && graphics !== "static"} pending={pending} photo={photo} onChoose={choose} />
      </section>
    </section>
  );
}
