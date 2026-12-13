import { t } from "@/locale";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowLeftRight, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonGroup } from "@/components/ui/button-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ColorPicker, type PickerState } from "./ColorPicker";
import { Orb } from "./Orb";
import { defaultColors } from "./palette";
import { useAppearance } from "./appearance";
import "./paletteEditor.css";

const role = (index: number) => index ? t(`辅助色 ${index}`, `Accent ${index}`) : t("主色", "Primary");

type Selection = { index: number; select: (i: number) => void };

function Swatches({ colors, index, select, move }: Selection & {
  colors: string[];
  move: (from: number, to: number) => void;
}) {
  const pointer = useRef<{ id: number; from: number; start: number; step: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ from: number; to: number; offset: number }>();
  const bound = (i: number) => Math.min(colors.length - 1, Math.max(0, i));

  function start(event: PointerEvent<HTMLButtonElement>, from: number) {
    if (!event.isPrimary || event.button !== 0 || pointer.current) return;
    dragged.current = false;
    if (colors.length === 1) return;
    const button = event.currentTarget;
    button.setPointerCapture(event.pointerId);
    pointer.current = { id: event.pointerId, from, start: event.clientX, step: button.getBoundingClientRect().width };
  }

  function track(event: PointerEvent<HTMLButtonElement>, drop = false) {
    const p = pointer.current;
    if (!p || p.id !== event.pointerId) return;
    const dx = event.clientX - p.start;
    if (Math.abs(dx) >= 5) dragged.current = true;
    const to = bound(p.from + Math.round(dx / p.step));
    if (drop) {
      cancel();
      if (dragged.current) move(p.from, to);
    } else if (dragged.current) {
      const offset = Math.max(-p.from * p.step, Math.min(dx, (colors.length - 1 - p.from) * p.step));
      setDrag({ from: p.from, to, offset });
    }
  }

  function cancel() {
    pointer.current = null;
    setDrag(undefined);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, from: number) {
    if (event.key === "Escape" && pointer.current) {
      event.preventDefault();
      cancel();
      return;
    }
    const to = event.key === "ArrowLeft" ? bound(from - 1) : event.key === "ArrowRight" ? bound(from + 1)
      : event.key === "Home" ? 0 : event.key === "End" ? colors.length - 1 : null;
    if (to === null) return;
    event.preventDefault();
    if (event.altKey) move(from, to);
    else select(to);
    event.currentTarget.parentElement?.querySelectorAll("button")[to]?.focus({ preventScroll: true });
  }

  // Keep the real palette (and the background and orb) still until drop.
  function shift(i: number) {
    if (!drag) return;
    if (i === drag.from) return `translateX(${drag.offset}px) translateY(-5px)`;
    if (i > drag.from && i <= drag.to) return "translateX(-100%)";
    if (i < drag.from && i >= drag.to) return "translateX(100%)";
  }

  return (
    <ToggleGroup className="swatches" type="single" value={String(index)} rovingFocus={false}
      aria-label={t("色板", "Palette")} onValueChange={value => { if (value) select(Number(value)); }}>
      {colors.map((color, i) => (
        <ToggleGroupItem key={i} className="color-swatch" value={String(i)} aria-label={role(i)}
          aria-description={color + t("，按 Alt 加左右方向键调整顺序", ". Use Alt and the left or right arrow to reorder.")}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
          style={{ transform: shift(i) }} data-moving={drag?.from === i || undefined}
          onPointerDown={event => start(event, i)} onPointerMove={event => track(event)}
          onPointerUp={event => track(event, true)}
          onPointerCancel={cancel} onLostPointerCapture={event => { if (event.pointerId === pointer.current?.id) cancel(); }}
          onContextMenu={event => event.preventDefault()} onKeyDown={event => navigate(event, i)}
          onClick={event => { if (dragged.current && event.detail !== 0) event.preventDefault(); }}>
          <span style={{ backgroundColor: color }} />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function PaletteEditor({ index, select, open, setOpen }: Selection & PickerState) {
  const { prefs: { colors }, update } = useAppearance();
  const current = colors[index];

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
  function move(from: number, to: number) {
    if (from !== to) {
      const reordered = [...colors];
      reordered.splice(from, 1);
      reordered.splice(to, 0, colors[from]);
      update({ colors: reordered });
    }
    select(to);
  }

  return (
    <section aria-label={t("主题色", "Colors")} className="theme-section palette" data-stagger="">
      <div className="theme-heading">
        <h2>{t("主题色", "Colors")}<span className="palette-count">{colors.length} / {defaultColors.length}</span></h2>
        <ButtonGroup aria-label={t("编辑主题色", "Edit colors")}>
          <Button variant="outline" size="icon-lg" aria-label={t("移除颜色", "Remove color")} disabled={colors.length === 1} onClick={remove}>
            <Minus />
          </Button>
          <Button variant="outline" size="icon-lg" aria-label={t("添加颜色", "Add color")} disabled={colors.length === defaultColors.length} onClick={add}>
            <Plus />
          </Button>
        </ButtonGroup>
      </div>
      <Swatches colors={colors} index={index} select={select} move={move} />
      {colors.length > 1 && (
        <p className="hint flex items-center gap-1.5 text-xs!">
          <ArrowLeftRight size={14} aria-hidden />
          {t("拖动色块调整顺序，第一位为主色", "Drag to reorder. First color is primary.")}
        </p>
      )}
      <div className="palette-editor">
        <div className="orb-preview"><Orb /></div>
        <div className="grid min-w-0 gap-2">
          <div className="theme-heading min-h-8">
            <span aria-live="polite" className="text-sm font-semibold">{role(index)}</span>
            {index !== 0 && (
              <Button variant="outline" size="sm" onClick={() => move(index, 0)}>
                {t("设为主色", "Set primary")}
              </Button>
            )}
          </div>
          <ColorPicker color={current} label={role(index)} open={open} setOpen={setOpen}
            apply={hex => update({ colors: colors.map((color, i) => i === index ? hex : color) })} />
        </div>
      </div>
    </section>
  );
}
