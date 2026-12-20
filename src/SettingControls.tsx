import { useId, useRef, type ComponentProps, type ReactNode } from "react";
import { X } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { t } from "@/locale";
import { Help, type HelpKey } from "./routing/Help";

export function Choices<T extends string>({ label, value, onChange, choices, disabled }: {
  label: string; value: T; onChange: (next: T) => void; choices: readonly (readonly [T, string])[]; disabled?: boolean;
}) {
  return <ToggleGroup className="settings-choices" type="single" disabled={disabled} aria-label={label}
    value={value} onValueChange={next => {
      const choice = choices.find(([id]) => id === next);
      if (choice) onChange(choice[0]);
    }}>
    {choices.map(([id, text]) => <ToggleGroupItem key={id} value={id}>{text}</ToggleGroupItem>)}
  </ToggleGroup>;
}

export function Toggle({ label, checked, set, disabled, description, help }: {
  label: string; help?: HelpKey; checked: boolean; set: (next: boolean) => void; disabled?: boolean; description?: string;
}) {
  const id = useId();
  return <Field orientation="horizontal" data-disabled={disabled} className="settings-toggle">
    <FieldContent>
      <div className="route-subtitle"><FieldLabel htmlFor={id}>{label}</FieldLabel>{help && <Help topic={help} label={label} t={t} />}</div>
      {description && <FieldDescription id={id + "-hint"}>{description}</FieldDescription>}
    </FieldContent>
    <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={set}
      aria-describedby={description ? id + "-hint" : undefined} />
  </Field>;
}

type ClearableProps = Omit<ComponentProps<"input">, "value" | "onChange" | "ref"> & {
  value: string; onValueChange: (value: string) => void; clearLabel?: string; icon?: ReactNode;
};

export function ClearableInput({ value, onValueChange, clearLabel, icon, className, ...props }: ClearableProps) {
  const input = useRef<HTMLInputElement>(null);
  return <InputGroup className={className}>
    <InputGroupInput ref={input} {...props} value={value} onChange={event => onValueChange(event.currentTarget.value)} />
    {icon && <InputGroupAddon>{icon}</InputGroupAddon>}
    {!!value && !props.readOnly && !props.disabled && <InputGroupAddon align="inline-end">
      <InputGroupButton size="icon-sm" aria-label={clearLabel ?? t("清空", "Clear")} onClick={() => {
        onValueChange("");
        input.current?.focus({ preventScroll: true });
      }}><X aria-hidden /></InputGroupButton>
    </InputGroupAddon>}
  </InputGroup>;
}

export type OverlayState = { open: boolean; onOpenChange: (open: boolean) => void };

export function ConfirmAction({ title, description, label, onConfirm, ...state }: OverlayState & {
  title: string; description: string; label: string; onConfirm: () => void;
}) {
  return <AlertDialog {...state}>
    <AlertDialogTrigger asChild><Button size="lg" variant="outline">{label}</Button></AlertDialogTrigger>
    <AlertDialogContent className="settings-popup">
      <AlertDialogHeader>
        <AlertDialogTitle>{title}</AlertDialogTitle>
        <AlertDialogDescription>{description}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{t("取消", "Cancel")}</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={onConfirm}>{label}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

export function Note({ message, retry }: { message: string; retry?: () => void }) {
  return <div className="flex items-center justify-between gap-2">
    <p className="hint" role="status">{message}</p>
    {retry && <Button onClick={retry} variant="outline">{t("重试", "Retry")}</Button>}
  </div>;
}
