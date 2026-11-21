import { colors, spacing } from "./theme";

/** One bottom-action-bar standard for every screen:
 *  16px sides, 12px top, 12px + safe-area bottom, 44px buttons, 12px corners, 12px gap. */
export const FOOTER_BTN_HEIGHT = 44;
export const FOOTER_BTN_RADIUS = 12;
export const FOOTER_GAP = spacing.md;

export const footerBar = {
  paddingHorizontal: spacing.lg,
  paddingTop: spacing.md,
  backgroundColor: colors.surface,
  borderTopWidth: 1,
  borderTopColor: colors.border,
} as const;

export const footerPadBottom = (inset: number) => inset + spacing.md;
