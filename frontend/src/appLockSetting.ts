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

/** Lightweight event bus so the AppLockGate can re-evaluate the
 *  preference the instant the Profile toggle flips — no reload needed. */
type ChangeListener = (userId: string, enabled: boolean) => void;
const _listeners = new Set<ChangeListener>();

export function subscribeAppLockChange(fn: ChangeListener): () => void {
  _listeners.add(fn);
  return () => {
    _listeners.delete(fn);
  };
}

function _emit(userId: string, enabled: boolean): void {
  _listeners.forEach((fn) => {
    try {
      fn(userId, enabled);
    } catch {
      /* subscriber errors must not break the writer */
    }
  });
}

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
  // Notify the AppLockGate synchronously so the current session
  // becomes locked/unlocked without waiting for a reload.
  _emit(userId, enabled);
}
