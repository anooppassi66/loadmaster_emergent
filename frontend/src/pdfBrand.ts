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

/** Which parts of the brand to render. Logo-only without a logo falls
 *  back to the name so the header is never empty. */
export function pdfBrandParts(hasLogo: boolean): { showLogo: boolean; showName: boolean } {
  const showLogo = hasLogo && mode !== "name";
  const showName = mode !== "logo" || !showLogo;
  return { showLogo, showName };
}
