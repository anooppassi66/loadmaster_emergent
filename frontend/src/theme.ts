export const colors = {
  surface: "#FFFFFF",
  onSurface: "#0F172A",
  surfaceSecondary: "#F8FAFC",
  onSurfaceSecondary: "#334155",
  surfaceTertiary: "#F1F5F9",
  onSurfaceTertiary: "#475569",
  surfaceInverse: "#0F172A",
  onSurfaceInverse: "#FFFFFF",
  brand: "#1A365D",
  onBrand: "#FFFFFF",
  brandPrimary: "#2563EB",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#DBEAFE",
  onBrandSecondary: "#1E3A8A",
  brandTertiary: "#EFF6FF",
  onBrandTertiary: "#1D4ED8",
  success: "#16A34A",
  successBg: "#DCFCE7",
  onSuccess: "#FFFFFF",
  warning: "#EAB308",
  onWarning: "#FFFFFF",
  error: "#DC2626",
  errorBg: "#FEE2E2",
  onError: "#FFFFFF",
  // `danger` is an alias for `error` — some screens historically use
  // `colors.danger` for red/destructive UI (Clear day, delete confirm,
  // negative amounts). Keeping the alias avoids `undefined` fallbacks.
  danger: "#DC2626",
  dangerBg: "#FEE2E2",
  info: "#0EA5E9",
  onInfo: "#FFFFFF",
  border: "#E2E8F0",
  borderStrong: "#94A3B8",
  divider: "#F1F5F9",
  muted: "#64748B",
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  "2xl": 32,
  "3xl": 48,
} as const;

export const radius = {
  sm: 6,
  md: 12,
  lg: 20,
  pill: 999,
} as const;

export const fontSize = {
  sm: 12,
  base: 14,
  lg: 16,
  xl: 20,
  "2xl": 24,
  "3xl": 30,
} as const;

// Monospace stack for tabular numerics
export const monoFont =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

// Digital / dot-matrix style stack used on the Bill 1 and Bill 2 number
// and date fields. SpaceMono is loaded via `expo-font` in _layout.tsx
// with the family name "SpaceMono"; the rest are fallbacks in case the
// font hasn't loaded yet on the very first paint.
export const digitalFont =
  "SpaceMono, ui-monospace, 'Courier New', monospace";

export function useTheme() {
  return { colors, spacing, radius, fontSize };
}
