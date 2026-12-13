import { t } from "@/locale";
import { useRef, useState } from "react";
import { ImagePlus, Moon, RotateCcw, Smartphone, Sun, Trash2 } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { GlassButton, GlassCard, GlassTabs } from "@/components/liquid-glass";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { FontEditor } from "./FontEditor";
import { PaletteEditor } from "./PaletteEditor";
import { useAppearance } from "./appearance";
import { BackgroundGallery } from "./BackgroundGallery";
import { backgroundName } from "./catalog";
import "./theme.css";

const modes = [
  { value: "light", get label() { return t("浅色", "Light"); }, icon: <Sun aria-hidden /> },
  { value: "dark", get label() { return t("深色", "Dark"); }, icon: <Moon aria-hidden /> },
  { value: "system", get label() { return t("跟随系统", "System"); }, icon: <Smartphone aria-hidden /> },
] as const;

export function ThemePanel({ back }: { back: () => void }) {
  const { prefs, update, dark, ink, reset, pending, error, photo, setWallpaper, reduceMotion } = useAppearance();
  const [index, select] = useState(0);
  const [editor, setEditor] = useState<"font" | "color" | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const selected = prefs.background;
  const tone = dark ? "dark" : "light";

  return (
    <section className="page theme-panel" data-stagger="">
      <DetailHeader title={t("主题", "Theme")} back={editor ? () => setEditor(null) : back}>
        <GlassButton className="ml-auto bg-ice text-accent px-3! text-sm!" material="tinted"
          icon={<RotateCcw />} iconPosition="start" onClick={() => { select(0); reset(); }} disabled={pending}>
          {t("恢复默认", "Reset")}
        </GlassButton>
      </DetailHeader>
      <GlassTabs key={tone} aria-label={t("外观", "Appearance")} size="lg" value={prefs.mode}
        options={modes} onValueChange={mode => update({ mode })}
        highlightClassName="bg-paper shadow-sm"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[role=radio]]:gap-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!" />
      <PaletteEditor index={index} select={select} open={editor === "color"} setOpen={open => setEditor(open ? "color" : null)} />
      <FontEditor open={editor === "font"} setOpen={open => setEditor(open ? "font" : null)} />
      <GlassCard material="tinted" className="glass-preview grid min-w-0 gap-2 rounded-[20px] bg-ice p-4">
        <div className="relative">
          <RangeSlider name="glassTransparency" label={t("玻璃透明度", "Glass transparency")}
            color={ink} theme={tone} showValue={false} startIcon="none" endIcon="none"
            min={0} max={100} step={1} value={prefs.glassTransparency}
            onChange={glassTransparency => update({ glassTransparency })} />
          <output className="absolute top-0 right-1 text-[13px] font-medium text-accent tabular-nums">
            {prefs.glassTransparency}%
          </output>
        </div>
        <p className="hint">{t("应用于底部导航、主页模式、配置列表和策略组。",
          "Applies to navigation, mode controls, profiles and proxy groups.")}</p>
      </GlassCard>
      <section className="theme-section" aria-label={t("背景", "Background")} data-stagger="">
        <div className="theme-heading">
          <h2>{t("背景", "Background")}</h2>
          <span className="text-sm text-ink">{backgroundName(selected)}</span>
        </div>
        {selected !== "solid" && (
          <div className="wallpaper-controls">
            <RangeSlider label={t("背景强度", "Intensity")} color={ink} min={10} max={100} step={1} size="md"
              startIcon="none" endIcon="none" theme={tone} value={prefs.intensity}
              onChange={intensity => update({ intensity })} />
            {selected !== "photo" && (
              <Switch theme={tone} label={t("背景动效", "Animate background")} labelSide="left" color={ink}
                checked={prefs.motion && !reduceMotion} onChange={motion => update({ motion })}
                disabled={reduceMotion} description={reduceMotion ? t("系统已开启减少动态效果", "Reduce motion is on in system settings") : undefined} />
            )}
          </div>
        )}
        <input type="file" ref={file} hidden accept="image/*" aria-label={t("选择背景图片", "Choose a background image")}
          onChange={event => {
            const choice = event.target.files?.[0];
            event.target.value = "";
            if (choice) void setWallpaper(choice);
          }} />
        {error && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
        {photo && (
          <div className="flex items-center gap-2">
            <GlassButton className="flex-1 bg-ice text-accent" material="tinted"
              icon={<ImagePlus />} iconPosition="start" disabled={pending} onClick={() => file.current?.click()}>
              {t("更换图片", "Change image")}
            </GlassButton>
            <GlassButton className="w-10 px-0! bg-ice text-rose-700 dark:text-rose-300"
              material="tinted" aria-label={t("移除图片", "Remove image")} icon={<Trash2 />} disabled={pending}
              onClick={() => void setWallpaper(null)} />
          </div>
        )}
        <BackgroundGallery onPickPhoto={() => file.current?.click()} />
      </section>
    </section>
  );
}
