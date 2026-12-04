export type Customer = {
  id: string;
  /** Customer-specific sale rate per material id (beats Material.saleRate). */
  materialRates?: Record<string, number> | null;
  /** Tenant scope — which Admin owns this customer (null = legacy / super-admin). */
  adminId?: string | null;
  /** Party kind (future Suppliers ledger): "customer" = we receive money,
   *  "supplier" = we owe money. Missing on legacy rows = customer. */
  partyType?: PartyType | null;
  name: string;
  phone: string;
  email?: string;
  contactPerson?: string;
  altPhone?: string;
  /** Short personal note (Customer Profile → Notes). */
  notes?: string;
  /** Small JPEG data URI (Customer Profile photo). */
  photo?: string;
  /** Billing address line (door no, street, area). */
  address?: string;
  city?: string;
  /** State label, same as Place of Supply: "Telangana (36)". */
  state?: string;
  pincode?: string;
  /** Shipping: true/undefined = same as billing; else shippingAddresses. */
  shippingSameAsBilling?: boolean;
  shippingAddresses?: ShippingAddress[];
  /** Customer's GST number — auto-fills the Bill To GSTIN on quotes/invoices. */
  gstin?: string;
  /** Business / Ledger Name — auto-filled from the GST Legal Name on Fetch.
   *  Kept separate from `name` (the Display Name used across the app). */
  ledgerName?: string;
  /** Customer Type picked on the New Customer page. Trips inherit this
   *  automatically as their Bill Type (drives the All Trips GST /
   *  Non-GST tabs), and GST customers get the GST-invoice ledger view.
   *  Undefined on legacy records = treated as Non-GST. */
  customerType?: "gst" | "non_gst" | null;
  /** Optional GPS pin for the customer's default delivery site. Used
   *  to pre-fill the Delivery Location on a new trip and compute an
   *  approximate Haversine distance. */
  siteLat?: number | null;
  siteLng?: number | null;
  openingBalance?: number; // amount customer already owes (Dr)
  advancePayment?: number; // amount customer has paid in advance (Cr)
  /** Payment terms: a trip is Overdue this many days after its date (default 30). */
  creditDays?: number | null;
  /** Flag to remind you to follow up with this customer (highlighted on Home). */
  followUp?: boolean;
  /** ISO timestamp of when the follow-up flag was set. */
  followUpAt?: string | null;
  /** Optional note attached to the follow-up (e.g. "Called Mon", "Promised Fri"). */
  followUpNote?: string;
  /** User id of the person who last set the follow-up flag. Used to
   *  send the "follow-up cleared" notification only to that supervisor
   *  instead of all supervisors in the tenant. */
  followUpByUserId?: string | null;

  createdAt: string;
};

export type Material = {
  id: string;
  adminId?: string | null;
  name: string;
  /** GST HSN/SAC code — auto-fills quote/invoice line items. */
  hsn?: string;
  /** Default line description on quotes / invoices (editable per bill). */
  description?: string;
  /** Default rates — auto-fill new trips (editable per trip). */
  purchaseRate?: number | null;
  saleRate?: number | null;
  createdAt?: string;
};

export type Vehicle = {
  id: string;
  adminId?: string | null;
  number: string;
  createdAt?: string;
};

/**
 * A saved loading point — the origin of a trip (quarry, plant, godown).
 * Stored per-tenant like Materials / Vehicles. Optional lat/lng let us
 * compute a Haversine straight-line distance to the delivery location
 * without depending on any paid mapping API.
 */
export type PartyType = "customer" | "supplier";

export type LoadingPoint = {
  id: string;
  adminId?: string | null;
  name: string;
  /** Supplier party who sells at this loading point (future Suppliers ledger). */
  supplierId?: string | null;
  lat?: number | null;
  lng?: number | null;
  createdAt: string;
};

export type DriverType = "salaried" | "rent";

export type Driver = {
  id: string;
  adminId?: string | null;
  name: string;
  phone?: string;
  driverType?: DriverType; // defaults to "salaried"
  monthlySalary?: number; // used when driverType === "salaried"
  dailyRent?: number; // used when driverType === "rent"
  /** Shift pattern: "24h" | "day" | "night". Informational — surfaced on
   *  the driver card/detail so ops know who covers which slot. */
  dutyType?: "24h" | "day" | "night";
  /** Pay multiplier applied to the per-day earned amount for 24h / night
   *  duty drivers (e.g. 1.5 for night). Defaults to 1 when unset. */
  dutyMultiplier?: number;
  /** If the admin has enabled driver login for this driver, this is the
   *  id of the corresponding User record (role="driver"). Used by the
   *  Add Driver form to disable / rotate the login without hunting the
   *  users list, and by the Driver Dashboard to double-check identity. */
  userId?: string;
  /** When true, the "Enable Driver Login" toggle is on and the driver
   *  can sign in with their phone + PIN. Kept as an explicit flag so
   *  the admin can see the state even before the User row syncs down. */
  loginEnabled?: boolean;
  /** When true the driver is deactivated: hidden from driver pickers
   *  (trips, attendance, expenses) and their login (if any) is blocked.
   *  Historical records still show their name. */
  disabled?: boolean;
  /** Driver's UPI ID / VPA (e.g. name@okhdfc). Set from Add/Edit Driver;
   *  the Give Advance sheet uses it to fire a pre-filled PhonePe /
   *  Google Pay intent. Optional — advances can still be recorded
   *  manually without it. */
  upiId?: string;
};

export type Trip = {
  id: string;
  adminId?: string | null;
  customerId: string;
  date: string; // ISO string
  dcNo: string;
  /** GST customer trip (set at create): billed via GST invoice, never gets a DC. */
  gstTrip?: boolean;
  /** Purchase-side photos (weigh slip, royalty, e-way bill, …). billPhoto /
   *  royaltyPhoto mirror the first two for older screens. */
  purchasePhotos?: string[];
  billPhoto?: string; // weigh slip photo — data URL or file URI
  royaltyPhoto?: string; // royalty / e-way bill photo — data URL or file URI
  /** Proof-of-Delivery photo captured on the End Trip sheet — data URL
   *  or file URI. */
  podPhoto?: string;
  /** Multiple POD photos (Jun 2026); podPhoto mirrors the first. */
  podPhotos?: string[];
  podPhotoLabels?: string[];
  siteLandmark?: string;
  /** ID of the LoadingPoint (origin) the trip started from. */
  loadingPointId?: string | null;
  /** Denormalized loading-point name so ledgers stay readable if the
   *  underlying LoadingPoint is later deleted. */
  loadingPointName?: string;
  /** Full address of the loading place (shown under its name). */
  loadingAddress?: string | null;
  /** Loading-point coordinates captured at save time. */
  loadingLat?: number | null;
  loadingLng?: number | null;
  /** Delivery-location coordinates captured at save time (may be
   *  copied from the customer's default site, or pinned live). */
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  /** Free-form delivery address label saved from the map picker (e.g.
   *  a reverse-geocoded street name or a user-typed search result). */
  deliveryAddress?: string | null;
  /** Google Place ID + the place's own name when a specific place was picked. */
  deliveryPlaceId?: string | null;
  deliveryPlaceName?: string | null;
  /** Straight-line distance in km, computed via Haversine when both
   *  sets of coords are known. Null when either point is missing. */
  distanceKm?: number | null;
  materialId: string;
  /**
   * Denormalized material name at the time of writing. Falls back to this
   * when the referenced material is missing (e.g. was deleted or not yet
   * synced from another device).
   */
  materialName?: string;
  /** Denormalized customer name (same reasoning). */
  customerName?: string;
  /** Denormalized vehicle number (same reasoning). */
  vehicleNumber?: string;
  /** Denormalized driver name (same reasoning). */
  driverName?: string;
  // Sale side
  quantity: number;
  rate: number;
  amount: number;
  // Purchase side (COGS)
  purchaseQuantity?: number;
  purchaseRate?: number;
  /** Per-trip expenses (Add Trip, Jun 2026) — Net Profit only, not in Expenses ledger. */
  tripFuel?: number | null;
  tripLoadingCharges?: number | null;
  tripOtherExpenses?: number | null;
  costPerUnit?: number; // legacy fallback
  vehicleId?: string | null;
  driverId?: string | null;
  /** Who assigned this trip to the driver (set by the Trip Overview
   *  "Assign Driver" flow). Shown on the driver's own dashboard as
   *  "Assigned by: {name}" so the card doesn't waste a row repeating
   *  the driver's own name. */
  assignedByUserId?: string | null;
  assignedByName?: string | null;
  /** Set when a DRIVER completes the loading step from their own
   *  dashboard — lets the Trips card footer show "Created by: {driver}"
   *  for driver-completed loads without rewriting createdByUserId
   *  (which supervisors rely on for their own-trips filters). */
  loadingByUserId?: string | null;
  loadingByName?: string | null;
  createdAt: string;
  // Draft workflow (Supervisor creates → Admin approves)
  // Extended lifecycle for the "Create New Trip → Loading → Draft"
  // flow. Trips created via the quick 4-field form start in `new`,
  // become `loading` when the user starts the trip from the Loading
  // bottom sheet, then `completed` after Trip End, and finally `draft`
  // via the card's "Save & Move to Draft" button (this is the state
  // that the existing Draft Trips list shows).
  status?: "new" | "loading" | "completed" | "draft" | "published" | "cancelled";
  /**
   * Bill type inherited from the customer's Customer Type when the
   * trip's sale details are saved: "gst" or "non_gst". Drives the
   * All Trips → Draft / Non-GST / GST tabs.
   * Trips saved before this field existed count as Non-GST.
   */
  billType?: "gst" | "non_gst" | null;
  createdByUserId?: string | null;
  /** Creator's display name, stamped at create (for "Created by"). */
  createdByName?: string | null;
  /** When this trip is billed on a GST invoice its debit is not counted
   *  again in the ledger — the invoice total supersedes it. */
  invoicedInInvoiceId?: string | null;
  /** Denormalized invoice number (e.g. "INV-000008") so the Load Card can
   *  show it even when the quotes cache isn't loaded or the invoice was
   *  later deleted. */
  invoicedInInvoiceNumber?: string | null;
  invoicedAt?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
  /** "YYYY-MM-DD" — delivery/unloading date picked on the End Trip
   *  sheet (defaults to the end day; editable via Edit Delivery). */
  unloadingDate?: string | null;
  /** ISO timestamp — when Trip End was pressed. Set once; Edit
   *  Delivery keeps the original. */
  completedAt?: string | null;
  /** Free-form site label captured on the quick Create-New-Trip
   *  form. Used to pre-fill the Delivery Location and shown on the
   *  in-app notification card. */
  siteLocation?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  /**
   * How the purchase-side cash for this trip was funded:
   * - "advance": deducted from the supervisor's cash advance ledger.
   * - "admin_paid": admin paid the seller/quarry directly, so this trip
   *   is NOT counted against the supervisor's balance.
   * Defaults to "advance" for backward-compatibility.
   */
  paymentSource?: "advance" | "admin_paid";
  /** Set when an admin/supervisor paid the purchase from the SELECTED
   *  driver's advance wallet on the Loading sheet (client rule, Oct
   *  2026 — the Payment Type picker follows the selected driver for
   *  every role). Tells the wallet math exactly whose advance to
   *  deduct, so the loader's/supervisor's own wallet never
   *  double-counts the same purchase. Legacy trips simply omit it. */
  advanceWalletDriverId?: string | null;
  /** Outgoing supplier payment recorded via Pay Now (UPI QR scan).
   *  Set together when the payment succeeds; all absent when unpaid. */
  purchasePaidVia?: "upi";
  purchasePaidAt?: string;
  purchasePaidToName?: string;
  purchasePaidToVpa?: string;
  purchasePaidAmount?: number | null;
  /** Method of a paid-now supplier payment entered on Add Trip (admin). */
  purchasePaidMode?: string | null;
  /** Supplier this purchase is booked to. Absent → the loading point's supplier. */
  purchaseSupplierId?: string | null;
};

export type UserRole = "super_admin" | "admin" | "supervisor" | "driver";

export type UserPermissions = {
  // ---- Supervisor scope (booleans on Add flows) ----
  canAddCustomer: boolean;
  canAddVehicle: boolean;
  canAddDriver: boolean;
  canAddExpense: boolean;
  canMarkAttendance: boolean;
  /** Access to the "Create Bill" manual weighbridge/invoice entry flow
   *  (`/create-bill`) and the "My Bills" history list (`/bills`).
   *  Defaults to `true` when undefined so upgrades don't accidentally
   *  yank the feature from existing users. */
  canCreateBill?: boolean;
  // ---- Admin scope (module access; Super Admin can toggle per Admin) ----
  // When any of these is `false` the entire feature is hidden for that admin
  // (bottom-tab, quick action, manage-screen entry, edit affordances).
  // Undefined defaults to true so existing admins are not accidentally locked
  // out on upgrade.
  canAccessCustomers?: boolean;
  canAccessTrips?: boolean;
  canAccessDrivers?: boolean;
  canAccessVehicles?: boolean;
  canAccessMaterials?: boolean;
  canAccessPayments?: boolean;
  canAccessExpenses?: boolean;
  canAccessReports?: boolean;
  canAccessQuotesInvoices?: boolean;
  canManageSupervisors?: boolean;
  canViewDashboardAnalytics?: boolean;
  canEditBranding?: boolean;
};

export const DEFAULT_SUPERVISOR_PERMISSIONS: UserPermissions = {
  canAddCustomer: true,
  canAddVehicle: true,
  canAddDriver: true,
  canAddExpense: true,
  canMarkAttendance: true,
  canCreateBill: true,
};

/** Full access — used as the default for freshly created Admins. */
export const DEFAULT_ADMIN_PERMISSIONS: UserPermissions = {
  canAddCustomer: true,
  canAddVehicle: true,
  canAddDriver: true,
  canAddExpense: true,
  canMarkAttendance: true,
  canCreateBill: true,
  canAccessCustomers: true,
  canAccessTrips: true,
  canAccessDrivers: true,
  canAccessVehicles: true,
  canAccessMaterials: true,
  canAccessPayments: true,
  canAccessExpenses: true,
  canAccessReports: true,
  canAccessQuotesInvoices: true,
  canManageSupervisors: true,
  canViewDashboardAnalytics: true,
  canEditBranding: true,
};

/** Business Type → default Admin features (mirrors backend
 *  `biz_default_permissions`). Material Suppliers start without the
 *  vehicle & driver modules; Vehicle Owner and "both" get everything. */
export function bizDefaultPermissions(businessType?: string | null): UserPermissions {
  // Create Bill starts OFF for every Business Type (Super Admin enables it).
  const base = { ...DEFAULT_ADMIN_PERMISSIONS, canCreateBill: false };
  if (businessType !== "material_supplier") return base;
  return {
    ...base,
    canAccessVehicles: false,
    canAccessDrivers: false,
    canAddVehicle: false,
    canAddDriver: false,
    canMarkAttendance: false,
  };
}

/** Ordered list of admin-scope permission keys (used to render the toggle UI
 * and to enumerate access checks). */
export const ADMIN_PERMISSION_MODULES: {
  key: keyof UserPermissions;
  label: string;
  description: string;
}[] = [
  { key: "canAccessCustomers", label: "Customers", description: "View and manage the customer ledger" },
  { key: "canAccessTrips", label: "Trips", description: "Log deliveries and view trip history" },
  { key: "canAccessDrivers", label: "Drivers", description: "Manage drivers, attendance & salaries" },
  { key: "canAccessVehicles", label: "Vehicles", description: "Add and manage vehicle numbers" },
  { key: "canAccessMaterials", label: "Materials", description: "Maintain the material list" },
  { key: "canAccessPayments", label: "Payments", description: "Record and view customer payments" },
  { key: "canAccessExpenses", label: "Expenses", description: "Log driver / vehicle expenses" },
  { key: "canAccessReports", label: "Reports & PDFs", description: "Generate ledger and monthly PDFs" },
  { key: "canAccessQuotesInvoices", label: "Quotes & Invoices", description: "Create quotes and tax invoices" },
  { key: "canCreateBill", label: "Create Bill", description: "Print manual weighbridge / invoice bills" },
  { key: "canManageSupervisors", label: "Manage Supervisors", description: "Add and edit supervisor users" },
  { key: "canViewDashboardAnalytics", label: "Dashboard Analytics", description: "See net balance, P&L widgets" },
  { key: "canEditBranding", label: "Business Name & Logo", description: "Edit the tenant's branding" },
];

/**
 * Every supervisor-scope permission requires the parent admin to have the
 * corresponding module access. If the admin does not have the required
 * key, the supervisor CANNOT be granted that permission — this is the
 * cascade that guarantees a supervisor is always a strict subset of their
 * admin's permissions.
 *
 *   Super Admin → Admin permissions → Supervisor permissions
 */
export const SUPERVISOR_KEY_REQUIRES: Partial<
  Record<keyof UserPermissions, keyof UserPermissions>
> = {
  canAddCustomer: "canAccessCustomers",
  canAddVehicle: "canAccessVehicles",
  canAddDriver: "canAccessDrivers",
  canAddExpense: "canAccessExpenses",
  canMarkAttendance: "canAccessDrivers",
};

/** True if the admin's permissions allow granting the given supervisor
 * permission. For supervisor-scope action keys (canAdd*, canMarkAttendance)
 * we look up the gating module via `SUPERVISOR_KEY_REQUIRES`. For
 * admin-scope module keys (canAccess*, canManageSupervisors, etc.) we
 * check the admin's own permission for that same key. Missing keys are
 * treated as granted so legacy admins default to full access. */
export function adminCanGrant(
  admin: UserPermissions | undefined | null,
  key: keyof UserPermissions,
): boolean {
  // For a supervisor-scope key, resolve to its admin-scope gate.
  const gate = SUPERVISOR_KEY_REQUIRES[key] ?? key;
  const val = admin?.[gate];
  // Treat both undefined AND null (Mongo-echoed unset Optional field)
  // as "granted" — only a literal `false` denies. This matches the
  // runtime hasAccess() semantics so the two never disagree.
  return val === undefined || val === null ? true : Boolean(val);
}

/** Clip a supervisor's permissions to the intersection of the admin's
 * permissions. Returns a new object.
 *
 * Rules:
 * 1. Every module (canAccess*) key on the supervisor must be a subset of
 *    the admin's — if admin has canAccessTrips=false, supervisor also
 *    loses canAccessTrips regardless of what the caller passed in.
 * 2. Every action (canAddX / canMarkAttendance) key is derived from the
 *    matching module gate — supervisor.canAddCustomer = supervisor's
 *    canAccessCustomers AND admin's canAccessCustomers. This keeps the
 *    old canAdd* gates in sync with the module-level toggles surfaced in
 *    the "Set Permissions" modal.
 */
export function clipSupervisorPermissions(
  supervisor: UserPermissions | undefined | null,
  admin: UserPermissions | undefined | null,
): UserPermissions {
  const base: UserPermissions = {
    ...DEFAULT_SUPERVISOR_PERMISSIONS,
    ...(supervisor || {}),
  };
  // 1) Clip module (canAccess*) keys down to the admin's set. We never
  //    grant a supervisor a module the admin lacks.
  for (const mod of ADMIN_PERMISSION_MODULES) {
    const adminHas = adminCanGrant(admin, mod.key);
    if (!adminHas) {
      (base as any)[mod.key] = false;
    } else {
      // preserve whatever caller supplied; default `undefined` stays
      // undefined so the runtime evaluator treats it as granted, matching
      // legacy behaviour.
    }
  }
  // 2) Derive supervisor-scope action keys from the corresponding module.
  for (const [sup_key, admin_gate] of Object.entries(SUPERVISOR_KEY_REQUIRES)) {
    const supModule = (base as any)[admin_gate];
    const supHasModule =
      supModule === undefined || supModule === null ? true : Boolean(supModule);
    const adminHasModule = adminCanGrant(admin, admin_gate as keyof UserPermissions);
    (base as any)[sup_key] = supHasModule && adminHasModule;
  }
  return base;
}

export type User = {
  id: string;
  name: string;
  phone: string;
  /** Legacy plaintext 4-digit PIN. Kept optional for backward-compat
   *  with older locally-cached records that haven't been re-synced
   *  after the bcrypt migration. New writes always populate `pinHash`
   *  instead and this field is silently pruned server-side. */
  pin?: string;
  /** Bcrypt hash of the 4-digit PIN. Preferred field for both online
   *  (server) and offline (bcryptjs on-device) sign-in verification. */
  pinHash?: string;
  role: UserRole;
  /** Supervisors only: fixed monthly salary set by the admin. */
  monthlySalary?: number;
  /** What the business does — chosen at registration (client request,
   *  Oct 2026): "vehicle_owner" | "material_supplier" | "both".
   *  Reserved for feature tailoring. */
  businessType?: string;
  /** ID of the user who created this user (usually an admin creating a supervisor). */
  createdBy?: string | null;
  createdAt: string;
  disabled?: boolean;
  permissions?: UserPermissions;
  securityQuestion?: string;
  // securityAnswerHash is server-side only; not exposed on the client
  /** Activation lifecycle for self-registered admins.
   *  "active"   → normal login allowed (default)
   *  "pending"  → registered via OTP, waiting for Super Admin approval
   *  "rejected" → Super Admin refused activation
   */
  status?: "active" | "pending" | "rejected";
  /** Short free-text note typed by the Super Admin when rejecting a
   *  pending admin. Surfaced back to the admin on their next login
   *  attempt so they know what needs fixing. Cleared on restore. */
  rejectionReason?: string;
  /** Gmail address captured during OTP registration (admins only). */
  gmail?: string;
  /** Business name captured during self-registration (admins only). Shown
   *  to the Super Admin so they can identify which company an incoming
   *  admin belongs to before approving. */
  businessName?: string;
  /** Device IDs that have completed email 2FA for this user. Only the
   *  Super Admin is 2FA-gated today, but the field is safe on every
   *  user record. */
  trustedDevices?: string[];
  // ---------- Subscription (managed by Super Admin) ----------
  /** "monthly" (30d) | "six_months" (182d) | "yearly" (365d). */
  subscriptionPlan?: SubscriptionPlan | null;
  /** ISO timestamp when the current plan started. */
  subscriptionStartAt?: string | null;
  /** ISO timestamp when the current plan expires. Once this is in the
   *  past AND `subscriptionAutoDisable` is true, sign-in is blocked. */
  subscriptionExpiresAt?: string | null;
  /** Auto-block sign-in on expiry. Defaults to `true` on the server. */
  subscriptionAutoDisable?: boolean;
  /** Self-registered Admin who hasn't finished first-time Business Setup. */
  needsBusinessSetup?: boolean | null;
  /** Plan picked on the Registration page — a request only; the Super
   *  Admin assigns the real plan when activating. */
  requestedPlan?: SubscriptionPlan | null;
  /** Snapshots (name / price / days) saved by the backend — later plan
   *  catalogue edits never change these. */
  requestedPlanName?: string | null;
  requestedPlanPrice?: number | null;
  subscriptionPlanName?: string | null;
  subscriptionPrice?: number | null;
  subscriptionDays?: number | null;
  /** For users with role="driver", the id of the Driver record they
   *  represent. Set when an admin ticks "Enable Driver Login" on the
   *  Add Driver screen. Used by the Driver Dashboard to pull the
   *  driver's profile + assigned trips without re-lookup by phone. */
  driverId?: string;
};

export type SubscriptionPlan = string;

export const SUBSCRIPTION_PLANS: {
  key: SubscriptionPlan;
  label: string;
  short: string;
  days: number;
}[] = [
  { key: "trial", label: "Free Trial", short: "Free Trial", days: 30 },
  { key: "monthly", label: "Monthly Plan", short: "1 Month", days: 30 },
  { key: "six_months", label: "6 Months Plan", short: "6 Months", days: 182 },
  { key: "yearly", label: "Yearly Plan", short: "1 Year", days: 365 },
];

export const SECURITY_QUESTIONS = [
  "What is your mother's name?",
  "What was the name of your first school?",
  "What is your favourite food?",
  "What is your birth city?",
  "What is your pet's name?",
  "Who is your best friend?",
] as const;

export const PAYMENT_METHODS = [
  "Cash",
  "PhonePe",
  "Google Pay",
  "Cheque",
  "Account Transfer",
  "Other",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type Payment = {
  id: string;
  adminId?: string | null;
  customerId: string;
  /** "in" = received from a customer (missing = in), "out" = paid to a supplier. */
  direction?: "in" | "out" | null;
  date: string;
  amount: number;
  method?: PaymentMethod;
  note?: string;
  /** Set when the payment was recorded against a specific GST invoice. */
  invoiceId?: string | null;
  receiptNo?: string | null; // receipt serial shown in the ledger (#001…)
  /** Paid-now payment saved with this manual supplier purchase. */
  supplierPurchaseId?: string | null;
  createdAt: string;
};

export type Expense = {
  id: string;
  adminId?: string | null;
  date: string;
  category: string;
  amount: number;
  note?: string;
  driverId?: string | null;
  createdByUserId?: string | null;
  createdAt: string;
  // Only meaningful when the expense is authored by a supervisor.
  // "advance" (default) deducts from the supervisor's advance balance;
  // "admin_paid" means the admin footed the bill directly so the
  // supervisor's ledger is untouched.
  paymentSource?: "advance" | "admin_paid";
  // Capture *how* the admin paid (Cash / UPI / Bank Transfer / ...).
  // Mostly used for Driver Advance / Driver Salary rows so the Advances
  // transaction history can show the payment method next to each row.
  /** Lorry this expense belongs to (Fuel / Service / Toll). */
  vehicleId?: string | null;
  paymentMethod?: string | null;
  // Set when this expense is a "Driver Advance Used" row created during
  // a trip workflow. Lets the trip detail page cross-link to the exact
  // deduction and the Advances history show which trip spent the money.
  tripId?: string | null;
  // For settlement rows: the date-wise advance section (YYYY-MM-DD)
  // this settlement was made against, so it stays inside that advance
  // card even when the settlement's own date is different.
  advanceDate?: string | null;
  /** Who physically handed over the advance — "Myself (Admin)", a
   *  supervisor name, or free text when Other. (Give Advance popup.) */
  givenBy?: string | null;
  /** UPI / bank transaction reference for the advance payment. */
  txnRef?: string | null;
  /** Diesel/Fuel bill photo (data URL) — required for wallet-funded
   *  Diesel/Fuel entries from the Advance & Expense ledger (Oct 2026). */
  billPhoto?: string | null;
};

/**
 * Immutable row in a supervisor's cash ledger with their parent admin.
 * `advance` = admin handed cash to supervisor; `settlement` = supervisor
 * returned money/leftover balance to admin. Trip purchases and expenses
 * that consume the advance are inferred from the `trips` and `expenses`
 * collections filtered by createdByUserId, so history is never rewritten.
 */
export type SupervisorLedgerType = "advance" | "settlement";

/** One salary pay-out to a supervisor for a month (YYYY-MM). */
export type SupervisorSalary = {
  id: string;
  adminId?: string | null;
  supervisorId: string;
  month: string;
  amount: number;
  advanceDeducted?: number;
  /** supervisor_ledger settlement written for the advance recovery. */
  ledgerEntryId?: string | null;
  date: string;
  method?: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
};
export type SupervisorLedgerEntry = {
  id: string;
  adminId?: string | null;
  supervisorId: string;
  type: SupervisorLedgerType;
  amount: number;
  date: string;
  note?: string;
  /** For settlements — who received the money from the supervisor.
   *  Free-text, e.g. "Ravindar" or "Office Cashier". */
  receivedBy?: string | null;
  /** For settlements — the method used: Cash / UPI / Bank Transfer / Other. */
  paymentMethod?: string | null;
  /** For settlements — the date-wise advance section (YYYY-MM-DD) this
   *  settlement belongs to, so it stays in that card when its own
   *  settlement date differs. */
  advanceDate?: string | null;
  /** Who physically handed over the advance (Give Advance popup). */
  givenBy?: string | null;
  /** UPI / bank transaction reference for the advance payment. */
  txnRef?: string | null;
  createdByUserId?: string | null;
  createdAt: string;
  updatedAt?: string;
};

export type AttendanceStatus = "present" | "half" | "absent";

export type QuoteItemDTO = {
  name: string;
  description?: string;
  hsn: string;
  qty: number;
  rate: number;
  cgstPct: number;
  sgstPct: number;
  /** Inter-state supply: full GST rate as IGST (CGST/SGST are 0). */
  igstPct?: number;
};

export type EwayBill = {
  status: "draft" | "generated" | "cancelled" | "excluded";
  /** Generated straight from the app through the GSP (not the JSON route). */
  direct?: boolean;
  /** Portal print link returned on generation. */
  printUrl?: string;
  /** Part B history — every vehicle the load moved on. */
  vehicles?: { vehicleNo: string; at: string; reason?: string }[];
  /** 12-digit EWB number from the portal. */
  number?: string;
  generatedAt?: string;
  validUntil?: string;
  fromPin?: string;
  fromPlace?: string;
  toPin?: string;
  toPlace?: string;
  toAddress?: string;
  distanceKm?: number;
  vehicleNo?: string;
  transporterId?: string;
  transporterName?: string;
  cancelledAt?: string;
  cancelReason?: string;
  updatedAt?: string;
};

export type QuoteDocType = "quote" | "invoice";

/** Credit Note against an issued invoice — own collection, invoice untouched. */
export type CreditNote = {
  id: string;
  adminId?: string | null;
  number: string; // CN-001
  date: string; // YYYY-MM-DD
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate?: string;
  customerId?: string | null;
  billOfSupply?: boolean;
  billToName: string;
  billToLegalName?: string;
  billToGstin?: string;
  billToAddress?: string;
  placeOfSupply?: string;
  reason: "material_return" | "rate_difference" | "discount" | "other";
  reasonNote?: string;
  /** sourceIndex = line of the original invoice (material return / rate diff). */
  items: (QuoteItemDTO & { sourceIndex?: number })[];
  subTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount?: number;
  total: number;
  status: "active" | "cancelled";
  cancelReason?: string;
  cancelledAt?: string;
  createdBy?: string | null;
  createdAt: string;
  updatedAt?: string;
  /** Local only: active refunds paid out of this CN (attached on read). */
  refunded?: number;
};

/** Money paid back to the customer out of a credit note. */
export type CreditNoteRefund = {
  id: string;
  adminId?: string | null;
  creditNoteId: string;
  customerId?: string | null;
  amount: number;
  date: string;
  method?: string;
  note?: string;
  status: "active" | "cancelled";
  cancelReason?: string;
  cancelledAt?: string;
  createdBy?: string | null;
  createdAt: string;
  updatedAt?: string;
};
export type QuoteStatus = "draft" | "sent" | "paid";

export type QuoteRecord = {
  id: string;
  adminId?: string | null;
  number: string; // QT-000001 or INV-000001
  documentType: QuoteDocType;
  /** Invoice issued by a non-GST-registered business (no tax). */
  billOfSupply?: boolean;
  status?: QuoteStatus;
  /** Convert-from-trips invoices: trips to bill once the invoice is sent
   *  (a DRAFT reserves them; saveQuote links them on send, then clears). */
  pendingTripIds?: string[];
  /** Customer's purchase order number (optional, invoices). */
  poNumber?: string;
  /** Payment due date "YYYY-MM-DD" (invoices). Missing on older invoices →
   *  due = invoice date + customer credit days, as before. */
  dueDate?: string;
  /** Quote Expiry Date "YYYY-MM-DD" (quotes only). */
  expiryDate?: string;
  date: string; // YYYY-MM-DD
  customerId?: string | null;
  billToName: string;
  /** Customer's GST Legal / Ledger Name — printed as Bill To on the PDF. */
  billToLegalName?: string;
  billToGstin?: string;
  billToAddress?: string;
  /** Only when the customer ships somewhere other than billing. */
  shipToAddress?: string;
  placeOfSupply?: string;
  items: QuoteItemDTO[];
  subTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  /** Inter-state invoice tax (CGST/SGST are 0 then). */
  igstAmount?: number;
  total: number;
  notes?: string;
  /** POD / Bill photos attached by hand (data URLs) — never printed. */
  attachments?: string[];
  /** E-Way Bill details (Phase 1 — generated on the portal, tracked here). */
  ewb?: EwayBill | null;
  /** VOID GST invoice — kept for the record, excluded from all totals. */
  voided?: boolean;
  voidReason?: string;
  voidedAt?: string;
  voidedBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type Attendance = {
  id: string;
  adminId?: string | null;
  driverId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note?: string;
  /** auto_trip = created by trip save; manual/undefined = user-marked. */
  source?: "auto_trip" | "manual";
  createdAt: string;
};

// ---------------- Driver Daily Bhatta (per-day allowance) ----------------
export type BhattaStatus = "pending" | "paid";

export type DriverBhatta = {
  id: string;
  adminId?: string | null;
  driverId: string;
  date: string; // YYYY-MM-DD — multiple loads on the same date stay separate
  amount: number;
  status: BhattaStatus;
  /** Linked trip/load id when auto-created from Add Trip. */
  tripId?: string | null;
  /** Human-readable load label (DC no  customer) for history. */
  tripLabel?: string;
  /** Optional note entered on the manual bhatta form. */
  note?: string;
  /** Vehicle the driver picked on the manual Save Expenses form. */
  vehicleId?: string | null;
  vehicleNumber?: string;
  paidAt?: string | null; // ISO timestamp when status flips to "paid"
  createdAt?: string;
  updatedAt?: string;
};

export type LedgerRow =
  | ({ type: "trip" } & Trip & { materialName?: string; vehicleNumber?: string })
  | ({ type: "payment" } & Payment);

export type Gstr2bStatus = "pending" | "verified";
export type PurchaseReturnStatus = "pending" | "filed";

export type PurchaseBill = {
  id: string;
  adminId?: string | null;
  /** Linked supplier party (optional; sellerName stays the printed name). */
  supplierId?: string | null;
  sellerName: string;
  sellerGstin?: string;
  /** Invoice Tracker category (Material, Tyres, Spare Parts, Service, Repairs, Other). */
  category?: string;
  vehicleId?: string | null;
  /** DD-MM-YYYY date the vendor was paid. */
  paidDate?: string;
  /** "pending" = paid, vendor invoice not yet received. Missing = received (legacy). */
  invoiceStatus?: "pending" | "received";
  gstPercent?: number;
  /** DD-MM-YYYY date to run the "GST Filing Check" reminder. */
  reminderDate?: string;
  invoiceNo: string;
  invoiceDate: string; // DD-MM-YYYY on the wire (displayed as DD/MM/YYYY; formatDate tolerates legacy ISO)
  taxableAmount: number;
  totalAmount: number;
  billPhoto?: string; // data URL / file URI
  gstr2bStatus: Gstr2bStatus;
  returnStatus: PurchaseReturnStatus;
  returnMarkedAt?: string;
  note?: string;
  createdAt: string;
  updatedAt?: string;
};

// ------------------------------------------------------------------
// Order — lightweight booking placed by Admin/Supervisor. Becomes a
// full Trip only once "Loading" is completed. Kept as a separate
// entity from Trip so the existing Add Trip flow stays untouched.
// ------------------------------------------------------------------

export type OrderStatus =
  | "new"        // freshly created, action still allowed the same day
  | "pending"    // auto-transitioned the day after `orderDate` if no action
  | "loading"    // "Loading Order" tapped but purchase details not saved yet
  | "draft"      // purchase qty + bill photo saved (ready to become a Trip)
  | "completed"  // converted to a Trip (kept for history)
  | "cancelled";

export type Order = {
  id: string;
  /** Tenant scope. Null for legacy / super-admin globals. */
  adminId?: string | null;
  /** User id (Admin or Supervisor) that placed the order. */
  createdBy?: string | null;
  customerId: string;
  customerName?: string;      // denormalised for list rendering
  materialId: string;
  materialName?: string;      // denormalised for list rendering
  siteLocation?: string;      // free-text site address
  orderDate: string;          // "YYYY-MM-DD" — the date the user picked
  status: OrderStatus;
  /** "YYYY-MM-DD" — populated only when the order auto-moves to Pending
   *  the day after `orderDate`. Once set, it stays with the order
   *  even after loading so the detail page can show it forever. */
  pendingSince?: string | null;
  // Filled during "Loading Order" step
  purchaseQuantity?: number | null;
  purchaseRate?: number | null;
  purchaseBillPhoto?: string | null;
  loadedAt?: string | null;
  // Filled during "Delivery details" step (Draft status)
  dcNo?: string | null;
  saleQuantity?: number | null;
  saleRate?: number | null;
  vehicleId?: string | null;
  driverId?: string | null;
  deliveryLocation?: string | null;
  // Set once the Order has been converted into a full Trip.
  tripId?: string | null;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancelReason?: string;
  createdAt: string;
  updatedAt?: string;
};


/** Manual credit purchase from a supplier — Supplier ledger only. */
export type SupplierPurchase = {
  id: string;
  adminId?: string | null;
  supplierId: string;
  amount: number;
  /** Optional Qty × Rate breakdown (amount = qty × rate when both set). */
  qty?: number | null;
  unit?: string | null;
  rate?: number | null;
  date: string; // ISO
  note?: string; // Description
  photo?: string | null;
  /** Optional material bought — the ledger card heading. */
  materialId?: string | null;
  materialName?: string | null;
  createdAt: string;
  updatedAt?: string;
};

/** Notes → Sites: building site + builder contact (Admin & Supervisor). */
export type Site = {
  id: string;
  adminId?: string | null;
  name: string;
  builderName?: string;
  builderPhone?: string;
  location?: string;
  pincode?: string;
  lat?: number | null;
  lng?: number | null;
  notes?: string;
  /** Follow-up reminder (ISO) + short purpose. */
  reminderAt?: string | null;
  reminderNote?: string;
  createdBy?: string | null;
  createdAt: string;
  updatedAt?: string;
};

/** Notes → Bank Accounts: owner's bank accounts (Admin only). */
export type BankAccount = {
  id: string;
  adminId?: string | null;
  nickname?: string;
  bankName: string;
  holderName?: string;
  accountNumber: string;
  ifsc?: string;
  branch?: string;
  accountType?: string;
  upiId?: string;
  /** Compressed data-URL photo, same storage as expense bill photos. */
  chequePhoto?: string | null;
  chequeNote?: string;
  isPrimary?: boolean;
  createdAt: string;
  updatedAt?: string;
};

/** A customer shipping address — part of the customer record only. */
export type ShippingAddress = {
  id: string;
  label?: string;
  address?: string;
  city?: string;
  state?: string;
  pincode?: string;
};
