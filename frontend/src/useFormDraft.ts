/**
 * useFormDraft — preserves in-progress form data across App Lock and
 * browser-tab backgrounding (client request, Oct 2026).
 *
 * Problem: when the user backgrounds the app (e.g. switches to another
 * app to copy text) and App Lock engages, the page may lose its
 * in-memory inputs — the form came back empty.
 *
 * Scope rule (client request, Oct 2026): drafts survive BACKGROUNDING
 * only. A FRESH app launch (app fully closed and reopened) wipes every
 * draft so all forms open empty — see `bootWipe` below.
 *
 * How it works:
 *  - On mount (or when `key` changes) it reads a previously saved draft
 *    from AsyncStorage and hands it to `restore` if it's still fresh.
 *  - Every change to `value` is persisted (400ms debounce), and an
 *    immediate write happens the moment the app backgrounds — exactly
 *    the App-Lock point. On web, `visibilitychange → hidden` is used.
 *  - `clear()` MUST be called after a successful save so the draft does
 *    not resurrect into the next fresh form.
 *
 * Drafts older than maxAgeMs (default 24h) are ignored and wiped.
 * Keep `value` small and plain — never photos / data URIs.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef } from "react";
import { AppState, Platform } from "react-native";

const PREFIX = "gsm:formDraft:";

/**
 * Cold-start wipe (client request, Oct 2026): a FRESH app launch must
 * open every form empty — stale drafts from a previous session must
 * never auto-load. But backgrounding (App Lock) must keep the draft.
 *
 * The discriminator is JS-session lifetime: this module body evaluates
 * exactly once per app process. A cold start re-evaluates it → the wipe
 * runs. Background → foreground never re-evaluates modules → no wipe,
 * so the App-Lock draft survives. Every restore awaits `bootWipe`, so
 * even the first form to mount in a session can never resurrect a
 * stale draft.
 */
const bootWipe: Promise<void> = (async () => {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const draftKeys = keys.filter((k) => k.startsWith(PREFIX));
    if (draftKeys.length) await AsyncStorage.multiRemove(draftKeys);
  } catch {
    /* storage unavailable — ignore */
  }
})();

export function useFormDraft<T extends object>(
  key: string,
  value: T,
  restore: (draft: Partial<T>) => void,
  opts?: { maxAgeMs?: number; enabled?: boolean },
): { clear: () => void } {
  const enabled = opts?.enabled !== false;
  const maxAge = opts?.maxAgeMs ?? 24 * 60 * 60 * 1000;
  const storageKey = PREFIX + key;

  // Writes are allowed only AFTER the restore read finishes — otherwise
  // the form's initial empty state would clobber the stored draft.
  const restoredRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  // enabled → disabled mid-session (e.g. the new form was just saved and
  // became a saved document): drop its draft so it can't come back.
  const wasEnabledRef = useRef(enabled);
  useEffect(() => {
    if (wasEnabledRef.current && !enabled) AsyncStorage.removeItem(storageKey).catch(() => {});
    wasEnabledRef.current = enabled;
  }, [enabled, storageKey]);

  // Restore once per key.
  useEffect(() => {
    if (!enabled) {
      restoredRef.current = true;
      return;
    }
    restoredRef.current = false;
    let cancelled = false;
    (async () => {
      try {
        // Wait out the cold-start wipe so a fresh launch can never
        // restore a draft that is about to be deleted.
        await bootWipe;
        const raw = await AsyncStorage.getItem(storageKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          const fresh =
            parsed &&
            typeof parsed === "object" &&
            Date.now() - (parsed.at || 0) < maxAge;
          if (fresh && parsed.value && typeof parsed.value === "object") {
            if (!cancelled) restoreRef.current(parsed.value);
          } else {
            AsyncStorage.removeItem(storageKey).catch(() => {});
          }
        }
      } catch {
        /* corrupt draft — ignore */
      }
      restoredRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, [storageKey, enabled, maxAge]);

  // Debounced persist on every change.
  const json = JSON.stringify(value);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      if (!restoredRef.current) return;
      AsyncStorage.setItem(
        storageKey,
        JSON.stringify({ at: Date.now(), value: valueRef.current }),
      ).catch(() => {});
    }, 400);
    return () => clearTimeout(t);
  }, [json, enabled, storageKey]);

  // Immediate persist at the exact App-Lock moment (backgrounding).
  useEffect(() => {
    if (!enabled) return;
    const persistNow = () => {
      if (!restoredRef.current) return;
      AsyncStorage.setItem(
        storageKey,
        JSON.stringify({ at: Date.now(), value: valueRef.current }),
      ).catch(() => {});
    };
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "background" || st === "inactive") persistNow();
    });
    let cleanupVis: (() => void) | undefined;
    if (Platform.OS === "web" && typeof document !== "undefined") {
      const onVis = () => {
        if (document.visibilityState === "hidden") persistNow();
      };
      document.addEventListener("visibilitychange", onVis);
      cleanupVis = () => document.removeEventListener("visibilitychange", onVis);
    }
    return () => {
      sub.remove();
      cleanupVis?.();
    };
  }, [enabled, storageKey]);

  const clearRef = useRef<() => void>(() => {});
  clearRef.current = () => {
    // Disabled forms (e.g. Customer-page invoice) must not wipe another flow's draft.
    if (!enabled) return;
    AsyncStorage.removeItem(storageKey).catch(() => {});
  };
  return { clear: clearRef.current };
}
