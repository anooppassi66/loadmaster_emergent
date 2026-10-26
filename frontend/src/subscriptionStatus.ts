import { useSyncExternalStore } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiGetMe } from "./api";
import type { User } from "./types";

/** Why the signed-in user may not use business features right now. */
export type BlockReason = "SUBSCRIPTION_EXPIRED" | "TENANT_SUBSCRIPTION_EXPIRED" | null;

type State = { blocked: BlockReason; expiresAt: string | null; planName: string | null };
const KEY = "gsm:sub_status";
let state: State = { blocked: null, expiresAt: null, planName: null };
const listeners = new Set<() => void>();

const emit = (next: Partial<State>) => {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, JSON.stringify(state)).catch(() => {});
};

export function useSubscriptionStatus(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function markBlocked(reason: BlockReason) {
  if (state.blocked !== reason) emit({ blocked: reason });
}

/** Local check (works offline): admin whose saved expiry has passed. */
export function localExpired(u: User | null, expiresAt?: string | null): boolean {
  if (!u || u.role !== "admin" || u.subscriptionAutoDisable === false) return false;
  const exp = expiresAt ?? u.subscriptionExpiresAt;
  return !!exp && new Date(exp).getTime() <= Date.now();
}

/** Restore last known status (offline start) then ask the server. */
export async function refreshSubscriptionStatus(u: User | null): Promise<void> {
  if (!u || u.role === "super_admin") {
    if (state.blocked) emit({ blocked: null });
    return;
  }
  try {
    const me = await apiGetMe();
    emit({
      blocked: (me?.subscriptionBlocked as BlockReason) || null,
      expiresAt: me?.subscriptionExpiresAt || null,
      planName: me?.subscriptionPlanName || null,
    });
  } catch {
    // Offline — keep the last server answer, plus the local expiry check.
    try {
      const raw = await AsyncStorage.getItem(KEY);
      if (raw) state = { ...state, ...JSON.parse(raw) };
    } catch {
      /* best-effort */
    }
    if (localExpired(u, state.expiresAt)) markBlocked("SUBSCRIPTION_EXPIRED");
    else listeners.forEach((l) => l());
  }
}

export async function clearSubscriptionStatus() {
  state = { blocked: null, expiresAt: null, planName: null };
  listeners.forEach((l) => l());
  await AsyncStorage.removeItem(KEY).catch(() => {});
}
