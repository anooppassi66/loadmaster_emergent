import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useRef, useState } from "react";
import { AppState, type AppStateStatus } from "react-native";
import {
  apiCreate,
  apiCreateUser,
  apiDelete,
  apiDeleteUser,
  apiSync,
  hasApiSession,
  apiUpdate,
  apiUpdateUser,
} from "./api";

// ---------------------------------------------------------------------------
// GLOBAL SYNC EVENT BUS
// ---------------------------------------------------------------------------
// Every screen that shows database-driven data subscribes to this bus and
// re-fetches whenever it fires. The bus fires when:
//   1. `pullFromServer()` picks up any change from the backend (poll tick,
//      focus refresh, foreground event, etc.), OR
//   2. Any local CRUD helper in the store layer successfully pushes / writes
//      a mutation (add / edit / delete / approve / reject / status change /
//      payment / wallet entry, etc.).
//
// This is what makes multi-device sync feel "instant": once Device 2's
// change lands in the backend, Device 1's next poll tick emits the event
// and every mounted screen refetches automatically — without any user
// action, screen switch, or hard refresh.
type SyncListener = () => void;
const _syncListeners = new Set<SyncListener>();
let _syncVersion = 0;

/** Register a callback to be notified whenever the local data cache
 *  becomes potentially stale. Returns an unsubscribe function.        */
export function subscribeSync(cb: SyncListener): () => void {
  _syncListeners.add(cb);
  return () => {
    _syncListeners.delete(cb);
  };
}

/** Fire the sync event bus. Called after a successful pull with changes
 *  OR after a successful local mutation.                                */
export function emitSync(): void {
  _syncVersion++;
  _syncListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      /* listener errors must never break the emitter */
    }
  });
}

/** React hook returning a version counter that bumps whenever the sync
 *  bus fires. Screens do:
 *    const v = useSyncedData();
 *    useEffect(() => { load(); }, [load, v]);
 *  so their loader re-runs automatically on every server change.       */
export function useSyncedData(): number {
  const [v, setV] = useState(_syncVersion);
  useEffect(() => {
    const unsub = subscribeSync(() => setV((x) => x + 1));
    return unsub;
  }, []);
  return v;
}

/** Convenience hook: subscribe a `load` callback to the sync event bus.
 *  Every time the bus fires (poll returned a change on any device, or a
 *  local mutation succeeded), the callback runs. Use this in tandem with
 *  the screen's existing `useFocusEffect(load)` so both focus AND
 *  cross-device changes trigger the same refresh. */
export function useSyncedLoader(load: () => void | Promise<void>): void {
  useEffect(() => {
    const unsub = subscribeSync(() => {
      try {
        load();
      } catch {
        /* swallow — the loader owns its own error handling */
      }
    });
    return unsub;
  }, [load]);
}

const LAST_SYNC = "gsm:last_sync_ts";
// Persistent outbox of push operations that failed (device was offline
// or backend was unreachable). Flushed before every pull-sync so the
// backend eventually receives every local mutation and can act as the
// single source of truth even for draft trips. The outbox is keyed by
// {entity,id,op} so a later update to the same row supersedes an
// earlier queued one instead of double-pushing.
const OUTBOX_KEY = "gsm:sync_outbox";

type OutboxOp = "create" | "update" | "delete";
type OutboxEntry = {
  entity: string;
  id: string;
  op: OutboxOp;
  payload?: any;
  queuedAt: string;
  attempts: number;
};

async function _readOutbox(): Promise<OutboxEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(OUTBOX_KEY);
    return raw ? (JSON.parse(raw) as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

async function _writeOutbox(entries: OutboxEntry[]): Promise<void> {
  try {
    await AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(entries));
  } catch {
    /* ignore — outbox is best-effort */
  }
}

/** Ids of rows of `entity` with a queued (not yet confirmed) push. */
export async function pendingEntityIds(entity: string): Promise<Set<string>> {
  const list = await _readOutbox();
  return new Set(list.filter((op) => op.entity === entity).map((op) => op.id));
}

/** True when a queued (offline) push for this row is still waiting in
 *  the outbox — i.e. the backend has NOT confirmed receipt yet. Used by
 *  the Add Trip save popup to honestly report sync status (Oct 2026). */
export async function isEntityPending(
  entity: string,
  id: string,
): Promise<boolean> {
  const list = await _readOutbox();
  return list.some((op) => op.entity === entity && op.id === id);
}

/**
 * Purge every queued outbox operation that references a given customer
 * (either the customer row itself, or a linked trip/payment/quote/
 * purchase_bill created for that customer). Called from `deleteCustomer`
 * so a customer that's already been deleted can never be re-uploaded by
 * a stale offline mutation still sitting in the queue.
 *
 * @param customerId       The customer id being deleted.
 * @param linkedIds        Ids of trips/payments/quotes/etc. that were
 *                         also removed locally and must NOT be re-
 *                         pushed to the server.
 */
export async function purgeOutboxForCustomer(
  customerId: string,
  linkedIds: string[],
): Promise<void> {
  const list = await _readOutbox();
  if (list.length === 0) return;
  const linkedSet = new Set(linkedIds);
  const filtered = list.filter((e) => {
    // Drop any op that would recreate/update the customer itself.
    if (e.entity === "customers" && e.id === customerId) return false;
    // Drop any op targeting a linked child row.
    if (linkedSet.has(e.id)) return false;
    // Drop any op whose payload still carries the deleted customerId
    // (e.g. a queued trip create for the deleted customer).
    const p: any = e.payload;
    if (p && p.customerId === customerId) return false;
    return true;
  });
  if (filtered.length !== list.length) {
    console.log(
      `[sync] purged ${list.length - filtered.length} outbox op(s) for deleted customer ${customerId}`,
    );
    await _writeOutbox(filtered);
  }
}

async function _enqueueOutbox(entry: Omit<OutboxEntry, "queuedAt" | "attempts">): Promise<void> {
  const list = await _readOutbox();
  // De-dupe: same entity+id — replace previous op with the newest one so
  // we never double-post. Order of ops is create -> update(s) -> delete;
  // if a delete comes in we drop any earlier queued create/updates.
  const filtered = list.filter(
    (e) => !(e.entity === entry.entity && e.id === entry.id),
  );
  if (entry.op === "delete") {
    // if the row was never pushed successfully (still had a queued create)
    // we still need to delete on the server if it was pushed by another
    // path; keep the delete op alone.
    filtered.push({ ...entry, queuedAt: new Date().toISOString(), attempts: 0 });
  } else {
    filtered.push({ ...entry, queuedAt: new Date().toISOString(), attempts: 0 });
  }
  await _writeOutbox(filtered);
}

/**
 * Try each queued push once. Successful ops are dropped, failures stay
 * with an incremented attempt count. Called at the start of every
 * `pullFromServer()` so a flaky connection never leaves the backend
 * missing a mutation that the client believes it saved.
 */
// One flush at a time: the offline banner, screen focus and the poll can
// all trigger a flush on reconnect — running them in parallel re-sent the
// same queued creates and produced duplicate trips (Jun 2026).
let _flushing: Promise<{ sent: number; failed: number }> | null = null;
export function flushOutbox(): Promise<{ sent: number; failed: number }> {
  if (_flushing) return _flushing;
  _flushing = _flushOutboxOnce().finally(() => {
    _flushing = null;
  });
  return _flushing;
}

async function _flushOutboxOnce(): Promise<{ sent: number; failed: number }> {
  const list = await _readOutbox();
  if (list.length === 0) return { sent: 0, failed: 0 };
  const remaining: OutboxEntry[] = [];
  let sent = 0;
  let failed = 0;
  for (const e of list) {
    try {
      if (e.op === "create") {
        if (e.entity === "users") await apiCreateUser(e.payload);
        else await apiCreate(e.entity, e.payload);
      } else if (e.op === "update") {
        if (e.entity === "users") await apiUpdateUser(e.id, e.payload || {});
        else await apiUpdate(e.entity, e.id, e.payload || {});
      } else if (e.op === "delete") {
        if (e.entity === "users") await apiDeleteUser(e.id);
        else await apiDelete(e.entity, e.id);
      }
      sent++;
    } catch (err: any) {
      const msg = String(err?.message || "");
      // If the server rejects with a semantic error (row not found for
      // update/delete of something already gone, dup phone, etc.), drop
      // the op instead of retrying forever.
      const isPermanent =
        /not found/i.test(msg) ||
        /already exists/i.test(msg) ||
        /uses this password/i.test(msg) ||
        // Feature disabled for this Business Type — retrying can't help.
        /not enabled for your business/i.test(msg) ||
        // One-active-trip-per-driver rule: retrying can never help once
        // another load is active, so drop instead of looping forever.
        /active trip/i.test(msg) ||
        // Credit note rules (over-credit, void invoice, owner only).
        (e.entity === "credit_notes" && /credit|owner|invoice/i.test(msg)) ||
        (e.entity === "credit_note_refunds" && /refund|owner|credit note/i.test(msg)) ||
        /GST period locked/i.test(msg);
      if (isPermanent) {
        // A rejected credit note must not keep lowering this device's
        // balances — drop the local copy too.
        if (e.entity === "credit_notes" && e.op === "create") {
          try {
            const rows = await readCache("credit_notes");
            await writeCache("credit_notes", rows.filter((r: any) => r.id !== e.id));
          } catch {
            /* best-effort */
          }
        }
        // Drop permanently-failed ops — nothing we can do.
        continue;
      }
      failed++;
      remaining.push({ ...e, attempts: (e.attempts || 0) + 1 });
    }
  }
  await _writeOutbox(remaining);
  if (sent > 0) {
    console.log(`[sync] outbox flushed: ${sent} sent, ${remaining.length} remaining`);
  }
  return { sent, failed };
}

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
  driver_bhattas: "gsm:driver_bhattas",
  quotes: "gsm:quotes",
  credit_notes: "gsm:credit_notes",
  credit_note_refunds: "gsm:credit_note_refunds",
  purchase_bills: "gsm:purchase_bills",
  supervisor_ledger: "gsm:supervisor_ledger",
  supervisor_salaries: "gsm:supervisor_salaries",
  supplier_purchases: "gsm:supplier_purchases",
  sites: "gsm:sites",
  bank_accounts: "gsm:bank_accounts",
  system_notifications: "gsm:system_notifications",
  loading_points: "gsm:loading_points",
  users: "gsm:users",
};

async function writeCache(entity: string, rows: any[]) {
  const key = ENTITY_KEYS[entity];
  if (!key) return;
  // Web AsyncStorage is backed by localStorage which has a hard ~5 MB
  // quota. A single dataset with a few base64 bill photos can blow past
  // that and throw QuotaExceededError, silently breaking sync of every
  // subsequent collection in the loop. Two-stage retry:
  //   1. Try the payload as-is (fast path).
  //   2. On failure, strip heavy binary fields (billPhoto / logo /
  //      brandLogo / avatar) and retry. Photos remain safely on the
  //      backend and are fetched on-demand — the trip list only needs
  //      the metadata to render.
  try {
    await AsyncStorage.setItem(key, JSON.stringify(rows));
    return;
  } catch {
    /* fall through to stripped retry */
  }
  try {
    // Any inline photo field (bill, POD, purchase, royalty…). Big base64
    // strings and arrays of them are dropped; short values / URLs stay.
    const HEAVY = new Set([
      "billPhoto", "logo", "brandLogo", "avatar", "photo",
      "podPhoto", "podPhotos", "purchasePhotos", "royaltyPhoto", "photos", "attachments",
    ]);
    // A long string, or an object (e.g. {uri:"data:…"}) holding one.
    const isBig = (v: unknown): boolean =>
      (typeof v === "string" && v.length > 512) ||
      (!!v && typeof v === "object" && !Array.isArray(v) && Object.values(v as object).some(isBig));
    const slim = rows.map((r) => {
      if (!r || typeof r !== "object") return r;
      const copy: any = {};
      for (const [k, v] of Object.entries(r)) {
        if (HEAVY.has(k) || /photo/i.test(k)) {
          if (isBig(v)) continue; // drop only the huge ones — small SVGs stay
          if (Array.isArray(v) && v.some(isBig)) {
            const keep = v.filter((x) => !isBig(x));
            if (keep.length) copy[k] = keep;
            continue;
          }
        }
        copy[k] = v;
      }
      return copy;
    });
    await AsyncStorage.setItem(key, JSON.stringify(slim));
  } catch (e) {
    // Even stripped down we can't write. Log & continue — pullFromServer
    // must NOT abort mid-loop or every collection after this one goes
    // out of sync across devices.
    console.log(`[sync] writeCache ${entity} failed`, (e as any)?.message);
  }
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
  // Rows with a queued (not yet uploaded) change must survive any merge —
  // otherwise a pull would put the OLD server copy back on this device
  // (e.g. an edited trip date reverting until the upload succeeds).
  const pendingIds = await pendingEntityIds(entity);
  // Hard replace on full sync — this cleans up any stale local rows
  // that no longer exist on the server (e.g. deleted records that were
  // pruned before this device could pick up the tombstone).
  if (isFullSync) {
    if (pendingIds.size) {
      const current = await readCache(entity);
      const keep = new Map<string, any>(
        current.filter((r: any) => pendingIds.has(r.id)).map((r: any) => [r.id, r]),
      );
      const replaced = alive.map((r) => keep.get(r.id) || r);
      const seen = new Set(replaced.map((r: any) => r.id));
      for (const [id, r] of keep) if (!seen.has(id)) replaced.push(r);
      await writeCache(entity, replaced);
      return replaced.length;
    }
    await writeCache(entity, alive);
    return alive.length;
  }
  const current = await readCache(entity);
  const byId = new Map<string, any>(current.map((r: any) => [r.id, r]));
  let changed = 0;
  for (const r of alive) {
    if (pendingIds.has(r.id) && byId.has(r.id)) continue; // local edit wins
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
  /** True when this is the first pull after login / fresh install /
   *  fullResync(). Existing rows returned by this call are considered
   *  the initial baseline — screens must NOT show "N new trips synced"
   *  style toasts for them. Only subsequent polls (isInitial=false)
   *  represent true cross-device deltas. */
  isInitial: boolean;
};

/** Fetch delta since last sync and merge into local cache. */
export async function pullFromServer(): Promise<SyncStats> {
  if (!hasApiSession()) throw new Error("Not signed in");
  // Flush any locally-queued creates/updates/deletes first so the
  // backend has a chance to become the true source of truth before we
  // pull the delta. This is critical for draft-trip two-device sync:
  // a flaky create must not stay stuck on the origin device.
  try {
    await flushOutbox();
  } catch {
    /* outbox is best-effort */
  }
  const since = (await AsyncStorage.getItem(LAST_SYNC)) || undefined;
  const isInitial = !since;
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
    "driver_bhattas",
    "quotes",
    "credit_notes",
    "credit_note_refunds",
    "purchase_bills",
    "supervisor_ledger",
    "supervisor_salaries",
    "supplier_purchases",
    "sites",
    "bank_accounts",
    "system_notifications",
    "loading_points",
  ]) {
    // Isolate each collection so a single failure (quota, JSON, network)
    // doesn't cascade and leave every later collection stale. This is
    // the root cause of the "trips missing on some devices" bug —
    // trips came after drivers in the loop and a QuotaExceededError on
    // trips wiped out every subsequent collection's sync.
    try {
      totals[key] = await mergeIntoCache(
        key,
        (data as any)[key],
        isFullSync,
      );
    } catch (e) {
      console.log(`[sync] merge ${key} failed`, (e as any)?.message);
      totals[key] = 0;
    }
  }
  await AsyncStorage.setItem(LAST_SYNC, data.serverTime);

  // ─── Cascade-prune orphaned local rows ───────────────────────────
  // When a customer is deleted the server hard-deletes every linked
  // trip/payment/quote/purchase_bill AND tombstones the customer row.
  // Other devices only ever see the customer tombstone via /api/sync
  // (the linked rows are already gone from the server so /sync can't
  // return them). Any linked rows still cached locally on this device
  // must be pruned now — otherwise a delete performed on Device A
  // would leave orphan trips on Device B forever.
  //
  // Also runs on the initial full-sync so a fresh install can never
  // resurrect linked rows that were left in an old backup.
  try {
    const incomingCustomers: any[] = (data as any).customers || [];
    const deletedCustomerIds = new Set<string>(
      incomingCustomers.filter((c) => c?.deleted === true).map((c) => c.id),
    );
    if (deletedCustomerIds.size > 0) {
      const cascade = async (
        cacheKey: string,
        fk: string = "customerId",
      ) => {
        try {
          const raw = await AsyncStorage.getItem(cacheKey);
          if (!raw) return;
          const rows: any[] = JSON.parse(raw);
          if (!Array.isArray(rows) || rows.length === 0) return;
          const kept = rows.filter((r) => !deletedCustomerIds.has(r?.[fk]));
          if (kept.length !== rows.length) {
            await AsyncStorage.setItem(cacheKey, JSON.stringify(kept));
          }
        } catch {
          /* best-effort */
        }
      };
      await Promise.all([
        cascade("gsm:trips"),
        cascade("gsm:payments"),
        cascade("gsm:quotes"),
        cascade("gsm:credit_notes"),
        cascade("gsm:credit_note_refunds"),
        cascade("gsm:purchase_bills"),
      ]);
    }
  } catch {
    /* cascade prune is best-effort — merge already succeeded */
  }

  // Post-sync safety: if the currently signed-in user (or their parent
  // admin) has just been disabled by the Super Admin, fire the hook so
  // the app forces sign-out. This keeps devices that were already
  // logged in from staying inside a "read only" state without knowing
  // why every save now fails.
  //
  // IMPORTANT: We check `=== true` strictly (rather than any truthy
  // value) so a stray non-boolean in `disabled` — a legacy string
  // "false", null, undefined, 0, etc. — can never bounce a healthy
  // user to Login mid-save. Historically some records ended up with
  // truthy-but-not-true values which was the root cause of the
  // "Save/File Upload/Approve kicks me to Login" report.
  try {
    const users: any[] = (data as any).users || [];
    if (users.length) {
      const currentId = await AsyncStorage.getItem("gsm:session");
      if (currentId) {
        const me = users.find((u) => u.id === currentId);
        if (me && me.disabled === true) {
          notifyAccountDisabled();
        } else if (me && me.role === "supervisor" && me.createdBy) {
          const parent = users.find((u) => u.id === me.createdBy);
          if (parent && parent.disabled === true) notifyAccountDisabled();
        }
      }
    }
  } catch {
    /* noop */
  }
  const newTrips = (data.trips || []).filter((t: any) => totals.trips > 0);
  // Any collection returning >0 rows means a device change landed and
  // every mounted screen must re-read to stay consistent.
  const anyChanged = Object.values(totals).some((n) => n > 0);
  if (anyChanged) emitSync();
  return { serverTime: data.serverTime, totals, newTrips, isInitial };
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

/** Mirror an entity write to the backend. If the server is unreachable
 *  the op is queued in the outbox and retried on the next pull-sync so
 *  the backend eventually becomes the single source of truth. */
export async function pushEntity(entity: string, obj: any) {
  try {
    if (entity === "users") {
      await apiCreateUser(obj);
    } else {
      await apiCreate(entity, obj);
    }
    // Local mutation succeeded — notify every mounted screen to refetch.
    emitSync();
  } catch (e: any) {
    const msg = String(e?.message || "");
    // Semantic backend errors (dup phone, dup pin, super admin exists…)
    // must NOT be silently queued — the caller has to know so it can
    // roll back. Only queue transient (offline / network) failures.
    const isSemantic =
      /already exists/i.test(msg) ||
      /Super Admin/i.test(msg) ||
      /uses this password/i.test(msg);
    if (isSemantic) {
      console.log("[sync] pushEntity semantic error", entity, msg);
      return;
    }
    console.log("[sync] pushEntity offline, queuing", entity, msg);
    await _enqueueOutbox({ entity, id: obj?.id, op: "create", payload: obj });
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
  } else {
    await apiCreate(entity, obj);
  }
  emitSync();
}

export async function pushUpdate(entity: string, id: string, patch: any) {
  try {
    if (entity === "users") {
      await apiUpdateUser(id, patch);
    } else {
      await apiUpdate(entity, id, patch);
    }
    emitSync();
  } catch (e: any) {
    // Semantic 400s (unique constraints, conflicts) MUST propagate so the
    // caller can surface an inline error and roll back local state.
    // Network / offline failures are queued to the outbox so the update
    // eventually reaches the backend even after a flaky connection.
    const msg: string = String(e?.message || "");
    const isSemantic =
      /already exists/i.test(msg) ||
      /Super Admin/i.test(msg) ||
      /uses this password/i.test(msg) ||
      /is required/i.test(msg) ||
      /awaiting.*approval/i.test(msg) ||
      /active trip/i.test(msg) ||
      /locked after delivery/i.test(msg) ||
      /not approved/i.test(msg);
    if (isSemantic) {
      throw e;
    }
    // Permanent server refusals (VOID invoice frozen, role not allowed):
    // retrying can never succeed, so don't queue them forever.
    if (/can't be changed|Only the business owner/i.test(msg)) {
      console.log("[sync] pushUpdate rejected by server", entity, msg);
      return;
    }
    // "not found" for updates means the create hasn't reached the server
    // yet (offline race). Queue as an update — flushOutbox will retry
    // and the earlier create should have already been re-flushed.
    console.log("[sync] pushUpdate offline, queuing", entity, msg);
    await _enqueueOutbox({ entity, id, op: "update", payload: patch });
  }
}

export async function pushDelete(entity: string, id: string) {
  try {
    if (entity === "users") {
      await apiDeleteUser(id);
    } else {
      await apiDelete(entity, id);
    }
    emitSync();
  } catch (e: any) {
    const msg = String(e?.message || "");
    console.log("[sync] pushDelete offline, queuing", entity, msg);
    await _enqueueOutbox({ entity, id, op: "delete" });
  }
}

/** React hook: polls the server every intervalMs and calls onSync with new-item counts.
 *  Also triggers an immediate pull whenever the app returns to the foreground so
 *  users see fresh data instantly on tab-switch back to the app. */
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
    // Refresh immediately when the app returns to the foreground so
    // switching between two devices always shows the latest drafts.
    const onAppState = (state: AppStateStatus) => {
      if (state === "active") {
        tick();
      }
    };
    const sub = AppState.addEventListener("change", onAppState);
    return () => {
      cancelled = true;
      clearInterval(iv);
      try {
        sub.remove();
      } catch {
        /* noop */
      }
    };
  }, [intervalMs]);
}
