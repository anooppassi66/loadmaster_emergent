import { useEffect, useSyncExternalStore } from "react";

/**
 * Centralized loading manager for the app-wide Loading Popup.
 * Every running process holds its own token, so one process finishing
 * never hides the popup of another still-running one.
 */
type Entry = { id: number; message: string; screen: boolean };
let entries: Entry[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startLoading(message = "Please wait...", screen = false): () => void {
  const id = ++seq;
  entries = [...entries, { id, message, screen }];
  emit();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    entries = entries.filter((e) => e.id !== id);
    emit();
  };
}

/** Run an async action with the popup shown; always resets (finally). */
export async function withLoading<T>(message: string, fn: () => Promise<T>): Promise<T> {
  const stop = startLoading(message, true);
  try {
    return await fn();
  } finally {
    stop();
  }
}

/** Show the popup while `active` is true (wire to an existing busy flag). */
export function useLoadingPopup(active: boolean | null | undefined | string, message = "Please wait...") {
  useEffect(() => {
    if (!active) return;
    return startLoading(message, true);
  }, [active, message]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => entries;

/** Screen-level message wins: it registers before the generic API one. */
export function useActiveLoading(): Entry | null {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  // Screen-specific messages beat the generic API ones; oldest first.
  return list.find((e) => e.screen) || list[0] || null;
}
