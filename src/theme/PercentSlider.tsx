import { Field, FieldLabel } from "@/components/ui/field";
import { Slider } from "@/components/ui/slider";

export function PercentSlider({ label, name, value, min, max = 100, step = 1, onChange }: {
  label: string; name: string; value: number; min: number; max?: number; step?: number;
  onChange: (next: number) => void;
}) {
  const id = name + "-label";
  return <Field className="theme-slider">
    <div className="theme-heading">
      <FieldLabel id={id}>{label}</FieldLabel>
      <output>{value}%</output>
    </div>
    <Slider name={name} aria-labelledby={id} aria-valuetext={value + "%"} value={[value]} min={min} max={max} step={step}
      onValueChange={([next]) => onChange(next)} />
  </Field>;
}
