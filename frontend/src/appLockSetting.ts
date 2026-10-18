import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * App Lock is an on-device security feature — it re-prompts for the
 * PIN whenever the app is cold-started (or resumed on Android).
 * Users who want the extra step can enable it from their Profile
 * screen. The preference is stored PER-USER so a shared device
 * doesn't leak one account's choice to another.
 *
 * Default: DISABLED (client request, Oct 2026). A fresh install must
 * open straight to the dashboard after login; the PIN gate activates
 * only when the user explicitly flips the toggle ON, and that choice
 * then persists across restarts.
 */
const KEY = "gsm:app_lock_enabled_users";
// Legacy key (pre-Oct-2026) stored users who had DISABLED the lock
// under the old "default ON" semantics. Under the new default-OFF rule
// those users are simply covered by the default, so the legacy key is
// migrated away (deleted) on first read — nothing is resurrected.
const LEGACY_KEY = "gsm:app_lock_disabled_users";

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

let _legacyMigrated = false;

async function _readSet(): Promise<Set<string>> {
  try {
    if (!_legacyMigrated) {
      _legacyMigrated = true;
      // One-time cleanup of the old disabled-users key. Users recorded
      // there wanted the lock OFF — which is now the default, so no
      // entries need copying into the new enabled-set.
      AsyncStorage.removeItem(LEGACY_KEY).catch(() => {});
    }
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
  if (!userId) return false;
  const s = await _readSet();
  // Default: DISABLED. Enabled only if the user explicitly opted in.
  return s.has(userId);
}

export async function setAppLockEnabled(
  userId: string,
  enabled: boolean,
): Promise<void> {
  if (!userId) return;
  const s = await _readSet();
  if (enabled) {
    s.add(userId);
  } else {
    s.delete(userId);
  }
  await _writeSet(s);
  // Notify the AppLockGate synchronously so the current session
  // becomes locked/unlocked without waiting for a reload.
  _emit(userId, enabled);
}
