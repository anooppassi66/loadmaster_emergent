export type Customer = {
  id: string;
  name: string;
  phone: string;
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

export type Driver = {
  id: string;
  name: string;
  phone?: string;
};

export type Trip = {
  id: string;
  customerId: string;
  date: string; // ISO string
  dcNo: string;
  billPhoto?: string; // data URL or file URI
  phone?: string;
  materialId: string;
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
};

export type Payment = {
  id: string;
  customerId: string;
  date: string; // ISO string
  amount: number;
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

export type LedgerRow =
  | ({ type: "trip" } & Trip & { materialName?: string; vehicleNumber?: string })
  | ({ type: "payment" } & Payment);
