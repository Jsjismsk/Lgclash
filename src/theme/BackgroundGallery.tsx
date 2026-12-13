import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, ImagePlus } from "lucide-react";
import LatticeLoader from "@/components/LatticeLoader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/locale";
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

// Moving a slider or opening a picker should not rerender all 69 buttons.
export const BackgroundGallery = memo(function BackgroundGallery({
  selected, colors, dark, full, animate, photo, pending, onChoose,
}: Omit<Preview, "renderer" | "name"> & {
  selected: Background; photo?: string; pending: boolean; onChoose: (name: Background) => void;
}) {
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
      {tiles.map(name => {
        const label = name === "photo" && pending ? t("读取中…", "Loading…") : backgroundName(name);
        return <Button variant="ghost" className="wallpaper" key={name} type="button" data-background={name}
          aria-pressed={name === selected} disabled={name === "photo" && pending}
          aria-label={label} onClick={() => onChoose(name)}>
          {name === "photo"
            ? photo ? <div className="wallpaper-art"><img src={photo} alt="" /></div> : <ImagePlus size={22} aria-hidden />
            : name !== "solid" && <Thumbnail name={name} dark={dark} colors={colors} full={full}
                animate={animate} renderer={renderer} />}
          <Badge variant="outline" className="tile-caption" aria-hidden>
            {animate ? <>
              <span className="invisible">{label}</span>
              <span className="tile-viewport"><span className="tile-marquee">{label}</span></span>
            </> : label}
          </Badge>
          {name === selected && <span className="tile-check"><Check strokeWidth={3} aria-hidden /></span>}
        </Button>;
      })}
    </div>
  );
});
