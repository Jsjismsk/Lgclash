import { useState, type ReactNode } from "react";
import { GlassButton, GlassTabs } from "@/components/liquid-glass";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription,
  GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { Switch } from "@/components/liquid-glass/controls/Switch";
import { useAppearance } from "@/theme/appearance";
import { t } from "@/locale";

export const tabStyles = "w-full bg-glacier! [&_[role=radio]]:flex-1 [&_[role=radio]]:px-1! [&_[role=radio]]:min-w-0 [&_[aria-checked=true]]:text-accent! [&_[aria-checked=false]]:text-muted!";

export function Choices<T extends string>({ label, value, onChange, choices }: {
  label: string; value: T; onChange: (next: T) => void; choices: readonly (readonly [T, string])[];
}) {
  return <GlassTabs<T> aria-label={label} size="lg" options={choices.map(([value, label]) => ({ value, label }))}
    value={value} className={tabStyles} highlightClassName="bg-paper shadow-sm" onValueChange={onChange} />;
}

export function Toggle({ label, checked, set, disabled, description }: {
  label: string; checked: boolean; set: (next: boolean) => void; disabled?: boolean; description?: string;
}) {
  const { ink, dark } = useAppearance();
  return <div className="grid [&_[data-theme]]:justify-between">
    <Switch theme={dark ? "dark" : "light"} color={ink} label={label} description={description}
      labelSide="left" size={description ? "md" : "lg"} checked={checked} onChange={set} disabled={disabled} />
  </div>;
}

export function ConfirmAction({ title, description, label, onConfirm, children, disabled }: {
  title: string; description: string; label: string; onConfirm: () => void; children?: ReactNode; disabled?: boolean;
}) {
  const [opened, setOpened] = useState(false);
  return <>
    <GlassButton material="tinted" className="bg-ice text-accent" size="lg"
      disabled={disabled} aria-label={label} onClick={() => setOpened(true)}>{children || label}</GlassButton>
    <GlassDialog alert open={opened} onOpenChange={setOpened}>
      <GlassDialogContent>
        <GlassDialogTitle>{title}</GlassDialogTitle>
        <GlassDialogDescription>{description}</GlassDialogDescription>
        <GlassDialogFooter>
          <GlassDialogClose>{t("取消", "Cancel")}</GlassDialogClose>
          <GlassDialogClose variant="destructive" onClick={onConfirm}>{label}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  </>;
}

export function Note({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="flex items-center justify-between gap-2">
    <p className="hint" role="status">{message}</p>
    {retry && <GlassButton onClick={retry} material="tinted" className="bg-ice text-accent">{t("重试", "Retry")}</GlassButton>}
  </div>;
}
