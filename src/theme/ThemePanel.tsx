import { t } from "@/locale";
import { useRef, useState } from "react";
import { Check, ImagePlus, Minus, Moon, Pipette, Plus, RotateCcw, Smartphone, Sun, Trash2 } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator, GlassTabs } from "@/components/liquid-glass";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { Orb } from "./Orb";
import { defaultColors, isHex } from "./palette";
import { useAppearance } from "./appearance";
import { preview } from "./Background";
import { backgrounds, effects, type Background } from "./effects";
import "./theme.css";

const modes = [
  { value: "light", get label() { return t("浅色", "Light"); }, icon: <Sun aria-hidden /> },
  { value: "dark", get label() { return t("深色", "Dark"); }, icon: <Moon aria-hidden /> },
  { value: "system", get label() { return t("跟随系统", "System"); }, icon: <Smartphone aria-hidden /> },
] as const;
const tiles: Background[] = ["photo", "solid", ...effects];

const role = (index: number) => index ? t(`辅助色 ${index}`, `Accent ${index}`) : t("主色", "Primary");

function PaletteEditor({ index, select }: { index: number; select: (i: number) => void }) {
  const { prefs: { colors }, update } = useAppearance();
  const [draft, setDraft] = useState<string | null>(null);
  const current = colors[index];

  function change(color: string) {
    if (!isHex(color)) return;
    update({ colors: colors.map((old, i) => i === index ? color.toLowerCase() : old) });
  }
  function remove() {
    if (colors.length <= 1) return;
    update({ colors: colors.filter((_, i) => i !== index) });
    select(Math.min(index, colors.length - 2));
  }
  function add() {
    const color = defaultColors.find(hex => !colors.includes(hex));
    if (!color) return;
    update({ colors: [...colors, color] });
    select(colors.length);
  }
  function promote() {
    update({ colors: [current, ...colors.filter((_, i) => i !== index)] });
    select(0);
  }

  return (
    <section aria-label={t("主题色", "Colors")} className="theme-section palette" data-stagger="">
      <div className="theme-heading">
        <h2>{t("主题色", "Colors")}<span className="palette-count">{colors.length} / {defaultColors.length}</span></h2>
        <GlassButtonGroup aria-label={t("编辑主题色", "Edit colors")} material="tinted" className="bg-ice text-accent">
          <GlassButtonGroupItem aria-label={t("移除颜色", "Remove color")} disabled={colors.length === 1} onClick={remove}>
            <Minus />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem aria-label={t("添加颜色", "Add color")} disabled={colors.length === defaultColors.length} onClick={add}>
            <Plus />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="swatches">
        {colors.map((color, i) => (
          <button key={i} className="color-swatch" type="button" aria-label={role(i)}
            aria-description={color} aria-pressed={index === i} onClick={() => select(i)}>
            <span style={{ background: color }} />
          </button>
        ))}
      </div>
      <div className="palette-editor">
        <div className="orb-preview"><Orb /></div>
        <div className="grid min-w-0 gap-1">
          <div className="theme-heading min-h-8">
            <span className="text-sm font-semibold">{role(index)}</span>
            {index !== 0 && (
              <GlassButton material="tinted" size="sm" className="bg-ice text-accent text-sm!" onClick={promote}>
                {t("设为主色", "Set primary")}
              </GlassButton>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="hex-field">
              <span>#</span>
              <input aria-label={t("主题色十六进制值", "Hex color value")} autoComplete="off" spellCheck={false}
                autoCapitalize="characters" value={draft ?? current.slice(1)} maxLength={7}
                onChange={event => {
                  const text = event.target.value.replace(/^#/, "").slice(0, 6);
                  setDraft(text);
                  change("#" + text);
                }}
                onFocus={event => event.target.select()}
                onBlur={() => setDraft(null)}
                onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
              />
            </label>
            <label className="spectrum">
              <Pipette size={17} aria-hidden />
              <input aria-label={t("自定义主题色", "Custom color")} type="color" value={current}
                onChange={event => change(event.target.value)} />
            </label>
          </div>
        </div>
      </div>
    </section>
  );
}

export function ThemePanel({ back }: { back: () => void }) {
  const { prefs, update, dark, ink, reset, pending, error, photo, setWallpaper, reduceMotion } = useAppearance();
  const [index, select] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const selected = prefs.background;
  const tone = dark ? "dark" : "light";
  const names = { ...backgrounds, photo: t("相册图片", "Photo"), solid: t("纯色", "Solid") };

  return (
    <section className="page theme-panel" data-stagger="">
      <DetailHeader title={t("主题", "Theme")} back={back}>
        <GlassButton className="ml-auto bg-ice text-accent px-3! text-sm!" material="tinted"
          icon={<RotateCcw />} iconPosition="start" onClick={() => { select(0); reset(); }} disabled={pending}>
          {t("恢复默认", "Reset")}
        </GlassButton>
      </DetailHeader>
      <GlassTabs key={tone} aria-label={t("外观", "Appearance")} size="lg" value={prefs.mode}
        options={modes} onValueChange={mode => update({ mode })}
        highlightClassName="bg-paper shadow-sm"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[role=radio]]:gap-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!" />
      <PaletteEditor index={index} select={select} />
      <section className="theme-section" aria-label={t("背景", "Background")} data-stagger="">
        <div className="theme-heading">
          <h2>{t("背景", "Background")}</h2>
          <span className="text-sm text-ink">{names[selected]}</span>
        </div>
        <input type="file" ref={file} hidden accept="image/*" aria-label={t("选择背景图片", "Choose a background image")}
          onChange={event => {
            const choice = event.target.files?.[0];
            event.target.value = "";
            if (choice) void setWallpaper(choice);
          }} />
        <div className="wallpapers" data-stagger="">
          {tiles.map(name => (
            <button className="wallpaper" key={name} type="button" data-background={name}
              aria-pressed={name === selected} disabled={name === "photo" && pending}
              aria-label={names[name]} onClick={() => {
                if (name === "photo" && !photo) file.current?.click();
                else update({ background: name });
              }}>
              {name === "photo" && !photo ? <ImagePlus size={22} aria-hidden /> :
                name !== "solid" && <img src={name === "photo" ? photo : preview(name, dark)} alt="" />}
              <span className="tile-caption">{name === "photo" && pending ? t("读取中…", "Loading…") : names[name]}</span>
              {name === selected && <span className="tile-check"><Check size={13} strokeWidth={3} aria-hidden /></span>}
            </button>
          ))}
        </div>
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
      </section>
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
    </section>
  );
}
