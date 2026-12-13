export const defaultGlassTransparency = 40;

export const isGlassTransparency = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
