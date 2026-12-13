import { t } from "@/locale";
import { useCallback, useRef, useState } from "react";
import { ImagePlus, Moon, RotateCcw, Smartphone, Sun, Trash2 } from "lucide-react";
import { DetailHeader } from "@/Detail";
import { HeaderButton } from "@/Toolbar";
import { Toggle } from "@/SettingControls";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { FieldDescription, FieldGroup } from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FontEditor } from "./FontEditor";
import { PaletteEditor } from "./PaletteEditor";
import { PercentSlider } from "./PercentSlider";
import { useAppearance } from "./appearance";
import { BackgroundGallery } from "./BackgroundGallery";
import { backgroundName, type Background } from "./catalog";
import "./theme.css";

const modes = [
  { value: "light", get label() { return t("浅色", "Light"); }, Icon: Sun },
  { value: "dark", get label() { return t("深色", "Dark"); }, Icon: Moon },
  { value: "system", get label() { return t("跟随系统", "System"); }, Icon: Smartphone },
] as const;

export function ThemePanel({ back }: { back: () => void }) {
  const { prefs, update, dark, reset, pending, error, photo, setWallpaper, reduceMotion } = useAppearance();
  const [index, select] = useState(0);
  const [editor, setEditor] = useState<"font" | "color" | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const selected = prefs.background;
  const choose = useCallback((background: Background) => {
    if (background === "photo" && !photo) file.current?.click();
    else update({ background });
  }, [photo, update]);

  return (
    <section className="page theme-panel settings-ui" data-stagger="">
      <DetailHeader title={t("主题", "Theme")} back={editor ? () => setEditor(null) : back}>
        <HeaderButton icon={<RotateCcw aria-hidden />} iconPosition="start" className="px-3!"
          onClick={() => { select(0); reset(); }} disabled={pending}>
          {t("恢复默认", "Reset")}
        </HeaderButton>
      </DetailHeader>
      <ToggleGroup type="single" className="settings-choices theme-modes" aria-label={t("外观", "Appearance")}
        value={prefs.mode} onValueChange={mode => {
          if (mode === "light" || mode === "dark" || mode === "system") update({ mode });
        }}>
        {modes.map(({ value, label, Icon }) =>
          <ToggleGroupItem key={value} value={value}><Icon aria-hidden />{label}</ToggleGroupItem>)}
      </ToggleGroup>
      <PaletteEditor index={index} select={select} open={editor === "color"} setOpen={open => setEditor(open ? "color" : null)} />
      <FontEditor open={editor === "font"} setOpen={open => setEditor(open ? "font" : null)} />
      <Card className="theme-transparency">
        <CardContent>
          <PercentSlider name="glassTransparency" label={t("玻璃透明度", "Glass transparency")}
            min={0} value={prefs.glassTransparency} onChange={glassTransparency => update({ glassTransparency })} />
        </CardContent>
        <CardFooter>
          <FieldDescription>{t("调节导航、标签栏、卡片和菜单的底色透明度。",
            "Adjust the transparency of navigation, tabs, cards and menus.")}</FieldDescription>
        </CardFooter>
      </Card>
      <section className="theme-section" aria-label={t("背景", "Background")} data-stagger="">
        <div className="theme-heading">
          <h2>{t("背景", "Background")}</h2>
          <span className="text-sm text-ink">{backgroundName(selected)}</span>
        </div>
        {selected !== "solid" && (
          <FieldGroup className="wallpaper-controls">
            <PercentSlider name="intensity" label={t("背景强度", "Intensity")} min={10} value={prefs.intensity}
              onChange={intensity => update({ intensity })} />
            {selected !== "photo" && <>
              <Separator />
              <Toggle label={t("背景动效", "Animate background")} checked={prefs.motion && !reduceMotion}
                set={motion => update({ motion })} disabled={reduceMotion}
                description={reduceMotion ? t("系统已开启减少动态效果", "Reduce motion is on in system settings") : undefined} />
            </>}
          </FieldGroup>
        )}
        <input type="file" ref={file} hidden accept="image/*" aria-label={t("选择背景图片", "Choose a background image")}
          onChange={event => {
            const choice = event.target.files?.[0];
            event.target.value = "";
            if (choice) void setWallpaper(choice);
          }} />
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {photo && (
          <div className="flex items-center gap-2">
            <Button className="flex-1" variant="outline" disabled={pending} onClick={() => file.current?.click()}>
              <ImagePlus data-icon="inline-start" />{t("更换图片", "Change image")}
            </Button>
            <Button size="icon-lg" variant="outline" aria-label={t("移除图片", "Remove image")} disabled={pending}
              onClick={() => void setWallpaper(null)}><Trash2 /></Button>
          </div>
        )}
        <BackgroundGallery selected={selected} dark={dark} colors={prefs.colors} full={prefs.intensity === 100}
          animate={prefs.motion && !reduceMotion} pending={pending} photo={photo} onChoose={choose} />
      </section>
    </section>
  );
}
