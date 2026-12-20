import { memo, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { GalleryTools,useGallery } from "../experience/GalleryTools";
import { OriginalScene } from "../experience/OriginalScene";
import { isOriginal } from "../experience/sceneTypes";
import { Check, ImagePlus } from "lucide-react";
import LatticeLoader from "@/components/LatticeLoader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { t } from "@/locale";
import { Animated, preloadAnimatedThumbnail, Still } from "./Background";
import { backgroundName, effects, type Background, type Effect } from "./catalog";
import type { RenderingMode } from "./graphics";
import { PreviewRenderer } from "./previewRenderer";

const tiles: Background[] = ["photo", "solid", ...effects];

type ThumbnailProps = {
  name: Effect;
  dark: boolean;
  colors: string[];
  full: boolean;
  renderer: PreviewRenderer;
};

const independentGraphics = new Set<Effect>(["ColorBends", "Hyperspeed", "EvilEye", "MicroSlats", "PatternWaves"]);
const previewTimeout = 8000;

function waitForFrame(renderer: PreviewRenderer, host: HTMLDivElement, ready: (host: HTMLDivElement) => void, fail: () => void) {
  const sample = document.createElement("canvas");
  sample.width = sample.height = 6;
  const ctx = sample.getContext("2d", { willReadFrequently: true });
  let frame = 0;
  let previous = -Infinity;
  const probe = (now: number) => {
    if (!host.isConnected) return;
    const canvas = host.querySelector("canvas");
    const image = host.querySelector("img");
    const row = host.querySelector<HTMLElement>(".grid-motion__row");
    if (!canvas && (image ? image.complete && image.naturalWidth : row?.style.transform)) {
      ready(host);
      return;
    }
    if (canvas?.width && canvas.height && now - previous >= 40) {
      previous = now;
      try {
        ctx?.clearRect(0, 0, 6, 6);
        ctx?.drawImage(canvas, 0, 0, 6, 6);
        if (!ctx || ctx.getImageData(0, 0, 6, 6).data.some((value, i) => i % 4 === 3 && value > 0)) {
          ready(host);
          return;
        }
      } catch {
        fail();
        return;
      }
    }
    frame = requestAnimationFrame(probe);
  };
  const cancel = renderer.whenReady(host, () => probe(performance.now()));
  return () => {
    cancel();
    cancelAnimationFrame(frame);
  };
}

type FrameProps = {
  ready: boolean;
  onFrame?: (host: HTMLDivElement) => void;
  onError: () => void;
};

function LivePreview({ renderer, ready, onFrame, onError, ...scene }: ThumbnailProps & FrameProps) {
  const root = useRef<HTMLDivElement>(null);
  const release = useRef<() => void>(undefined);
  useLayoutEffect(() => {
    const canvas = root.current?.querySelector("canvas");
    if (canvas) {
      release.current = renderer.attach(canvas, {
        shared: !independentGraphics.has(scene.name), captureFrame: true,
      });
    }
  }, [renderer, scene.name]);
  // GL programs are deleted by the scene's passive cleanup, after the DOM is removed.
  useEffect(() => {
    const detach = release.current;
    return () => { if (detach) queueMicrotask(detach); };
  }, [renderer, scene.name]);
  useEffect(() => {
    if (onFrame && root.current) return waitForFrame(renderer, root.current, onFrame, onError);
  }, [renderer, onFrame, onError]);
  return <div ref={root} className="live-preview" data-ready={ready ? "" : undefined}><Animated {...scene} thumbnail /></div>;
}

// With motion disabled keep the first composited frame, then unmount the scene
// to release its RAF loop and graphics resources. No thumbnail file is decoded.
function FirstFrame({ ready, onFrame, onError, ...scene }: ThumbnailProps & FrameProps) {
  const output = useRef<HTMLDivElement>(null);
  const [captured, setCaptured] = useState(false);
  const freeze = useCallback((host: HTMLDivElement) => {
    const target = output.current;
    if (!target) return;
    const canvas = host.querySelector("canvas");
    if (canvas) {
      const still = document.createElement("canvas");
      const bounds = host.getBoundingClientRect();
      const rect = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio, 2);
      still.width = Math.max(1, Math.round(bounds.width * scale));
      still.height = Math.max(1, Math.round(bounds.height * scale));
      const ctx = still.getContext("2d");
      if (!ctx) {
        onError();
        return;
      }
      ctx.drawImage(canvas, (rect.left - bounds.left) * scale, (rect.top - bounds.top) * scale, rect.width * scale, rect.height * scale);
      target.replaceChildren(still);
    } else {
      // GridMotion is a DOM scene. Preserve the settled tile transforms only.
      target.replaceChildren(...Array.from(host.children, child => child.cloneNode(true)));
    }
    setCaptured(true);
    onFrame?.(host);
  }, [onError, onFrame]);
  return <>
    <div ref={output} className="live-preview" data-ready={ready && captured ? "" : undefined} />
    {!captured && <LivePreview {...scene} ready={false} onFrame={freeze} onError={onError} />}
  </>;
}

type Theme = Omit<ThumbnailProps, "name" | "renderer"> & { animate: boolean; key: string };
type PreviewJob = { theme: Theme; finish: (result: "painted" | "failed" | "cancelled") => void };

const Thumbnail = memo(function Thumbnail({ name, renderer, theme }: { name: Effect; renderer: PreviewRenderer; theme: Theme }) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [completed, setCompleted] = useState<Theme>();
  const [pending, setPending] = useState<PreviewJob>();
  const [failed, setFailed] = useState<string>();

  useEffect(() => {
    const tile = host.current;
    if (tile) return renderer.watch(tile, setVisible);
  }, [renderer]);

  useEffect(() => {
    const tile = host.current;
    if (!tile || !visible || completed?.key === theme.key || failed === theme.key) return;
    let active: PreviewJob | undefined;
    const cancel = renderer.schedule(tile, release => {
      let open = true;
      let importing = true;
      let timeout: number | undefined;
      const job: PreviewJob = { theme, finish: result => {
        if (!open) return;
        open = false;
        clearTimeout(timeout);
        if (result === "painted") setCompleted(theme);
        if (result === "failed") setFailed(theme.key);
        setPending(old => old === job ? undefined : old);
        if (!importing) release();
      } };
      active = job;
      // A dynamic import cannot be cancelled. Hold the slot until it resolves,
      // then mount only if this tile is still waiting for the preview.
      void preloadAnimatedThumbnail(name).then(() => {
        importing = false;
        if (!open) {
          release();
          return;
        }
        timeout = window.setTimeout(() => job.finish("failed"), previewTimeout);
        setPending(job);
      }, () => {
        importing = false;
        if (open) job.finish("failed");
        else release();
      });
    });
    return () => {
      cancel();
      active?.finish("cancelled");
    };
  }, [renderer, name, visible, completed?.key, failed, theme]);

  const onFrame = useCallback(() => pending?.finish("painted"), [pending]);
  const onError = useCallback(() => pending?.finish("failed"), [pending]);
  const preview = pending?.theme ?? completed;
  const unavailable = failed === theme.key;
  const status = completed?.key === theme.key ? "ready" : unavailable ? "error" : pending ? "rendering" : "queued";
  const view = preview && { name, renderer, colors: preview.colors, dark: preview.dark, full: preview.full,
    ready: !pending, onFrame: pending && onFrame, onError };

  return (
    <div className="wallpaper-art" ref={host} aria-hidden data-glass-skip="" data-preview-status={status}>
      {unavailable ? <Still name={name} colors={theme.colors} dark={theme.dark} /> : preview && view &&
        <Suspense fallback={null}>
          {preview.animate ? <LivePreview {...view} /> : <FirstFrame key={preview.key} {...view} />}
        </Suspense>
      }
      {visible && status !== "ready" && !unavailable && <LatticeLoader />}
    </div>
  );
});

// Moving a slider or opening a picker should not rerender all 69 buttons.
export const BackgroundGallery = memo(function BackgroundGallery({
  selected, colors, dark, full, animate, graphics, photo, pending, onChoose,
}: Omit<Theme, "key"> & {
  graphics: RenderingMode; selected: Background; photo?: string; pending: boolean; onChoose: (name: Background) => void;
}) {
  const book=useGallery(tiles,selected);
  const [renderer] = useState(() => new PreviewRenderer());
  const theme = useMemo(() => ({
    colors, dark, full, animate, key: JSON.stringify([colors, dark, full, animate]),
  }), [colors, dark, full, animate]);
  const stillTheme = useMemo(() => ({ ...theme, key: theme.key + ":still", animate: false }), [theme]);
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
    <><GalleryTools t={t} id={selected} state={book} onChoose={onChoose} input/>
    <div className="wallpapers" ref={gallery}>
      {tiles.map(name => {
        const label = name === "photo" && pending ? t("读取中…", "Loading…") : backgroundName(name);
        return <Button variant="ghost" className="wallpaper" key={name} type="button" data-background={name}
          hidden={book.order(name)<0} style={{order:book.order(name)}} data-bookmarked={book.memory.saved.includes(name)}
          aria-pressed={name === selected} disabled={name === "photo" && pending}
          aria-label={label} onClick={() => onChoose(name)}>
          {isOriginal(name)? <div className="wallpaper-art"><OriginalScene name={name} colors={colors} dark={dark} small animated={animate&&graphics!=="static"}/></div> : name === "photo"
            ? photo ? <div className="wallpaper-art"><img src={photo} alt="" /></div> : <ImagePlus size={22} aria-hidden />
            : name !== "solid" && (graphics === "static"
              ? <div className="wallpaper-art" aria-hidden data-glass-skip=""><Still name={name} colors={colors} dark={dark} /></div>
              : <Thumbnail name={name} theme={graphics === "balanced" && name !== selected ? stillTheme : theme} renderer={renderer} />)}
          <Badge variant="outline" className="tile-caption" aria-hidden>
            {animate ? <>
              <span className="invisible">{label}</span>
              <span className="tile-viewport"><span className="tile-marquee">{label}</span></span>
            </> : label}
          </Badge>
          {name === selected && <span className="tile-check"><Check strokeWidth={3} aria-hidden /></span>}
        </Button>;
      })}
    </div></>
  );
});
