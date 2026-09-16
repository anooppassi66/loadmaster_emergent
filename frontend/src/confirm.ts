import { Alert, Platform } from "react-native";

/**
 * Cross-platform destructive confirmation.
 *
 * Why not `Alert.alert` directly?  React Native for Web renders
 * `Alert.alert` as a bare `window.alert(title + msg)` — it ignores the
 * `buttons` array entirely, so `onPress` callbacks NEVER fire on web.
 * Every destructive action (remove trusted device, purge deleted data,
 * revoke supervisor, etc.) silently no-ops when tapped from a browser.
 *
 * This helper picks the right primitive per-platform:
 *   Web    → `window.confirm(title + "\n\n" + message)` (sync)
 *   Native → `Alert.alert(...)` with proper Cancel + Destructive buttons
 *
 * Callers pass `onConfirm` (fired only on user acceptance). Cancel is a
 * no-op so callers don't have to wire an explicit onCancel.
 */
export function confirmDestructive(
  title: string,
  message: string,
  onConfirm: () => void | Promise<void>,
  opts?: { confirmLabel?: string; cancelLabel?: string },
): void {
  const confirmLabel = opts?.confirmLabel ?? "Remove";
  const cancelLabel = opts?.cancelLabel ?? "Cancel";
  if (Platform.OS === "web") {
    const text = `${title}\n\n${message}`;
    // eslint-disable-next-line no-alert
    if (typeof window !== "undefined" && window.confirm(text)) {
      try {
        void onConfirm();
      } catch {
        /* callers own error handling */
      }
    }
    return;
  }
  Alert.alert(title, message, [
    { text: cancelLabel, style: "cancel" },
    {
      text: confirmLabel,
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
