import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * App Lock is an on-device security feature — it re-prompts for the
 * PIN whenever the app is cold-started (or resumed on Android).
 * Users who prefer to skip the extra step can disable it from their
 * Profile screen. The preference is stored PER-USER so a shared
 * device doesn't leak one account's choice to another.
 *
 * Default: enabled.
 */
const KEY = "gsm:app_lock_disabled_users";

async function _readSet(): Promise<Set<string>> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

async function _writeSet(s: Set<string>): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(Array.from(s)));
  } catch {
    /* best-effort */
  }
}

export async function isAppLockEnabled(userId: string): Promise<boolean> {
  if (!userId) return true;
  const s = await _readSet();
  // Default: enabled. Disabled only if explicitly opted-out.
  return !s.has(userId);
}

export async function setAppLockEnabled(
  userId: string,
  enabled: boolean,
): Promise<void> {
  if (!userId) return;
  const s = await _readSet();
  if (enabled) {
    s.delete(userId);
  } else {
    s.add(userId);
  }
  await _writeSet(s);
}
