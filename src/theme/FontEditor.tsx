import { Check, ChevronDown, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FieldGroup } from "@/components/ui/field";
import { t } from "@/locale";
import { useAppearance } from "./appearance";
import { fontName, fontScale, sampleFamily, typefaces, useFontSamples } from "./fonts";
import { PercentSlider } from "./PercentSlider";
import "./fontEditor.css";

function revealSelection(node: HTMLButtonElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

export function FontEditor({ open, setOpen }: { open: boolean; setOpen: (next: boolean) => void }) {
  const { prefs, update, fontFailed } = useAppearance();
  useFontSamples(open);
  const label = t("界面字体", "Interface font");
  const sample = t("山海 Aa 12", "Aa 123");
  return (
    <section className="theme-section typography" aria-label={label}>
      <div className="theme-heading">
        <h2>{t("字体", "Font")}</h2>
        <Button variant="outline" size="sm" aria-label={t("重置字体与字号", "Reset font and size")}
          disabled={prefs.font === "system" && prefs.fontScale === fontScale.initial}
          onClick={() => update({ font: "system", fontScale: fontScale.initial })}>
          <RotateCcw data-icon="inline-start" />{t("重置", "Reset")}
        </Button>
      </div>
      <FieldGroup className="type-controls">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" className="font-trigger w-full" aria-label={label + " · " + fontName(prefs.font)}>
              <span aria-hidden className="font-example">{t("山海 Aa", "Aa 123")}</span>
              <span className="font-current">{fontName(prefs.font)}</span>
              <ChevronDown data-icon="inline-end" />
            </Button>
          </DialogTrigger>
          <DialogContent className="settings-popup font-dialog" showCloseButton={false} aria-describedby={undefined}>
            <DialogHeader className="flex-row items-center justify-between">
              <DialogTitle>{label}</DialogTitle>
              <DialogClose asChild>
                <Button variant="ghost" size="icon-lg" aria-label={t("关闭", "Close")}><X /></Button>
              </DialogClose>
            </DialogHeader>
            <div className="font-choices" role="group" aria-label={label}>
              {typefaces.map(id => {
                const selected = id === prefs.font;
                return (
                  <Button variant="outline" key={id} data-font={id} aria-pressed={selected}
                    ref={selected ? revealSelection : undefined}
                    onClick={() => { update({ font: id }); setOpen(false); }}>
                    <span aria-hidden className="font-example" style={{ fontFamily: sampleFamily(id) }}>{sample}</span>
                    <span className="font-name">{fontName(id)}</span>
                    {selected && <Check className="font-check" data-icon="inline-end" strokeWidth={3} />}
                  </Button>
                );
              })}
            </div>
          </DialogContent>
        </Dialog>
        {fontFailed && <p role="alert" className="hint">
          {t("字体加载失败，已使用系统字体。", "Could not load this font. Using the system font.")}
        </p>}
        <PercentSlider name="fontScale" label={t("字体缩放", "Text size")} value={prefs.fontScale}
          min={fontScale.min} max={fontScale.max} step={fontScale.step}
          onChange={value => update({ fontScale: value })} />
      </FieldGroup>
    </section>
  );
}
