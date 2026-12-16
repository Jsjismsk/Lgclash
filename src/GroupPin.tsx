import { useCallback, useMemo, useReducer, type MouseEvent } from "react";
import { Pin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createGroupPins } from "./groupPins";
import "./GroupPin.css";

export type PinAction = (name: string, event: MouseEvent<HTMLButtonElement>) => void;

export function useGroupPins(profileId?: string) {
  const pins = useMemo(() => createGroupPins(profileId), [profileId]);
  const [revision, update] = useReducer(value => value + 1, 0);
  const toggle = useCallback<PinAction>((name, event) => {
    const target = event.currentTarget;
    pins.toggle(name);
    update();
    // Moving a keyed card can drop keyboard focus in WebKit and Chromium.
    if (event.detail === 0) requestAnimationFrame(() => {
      if (!target.isConnected) return;
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    });
  }, [pins]);
  return { pins, revision, toggle: profileId ? toggle : undefined };
}

export function GroupPin({ name, pinned, onPin, t }: {
  name: string;
  pinned: boolean;
  onPin?: PinAction;
  t: (zh: string, en: string) => string;
}) {
  if (!onPin) return null;
  const label = t("置顶策略组", "Pin group");
  return (
    <Button type="button" variant="ghost" size="icon-lg" className="group-pin"
      aria-label={label + " " + name} aria-pressed={pinned}
      title={pinned ? t("取消置顶", "Unpin group") : label}
      onClick={event => onPin(name, event)}>
      <Pin aria-hidden />
    </Button>
  );
}
