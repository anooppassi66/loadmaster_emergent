import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// Server session token from /signin. Native: Keychain / Keystore via
// SecureStore. Web preview: AsyncStorage (SecureStore isn't available).
const KEY = "gsm_session_token";

export async function getSessionToken(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return await AsyncStorage.getItem(KEY);
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}

export async function setSessionToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (token) await AsyncStorage.setItem(KEY, token);
      else await AsyncStorage.removeItem(KEY);
      return;
    }
    if (token) await SecureStore.setItemAsync(KEY, token);
    else await SecureStore.deleteItemAsync(KEY);
  } catch {
    /* storage unavailable — session stays in memory only */
  }
}

// Rotating per-device refresh credential (from online sign-in). Lets the
// app silently get a new session after an offline sign-in — no PIN stored.
const REFRESH_KEY = "gsm_device_refresh";
export async function getRefreshToken(): Promise<string | null> {
  try {
    if (Platform.OS === "web") return await AsyncStorage.getItem(REFRESH_KEY);
    return await SecureStore.getItemAsync(REFRESH_KEY);
  } catch {
    return null;
  }
}
export async function setRefreshToken(token: string | null): Promise<void> {
  try {
    if (Platform.OS === "web") {
      if (token) await AsyncStorage.setItem(REFRESH_KEY, token);
      else await AsyncStorage.removeItem(REFRESH_KEY);
      return;
    }
    if (token) await SecureStore.setItemAsync(REFRESH_KEY, token);
    else await SecureStore.deleteItemAsync(REFRESH_KEY);
  } catch {
    /* noop */
  }
}
