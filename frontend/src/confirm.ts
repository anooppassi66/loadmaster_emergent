import { appAlert } from "./ActionPopup";

/**
 * Cross-platform destructive confirmation, rendered with the common
 * LoadMaster ActionPopup (works identically on web, Expo Go and APK).
 * `onConfirm` fires only on user acceptance; Cancel is a no-op.
 */
export function confirmDestructive(
  title: string,
  message: string,
  onConfirm: () => void | Promise<void>,
  opts?: { confirmLabel?: string; cancelLabel?: string },
): void {
  appAlert(title, message, [
    { text: opts?.cancelLabel ?? "Cancel", style: "cancel" },
    {
      text: opts?.confirmLabel ?? "Remove",
      style: "destructive",
      onPress: () => {
        try {
          void onConfirm();
        } catch {
          /* callers own error handling */
        }
      },
    },
  ]);
}
