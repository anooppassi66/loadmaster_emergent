import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";

/** Fingerprint / Face unlock for App Lock. Per-user opt-in stored on the
 *  device; the PIN keypad always stays available as the fallback. */
const KEY = "gsm:biometric_users";

async function readSet(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export async function isBiometricEnabled(userId: string): Promise<boolean> {
  if (!userId) return false;
  return (await readSet()).has(userId);
}

export async function setBiometricEnabled(userId: string, on: boolean): Promise<void> {
  const s = await readSet();
  if (on) s.add(userId);
  else s.delete(userId);
  await AsyncStorage.setItem(KEY, JSON.stringify(Array.from(s))).catch(() => {});
}

/** "Fingerprint" / "Face ID" label when the phone has a sensor with an
 *  enrolled finger/face; null otherwise (web, no sensor, not set up). */
export async function biometricLabel(): Promise<string | null> {
  if (Platform.OS === "web") return null;
  try {
    const [hw, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    if (!hw || !enrolled) return null;
    const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
    if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return "Fingerprint";
    if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION))
      return Platform.OS === "ios" ? "Face ID" : "Face Unlock";
    return "Fingerprint";
  } catch {
    return null;
  }
}

/** Shows the system fingerprint / face prompt. True only on success. */
export async function authenticateBiometric(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage: "Unlock LoadMaster",
      cancelLabel: "Use PIN",
      disableDeviceFallback: true,
    });
    return r.success;
  } catch {
    return false;
  }
}
