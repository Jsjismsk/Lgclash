import { memo, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ImagePlus } from "lucide-react";
import { t } from "@/locale";
import { useAppearance } from "./appearance";
import { Animated, Still } from "./Background";
import { backgroundName, effects, type Background, type Effect } from "./catalog";
import { PreviewRenderer } from "./previewRenderer";

const tiles: Background[] = ["photo", "solid", ...effects];

type ThumbnailProps = {
  name: Effect;
  dark: boolean;
  colors: string[];
  full: boolean;
  renderer: PreviewRenderer;
};

function LivePreview({ renderer, ...scene }: ThumbnailProps) {
  const root = useRef<HTMLDivElement>(null);
  const release = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const canvas = root.current?.querySelector("canvas");
    if (canvas) release.current = renderer.attach(canvas);
  }, [renderer]);
  // GL programs are deleted by the scene's passive cleanup, after the DOM is removed.
  useEffect(() => {
    const cancel = renderer.whenReady(root.current!);
    return () => {
      cancel?.();
      if (release.current) queueMicrotask(release.current);
    };
  }, [renderer]);
  return <div ref={root} className="live-preview"><Animated {...scene} thumbnail /></div>;
}

const Thumbnail = memo(function Thumbnail({ animate, ...props }: ThumbnailProps & { animate: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!animate) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      root: host.current!.closest(".pane"), rootMargin: "48px 0px",
    });
    observer.observe(host.current!);
    return () => observer.disconnect();
  }, [animate]);

  return (
    <div className="wallpaper-art" ref={host} aria-hidden data-glass-skip="">
      <Still name={props.name} dark={props.dark} colors={props.colors} />
      {animate && visible && <Suspense fallback={null}><LivePreview {...props} /></Suspense>}
    </div>
  );
});

export function BackgroundGallery({ onPickPhoto }: { onPickPhoto: () => void }) {
  const { prefs, update, dark, pending, photo, reduceMotion } = useAppearance();
  const [renderer] = useState(() => new PreviewRenderer());
  useEffect(() => () => queueMicrotask(() => renderer.destroy()), [renderer]);

  return (
    <div className="wallpapers">
      {tiles.map(name => (
        <button className="wallpaper" key={name} type="button" data-background={name}
          aria-pressed={name === prefs.background} disabled={name === "photo" && pending}
          aria-label={backgroundName(name)} onClick={() => {
            if (name === "photo" && !photo) onPickPhoto();
            else update({ background: name });
          }}>
          {name === "photo"
            ? photo ? <div className="wallpaper-art"><img src={photo} alt="" /></div> : <ImagePlus size={22} aria-hidden />
            : name !== "solid" && <Thumbnail name={name} dark={dark} colors={prefs.colors} full={prefs.intensity === 100}
                animate={prefs.motion && !reduceMotion} renderer={renderer} />}
          <span className="tile-caption">{name === "photo" && pending ? t("读取中…", "Loading…") : backgroundName(name)}</span>
          {name === prefs.background && <span className="tile-check"><Check size={13} strokeWidth={3} aria-hidden /></span>}
        </button>
      ))}
    </div>
  );
}
