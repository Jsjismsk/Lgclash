// Strands reads the unmodified colors in order, from the top edge to the base.
export const defaultColors = [
  "#d95b56", "#ba5046", "#ffa24c", "#ffe0b3", "#93f1ff", "#3569fa", "#193d9b",
];

export const isHex = (value: unknown): value is string =>
  typeof value === "string" && /^#[a-f\d]{6}$/i.test(value);

export function readColors(colors: unknown, legacyAccent?: unknown): string[] {
  if (Array.isArray(colors)) {
    const valid = colors.filter(isHex).slice(0, defaultColors.length);
    if (valid.length) return valid.map(color => color.toLowerCase());
  }
  if (isHex(legacyAccent) && legacyAccent.toLowerCase() !== "#3356ae") {
    return [legacyAccent.toLowerCase(), ...defaultColors.slice(1)];
  }
  return defaultColors;
}

export const roleKeys = ["secondary","upload","light","cool","download","deep"] as const;
export type ColorRole = typeof roleKeys[number];
export type RoleColors = Record<ColorRole,string>;

// Older versions sampled every UI color from the primary gradient. Do that
// once on migration. Future gradient edits leave each role unchanged.
export function readRoles(value: unknown, colors: readonly string[]): RoleColors {
  const record = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const palette = colors.length ? colors : defaultColors;
  return Object.fromEntries(roleKeys.map((role, index) => {
    const saved = record[role];
    const legacy = palette[Math.round((index + 1) * (palette.length - 1) / roleKeys.length)];
    return [role, isHex(saved) ? saved.toLowerCase() : legacy.toLowerCase()];
  })) as RoleColors;
}

export function paletteRoles(colors: string[], roles: RoleColors) {
  return [colors[0], ...roleKeys.map(key => roles[key])];
}

// Preserve the user's hue while keeping small labels readable on tinted glass.
export function readableColor(hex: string, dark: boolean) {
  const rgb = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  for (let step = 0; step <= 20; step++) {
    const adjusted = rgb.map(n => Math.round(n + ((dark ? 255 : 0) - n) * step / 20));
    const [r, g, b] = adjusted.map(n => n <= 10 ? n / 3294.6 : ((n / 255 + 0.055) / 1.055) ** 2.4);
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    if (dark ? y >= 0.48 : y <= 0.12) {
      return "#" + adjusted.map(n => n.toString(16).padStart(2, "0")).join("");
    }
  }
  return hex;
}
