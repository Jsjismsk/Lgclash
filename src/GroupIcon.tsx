import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { createIconCache, type IconLoader } from "./groupIcons";

const load = createIconCache();
const observers = new WeakMap<Element, (visible: boolean) => void>();
let viewport: IntersectionObserver | undefined;

type Props = {
  source?: string;
  connected: boolean;
  loader: IconLoader;
  className: string;
  children: ReactNode;
};

export const GroupIcon = memo(function GroupIcon({ source, loader, connected, className, children }: Props) {
  const host = useRef<HTMLSpanElement>(null);
  const [loaded, setLoaded] = useState<{ source: string; data: string }>();
  useEffect(() => {
    const element = host.current;
    if (!element || !source) return;
    let unsubscribe: (() => void) | undefined;
    function visible(inside: boolean) {
      if (!inside) {
        unsubscribe?.();
        unsubscribe = undefined;
        setLoaded(undefined);
      } else if (!unsubscribe && source) {
        unsubscribe = load(source, loader, connected, data => setLoaded(data ? { source, data } : undefined));
      }
    }
    if (typeof IntersectionObserver === "undefined") visible(true);
    else {
      viewport ??= new IntersectionObserver(entries => {
        for (const entry of entries) observers.get(entry.target)?.(entry.isIntersecting);
      }, { rootMargin: "180px 0px" });
      observers.set(element, visible);
      viewport.observe(element);
    }
    return () => {
      unsubscribe?.();
      observers.delete(element);
      viewport?.unobserve(element);
    };
  }, [source, loader, connected]);

  return (
    <span ref={host} className={className} data-glass-skip="" aria-hidden="true">
      {loaded && loaded.source === source ? (
        <img width="32" height="32" alt="" src={loaded.data} decoding="async" referrerPolicy="no-referrer"
          draggable={false} onError={() => setLoaded(undefined)} />
      ) : children}
    </span>
  );
});
