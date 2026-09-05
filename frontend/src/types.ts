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

export type Trip = {
  id: string;
  customerId: string;
  date: string; // ISO string
  dcNo: string;
  billNo?: string;
  phone?: string;
  materialId: string;
  quantity: number;
  rate: number;
  amount: number;
  vehicleId?: string | null;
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

export type LedgerRow =
  | ({ type: "trip" } & Trip & { materialName?: string; vehicleNumber?: string })
  | ({ type: "payment" } & Payment);
