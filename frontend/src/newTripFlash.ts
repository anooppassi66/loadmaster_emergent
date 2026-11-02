// One-shot hand-off: Add Trip marks the freshly created trip id, the
// Trips tab consumes it once on focus to play the "added" animation.
let pending: string | null = null;

export const markNewTrip = (id: string) => {
  pending = id;
};

export const takeNewTrip = (): string | null => {
  const id = pending;
  pending = null;
  return id;
};

// One-shot: Add Trip's "Create Invoice" → the Customer page opens its
// Convert-to-Invoice sheet with just this trip preselected.
let convertPending: string | null = null;
export const markConvertTrip = (id: string) => {
  convertPending = id;
};
export const takeConvertTrip = (): string | null => {
  const id = convertPending;
  convertPending = null;
  return id;
};
