import type { ComponentType, CSSProperties, ReactNode } from "react";

export interface StrandsProps {
  colors?: string[];
  count?: 1 | 2 | 3;
  speed?: number;
  amplitude?: number;
  waviness?: number;
  energy?: number;
  thickness?: number;
  spread?: number;
  glow?: number;
  taper?: number;
  intensity?: number;
  saturation?: number;
  hueShift?: number;
  scale?: number;
  glass?: boolean;
  glassSize?: number;
  refraction?: number;
  rim?: number;
  dispersion?: number;
  listening?: boolean;
  level?: number;
  interactive?: boolean;
  clickPulse?: boolean;
  intro?: boolean;
  lightMode?: boolean;
  opacity?: number;
  maxDevicePixelRatio?: number;
  captureInGlass?: boolean;
  fallback?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

declare const Strands: ComponentType<StrandsProps>;
export default Strands;
