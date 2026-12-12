import { useState } from "react";
import { ArrowRight, Pipette } from "lucide-react";
import {
  ColorPicker as Picker, ColorPickerArea, ColorPickerAreaThumb, ColorPickerSlider, ColorPickerSliderThumb,
} from "@ui-sdk/react/color-picker";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import {
  GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverTitle, GlassPopoverTrigger,
} from "@/components/liquid-glass/glass-popover";
import { t } from "@/locale";
import { isHex } from "./palette";

export type PickerState = { open: boolean; setOpen: (open: boolean) => void };

export function ColorPicker({ color, label, apply, open, setOpen }: PickerState & {
  color: string;
  label: string;
  apply: (hex: string) => void;
}) {
  // Incomplete HEX input stays editable without moving the picker or the live theme.
  const [preview, setPreview] = useState(color);
  const [draft, setDraft] = useState(color);
  const valid = isHex(draft);

  function change(hex: string) {
    setDraft(hex);
    if (isHex(hex)) setPreview(hex.toLowerCase());
  }
  function commit() {
    if (!valid) return;
    if (preview !== color) apply(preview);
    setOpen(false);
  }

  return (
    <GlassPopover tempo="quick" open={open} onOpenChange={next => {
      if (next) change(color);
      setOpen(next);
    }}>
      <GlassPopoverTrigger className="w-full px-3! font-display" aria-label={t("自定义主题色", "Custom color")}
        aria-description={label + " " + color}>
        <span className="picker-sample" style={{ backgroundColor: color }} />
        {color.toUpperCase()}
        <Pipette aria-hidden />
      </GlassPopoverTrigger>
      <GlassPopoverContent className="palette-popup" over="edge" align="end" sideOffset={-48}>
        <div className="flex items-center justify-between">
          <GlassPopoverTitle>{t(`编辑${label}`, `Edit ${label}`)}</GlassPopoverTitle>
          <div className="flex items-center gap-1.5" aria-hidden>
            <span className="picker-sample" style={{ backgroundColor: color }} />
            <ArrowRight size={15} />
            <span className="picker-sample" style={{ backgroundColor: preview }} />
          </div>
        </div>
        <Picker className="grid gap-3" aria-label={label} space="hsv" format="hex" value={preview} onValueChange={change}>
          <ColorPickerArea className="picker-plane">
            <ColorPickerAreaThumb className="picker-point" aria-label={t("饱和度和明度", "Saturation and brightness")} />
          </ColorPickerArea>
          <ColorPickerSlider className="picker-hue" channel="hue">
            <ColorPickerSliderThumb className="picker-point" aria-label={t("色相", "Hue")} />
          </ColorPickerSlider>
        </Picker>
        <GlassInput aria-label={t("主题色十六进制值", "Hex color value")} autoComplete="off" spellCheck={false}
          className="w-full bg-ice text-ink" inputClassName="uppercase font-display" start="#"
          end={valid ? "HEX" : <span role="alert" className="text-xs">{t("需 6 位十六进制", "6 hex digits")}</span>}
          clearable={false} material="tinted" autoCapitalize="characters" enterKeyHint="done"
          value={draft.slice(1)} maxLength={9} aria-invalid={!valid}
          onValueChange={text => change("#" + text.trim().replace(/^#/, ""))}
          onFocus={event => event.target.select()}
          onKeyDown={event => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            // Closing restores focus to the trigger. Don't activate it again.
            event.preventDefault();
            commit();
          }} />
        <div className="grid grid-cols-2 gap-2">
          <GlassPopoverClose>{t("取消", "Cancel")}</GlassPopoverClose>
          <GlassPopoverClose variant="solid" disabled={!valid} className="disabled:opacity-40" onClick={commit}>
            {t("应用", "Apply")}
          </GlassPopoverClose>
        </div>
      </GlassPopoverContent>
    </GlassPopover>
  );
}
