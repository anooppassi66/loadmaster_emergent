export type Customer = {
  id: string;
  name: string;
  phone: string;
  address?: string;
  openingBalance?: number; // amount customer already owes (Dr)
  advancePayment?: number; // amount customer has paid in advance (Cr)
  /** Flag to remind you to follow up with this customer (highlighted on Home). */
  followUp?: boolean;
  /** ISO timestamp of when the follow-up flag was set. */
  followUpAt?: string | null;
  /** Optional note attached to the follow-up (e.g. "Called Mon", "Promised Fri"). */
  followUpNote?: string;
  createdAt: string;
};

export type Material = {
  id: string;
  name: string;
};

export type Vehicle = {
  id: string;
  number: string;
};

export type DriverType = "salaried" | "rent";

export type Driver = {
  id: string;
  name: string;
  phone?: string;
  driverType?: DriverType; // defaults to "salaried"
  monthlySalary?: number; // used when driverType === "salaried"
  dailyRent?: number; // used when driverType === "rent"
};

export type Trip = {
  id: string;
  customerId: string;
  date: string; // ISO string
  dcNo: string;
  billPhoto?: string; // data URL or file URI
  siteLandmark?: string;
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
  costPerUnit?: number; // legacy fallback
  vehicleId?: string | null;
  driverId?: string | null;
  createdAt: string;
  // Draft workflow (Supervisor creates → Admin approves)
  status?: "draft" | "published";
  createdByUserId?: string | null;
  approvedByUserId?: string | null;
  approvedAt?: string | null;
};

export type UserRole = "super_admin" | "admin" | "supervisor";

export type UserPermissions = {
  canAddCustomer: boolean;
  canAddVehicle: boolean;
  canAddDriver: boolean;
  canAddExpense: boolean;
  canMarkAttendance: boolean;
};

export const DEFAULT_SUPERVISOR_PERMISSIONS: UserPermissions = {
  canAddCustomer: true,
  canAddVehicle: true,
  canAddDriver: false,
  canAddExpense: true,
  canMarkAttendance: true,
};

export type User = {
  id: string;
  name: string;
  phone: string;
  pin: string; // 4-digit
  role: UserRole;
  createdAt: string;
  disabled?: boolean;
  permissions?: UserPermissions;
  securityQuestion?: string;
  // securityAnswerHash is server-side only; not exposed on the client
};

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
  "Phone Pe",
  "Google Pay",
  "Cheque",
  "Account Transfer",
] as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export type Payment = {
  id: string;
  customerId: string;
  date: string;
  amount: number;
  method?: PaymentMethod;
  note?: string;
  createdAt: string;
};

export type Expense = {
  id: string;
  date: string;
  category: string;
  amount: number;
  note?: string;
  driverId?: string | null;
  createdAt: string;
};

export type AttendanceStatus = "present" | "absent";

export type QuoteItemDTO = {
  name: string;
  description?: string;
  hsn: string;
  qty: number;
  rate: number;
  cgstPct: number;
  sgstPct: number;
};

export type QuoteDocType = "quote" | "invoice";
export type QuoteStatus = "draft" | "sent" | "paid";

export type QuoteRecord = {
  id: string;
  number: string; // QT-000001 or INV-000001
  documentType: QuoteDocType;
  status?: QuoteStatus;
  date: string; // YYYY-MM-DD
  customerId?: string | null;
  billToName: string;
  billToGstin?: string;
  billToAddress?: string;
  placeOfSupply?: string;
  items: QuoteItemDTO[];
  subTotal: number;
  cgstAmount: number;
  sgstAmount: number;
  total: number;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
};

export type Attendance = {
  id: string;
  driverId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  note?: string;
  createdAt: string;
};

export type LedgerRow =
  | ({ type: "trip" } & Trip & { materialName?: string; vehicleNumber?: string })
  | ({ type: "payment" } & Payment);
