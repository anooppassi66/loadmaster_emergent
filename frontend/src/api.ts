// Thin HTTP client wrapping the /api backend. Frontend screens keep
// their existing shape by using this in the store layer (see store.ts).

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL || "";

async function req<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  body?: any,
): Promise<T> {
  const res = await fetch(`${BASE}/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const j = await res.json();
      msg = j.detail || msg;
    } catch {}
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

// Auth / bootstrap
export const apiBootstrapStatus = () => api.get<{ hasUsers: boolean }>("/bootstrap");
export const apiBootstrap = (
  name: string,
  phone: string,
  pin: string,
  securityQuestion?: string,
  securityAnswer?: string,
) => api.post<any>("/bootstrap", { name, phone, pin, securityQuestion, securityAnswer });
export const apiSignIn = (phone: string, pin: string) =>
  api.post<any>("/signin", { phone, pin });

// Super Admin two-factor (email OTP for new devices)
export const apiSend2fa = (userId: string, deviceId: string) =>
  api.post<{ ok: boolean; expiresIn: number; deliveredTo: string }>(
    "/2fa/send",
    { userId, deviceId },
  );
export const apiVerify2fa = (userId: string, deviceId: string, code: string) =>
  api.post<{ ok: boolean; user: any }>("/2fa/verify", {
    userId,
    deviceId,
    code,
  });

// Forgot PIN
export const apiForgotStart = (role: string, phone: string) =>
  api.post<{ question: string }>("/forgot-pin/start", { role, phone });
export const apiForgotVerify = (role: string, phone: string, answer: string) =>
  api.post<{ resetToken: string; expiresInSeconds: number }>(
    "/forgot-pin/verify",
    { role, phone, answer },
  );
export const apiForgotReset = (resetToken: string, newPin: string) =>
  api.post<{ ok: boolean }>("/forgot-pin/reset", { resetToken, newPin });

export const apiCleanupUsers = () =>
  api.post<{ removed: string[]; kept: number }>(
    "/users/cleanup-duplicates",
    {},
  );

// Business settings (singleton)
export type BusinessSettings = {
  businessName?: string;
  tagline?: string;
  logo?: string;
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
};
export const apiGetBusinessSettings = (adminId?: string | null) =>
  api.get<BusinessSettings>(
    `/business-settings${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
  );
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
export const apiNextInvoiceNumber = (adminId?: string | null) =>
  api.post<{ invoiceCounter: number }>(
    `/business-settings/next-invoice${adminId ? `?adminId=${encodeURIComponent(adminId)}` : ""}`,
    {},
  );

// Users
export const apiListUsers = () => api.get<any[]>("/users");
export const apiCreateUser = (u: any) => api.post<any>("/users", u);
export const apiUpdateUser = (id: string, patch: any) =>
  api.patch<any>(`/users/${id}`, patch);
export const apiDeleteUser = (id: string) => api.del<any>(`/users/${id}`);

// Generic entity CRUD
export const apiList = <T>(entity: string) => api.get<T[]>(`/${entity}`);
export const apiCreate = <T>(entity: string, body: any) =>
  api.post<T>(`/${entity}`, body);
export const apiUpdate = <T>(entity: string, id: string, body: any) =>
  api.patch<T>(`/${entity}/${id}`, body);
export const apiDelete = (entity: string, id: string) =>
  api.del<any>(`/${entity}/${id}`);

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
};
export const apiSync = (since?: string) =>
  api.get<SyncResponse>(`/sync${since ? `?since=${encodeURIComponent(since)}` : ""}`);
