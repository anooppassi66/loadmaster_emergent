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
  // Brand system (Dec 2026): Navy = primary (30%), Tipper Yellow =
  // accent only (≤10%), no separate bright blue. brandPrimary/Tertiary
  // are now navy + navy tints so every link/chip/button reads as brand.
  brandPrimary: "#1A365D",
  onBrandPrimary: "#FFFFFF",
  brandSecondary: "#DCE5F0",
  onBrandSecondary: "#1A365D",
  brandTertiary: "#EEF2F8",
  /** Tipper Yellow — accent only (logo, active-tab bar, FAB, art). Text
   *  on it is always navy (`onAccent`), never white. */
  accent: "#F5B700",
  accentTint: "#FFF6D6",
  onAccent: "#1A365D",
  /** Light navy wash behind navy icons (Quick Create) + its pressed shade. */
  brandNavyTint: "#EAF0F7",
  brandNavyTintPressed: "#D3DEEB",
  /** Softer brand navy for the Home header + hero block. */
  brandHero: "#1F3D66",
  /** Cool, very light page background for Home (soft-card style). */
  surfaceHome: "#F3F5F9",
  onBrandTertiary: "#1A365D",
  success: "#16A34A",
  successBg: "#DCFCE7",
  onSuccess: "#FFFFFF",
  /** Readable text on successBg / warningBg chips. */
  successStrong: "#15803D",
  // Warning is orange-amber so it never looks like brand yellow.
  warning: "#D97706",
  warningBg: "#FEF3C7",
  warningStrong: "#B45309",
  onWarning: "#FFFFFF",
  error: "#DC2626",
  errorBg: "#FEE2E2",
  /** Very light red wash — long debit columns (statement YOU GAVE). */
  errorTint: "#FFF6F6",
  onError: "#FFFFFF",
  // `danger` is an alias for `error` — some screens historically use
  // `colors.danger` for red/destructive UI (Clear day, delete confirm,
  // negative amounts). Keeping the alias avoids `undefined` fallbacks.
  danger: "#DC2626",
  dangerBg: "#FEE2E2",
  info: "#0EA5E9",
  onInfo: "#FFFFFF",
  border: "#E2E8F0",
  // Input borders are one step darker than card borders so fields stay
  // visible outdoors in sunlight (design review, Oct 2026).
  inputBorder: "#CBD5E1",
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

/**
 * Single app-wide font family — Inter. Four weights are bundled via
 * expo-font and applied automatically by src/AppText.tsx based on each
 * style's fontWeight (400/500/600/700+). Never set fontFamily directly.
 */
export const font = {
  regular: "Inter-Regular",
  medium: "Inter-Medium",
  semibold: "Inter-SemiBold",
  bold: "Inter-Bold",
} as const;

/**
 * The fixed type scale — the only sizes to use anywhere in the app.
 * (Accounting-app compact scale: page title 18, hero amount 26,
 * body 13, meta 11.)
 */
export const type = {
  appName: { fontSize: 17, fontWeight: "600" as const },
  // Header standard: main tab page 22/800, inner page 18/800, sheet 17/800,
  // section header 12/700 CAPS muted, sub-text 12/500. No weight 900.
  mainTitle: { fontSize: 22, fontWeight: "800" as const },
  pageTitle: { fontSize: 18, fontWeight: "800" as const },
  sheetTitle: { fontSize: 17, fontWeight: "800" as const },
  sectionHead: { fontSize: 12, fontWeight: "700" as const, letterSpacing: 0.6 },
  sub: { fontSize: 12, fontWeight: "500" as const },
  cardTitle: { fontSize: 15, fontWeight: "600" as const },
  heroAmount: { fontSize: 26, fontWeight: "700" as const },
  statAmount: { fontSize: 16, fontWeight: "700" as const },
  body: { fontSize: 13, fontWeight: "400" as const },
  meta: { fontSize: 11, fontWeight: "400" as const },
  button: { fontSize: 14, fontWeight: "600" as const },
  input: { fontSize: 16, fontWeight: "500" as const },
  tabLabel: { fontSize: 11, fontWeight: "500" as const },
  fieldLabel: { fontSize: 13, fontWeight: "500" as const },
} as const;

// Monospace stack for tabular numerics — DEPRECATED: kept as an alias of
// the app font so legacy `fontFamily: monoFont` styles resolve to Inter
// (AppText re-maps the actual weight). Inter's figures are tabular by
// default, so amounts still align column-perfect without a second family.
export const monoFont = "Inter";

// Digital / dot-matrix style stack — DEPRECATED for the same reason:
// Bill form fields now use Inter like the rest of the app. The printed
// PDF bills still embed their own dot-matrix fonts (offline base64), so
// the paper output is unaffected.
export const digitalFont = "Inter";

export function useTheme() {
  return { colors, spacing, radius, fontSize };
}

/** One input standard for every screen (Add Trip style). */
/** App standard LIST card (repeating rows: customers, trips, bills…):
 *  flat, white, 1px border, radius 14, padding 12, 8px gap between cards. */
/* ---- App card system (Dec 2026) — Home soft-card is the base ----
 * 1. listCard  — tappable list / summary cards: white, 16 radius, no
 *                border, very soft shadow (same as Home).
 * 2. formCard  — sections that hold inputs: white, 16 radius, 1px light
 *                border, no shadow (shadows look heavy around fields).
 * 3. Plain     — detail rows inside one card: use `colors.divider` lines,
 *                never a card inside a card.
 * Radius scale: 16 cards/sheets · 12 inputs/buttons · 999 pills.
 * Heavy shadows only on floating buttons and bottom sheets.        */
export const listCard = {
  backgroundColor: colors.surface,
  borderWidth: 0,
  borderRadius: 16,
  padding: 14,
  marginBottom: 10,
  shadowColor: "#0F172A",
  shadowOpacity: 0.05,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 3 },
  elevation: 1,
} as const;

export const formCard = {
  backgroundColor: colors.surface,
  borderWidth: 1,
  borderColor: colors.border,
  borderRadius: 16,
  padding: 16,
} as const;

export const input = {
  height: 48,
  radius: 14,
  borderWidth: 1,
  borderColor: colors.border,
} as const;

/** One label standard for every input on every screen. */
export const fieldLabelStyle = {
  fontSize: 13,
  fontWeight: "600",
  color: colors.onSurface,
  marginBottom: 6,
  letterSpacing: 0,
} as const;

/** Borderless white card with a very soft shadow (Home soft-card style). */
export const softCard = {
  borderWidth: 0,
  shadowColor: "#0F172A",
  shadowOpacity: 0.05,
  shadowRadius: 14,
  shadowOffset: { width: 0, height: 3 },
  elevation: 1,
} as const;
