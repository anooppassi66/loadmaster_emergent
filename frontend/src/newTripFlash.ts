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
