import { useReducedMotion } from "@/effects/backgrounds/scene";
import BlurText from "@/effects/library/shell/upstream/BlurText";
import CountUp from "@/effects/library/shell/upstream/CountUp";
import StatusMark, { type StatusMarkStatus } from "@/effects/library/text-micro/upstream/StatusMark";
import { type Language } from "@/i18n";
import { formatBytes } from "./common";
import "./business-effects.css";

export function MotionReadout({ value, label, suffix = "", decimals = 0 }: {
  value: number;
  label: string;
  suffix?: string;
  decimals?: number;
}) {
  const reduced = useReducedMotion();
  if (reduced || !Number.isFinite(value)) return label;

  return (
    <span className="apple-motion-readout">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true">
        <CountUp to={value} decimals={decimals} suffix={suffix} duration={0.46} trigger="load" mode="roll" />
      </span>
    </span>
  );
}

export function MotionBytes({ bytes, language }: { bytes: number; language: Language }) {
  const label = formatBytes(bytes, language);
  if (!Number.isFinite(bytes) || bytes < 0) return label;
  const power = bytes >= 1 ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 4) : 0;
  const unit = label.slice(label.lastIndexOf(" "));
  return <MotionReadout key={power} value={bytes / 1024 ** power} label={label} suffix={unit} decimals={power === 0 ? 0 : 1} />;
}

export function FocusHeading({ text }: { text: string }) {
  const reduced = useReducedMotion();
  if (reduced) return text;

  return (
    <>
      <span className="sr-only">{text}</span>
      <div aria-hidden="true">
        <BlurText className="apple-focus-heading" text={text} effect="focus" delay={40} blur={5} distance={0} stepDuration={0.22} trigger="load" />
      </div>
    </>
  );
}

export function BusinessStatusMark({ status }: { status: StatusMarkStatus }) {
  return (
    <span className="apple-business-status-mark" aria-hidden="true">
      <StatusMark status={status} size={14} spinDuration={900} drawDuration={180} strokeWidth={1.7}
        color="var(--primary)" doneColor="var(--success)" errorColor="var(--destructive)" fillOpacity={0} strike={false} />
    </span>
  );
}
