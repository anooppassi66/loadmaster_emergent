import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";

/**
 * Stable per-device identifier used by the Super Admin 2FA flow.
 * Persisted in AsyncStorage so:
 *   - Signing out + back in from the same install re-uses the same id
 *     (the device stays "trusted" without a fresh email code).
 *   - Reinstalling / clearing app data resets the id (the device is
 *     rightfully treated as new, forcing another 2FA challenge).
 *
 * NOT a hardware id — we intentionally use a random UUID so we don't
 * depend on native permissions or platform-specific APIs.
 */
const K_DEVICE_ID = "gsm:device_id";

function _uuid(): string {
  // RFC 4122 v4-ish — good enough for a device-scoped identifier. We
  // avoid `crypto.randomUUID` because it isn't guaranteed on every
  // React Native runtime.
  const s = () =>
    Math.floor((1 + Math.random()) * 0x10000)
      .toString(16)
      .slice(1);
  return `${s()}${s()}-${s()}-4${s().slice(1)}-${s()}-${s()}${s()}${s()}`;
}

let _cached: string | null = null;

export async function getDeviceId(): Promise<string> {
  if (_cached) return _cached;
  const existing = await AsyncStorage.getItem(K_DEVICE_ID);
  if (existing) {
    _cached = existing;
    return existing;
  }
  const fresh = _uuid();
  await AsyncStorage.setItem(K_DEVICE_ID, fresh);
  _cached = fresh;
  return fresh;
}

/**
 * Derive a friendly, human-readable label for the current device — used
 * both when a Super Admin verifies 2FA on a new device and when the
 * Profile screen back-fills labels for legacy trusted entries.
 *
 *   Web:    "Windows · Chrome" / "Mac · Safari" / "Android · Chrome" …
 *   Native: "iOS 17.2" / "Android 34" …
 *
 * Returns "Unknown device" as a safe fallback so the label field is
 * always populated.
 */
export function getDeviceLabel(): string {
  try {
    if (Platform.OS === "web" && typeof navigator !== "undefined") {
      const ua = navigator.userAgent || "";
      const os =
        /Windows/i.test(ua) ? "Windows"
        : /Mac OS X|Macintosh/i.test(ua) ? "Mac"
        : /Android/i.test(ua) ? "Android"
        : /iPhone|iPad|iPod/i.test(ua) ? "iOS"
        : /Linux/i.test(ua) ? "Linux"
        : "Web";
      const browser =
        /Edg\//i.test(ua) ? "Edge"
        : /Chrome\//i.test(ua) ? "Chrome"
        : /Safari\//i.test(ua) ? "Safari"
        : /Firefox\//i.test(ua) ? "Firefox"
        : "Browser";
      return `${os} · ${browser}`;
    }
    const platformName =
      Platform.OS === "ios" ? "iOS"
      : Platform.OS === "android" ? "Android"
      : "Native";
    const version = Platform.Version ? ` ${Platform.Version}` : "";
    return `${platformName}${version}`.trim();
  } catch {
    return "Unknown device";
  }
}
