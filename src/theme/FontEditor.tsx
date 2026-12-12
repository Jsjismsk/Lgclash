import { Check, ChevronDown, RotateCcw, X } from "lucide-react";
import { GlassButton } from "@/components/liquid-glass";
import {
  GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogTitle, GlassDialogTrigger,
} from "@/components/liquid-glass/glass-dialog";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { t } from "@/locale";
import { useAppearance } from "./appearance";
import { fontName, fontScale, sampleFamily, typefaces, useFontSamples } from "./fonts";
import "./fontEditor.css";

function revealSelection(node: HTMLButtonElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

export function FontEditor({ open, setOpen }: { open: boolean; setOpen: (next: boolean) => void }) {
  const { prefs, update, ink, dark, fontFailed } = useAppearance();
  useFontSamples(open);
  const label = t("界面字体", "Interface font");
  const sample = t("山海 Aa 12", "Aa 123");
  return (
    <section className="theme-section typography" aria-label={label}>
      <div className="theme-heading">
        <h2>{t("字体", "Font")}</h2>
        <GlassButton material="tinted" size="sm" className="bg-ice text-accent text-sm! px-3!"
          icon={<RotateCcw />} iconPosition="start" aria-label={t("重置字体与字号", "Reset font and size")}
          disabled={prefs.font === "system" && prefs.fontScale === fontScale.initial}
          onClick={() => update({ font: "system", fontScale: fontScale.initial })}>
          {t("重置", "Reset")}
        </GlassButton>
      </div>
      <div className="type-controls">
        <GlassDialog open={open} onOpenChange={setOpen}>
          <GlassDialogTrigger material="tinted" className="font-trigger w-full bg-ice text-ink"
            aria-label={label + " · " + fontName(prefs.font)}>
            <span aria-hidden className="font-example">{t("山海 Aa", "Aa 123")}</span>
            <span className="font-current">{fontName(prefs.font)}</span>
            <ChevronDown aria-hidden />
          </GlassDialogTrigger>
          <GlassDialogContent className="font-dialog" tint={0.86}>
            <div className="flex items-center justify-between gap-2">
              <GlassDialogTitle>{label}</GlassDialogTitle>
              <GlassDialogClose aria-label={t("关闭", "Close")} className="size-10! px-0!"><X /></GlassDialogClose>
            </div>
            <div className="font-choices" role="group" aria-label={label}>
              {typefaces.map(id => {
                const selected = id === prefs.font;
                return (
                  <button key={id} type="button" data-font={id} aria-pressed={selected}
                    ref={selected ? revealSelection : undefined}
                    onClick={() => { update({ font: id }); setOpen(false); }}>
                    <span aria-hidden className="font-example" style={{ fontFamily: sampleFamily(id) }}>{sample}</span>
                    <span className="font-name">{fontName(id)}</span>
                    {selected && <Check className="font-check" aria-hidden size={16} strokeWidth={3} />}
                  </button>
                );
              })}
            </div>
          </GlassDialogContent>
        </GlassDialog>
        {fontFailed && <p role="alert" className="hint">
          {t("字体加载失败，已使用系统字体。", "Could not load this font. Using the system font.")}
        </p>}
        <div className="font-scale">
          <RangeSlider name="fontScale" label={t("字体缩放", "Text size")} color={ink}
            theme={dark ? "dark" : "light"} value={prefs.fontScale} showValue={false}
            min={fontScale.min} max={fontScale.max} step={fontScale.step}
            onChange={value => update({ fontScale: value })} />
          <output>{prefs.fontScale}%</output>
        </div>
      </div>
    </section>
  );
}
