import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Attendance, AttendanceStatus, CreditNote, CreditNoteRefund, Customer, Driver, DriverBhatta, Expense, LoadingPoint, Material, Order, OrderStatus, Payment, PurchaseBill, QuoteRecord, SupervisorLedgerEntry, SupervisorLedgerType, SupervisorSalary, SupplierPurchase, Site, BankAccount, Trip, User, UserPermissions, UserRole, Vehicle, ShippingAddress } from "./types";
import { DEFAULT_SUPERVISOR_PERMISSIONS } from "./types";
import { emitSync, purgeOutboxForCustomer, pushDelete, pushEntity, pushEntitySync, pushUpdate } from "./sync";
import { hashPinLocal, verifyPinLocal } from "./pinHash";
import { apiGetBusinessSettings, setApiSession } from "./api";
import { setSessionToken } from "./sessionToken";
import { computeDebitStatus } from "./ledgerStatus";

const K = {
  customers: "gsm:customers",
  materials: "gsm:materials",
  vehicles: "gsm:vehicles",
  loadingPoints: "gsm:loading_points",
  drivers: "gsm:drivers",  trips: "gsm:trips",
  payments: "gsm:payments",
  expenses: "gsm:expenses",
  attendances: "gsm:attendances",
  driverBhattas: "gsm:driver_bhattas",
  quotes: "gsm:quotes",
  creditNotes: "gsm:credit_notes",
  cnRefunds: "gsm:credit_note_refunds",
  gstLock: "gsm:gst_lock",
  purchaseBills: "gsm:purchase_bills",
  orders: "gsm:orders",
  systemNotifications: "gsm:system_notifications",
  supervisorLedger: "gsm:supervisor_ledger",
  supervisorSalaries: "gsm:supervisor_salaries",
  supplierPurchases: "gsm:supplier_purchases",
  sites: "gsm:sites",
  bankAccounts: "gsm:bank_accounts",
  seeded: "gsm:seeded_v1",
  users: "gsm:users",
  session: "gsm:session",
  // Self-contained snapshot of the signed-in user (tiny, own key) so the
  // boot/PIN-gate path never has to parse the whole users blob — see
  // getCurrentUser().
  sessionUser: "gsm:session_user",
  activeTenant: "gsm:active_tenant",
  loginFails: "gsm:login_fails", // { [phoneNorm]: { fails, lockedUntil } }
};

// --- Login lockout tuning ---
// After MAX_LOGIN_FAILS wrong PIN tries in a row (per phone), sign-in is
// blocked for LOGIN_LOCKOUT_MIN minutes. Applies to the local (offline)
// signIn path — the backend `/api/signin` enforces the same limits
// independently. Any successful sign-in clears the counter.
const MAX_LOGIN_FAILS = 5;
const LOGIN_LOCKOUT_MIN = 15;

type LoginFailEntry = { fails: number; lockedUntil?: number };

async function _readLoginFails(): Promise<Record<string, LoginFailEntry>> {
  try {
    const raw = await AsyncStorage.getItem(K.loginFails);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function _writeLoginFails(
  store: Record<string, LoginFailEntry>,
): Promise<void> {
  await AsyncStorage.setItem(K.loginFails, JSON.stringify(store));
}

async function _lockoutRemaining(phoneNorm: string): Promise<number> {
  const store = await _readLoginFails();
  const entry = store[phoneNorm];
  if (!entry?.lockedUntil) return 0;
  const remainingMs = entry.lockedUntil - Date.now();
  return remainingMs > 0 ? remainingMs : 0;
}

async function _recordLoginFail(phoneNorm: string): Promise<void> {
  const store = await _readLoginFails();
  const entry: LoginFailEntry = store[phoneNorm] || { fails: 0 };
  entry.fails += 1;
  if (entry.fails >= MAX_LOGIN_FAILS) {
    entry.lockedUntil = Date.now() + LOGIN_LOCKOUT_MIN * 60 * 1000;
    entry.fails = 0; // reset counter, lockedUntil is now the gate
  }
  store[phoneNorm] = entry;
  await _writeLoginFails(store);
}

async function _clearLoginFails(phoneNorm: string): Promise<void> {
  const store = await _readLoginFails();
  if (store[phoneNorm]) {
    delete store[phoneNorm];
    await _writeLoginFails(store);
  }
}

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

async function readList<T>(key: string): Promise<T[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  try {
    return JSON.parse(raw) as T[];
  } catch {
    return [];
  }
}

/** Custom error thrown when AsyncStorage rejects a write because the
 *  browser's localStorage quota (~5 MB on web) has been hit. Callers can
 *  catch this by `err?.name === "StorageQuotaError"` and surface a
 *  friendly toast asking the user to trim old bill photos. */
export class StorageQuotaError extends Error {
  key: string;
  constructor(key: string, cause?: unknown) {
    super(
      `Storage is full. Please remove old bill photos or export & clear older records to free space (offending key: ${key}).`,
    );
    this.name = "StorageQuotaError";
    this.key = key;
    // Preserve original for debugging
    (this as any).cause = cause;
  }
}

function isQuotaError(err: unknown): boolean {
  if (!err) return false;
  const e = err as any;
  const name = String(e?.name || "");
  const msg = String(e?.message || "");
  return (
    name === "QuotaExceededError" ||
    name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    /quota/i.test(msg) ||
    /exceeded/i.test(msg)
  );
}

async function writeList<T>(key: string, list: T[]): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(list));
  } catch (err) {
    if (isQuotaError(err)) throw new StorageQuotaError(key, err);
    throw err;
  }
  // Invoice-related local changes refresh every mounted screen (Invoices
  // page ↔ Customer Details) at once — debounced so bulk saves fire once.
  if (LIVE_KEYS.has(key)) {
    if (_liveTimer) clearTimeout(_liveTimer);
    _liveTimer = setTimeout(() => {
      _liveTimer = null;
      emitSync();
    }, 150);
  }
}
const LIVE_KEYS = new Set(["gsm:quotes", "gsm:payments", "gsm:credit_notes", "gsm:credit_note_refunds"]);
let _liveTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Rough estimate of how much on-device storage the app is currently using
 * across all `gsm:*` keys. Bytes are approximated as `value.length` since
 * both `localStorage` (web) and `AsyncStorage` (native, SQLite-backed on
 * Android) store UTF-16 strings; this gives a good upper bound for
 * displaying a "used / limit" chip on the Settings screen.
 *
 * `limitBytes` is a soft ~5 MB cap that matches the strict web quota so
 * users see consistent numbers on both platforms.
 */
export async function getStorageUsage(): Promise<{
  usedBytes: number;
  limitBytes: number;
  byKey: { key: string; bytes: number }[];
}> {
  const limitBytes = 5 * 1024 * 1024; // ~5 MB soft cap
  const keys = await AsyncStorage.getAllKeys();
  const gsmKeys = keys.filter((k) => k.startsWith("gsm:"));
  const pairs = await AsyncStorage.multiGet(gsmKeys);
  let usedBytes = 0;
  const byKey: { key: string; bytes: number }[] = [];
  for (const [k, v] of pairs) {
    const bytes = v ? v.length : 0;
    usedBytes += bytes;
    byKey.push({ key: k, bytes });
  }
  byKey.sort((a, b) => b.bytes - a.bytes);
  return { usedBytes, limitBytes, byKey };
}

// ------------------ Customers ------------------
/** Customers only — supplier parties are kept out of every customer
 *  picker, list and ledger total. */
export async function listCustomers(): Promise<Customer[]> {
  const list = await readList<Customer>(K.customers);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope).filter((c) => c.partyType !== "supplier");
}

/** Supplier parties (future Suppliers ledger; none exist yet). */
export async function listSuppliers(): Promise<Customer[]> {
  const list = await readList<Customer>(K.customers);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope).filter((c) => c.partyType === "supplier");
}

/** Internal: returns ALL customers regardless of tenant (used for name lookups). */
async function listAllCustomersRaw(): Promise<Customer[]> {
  return readList<Customer>(K.customers);
}

export async function addCustomer(input: {
  name: string;
  phone: string;
  address?: string;
  gstin?: string;
  email?: string;
  city?: string;
  state?: string;
  pincode?: string;
  shippingSameAsBilling?: boolean;
  shippingAddresses?: ShippingAddress[];
  ledgerName?: string;
  customerType?: "gst" | "non_gst";
  openingBalance?: number;
  advancePayment?: number;
  creditDays?: number | null;
  materialRates?: Record<string, number> | null;
  /** "supplier" creates a Supplier party (Khata Book → Suppliers). */
  partyType?: "customer" | "supplier";
  /**
   * Super admin only: explicitly place this customer under the given Admin's
   * tenant. Ignored for admin/supervisor callers (they always write into
   * their own scope for security).
   */
  adminIdOverride?: string;
}): Promise<Customer> {
  const list = await listAllCustomersRaw();
  const scope = await getMyAdminScope();
  const me = await getCurrentUser();
  const effectiveAdminId =
    me?.role === "super_admin" && input.adminIdOverride
      ? input.adminIdOverride
      : scope;
  const c: Customer = {
    id: uid(),
    adminId: effectiveAdminId,
    name: input.name.trim(),
    phone: input.phone.trim(),
    address: input.address?.trim() || undefined,
    email: input.email?.trim() || undefined,
    city: input.city?.trim() || undefined,
    state: input.state || undefined,
    pincode: input.pincode || undefined,
    shippingSameAsBilling: input.shippingSameAsBilling,
    shippingAddresses: input.shippingAddresses,
    gstin: input.gstin?.trim().toUpperCase() || undefined,
    ledgerName: input.ledgerName?.trim() || undefined,
    customerType: input.customerType ?? "non_gst",
    openingBalance: input.openingBalance || undefined,
    advancePayment: input.advancePayment || undefined,
    ...(input.creditDays != null ? { creditDays: input.creditDays } : {}),
    ...(input.materialRates ? { materialRates: input.materialRates } : {}),
    ...(input.partyType === "supplier" ? { partyType: "supplier" as const } : {}),
    createdAt: new Date().toISOString(),
  };
  list.push(c);
  await writeList(K.customers, list);
  pushEntity("customers", c);
  return c;
}

export async function getCustomer(id: string): Promise<Customer | undefined> {
  const list = await listAllCustomersRaw();
  return list.find((c) => c.id === id);
}
export async function updateCustomer(
  id: string,
  patch: Partial<Omit<Customer, "id" | "createdAt">>,
): Promise<void> {
  const list = await listAllCustomersRaw();
  // Only super_admin may reassign a customer to a different tenant. Guard here
  // so a compromised admin/supervisor UI cannot mutate ownership by accident.
  let safePatch = patch;
  if ("adminId" in patch) {
    const me = await getCurrentUser();
    if (me?.role !== "super_admin") {
      const { adminId: _drop, ...rest } = patch;
      void _drop;
      safePatch = rest;
    }
  }
  const next = list.map((c) => (c.id === id ? { ...c, ...safePatch } : c));
  await writeList(K.customers, next);
  pushUpdate("customers", id, safePatch);
}

// ------------------ Materials ------------------
export async function listMaterials(): Promise<Material[]> {
  const list = await readList<Material>(K.materials);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllMaterialsRaw(): Promise<Material[]> {
  return readList<Material>(K.materials);
}
export async function addMaterial(
  name: string,
  hsn?: string,
  description?: string,
  rates?: { purchaseRate?: number | null; saleRate?: number | null },
): Promise<Material> {
  const list = await listAllMaterialsRaw();
  const scope = await getMyAdminScope();
  const m: Material = {
    id: uid(),
    adminId: scope,
    name: name.trim(),
    hsn: (hsn || "").trim() || undefined,
    description: (description || "").trim() || undefined,
    purchaseRate: rates?.purchaseRate ?? null,
    saleRate: rates?.saleRate ?? null,
    // So a just-added material sorts newest-first before the next sync.
    createdAt: new Date().toISOString(),
  };
  list.push(m);
  await writeList(K.materials, list);
  pushEntity("materials", m);
  return m;
}
export async function updateMaterial(
  id: string,
  patch: { name?: string; hsn?: string; description?: string; purchaseRate?: number | null; saleRate?: number | null },
): Promise<void> {
  const list = await listAllMaterialsRaw();
  const next = list.map((m) =>
    m.id === id
      ? {
          ...m,
          ...(patch.name != null ? { name: patch.name.trim() } : {}),
          ...(patch.hsn != null ? { hsn: patch.hsn.trim() || undefined } : {}),
          ...(patch.description != null ? { description: patch.description.trim() || undefined } : {}),
          ...(patch.purchaseRate !== undefined ? { purchaseRate: patch.purchaseRate } : {}),
          ...(patch.saleRate !== undefined ? { saleRate: patch.saleRate } : {}),
        }
      : m,
  );
  await writeList(K.materials, next);
  const updated = next.find((m) => m.id === id);
  if (updated)
    pushUpdate("materials", id, {
      name: updated.name,
      hsn: updated.hsn ?? null,
      description: updated.description ?? null,
      purchaseRate: updated.purchaseRate ?? null,
      saleRate: updated.saleRate ?? null,
    });
}
export async function deleteMaterial(id: string): Promise<void> {
  const list = await listAllMaterialsRaw();
  await writeList(
    K.materials,
    list.filter((m) => m.id !== id),
  );
  pushDelete("materials", id);
}

// ------------------ Vehicles ------------------
export async function listVehicles(): Promise<Vehicle[]> {
  const list = await readList<Vehicle>(K.vehicles);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllVehiclesRaw(): Promise<Vehicle[]> {
  return readList<Vehicle>(K.vehicles);
}
export async function addVehicle(number: string): Promise<Vehicle> {
  const list = await listAllVehiclesRaw();
  const scope = await getMyAdminScope();
  const v: Vehicle = {
    id: uid(),
    adminId: scope,
    number: number.trim().toUpperCase(),
    // Needed so a just-added vehicle sorts newest-first before the next sync.
    createdAt: new Date().toISOString(),
  };
  list.push(v);
  await writeList(K.vehicles, list);
  pushEntity("vehicles", v);
  return v;
}
export async function deleteVehicle(id: string): Promise<void> {
  const list = await listAllVehiclesRaw();
  await writeList(
    K.vehicles,
    list.filter((v) => v.id !== id),
  );
  pushDelete("vehicles", id);
}

// ------------------ Loading Points ------------------
export async function listLoadingPoints(): Promise<LoadingPoint[]> {
  const list = await readList<LoadingPoint>(K.loadingPoints);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllLoadingPointsRaw(): Promise<LoadingPoint[]> {
  return readList<LoadingPoint>(K.loadingPoints);
}
export async function getLoadingPoint(id: string): Promise<LoadingPoint | null> {
  const list = await listLoadingPoints();
  return list.find((lp) => lp.id === id) || null;
}
export async function addLoadingPoint(
  input: Omit<LoadingPoint, "id" | "createdAt" | "adminId">,
): Promise<LoadingPoint> {
  const list = await listAllLoadingPointsRaw();
  const scope = await getMyAdminScope();
  const lp: LoadingPoint = {
    id: uid(),
    adminId: scope,
    name: input.name.trim(),
    supplierId: input.supplierId ?? null,
    lat: input.lat ?? null,
    lng: input.lng ?? null,
    createdAt: new Date().toISOString(),
  };
  list.push(lp);
  await writeList(K.loadingPoints, list);
  pushEntity("loading_points", lp);
  return lp;
}
export async function updateLoadingPoint(
  id: string,
  patch: Partial<Omit<LoadingPoint, "id" | "adminId" | "createdAt">>,
): Promise<void> {
  const list = await listAllLoadingPointsRaw();
  const next = list.map((lp) =>
    lp.id === id
      ? {
          ...lp,
          ...patch,
          name: patch.name != null ? patch.name.trim() : lp.name,
        }
      : lp,
  );
  await writeList(K.loadingPoints, next);
  pushUpdate("loading_points", id, patch);
}
export async function deleteLoadingPoint(id: string): Promise<void> {
  const list = await listAllLoadingPointsRaw();
  await writeList(
    K.loadingPoints,
    list.filter((lp) => lp.id !== id),
  );
  pushDelete("loading_points", id);
}

// ------------------ Drivers ------------------
export async function listDrivers(): Promise<Driver[]> {
  const list = await readList<Driver>(K.drivers);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllDriversRaw(): Promise<Driver[]> {
  return readList<Driver>(K.drivers);
}
export async function getDriver(id: string): Promise<Driver | null> {
  const list = await listAllDriversRaw();
  return list.find((d) => d.id === id) || null;
}
export async function addDriver(input: {
  name: string;
  phone?: string;
  upiId?: string;
  driverType?: "salaried" | "rent";
  dutyType?: "24h" | "day" | "night";
  monthlySalary?: number;
  dailyRent?: number;
  userId?: string;
  loginEnabled?: boolean;
}): Promise<Driver> {
  const list = await listAllDriversRaw();
  const scope = await getMyAdminScope();
  const type: "salaried" | "rent" = input.driverType || "salaried";
  const d: Driver = {
    id: uid(),
    adminId: scope,
    name: input.name.trim(),
    phone: input.phone?.trim() || undefined,
    upiId: input.upiId?.trim() || undefined,
    driverType: type,
    dutyType: input.dutyType || "day",
    monthlySalary:
      type === "salaried" &&
      typeof input.monthlySalary === "number" &&
      !isNaN(input.monthlySalary)
        ? input.monthlySalary
        : undefined,
    dailyRent:
      type === "rent" &&
      typeof input.dailyRent === "number" &&
      !isNaN(input.dailyRent)
        ? input.dailyRent
        : undefined,
    userId: input.userId || undefined,
    loginEnabled: input.loginEnabled === true ? true : undefined,
  };
  list.push(d);
  await writeList(K.drivers, list);
  pushEntity("drivers", d);
  return d;
}
export async function updateDriver(
  id: string,
  patch: {
    name?: string;
    phone?: string;
    upiId?: string | null;
    driverType?: "salaried" | "rent";
    dutyType?: "24h" | "day" | "night";
    monthlySalary?: number;
    dailyRent?: number;
    userId?: string | null;
    loginEnabled?: boolean;
    disabled?: boolean;
  },
): Promise<Driver | null> {
  // RAW list — writing a scope-filtered list back to storage would
  // wipe cross-tenant rows from local cache.
  const list = await listAllDriversRaw();
  const idx = list.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const cur = list[idx];
  const nextType: "salaried" | "rent" =
    patch.driverType ?? cur.driverType ?? "salaried";
  const next: Driver = {
    ...cur,
    name: patch.name !== undefined ? patch.name.trim() : cur.name,
    phone:
      patch.phone !== undefined
        ? patch.phone.trim() || undefined
        : cur.phone,
    upiId:
      patch.upiId !== undefined
        ? (patch.upiId || "").trim() || undefined
        : cur.upiId,
    driverType: nextType,
    dutyType:
      patch.dutyType !== undefined ? patch.dutyType : cur.dutyType,
    monthlySalary:
      nextType === "salaried"
        ? patch.monthlySalary !== undefined
          ? typeof patch.monthlySalary === "number" &&
            !isNaN(patch.monthlySalary)
            ? patch.monthlySalary
            : undefined
          : cur.monthlySalary
        : undefined,
    dailyRent:
      nextType === "rent"
        ? patch.dailyRent !== undefined
          ? typeof patch.dailyRent === "number" && !isNaN(patch.dailyRent)
            ? patch.dailyRent
            : undefined
          : cur.dailyRent
        : undefined,
    userId:
      patch.userId !== undefined
        ? patch.userId || undefined
        : cur.userId,
    loginEnabled:
      patch.loginEnabled !== undefined
        ? patch.loginEnabled === true
          ? true
          : undefined
        : cur.loginEnabled,
    // Stored as an explicit boolean (unlike loginEnabled's true/undefined
    // pattern) so a re-enable always serializes `false` on the wire and
    // clears a previously-synced `true` on the server.
    disabled:
      patch.disabled !== undefined ? patch.disabled === true : cur.disabled,
  };
  list[idx] = next;
  await writeList(K.drivers, list);
  pushUpdate("drivers", id, next);
  return next;
}
export async function deleteDriver(id: string): Promise<void> {
  const list = await listAllDriversRaw();
  const target = list.find((d) => d.id === id);
  await writeList(
    K.drivers,
    list.filter((d) => d.id !== id),
  );
  pushDelete("drivers", id);
  // If the driver had a login enabled, disable the linked User row so
  // the driver can no longer sign in. We do NOT delete the user record
  // outright — audit history (sign-in events, etc.) is preserved. If
  // the admin ever recreates the driver they can re-enable the login.
  if (target?.userId) {
    try {
      await updateUser(target.userId, { disabled: true } as any);
    } catch {
      /* best-effort — the driver row is gone regardless */
    }
  }
}

// ------------------ Attendance ------------------
export async function listAttendance(): Promise<Attendance[]> {
  const list = await readList<Attendance>(K.attendances);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllAttendanceRaw(): Promise<Attendance[]> {
  return readList<Attendance>(K.attendances);
}

export async function listDriverAttendance(
  driverId: string,
): Promise<Attendance[]> {
  const list = await listAttendance();
  return list.filter((a) => a.driverId === driverId);
}

/**
 * Set (upsert) attendance for a driver on a specific date.
 * Passing status=null clears the record for that day.
 */
export async function setAttendance(
  driverId: string,
  date: string,
  status: AttendanceStatus | null,
  note?: string,
  source: "auto_trip" | "manual" = "manual",
): Promise<Attendance | null> {
  const list = await listAllAttendanceRaw();
  const scope = await getMyAdminScope();
  const idx = list.findIndex(
    (a) => a.driverId === driverId && a.date === date,
  );
  // Clear case
  if (status === null) {
    if (idx === -1) return null;
    const removed = list[idx];
    list.splice(idx, 1);
    await writeList(K.attendances, list);
    pushDelete("attendances", removed.id);
    return null;
  }
  if (idx !== -1) {
    const cur = list[idx];
    const next: Attendance = {
      ...cur,
      status,
      note: note !== undefined ? note : cur.note,
      // A manual edit of an auto-trip row converts it to manual so later
      // trip delete/cancel will not remove the user's choice.
      source,
    };
    list[idx] = next;
    await writeList(K.attendances, list);
    pushUpdate("attendances", cur.id, {
      status: next.status,
      note: next.note,
      source: next.source,
    });
    return next;
  }
  const rec: Attendance = {
    id: uid(),
    adminId: scope,
    driverId,
    date,
    status,
    note,
    source,
    createdAt: new Date().toISOString(),
  };
  list.push(rec);
  await writeList(K.attendances, list);
  pushEntity("attendances", rec);
  return rec;
}

/**
 * Keep attendance in sync with trips. A driver with at least one active
 * (non-cancelled) trip on a date gets an auto_trip Present record. When the
 * last active trip for that driver/date disappears, only the auto_trip
 * record is removed — manual/legacy attendance is never touched.
 */
async function syncAutoTripAttendance(
  driverId?: string | null,
  dateKey?: string | null,
): Promise<void> {
  if (!driverId || !dateKey) return;
  const [attendance, trips] = await Promise.all([
    listAllAttendanceRaw(),
    listAllTripsRaw(),
  ]);
  const hasActiveTrip = trips.some(
    (t) =>
      t.driverId === driverId &&
      toISTDayKey(t.date) === dateKey &&
      t.status !== "cancelled",
  );
  const idx = attendance.findIndex(
    (a) => a.driverId === driverId && a.date === dateKey,
  );
  if (hasActiveTrip) {
    if (idx === -1) {
      const scope = await getMyAdminScope();
      const rec: Attendance = {
        // Deterministic id: two offline devices creating auto attendance for
        // the same driver+date push the SAME id, so sync merges to one row.
        id: `auto:${driverId}:${dateKey}`,
        adminId: scope,
        driverId,
        date: dateKey,
        status: "present",
        note: "Auto from trip",
        source: "auto_trip",
        createdAt: new Date().toISOString(),
      };
      attendance.push(rec);
      await writeList(K.attendances, attendance);
      pushEntity("attendances", rec);
    } else if (
      attendance[idx].source === "auto_trip" &&
      attendance[idx].status !== "present"
    ) {
      const cur = attendance[idx];
      const next: Attendance = { ...cur, status: "present" };
      attendance[idx] = next;
      await writeList(K.attendances, attendance);
      pushUpdate("attendances", cur.id, { status: "present" });
    }
    return;
  }
  if (idx !== -1 && attendance[idx].source === "auto_trip") {
    const removed = attendance[idx];
    attendance.splice(idx, 1);
    await writeList(K.attendances, attendance);
    pushDelete("attendances", removed.id);
  }
}

// ------------------ Driver Load-wise Bhatta ------------------
// One record per driver per TRIP/LOAD. Multiple loads on the same date are
// separate rows; never merged by date. Manual entries (no tripId) also create
// their own row on every save. Status starts "pending"; markBhattaPaid flips
// a single load, markBhattaDayPaid clears every load for that date.

export async function listBhattas(driverId?: string): Promise<DriverBhatta[]> {
  const scope = await getMyAdminScope();
  const list = await readList<DriverBhatta>(K.driverBhattas);
  // filterByAdminScope keeps Super Admin's "All Tenants" view (scope null)
  // seeing admin-created rows instead of hiding them behind a strict null match.
  return filterByAdminScope(list, scope)
    .filter((b) => !driverId || b.driverId === driverId)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.createdAt || "").localeCompare(a.createdAt || "");
    }); // newest date first, then newest load first
}

export async function addBhatta(input: {
  driverId: string;
  date: string; // YYYY-MM-DD
  amount: number;
  tripId?: string | null;
  tripLabel?: string;
  note?: string;
  vehicleId?: string | null;
  vehicleNumber?: string;
}): Promise<DriverBhatta> {
  const list = await readList<DriverBhatta>(K.driverBhattas);
  const scope = await getMyAdminScope();
  // Trip-linked bhatta is idempotent: approving/editing the same trip again
  // updates that load's entry instead of creating a duplicate load.
  if (input.tripId) {
    const idx = list.findIndex(
      (b) =>
        b.tripId === input.tripId &&
        (scope === null || (b.adminId ?? null) === scope),
    );
    if (idx !== -1) {
      const cur = list[idx];
      const next: DriverBhatta = {
        ...cur,
        // Driver can be corrected on Approve — the trip's bhatta row follows
        // the newly selected driver instead of orphaning the old one.
        driverId: input.driverId,
        date: input.date,
        amount: input.amount,
        tripLabel: input.tripLabel ?? cur.tripLabel,
        note: input.note ?? cur.note,
        updatedAt: new Date().toISOString(),
      };
      list[idx] = next;
      await writeList(K.driverBhattas, list);
      pushUpdate("driver_bhattas", cur.id, {
        driverId: next.driverId,
        date: next.date,
        amount: next.amount,
        tripLabel: next.tripLabel,
        note: next.note,
        updatedAt: next.updatedAt,
      });
      return next;
    }
  }
  const rec: DriverBhatta = {
    id: uid(),
    adminId: scope,
    driverId: input.driverId,
    date: input.date,
    amount: input.amount,
    status: "pending",
    tripId: input.tripId ?? null,
    tripLabel: input.tripLabel || undefined,
    note: input.note?.trim() || undefined,
    vehicleId: input.vehicleId ?? null,
    vehicleNumber: input.vehicleNumber || undefined,
    paidAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  list.push(rec);
  await writeList(K.driverBhattas, list);
  pushEntity("driver_bhattas", rec);
  return rec;
}

export async function markBhattaPaid(id: string): Promise<DriverBhatta | null> {
  const list = await readList<DriverBhatta>(K.driverBhattas);
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return null;
  const now = new Date().toISOString();
  const next: DriverBhatta = {
    ...list[idx],
    status: "paid",
    paidAt: now,
    updatedAt: now,
  };
  list[idx] = next;
  await writeList(K.driverBhattas, list);
  pushUpdate("driver_bhattas", id, {
    status: "paid",
    paidAt: now,
    updatedAt: now,
  });
  return next;
}

/** Mark every pending load-wise bhatta for one driver on one date as paid. */
export async function markBhattaDayPaid(
  driverId: string,
  date: string,
): Promise<number> {
  const list = await readList<DriverBhatta>(K.driverBhattas);
  const scope = await getMyAdminScope();
  const now = new Date().toISOString();
  let changed = 0;
  const next = list.map((b) => {
    if (
      b.driverId === driverId &&
      b.date === date &&
      b.status !== "paid" &&
      (scope === null || (b.adminId ?? null) === scope)
    ) {
      changed += 1;
      const updated: DriverBhatta = { ...b, status: "paid", paidAt: now, updatedAt: now };
      pushUpdate("driver_bhattas", b.id, {
        status: "paid",
        paidAt: now,
        updatedAt: now,
      });
      return updated;
    }
    return b;
  });
  if (changed > 0) await writeList(K.driverBhattas, next);
  return changed;
}

export async function deleteBhatta(id: string): Promise<boolean> {
  const list = await readList<DriverBhatta>(K.driverBhattas);
  const idx = list.findIndex((b) => b.id === id);
  if (idx === -1) return false;
  list.splice(idx, 1);
  await writeList(K.driverBhattas, list);
  pushDelete("driver_bhattas", id);
  // The expense is gone → remove ONLY its own admin ping (stable id
  // `bhatta-<id>`). Server delete is idempotent, so always send it even
  // if this device's cache hasn't received the ping yet.
  const nid = `bhatta-${id}`;
  const notifs = await listAllNotificationsRaw();
  if (notifs.some((n) => n.id === nid)) {
    await writeList(K.systemNotifications, notifs.filter((n) => n.id !== nid));
  }
  pushDelete("system_notifications", nid);
  return true;
}

/** Monthly bhatta totals for one driver (or all). */
export async function getBhattaSummary(
  driverId: string,
  monthKey: string, // "YYYY-MM"
): Promise<{ pending: number; paid: number; total: number }> {
  const all = await listBhattas(driverId);
  const month = all.filter((b) => (b.date || "").startsWith(monthKey));
  const pending = month
    .filter((b) => b.status !== "paid")
    .reduce((s, b) => s + (Number(b.amount) || 0), 0);
  const paid = month
    .filter((b) => b.status === "paid")
    .reduce((s, b) => s + (Number(b.amount) || 0), 0);
  return { pending, paid, total: pending + paid };
}

// ------------------ Quotes / Invoices ------------------
/** A DRAFT invoice is not yet sent to the customer — it never counts in
 *  balances, GST reports, loads or payment allocations. */
export const isDraftInvoice = (q: QuoteRecord) => q.documentType === "invoice" && q.status === "draft";

/** Quotes/invoices of my business. VOID and DRAFT invoices are excluded
 *  unless asked for — they never count in balances, totals, loads or allocations. */
export async function listQuotes(opts?: { includeVoid?: boolean; includeDraft?: boolean }): Promise<QuoteRecord[]> {
  const list = await readList<QuoteRecord>(K.quotes);
  const scope = await getMyAdminScope();
  // Never show the same invoice twice (e.g. a sync race wrote it twice) —
  // keep the most recently updated copy.
  const byId = new Map<string, QuoteRecord>();
  for (const q of list) {
    const prev = byId.get(q.id);
    if (!prev || (q.updatedAt || q.createdAt || "") >= (prev.updatedAt || prev.createdAt || "")) byId.set(q.id, q);
  }
  const scoped = filterByAdminScope([...byId.values()], scope).filter(
    (q) => (opts?.includeVoid || !q.voided) && (opts?.includeDraft || !isDraftInvoice(q)),
  );
  // Newest-created quote first so freshly generated docs land at the top.
  return scoped.sort((a, b) => {
    const ca = a.createdAt || "";
    const cb = b.createdAt || "";
    if (ca !== cb) return ca < cb ? 1 : -1;
    return a.date < b.date ? 1 : -1;
  });
}
export async function getQuote(id: string): Promise<QuoteRecord | null> {
  const list = await readList<QuoteRecord>(K.quotes);
  return list.find((q) => q.id === id) || null;
}
export async function saveQuote(
  input: Omit<QuoteRecord, "id" | "createdAt" | "updatedAt"> & {
    id?: string;
  },
): Promise<QuoteRecord> {
  const list = await readList<QuoteRecord>(K.quotes);
  const scope = await getMyAdminScope();
  const nowIso = new Date().toISOString();
  if (input.id) {
    const idx = list.findIndex((q) => q.id === input.id);
    if (idx >= 0) {
      const updated: QuoteRecord = await linkPendingTrips({
        ...list[idx],
        ...input,
        id: input.id,
        updatedAt: nowIso,
      });
      list[idx] = updated;
      await writeList(K.quotes, list);
      pushUpdate("quotes", input.id, updated);
      return updated;
    }
  }
  const rec: QuoteRecord = await linkPendingTrips({
    ...input,
    id: input.id || uid(),
    adminId: scope,
    createdAt: nowIso,
    updatedAt: nowIso,
  } as QuoteRecord);
  list.push(rec);
  await writeList(K.quotes, list);
  pushEntity("quotes", rec);
  return rec;
}

/** Once a convert-from-trips invoice is no longer a DRAFT, bill its
 *  reserved trips (so the invoice replaces them in the ledger) and return
 *  the record with the pending list cleared — saved in ONE update by the
 *  caller (no racing second push). Trips billed elsewhere are skipped. */
async function linkPendingTrips(rec: QuoteRecord): Promise<QuoteRecord> {
  const ids = rec.pendingTripIds || [];
  if (rec.documentType !== "invoice" || isDraftInvoice(rec) || rec.voided || !ids.length) return rec;
  const trips = await readList<Trip>(K.trips);
  const invoicedAt = new Date().toISOString();
  for (const tid of ids) {
    const t = trips.find((x) => x.id === tid);
    if (!t || (t.invoicedInInvoiceId && t.invoicedInInvoiceId !== rec.id)) continue;
    await updateTrip(tid, {
      invoicedInInvoiceId: rec.id,
      invoicedInInvoiceNumber: rec.number,
      invoicedAt,
    } as any);
  }
  return { ...rec, pendingTripIds: [] };
}
/**
 * VOID a GST invoice (never delete it): the record keeps its number, date,
 * customer and GST details and is marked voided with reason/time/user.
 * Trips billed on it are RELEASED back to un-invoiced (they can be billed
 * again on a new invoice); payments
 * linked to it are kept but unlinked, so they stay on account as credit.
 */
export async function voidInvoice(id: string, reason: string, byUserId?: string | null): Promise<void> {
  const list = await readList<QuoteRecord>(K.quotes);
  const patch = {
    voided: true,
    voidReason: reason.trim(),
    voidedAt: new Date().toISOString(),
    voidedBy: byUserId || null,
  };
  await writeList(
    K.quotes,
    list.map((q) => (q.id === id ? { ...q, ...patch, updatedAt: patch.voidedAt } : q)),
  );
  pushUpdate("quotes", id, patch);
  // A voided invoice no longer bills its trips — free them for a new invoice.
  await releaseInvoicedTrips(id);
  const pays = await listAllPaymentsRaw();
  const linkedPays = pays.filter((p) => p.invoiceId === id);
  if (linkedPays.length > 0) {
    await writeList(K.payments, pays.map((p) => (p.invoiceId === id ? { ...p, invoiceId: null } : p)));
    for (const p of linkedPays) pushUpdate("payments", p.id, { invoiceId: null });
  }
}

/** Amount already settled on an invoice through payments linked to it. */
export async function linkedPaymentsTotal(invoiceId: string): Promise<number> {
  const pays = await listAllPaymentsRaw();
  return pays.filter((p) => p.invoiceId === invoiceId).reduce((s, p) => s + (Number(p.amount) || 0), 0);
}

export async function deleteQuote(id: string): Promise<void> {
  const list = await readList<QuoteRecord>(K.quotes);
  const rec = list.find((q) => q.id === id);
  // Guard: an invoice with active credit notes can't be deleted (Zoho rule) —
  // otherwise the credit notes are left pointing at a missing invoice.
  if (rec?.documentType === "invoice") {
    const cns = await readList<CreditNote>(K.creditNotes);
    if (cns.some((c) => c.invoiceId === id && c.status !== "cancelled")) {
      throw new Error("This invoice has active credit notes. Cancel them first, then delete the invoice.");
    }
  }
  const next = list.filter((q) => q.id !== id);
  await writeList(K.quotes, next);
  pushDelete("quotes", id);
  // A DRAFT invoice only reserves its trips (pendingTripIds). Deleting it
  // frees them again — they show up as normal uninvoiced trips.
  if (rec && isDraftInvoice(rec)) {
    await releaseInvoicedTrips(id);
    return;
  }
  if (rec?.documentType === "invoice") {
    // Trips converted into an ISSUED invoice ARE the invoice now — deleting
    // the invoice deletes them too, so they never reappear as old trips.
    const reserved = new Set(rec.pendingTripIds || []);
    const trips = (await listAllTripsRaw()).filter(
      (t) => t.invoicedInInvoiceId === id || reserved.has(t.id),
    );
    for (const t of trips) await deleteTrip(t.id);
    return;
  }
  await releaseInvoicedTrips(id);
}

/** Trips held by a convert invoice's pendingTripIds (draft / void) —
 *  that invoice represents them, so they never count as separate trips. */
export async function reservedTripIdSet(): Promise<Set<string>> {
  const quotes = await readList<QuoteRecord>(K.quotes);
  return new Set(
    quotes.filter((q) => q.documentType === "invoice").flatMap((q) => q.pendingTripIds || []),
  );
}

/** How many trips were converted into this invoice (delete warning) —
 *  billed ones plus a draft's reserved ones. */
export async function countInvoicedTrips(id: string): Promise<number> {
  const rec = (await readList<QuoteRecord>(K.quotes)).find((q) => q.id === id);
  // A draft only reserves its trips — deleting it frees them (nothing deleted).
  if (rec && isDraftInvoice(rec)) return 0;
  const reserved = new Set(rec?.pendingTripIds || []);
  return (await listAllTripsRaw()).filter((t) => t.invoicedInInvoiceId === id || reserved.has(t.id)).length;
}

/** Unlink specific trips from their invoice (its line was removed on
 *  edit) — they return to being normal trip cards. */
export async function releaseTripsFromInvoice(tripIds: string[]): Promise<void> {
  for (const tid of tripIds) {
    await updateTrip(tid, { invoicedInInvoiceId: null, invoicedInInvoiceNumber: null, invoicedAt: null } as any);
  }
}

async function releaseInvoicedTrips(id: string): Promise<void> {
  // Release trips billed on this invoice back to "uninvoiced" — otherwise
  // their debit stays hidden from the GST ledger forever after the
  // invoice is gone, silently understating the customer's balance.
  const trips = await listAllTripsRaw();
  const linked = trips.filter((t) => t.invoicedInInvoiceId === id);
  if (linked.length > 0) {
    await writeList(
      K.trips,
      trips.map((t) =>
        t.invoicedInInvoiceId === id
          ? {
              ...t,
              invoicedInInvoiceId: null,
              invoicedInInvoiceNumber: null,
              invoicedAt: null,
            }
          : t,
      ),
    );
    for (const t of linked) {
      pushUpdate("trips", t.id, {
        invoicedInInvoiceId: null,
        invoicedInInvoiceNumber: null,
        invoicedAt: null,
      });
    }
  }
}

export type InvoiceAllocation = {
  invoiceId: string;
  number: string;
  amount: number;
};

export type AllocationResult = {
  /** invoiceId → total amount allocated to it across all payments. */
  invoicePaid: Record<string, number>;
  /** paymentId → ordered breakdown of where that payment went. */
  paymentAllocations: Record<string, InvoiceAllocation[]>;
};

/**
 * Deterministic payment allocation for a customer. Each payment first
 * settles the invoice it was entered from (Record Payment → invoiceId), then
 * any leftover flows to the oldest pending invoices (FIFO: date → createdAt →
 * number). Pure function of the current payments + invoices, so it stays
 * consistent offline and across devices without storing any extra records.
 */
export async function getCustomerAllocations(
  customerId: string,
  opts?: { withCredits?: boolean },
): Promise<AllocationResult> {
  const quotes = await listQuotes();
  // Credit notes count by default; the stored invoice status ignores them
  // (an issued invoice is never changed because of a credit note).
  const payments = opts?.withCredits === false
    ? await listPaymentsForCustomer(customerId)
    : await listCreditsForCustomer(customerId, quotes);
  const invoices = quotes
    .filter((q) => q.documentType === "invoice" && q.customerId === customerId)
    .sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if ((a.createdAt || "") !== (b.createdAt || ""))
        return (a.createdAt || "") < (b.createdAt || "") ? -1 : 1;
      return a.number < b.number ? -1 : 1;
    });
  const pays = [...payments].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return (a.createdAt || "") < (b.createdAt || "") ? -1 : 1;
  });
  const invoicePaid: Record<string, number> = {};
  const paymentAllocations: Record<string, InvoiceAllocation[]> = {};
  // Remaining balance per invoice.
  const rem = new Map<string, number>(
    invoices.map((i) => [i.id, Number(i.total) || 0]),
  );
  const eps = 0.004;
  for (const p of pays) {
    let remaining = Number(p.amount) || 0;
    const allocs: InvoiceAllocation[] = [];
    const allocTo = (invId: string, number: string, take: number) => {
      allocs.push({ invoiceId: invId, number, amount: +take.toFixed(2) });
      rem.set(invId, +(rem.get(invId)! - take).toFixed(2));
      remaining = +(remaining - take).toFixed(2);
    };
    // 1) Exact-match priority: a payment entered from a specific invoice
    //    (Record Payment) settles THAT invoice first.
    if (p.invoiceId && remaining > eps) {
      const linked = invoices.find((i) => i.id === p.invoiceId);
      if (linked) {
        const r = rem.get(linked.id) ?? 0;
        if (r > eps) allocTo(linked.id, linked.number, Math.min(remaining, r));
      }
    }
    // 2) Leftover flows to the oldest pending invoices (FIFO).
    if (remaining > eps) {
      for (const inv of invoices) {
        if (remaining <= eps) break;
        const r = rem.get(inv.id) ?? 0;
        if (r > eps) allocTo(inv.id, inv.number, Math.min(remaining, r));
      }
    }
    paymentAllocations[p.id] = allocs;
  }
  for (const inv of invoices) {
    const total = Number(inv.total) || 0;
    const paidAmt = total - (rem.get(inv.id) ?? total);
    if (paidAmt > eps) invoicePaid[inv.id] = +paidAmt.toFixed(2);
  }
  return { invoicePaid, paymentAllocations };
}

/**
 * FIFO auto-settlement for a customer's GST invoices: statuses are derived
 * from the allocation table — fully covered invoices are Paid, anything
 * uncovered (or uncovered again after a payment is deleted) reverts to Sent.
 */
export async function settleInvoicesForCustomer(
  customerId: string,
): Promise<void> {
  // Same engine as the customer ledger: opening balance first, then
  // un-invoiced trips / invoices oldest-first (invoice-linked payments
  // settle their own invoice first).
  const [quotes, customer, trips, pays] = await Promise.all([
    listQuotes(),
    getCustomer(customerId),
    listTripsForCustomer(customerId),
    listPaymentsForCustomer(customerId),
  ]);
  if (!customer) return;
  const invoices = quotes.filter(
    (q) => q.documentType === "invoice" && q.customerId === customerId && !q.voided && !isDraftInvoice(q),
  );
  const d = new Date();
  const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const st = computeDebitStatus(customer, trips, pays, invoices, todayKey);
  for (const inv of invoices) {
    const paid = (st.get(inv.id)?.due ?? 1) < 0.5;
    if (paid && inv.status !== "paid") {
      await saveQuote({ ...inv, status: "paid" });
    } else if (!paid && inv.status === "paid") {
      await saveQuote({ ...inv, status: "sent" });
    }
  }
}


// ------------------ Credit Notes ------------------

/** Credit notes of my business (newest first). Cancelled ones only on request. */
export async function listCreditNotes(opts?: { includeCancelled?: boolean }): Promise<CreditNote[]> {
  const [list, refunds] = await Promise.all([readList<CreditNote>(K.creditNotes), listCnRefunds()]);
  const scope = await getMyAdminScope();
  const refunded = new Map<string, number>();
  for (const r of refunds) refunded.set(r.creditNoteId, +((refunded.get(r.creditNoteId) || 0) + (Number(r.amount) || 0)).toFixed(2));
  return filterByAdminScope(list, scope)
    .filter((c) => opts?.includeCancelled || c.status !== "cancelled")
    .map((c) => ({ ...c, refunded: refunded.get(c.id) || 0 }))
    .sort((a, b) => ((a.createdAt || "") < (b.createdAt || "") ? 1 : -1));
}

// ---- Credit Note refunds (money paid back out of a CN) ----
export async function listCnRefunds(opts?: { includeCancelled?: boolean }): Promise<CreditNoteRefund[]> {
  const list = await readList<CreditNoteRefund>(K.cnRefunds);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope)
    .filter((r) => opts?.includeCancelled || r.status !== "cancelled")
    .sort((a, b) => ((a.createdAt || "") < (b.createdAt || "") ? -1 : 1));
}

export async function saveCnRefund(
  input: Pick<CreditNoteRefund, "creditNoteId" | "customerId" | "amount" | "date" | "method" | "note" | "createdBy">,
): Promise<CreditNoteRefund> {
  const list = await readList<CreditNoteRefund>(K.cnRefunds);
  const nowIso = new Date().toISOString();
  const rec: CreditNoteRefund = { ...input, id: uid(), adminId: await getMyAdminScope(), status: "active", createdAt: nowIso, updatedAt: nowIso };
  list.push(rec);
  await writeList(K.cnRefunds, list);
  try {
    await pushEntitySync("credit_note_refunds", rec);
  } catch (e: any) {
    if (/refund|owner|credit note|GST period locked/i.test(String(e?.message || ""))) {
      await writeList(K.cnRefunds, list.filter((r) => r.id !== rec.id));
      throw e;
    }
    pushEntity("credit_note_refunds", rec);
  }
  return rec;
}

export async function cancelCnRefund(id: string, reason: string): Promise<void> {
  const list = await readList<CreditNoteRefund>(K.cnRefunds);
  const idx = list.findIndex((r) => r.id === id);
  if (idx < 0) return;
  const patch = { status: "cancelled" as const, cancelReason: reason, cancelledAt: new Date().toISOString() };
  list[idx] = { ...list[idx], ...patch, updatedAt: patch.cancelledAt };
  await writeList(K.cnRefunds, list);
  pushUpdate("credit_note_refunds", id, patch);
}

// ---- GST filing lock ("YYYY-MM", inclusive; "" = nothing locked) ----
export async function cacheGstLock(v: string | undefined | null): Promise<void> {
  await AsyncStorage.setItem(K.gstLock, v || "");
}
export async function getGstLock(): Promise<string> {
  // Prefer the live server value (lock may have changed on another device);
  // fall back to the cached one when offline.
  try {
    const s: any = await Promise.race([
      apiGetBusinessSettings(await getMyAdminScope()),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000)),
    ]);
    await cacheGstLock(s?.gstLockedUntil);
    return s?.gstLockedUntil || "";
  } catch {
    return (await AsyncStorage.getItem(K.gstLock)) || "";
  }
}
/** Message when `date` (YYYY-MM-DD) is inside a GST-filed month, else "". */
export async function gstLockedMessage(...dates: (string | undefined | null)[]): Promise<string> {
  const lock = await getGstLock();
  if (!lock) return "";
  return dates.some((d) => d && d.slice(0, 7) <= lock)
    ? `GST period locked up to ${monthLabel(lock)}. Unlock it in GST Report to change this.`
    : "";
}
export function monthLabel(ym: string): string {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

/** Next CN-001 style number from every CN on this device (cancelled
 *  included — a used number is never reused). The server re-numbers on a clash. */
export async function nextCreditNoteNumber(): Promise<string> {
  const list = await listCreditNotes({ includeCancelled: true });
  let mx = 0;
  for (const c of list) {
    const n = parseInt(String(c.number || "").replace(/[^0-9]/g, ""), 10);
    if (!isNaN(n)) mx = Math.max(mx, n);
  }
  return `CN-${String(mx + 1).padStart(3, "0")}`;
}

export async function saveCreditNote(
  input: Omit<CreditNote, "id" | "createdAt" | "updatedAt" | "adminId" | "number" | "status">,
): Promise<CreditNote> {
  const list = await readList<CreditNote>(K.creditNotes);
  const nowIso = new Date().toISOString();
  const rec: CreditNote = {
    ...input,
    id: uid(),
    adminId: await getMyAdminScope(),
    number: await nextCreditNoteNumber(),
    status: "active",
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  list.push(rec);
  await writeList(K.creditNotes, list);
  try {
    await pushEntitySync("credit_notes", rec);
  } catch (e: any) {
    // Server refused (over-credit / void invoice / not owner): undo the
    // local copy and tell the user. Offline errors are queued instead.
    if (/credit|owner|invoice|GST period locked/i.test(String(e?.message || ""))) {
      await writeList(K.creditNotes, list.filter((c) => c.id !== rec.id));
      throw e;
    }
    pushEntity("credit_notes", rec);
  }
  return rec;
}

export async function cancelCreditNote(id: string, reason: string): Promise<void> {
  const list = await readList<CreditNote>(K.creditNotes);
  const idx = list.findIndex((c) => c.id === id);
  if (idx < 0) return;
  const patch = { status: "cancelled" as const, cancelReason: reason, cancelledAt: new Date().toISOString() };
  list[idx] = { ...list[idx], ...patch, updatedAt: patch.cancelledAt };
  await writeList(K.creditNotes, list);
  pushUpdate("credit_notes", id, patch);
}

export const CREDIT_REASONS: Record<CreditNote["reason"], string> = {
  material_return: "Material Return",
  rate_difference: "Rate Difference",
  discount: "Discount",
  other: "Other",
};

/** A credit note behaves like a payment linked to its invoice in every
 *  balance / allocation (it settles THAT invoice first). Only CNs whose
 *  invoice is still live (listed) count. */
export type CreditPayment = Payment & { isCreditNote: true };
export function creditNotesAsPayments(cns: CreditNote[], liveInvoices: QuoteRecord[]): CreditPayment[] {
  const live = new Map(liveInvoices.map((q) => [q.id, q]));
  return cns
    .filter((c) => c.status !== "cancelled" && c.customerId && live.has(c.invoiceId))
    .map((c) => ({
      id: c.id,
      adminId: c.adminId,
      customerId: c.customerId!,
      date: c.date,
      // Cash refunded out of the CN no longer counts as credit.
      amount: +((Number(c.total) || 0) - (Number(c.refunded) || 0)).toFixed(2),
      method: "Credit Note" as any,
      note: `Against ${formatInvNo(c.invoiceNumber)} · ${CREDIT_REASONS[c.reason] || "Credit"}${c.refunded ? ` · Refunded ${formatCurrency(c.refunded)}` : ""}`,
      invoiceId: c.invoiceId,
      receiptNo: c.number,
      createdAt: c.createdAt,
      isCreditNote: true as const,
    }));
}

/** Active credit notes whose invoice is still live (not void / deleted). */
export function creditNotesForPnL(cns: CreditNote[], quotes: QuoteRecord[]): CreditNote[] {
  const live = new Set(quotes.filter((q) => q.documentType === "invoice" && !q.voided).map((q) => q.id));
  return cns.filter((c) => c.status !== "cancelled" && live.has(c.invoiceId));
}

/** Customer payments + credit notes (as credits) — for balances only. */
async function listCreditsForCustomer(customerId: string, quotes: QuoteRecord[]): Promise<Payment[]> {
  const [pays, cns] = await Promise.all([listPaymentsForCustomer(customerId), listCreditNotes()]);
  return [...pays, ...creditNotesAsPayments(cns.filter((c) => c.customerId === customerId), quotes)];
}

// ------------------ Purchase Bills ------------------

export async function listPurchaseBills(): Promise<PurchaseBill[]> {
  const list = await readList<PurchaseBill>(K.purchaseBills);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope).sort((a, b) =>
    (a.createdAt || "") < (b.createdAt || "") ? 1 : -1,
  );
}

async function listAllPurchaseBillsRaw(): Promise<PurchaseBill[]> {
  return readList<PurchaseBill>(K.purchaseBills);
}

export async function getPurchaseBill(
  id: string,
): Promise<PurchaseBill | undefined> {
  const list = await listAllPurchaseBillsRaw();
  return list.find((b) => b.id === id);
}

export async function addPurchaseBill(input: {
  sellerName: string;
  sellerGstin?: string;
  invoiceNo: string;
  invoiceDate: string;
  taxableAmount: number;
  totalAmount: number;
  billPhoto?: string;
  gstr2bStatus?: "pending" | "verified";
  note?: string;
  supplierId?: string;
  category?: string;
  vehicleId?: string | null;
  paidDate?: string;
  invoiceStatus?: "pending" | "received";
  gstPercent?: number;
  reminderDate?: string;
}): Promise<PurchaseBill> {
  const list = await listAllPurchaseBillsRaw();
  const scope = await getMyAdminScope();
  const bill: PurchaseBill = {
    id: uid(),
    adminId: scope,
    supplierId: input.supplierId || null,
    sellerName: input.sellerName.trim(),
    sellerGstin: input.sellerGstin?.trim().toUpperCase() || "",
    category: input.category || "Material",
    vehicleId: input.vehicleId || null,
    paidDate: input.paidDate,
    invoiceStatus: input.invoiceStatus || "received",
    gstPercent: input.gstPercent,
    reminderDate: input.reminderDate,
    invoiceNo: input.invoiceNo.trim(),
    invoiceDate: input.invoiceDate,
    taxableAmount: input.taxableAmount || 0,
    totalAmount: input.totalAmount || 0,
    billPhoto: input.billPhoto,
    gstr2bStatus: input.gstr2bStatus || "pending",
    returnStatus: "pending",
    note: input.note?.trim() || "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  list.push(bill);
  await writeList(K.purchaseBills, list);
  pushEntity("purchase_bills", bill);
  return bill;
}

export async function updatePurchaseBill(
  id: string,
  patch: Partial<Omit<PurchaseBill, "id" | "createdAt">>,
): Promise<void> {
  const list = await listAllPurchaseBillsRaw();
  const nextPatch = { ...patch, updatedAt: new Date().toISOString() };
  const next = list.map((b) => (b.id === id ? { ...b, ...nextPatch } : b));
  await writeList(K.purchaseBills, next);
  pushUpdate("purchase_bills", id, nextPatch);
}

export async function markPurchaseBillReturnFiled(id: string): Promise<void> {
  await updatePurchaseBill(id, {
    returnStatus: "filed",
    returnMarkedAt: new Date().toISOString(),
  });
}

export async function markPurchaseBillPending(id: string): Promise<void> {
  await updatePurchaseBill(id, {
    returnStatus: "pending",
    returnMarkedAt: undefined,
  });
}

export async function deletePurchaseBill(id: string): Promise<void> {
  const list = await listAllPurchaseBillsRaw();
  await writeList(K.purchaseBills, list.filter((b) => b.id !== id));
  pushDelete("purchase_bills", id);
}

/** GST invoices whose filing check is due today or earlier (no reminder = due). */
export async function listPendingPurchaseBills(): Promise<PurchaseBill[]> {
  const n = new Date();
  const today = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  const toYmd = (v?: string) => {
    const m = (v || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : (v || "").slice(0, 10);
  };
  return (await listPurchaseBills()).filter(
    (b) => b.returnStatus !== "filed" && (!b.reminderDate || toYmd(b.reminderDate) <= today),
  );
}

// ---------------- Notes: Sites & Bank Accounts ----------------
type NotesKind = "sites" | "bank_accounts";
const NOTES_KEY: Record<NotesKind, string> = { sites: K.sites, bank_accounts: K.bankAccounts };
async function listNotes<T>(kind: NotesKind): Promise<T[]> {
  const scope = await getMyAdminScope();
  return filterByAdminScope(await readList<any>(NOTES_KEY[kind]), scope)
    .filter((r: any) => !r.deleted)
    .sort((a: any, b: any) => String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt))) as T[];
}
async function saveNote<T extends { id: string }>(kind: NotesKind, input: Partial<T> & { id?: string }): Promise<T> {
  const list = await readList<any>(NOTES_KEY[kind]);
  const now = new Date().toISOString();
  const existing = input.id ? list.find((r) => r.id === input.id) : undefined;
  if (existing) {
    const next = { ...input, updatedAt: now };
    await writeList(NOTES_KEY[kind], list.map((r) => (r.id === existing.id ? { ...r, ...next } : r)));
    pushUpdate(kind, existing.id, next);
    return { ...existing, ...next } as T;
  }
  const row = { ...input, id: uid(), adminId: await getMyAdminScope(), createdAt: now, updatedAt: now } as unknown as T;
  list.push(row);
  await writeList(NOTES_KEY[kind], list);
  pushEntity(kind, row as any);
  return row;
}
async function deleteNote(kind: NotesKind, id: string): Promise<void> {
  const list = await readList<any>(NOTES_KEY[kind]);
  await writeList(NOTES_KEY[kind], list.filter((r) => r.id !== id));
  await pushDelete(kind, id);
}
export const listSites = () => listNotes<Site>("sites");
export const saveSite = (s: Partial<Site>) => saveNote<Site>("sites", s);
export const deleteSite = (id: string) => deleteNote("sites", id);
export const listBankAccounts = () => listNotes<BankAccount>("bank_accounts");
export const saveBankAccount = (b: Partial<BankAccount>) => saveNote<BankAccount>("bank_accounts", b);
export const deleteBankAccount = (id: string) => deleteNote("bank_accounts", id);

// ---------------- Supplier manual purchases (ledger only) ----------------
export async function listSupplierPurchases(supplierId: string): Promise<SupplierPurchase[]> {
  const scope = await getMyAdminScope();
  return filterByAdminScope(await readList<SupplierPurchase>(K.supplierPurchases), scope).filter(
    (r) => r.supplierId === supplierId && !(r as any).deleted,
  );
}
export async function getSupplierPurchase(id: string): Promise<SupplierPurchase | undefined> {
  return (await readList<SupplierPurchase>(K.supplierPurchases)).find((r) => r.id === id);
}
type PurchaseFields = Pick<SupplierPurchase, "amount" | "date" | "note" | "qty" | "unit" | "rate" | "photo" | "materialId" | "materialName">;
export async function addSupplierPurchase(input: { supplierId: string } & PurchaseFields): Promise<SupplierPurchase> {
  const list = await readList<SupplierPurchase>(K.supplierPurchases);
  const row: SupplierPurchase = {
    id: uid(),
    adminId: await getMyAdminScope(),
    ...input,
    note: input.note || "",
    createdAt: new Date().toISOString(),
  };
  list.push(row);
  await writeList(K.supplierPurchases, list);
  pushEntity("supplier_purchases", row);
  return row;
}
export async function updateSupplierPurchase(id: string, patch: Partial<PurchaseFields>): Promise<void> {
  const list = await readList<SupplierPurchase>(K.supplierPurchases);
  const next = { ...patch, updatedAt: new Date().toISOString() };
  await writeList(K.supplierPurchases, list.map((r) => (r.id === id ? { ...r, ...next } : r)));
  pushUpdate("supplier_purchases", id, next);
}
export async function deleteSupplierPurchase(id: string): Promise<void> {
  const list = await readList<SupplierPurchase>(K.supplierPurchases);
  await writeList(K.supplierPurchases, list.filter((r) => r.id !== id));
  await pushDelete("supplier_purchases", id);
  // The "Paid now" payment saved with it goes too — no orphan credit.
  const linked = (await readList<Payment>(K.payments)).filter((p) => p.supplierPurchaseId === id);
  for (const p of linked) await deletePayment(p.id);
}


// ------------------ Trips ------------------
export async function listTrips(): Promise<Trip[]> {
  const list = await readList<Trip>(K.trips);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllTripsRaw(): Promise<Trip[]> {
  return readList<Trip>(K.trips);
}
export function isPublishedTrip(t: Trip): boolean {
  // Trip-End rule (client spec, Oct 2026): a trip counts as a real
  // business record ONLY after it genuinely completes — status
  // "completed" (Trip End) or "published" (admin's direct full-form
  // save). Quick-create placeholders ("new"), mid-loading trips,
  // supervisor drafts and cancelled trips are invisible to ledgers,
  // customer cards, dashboard totals, P&L and reminder feeds.
  // Legacy trips without a status count as published.
  const st = t.status || "published";
  return st === "published" || st === "completed";
}
export async function listPublishedTrips(): Promise<Trip[]> {
  return (await listTrips()).filter(isPublishedTrip);
}
/**
 * Trips saved without a bill photo — used by the reminder feed.
 *
 * SCOPE: only returns trips created by the currently signed-in user so
 * supervisors are not distracted by other supervisors' pending photos
 * and admins are not spammed by trips they didn't personally create.
 * Falls back to tenant-wide when there's no session (rare / seed data).
 */
export async function listTripsMissingBillPhoto(): Promise<Trip[]> {
  const list = await listPublishedTrips();
  const me = await getCurrentUser();
  const missing = list.filter((t) => !t.billPhoto);
  if (!me) return missing;
  return missing.filter((t) => (t.createdByUserId || null) === me.id);
}

/**
 * Emergency recovery: strip the `billPhoto` field from EVERY trip in
 * storage. Used to unblock users who have filled the browser's
 * ~5 MB localStorage quota with photo data. Returns the number of
 * trips that had a photo removed.
 */
export async function clearAllBillPhotos(): Promise<number> {
  const list = await listAllTripsRaw();
  let touched = 0;
  const next = list.map((t) => {
    if (t.billPhoto) {
      touched += 1;
      return { ...t, billPhoto: undefined };
    }
    return t;
  });
  if (touched > 0) {
    await writeList(K.trips, next);
  }
  return touched;
}

export async function listDraftTrips(): Promise<Trip[]> {
  return (await listTrips()).filter((t) => t.status === "draft");
}
export async function listTripsForCustomer(customerId: string): Promise<Trip[]> {
  const list = await listTrips();
  return list.filter((t) => t.customerId === customerId && isPublishedTrip(t));
}

/**
 * All trips assigned to a specific driver in the current admin scope.
 * Used by the Driver Dashboard so the signed-in driver only ever sees
 * their own loads. Sorted newest-first for the dashboard list.
 */
export async function listTripsForDriver(driverId: string): Promise<Trip[]> {
  const list = await listTrips();
  return list
    .filter((t) => t.driverId === driverId && t.status !== "cancelled")
    .sort((a, b) =>
      (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""),
    );
}
export async function addTrip(input: Omit<Trip, "id" | "createdAt">): Promise<Trip> {
  const list = await listAllTripsRaw();
  const scope = await getMyAdminScope();
  // Denormalize display names so trips remain readable even if the
  // referenced material / vehicle / customer is later deleted or hasn't
  // synced from another device yet.
  const [customers, materials, vehicles, drivers] = await Promise.all([
    listCustomers(),
    listMaterials(),
    listVehicles(),
    listDrivers(),
  ]);
  const denorm = {
    customerName:
      input.customerName ||
      customers.find((c) => c.id === input.customerId)?.name ||
      undefined,
    materialName:
      input.materialName ||
      materials.find((m) => m.id === input.materialId)?.name ||
      undefined,
    vehicleNumber:
      input.vehicleNumber ||
      (input.vehicleId
        ? vehicles.find((v) => v.id === input.vehicleId)?.number
        : undefined) ||
      undefined,
    driverName:
      input.driverName ||
      (input.driverId
        ? drivers.find((d) => d.id === input.driverId)?.name
        : undefined) ||
      undefined,
  };
  const me = await getCurrentUser().catch(() => null);
  const t: Trip = {
    ...input,
    ...denorm,
    id: (input as any).id || uid(),
    adminId: scope,
    createdAt: new Date().toISOString(),
    // Creator's name stamped once so "Created by" reads even for viewers
    // whose user list doesn't include the creator.
    createdByName: (input as any).createdByName || me?.name || undefined,
    status: input.status || "published",
  };
  list.push(t);
  await writeList(K.trips, list);
  // Record the DC high-water mark so a later delete can never free this
  // number for reuse.
  await bumpDcHighWater(t.adminId, t.dcNo);
  pushEntity("trips", t);
  // Auto-attendance: selecting a driver on a saved trip marks that driver
  // Present for the trip date (one record per driver+date).
  try {
    await syncAutoTripAttendance(t.driverId, toISTDayKey(t.date));
  } catch {
    /* attendance is derived — never block the trip save */
  }
  // In-app notification when the quick 4-field "Create New Trip" form
  // is used (status === "new"). Both Admin and Supervisor roles see
  // the card and tapping it deep-links back to the same Add Trip page
  // (?editId=…) so the Loading step happens on the SAME trip id.
  if (t.status === "new") {
    try {
      const me = await getCurrentUser();
      const roles: ("admin" | "supervisor")[] = ["admin", "supervisor"];
      for (const role of roles) {
        await pushSystemNotification({
          kind: "new_trip_created",
          title: "New Trip",
          body: `${t.customerName || "Customer"}  ${t.materialName || "Material"}  ${(t.siteLocation || t.deliveryAddress || "-") as string}`,
          href: `/add-trip?editId=${t.id}`,
          targetRole: role,
          excludeUserIds: me?.id ? [me.id] : undefined,
        });
      }
    } catch {
      // Non-critical — the trip is already saved.
    }
  }
  return t;
}
export async function getTrip(id: string): Promise<Trip | undefined> {
  const list = await listTrips();
  return list.find((t) => t.id === id);
}
export async function updateTrip(
  id: string,
  patch: Partial<Omit<Trip, "id" | "createdAt">>,
): Promise<void> {
  // Read the RAW (unfiltered) list — reading `listTrips()` here would
  // silently drop every row that doesn't match the current admin scope
  // when we write the list back, wiping cross-tenant trips from local
  // cache on multi-account devices.
  const list = await listAllTripsRaw();
  const before = list.find((t) => t.id === id);
  let extra: Partial<Trip> = {};
  const hasIdChange =
    "materialId" in patch ||
    "customerId" in patch ||
    "vehicleId" in patch ||
    "driverId" in patch;
  if (hasIdChange) {
    const cur = list.find((t) => t.id === id);
    if (cur) {
      const merged = { ...cur, ...patch } as Trip;
      const [customers, materials, vehicles, drivers] = await Promise.all([
        listCustomers(),
        listMaterials(),
        listVehicles(),
        listDrivers(),
      ]);
      extra = {
        customerName:
          customers.find((c) => c.id === merged.customerId)?.name || undefined,
        materialName:
          materials.find((m) => m.id === merged.materialId)?.name || undefined,
        // Material Supply trips carry a typed lorry number (no vehicle
        // record) — keep it when the patch sends one.
        // An explicit empty value clears it (sent as null so the server
        // drops the old number too).
        vehicleNumber:
          "vehicleNumber" in patch
            ? patch.vehicleNumber || (null as any)
            : merged.vehicleId
              ? vehicles.find((v) => v.id === merged.vehicleId)?.number
              : undefined,
        driverName: merged.driverId
          ? drivers.find((d) => d.id === merged.driverId)?.name
          : undefined,
      };
    }
  }
  const finalPatch = { ...patch, ...extra };
  const next = list.map((t) => (t.id === id ? { ...t, ...finalPatch } : t));
  await writeList(K.trips, next);
  try {
    await pushUpdate("trips", id, finalPatch);
  } catch (e) {
    // Server refused the edit (e.g. loading details locked after
    // delivery) — roll the local copy back and surface the error.
    if (before) {
      const cur = await listAllTripsRaw();
      await writeList(K.trips, cur.map((t) => (t.id === id ? before : t)));
    }
    throw e;
  }
  // Re-sync auto-attendance for both the old and new driver/date combos.
  // Covers driver assign/change, date change, cancel and restore.
  try {
    const after = next.find((t) => t.id === id);
    const combos = new Set<string>();
    if (before?.driverId) combos.add(`${before.driverId}|${toISTDayKey(before.date)}`);
    if (after?.driverId) combos.add(`${after.driverId}|${toISTDayKey(after.date)}`);
    for (const combo of combos) {
      const [driverId, dayKey] = combo.split("|");
      await syncAutoTripAttendance(driverId, dayKey);
    }
  } catch {
    /* attendance is derived — never block the trip update */
  }
}
function isTripLinkedExpense(e: Expense, tripId: string): boolean {
  return e.tripId === tripId && e.category !== "Driver Advance Used" && !isWalletOnlyExpense(e);
}

/** Load-linked expenses (count + total) — shown in the trip delete popup. */
export async function getTripLinkedExpenses(
  tripId: string,
): Promise<{ count: number; total: number }> {
  const list = await listExpenses();
  const mine = list.filter((e) => isTripLinkedExpense(e, tripId));
  return {
    count: mine.length,
    total: mine.reduce((s, e) => s + (Number(e.amount) || 0), 0),
  };
}

export async function deleteTrip(id: string): Promise<void> {
  // RAW list on purpose — see updateTrip comment.
  const list = await listAllTripsRaw();
  const removed = list.find((t) => t.id === id);
  await writeList(
    K.trips,
    list.filter((t) => t.id !== id),
  );
  pushDelete("trips", id);
  // Expenses added via Add Trip "+ Add Expenses" belong to this load —
  // remove them with it (the delete popup warns first). "Driver Advance
  // Used" rows also carry a tripId but are advance-wallet history, so
  // they are left untouched.
  try {
    const exps = await listAllExpensesRaw();
    const linked = exps.filter((e) => isTripLinkedExpense(e, id));
    if (linked.length) {
      const ids = new Set(linked.map((e) => e.id));
      await writeList(K.expenses, exps.filter((e) => !ids.has(e.id)));
      for (const e of linked) pushDelete("expenses", e.id);
    }
  } catch {
    /* never block the trip delete */
  }
  // A deleted trip's PENDING trip-linked bhattas must not linger as
  // phantom payable rows (they also LOOK like duplicate DC numbers when
  // a later trip reuses the label). Paid bhattas are settled financial
  // history and are left untouched.
  try {
    const bhattas = await readList<DriverBhatta>(K.driverBhattas);
    const orphans = bhattas.filter(
      (b) => b.tripId === id && b.status !== "paid",
    );
    if (orphans.length) {
      const orphanIds = new Set(orphans.map((o) => o.id));
      await writeList(
        K.driverBhattas,
        bhattas.filter((b) => !orphanIds.has(b.id)),
      );
      for (const o of orphans) pushDelete("driver_bhattas", o.id);
    }
  } catch {
    /* never block the trip delete */
  }
  // If this was the driver's last active trip that day, clear the auto
  // attendance record (manual attendance rows are left untouched).
  try {
    await syncAutoTripAttendance(removed?.driverId, removed ? toISTDayKey(removed.date) : null);
  } catch {
    /* attendance is derived — never block the trip delete */
  }
}

// ------------------ DC number sequence ------------------
// DC numbers are assigned ONLY by the backend at Trip End (status →
// "completed") via an atomic per-tenant counter (client spec, Oct 2026)
// — see _assign_dc_on_completion in server.py. The local high-water
// mark below survives only so DELETING a trip never frees its DC for
// reuse by legacy offline flows.
function dcHighWaterKey(scope: string | null): string {
  return `gsm:dc_highwater:${scope || "all"}`;
}

async function bumpDcHighWater(
  adminId: string | null | undefined,
  dcNo?: string | null,
): Promise<void> {
  const n = parseInt(String(dcNo || "").replace(/[^\d]/g, ""), 10);
  if (isNaN(n)) return;
  try {
    const key = dcHighWaterKey(adminId ?? null);
    const cur = parseInt((await AsyncStorage.getItem(key)) || "0", 10);
    if (n > (isNaN(cur) ? 0 : cur))
      await AsyncStorage.setItem(key, String(n));
  } catch {
    /* best-effort — never block a trip save */
  }
}

// ------------------ Payments ------------------
/** Customer receipts only — outgoing supplier payments ("out") never
 *  count toward customer balances or collection totals. */
export async function listPayments(): Promise<Payment[]> {
  const list = await readList<Payment>(K.payments);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope).filter((p) => p.direction !== "out");
}
async function listAllPaymentsRaw(): Promise<Payment[]> {
  return readList<Payment>(K.payments);
}
export async function listPaymentsForCustomer(
  customerId: string,
): Promise<Payment[]> {
  const list = await listPayments();
  return list.filter((p) => p.customerId === customerId);
}
export async function addPayment(
  input: Omit<Payment, "id" | "createdAt">,
): Promise<Payment> {
  const list = await listAllPaymentsRaw();
  const scope = await getMyAdminScope();
  const p: Payment = {
    ...input,
    id: uid(),
    adminId: scope,
    createdAt: new Date().toISOString(),
  };
  list.push(p);
  await writeList(K.payments, list);
  pushEntity("payments", p);
  // Auto-match: if there's an unpaid invoice for this customer with the exact
  // same total, flip it to "paid" automatically so the user never chases twice.
  try {
    await autoMatchInvoice(p);
  } catch {
    /* swallow — auto-match is best-effort */
  }
  return p;
}

// --- Payment auto-match against invoices ---
async function autoMatchInvoice(payment: Payment): Promise<void> {
  const amount = Number(payment.amount) || 0;
  if (amount <= 0 || !payment.customerId) return;
  const quotes = await readList<QuoteRecord>(K.quotes);
  // Look for INVOICE (not quote) with same customer, unpaid, matching total
  const match = quotes.find(
    (q) =>
      q.documentType === "invoice" &&
      q.customerId === payment.customerId &&
      !q.voided &&
      (q.status || "draft") === "sent" &&
      Math.round((q.total || 0) * 100) === Math.round(amount * 100),
  );
  if (!match) return;
  const updated: QuoteRecord = {
    ...match,
    status: "paid",
    updatedAt: new Date().toISOString(),
  };
  const next = quotes.map((q) => (q.id === match.id ? updated : q));
  await writeList(K.quotes, next);
  pushUpdate("quotes", match.id, updated);
}
export async function getPayment(id: string): Promise<Payment | undefined> {
  // Scope-filtered but direction-agnostic so supplier ("out") payments can be edited too.
  const list = filterByAdminScope(await listAllPaymentsRaw(), await getMyAdminScope());
  return list.find((p) => p.id === id);
}
export async function updatePayment(
  id: string,
  patch: Partial<Omit<Payment, "id" | "createdAt">>,
): Promise<void> {
  // RAW list — never write a scope-filtered list back to storage or we
  // wipe cross-tenant rows from the local cache.
  const list = await listAllPaymentsRaw();
  const next = list.map((p) => (p.id === id ? { ...p, ...patch } : p));
  await writeList(K.payments, next);
  pushUpdate("payments", id, patch);
}
export async function deletePayment(id: string): Promise<void> {
  const list = await listAllPaymentsRaw();
  await writeList(
    K.payments,
    list.filter((p) => p.id !== id),
  );
  pushDelete("payments", id);
}

// ------------------ Expenses ------------------
export async function listExpenses(): Promise<Expense[]> {
  const list = await readList<Expense>(K.expenses);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list, scope);
}
async function listAllExpensesRaw(): Promise<Expense[]> {
  return readList<Expense>(K.expenses);
}
export async function addExpense(
  input: Omit<Expense, "id" | "createdAt">,
): Promise<Expense> {
  const list = await listAllExpensesRaw();
  const scope = await getMyAdminScope();
  const e: Expense = {
    ...input,
    id: uid(),
    adminId: scope,
    createdAt: new Date().toISOString(),
  };
  list.push(e);
  await writeList(K.expenses, list);
  pushEntity("expenses", e);
  return e;
}
export async function getExpense(id: string): Promise<Expense | undefined> {
  const list = await listAllExpensesRaw();
  return list.find((e) => e.id === id);
}
export async function updateExpense(
  id: string,
  patch: Partial<Omit<Expense, "id" | "createdAt">>,
): Promise<void> {
  const list = await listAllExpensesRaw();
  const next = list.map((e) => (e.id === id ? { ...e, ...patch } : e));
  await writeList(K.expenses, next);
  pushUpdate("expenses", id, patch);
}
export async function deleteExpense(id: string): Promise<void> {
  const list = await listAllExpensesRaw();
  await writeList(
    K.expenses,
    list.filter((e) => e.id !== id),
  );
  pushDelete("expenses", id);
}

export async function deleteCustomer(id: string): Promise<void> {
  // Cascade-delete every locally-cached row linked to this customer so
  // nothing lingers on-device. The backend performs the authoritative
  // cascade (hard-delete of trips/payments/quotes/purchase_bills +
  // customer tombstone) via DELETE /api/customers/{id}, but we also
  // do it locally so the UI reflects the deletion instantly.
  //
  // RAW reads so we only remove the customer's own rows and never
  // silently drop cross-tenant records from local cache.
  const [customers, trips, payments, quotes, purchaseBills, supPurchases] = await Promise.all([
    listAllCustomersRaw(),
    listAllTripsRaw(),
    listAllPaymentsRaw(),
    readList<QuoteRecord>(K.quotes),
    readList<PurchaseBill>(K.purchaseBills),
    readList<SupplierPurchase>(K.supplierPurchases),
  ]);

  // Collect ids of every child row we're about to drop — the outbox
  // must forget any queued create/update for these ids too, otherwise
  // a stale offline mutation could recreate an orphan trip/payment.
  const linkedIds: string[] = [];
  const filteredTrips = trips.filter((t) => {
    if (t.customerId === id) {
      if (t.id) linkedIds.push(t.id);
      return false;
    }
    return true;
  });
  const filteredPayments = payments.filter((p) => {
    if (p.customerId === id) {
      if (p.id) linkedIds.push(p.id);
      return false;
    }
    return true;
  });
  const filteredQuotes = quotes.filter((q: any) => {
    if (q.customerId === id) {
      if (q.id) linkedIds.push(q.id);
      return false;
    }
    return true;
  });
  const filteredPurchaseBills = purchaseBills.filter((b: any) => {
    if (b.customerId === id || b.supplierId === id) {
      if (b.id) linkedIds.push(b.id);
      return false;
    }
    return true;
  });
  const filteredSupPurchases = supPurchases.filter((b) => {
    if (b.supplierId === id) {
      linkedIds.push(b.id);
      return false;
    }
    return true;
  });

  await Promise.all([
    writeList(K.supplierPurchases, filteredSupPurchases),
    writeList(
      K.customers,
      customers.filter((c) => c.id !== id),
    ),
    writeList(K.trips, filteredTrips),
    writeList(K.payments, filteredPayments),
    writeList(K.quotes, filteredQuotes),
    writeList(K.purchaseBills, filteredPurchaseBills),
  ]);

  // Purge any queued outbox ops for this customer OR its linked rows.
  // If we don't do this, an offline queued create for a trip against
  // the deleted customer would be pushed on next flush and recreate an
  // orphan on the server.
  await purgeOutboxForCustomer(id, linkedIds);

  // Server-side cascade delete — hard-deletes every linked trip /
  // payment / quote / purchase bill and tombstones the customer so
  // other devices learn of the deletion via /api/sync.
  pushDelete("customers", id);
}

// ------------------ Aggregates ------------------
export type CustomerBalance = {
  customer: Customer;
  totalDebit: number;
  totalCredit: number;
  net: number; // debit - credit; positive => customer owes us
  tripCount: number;
  /** Billed item count across the customer's GST invoices — 1 item counts as
      1 trip in the customer card count. */
  invoiceCount: number;
  /** Trips not yet billed on a GST invoice — shown as a "GST pending"
      notification pill on the customer card (GST customers only). */
  pendingGstCount: number;
  lastActivity?: string; // ISO date of the most recent trip / payment (undefined if none)
};

export async function getCustomerBalance(
  customerId: string,
): Promise<{ totalDebit: number; totalCredit: number; net: number; tripCount: number; openingBalance: number; advancePayment: number }> {
  const [customer, trips, quotes] = await Promise.all([
    getCustomer(customerId),
    listTripsForCustomer(customerId),
    listQuotes(),
  ]);
  const payments = await listCreditsForCustomer(customerId, quotes);
  const opening = Number(customer?.openingBalance || 0);
  const advance = Number(customer?.advancePayment || 0);
  // GST invoices count as debit — the billed total is money the customer owes.
  const invoiceDebit = quotes
    .filter((q) => q.documentType === "invoice" && q.customerId === customerId)
    .reduce((s, q) => s + (Number(q.total) || 0), 0);
  // Trips already billed on a GST invoice are skipped in the debit total
  // — the invoice itself supersedes them (avoids double-counting).
  const reserved = await reservedTripIdSet();
  const uninvoicedTrips = trips.filter((t) => !t.invoicedInInvoiceId && !reserved.has(t.id));
  const totalDebit =
    uninvoicedTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0) +
    invoiceDebit;
  const totalCredit = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return {
    totalDebit,
    totalCredit,
    net: opening + totalDebit - advance - totalCredit,
    // Only trips still waiting to be billed — invoiced trips are already
    // represented by their invoice's item count on the customer card.
    tripCount: uninvoicedTrips.length,
    openingBalance: opening,
    advancePayment: advance,
  };
}

export async function getAllCustomerBalances(): Promise<CustomerBalance[]> {
  const [customers, trips, rawPayments, quotes, cns] = await Promise.all([
    listCustomers(),
    listPublishedTrips(),
    listPayments(),
    listQuotes(),
    listCreditNotes(),
  ]);
  const payments: Payment[] = [...rawPayments, ...creditNotesAsPayments(cns, quotes)];
  const reservedAll = await reservedTripIdSet();
  return customers.map((c) => {
    const cTrips = trips.filter((t) => t.customerId === c.id);
    const cPay = payments.filter((p) => p.customerId === c.id);
    // GST invoices count as debit — the billed total is money the customer owes.
    const cInvoices = quotes.filter(
      (q) => q.documentType === "invoice" && q.customerId === c.id,
    );
    const invoiceDebit = cInvoices.reduce(
      (s, q) => s + (Number(q.total) || 0),
      0,
    );
    // Trips already billed on a GST invoice are skipped in the debit
    // total — the invoice itself supersedes them (avoids double-counting).
    const uninvoicedTrips = cTrips.filter((t) => !t.invoicedInInvoiceId && !reservedAll.has(t.id));
    const totalDebit =
      uninvoicedTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0) +
      invoiceDebit;
    const totalCredit = cPay.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const opening = Number(c.openingBalance || 0);
    const advance = Number(c.advancePayment || 0);
    // Latest activity = most recent record creation time (createdAt),
    // so that when the user *adds* a trip/payment right now the card
    // reflects "just now" even if the trip date is backdated. Falls
    // back to the record `date` for legacy rows without createdAt.
    let lastActivity: string | undefined;
    for (const t of cTrips) {
      const ts = t.createdAt || t.date;
      if (ts && (!lastActivity || ts > lastActivity)) lastActivity = ts;
    }
    for (const p of cPay) {
      const ts = p.createdAt || p.date;
      if (ts && (!lastActivity || ts > lastActivity)) lastActivity = ts;
    }
    for (const q of cInvoices) {
      const ts = q.createdAt || q.date;
      if (ts && (!lastActivity || ts > lastActivity)) lastActivity = ts;
    }
    // If still nothing (no trips/payments yet), fall back to the customer's
    // createdAt so newly-added customers still show a fresh time.
    if (!lastActivity && c.createdAt) lastActivity = c.createdAt;
    return {
      customer: c,
      totalDebit,
      totalCredit,
      net: opening + totalDebit - advance - totalCredit,
      // Only trips still waiting to be billed — invoiced trips are already
      // represented by their invoice's item count on the customer card.
      tripCount: uninvoicedTrips.length,
      invoiceCount: cInvoices.reduce((s, q) => s + (q.items?.length || 0), 0),
      // "GST pending" applies to GST customers only (same rule as
      // isGstCustomer); Non-GST customers never have GST pending trips.
      pendingGstCount: (c.customerType != null ? c.customerType === "gst" : !!(c.gstin || "").trim())
        ? uninvoicedTrips.length
        : 0,
      lastActivity,
    };
  });
}

export async function getDashboardTotals(): Promise<{
  totalDebit: number;
  totalCredit: number;
  net: number;
  tripCount: number;
  customerCount: number;
}> {
  const [customers, trips, rawPayments, quotes, cns] = await Promise.all([
    listCustomers(),
    listPublishedTrips(),
    listPayments(),
    listQuotes(),
    listCreditNotes(),
  ]);
  const payments: Payment[] = [...rawPayments, ...creditNotesAsPayments(cns, quotes)];
  // Same rules as the customer cards / ledger: a trip already billed on a
  // GST invoice is represented by that invoice (no double count), and a
  // directly-raised invoice counts each of its lines as a load.
  const ids = new Set(customers.map((c) => c.id));
  const invoices = quotes.filter(
    (q) => q.documentType === "invoice" && !!q.customerId && ids.has(q.customerId),
  );
  const reserved = await reservedTripIdSet();
  const uninvoiced = trips.filter((t) => !t.invoicedInInvoiceId && !reserved.has(t.id));
  const totalDebit =
    uninvoiced.reduce((s, t) => s + (Number(t.amount) || 0), 0) +
    invoices.reduce((s, q) => s + (Number(q.total) || 0), 0);
  const totalCredit = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  return {
    totalDebit,
    totalCredit,
    net: totalDebit - totalCredit,
    tripCount: uninvoiced.length + invoices.reduce((s, q) => s + (q.items?.length || 0), 0),
    customerCount: customers.length,
  };
}


export type DayPnL = {
  date: string; // YYYY-MM-DD
  revenue: number;
  cogs: number; // cost of goods
  grossProfit: number; // revenue - cogs
  expenses: number;
  netProfit: number; // grossProfit - expenses
  tripCount: number;
};

function toDayKey(iso: string): string {
  const d = new Date(iso);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/** Trips are an India business record: always resolve the calendar day in
 *  Asia/Kolkata so an IST phone and a UTC browser agree on attendance date. */
function toISTDayKey(iso: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === "year")?.value || "0000";
  const m = parts.find((p) => p.type === "month")?.value || "00";
  const d = parts.find((p) => p.type === "day")?.value || "00";
  return `${y}-${m}-${d}`;
}

/** GST invoices raised directly (Create Bill — not converted from a counted
 *  trip). Real sales with no trip behind them, so P&L must count them.
 *  Pass PUBLISHED trips: an invoice whose trip was cancelled/drafted is
 *  counted here instead of nowhere. listQuotes() already drops VOID/DRAFT. */
export function directInvoices(invoices: QuoteRecord[], publishedTrips: Trip[]): QuoteRecord[] {
  const linked = new Set(publishedTrips.map((t) => t.invoicedInInvoiceId).filter(Boolean));
  return invoices.filter((q) => q.documentType === "invoice" && !!q.date && !linked.has(q.id));
}

/** A direct invoice as a trip-shaped row for the P&L PDFs (revenue =
 *  taxable value, no purchase cost). */
export function invoiceAsPnlRow(q: QuoteRecord): Trip {
  const qty = (q.items || []).reduce((s, it) => s + (Number(it.qty) || 0), 0);
  return {
    id: `inv:${q.id}`,
    adminId: q.adminId ?? null,
    customerId: q.customerId || "",
    customerName: q.billToName,
    materialId: "",
    materialName: `GST Invoice ${q.number}`,
    date: `${q.date.slice(0, 10)}T12:00:00`,
    dcNo: q.number,
    quantity: qty,
    rate: 0,
    amount: invoiceRevenue(q),
    status: "published",
    createdAt: q.createdAt || q.date,
  } as unknown as Trip;
}

/** P&L revenue of a direct invoice = taxable value (GST is a liability, not income). */
export const invoiceRevenue = (q: QuoteRecord) =>
  Number(q.subTotal) || Math.max(0, (Number(q.total) || 0) - (Number(q.cgstAmount) || 0) - (Number(q.sgstAmount) || 0) - (Number(q.igstAmount) || 0));

/** Trip Advance money (given to a driver / returned by a driver) only
 *  moves cash between the owner and the driver wallet — it is NOT a
 *  business expense, so P&L skips it. Salary Advance IS an expense. */
export function isWalletOnlyExpense(e: { category?: string | null }): boolean {
  const c = (e.category || "").toLowerCase();
  return c === "driver advance" || c === "trip advance return";
}
/** Wallet settlement rows: new "Trip Advance Return", plus OLD settlements
 *  that were saved as "Driver Salary" from the wallet pages (they carry an
 *  advanceDate or a settle note). Normal salary payments never count. */
export function isWalletSettlement(e: { category?: string | null; advanceDate?: string | null; note?: string | null }): boolean {
  const c = (e.category || "").toLowerCase();
  if (c === "trip advance return") return true;
  return c === "driver salary" && (!!e.advanceDate || /settled|\[REIM\]|collected from driver|paid to driver/i.test(e.note || ""));
}

export async function getDailyPnL(): Promise<DayPnL[]> {
  const [trips, expenses, bhattas, quotes] = await Promise.all([
    listPublishedTrips(),
    listExpenses(),
    listBhattas(),
    listQuotes(),
  ]);
  const map = new Map<string, DayPnL>();
  const ensure = (key: string) => {
    if (!map.has(key)) {
      map.set(key, {
        date: key,
        revenue: 0,
        cogs: 0,
        grossProfit: 0,
        expenses: 0,
        netProfit: 0,
        tripCount: 0,
      });
    }
    return map.get(key)!;
  };
  for (const t of trips) {
    const day = ensure(toDayKey(t.date));
    day.revenue += Number(t.amount) || 0;
    // Purchase side (COGS): prefer new purchaseQuantity × purchaseRate, else legacy costPerUnit × quantity
    if (t.purchaseQuantity != null && t.purchaseRate != null) {
      day.cogs += Number(t.purchaseQuantity) * Number(t.purchaseRate);
    } else if (t.costPerUnit && t.quantity) {
      day.cogs += Number(t.costPerUnit) * Number(t.quantity);
    }
    day.tripCount += 1;
  }
  for (const q of directInvoices(quotes, trips)) {
    // Invoice dates are plain calendar days — no time-zone shift.
    const day = ensure(q.date.slice(0, 10));
    day.revenue += invoiceRevenue(q);
    day.tripCount += q.items?.length || 0;
  }
  // Credit notes reduce revenue (taxable value) on the credit note date.
  for (const c of creditNotesForPnL(await listCreditNotes(), quotes)) {
    ensure(c.date.slice(0, 10)).revenue -= Number(c.subTotal) || 0;
  }
  for (const e of expenses) {
    if (isWalletOnlyExpense(e)) continue;
    const day = ensure(toDayKey(e.date));
    day.expenses += Number(e.amount) || 0;
  }
  // Driver bhatta/allowance is a dated business expense. Count every entry
  // (pending or paid); add/edit/delete flows update driver_bhattas, so P&L
  // follows automatically on the next sync tick.
  for (const b of bhattas) {
    const day = ensure(toDayKey(b.date));
    day.expenses += Number(b.amount) || 0;
  }
  for (const day of map.values()) {
    day.grossProfit = day.revenue - day.cogs;
    day.netProfit = day.grossProfit - day.expenses;
  }
  return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}

export async function getPnLTotals(): Promise<{
  revenue: number;
  cogs: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
}> {
  const days = await getDailyPnL();
  return days.reduce(
    (acc, d) => ({
      revenue: acc.revenue + d.revenue,
      cogs: acc.cogs + d.cogs,
      grossProfit: acc.grossProfit + d.grossProfit,
      expenses: acc.expenses + d.expenses,
      netProfit: acc.netProfit + d.netProfit,
    }),
    { revenue: 0, cogs: 0, grossProfit: 0, expenses: 0, netProfit: 0 },
  );
}

export type DriverSummary = {
  driver: Driver;
  tripCount: number;
  revenue: number;
  expenses: number;
};

export async function getDriverSummaries(opts?: {
  fromISO?: string;
  toISO?: string;
}): Promise<DriverSummary[]> {
  const [drivers, trips, expenses] = await Promise.all([
    listDrivers(),
    listPublishedTrips(),
    listExpenses(),
  ]);
  // Optional date window — used by Driver Performance quick ranges.
  const from = opts?.fromISO ? new Date(opts.fromISO).getTime() : null;
  const to = opts?.toISO ? new Date(opts.toISO).getTime() : null;
  const inRange = (iso: string) => {
    const ts = new Date(iso).getTime();
    if (isNaN(ts)) return true;
    if (from && ts < from) return false;
    if (to && ts > to) return false;
    return true;
  };
  const scopedTrips = trips.filter((t) => inRange(t.date));
  return drivers.map((d) => {
    const dTrips = scopedTrips.filter((t) => t.driverId === d.id);
    const dExp = expenses.filter((e) => e.driverId === d.id && inRange(e.date || "") && !isWalletOnlyExpense(e));
    // Trip purchase cost (COGS) counts towards the driver's expenses —
    // same formula as the P&L: purchaseQuantity × purchaseRate, else
    // legacy costPerUnit × quantity.
    const tripPurchases = dTrips.reduce((s, t) => {
      if (t.purchaseQuantity != null && t.purchaseRate != null) {
        return s + Number(t.purchaseQuantity) * Number(t.purchaseRate);
      }
      if (t.costPerUnit != null && t.quantity != null) {
        return s + Number(t.costPerUnit) * Number(t.quantity);
      }
      return s;
    }, 0);
    return {
      driver: d,
      tripCount: dTrips.length,
      revenue: dTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0),
      expenses:
        dExp.reduce((s, e) => s + (Number(e.amount) || 0), 0) + tripPurchases,
    };
  });
}

/**
 * Per-vehicle ROI aggregate used by the Vehicle ROI dashboard.
 *   revenue  = sum of trip.amount (sale side)
 *   cogs     = sum of purchaseQty × purchaseRate (or legacy fallback)
 *   netProfit = revenue - cogs (business expenses aren't attributable
 *               to a single vehicle in the current schema, so they're
 *               left out on purpose — the P&L page still reflects them).
 *   lastTripDate = ISO of the vehicle's most recent trip (or null)
 *   idleDays = whole days between last trip and today; null if none
 */
export type VehicleSummary = {
  vehicle: Vehicle;
  tripCount: number;
  revenue: number;
  cogs: number;
  netProfit: number;
  lastTripDate: string | null;
  idleDays: number | null;
};

export async function getVehicleSummaries(opts?: {
  fromISO?: string;
  toISO?: string;
}): Promise<VehicleSummary[]> {
  const [vehicles, trips] = await Promise.all([
    listVehicles(),
    listPublishedTrips(),
  ]);
  // Optional date window — used by the ROI dashboard's Filter sheet.
  const from = opts?.fromISO ? new Date(opts.fromISO).getTime() : null;
  const to = opts?.toISO ? new Date(opts.toISO).getTime() : null;
  const inRange = (t: Trip) => {
    const ts = new Date(t.date).getTime();
    if (isNaN(ts)) return true;
    if (from && ts < from) return false;
    if (to && ts > to) return false;
    return true;
  };
  const scoped = trips.filter(inRange);
  const now = Date.now();
  return vehicles.map((v) => {
    const vTrips = scoped.filter((t) => t.vehicleId === v.id);
    const revenue = vTrips.reduce(
      (s, t) => s + (Number(t.amount) || 0),
      0,
    );
    const cogs = vTrips.reduce((s, t) => {
      if (t.purchaseQuantity != null && t.purchaseRate != null) {
        return s + Number(t.purchaseQuantity) * Number(t.purchaseRate);
      }
      if (t.costPerUnit != null && t.quantity != null) {
        return s + Number(t.costPerUnit) * Number(t.quantity);
      }
      return s;
    }, 0);
    const netProfit = revenue - cogs;
    // Newest trip → idle days
    let lastTripDate: string | null = null;
    for (const t of vTrips) {
      if (!lastTripDate || t.date > lastTripDate) lastTripDate = t.date;
    }
    let idleDays: number | null = null;
    if (lastTripDate) {
      const d = new Date(lastTripDate);
      if (!isNaN(d.getTime())) {
        const diffMs = now - d.getTime();
        idleDays = Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
      }
    }
    return {
      vehicle: v,
      tripCount: vTrips.length,
      revenue,
      cogs,
      netProfit,
      lastTripDate,
      idleDays,
    };
  });
}

// ------------------ Seed ------------------
export async function seedIfEmpty(): Promise<void> {
  const seeded = await AsyncStorage.getItem(K.seeded);
  if (seeded) return;
  const [customers, materials, vehicles] = await Promise.all([
    listCustomers(),
    listMaterials(),
    listVehicles(),
  ]);
  if (customers.length === 0 && materials.length === 0 && vehicles.length === 0) {
    const defaultMaterials: Material[] = [
      { id: uid(), name: "M.Sand" },
      { id: uid(), name: "P.Sand" },
      { id: uid(), name: "20MM Aggregate" },
      { id: uid(), name: "40MM Aggregate" },
      { id: uid(), name: "6MM Aggregate" },
    ];
    const defaultVehicles: Vehicle[] = [
      { id: uid(), number: "TS08UJ7417" },
      { id: uid(), number: "AP16BC1234" },
    ];
    await writeList(K.materials, defaultMaterials);
    await writeList(K.vehicles, defaultVehicles);
  }
  await AsyncStorage.setItem(K.seeded, "1");
}

// ------------------ Utils ------------------
/** ₹ amount without ".00" for whole rupees; decimals only when real. */
export function formatAmt(n: number): string {
  const abs = Math.abs(n);
  const frac = Math.abs(abs - Math.round(abs)) > 0.004;
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: frac ? 2 : 0,
    maximumFractionDigits: frac ? 2 : 0,
  });
  return `${n < 0 ? "-" : ""}₹${formatted}`;
}

export function formatCurrency(n: number): string {
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n < 0 ? "-" : ""}₹${formatted}`;
}

/** Display invoice numbers compactly: "INV-000008" → "INV-008".
 *  Non-standard formats pass through unchanged. */
export function formatInvNo(n: string): string {
  const m = (n || "").match(/^\s*INV-?\s*0*(\d+)\s*$/i);
  if (!m) return n;
  return `INV-${String(parseInt(m[1], 10)).padStart(3, "0")}`;
}

/** Display DC serials with at least two digits (client spec, Oct 2026):
 *  "1" → "01", "9" → "09", "10" → "10", "946" → "946". This is a
 *  DISPLAY-ONLY format — stored values are never rewritten, so old
 *  trips, invoices and statements keep their original numbers.
 *  Non-numeric values pass through unchanged; empty stays empty. */
export function formatDcNo(dcNo?: string | null): string {
  const s = String(dcNo ?? "").trim();
  if (!s) return "";
  return /^\d+$/.test(s) ? s.padStart(3, "0") : s;
}

/** Local-calendar day key ("YYYY-MM-DD") for any stored date value.
 *  Trips/expenses store ISO timestamps (UTC); plain string-slicing would
 *  use the UTC date, but every screen in the app thinks in LOCAL days
 *  (e.g. 2026-10-05T18:30:00Z IS 06-10-2026 in IST). Always group by
 *  this key, never by a raw slice. (Oct 2026 advance-date fix.) */
export function dayKeyOf(v?: string | null): string {
  if (!v) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  if (isNaN(d.getTime())) return v.slice(0, 10);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export { formatDate, formatDateTime, formatDateRange, formatMonthYear } from "./dateFormat";

export const _uid = uid;
// ------------------ Data Backup (JSON export) ------------------
export async function exportAllData(): Promise<{
  meta: { version: number; exportedAt: string; app: string };
  customers: Customer[];
  materials: Material[];
  vehicles: Vehicle[];
  drivers: Driver[];
  trips: Trip[];
  payments: Payment[];
  expenses: Expense[];
  attendances: Attendance[];
  quotes: QuoteRecord[];
}> {
  const [
    customers,
    materials,
    vehicles,
    drivers,
    trips,
    payments,
    expenses,
    attendances,
    quotes,
  ] = await Promise.all([
    readList<Customer>(K.customers),
    readList<Material>(K.materials),
    readList<Vehicle>(K.vehicles),
    readList<Driver>(K.drivers),
    readList<Trip>(K.trips),
    readList<Payment>(K.payments),
    readList<Expense>(K.expenses),
    readList<Attendance>(K.attendances),
    readList<QuoteRecord>(K.quotes),
  ]);
  return {
    meta: {
      version: 1,
      exportedAt: new Date().toISOString(),
      app: "LoadMaster Ledger",
    },
    customers,
    materials,
    vehicles,
    drivers,
    trips,
    payments,
    expenses,
    attendances,
    quotes,
  };
}



// ------------------ Users & Session ------------------
function normalizePhone(p: string): string {
  return (p || "").replace(/\D/g, "");
}

export async function listUsers(): Promise<User[]> {
  return readList<User>(K.users);
}

/** Returns all Admin users (excluding super_admins & supervisors). */
export async function listAdmins(): Promise<User[]> {
  const list = await listUsers();
  return list.filter((u) => u.role === "admin" && !u.disabled);
}

/** Admins that self-registered via OTP and are waiting for Super Admin
 *  approval. Used for the notification badge on Home + a dedicated section
 *  on the Notifications screen. */
export async function listPendingAdmins(): Promise<User[]> {
  const list = await listUsers();
  const cached = list.filter(
    (u) => u.role === "admin" && (u.status || "active") === "pending",
  );
  if (!cached.length) return cached; // only the Super Admin ever has any
  try {
    // Server re-checks payments → paid Admins drop out immediately.
    const { apiPendingAdmins } = await import("./api");
    return (await apiPendingAdmins()).items as User[];
  } catch {
    return cached; // offline
  }
}

export async function getUserById(id: string): Promise<User | undefined> {
  const list = await listUsers();
  return list.find((u) => u.id === id);
}

export async function getUserByPhone(phone: string): Promise<User | undefined> {
  const list = await listUsers();
  const p = normalizePhone(phone);
  return list.find((u) => normalizePhone(u.phone) === p);
}

export async function hasAnyUser(): Promise<boolean> {
  const list = await listUsers();
  return list.length > 0;
}

export async function addUser(input: {
  name: string;
  phone: string;
  pin: string;
  role: UserRole;
  permissions?: UserPermissions;
  securityQuestion?: string;
  securityAnswer?: string;
  createdBy?: string | null;
  status?: "active" | "pending" | "rejected";
  gmail?: string;
  businessName?: string;
  /** For role="driver" — links the User back to the Driver record so
   *  the driver-dashboard can load their profile / assigned trips. */
  driverId?: string;
  requestedPlan?: string;
  businessType?: string;
}): Promise<User> {
  const list = await listUsers();
  const p = normalizePhone(input.phone);
  // Only ONE Super Admin ever. Reject early on the client.
  if (
    input.role === "super_admin" &&
    list.some((u) => u.role === "super_admin")
  ) {
    throw new Error(
      "A Super Admin already exists. Only one Super Admin is allowed.",
    );
  }
  // Cross-role phone uniqueness
  if (list.some((u) => normalizePhone(u.phone) === p)) {
    throw new Error("A user with this phone already exists");
  }
  // PINs need not be unique — the phone number identifies the account.
  const q = (input.securityQuestion || "").trim() || undefined;
  const a = (input.securityAnswer || "").trim();
  // Store BOTH the plaintext PIN (so Super Admins can view it in the
  // Users editor) and its bcrypt hash (so offline sign-in remains
  // secure). The server persists both fields too.
  const pinPlain = input.pin.trim();
  const pinHashed = hashPinLocal(pinPlain);
  const u: User = {
    id: uid(),
    name: input.name.trim(),
    phone: input.phone.trim(),
    pin: pinPlain,
    pinHash: pinHashed,
    role: input.role,
    createdAt: new Date().toISOString(),
    disabled: false,
    // Track the creator so an Admin can see the supervisors they added.
    createdBy: input.createdBy ?? null,
    permissions:
      input.permissions ||
      (input.role === "supervisor"
        ? { ...DEFAULT_SUPERVISOR_PERMISSIONS }
        : undefined),
    securityQuestion: q,
    status: input.status || "active",
    gmail: input.gmail ? input.gmail.trim().toLowerCase() : undefined,
    businessName: input.businessName ? input.businessName.trim() : undefined,
    driverId: input.driverId || undefined,
    requestedPlan: (input.requestedPlan as any) || undefined,
    ...(input.businessType ? { businessType: input.businessType } : {}),
  } as User;
  // Push to backend FIRST — if it rejects (dup phone / another Super Admin
  // exists on the server that this device hasn't pulled yet), surface the
  // error and DO NOT persist locally.
  try {
    await pushEntitySync("users", {
      ...u,
      // Also send the plaintext PIN so the backend can enforce the
      // "one PIN per role" uniqueness rule (impossible from a hash
      // alone). Backend re-hashes; the plaintext is dropped after
      // insertion.
      pin: pinPlain,
      securityAnswer: q && a ? a : undefined,
    });
  } catch (err: any) {
    // If it's a network / offline error, fall through and store locally.
    // If it's a semantic 400 from the server, propagate it.
    const msg = String(err?.message || "");
    if (
      msg.includes("already exists") ||
      msg.includes("Super Admin") ||
      msg.includes("uses this password") ||
      msg.includes("Free Trial") ||
      msg.includes("Invalid plan")
    ) {
      throw new Error(msg);
    }
    // Otherwise (offline), just log & keep local.
    console.log("[store] addUser server sync failed (offline?)", msg);
  }
  list.push(u);
  await writeList(K.users, list);
  return u;
}

export async function updateUser(
  id: string,
  patch: Partial<Omit<User, "id" | "createdAt">>,
): Promise<void> {
  const list = await listUsers();
  const target = list.find((u) => u.id === id);
  if (!target) return;
  // If the patch changes the PIN, hash locally so the cached record
  // matches what the backend will store (PINs need not be unique).
  let pinPlainForWire: string | undefined;
  const localPatch: Record<string, any> = { ...patch };
  if (typeof patch.pin === "string" && patch.pin.trim()) {
    const newPinPlain = patch.pin.trim();
    pinPlainForWire = newPinPlain;
    localPatch.pinHash = hashPinLocal(newPinPlain);
    // Retain the plaintext locally too — Super Admins can view it in
    // the Users editor to help staff recover a forgotten PIN.
    localPatch.pin = newPinPlain;
  }
  const next = list.map((u) => (u.id === id ? { ...u, ...localPatch } : u));
  await writeList(K.users, next);
  // Push to backend. If it rejects with a semantic 400 (dup phone / dup
  // pin), roll back the local mutation and re-throw so the UI can surface
  // an inline error. Silent failures (offline / network) keep the local
  // write so the app stays usable.
  try {
    // Send `pin` (plaintext) on the wire when the PIN changed so the
    // backend can enforce uniqueness; omit it otherwise. We also send
    // `pinHash` so an offline backend still has *something* to store.
    const wirePatch: Record<string, any> = { ...patch };
    if (pinPlainForWire) {
      wirePatch.pin = pinPlainForWire;
      wirePatch.pinHash = localPatch.pinHash;
    }
    await pushUpdate("users", id, wirePatch);
  } catch (err: any) {
    await writeList(K.users, list); // rollback
    throw err;
  }

  // CASCADE: if an admin's permissions changed, re-clip every supervisor
  // under that admin so a supervisor never has more access than their
  // parent. This enforces the hierarchy on every device that receives
  // the update.
  const updatedUser = next.find((u) => u.id === id);
  if (
    updatedUser?.role === "admin" &&
    Object.prototype.hasOwnProperty.call(patch, "permissions")
  ) {
    const { clipSupervisorPermissions } = await import("./types");
    const cascadeList = await listUsers();
    for (const sup of cascadeList) {
      if (sup.role !== "supervisor" || sup.createdBy !== id) continue;
      const clipped = clipSupervisorPermissions(
        sup.permissions,
        updatedUser.permissions,
      );
      // Skip write when nothing actually changed.
      const before = JSON.stringify(sup.permissions || {});
      const after = JSON.stringify(clipped);
      if (before === after) continue;
      const cascadePatch = {
        permissions: clipped,
        updatedAt: new Date().toISOString(),
      } as Partial<User>;
      const afterList = cascadeList.map((u) =>
        u.id === sup.id ? { ...u, ...cascadePatch } : u,
      );
      await writeList(K.users, afterList);
      pushUpdate("users", sup.id, cascadePatch);
    }
  }
}

export async function deleteUser(id: string): Promise<void> {
  const list = await listUsers();
  await writeList(
    K.users,
    list.filter((u) => u.id !== id),
  );
  pushDelete("users", id);
  // if the deleted user was signed in, clear session
  const sess = await getSessionUserId();
  if (sess === id) await signOut();
}

// Session
export async function getSessionUserId(): Promise<string | null> {
  return AsyncStorage.getItem(K.session);
}
export async function getCurrentUser(): Promise<User | null> {
  const id = await getSessionUserId();
  if (!id) return null;
  // Boot path (client report, Oct 2026 — PIN gate never appeared on
  // APK/Expo Go): the signed-in user was resolved by scanning the WHOLE
  // `gsm:users` blob. On Android, AsyncStorage is SQLite-backed and a
  // single oversized value throws "Row too big to fit into CursorWindow"
  // on read — the throw nulled the session and every cold start landed
  // on the full Login screen. The web preview (localStorage) never hit
  // the limit, which is why it only broke on native.
  //
  // Fix: sign-in also persists a tiny self-contained session snapshot
  // under its own key. Boot trusts the users list when it is readable
  // and authoritative, and falls back to the snapshot when the list is
  // unreadable or simply not synced yet (empty).
  let list: User[] | null = null;
  try {
    list = await listUsers();
  } catch {
    list = null; // storage read failed (e.g. Android CursorWindow)
  }
  if (list) {
    const found = list.find((u) => u.id === id);
    if (found) {
      // Keep the snapshot fresh so the next boot's fallback is current.
      AsyncStorage.setItem(K.sessionUser, JSON.stringify(found)).catch(
        () => {},
      );
      return found;
    }
    if (list.length > 0) {
      // Signed into ANOTHER business on this device: the cached list
      // still holds the old business's users. Trust the fresh sign-in
      // snapshot when none of its business is in the list (it re-syncs).
      try {
        const snap = await AsyncStorage.getItem(K.sessionUser);
        const s = snap ? (JSON.parse(snap) as User) : null;
        const tenant = s?.role === "admin" || s?.role === "super_admin" ? s?.id : s?.createdBy || s?.id;
        if (s?.id === id && !list.some((u) => u.id === tenant || u.createdBy === tenant)) return s;
      } catch {
        /* snapshot unreadable */
      }
      // The list is readable and populated but no longer contains this
      // user — the account was genuinely removed. End the session.
      return null;
    }
    // Empty list = not synced yet on this install — fall through to the
    // snapshot instead of falsely concluding "no session".
  }
  try {
    const snap = await AsyncStorage.getItem(K.sessionUser);
    if (snap) {
      const u = JSON.parse(snap) as User;
      if (u?.id === id) return u;
    }
  } catch {
    /* snapshot unreadable */
  }
  return null;
}

/**
 * Returns the "admin scope" for the currently signed-in user. All business
 * entities (customers, trips, payments, drivers, expenses, attendance,
 * materials, vehicles, quotes) are namespaced by this value:
 *   - super_admin → null (sees & writes without a namespace filter — sees everything)
 *   - admin       → their own user id (owns their tenant)
 *   - supervisor  → their creator's admin id (writes into that admin's tenant)
 */
export async function getMyAdminScope(): Promise<string | null> {
  const u = await getCurrentUser();
  if (!u) return null;
  if (u.role === "super_admin") {
    // Super admin can switch into a specific Admin's tenant to view & manage
    // that Admin's data. When nothing is selected, they see everything.
    const active = await AsyncStorage.getItem(K.activeTenant);
    return active || null;
  }
  if (u.role === "admin") return u.id;
  // supervisor OR driver — both inherit from their creator (the admin
  // who registered them). Drivers are further restricted at the UI
  // layer (they only see their own assigned trips on the dashboard).
  return u.createdBy || null;
}

/** Returns the current "managed tenant" id for the super admin (if any). */
export async function getActiveTenantId(): Promise<string | null> {
  const u = await getCurrentUser();
  if (!u || u.role !== "super_admin") return null;
  return (await AsyncStorage.getItem(K.activeTenant)) || null;
}

/**
 * Super admin only: pick which Admin's tenant to view/write into. Pass null
 * to go back to the "All Tenants" global view.
 */
export async function setActiveTenantId(id: string | null): Promise<void> {
  const u = await getCurrentUser();
  if (!u || u.role !== "super_admin") return;
  if (id) {
    await AsyncStorage.setItem(K.activeTenant, id);
  } else {
    await AsyncStorage.removeItem(K.activeTenant);
  }
}

function filterByAdminScope<T extends { adminId?: string | null }>(
  list: T[],
  scope: string | null,
): T[] {
  if (scope === null) return list; // super admin sees everything (incl. legacy)
  return list.filter((row) => row.adminId === scope);
}
export async function signIn(
  phone: string,
  pin: string,
): Promise<User> {
  const u = await verifyLogin(phone, pin);
  await commitSignIn(u);
  return u;
}

/**
 * Same checks as {@link signIn} — phone / PIN / lockout / status /
 * disabled — but does NOT create a session. Used by the Super Admin
 * 2FA flow so we can pause between validating credentials and actually
 * signing in.
 */
export async function verifyLogin(
  phone: string,
  pin: string,
): Promise<User> {
  const normalizedPhone = normalizePhone(phone);
  const trimmedPin = pin.trim();
  // Lockout check FIRST — before we even look at the users table. This
  // is the actual brute-force gate (offline signIn can't reach the
  // backend rate limiter).
  const lockRemainingMs = await _lockoutRemaining(normalizedPhone);
  if (lockRemainingMs > 0) {
    const mins = Math.max(1, Math.ceil(lockRemainingMs / 60000));
    throw new Error(
      `Too many failed attempts. Try again in ~${mins} min.`,
    );
  }
  const u = await getUserByPhone(phone);
  // Deny if phone unknown OR pin doesn't match — do NOT reveal which one is wrong.
  if (!u || !verifyPinLocal(trimmedPin, u)) {
    await _recordLoginFail(normalizedPhone);
    const nowRemainingMs = await _lockoutRemaining(normalizedPhone);
    if (nowRemainingMs > 0) {
      const mins = Math.max(1, Math.ceil(nowRemainingMs / 60000));
      throw new Error(
        `Too many failed attempts. Try again in ~${mins} min.`,
      );
    }
    throw new Error("Phone number and PIN do not match");
  }
  const st = (u.status || "active").toLowerCase();
  if (st === "pending") {
    throw new Error(
      "Your account is awaiting Super Admin approval. Please try again once activated.",
    );
  }
  if (st === "rejected") {
    throw new Error(
      "This registration was not approved. Please contact the Super Admin.",
    );
  }
  if (u.disabled) {
    throw new Error("This account is disabled. Contact your admin.");
  }
  return u;
}

/**
 * Marks the user as signed in: writes the session pointer and clears
 * the lockout counter. Call this AFTER 2FA (if any) succeeds.
 */
export async function commitSignIn(u: User): Promise<void> {
  await _clearLoginFails(normalizePhone(u.phone));
  await AsyncStorage.setItem(K.session, u.id);
  // Tiny self-contained snapshot for the native boot path — see
  // getCurrentUser(). Own key ⇒ immune to the users-blob read limits.
  await AsyncStorage.setItem(K.sessionUser, JSON.stringify(u));
  // This device has a signed-in account → later launches open Login,
  // not Registration.
  await AsyncStorage.setItem(HAS_ACCOUNT_KEY, "1");
}

const HAS_ACCOUNT_KEY = "gsm:has_account";
/** First launch on this install (never signed in here) → show
 *  Registration instead of Login. */
export async function isFirstLaunch(): Promise<boolean> {
  const [flag, lastPhone] = await Promise.all([
    AsyncStorage.getItem(HAS_ACCOUNT_KEY),
    AsyncStorage.getItem("gsm:last_login_phone"),
  ]);
  return !flag && !lastPhone;
}
export async function signInByRole(
  role: UserRole,
  pin: string,
): Promise<User> {
  const list = await listUsers();
  const trimmed = pin.trim();
  const match = list.find(
    (u) => u.role === role && verifyPinLocal(trimmed, u) && !u.disabled,
  );
  if (!match) {
    // Distinguish disabled vs wrong pin for better UX
    const disabled = list.find(
      (u) => u.role === role && verifyPinLocal(trimmed, u) && u.disabled,
    );
    if (disabled) {
      throw new Error("This account is disabled. Contact your admin.");
    }
    throw new Error("Incorrect password for the selected role");
  }
  await AsyncStorage.setItem(K.session, match.id);
  await AsyncStorage.setItem(K.sessionUser, JSON.stringify(match));
  return match;
}

export async function setUserDisabled(id: string, disabled: boolean): Promise<void> {
  await updateUser(id, { disabled } as any);
  if (disabled) {
    const sess = await getSessionUserId();
    if (sess === id) await signOut();
  }
}

/**
 * Change a user's subscription via the dedicated backend endpoint. Actions:
 *   - "assign" / "change" / "renew": set the plan starting NOW.
 *   - "extend": add another plan-worth of days to the current expiry.
 *   - "toggle_auto": flip / set the auto-disable-on-expiry flag.
 * Refreshes the local user cache from the server response so every device
 * reads the same expiry/remaining-days as the source of truth.
 */
export async function updateUserSubscription(
  id: string,
  body: {
    action: "assign" | "change" | "extend" | "renew" | "toggle_auto";
    plan?: string;
    autoDisable?: boolean;
    reason?: string;
    paymentStatus?: string;
    paymentAmount?: number;
    paymentDate?: string;
    paymentMode?: string;
    paymentRef?: string;
  },
): Promise<User> {
  const { apiUpdateUserSubscription } = await import("./api");
  const updated = await apiUpdateUserSubscription(id, body);
  const list = await listUsers();
  const next = list.map((u) => (u.id === id ? { ...u, ...updated } : u));
  await writeList(K.users, next);
  return updated as User;
}

export async function signOut(): Promise<void> {
  await AsyncStorage.removeItem(K.session);
  await AsyncStorage.removeItem(K.sessionUser);
  await setSessionToken(null);
  // The device refresh credential is kept on purpose: a later offline PIN
  // sign-in uses it to silently get a server session once back online.
  setApiSession(null);
}

// ------------------ Supervisor Advance & Expense Ledger ------------------

/**
 * Ledger entries (advances + settlements) live in `supervisor_ledger`.
 * Trip purchases and expenses that consumed the advance are read from the
 * existing `trips` and `expenses` collections so history is never rewritten
 * and the same source powers every screen.
 */
export async function listSupervisorLedgerEntries(): Promise<SupervisorLedgerEntry[]> {
  const list = await readList<SupervisorLedgerEntry>(K.supervisorLedger);
  const scope = await getMyAdminScope();
  return filterByAdminScope(list as any, scope) as SupervisorLedgerEntry[];
}

async function listAllSupervisorLedgerRaw(): Promise<SupervisorLedgerEntry[]> {
  return readList<SupervisorLedgerEntry>(K.supervisorLedger);
}

async function addSupervisorLedgerEntry(input: {
  supervisorId: string;
  type: SupervisorLedgerType;
  amount: number;
  date: string;
  note?: string;
  receivedBy?: string;
  paymentMethod?: string;
  advanceDate?: string;
  givenBy?: string;
  txnRef?: string;
}): Promise<SupervisorLedgerEntry> {
  const list = await listAllSupervisorLedgerRaw();
  const scope = await getMyAdminScope();
  const me = await getCurrentUser();
  const row: SupervisorLedgerEntry = {
    id: uid(),
    adminId: scope,
    supervisorId: input.supervisorId,
    type: input.type,
    amount: input.amount,
    date: input.date,
    note: input.note || "",
    receivedBy: input.receivedBy || null,
    paymentMethod: input.paymentMethod || null,
    advanceDate: input.advanceDate || null,
    givenBy: input.givenBy || null,
    txnRef: input.txnRef || null,
    createdByUserId: me?.id || null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  list.unshift(row);
  await writeList(K.supervisorLedger, list);
  pushEntity("supervisor_ledger", row);
  return row;
}

export async function addSupervisorAdvance(
  supervisorId: string,
  amount: number,
  optsOrNote?:
    | string
    | {
        note?: string;
        date?: string;
        paymentMethod?: string;
        givenBy?: string;
        txnRef?: string;
      },
  date?: string,
): Promise<SupervisorLedgerEntry> {
  // Support both the legacy positional signature (note, date) and the
  // new options object so existing call-sites keep working while newer
  // ones can pass a payment method.
  const opts =
    typeof optsOrNote === "string" || optsOrNote == null
      ? { note: optsOrNote as string | undefined, date }
      : optsOrNote;
  return addSupervisorLedgerEntry({
    supervisorId,
    type: "advance",
    amount,
    date: opts.date || date || new Date().toISOString().slice(0, 10),
    note: opts.note,
    paymentMethod: opts.paymentMethod,
    givenBy: opts.givenBy,
    txnRef: opts.txnRef,
  });
}

export async function addSupervisorSettlement(
  supervisorId: string,
  amount: number,
  opts?: {
    note?: string;
    date?: string;
    receivedBy?: string;
    paymentMethod?: string;
    // The date-wise advance section (YYYY-MM-DD) this settlement
    // belongs to — keeps the entry inside that card on the ledger
    // page even when the settlement date itself differs.
    advanceDate?: string;
  },
): Promise<SupervisorLedgerEntry> {
  return addSupervisorLedgerEntry({
    supervisorId,
    type: "settlement",
    amount,
    date: opts?.date || new Date().toISOString().slice(0, 10),
    note: opts?.note,
    receivedBy: opts?.receivedBy,
    paymentMethod: opts?.paymentMethod,
    advanceDate: opts?.advanceDate,
  });
}

/** A single row shown in the transaction timeline. Kind is derived from the
 *  underlying source (advance/settlement rows, trip purchases, or expenses). */
export type SupervisorLedgerRow = {
  id: string;
  kind: "advance" | "trip" | "expense" | "settlement";
  date: string; // YYYY-MM-DD
  amount: number; // negative for debits (trip/expense/settlement)
  label: string;
  note?: string;
  createdAt: string;
  paymentMethod?: string | null;
  // Who physically handed over the money (admin / supervisor / free
  // text) — captured by the Give Advance popup, shown on payment rows.
  givenBy?: string | null;
  // For settlement rows: the date-wise advance section this settlement
  // belongs to (set when settled from a section SETTLE button), so the
  // card keeps it even when the settlement's own date differs.
  advanceDate?: string | null;
  // Diesel/Fuel bill photo carried through from the expense row so the
  // ledger can show a tappable thumbnail (Oct 2026).
  billPhoto?: string | null;
};

/**
 * Update an existing supervisor_ledger entry (advance or settlement)
 * both locally and on the backend. Only the fields present on the
 * SupervisorLedgerEntry model can be changed: type, amount, date,
 * note, paymentMethod. `amount` is stored as a magnitude — the sign
 * comes from `type` at read time inside getSupervisorBalance.
 */
export async function updateSupervisorLedgerEntry(
  id: string,
  patch: {
    type?: SupervisorLedgerType;
    amount?: number;
    date?: string;
    note?: string;
    paymentMethod?: string | null;
  },
): Promise<void> {
  const list = await listAllSupervisorLedgerRaw();
  const idx = list.findIndex((l) => l.id === id);
  if (idx === -1) return;
  const now = new Date().toISOString();
  const next = {
    ...list[idx],
    ...patch,
    updatedAt: now,
  } as SupervisorLedgerEntry;
  list[idx] = next;
  await writeList(K.supervisorLedger, list);
  // Push to backend but don't block the caller — the local write is
  // the source of truth for the immediate UI response. If the backend
  // still doesn't have this row (e.g. the device was offline when it
  // was first created), the update falls through silently and the row
  // will re-post on the next full sync.
  try {
    await pushUpdate("supervisor_ledger", id, {
      type: next.type,
      amount: next.amount,
      date: next.date,
      note: next.note || "",
      paymentMethod: next.paymentMethod ?? null,
      updatedAt: now,
    });
  } catch (e: any) {
    const msg = String(e?.message || "");
    if (/not found/i.test(msg)) {
      // Row was offline-only — try to seed it on the backend so
      // future edits succeed too.
      try {
        await pushEntity("supervisor_ledger", next);
      } catch {
        /* ignore — will retry on next sync */
      }
    } else {
      throw e;
    }
  }
}

/** Soft-delete a single supervisor_ledger entry (advance/settlement). */
export async function deleteSupervisorLedgerEntry(id: string): Promise<void> {
  const list = await listAllSupervisorLedgerRaw();
  const next = list.filter((l) => l.id !== id);
  await writeList(K.supervisorLedger, next);
  await pushDelete("supervisor_ledger", id);
}

/**
 * Clear every supervisor_ledger row (advance/settlement) for the given
 * supervisor on a specific YYYY-MM-DD. Returns the removed entries so
 * callers can offer an Undo affordance (see restoreSupervisorLedgerEntries).
 * Trips and expenses are left untouched — they belong to their own
 * ledgers and are edited/deleted via the trips / expenses pages.
 */
export async function clearSupervisorLedgerForDay(
  supervisorId: string,
  isoDate: string,
): Promise<SupervisorLedgerEntry[]> {
  const day = (isoDate || "").slice(0, 10);
  const list = await listAllSupervisorLedgerRaw();
  const kept: SupervisorLedgerEntry[] = [];
  const removed: SupervisorLedgerEntry[] = [];
  for (const l of list) {
    const match =
      l.supervisorId === supervisorId &&
      (l.date || l.createdAt || "").slice(0, 10) === day;
    if (match) removed.push(l);
    else kept.push(l);
  }
  if (removed.length === 0) return [];
  await writeList(K.supervisorLedger, kept);
  // Fire deletes on the backend so other devices see the clear too.
  // Any offline device will re-sync deletions on next pull.
  for (const r of removed) {
    await pushDelete("supervisor_ledger", r.id);
  }
  return removed;
}

/**
 * Restore previously-cleared supervisor_ledger entries. Used by the
 * "Undo" affordance shown after Clear-day. Rows are re-inserted
 * locally and re-pushed to the backend as new entities (the original
 * ids are preserved so PDFs / references stay consistent).
 */
export async function restoreSupervisorLedgerEntries(
  entries: SupervisorLedgerEntry[],
): Promise<void> {
  if (!entries.length) return;
  const list = await listAllSupervisorLedgerRaw();
  const byId = new Map(list.map((l) => [l.id, l] as const));
  for (const e of entries) {
    byId.set(e.id, e);
  }
  await writeList(K.supervisorLedger, Array.from(byId.values()));
  for (const e of entries) {
    try {
      await pushEntity("supervisor_ledger", e);
    } catch {
      /* ignore — retry on next sync */
    }
  }
}


/** Compute a supervisor's advance snapshot including live totals from
 *  trips (purchase side) and expenses. */
export async function getSupervisorBalance(supervisorId: string): Promise<{
  supervisorId: string;
  totalAdvance: number;
  totalExpenses: number;
  totalTrips: number;
  totalOtherExpenses: number;
  totalDiesel: number;
  totalSettled: number;
  todayExpenses: number;
  remaining: number;
  rows: SupervisorLedgerRow[];
}> {
  const ledger = (await listAllSupervisorLedgerRaw()).filter(
    (l) => l.supervisorId === supervisorId,
  );
  const trips = (await readList<Trip>(K.trips)).filter(
    (t) =>
      t.createdByUserId === supervisorId &&
      (t.purchaseQuantity || 0) > 0 &&
      (t.purchaseRate || 0) > 0 &&
      // "admin_paid" trips are paid by the admin directly, so they do
      // NOT count against the supervisor's advance balance. Trips
      // pinned to a DRIVER's wallet (advanceWalletDriverId) deduct
      // there instead — never double-counted here.
      t.paymentSource !== "admin_paid" &&
      !t.advanceWalletDriverId,
  );
  const expenses = (await readList<Expense>(K.expenses)).filter(
    (e) =>
      e.createdByUserId === supervisorId &&
      // Symmetry with trips — expenses paid directly by the admin do
      // NOT count against the supervisor's advance balance.
      e.paymentSource !== "admin_paid",
  );

  // ── Advance-linked wallet rule (client rule, Oct 2026) ───────────
  // A wallet only exists while it has advance rows. Expenses, trip
  // purchases and settlements count ONLY when their date carries a
  // live advance — the exact date-strict linking the date-wise advance
  // cards already use. Deleting an advance therefore makes the ledger
  // fresh: every hero cell reads ₹0.00 and records from a cleared
  // advance never drag the balance negative.
  const advanceDates = new Set(
    ledger
      .filter((l) => l.type === "advance")
      .map((l) => dayKeyOf(l.date || l.createdAt)),
  );
  const isLinked = (d?: string | null) =>
    !!d && advanceDates.has(dayKeyOf(d));
  const linkedTrips = trips.filter((t) => isLinked(t.date));
  const linkedExpenses = expenses.filter((e) => isLinked(e.date));
  const linkedSettlements = ledger.filter(
    (l) =>
      l.type === "settlement" &&
      isLinked(l.advanceDate || l.date || l.createdAt),
  );

  const totalAdvance = ledger
    .filter((l) => l.type === "advance")
    .reduce((s, l) => s + (l.amount || 0), 0);
  // Settlements are signed by note tag:
  //   note starts with "[REIM]" → Owner PAID money to the Driver/
  //     Supervisor (section was in the red). Counts as a NEGATIVE
  //     settlement so remaining moves UP toward ₹0.
  //   anything else           → Driver/Supervisor RETURNED money to
  //     the Owner. Positive settlement, remaining moves DOWN.
  // The ledger row itself always stores a positive magnitude.
  const totalSettled = linkedSettlements.reduce(
    (s, l) =>
      s +
      ((l.note || "").trim().startsWith("[REIM]") ? -1 : 1) *
        (l.amount || 0),
    0,
  );
  const totalTrips = linkedTrips.reduce(
    (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
    0,
  );
  const totalDiesel = linkedExpenses
    .filter((e) => /diesel|fuel/i.test(e.category || ""))
    .reduce((s, e) => s + (e.amount || 0), 0);
  const totalOtherExpenses = linkedExpenses
    .filter((e) => !/diesel|fuel/i.test(e.category || ""))
    .reduce((s, e) => s + (e.amount || 0), 0);
  const totalExpenses = totalTrips + totalDiesel + totalOtherExpenses;
  const remaining = totalAdvance - totalExpenses - totalSettled;

  // "Today" is the LOCAL calendar day (never the UTC date).
  const today = dayKeyOf(new Date().toISOString());
  const isToday = (d: string) => dayKeyOf(d) === today;
  const todayExpenses =
    linkedTrips
      .filter((t) => isToday(t.date))
      .reduce(
        (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
        0,
      ) +
    linkedExpenses
      .filter((e) => isToday(e.date))
      .reduce((s, e) => s + (e.amount || 0), 0);

  // Build a unified transaction feed.
  const rows: SupervisorLedgerRow[] = [];
  for (const l of ledger) {
    rows.push({
      id: `L:${l.id}`,
      kind: l.type,
      date: dayKeyOf(l.date || l.createdAt),
      amount: l.type === "advance" ? l.amount : -l.amount,
      label:
        l.type === "advance"
          ? "Advance received"
          : "Balance returned / settled",
      note: l.note,
      createdAt: l.createdAt,
      paymentMethod: l.paymentMethod || null,
      givenBy: l.givenBy || null,
      advanceDate: l.advanceDate || null,
    });
  }
  for (const t of trips) {
    const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
    rows.push({
      id: `T:${t.id}`,
      kind: "trip",
      date: dayKeyOf(t.date),
      amount: -amt,
      label: `Trip purchase  DC ${formatDcNo(t.dcNo) || "-"}`,
      note: t.status === "draft" ? "Draft" : undefined,
      createdAt: t.createdAt,
    });
  }
  for (const e of expenses) {
    rows.push({
      id: `E:${e.id}`,
      kind: "expense",
      date: dayKeyOf(e.date),
      amount: -(e.amount || 0),
      label: `${e.category || "Expense"}`,
      note: e.note,
      createdAt: e.createdAt,
      billPhoto: e.billPhoto || null,
    });
  }
  rows.sort((a, b) => {
    const d = (b.date || "").localeCompare(a.date || "");
    if (d !== 0) return d;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });

  return {
    supervisorId,
    totalAdvance,
    totalExpenses,
    totalTrips,
    totalOtherExpenses,
    totalDiesel,
    totalSettled,
    todayExpenses,
    remaining,
    rows,
  };
}

/**
 * Driver variant of `getSupervisorBalance`.
 *
 * Returns the EXACT same shape so the supervisor-balance screen (and
 * any other UI code that reads supervisor balance snapshots) can also
 * render driver advance ledgers with zero code duplication.
 *
 * Driver mapping:
 *   • "Driver Advance"       (expense) → ledger `advance`  (balance ↑)
 *   • "Driver Advance Used"  (expense) → ledger `expense`  (balance ↓)
 *   • "Driver Salary"        (expense) → ledger `settlement`(balance ↓)
 *
 * Drivers don't have ledger rows of their own (they use expenses) so
 * all three row kinds are synthesised from the expenses collection.
 * Trip purchases are not relevant to the driver wallet — kept at 0.
 */
export async function getDriverBalance(driverId: string): Promise<{
  supervisorId: string;
  totalAdvance: number;
  totalExpenses: number;
  totalTrips: number;
  totalOtherExpenses: number;
  totalDiesel: number;
  totalSettled: number;
  todayExpenses: number;
  remaining: number;
  rows: SupervisorLedgerRow[];
}> {
  const expenses = (await readList<Expense>(K.expenses)).filter(
    (e) => (e.driverId || "") === driverId,
  );
  // paymentSource="admin_paid" rows are shown in history but excluded
  // from wallet totals so the hero card tracks only wallet activity.
  const walletOnly = (e: Expense) =>
    (e.paymentSource || "advance") !== "admin_paid";
  const advances = expenses.filter(
    (e) => (e.category || "").toLowerCase() === "driver advance",
  );
  const walletAdvances = advances.filter(walletOnly);
  // ── Advance-linked wallet rule (client rule, Oct 2026) ───────────
  // A wallet only exists while it has advance rows. Expenses, trip
  // purchases, diesel and settlements count ONLY when their date
  // carries a live advance — the exact date-strict linking the
  // date-wise advance cards already use. Deleting an advance makes
  // the ledger fresh: every hero cell reads ₹0.00 and records from a
  // cleared advance never drag the balance negative.
  const advanceDates = new Set(walletAdvances.map((e) => dayKeyOf(e.date)));
  const isLinked = (d?: string | null) =>
    !!d && advanceDates.has(dayKeyOf(d));
  const usages = expenses.filter(
    (e) =>
      (e.category || "").toLowerCase() === "driver advance used" ||
      // Diesel/Fuel entries recorded from the ledger "Add Diesel / Fuel"
      // button are generic wallet usages — they deduct from the driver's
      // advance balance just like a trip purchase. Matching on
      // category OR note so legacy rows (noted "diesel"/"fuel" without
      // a category) also roll in. (Oct 2026)
      /diesel|fuel/i.test(e.category || "") ||
      /diesel|fuel/i.test(e.note || ""),
  );
  const settlements = expenses.filter(isWalletSettlement);
  // Trip purchases paid from the driver's advance wallet — the driver
  // picked "Advance Payment" on the Loading page. Mirrors the supervisor
  // wallet deduction in getSupervisorBalance: derived purely from the
  // trip's paymentSource, so save / edit / reopen / sync all behave
  // identically with no extra write. Restricted to trips the driver
  // loaded themselves (loadingByUserId = the driver's login) so
  // supervisor-authored advance trips never double-deduct here.
  const driverUserId = (await getDriver(driverId))?.userId || null;
  const advancePaidTrips = (await readList<Trip>(K.trips)).filter(
    (t) =>
      t.driverId === driverId &&
      (t.purchaseQuantity || 0) > 0 &&
      (t.purchaseRate || 0) > 0 &&
      // Advance-linked wallet rule: the purchase counts only when the
      // trip's date carries a live advance (see advanceDates above).
      isLinked(t.date) &&
      t.paymentSource === "advance" &&
      // Either the driver loaded it themselves, or an admin/supervisor
      // explicitly charged it to THIS driver's wallet on the Loading
      // sheet (advanceWalletDriverId — client rule Oct 2026).
      ((driverUserId != null && t.loadingByUserId === driverUserId) ||
        t.advanceWalletDriverId === driverId),
  );
  const totalAdvanceTripPurchases = advancePaidTrips.reduce(
    (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
    0,
  );

  const totalAdvance = walletAdvances.reduce(
    (s, e) => s + (e.amount || 0),
    0,
  );
  // Only records whose date carries a live advance count toward the
  // wallet (advance-linked rule — see advanceDates above).
  const linkedUsages = usages.filter((e) => isLinked(e.date));
  const linkedSettlements = settlements.filter((e) =>
    isLinked(e.advanceDate || e.date),
  );
  const totalExpenses =
    linkedUsages.reduce((s, e) => s + (e.amount || 0), 0) +
    totalAdvanceTripPurchases;
  const totalSettled = linkedSettlements.reduce(
    (s, e) =>
      s +
      ((e.note || "").trim().startsWith("[REIM]") ? -1 : 1) *
        (e.amount || 0),
    0,
  );
  // "Trip Purchases" cell = advance consumed inside a trip workflow —
  // "Driver Advance Used" rows carrying a tripId PLUS trips the driver
  // paid for with Advance Payment on the Loading page. This parallels
  // supervisor "trip purchases" so the hero card stays symmetrical.
  const totalTrips =
    linkedUsages
      .filter((e) => !!e.tripId)
      .reduce((s, e) => s + (e.amount || 0), 0) + totalAdvanceTripPurchases;
  const totalDiesel = linkedUsages
    .filter((e) => /diesel|fuel/i.test(e.category || e.note || ""))
    .reduce((s, e) => s + (e.amount || 0), 0);
  const totalOtherExpenses = Math.max(
    0,
    totalExpenses - totalTrips - totalDiesel,
  );
  const remaining = totalAdvance - totalExpenses - totalSettled;

  const today = dayKeyOf(new Date().toISOString());
  const isToday = (d: string) => dayKeyOf(d) === today;
  const todayExpenses =
    linkedUsages
      .filter((e) => isToday(e.date))
      .reduce((s, e) => s + (e.amount || 0), 0) +
    advancePaidTrips
      .filter((t) => isToday(t.date))
      .reduce(
        (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
        0,
      );

  const rows: SupervisorLedgerRow[] = [];
  for (const e of advances) {
    const isAdminPaid = (e.paymentSource || "advance") === "admin_paid";
    rows.push({
      // Prefix with "E:" so the balance screen's edit/delete logic
      // (which keys off the "L:" prefix for ledger-only rows) never
      // mistakes an advance expense for a supervisor_ledger row.
      id: `E:${e.id}`,
      kind: "advance",
      date: dayKeyOf(e.date),
      // Admin-paid rows show up in history with 0 amount so they
      // don't inflate the day's totals in the group header.
      amount: isAdminPaid ? 0 : e.amount || 0,
      label: isAdminPaid ? "Admin direct payment" : "Advance received",
      note: e.note || undefined,
      createdAt: e.createdAt,
      paymentMethod: e.paymentMethod || null,
      givenBy: e.givenBy || null,
    });
  }
  for (const e of usages) {
    rows.push({
      id: `E:${e.id}`,
      kind: "expense",
      date: dayKeyOf(e.date),
      amount: -(e.amount || 0),
      label: e.tripId ? "Used on trip" : "Advance used",
      note: e.note || undefined,
      createdAt: e.createdAt,
      paymentMethod: e.paymentMethod || null,
      billPhoto: e.billPhoto || null,
    });
  }
  for (const e of settlements) {
    rows.push({
      id: `E:${e.id}`,
      kind: "settlement",
      date: dayKeyOf(e.date),
      amount: -(e.amount || 0),
      label: "Balance returned / settled",
      note: e.note || undefined,
      createdAt: e.createdAt,
      paymentMethod: e.paymentMethod || null,
      advanceDate: e.advanceDate || null,
    });
  }
  // Advance-paid trip purchases show as "Trip purchase  DC x" rows —
  // identical shape to the supervisor wallet feed.
  for (const t of advancePaidTrips) {
    const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
    rows.push({
      id: `T:${t.id}`,
      kind: "trip",
      date: dayKeyOf(t.date),
      amount: -amt,
      label: `Trip purchase  DC ${formatDcNo(t.dcNo) || "-"}`,
      note: t.status === "draft" ? "Draft" : undefined,
      createdAt: t.createdAt,
    });
  }
  rows.sort((a, b) => {
    const d = (b.date || "").localeCompare(a.date || "");
    if (d !== 0) return d;
    return (b.createdAt || "").localeCompare(a.createdAt || "");
  });

  return {
    // Reuse supervisorId key name so the shape matches 1:1 and the
    // consumer code (supervisor-balance page) stays unmodified.
    supervisorId: driverId,
    totalAdvance,
    totalExpenses,
    totalTrips,
    totalOtherExpenses,
    totalDiesel,
    totalSettled,
    todayExpenses,
    remaining,
    rows,
  };
}

/** Return each supervisor's balance snapshot within the current admin scope. */
export async function listSupervisorBalanceCards(): Promise<
  (Awaited<ReturnType<typeof getSupervisorBalance>> & { supervisor: User })[]
> {
  const users = await readList<User>(K.users);
  const scope = await getMyAdminScope();
  const supervisors = users.filter(
    (u) =>
      u.role === "supervisor" &&
      (scope ? u.createdBy === scope : true) &&
      !u.disabled,
  );
  const out: (Awaited<ReturnType<typeof getSupervisorBalance>> & {
    supervisor: User;
  })[] = [];
  for (const s of supervisors) {
    const snap = await getSupervisorBalance(s.id);
    out.push({ ...snap, supervisor: s });
  }
  // Sort by remaining desc (highest outstanding advance first) so cards
  // that need attention float to the top.
  out.sort((a, b) => b.remaining - a.remaining);
  return out;
}

// ------------------ Driver advance snapshots ------------------
//
// Mirrors `listSupervisorBalanceCards` but for drivers. A "driver
// advance" is an expense of category "Driver Advance" with `driverId`
// pointing at the driver; a "settlement" is a "Driver Salary" expense
// against the same driver — salary payments reduce the outstanding
// advance wallet. The returned shape intentionally matches the
// supervisor card so the Advances screen can render both lists with
// a single component.
export type DriverAdvanceCard = {
  driver: import("./types").Driver;
  driverId: string;
  totalAdvance: number;
  todayAdvance: number;
  totalUsed: number; // advance consumed during trips (bhatta from advance etc.)
  totalSettled: number; // paid salary that offsets the wallet
  /** Outstanding advance balance. CAN go negative when the driver has
   *  spent more advance than given — mirrors the supervisor wallet and
   *  the ledger page, so every screen shows the same number. */
  remaining: number;
};

export async function listDriverAdvanceCards(): Promise<DriverAdvanceCard[]> {
  const [drivers, expenses, trips] = await Promise.all([
    listDrivers(),
    listExpenses(),
    listTrips(),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  // Advances paid DIRECTLY by admin (paymentSource="admin_paid") do
  // NOT touch the driver's wallet balance — they stay as audit rows
  // in history but are excluded from Total Advance and Today totals.
  const walletOnly = (e: Expense) => (e.paymentSource || "advance") !== "admin_paid";
  const out: DriverAdvanceCard[] = drivers.map((d) => {
    const mine = expenses.filter((e) => (e.driverId || "") === d.id);
    const walletAdvRows = mine.filter(
      (e) =>
        (e.category || "").toLowerCase() === "driver advance" &&
        walletOnly(e),
    );
    // Advance-linked wallet rule (client rule, Oct 2026): usages, trip
    // purchases and settlements count only when their date carries a
    // live advance — identical to getDriverBalance, so every surface
    // (this card, the ledger hero, My Wallet) agrees and a deleted
    // advance leaves a fresh ₹0.00 wallet.
    const advanceDates = new Set(walletAdvRows.map((e) => dayKeyOf(e.date)));
    const isLinked = (x?: string | null) =>
      !!x && advanceDates.has(dayKeyOf(x));
    const totalAdvance = walletAdvRows.reduce(
      (s, e) => s + (Number(e.amount) || 0),
      0,
    );
    const todayAdvance = walletAdvRows
      .filter((e) => (e.date || "").startsWith(today))
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // "Driver Advance Used" is money consumed from the wallet during a
    // trip (fuel/bhatta/etc. deducted at trip time). It reduces the
    // balance just like a settlement but is tracked separately so the
    // Advances page can show how the wallet is being spent.
    const totalUsedRaw = mine
      .filter(
        (e) =>
          (e.category || "").toLowerCase() === "driver advance used" &&
          isLinked(e.date),
      )
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // Trip purchases the driver paid from their advance wallet
    // (Payment Type = "Advance Payment" on the Loading page). Same
    // deduction rule as getDriverBalance and the supervisor wallet —
    // derived from the trip's paymentSource — counted when the driver
    // loaded it themselves OR an admin/supervisor pinned the purchase
    // to this driver's wallet (advanceWalletDriverId, Oct 2026), and
    // only when the trip's date carries a live advance.
    const tripAdvanceUsed = trips
      .filter(
        (t) =>
          t.driverId === d.id &&
          (t.purchaseQuantity || 0) > 0 &&
          (t.purchaseRate || 0) > 0 &&
          isLinked(t.date) &&
          t.paymentSource === "advance" &&
          ((d.userId != null && t.loadingByUserId === d.userId) ||
            t.advanceWalletDriverId === d.id),
      )
      .reduce(
        (s, t) => s + (t.purchaseQuantity || 0) * (t.purchaseRate || 0),
        0,
      );
    const totalUsed = totalUsedRaw + tripAdvanceUsed;
    // REIM-signed like getDriverBalance so the cards never disagree
    // with the ledger hero when an Owner→Driver reimbursement exists.
    const totalSettled = mine
      .filter(
        (e) =>
          isWalletSettlement(e) &&
          isLinked(e.advanceDate || e.date),
      )
      .reduce(
        (s, e) =>
          s +
          ((e.note || "").trim().startsWith("[REIM]") ? -1 : 1) *
            (Number(e.amount) || 0),
        0,
      );
    // No clamping — a negative remaining means the driver spent more
    // advance than they were given, and every screen (dashboard My
    // Wallet, ledger, this card) must show that same figure.
    const remaining = totalAdvance - totalUsed - totalSettled;
    return {
      driver: d,
      driverId: d.id,
      totalAdvance,
      todayAdvance,
      totalUsed,
      totalSettled,
      remaining,
    };
  });
  // Sort: drivers with highest outstanding advance first, then by name.
  out.sort(
    (a, b) =>
      b.remaining - a.remaining ||
      (a.driver.name || "").localeCompare(b.driver.name || ""),
  );
  return out;
}

// ---- Driver advance writers ----
// Thin wrappers over addExpense so the Advances UI can reuse the same
// inline Give/Settle popups it uses for supervisors. Each call records
// a single expense row with the right category and driverId so our
// aggregation (`listDriverAdvanceCards`) picks it up correctly.

export async function addDriverAdvance(
  driverId: string,
  amount: number,
  opts: {
    date?: string;
    paymentMethod?: string;
    note?: string;
    /** When "admin_paid" the row is kept in history but excluded from
     *  the driver's wallet balance (admin handed cash directly to the
     *  driver and will track reimbursement outside the wallet). Mirrors
     *  the supervisor paymentSource contract. */
    paymentSource?: "advance" | "admin_paid";
    /** Who physically handed over the advance + UPI/bank reference
     *  (redesigned Give Advance popup, Oct 2026). */
    givenBy?: string;
    txnRef?: string;
    /** Trip this advance is for (Trip Advance, Nov 2026). */
    tripId?: string;
  } = {},
) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  return addExpense({
    date,
    category: "Driver Advance",
    ...(opts.tripId ? { tripId: opts.tripId } : {}),
    amount,
    note:
      opts.note ||
      (opts.paymentMethod ? `${opts.paymentMethod} advance` : "Advance"),
    driverId,
    paymentMethod: opts.paymentMethod,
    paymentSource: opts.paymentSource || "advance",
    givenBy: opts.givenBy,
    txnRef: opts.txnRef,
  } as any);
}

export async function addDriverSettlement(
  driverId: string,
  amount: number,
  opts: {
    date?: string;
    paymentMethod?: string;
    receivedBy?: string;
    note?: string;
    // The date-wise advance section (YYYY-MM-DD) this settlement
    // belongs to — keeps the entry inside that card on the ledger
    // page even when the settlement date itself differs.
    advanceDate?: string;
  } = {},
) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  const base =
    opts.note ||
    (opts.paymentMethod ? `${opts.paymentMethod} settled` : "Settled");
  const note = opts.receivedBy
    ? `${base} by ${opts.receivedBy}`
    : base;
  return addExpense({
    date,
    // Trip Advance money handed back — wallet only, not salary, not P&L.
    category: "Trip Advance Return",
    amount,
    note,
    driverId,
    paymentMethod: opts.paymentMethod,
    advanceDate: opts.advanceDate,
  } as any);
}

/** Deduct money from a driver's advance wallet when it's spent on a
 *  trip (fuel at pickup, roadside toll, bhatta drawn against advance,
 *  etc.). Stored as a separate category so it shows up as "Used" on
 *  the Advances page while still linking back to the trip. */
export async function addDriverAdvanceUsage(
  driverId: string,
  amount: number,
  opts: {
    tripId?: string;
    date?: string;
    note?: string;
  } = {},
) {
  const date = opts.date || new Date().toISOString().slice(0, 10);
  return addExpense({
    date,
    category: "Driver Advance Used",
    amount,
    note: opts.note || (opts.tripId ? `Used on trip ${opts.tripId}` : "Used"),
    driverId,
    tripId: opts.tripId,
  } as any);
}

// ============================================================
// System notifications — in-app alerts scoped to a tenant.
//
// Two kinds so far:
//   • "draft_trip_created" — supervisor saves a draft; admin sees a
//     card on the Notifications page prompting a review.
//   • "followup_cleared"   — admin removes a follow-up flag; the
//     supervisor who originally set it sees a "resolved" card.
//
// Notifications are lightweight local records with per-user
// `readBy` tracking; they self-expire after 30 days to keep the list
// tidy without needing a background job.
// ============================================================

export type SystemNotificationKind = "draft_trip_created" | "followup_cleared" | "new_order_created" | "new_trip_created" | "trip_assigned" | "driver_expense_added";

export type SystemNotification = {
  id: string;
  adminId?: string | null;
  kind: SystemNotificationKind;
  title: string;
  body: string;
  /** Optional deep-link path, e.g. `/(tabs)/trips`. */
  href?: string | null;
  /** Role that should see this notification. When set, users with a
   *  different role skip the card even if their tenant matches. */
  targetRole?: "admin" | "supervisor" | "driver" | null;
  /** When set, ONLY this user sees the notification (still in addition
   *  to the tenant + role filters). Used for "follow-up cleared" pings
   *  that should reach only the supervisor who originally flagged. */
  targetUserId?: string | null;
  /** Optional list of user ids that should NOT see the card (e.g. the
   *  user who triggered it). */
  excludeUserIds?: string[];
  /** User ids that have already read the notification. */
  readBy: string[];
  createdAt: string;
};

const NOTIF_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

async function listAllNotificationsRaw(): Promise<SystemNotification[]> {
  const list = await readList<SystemNotification>(K.systemNotifications);
  // Self-heal: a driver-expense ping whose expense no longer exists (deleted
  // on any device, or before delete-cleanup existed) is removed here and on
  // the server. 2-minute grace so a brand-new ping isn't dropped before its
  // expense row has synced in.
  const exp = list.filter((n) => n.kind === "driver_expense_added" && n.id.startsWith("bhatta-"));
  if (exp.length === 0) return list;
  // Only the admin's device prunes (it holds the full expense list), and
  // never on an empty / not-yet-synced expense cache.
  const me = await getCurrentUser();
  if (!me || me.role !== "admin") return list;
  const bhattas = await readList<DriverBhatta>(K.driverBhattas);
  if (bhattas.length === 0) return list;
  const bhattaIds = new Set(bhattas.map((b) => b.id));
  const graceCutoff = Date.now() - 2 * 60 * 1000;
  const orphanIds = new Set(
    exp
      .filter((n) => {
        const t = new Date(n.createdAt).getTime();
        return !bhattaIds.has(n.id.replace(/^bhatta-/, "")) && !isNaN(t) && t < graceCutoff;
      })
      .map((n) => n.id),
  );
  if (orphanIds.size === 0) return list;
  const kept = list.filter((n) => !orphanIds.has(n.id));
  await writeList(K.systemNotifications, kept);
  orphanIds.forEach((id) => pushDelete("system_notifications", id));
  return kept;
}

/**
 * Insert a new notification for the current tenant. Silently drops
 * the event when there is no signed-in user (rare / seed scripts).
 * Simultaneously prunes anything older than the TTL.
 */
export async function pushSystemNotification(input: {
  /** Stable id — when given, a second push with the same id is ignored
   *  (prevents duplicate pings for the same source record). */
  id?: string;
  kind: SystemNotificationKind;
  title: string;
  body: string;
  href?: string | null;
  targetRole?: "admin" | "supervisor" | "driver" | null;
  targetUserId?: string | null;
  excludeUserIds?: string[];
}): Promise<void> {
  const scope = await getMyAdminScope();
  if (!scope) return;
  const list = await listAllNotificationsRaw();
  if (input.id && list.some((n) => n.id === input.id)) return;
  const cutoff = Date.now() - NOTIF_TTL_MS;
  const pruned = list.filter((n) => {
    const t = new Date(n.createdAt).getTime();
    return isNaN(t) ? true : t >= cutoff;
  });
  const rec: SystemNotification = {
    id: input.id || uid(),
    adminId: scope,
    kind: input.kind,
    title: input.title,
    body: input.body,
    href: input.href || null,
    targetRole: input.targetRole ?? null,
    targetUserId: input.targetUserId ?? null,
    excludeUserIds: input.excludeUserIds || [],
    readBy: [],
    createdAt: new Date().toISOString(),
  };
  pruned.push(rec);
  await writeList(K.systemNotifications, pruned);
  // Push to the backend so OTHER devices (e.g. the driver's phone) pick
  // the notification up on their next sync poll. Without this the ping
  // would only ever exist on the device that created it.
  pushEntity("system_notifications", rec);
}

/**
 * Return the unread notifications for the currently signed-in user.
 * Filters by:
 *   • the user's tenant scope
 *   • the target role (when set)
 *   • the exclude list (usually the trigger's own user id)
 * Newest first.
 */
export async function listMyUnreadNotifications(): Promise<SystemNotification[]> {
  const me = await getCurrentUser();
  if (!me) return [];
  const scope = await getMyAdminScope();
  const list = await listAllNotificationsRaw();
  return list
    .filter((n) => (n.adminId || null) === (scope || null))
    .filter((n) => !n.targetRole || n.targetRole === me.role)
    .filter((n) => !n.targetUserId || n.targetUserId === me.id)
    .filter((n) => !(n.excludeUserIds || []).includes(me.id))
    .filter((n) => !(n.readBy || []).includes(me.id))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** All notifications visible to the current user (read + unread),
 *  newest first, each flagged with `isRead` for this user. */
export async function listMyNotifications(): Promise<(SystemNotification & { isRead: boolean })[]> {
  const me = await getCurrentUser();
  if (!me) return [];
  const scope = await getMyAdminScope();
  const cutoff = Date.now() - NOTIF_TTL_MS;
  const list = await listAllNotificationsRaw();
  return list
    .filter((n) => (n.adminId || null) === (scope || null))
    .filter((n) => !n.targetRole || n.targetRole === me.role)
    .filter((n) => !n.targetUserId || n.targetUserId === me.id)
    .filter((n) => !(n.excludeUserIds || []).includes(me.id))
    .filter((n) => {
      const t = new Date(n.createdAt).getTime();
      return isNaN(t) || t >= cutoff;
    })
    .map((n) => ({ ...n, isRead: (n.readBy || []).includes(me.id) }))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Mark a single notification as read for the current user. */
export async function markNotificationRead(id: string): Promise<void> {
  const me = await getCurrentUser();
  if (!me) return;
  const list = await listAllNotificationsRaw();
  // The read mark must reach the SERVER, not just this device's cache:
  // previously it was local-only, so any full re-sync (pull-to-refresh,
  // fresh login, another device) restored `readBy: []` and the bell
  // badge lit up again even though the user had cleared everything.
  let patch: { readBy: string[]; updatedAt: string } | null = null;
  const next = list.map((n) => {
    if (n.id !== id) return n;
    const readBy = Array.from(new Set([...(n.readBy || []), me.id]));
    patch = { readBy, updatedAt: new Date().toISOString() };
    return { ...n, ...patch };
  });
  await writeList(K.systemNotifications, next);
  if (patch) await pushUpdate("system_notifications", id, patch);
}

/** Mark every currently-visible notification as read for the user. */
export async function markAllNotificationsRead(): Promise<void> {
  const unread = await listMyUnreadNotifications();
  for (const n of unread) {
    // Sequential is fine — the list is tiny (< 30 days).
    await markNotificationRead(n.id);
  }
}


/** Cancel a trip — flips status to "cancelled" and stamps
 *  `cancelledAt`. Used from the Trip Overview screen so New / Pending
 *  trips created via the quick "Create New Trip" flow can be shelved
 *  without going through the full delete cascade. */
export async function cancelTrip(id: string, reason?: string): Promise<void> {
  await updateTrip(id, {
    status: "cancelled" as any,
    cancelledAt: new Date().toISOString(),
    cancelReason: (reason || "").trim() || null,
  } as any);
}

/** Bring a cancelled trip back to "new" so it flows through the Loading
 *  step again. Clears the cancellation stamp so Trip Overview buckets it
 *  under New/Pending immediately. */
export async function restoreTrip(id: string): Promise<void> {
  await updateTrip(id, {
    status: "new" as any,
    cancelledAt: null,
    cancelReason: null,
  } as any);
}

// ============================================================
// Orders — legacy stubs (kept only to avoid crashing older callers
// that may still import them; the UI no longer surfaces Orders as a
// separate entity, everything flows through Trips now).
// ============================================================

function todayISOdate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Return every non-deleted order in this tenant. */
export async function listOrders(): Promise<Order[]> {
  const list = await readList<Order>(K.orders);
  const scope = await getMyAdminScope();
  const scoped = filterByAdminScope(list, scope);
  // Newest first for the dashboard.
  return scoped
    .filter((o) => !(o as any).deleted)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

export async function getOrder(id: string): Promise<Order | undefined> {
  const list = await readList<Order>(K.orders);
  return list.find((o) => o.id === id);
}

export async function addOrder(input: {
  customerId: string;
  materialId: string;
  siteLocation: string;
  orderDate: string;
}): Promise<Order> {
  const list = await readList<Order>(K.orders);
  const scope = await getMyAdminScope();
  const me = await getCurrentUser();
  const [customers, materials] = await Promise.all([
    listAllCustomersRaw(),
    listAllMaterialsRaw(),
  ]);
  const cust = customers.find((c) => c.id === input.customerId);
  const mat = materials.find((m) => m.id === input.materialId);
  const order: Order = {
    id: uid(),
    adminId: scope,
    createdBy: me?.id || null,
    customerId: input.customerId,
    customerName: cust?.name || "",
    materialId: input.materialId,
    materialName: mat?.name || "",
    siteLocation: (input.siteLocation || "").trim(),
    orderDate: input.orderDate,
    status: "new",
    pendingSince: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  list.push(order);
  await writeList(K.orders, list);
  pushEntity("orders", order);

  // Fire an in-app notification so both Admin AND Supervisor see the
  // new order card on their Notifications tab. We create two records —
  // one targeted at "admin" role and one at "supervisor" role — so the
  // existing role-scoped notification list picks them both up.
  try {
    const roles: ("admin" | "supervisor")[] = ["admin", "supervisor"];
    for (const role of roles) {
      await pushSystemNotification({
        kind: "new_order_created",
        title: "New Order",
        body: `${cust?.name || "Customer"}  ${mat?.name || "Material"}  ${order.siteLocation || "-"}`,
        href: `/order-detail/${order.id}`,
        targetRole: role,
        excludeUserIds: me?.id ? [me.id] : undefined,
      });
    }
  } catch {
    // Non-critical: still return the created order.
  }
  return order;
}

export async function updateOrder(
  id: string,
  patch: Partial<Omit<Order, "id" | "createdAt">>,
): Promise<void> {
  const list = await readList<Order>(K.orders);
  const next = list.map((o) =>
    o.id === id ? { ...o, ...patch, updatedAt: new Date().toISOString() } : o,
  );
  await writeList(K.orders, next);
  pushUpdate("orders", id, patch);
}

/** Cancel an order — records the timestamp so the ORDER HISTORY view
 *  can show when/why it was killed. */
export async function cancelOrder(id: string, reason?: string): Promise<void> {
  await updateOrder(id, {
    status: "cancelled",
    cancelledAt: new Date().toISOString(),
    cancelReason: (reason || "").trim(),
  });
}

/** Called when the user taps "Loading Order" on the detail page.
 *  Just flips status to `loading`; the user then fills purchase qty +
 *  photo and taps Done which calls `completeOrderLoading`. */
export async function markOrderLoading(id: string): Promise<void> {
  await updateOrder(id, { status: "loading" });
}

/** Complete the Loading step — validates that both purchase qty and
 *  bill photo are present, then moves the order to `draft`. */
export async function completeOrderLoading(
  id: string,
  input: { purchaseQuantity: number; purchaseBillPhoto: string },
): Promise<void> {
  if (!(input.purchaseQuantity > 0)) {
    throw new Error("Enter a valid Purchase Quantity.");
  }
  if (!input.purchaseBillPhoto || !input.purchaseBillPhoto.trim()) {
    throw new Error("Attach the Purchase Bill Photo.");
  }
  await updateOrder(id, {
    status: "draft",
    purchaseQuantity: input.purchaseQuantity,
    purchaseBillPhoto: input.purchaseBillPhoto,
    loadedAt: new Date().toISOString(),
  });
}

/** Sweep every order whose `status === "new"` and `orderDate < today`
 *  and move them to `pending`. Cheap enough to run on every app
 *  boot + every time the Orders screen loads.
 *
 *  Idempotent — orders already in `pending`/other statuses are skipped. */
export async function autoMovePendingOrders(): Promise<number> {
  const today = todayISOdate();
  const list = await readList<Order>(K.orders);
  let moved = 0;
  const next = list.map((o) => {
    if (o.status === "new" && o.orderDate && o.orderDate < today) {
      moved++;
      return {
        ...o,
        status: "pending" as OrderStatus,
        pendingSince: today,
        updatedAt: new Date().toISOString(),
      };
    }
    return o;
  });
  if (moved > 0) {
    await writeList(K.orders, next);
    // Fire updates so other devices catch up. We patch minimally to
    // reduce payload size on flaky connections.
    for (const o of next) {
      if (o.status === "pending" && o.pendingSince === today) {
        pushUpdate("orders", o.id, {
          status: o.status,
          pendingSince: o.pendingSince,
        });
      }
    }
  }
  return moved;
}

/** Convenience: returns counts by status for the Orders dashboard
 *  tabs. Runs the pending sweep first so the numbers are fresh. */
export async function getOrderCounts(): Promise<Record<OrderStatus, number>> {
  await autoMovePendingOrders();
  const orders = await listOrders();
  const counts: Record<OrderStatus, number> = {
    new: 0,
    pending: 0,
    loading: 0,
    draft: 0,
    completed: 0,
    cancelled: 0,
  };
  for (const o of orders) {
    if (counts[o.status as OrderStatus] !== undefined) {
      counts[o.status as OrderStatus] += 1;
    }
  }
  return counts;
}

/** Save the delivery-side details onto a Draft order. Called while the
 *  admin/supervisor is filling in the delivery fields — kept as a
 *  separate helper so partial saves don't accidentally flip status. */
export async function updateOrderDelivery(
  id: string,
  patch: {
    dcNo?: string;
    saleQuantity?: number;
    saleRate?: number;
    vehicleId?: string | null;
    driverId?: string | null;
    deliveryLocation?: string;
    purchaseRate?: number;
  },
): Promise<void> {
  await updateOrder(id, patch as Partial<Order>);
}

/** Returns true when every field required to build a full Trip is
 *  present on the order. Used to gate the "Complete → Trip" button and
 *  the bulk-complete action on the Draft tab. */
export function isOrderReadyForTrip(o: Order): boolean {
  return (
    !!o.dcNo &&
    !!(o.saleQuantity && o.saleQuantity > 0) &&
    !!(o.saleRate && o.saleRate > 0) &&
    !!(o.purchaseQuantity && o.purchaseQuantity > 0)
  );
}

/** Convert a single Draft order into a full Trip. Idempotent — if the
 *  order already carries a `tripId`, that existing Trip id is returned
 *  instead of creating a duplicate. */
export async function convertOrderToTrip(id: string): Promise<Trip> {
  const list = await readList<Order>(K.orders);
  const order = list.find((o) => o.id === id);
  if (!order) throw new Error("Order not found.");
  if (order.tripId) {
    // Return existing trip if already converted.
    const trip = await getTrip(order.tripId);
    if (trip) return trip;
  }
  if (!isOrderReadyForTrip(order)) {
    throw new Error(
      "Fill DC No, Sale Quantity and Sale Rate before completing.",
    );
  }
  const saleQty = Number(order.saleQuantity || 0);
  const saleRate = Number(order.saleRate || 0);
  const trip = await addTrip({
    customerId: order.customerId,
    // Trip.date expects an ISO datetime — use orderDate at noon so
    // it lands in the same calendar day regardless of timezone.
    date: `${order.orderDate}T12:00:00.000Z`,
    dcNo: (order.dcNo || "").trim(),
    materialId: order.materialId,
    quantity: saleQty,
    rate: saleRate,
    amount: saleQty * saleRate,
    purchaseQuantity: Number(order.purchaseQuantity || 0) || undefined,
    purchaseRate: Number(order.purchaseRate || 0) || undefined,
    vehicleId: order.vehicleId || undefined,
    driverId: order.driverId || undefined,
    deliveryAddress: order.deliveryLocation || order.siteLocation || undefined,
    billPhoto: order.purchaseBillPhoto || undefined,
    status: "published",
  } as any);
  // Mark the order as completed and link the created trip.
  await updateOrder(order.id, {
    status: "completed",
    tripId: trip.id,
    completedAt: new Date().toISOString(),
  });
  return trip;
}

/** Bulk-convert every Draft order that has all required fields into
 *  Trips in a single tap. Returns the count converted + count skipped
 *  so the caller can show a summary toast. */
export async function bulkConvertReadyDrafts(): Promise<{
  converted: number;
  skipped: number;
}> {
  const orders = await listOrders();
  const drafts = orders.filter((o) => o.status === "draft");
  let converted = 0;
  let skipped = 0;
  for (const o of drafts) {
    if (!isOrderReadyForTrip(o)) {
      skipped++;
      continue;
    }
    try {
      await convertOrderToTrip(o.id);
      converted++;
    } catch {
      skipped++;
    }
  }
  return { converted, skipped };
}

// ---------------- Khata Book → Suppliers ledger ----------------
export type SupplierLedgerRow = {
  id: string;
  kind: "purchase_trip" | "purchase" | "payment" | "paid_at_loading";
  date: string;
  title: string;
  sub?: string;
  amount: number; // + = we owe more, − = we paid
  photo?: string;
  /** Quantity for statements (e.g. "23.600 × 550"). */
  qtyLabel?: string;
  /** Source record id (trip / purchase bill / payment). */
  refId: string;
  /** When the record was entered (for "Just now" activity time). */
  createdAt?: string;
  /** Card lines: "Qty: 23.9 × ₹550", loading point, vehicle, DC. */
  qtyText?: string;
  place?: string;
  vehicle?: string;
  dcNo?: string | null;
};

/** Ledger for one supplier: opening + purchases (trips from the supplier's
 *  loading points, manual purchases) − payments made ("out"). */
export async function getSupplierLedger(supplierId: string): Promise<{
  rows: SupplierLedgerRow[];
  opening: number;
  purchases: number;
  paid: number;
  toPay: number;
}> {
  const sup = await getCustomer(supplierId);
  const [lps, trips, bills, pays] = await Promise.all([
    listLoadingPoints(),
    listTrips(),
    listSupplierPurchases(supplierId),
    readList<Payment>(K.payments),
  ]);
  const lpIds = new Set(lps.filter((l) => l.supplierId === supplierId).map((l) => l.id));
  const rows: SupplierLedgerRow[] = [];
  for (const t of trips) {
    if (t.status === "cancelled") continue;
    // Booked supplier: explicit pick on Add Trip, else the loading point's supplier.
    const owner = t.purchaseSupplierId || (t.loadingPointId && lpIds.has(t.loadingPointId) ? supplierId : null);
    if (owner !== supplierId) continue;
    const qty = Number(t.purchaseQuantity ?? t.quantity) || 0;
    const rate = Number(t.purchaseRate ?? t.costPerUnit) || 0;
    const amt = Math.round(qty * rate * 100) / 100;
    if (amt <= 0) continue;
    rows.push({
      id: `t-${t.id}`,
      refId: t.id,
      kind: "purchase_trip",
      date: t.date,
      createdAt: t.createdAt,
      title: t.materialName || "Material purchase",
      sub: [t.loadingPointName, t.vehicleNumber].filter(Boolean).join(" · ") || undefined,
      qtyLabel: `${qty} × ${rate.toLocaleString("en-IN")}`,
      qtyText: `Qty: ${qty} × ₹${rate.toLocaleString("en-IN")}`,
      place: t.loadingPointName || undefined,
      vehicle: t.vehicleNumber || undefined,
      dcNo: t.dcNo || null,
      amount: amt,
    });
    const paidNow = Math.min(amt, Number(t.purchasePaidAmount) || 0);
    if (paidNow > 0) {
      rows.push({
        id: `tp-${t.id}`,
        refId: t.id,
        kind: "paid_at_loading",
        date: t.purchasePaidAt || t.date,
        createdAt: t.createdAt,
        title: `Paid at loading (${t.purchasePaidVia === "upi" ? "UPI" : t.purchasePaidMode || "UPI"})`,
        sub: t.purchasePaidToName || undefined,
        vehicle: t.vehicleNumber || undefined,
        amount: -paidNow,
      });
    }
    // Driver / supervisor paid the seller from their advance cash on the
    // Loading page — the supplier is settled for that part too.
    const byAdvance = t.paymentSource === "advance" ? Math.round((amt - paidNow) * 100) / 100 : 0;
    if (byAdvance > 0) {
      rows.push({
        id: `ta-${t.id}`,
        refId: t.id,
        kind: "paid_at_loading",
        date: t.date,
        createdAt: t.createdAt,
        title: "Paid at loading (Advance)",
        sub: (t as any).driverName || t.loadingByName || undefined,
        vehicle: t.vehicleNumber || undefined,
        amount: -byAdvance,
      });
    }
  }
  // Manual credit purchases. GST invoices (Invoice Tracker) never touch the ledger.
  for (const b of bills) {
    rows.push({
      id: `sp-${b.id}`,
      refId: b.id,
      kind: "purchase",
      date: b.date,
      createdAt: b.createdAt,
      // Heading = material; else the description; else "Purchase".
      title: b.materialName || b.note || "Purchase",
      sub: b.materialName ? b.note || undefined : undefined,
      qtyText: b.qty && b.rate ? `Qty: ${parseFloat(Number(b.qty).toFixed(3))} × ₹${b.rate.toLocaleString("en-IN")}` : undefined,
      qtyLabel: b.qty
        ? `${parseFloat(Number(b.qty).toFixed(3))}${b.rate ? ` × ${Number(b.rate).toLocaleString("en-IN")}` : b.unit ? ` ${b.unit}` : ""}`
        : undefined,
      amount: Number(b.amount) || 0,
      photo: b.photo || undefined,
    });
  }
  for (const p of pays) {
    if (p.customerId !== supplierId || p.direction !== "out") continue;
    rows.push({
      id: `p-${p.id}`,
      refId: p.id,
      kind: "payment",
      date: p.date,
      createdAt: p.createdAt,
      title: "Payment made",
      sub: [p.method, p.note].filter(Boolean).join(" · ") || undefined,
      amount: -(Number(p.amount) || 0),
    });
  }
  rows.sort((a, b) => (a.date < b.date ? 1 : -1));
  const opening = Number(sup?.openingBalance) || 0;
  const purchases = rows.filter((r) => r.amount > 0).reduce((s2, r) => s2 + r.amount, 0);
  const paid = -rows.filter((r) => r.amount < 0).reduce((s2, r) => s2 + r.amount, 0);
  return { rows, opening, purchases, paid, toPay: opening + purchases - paid };
}

/** Records money WE paid to a supplier (direction "out"). */
export async function addSupplierPayment(input: {
  supplierId: string;
  amount: number;
  date: string;
  method?: string;
  note?: string;
  supplierPurchaseId?: string | null;
}): Promise<Payment> {
  const list = await listAllPaymentsRaw();
  const scope = await getMyAdminScope();
  const p: Payment = {
    id: uid(),
    adminId: scope,
    customerId: input.supplierId,
    direction: "out",
    date: input.date,
    amount: input.amount,
    method: (input.method as any) || "Cash",
    note: input.note || "",
    ...(input.supplierPurchaseId ? { supplierPurchaseId: input.supplierPurchaseId } : {}),
    createdAt: new Date().toISOString(),
  };
  list.push(p);
  await writeList(K.payments, list);
  pushEntity("payments", p);
  return p;
}

// ---------------- Supervisor salary ----------------
export async function listSupervisorSalaries(supervisorId: string): Promise<SupervisorSalary[]> {
  const scope = await getMyAdminScope();
  const list = filterByAdminScope(await readList<SupervisorSalary>(K.supervisorSalaries), scope);
  return list
    .filter((r) => r.supervisorId === supervisorId && !(r as any).deleted)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

/** Records a salary pay-out. An advance recovery is also written to the
 *  supervisor ledger as a settlement so the wallet balance drops too. */
export async function addSupervisorSalary(input: {
  supervisorId: string;
  month: string;
  amount: number;
  advanceDeducted?: number;
  date: string;
  method?: string;
  note?: string;
}): Promise<SupervisorSalary> {
  const list = await readList<SupervisorSalary>(K.supervisorSalaries);
  const now = new Date().toISOString();
  const row: SupervisorSalary = {
    id: uid(),
    adminId: await getMyAdminScope(),
    supervisorId: input.supervisorId,
    month: input.month,
    amount: input.amount,
    advanceDeducted: input.advanceDeducted || 0,
    date: input.date,
    method: input.method || "Cash",
    note: input.note || "",
    createdAt: now,
    updatedAt: now,
  };
  list.unshift(row);
  await writeList(K.supervisorSalaries, list);
  if (!(row.advanceDeducted && row.advanceDeducted > 0)) pushEntity("supervisor_salaries", row);
  if (row.advanceDeducted && row.advanceDeducted > 0) {
    const led = await addSupervisorSettlement(input.supervisorId, row.advanceDeducted, {
      date: input.date,
      note: `Recovered from ${input.month} salary`,
      paymentMethod: "Salary deduction",
    });
    // Link both rows so deleting the salary also reverses the recovery.
    row.ledgerEntryId = led.id;
    await writeList(K.supervisorSalaries, list);
    pushEntity("supervisor_salaries", row);
  }
  return row;
}

export async function deleteSupervisorSalary(id: string): Promise<void> {
  const list = await readList<SupervisorSalary>(K.supervisorSalaries);
  const row = list.find((r) => r.id === id);
  await writeList(K.supervisorSalaries, list.filter((r) => r.id !== id));
  await pushDelete("supervisor_salaries", id);
  if (row?.ledgerEntryId) await deleteSupervisorLedgerEntry(row.ledgerEntryId);
}
