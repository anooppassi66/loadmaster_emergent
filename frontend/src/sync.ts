import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef } from "react";
import {
  apiCreate,
  apiCreateUser,
  apiDelete,
  apiDeleteUser,
  apiSync,
  apiUpdate,
  apiUpdateUser,
} from "./api";

const LAST_SYNC = "gsm:last_sync_ts";

// Map local store keys → collection names used in backend
const ENTITY_KEYS: Record<string, string> = {
  customers: "gsm:customers",
  materials: "gsm:materials",
  vehicles: "gsm:vehicles",
  drivers: "gsm:drivers",
  trips: "gsm:trips",
  payments: "gsm:payments",
  expenses: "gsm:expenses",
  attendances: "gsm:attendances",
  users: "gsm:users",
};

async function writeCache(entity: string, rows: any[]) {
  const key = ENTITY_KEYS[entity];
  if (!key) return;
  await AsyncStorage.setItem(key, JSON.stringify(rows));
}
async function readCache(entity: string): Promise<any[]> {
  const key = ENTITY_KEYS[entity];
  if (!key) return [];
  const raw = await AsyncStorage.getItem(key);
  try {
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

/** Merges incoming rows into local cache by id. Called by pull-sync. */
async function mergeIntoCache(entity: string, incoming: any[]) {
  if (!incoming || incoming.length === 0) return 0;
  const current = await readCache(entity);
  const byId = new Map<string, any>(current.map((r: any) => [r.id, r]));
  let added = 0;
  for (const r of incoming) {
    if (!byId.has(r.id)) added++;
    byId.set(r.id, r);
  }
  await writeCache(entity, Array.from(byId.values()));
  return added;
}

export type SyncStats = {
  serverTime: string;
  totals: Record<string, number>;
  newTrips: any[];
};

/** Fetch delta since last sync and merge into local cache. */
export async function pullFromServer(): Promise<SyncStats> {
  const since = (await AsyncStorage.getItem(LAST_SYNC)) || undefined;
  const data = await apiSync(since);
  const totals: Record<string, number> = {};
  for (const key of [
    "users",
    "customers",
    "materials",
    "vehicles",
    "drivers",
    "trips",
    "payments",
    "expenses",
    "attendances",
  ]) {
    totals[key] = await mergeIntoCache(key, (data as any)[key]);
  }
  await AsyncStorage.setItem(LAST_SYNC, data.serverTime);
  const newTrips = (data.trips || []).filter((t: any) => totals.trips > 0);
  return { serverTime: data.serverTime, totals, newTrips };
}

/** Force a full re-pull (ignore last-sync timestamp). Useful on login. */
export async function fullResync() {
  await AsyncStorage.removeItem(LAST_SYNC);
  return pullFromServer();
}

/** Mirror an entity write to the backend. Fire-and-forget: never breaks local UX. */
export async function pushEntity(entity: string, obj: any) {
  try {
    if (entity === "users") {
      // decide create vs update by presence in server (best-effort)
      await apiCreateUser(obj);
      return;
    }
    await apiCreate(entity, obj);
  } catch (e) {
    // Swallow — device may be offline. Local cache still holds truth.
    // TODO: enqueue for retry in a future iteration.
    console.log("[sync] pushEntity failed", entity, (e as any)?.message);
  }
}

export async function pushUpdate(entity: string, id: string, patch: any) {
  try {
    if (entity === "users") {
      await apiUpdateUser(id, patch);
      return;
    }
    await apiUpdate(entity, id, patch);
  } catch (e) {
    console.log("[sync] pushUpdate failed", entity, (e as any)?.message);
  }
}

export async function pushDelete(entity: string, id: string) {
  try {
    if (entity === "users") {
      await apiDeleteUser(id);
      return;
    }
    await apiDelete(entity, id);
  } catch (e) {
    console.log("[sync] pushDelete failed", entity, (e as any)?.message);
  }
}

/** React hook: polls the server every intervalMs and calls onSync with new-item counts. */
export function usePoll(
  intervalMs: number,
  onSync?: (stats: SyncStats) => void,
) {
  const savedCb = useRef(onSync);
  useEffect(() => {
    savedCb.current = onSync;
  }, [onSync]);
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
      const stats = await pullFromServer();
      if (!cancelled && savedCb.current) savedCb.current(stats);
    } catch {
      // Silent — offline
    }
    };
    tick(); // initial
    const iv = setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(iv);
    };
  }, [intervalMs]);
}
