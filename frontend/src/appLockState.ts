import { useSyncExternalStore } from "react";

/**
 * Global "App Lock is showing" flag. AppLockGate writes it; every Modal
 * (AppModal) and the root toast/alert outlet read it and hide while the
 * PIN screen is up, so no sheet, popup or data can sit above the lock.
 */
let locked = false;
const listeners = new Set<() => void>();

export function setAppLocked(v: boolean) {
  if (v === locked) return;
  locked = v;
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const get = () => locked;

export function useAppLocked(): boolean {
  return useSyncExternalStore(subscribe, get, get);
}
