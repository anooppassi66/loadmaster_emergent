/**
 * In-memory hand-off from Registration (Step 1) / Login to the
 * Subscription step. Kept only in memory (never persisted) because it
 * holds the PIN used to prove ownership of the pending account.
 */
export type PendingRegistration = {
  phone: string;
  pin: string;
  name?: string;
};

let current: PendingRegistration | null = null;

export const setPendingRegistration = (p: PendingRegistration | null) => {
  current = p;
};
export const getPendingRegistration = () => current;
