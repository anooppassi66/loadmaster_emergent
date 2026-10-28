import { useEffect, useSyncExternalStore } from "react";

/**
 * Centralized loading manager for the app-wide Loading Popup.
 * Every running process holds its own token, so one process finishing
 * never hides the popup of another still-running one.
 */
type Entry = { id: number; message: string };
let entries: Entry[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function startLoading(message = "Please wait..."): () => void {
  const id = ++seq;
  entries = [...entries, { id, message }];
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
  const stop = startLoading(message);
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
    return startLoading(message);
  }, [active, message]);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => entries;

/** Latest running process (or null) — consumed by the overlay. */
export function useActiveLoading(): Entry | null {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  return list.length ? list[list.length - 1] : null;
}
