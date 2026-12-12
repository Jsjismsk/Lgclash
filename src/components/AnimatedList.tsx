// React Bits AnimatedList (pop), adapted for fixed-height virtual rows.
// See THIRD_PARTY_NOTICES.txt. The caller supplies the glass and row actions.
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import "./AnimatedList.css";

type Range = { start: number; end: number };
type Props = {
  items: string[];
  selected: string;
  open: boolean;
  reduceMotion: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  initialScrollTop: number;
  onScrollTopChange: (top: number) => void;
  rowHeight: number;
  label: string;
  className: string;
  itemClassName: string;
  renderItem: (name: string, active: boolean) => ReactNode;
};

const maxRows = 9;
const buffer = 4;
const stagger = 26;
const spring = CSS.supports("animation-timing-function", "linear(0, 1)")
  ? "linear(0, 0.0603, 0.2033, 0.3821, 0.5633, 0.7258, 0.8584, 0.9574, 1.0242, 1.0634, 1.0809, 1.0828, 1.0747, 1.0613, 1.046, 1.0313, 1.0186, 1.0085, 1.0012, 0.9965, 0.994, 0.9931, 0.9933, 0.9941, 0.9953, 0.9966, 0.9978, 0.9988, 1)"
  : "cubic-bezier(0.34, 1.4, 0.64, 1)";

function pop(row: Element, above: boolean, delay: number, scrolling: boolean) {
  const distance = scrolling ? 6 : 12;
  const transform = row.animate([
    { transform: `translate3d(0, ${above ? -distance : distance}px, 0) scale(${scrolling ? .94 : .8})` },
    { transform: "none" },
  ], { duration: scrolling ? 300 : 480, delay, fill: "backwards", easing: spring });
  const fade = row.animate([{ opacity: scrolling ? .65 : 0 }, { opacity: 1 }],
    { duration: scrolling ? 125 : 210, delay, fill: "backwards", easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  return [transform, fade];
}

export default function AnimatedList({
  items, selected, open, reduceMotion, viewportRef, initialScrollTop, onScrollTopChange,
  rowHeight, label, className, itemClassName, renderItem,
}: Props) {
  const track = useRef<HTMLDivElement>(null);
  const restored = useRef(initialScrollTop);
  const [visible, setVisible] = useState<Range>(() => {
    const start = Math.max(0, Math.min(items.length - 1, Math.floor(initialScrollTop / rowHeight)));
    return { start, end: Math.min(items.length, start + maxRows) };
  });
  const [entered, setEntered] = useState(false);
  const previous = useRef<Range | null>(null);
  const motions = useRef(new Map<number, Animation[]>());
  // Advance in small blocks. Native scrolling and the entrance of an edge
  // row shouldn't rebuild the list on every fractional change of scrollTop.
  const anchor = Math.floor(Math.min(items.length, visible.start) / buffer) * buffer;
  const first = Math.max(0, anchor - buffer);
  const end = Math.min(items.length, anchor + maxRows + 2 * buffer);
  const rows = useMemo(() => items.slice(first, end).map((name, index) => (
    <div key={name} className={`animated-list__item ${itemClassName}`} data-index={first + index}
      data-selected={name === selected || undefined} style={{ height: rowHeight }}>
      {renderItem(name, name === selected)}
    </div>
  )), [first, end, items, selected, itemClassName, rowHeight, renderItem]);

  useLayoutEffect(() => {
    const el = viewportRef.current!;
    el.scrollTop = restored.current;
  }, [viewportRef]);

  const measure = useCallback(() => {
    const el = viewportRef.current!;
    const { scrollTop: top, clientHeight: height } = el;
    const start = Math.max(0, Math.floor(top / rowHeight));
    const end = Math.min(items.length, Math.ceil((top + height) / rowHeight));
    setVisible(old => old.start === start && old.end === end ? old : { start, end });
    el.toggleAttribute("data-above", top > 1);
    el.toggleAttribute("data-below", items.length * rowHeight - height - top > 1);
  }, [viewportRef, items.length, rowHeight]);

  useLayoutEffect(() => {
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewportRef.current!);
    return () => observer.disconnect();
  }, [viewportRef, measure]);

  // The accordion may retain the panel while closing. Re-arm even on a quick
  // reopen, and wait for the viewport to emerge from the opening glass tile.
  useLayoutEffect(() => {
    if (!open) {
      setEntered(false);
      return;
    }
    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      setEntered(true);
      return;
    }
    if (entered) return;
    const gate = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setEntered(true);
    });
    gate.observe(viewportRef.current!);
    return () => gate.disconnect();
  }, [open, entered, reduceMotion, viewportRef]);

  useLayoutEffect(() => {
    const active = motions.current;
    const content = track.current!;
    const last = previous.current;
    previous.current = open && entered ? visible : null;
    // Keep unfinished rows at their current opacity as the tile folds away.
    // Cancelling here would show all delayed rows for one frame.
    if (!open && !reduceMotion) {
      for (const pair of active.values()) {
        for (const animation of pair) if (animation.playState === "running") animation.pause();
      }
      return;
    }
    content.style.visibility = entered || reduceMotion ? "" : "hidden";
    const jump = last && Math.abs(visible.start - last.start) > 1;
    for (const [index, pair] of active) {
      if (entered && !reduceMotion && !jump && index >= visible.start && index < visible.end) continue;
      for (const animation of pair) animation.cancel();
      active.delete(index);
    }
    if (!entered || reduceMotion || jump) return;
    for (let index = visible.start; index < visible.end; index++) {
      if (last && index >= last.start && index < last.end) continue;
      const row = content.children[index - first];
      if (row) active.set(index, pop(row, !!last && index < last.start, last ? 0 : (index - visible.start) * stagger, !!last));
    }
  }, [open, entered, reduceMotion, visible, first]);

  return (
    <div className={`animated-list__viewport ${className}`} ref={viewportRef} role="group" aria-label={label}
      style={{ height: Math.min(maxRows, items.length) * rowHeight }}
      onScroll={event => {
        measure();
        onScrollTopChange(event.currentTarget.scrollTop);
      }}>
      <div className="animated-list__track" ref={track} style={{
        paddingTop: first * rowHeight,
        paddingBottom: (items.length - end) * rowHeight,
      }}>
        {rows}
      </div>
    </div>
  );
}
