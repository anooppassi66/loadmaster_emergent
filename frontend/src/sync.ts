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
  quotes: "gsm:quotes",
  purchase_bills: "gsm:purchase_bills",
  supervisor_ledger: "gsm:supervisor_ledger",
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

/** Merges incoming rows into local cache by id. Called by pull-sync.
 *  When `isFullSync` is true, the `users` cache is REPLACED with the server
 *  list (drops orphaned local rows). Rows carrying `deleted: true` are
 *  removed from the local cache so soft-deletes propagate across devices.
 *  Returns the count of rows that were added OR meaningfully changed so
 *  the UI can refresh when an admin edits/approves a trip. */
async function mergeIntoCache(
  entity: string,
  incoming: any[],
  isFullSync = false,
) {
  if (!incoming || incoming.length === 0) {
    // On full sync, an empty users list means server has none — don't wipe
    // local cache silently (that would nuke a still-signing-in user).
    return 0;
  }
  // Split incoming into upserts and deletions.
  const deletedIds = new Set(
    incoming.filter((r) => r?.deleted === true).map((r) => r.id),
  );
  const alive = incoming.filter((r) => r?.deleted !== true);
  // Hard replace on full sync — this cleans up any stale local rows
  // that no longer exist on the server (e.g. deleted records that were
  // pruned before this device could pick up the tombstone).
  if (isFullSync) {
    await writeCache(entity, alive);
    return alive.length;
  }
  const current = await readCache(entity);
  const byId = new Map<string, any>(current.map((r: any) => [r.id, r]));
  let changed = 0;
  for (const r of alive) {
    const existing = byId.get(r.id);
    if (!existing) {
      changed++;
    } else {
      // Detect meaningful updates so live-polling clients refresh their UI
      // (e.g. an Admin approving a Supervisor's draft trip flips status,
      // amount, quantity, etc.).
      const prevStamp = existing.updatedAt || existing.createdAt || "";
      const nextStamp = r.updatedAt || r.createdAt || "";
      if (nextStamp && nextStamp !== prevStamp) changed++;
    }
    byId.set(r.id, r);
  }
  // Drop soft-deleted rows.
  for (const id of deletedIds) {
    if (byId.delete(id)) changed++;
  }
  let merged = Array.from(byId.values());
  // Reconciliation for users: drop any local user whose phoneNorm collides
  // with another user whose id was returned by the server (server wins).
  if (entity === "users") {
    const norm = (p: string) => (p || "").replace(/\D/g, "").slice(-10);
    const serverIds = new Set(incoming.map((r) => r.id));
    const seenPhones = new Map<string, string>(); // phoneNorm -> keeper id
    // First pass: server-supplied rows claim their phone.
    for (const r of merged) {
      if (serverIds.has(r.id)) {
        const p = norm(r.phone);
        if (p) seenPhones.set(p, r.id);
      }
    }
    merged = merged.filter((r) => {
      const p = norm(r.phone);
      if (p && seenPhones.has(p) && seenPhones.get(p) !== r.id) return false;
      return true;
    });
  }
  await writeCache(entity, merged);
  return changed;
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
  const isFullSync = !since;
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
    "quotes",
    "purchase_bills",
    "supervisor_ledger",
  ]) {
    totals[key] = await mergeIntoCache(
      key,
      (data as any)[key],
      isFullSync,
    );
  }
  await AsyncStorage.setItem(LAST_SYNC, data.serverTime);
  // Post-sync safety: if the currently signed-in user (or their parent
  // admin) has just been disabled by the Super Admin, fire the hook so
  // the app forces sign-out. This keeps devices that were already
  // logged in from staying inside a "read only" state without knowing
  // why every save now fails.
  try {
    const users: any[] = (data as any).users || [];
    if (users.length) {
      const currentId = await AsyncStorage.getItem("gsm:session");
      if (currentId) {
        const me = users.find((u) => u.id === currentId);
        if (me && me.disabled) {
          notifyAccountDisabled();
        } else if (me && me.role === "supervisor" && me.createdBy) {
          const parent = users.find((u) => u.id === me.createdBy);
          if (parent && parent.disabled) notifyAccountDisabled();
        }
      }
    }
  } catch {
    /* noop */
  }
  const newTrips = (data.trips || []).filter((t: any) => totals.trips > 0);
  return { serverTime: data.serverTime, totals, newTrips };
}

// Wired by the auth layer — see setSyncOnDisabled().
let ON_DISABLED_HOOK: (() => void) | null = null;
export function setSyncOnDisabled(fn: (() => void) | null) {
  ON_DISABLED_HOOK = fn;
}
function notifyAccountDisabled() {
  try {
    ON_DISABLED_HOOK?.();
  } catch {
    /* noop */
  }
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

/**
 * Push and RE-THROW on failure. Call this when the caller wants to abort
 * the local write on a semantic error (e.g. duplicate phone, duplicate
 * Super Admin).
 */
export async function pushEntitySync(entity: string, obj: any) {
  if (entity === "users") {
    await apiCreateUser(obj);
    return;
  }
  await apiCreate(entity, obj);
}

export async function pushUpdate(entity: string, id: string, patch: any) {
  try {
    if (entity === "users") {
      await apiUpdateUser(id, patch);
      return;
    }
    await apiUpdate(entity, id, patch);
  } catch (e: any) {
    // Semantic 400s (unique constraints, conflicts) MUST propagate so the
    // caller can surface an inline error and roll back local state.
    // Network / offline failures still swallow silently so the app keeps
    // working without connectivity.
    const msg: string = String(e?.message || "");
    const isSemantic =
      /already exists/i.test(msg) ||
      /Super Admin/i.test(msg) ||
      /uses this password/i.test(msg) ||
      /not found/i.test(msg) ||
      /is required/i.test(msg) ||
      /awaiting.*approval/i.test(msg) ||
      /not approved/i.test(msg);
    if (isSemantic) {
      throw e;
    }
    console.log("[sync] pushUpdate failed", entity, msg);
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
