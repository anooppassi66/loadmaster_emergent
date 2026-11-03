/** What the PDF header shows — set from Business Settings (My Profile). */
import AsyncStorage from "@react-native-async-storage/async-storage";

export type PdfBrandMode = "logo" | "name" | "both";

const KEY = "gsm:pdfBrandMode";
let mode: PdfBrandMode = "name"; // default: Business Name Only
// Remember the last choice so offline PDFs keep the same header.
AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === "logo" || v === "both" || v === "name") mode = v;
  })
  .catch(() => {});

export function setPdfBrandMode(m?: string | null) {
  mode = m === "logo" || m === "both" ? m : "name";
  AsyncStorage.setItem(KEY, mode).catch(() => {});
}

// ---- Logo size & position (My Profile → PDF Logo & Header) ----
export type PdfLogoAlign = "left" | "center" | "right";
export const LOGO_SIZE_DEFAULT = 120; // px width on the A4 PDF (≈32mm, the old fixed size)
export const LOGO_SIZE_MIN = 60;
export const LOGO_SIZE_MAX = 220;
const LKEY = "gsm:pdfLogoLayout";
let logoSize = LOGO_SIZE_DEFAULT;
let logoAlign: PdfLogoAlign = "left";
AsyncStorage.getItem(LKEY)
  .then((v) => {
    if (!v) return;
    const o = JSON.parse(v);
    setPdfLogoLayout(o.size, o.align, false);
  })
  .catch(() => {});

const clampSize = (n: unknown) => {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? Math.round(Math.min(LOGO_SIZE_MAX, Math.max(LOGO_SIZE_MIN, v))) : LOGO_SIZE_DEFAULT;
};
export const normAlign = (a: unknown): PdfLogoAlign => (a === "center" || a === "right" ? a : "left");

export function setPdfLogoLayout(size?: unknown, align?: unknown, persist = true) {
  logoSize = clampSize(size);
  logoAlign = normAlign(align);
  if (persist) AsyncStorage.setItem(LKEY, JSON.stringify({ size: logoSize, align: logoAlign })).catch(() => {});
}

export function pdfLogoLayout(): { size: number; align: PdfLogoAlign } {
  return { size: logoSize, align: logoAlign };
}

/** Build HTML with UNSAVED header settings (live preview) — the saved
 *  values are restored right after `build` runs (synchronously). */
export function withPdfBrandPreview<T>(o: { mode: PdfBrandMode; size: number; align: PdfLogoAlign }, build: () => T): T {
  const prev = { mode, logoSize, logoAlign };
  mode = o.mode;
  logoSize = clampSize(o.size);
  logoAlign = normAlign(o.align);
  try {
    return build();
  } finally {
    mode = prev.mode;
    logoSize = prev.logoSize;
    logoAlign = prev.logoAlign;
  }
}

/** Inline style for the PDF logo <img>: width = chosen size, height capped
 *  at 75% of it; object-fit keeps the aspect ratio (never stretched). */
export function pdfLogoImgStyle(size = logoSize, align: PdfLogoAlign = logoAlign): string {
  const margin = align === "center" ? "0 auto" : align === "right" ? "0 0 0 auto" : "0";
  return `display:block;width:${size}px;max-width:100%;height:auto;max-height:${Math.round(size * 0.75)}px;object-fit:contain;object-position:${align} center;margin:${margin};`;
}

/** Which parts of the brand to render. Logo-only without a logo falls
 *  back to the name so the header is never empty. */
export function pdfBrandParts(hasLogo: boolean): { showLogo: boolean; showName: boolean } {
  const showLogo = hasLogo && mode !== "name";
  const showName = mode !== "logo" || !showLogo;
  return { showLogo, showName };
}
