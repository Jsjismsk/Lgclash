import { useRef, useState } from "react";
import { Check, ImagePlus, Moon, Pipette, RotateCcw, Smartphone, Sun, Trash2 } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { isHex, useAppearance } from "./appearance";
import { preview } from "./Background";
import { backgrounds, effects, type Background } from "./effects";
import "./theme.css";

const modes = [
  { value: "light", label: "浅色", icon: <Sun aria-hidden /> },
  { value: "dark", label: "深色", icon: <Moon aria-hidden /> },
  { value: "system", label: "跟随系统", icon: <Smartphone aria-hidden /> },
] as const;
const colors = [
  ["靛蓝", "#3356ae"], ["紫罗兰", "#804cc8"], ["莓果", "#cc467f"],
  ["珊瑚", "#df593c"], ["琥珀", "#c6891c"], ["青绿", "#008576"],
];
const tiles: Background[] = ["photo", "solid", ...effects];
const names = { ...backgrounds, photo: "相册图片", solid: "纯色" };

function AccentPicker() {
  const { prefs: { accent }, update } = useAppearance();
  const [draft, setDraft] = useState<string | null>(null);
  const custom = !colors.some(([, hex]) => hex === accent);
  return (
    <section aria-label="主题色" className="theme-section" data-stagger="">
      <div className="theme-heading">
        <h2>主题色</h2>
        <label className="hex-field">
          <span>#</span>
          <input aria-label="主题色十六进制值" autoComplete="off" spellCheck={false}
            value={draft ?? accent.slice(1)} maxLength={7}
            onChange={event => {
              const text = event.target.value.replace(/^#/, "").slice(0, 6);
              setDraft(text);
              if (isHex("#" + text)) update({ accent: "#" + text.toLowerCase() });
            }}
            onFocus={event => event.target.select()}
            onBlur={() => setDraft(null)}
            onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
          />
        </label>
      </div>
      <div className="swatches">
        {colors.map(([title, hex]) => (
          <button key={hex} className="color-swatch" type="button" aria-label={title}
            aria-pressed={accent === hex} onClick={() => update({ accent: hex })}>
            <span style={{ background: hex }}>{accent === hex && <Check aria-hidden size={17} strokeWidth={3} />}</span>
          </button>
        ))}
        <label className="color-swatch spectrum" data-selected={custom || undefined}>
          <span><Pipette size={16} aria-hidden /></span>
          <input aria-label="自定义主题色" type="color" value={accent}
            onChange={event => update({ accent: event.target.value.toLowerCase() })} />
        </label>
      </div>
    </section>
  );
}

export function ThemePanel({ back }: { back: () => void }) {
  const { prefs, update, dark, ink, reset, pending, error, photo, setWallpaper, reduceMotion } = useAppearance();
  const file = useRef<HTMLInputElement>(null);
  const selected = prefs.background;
  const tone = dark ? "dark" : "light";

  return (
    <section className="page theme-panel" data-stagger="">
      <DetailHeader title="主题" back={back}>
        <GlassButton className="ml-auto bg-ice text-accent px-3! text-sm!" material="tinted"
          icon={<RotateCcw />} iconPosition="start" onClick={reset} disabled={pending}>
          恢复默认
        </GlassButton>
      </DetailHeader>
      <GlassTabs key={tone} aria-label="外观" size="lg" value={prefs.mode}
        options={modes} onValueChange={mode => update({ mode })}
        highlightClassName="bg-paper shadow-sm"
        className="w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[role=radio]]:gap-1! [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!" />
      <AccentPicker />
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
