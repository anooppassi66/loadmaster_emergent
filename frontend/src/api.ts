// Thin HTTP client wrapping the /api backend. Frontend screens keep
// their existing shape by using this in the store layer (see store.ts).

import { startLoading } from "./globalLoading";
import { setPdfBrandMode, setPdfLogoLayout } from "./pdfBrand";

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL || "";

// Identity header — set from the auth layer after sign-in so the backend
// can reject mutations from disabled accounts. See `require_active_user`
// in server.py. Cleared on sign-out. Kept as a module-level ref so every
// call in this file automatically picks it up without threading it
// through the store layer.
let ACTOR_ID: string | null = null;
export function setApiActor(userId: string | null) {
  ACTOR_ID = userId;
}
// Bearer session token (from /signin) — required by the users endpoints.
let SESSION: string | null = null;
export function setApiSession(token: string | null) {
  SESSION = token;
}
export function hasApiSession(): boolean {
  // Signed-out device → nothing to sync. A signed-in user without a token
  // still calls through so the 401 asks them to sign in again.
  return !!SESSION || !!ACTOR_ID;
}

// Called when the backend responds with `403 Account Disabled`. Any
// screen or store call can hook in — the auth layer wires it up to
// sign the user out and bounce to Login. Defaulting to a no-op keeps
// this file free of circular deps on auth/store.
let ON_DISABLED: (() => void) | null = null;
export function setOnAccountDisabled(fn: (() => void) | null) {
  ON_DISABLED = fn;
}
const DISABLED_MSG = "Account Disabled. Please contact Super Admin.";

// Called when a data read answers 401 (no valid session — e.g. the user
// signed in offline and is now back online). The auth layer asks them to
// sign in once more so the server can issue a session and sync resumes.
let ON_UNAUTHORIZED: (() => void) | null = null;
export function setOnUnauthorized(fn: (() => void) | null) {
  ON_UNAUTHORIZED = fn;
}

// Called when the backend answers 402 (subscription expired). The
// subscription gate re-checks status and routes to the Subscribe page.
let ON_SUB_EXPIRED: ((code: string) => void) | null = null;
export function setOnSubscriptionExpired(fn: ((code: string) => void) | null) {
  ON_SUB_EXPIRED = fn;
}

/** Popup text for a user-initiated (non-GET) request. */
function loadingMessage(method: string, path: string): string {
  if (path.startsWith("/signin") || path.startsWith("/2fa/verify")) return "Signing in...";
  if (path.includes("otp") || path.startsWith("/2fa/send")) return "Sending OTP...";
  if (path.startsWith("/gst")) return "Fetching GST details...";
  if (method === "DELETE") return "Deleting...";
  if (method === "PATCH") return "Updating...";
  return "Saving...";
}

async function req<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: any,
  silent?: boolean,
): Promise<T> {
  // Background sync (offline-first entity writes, polling) stays silent;
  // every other mutation shows the global Loading Popup until it settles.
  // Payment screens (/billing) drive their own single popup instead.
  const stop = method !== "GET" && !silent && !path.startsWith("/billing")
    ? startLoading(loadingMessage(method, path))
    : null;
  try {
    return await reqInner<T>(method, path, body);
  } finally {
    stop?.();
  }
}

async function reqInner<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: any,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body) headers["Content-Type"] = "application/json";
  if (ACTOR_ID) headers["X-User-Id"] = ACTOR_ID;
  if (SESSION) headers["Authorization"] = `Bearer ${SESSION}`;
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    let code = "";
    try {
      const j = await res.json();
      msg = j.detail || msg;
      code = j.code || "";
    } catch {}
    if (res.status === 402) {
      try {
        ON_SUB_EXPIRED?.(code || "SUBSCRIPTION_EXPIRED");
      } catch {
        /* noop */
      }
    }
    if (res.status === 401 && method === "GET" && ACTOR_ID) {
      try {
        ON_UNAUTHORIZED?.();
      } catch {
        /* noop */
      }
    }
    if (res.status === 403 && msg === DISABLED_MSG) {
      // Fire the hook once — it'll trigger sign-out + navigation.
      try {
        ON_DISABLED?.();
      } catch {
        /* noop */
      }
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api = {
  get: <T>(path: string) => req<T>("GET", path),
  post: <T>(path: string, body: any) => req<T>("POST", path, body),
  patch: <T>(path: string, body: any) => req<T>("PATCH", path, body),
  del: <T>(path: string) => req<T>("DELETE", path),
};
/** Same calls without the Loading Popup — background sync only. */
const silentApi = {
  get: <T>(path: string) => req<T>("GET", path, undefined, true),
  post: <T>(path: string, body: any) => req<T>("POST", path, body, true),
  patch: <T>(path: string, body: any) => req<T>("PATCH", path, body, true),
  del: <T>(path: string) => req<T>("DELETE", path, undefined, true),
};

// Auth / bootstrap
export const apiBootstrapStatus = () => api.get<{ hasUsers: boolean }>("/bootstrap");
export const apiBootstrap = (
  name: string,
  phone: string,
  pin: string,
  securityQuestion?: string,
  securityAnswer?: string,
) => api.post<any>("/bootstrap", { name, phone, pin, securityQuestion, securityAnswer });
export const apiSignIn = (phone: string, pin: string, deviceId?: string) =>
  api.post<any>("/signin", { phone, pin, deviceId });

/** Silent session restore with the device refresh credential (no PIN). */
export async function apiRestoreSession(deviceRefreshToken: string, deviceId: string, userId: string) {
  const res = await fetch(`${BASE}/api/session/restore`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceRefreshToken, deviceId, userId }),
  });
  if (!res.ok) throw Object.assign(new Error(`restore ${res.status}`), { status: res.status });
  return (await res.json()) as { sessionToken: string; deviceRefreshToken: string; userId: string };
}

// Super Admin two-factor (email OTP for new devices)
export const apiSend2fa = (userId: string, deviceId: string) =>
  api.post<{ ok: boolean; expiresIn: number; deliveredTo: string }>(
    "/2fa/send",
    { userId, deviceId },
  );
export const apiVerify2fa = (
  userId: string,
  deviceId: string,
  code: string,
  deviceLabel?: string,
) =>
  api.post<{ ok: boolean; user: any; sessionToken?: string }>("/2fa/verify", {
    userId,
    deviceId,
    code,
    deviceLabel,
  });

// Trusted device manager — Super Admin Profile
export type TrustedDeviceInfo = {
  id: string;
  label: string;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
};
export const apiListTrustedDevices = (userId: string) =>
  api.get<{ devices: TrustedDeviceInfo[] }>(
    `/2fa/trusted-devices/${encodeURIComponent(userId)}`,
  );
export const apiRevokeTrustedDevice = (userId: string, deviceId: string) =>
  api.del<{ devices: TrustedDeviceInfo[] }>(
    `/2fa/trusted-devices/${encodeURIComponent(userId)}/${encodeURIComponent(
      deviceId,
    )}`,
  );

// Refresh (or back-fill) the label + lastSeenAt for a device that's
// already in trustedDevices. Called from the Super Admin's Profile
// screen so legacy entries stop rendering as "Unknown device".
export const apiTouchTrustedDevice = (
  userId: string,
  deviceId: string,
  label: string,
) =>
  api.post<{ devices: TrustedDeviceInfo[] }>(
    `/2fa/trusted-devices/${encodeURIComponent(userId)}/${encodeURIComponent(
      deviceId,
    )}/touch`,
    { label },
  );

// Forgot PIN
export const apiForgotStart = (role: string | null, phone: string) =>
  api.post<{ question: string }>("/forgot-pin/start", {
    role: role || undefined,
    phone,
  });
export const apiForgotVerify = (
  role: string | null,
  phone: string,
  answer: string,
) =>
  api.post<{ resetToken: string; expiresInSeconds: number }>(
    "/forgot-pin/verify",
    { role: role || undefined, phone, answer },
  );
export const apiForgotReset = (resetToken: string, newPin: string) =>
  api.post<{ ok: boolean }>("/forgot-pin/reset", { resetToken, newPin });

// --- Forgot PIN via Email OTP (replaces security questions, Oct 2026) ---
// OTP goes ONLY to the Gmail already linked to the account (server-side),
// 5-minute expiry, 60s resend cooldown, 5 wrong-attempt limit.
export const apiForgotLookup = (phone: string) =>
  api.post<{ gmailMasked: string; name: string }>("/forgot-pin/lookup", {
    phone,
  });
export const apiForgotSendOtp = (phone: string) =>
  api.post<{
    ok: boolean;
    gmailMasked: string;
    expiresInSeconds: number;
    resendAfterSeconds: number;
  }>("/forgot-pin/send-otp", { phone });
export const apiForgotVerifyOtp = (phone: string, code: string) =>
  api.post<{ resetToken: string; expiresInSeconds: number }>(
    "/forgot-pin/verify-otp",
    { phone, code },
  );

export const apiCleanupUsers = () =>
  api.post<{ removed: string[]; kept: number }>(
    "/users/cleanup-duplicates",
    {},
  );

// Business settings (singleton)
export type BusinessSettings = {
  businessName?: string;
  /** PDF header: "logo" | "name" (default) | "both". */
  pdfBrandMode?: "logo" | "name" | "both";
  pdfLogoSize?: number;
  pdfLogoAlign?: "left" | "center" | "right";
  /** false → invoices are issued as Bill of Supply (no GST). Default true. */
  gstRegistered?: boolean;
  tagline?: string;
  logo?: string;
  /** Server-trimmed logo (white margins cropped) used on PDFs. */
  pdfLogo?: string | null;
  /** Signature / stamp image shown above "Authorized Signature" on PDFs. */
  signature?: string;
  address?: string;
  gstin?: string;
  phone?: string;
  email?: string;
  quoteCounter?: number;
  invoiceCounter?: number;
  bankName?: string;
  bankAccountHolder?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankBranch?: string;
  /** Intra-state E-Way Bill limit (₹). Inter-state is fixed ₹50,000. */
  ewbIntraThreshold?: number;
};
export const apiGetBusinessSettings = (adminId?: string | null) =>
  api
    .get<BusinessSettings>(
      `/business-settings${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
    )
    .then((s) => {
      // Every PDF fetches settings first — keep the header mode in sync.
      setPdfBrandMode(s?.pdfBrandMode);
      setPdfLogoLayout(s?.pdfLogoSize, s?.pdfLogoAlign);
      return s;
    });
export const apiPatchBusinessSettings = (
  patch: BusinessSettings,
  adminId?: string | null,
) =>
  api.patch<BusinessSettings>(
    `/business-settings${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
    patch,
  );
// Increments quoteCounter server-side and returns new counter
export const apiNextQuoteNumber = (adminId?: string | null) =>
  api.post<{ quoteCounter: number }>(
    `/business-settings/next-quote${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
    {},
  );
// Increments invoiceCounter server-side and returns new counter
export const apiNextInvoiceNumber = (adminId?: string | null, kind?: "bos") =>
  api.post<{ invoiceCounter: number }>(
    `/business-settings/next-invoice?${adminId ? `adminId=${encodeURIComponent(adminId)}&` : ""}${kind ? `kind=${kind}` : ""}`,
    {},
  );
// Read-only peek at the counters (no increment) — used to pre-fill the
// next Invoice/Quote number on the form before save.
export const apiPeekDocNumbers = (adminId?: string | null) =>
  api.get<{ quoteCounter: number; invoiceCounter: number; bosCounter?: number }>(
    `/business-settings/peek-counters${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
  );
// After a MANUALLY-typed doc number is saved, advance the server counter
// past it (idempotent $max) so the next auto number can't collide.
export const apiEnsureDocCounter = (
  kind: "invoice" | "quote" | "bos",
  value: number,
  adminId?: string | null,
) =>
  api.post<{ quoteCounter: number; invoiceCounter: number }>(
    `/business-settings/ensure-counter${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
    { kind, value },
  );

// Idempotent: every payment gets a REAL stored per-customer serial
// (#001…) — fills records saved before serials existed (Oct 2026).
export const apiBackfillPaymentSerials = () =>
  silentApi.post<{ updated: number }>(`/payments/backfill-serials`, {});

// Read-only peek at the next per-customer payment serial (what the
// backend will assign — tombstones included, never recycled).
export const apiPeekPaymentSerial = (
  customerId: string,
  adminId?: string | null,
) =>
  api.get<{ next: string }>(
    `/payments/next-serial?customerId=${encodeURIComponent(customerId)}${adminId ? `&adminId=${encodeURIComponent(adminId)}` : ""}`,
  );

// Users
export const apiListUsers = () => api.get<any[]>("/users");
export const apiCreateUser = (u: any) => silentApi.post<any>("/users", u);
export const apiUpdateUser = (id: string, patch: any) =>
  silentApi.patch<any>(`/users/${id}`, patch);
export const apiDeleteUser = (id: string) => silentApi.del<any>(`/users/${id}`);

// Subscription management (Super Admin only). Actions: assign / change /
// extend / renew / toggle_auto. `plan` = monthly | six_months | yearly.
export type SubscriptionAction =
  | "assign"
  | "change"
  | "extend"
  | "renew"
  | "toggle_auto";
export const apiUpdateUserSubscription = (
  userId: string,
  body: { action: SubscriptionAction; plan?: string; autoDisable?: boolean; reason?: string } & SubPaymentInput,
) => api.post<any>(`/users/${userId}/subscription`, body);

export type SubPaymentInput = {
  paymentStatus?: string;
  paymentAmount?: number;
  paymentDate?: string;
  paymentMode?: string;
  paymentRef?: string;
};
export type SubPaymentRow = {
  id: string;
  userId: string;
  userName?: string;
  phone?: string;
  businessName?: string;
  action: string;
  plan?: string;
  planName?: string;
  price?: number;
  days?: number;
  at: string;
  source?: string;
  paymentStatus: "paid" | "pending" | "free" | "refunded";
  amountDue?: number;
  amountPaid?: number;
  paidAt?: string;
  paymentMode?: string;
  paymentRef?: string | null;
  paymentNote?: string;
  refundAmount?: number;
  refundReason?: string;
  refundedAt?: string;
};
export type SubPaymentSummary = {
  total: number;
  received: number;
  receivedCount: number;
  pending: number;
  pendingCount: number;
  refunded: number;
  activeSubscriptions: number;
};
export const apiSubPaymentsSummary = () => api.get<SubPaymentSummary>("/subscription-payments/summary");
export const apiSubPayments = (status?: string) =>
  api.get<{ items: SubPaymentRow[] }>(`/subscription-payments${status ? `?status=${status}` : ""}`);
export const apiSubPaymentMarkPaid = (
  id: string,
  body: { amount?: number; date?: string; mode?: string; reference?: string },
) => api.post<SubPaymentRow>(`/subscription-payments/${id}/mark-paid`, body);
export const apiSubPaymentRefund = (id: string, body: { amount: number; reason: string; date?: string }) =>
  api.post<SubPaymentRow>(`/subscription-payments/${id}/refund`, body);

// Subscription plan catalogue (managed by the Super Admin). Registration
// gets only enabled plans; `all=true` (Super Admin) includes hidden ones.
export type SubPlanInfo = {
  key: string;
  name: string;
  displayName: string;
  price: number;
  durationValue: number;
  durationUnit: "days" | "months" | "years";
  description?: string;
  features: string[];
  badge?: string;
  recommended: boolean;
  enabled: boolean;
  sortOrder?: number;
  days: number;
  businessType?: "vehicle_owner" | "material_supplier" | "both";
};
/** Plans of one Business Type (plans without a type fit every type).
 *  Older accounts with no Business Type get the "both" plans. */
export const plansForBiz = (plans: SubPlanInfo[], biz?: string | null) => {
  const b = biz || "both";
  return plans.filter((p) => !p.businessType || p.businessType === b);
};
export type SubPlanInput = Omit<SubPlanInfo, "key" | "days">;
export type PlanAuditItem = {
  id: string;
  at: string;
  actorName?: string;
  action: "create" | "update" | "price_change" | "enable" | "disable";
  planKey: string;
  planName: string;
  changes: Record<string, [any, any]>;
};
export const apiGetSubscriptionPlans = (all = false) =>
  api.get<{ plans: SubPlanInfo[] }>(`/subscription-plans${all ? "?all=true" : ""}`);
export const apiCreatePlan = (p: SubPlanInput) =>
  api.post<SubPlanInfo>("/subscription-plans", p);
export const apiUpdatePlan = (key: string, p: Partial<SubPlanInput>) =>
  api.patch<SubPlanInfo>(`/subscription-plans/${encodeURIComponent(key)}`, p);
export const apiPlanAudit = () =>
  api.get<{ items: PlanAuditItem[] }>("/subscription-plans/audit");
export const apiGetMe = () => api.get<any>("/me");
export const apiGetMeSilent = () => silentApi.get<any>("/me");
/** Signed-in user's own UI language (per user, not per device). */
export const apiSetMyLanguage = (language: string) => silentApi.patch<{ language: string }>("/me/language", { language });
export const apiSetPinnedTenants = (ids: string[]) =>
  silentApi.patch<{ pinnedTenantIds: string[] }>("/me/pinned-tenants", { ids });
export type PendingReason = "payment_pending" | "payment_failed" | "plan_not_chosen" | "approval_pending";
export const apiPendingAdmins = () =>
  api.get<{ items: (any & { pendingReason: PendingReason })[] }>("/admin/pending-admins");
export type GstLookup = {
  gstin: string;
  legalName: string;
  tradeName: string;
  status: string;
  address: string;
  state: string;
};
export const apiGstLookup = (gstin: string) => api.post<GstLookup>("/gst/lookup", { gstin });
export type ChequeScan = {
  bankName: string;
  branch: string;
  ifsc: string;
  accountNumber: string;
  holderName: string;
  accountType: string;
  chequeNumber: string;
  micr: string;
  ifscVerified: boolean;
};
/** Reads printed bank details from a cheque photo (AI, online only). */
export const apiScanCheque = (image: string) => api.post<ChequeScan>("/ocr/cheque", { image });
export const apiBillingConfig = () => api.get<{ enabled: boolean }>("/billing/config");
export const apiBillingCreateLink = (plan: string) =>
  api.post<{ orderId: string; url: string }>("/billing/create-link", { plan });
export const apiBillingOrderStatus = (orderId: string) =>
  api.get<{ status: string; planName?: string }>(`/billing/orders/${encodeURIComponent(orderId)}/status`);
export type UpgradeQuote = {
  eligible: boolean;
  reason?: "already_upgraded" | "trial" | "expired" | "no_plan" | "pricing" | "unknown_type";
  fromType?: string;
  toType?: string;
  currentPlanName?: string;
  targetPlanName?: string;
  currentPrice?: number;
  targetPrice?: number;
  remainingDays?: number;
  totalDays?: number;
  amount?: number;
  expiresAt?: string;
};
export const apiUpgradeQuote = () => api.get<UpgradeQuote>("/billing/upgrade-quote");
export const apiUpgradeLink = () =>
  api.post<{ orderId: string; url: string; amount: number; planName: string }>("/billing/upgrade-link", {});
export const apiBillingOrders = (userId?: string) =>
  api.get<{ items: any[] }>(`/billing/orders${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`);
export const apiSubscriptionHistory = (userId: string) =>
  api.get<{ items: any[] }>(`/users/${encodeURIComponent(userId)}/subscription-history`);
export type RevenueMonth = { month: string; total: number; count: number };
export const apiSubscriptionRevenue = (months = 6) =>
  api.get<{ months: RevenueMonth[]; total: number }>(`/subscription-revenue?months=${months}`);

// Generic entity CRUD
export const apiList = <T>(entity: string) => api.get<T[]>(`/${entity}`);
export const apiCreate = <T>(entity: string, body: any) =>
  silentApi.post<T>(`/${entity}`, body);
export const apiUpdate = <T>(entity: string, id: string, body: any) =>
  silentApi.patch<T>(`/${entity}/${id}`, body);
export const apiDelete = (entity: string, id: string) =>
  silentApi.del<any>(`/${entity}/${id}`);

/** Fetch the DC number the backend assigned at Trip End (idempotent).
 *  Throws 409 when the trip hasn't completed yet — callers treat that
 *  as "no DC yet" and stay quiet. */
export async function apiAssignTripDc(tripId: string): Promise<string> {
  const r = await silentApi.post<{ dcNo?: string }>(`/trips/${tripId}/assign-dc`, {});
  return (r?.dcNo || "").trim();
}

/** Server's next DC serial (read-only peek) — "" when unavailable. */
export async function apiPeekNextDc(): Promise<string> {
  try {
    const r = await silentApi.get<{ dcNo?: string }>(`/trips/next-dc`);
    return (r?.dcNo || "").trim();
  } catch {
    return "";
  }
}

// Delta sync — returns everything updated since given ISO timestamp
export type SyncResponse = {
  serverTime: string;
  users: any[];
  customers: any[];
  materials: any[];
  vehicles: any[];
  drivers: any[];
  trips: any[];
  payments: any[];
  expenses: any[];
  orders?: any[];
};
export const apiSync = (since?: string) =>
  api.get<SyncResponse>(`/sync${since ? `?since=${encodeURIComponent(since)}` : ""}`);

export type CreditNoteAuditRow = {
  id: string;
  action: "created" | "cancelled" | string;
  byName?: string;
  role?: string;
  at: string;
  details?: Record<string, any>;
};
export const apiCreditNoteAudit = (creditNoteId: string) =>
  api.get<CreditNoteAuditRow[]>(`/credit-notes/audit?creditNoteId=${encodeURIComponent(creditNoteId)}`);
/** Lock GST-filed months up to `lockedUntil` ("YYYY-MM", "" = unlock all). */
export const apiSetGstLock = (lockedUntil: string, reason: string, adminId?: string | null) =>
  api.post<any>(`/business-settings/gst-lock${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`, { lockedUntil, reason });



// Super-Admin only: permanently deletes every soft-deleted row across
// every business collection. Returns a per-collection count.
export const apiPurgeDeleted = () =>
  api.post<{
    ok: boolean;
    total: number;
    byCollection: Record<string, number>;
  }>("/admin/purge-deleted", {});

// Recent sign-in events for the current user (or any user, if the
// caller is Super Admin). Powers Profile → Sign-in History.
export interface SignInEvent {
  id: string;
  userId: string | null;
  phone: string;
  success: boolean;
  reason: string;
  createdAt: string;
}
export const apiSignInEvents = (userId?: string) =>
  api.get<{ events: SignInEvent[] }>(
    `/signin-events${userId ? `?userId=${encodeURIComponent(userId)}` : ""}`,
  );

