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
  { value: "light", label: "浅色", icon: <Sun aria-hidden /> },
  { value: "dark", label: "深色", icon: <Moon aria-hidden /> },
  { value: "system", label: "跟随系统", icon: <Smartphone aria-hidden /> },
] as const;
const tiles: Background[] = ["photo", "solid", ...effects];
const names = { ...backgrounds, photo: "相册图片", solid: "纯色" };

const role = (index: number) => index ? `辅助色 ${index}` : "主色";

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
    <section aria-label="主题色" className="theme-section palette" data-stagger="">
      <div className="theme-heading">
        <h2>主题色<span className="palette-count">{colors.length} / {defaultColors.length}</span></h2>
        <GlassButtonGroup aria-label="编辑主题色" material="tinted" className="bg-ice text-accent">
          <GlassButtonGroupItem aria-label="移除颜色" disabled={colors.length === 1} onClick={remove}>
            <Minus />
          </GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem aria-label="添加颜色" disabled={colors.length === defaultColors.length} onClick={add}>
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
                设为主色
              </GlassButton>
            )}
          </div>
          <div className="flex items-center gap-2">
            <label className="hex-field">
              <span>#</span>
              <input aria-label="主题色十六进制值" autoComplete="off" spellCheck={false}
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
              <input aria-label="自定义主题色" type="color" value={current}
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

  return (
    <section className="page theme-panel" data-stagger="">
      <DetailHeader title="主题" back={back}>
        <GlassButton className="ml-auto bg-ice text-accent px-3! text-sm!" material="tinted"
          icon={<RotateCcw />} iconPosition="start" onClick={() => { select(0); reset(); }} disabled={pending}>
          恢复默认
        </GlassButton>
      </DetailHeader>
      <GlassTabs key={tone} aria-label="外观" size="lg" value={prefs.mode}
        options={modes} onValueChange={mode => update({ mode })}
        highlightClassName="bg-paper shadow-sm"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[role=radio]]:gap-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!" />
      <PaletteEditor index={index} select={select} />
      <section className="theme-section" aria-label="背景" data-stagger="">
        <div className="theme-heading">
          <h2>背景</h2>
          <span className="text-sm text-ink">{names[selected]}</span>
        </div>
        <input type="file" ref={file} hidden accept="image/*" aria-label="选择背景图片"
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
              <span className="tile-caption">{name === "photo" && pending ? "读取中…" : names[name]}</span>
              {name === selected && <span className="tile-check"><Check size={13} strokeWidth={3} aria-hidden /></span>}
            </button>
          ))}
        </div>
        {error && <p className="text-sm text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
        {photo && (
          <div className="flex items-center gap-2">
            <GlassButton className="flex-1 bg-ice text-accent" material="tinted"
              icon={<ImagePlus />} iconPosition="start" disabled={pending} onClick={() => file.current?.click()}>
              更换图片
            </GlassButton>
            <GlassButton className="w-10 px-0! bg-ice text-rose-700 dark:text-rose-300"
              material="tinted" aria-label="移除图片" icon={<Trash2 />} disabled={pending}
              onClick={() => void setWallpaper(null)} />
          </div>
        )}
      </section>
      {selected !== "solid" && (
        <div className="wallpaper-controls">
          <RangeSlider label="背景强度" color={ink} min={10} max={100} step={1} size="md"
            startIcon="none" endIcon="none" theme={tone} value={prefs.intensity}
            onChange={intensity => update({ intensity })} />
          {selected !== "photo" && (
            <Switch theme={tone} label="背景动效" labelSide="left" color={ink}
              checked={prefs.motion && !reduceMotion} onChange={motion => update({ motion })}
              disabled={reduceMotion} description={reduceMotion ? "系统已开启减少动态效果" : undefined} />
          )}
        </div>
      )}
    </section>
  );
}
