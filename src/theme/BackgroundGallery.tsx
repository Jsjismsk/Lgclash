import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ImagePlus } from "lucide-react";
import LatticeLoader from "@/components/LatticeLoader";
import { GlassBadge } from "@/components/liquid-glass/glass-badge";
import { t } from "@/locale";
import { useAppearance } from "./appearance";
import { Animated } from "./Background";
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

function LivePreview({ renderer, freeze, ...scene }: ThumbnailProps & { freeze?: (host: HTMLElement) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const release = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const canvas = root.current?.querySelector("canvas");
    if (canvas) release.current = renderer.attach(canvas);
  }, [renderer]);
  // GL programs are deleted by the scene's passive cleanup, after the DOM is removed.
  useEffect(() => {
    const cancel = renderer.whenReady(root.current!, freeze);
    return () => {
      cancel?.();
      if (release.current) queueMicrotask(release.current);
    };
  }, [renderer, freeze]);
  return <div ref={root} className="live-preview"><Animated {...scene} thumbnail /></div>;
}

// With motion disabled keep the first composited frame, then unmount the scene
// to release its RAF loop and graphics resources. No thumbnail file is decoded.
function FirstFrame(props: ThumbnailProps) {
  const output = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const freeze = useCallback((host: HTMLElement) => {
    const target = output.current;
    if (!target) return;
    const canvas = host.querySelector("canvas");
    if (canvas) {
      const still = document.createElement("canvas");
      const bounds = host.getBoundingClientRect();
      const rect = canvas.getBoundingClientRect();
      still.width = Math.round(bounds.width * 2);
      still.height = Math.round(bounds.height * 2);
      const ctx = still.getContext("2d");
      if (!ctx || !canvas.width || !canvas.height) return;
      ctx.drawImage(canvas, (rect.left - bounds.left) * 2, (rect.top - bounds.top) * 2, rect.width * 2, rect.height * 2);
      target.replaceChildren(still);
    } else {
      // GridMotion is a DOM scene. Preserve the settled tile transforms only.
      target.replaceChildren(...Array.from(host.children, child => child.cloneNode(true)));
    }
    setReady(true);
  }, []);
  return <>
    <div ref={output} className="live-preview" data-ready={ready ? "" : undefined} />
    {!ready && <LivePreview {...props} freeze={freeze} />}
  </>;
}

type Preview = ThumbnailProps & { animate: boolean };

const Thumbnail = memo(function Thumbnail({ name, renderer, colors, full, dark, animate }: Preview) {
  const host = useRef<HTMLDivElement>(null);
  // Once loaded, keep this exact scene and its canvas. The individual effects
  // pause offscreen. Palette changes are applied as tiles come back into view.
  const [preview, setPreview] = useState<Preview>();
  useEffect(() => renderer.schedule(host.current!, () => {
    setPreview({ name, renderer, colors, full, dark, animate });
  }), [renderer, name, colors, full, dark, animate]);

  return (
    <div className="wallpaper-art" ref={host} aria-hidden data-glass-skip="">
      {preview &&
        <Suspense fallback={null}>
          {preview.animate ? <LivePreview {...preview} /> :
            <FirstFrame key={`${preview.dark}/${preview.full}/${preview.colors.join()}`} {...preview} />}
        </Suspense>
      }
      <LatticeLoader />
    </div>
  );
});

export function BackgroundGallery({ onPickPhoto }: { onPickPhoto: () => void }) {
  const { prefs, update, dark, pending, photo, reduceMotion } = useAppearance();
  const [renderer] = useState(() => new PreviewRenderer());
  const gallery = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = gallery.current;
    if (!root) return;
    const labels = new IntersectionObserver(entries => {
      for (const entry of entries) entry.target.toggleAttribute("data-visible", entry.isIntersecting);
    }, { root: root.closest(".pane") });
    root.querySelectorAll(".tile-caption").forEach(label => labels.observe(label));
    return () => {
      labels.disconnect();
      queueMicrotask(() => { if (!root.isConnected) renderer.destroy(); });
    };
  }, [renderer]);

  return (
    <div className="wallpapers" ref={gallery}>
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
          <GlassBadge composited speed={prefs.motion && !reduceMotion ? 0.1 : 0} tint={0.9} className="tile-caption bg-paper text-ink" dotColor="var(--color-accent)">
            {name === "photo" && pending ? t("读取中…", "Loading…") : backgroundName(name)}
          </GlassBadge>
          {name === prefs.background && <span className="tile-check"><Check size={13} strokeWidth={3} aria-hidden /></span>}
        </button>
      ))}
    </div>
  );
}
