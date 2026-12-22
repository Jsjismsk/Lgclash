import { useId, useState } from "react";
import { ArrowRight, Pipette } from "lucide-react";
import {
  ColorPicker as Picker, ColorPickerArea, ColorPickerAreaThumb, ColorPickerSlider, ColorPickerSliderThumb,
} from "@ui-sdk/react/color-picker";
import { Button } from "@/components/ui/button";
import { Field, FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../components/ui/input-group";
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from "../components/ui/popover";
import type { Translate } from "../routing/model";
import "./palettePicker.css";
import { isHex } from "./palette";

export type PickerState = { open: boolean; setOpen: (open: boolean) => void };

export function ColorPicker({ t, color, label, apply, open, setOpen, disabled = false, accessibleName }: PickerState & {
  t: Translate;
  disabled?: boolean;
  accessibleName?:string;
  color: string;
  label: string;
  apply: (hex: string) => void;
}) {
  // Incomplete HEX input stays editable without moving the picker or the live theme.
  const [preview, setPreview] = useState(color);
  const [draft, setDraft] = useState(color);
  const valid = isHex(draft);
  const title = useId();
  const error = useId();

  function change(hex: string) {
    setDraft(hex);
    if (isHex(hex)) setPreview(hex.toLowerCase());
  }
  function commit() {
    if (!valid || disabled) return;
    if (preview !== color) apply(preview);
    setOpen(false);
  }

  return (
    <Popover modal open={open} onOpenChange={next => {
      if (next) change(color);
      setOpen(next);
    }}>
      <PopoverTrigger asChild>
        <Button type="button" disabled={disabled} variant="outline" className="w-full" aria-label={accessibleName??t("自定义主题色", "Custom color")}
          aria-description={label + " " + color}>
          <span className="picker-sample" style={{ backgroundColor: color }} />
          <span>{color.toUpperCase()}</span>
          <Pipette data-icon="inline-end" />
        </Button>
      </PopoverTrigger>
      {open&&<PopoverContent className="settings-popup palette-popup" align="end" sideOffset={6}
        collisionPadding={12} aria-labelledby={title}>
        <PopoverHeader className="flex-row items-center justify-between">
          <PopoverTitle id={title}>{t(`编辑${label}`, `Edit ${label}`)}</PopoverTitle>
          <div className="flex items-center gap-1.5" aria-hidden>
            <span className="picker-sample" style={{ backgroundColor: color }} />
            <ArrowRight size={15} />
            <span className="picker-sample" style={{ backgroundColor: preview }} />
          </div>
        </PopoverHeader>
        <Picker className="grid gap-3" aria-label={label} space="hsv" format="hex" value={preview} onValueChange={change}>
          <ColorPickerArea className="picker-plane">
            <ColorPickerAreaThumb className="picker-point" aria-label={t("饱和度和明度", "Saturation and brightness")} />
          </ColorPickerArea>
          <ColorPickerSlider className="picker-hue" channel="hue">
            <ColorPickerSliderThumb className="picker-point" aria-label={t("色相", "Hue")} />
          </ColorPickerSlider>
        </Picker>
        <Field data-invalid={!valid}>
          <InputGroup>
            <InputGroupInput aria-label={t("主题色十六进制值", "Hex color value")} autoComplete="off" spellCheck={false}
              autoCapitalize="characters" enterKeyHint="done" value={draft.slice(1)} maxLength={9}
              aria-invalid={!valid} aria-describedby={valid ? undefined : error}
              onChange={event => change("#" + event.target.value.trim().replace(/^#/, ""))}
              onFocus={event => event.target.select()}
              onKeyDown={event => {
                if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
                // Closing restores focus to the trigger. Don't activate it again.
                event.preventDefault();
                commit();
              }} />
            <InputGroupAddon>#</InputGroupAddon>
            <InputGroupAddon align="inline-end">HEX</InputGroupAddon>
          </InputGroup>
          {!valid && <FieldError id={error}>{t("需 6 位十六进制", "6 hex digits")}</FieldError>}
        </Field>
        <div className="grid grid-cols-2 gap-2 palette-picker-actions">
          <Button variant="outline" onClick={() => setOpen(false)}>{t("取消", "Cancel")}</Button>
          <Button disabled={!valid||disabled} onClick={commit}>{t("应用", "Apply")}</Button>
        </div>
      </PopoverContent>}
    </Popover>
  );
}
