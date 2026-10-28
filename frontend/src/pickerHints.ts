/**
 * A tiny in-memory "just added entity" register. Used so that when the user
 * taps "+ Add New" inside a picker (e.g., Customer picker inside Add Trip)
 * and saves a new record on the next screen, we can auto-select the fresh
 * record when they return — instead of leaving the parent form's SelectRow
 * blank ("Please select a customer") after all their effort.
 *
 * Module-level state is fine because add-customer / add-material / etc. and
 * add-trip live in the same JS runtime; the hint is set right before
 * router.back() and consumed by the parent screen's useFocusEffect load()
 * on the very next tick.
 */

export type PickerEntityKind =
  | "customer"
  | "material"
  | "vehicle"
  | "driver"
  | "loadingPoint";

let lastAdded: { kind: PickerEntityKind; id: string; at: number } | null = null;
// A hint older than this is stale (e.g. a customer added from the Customers
// tab long ago) and must never auto-select into an unrelated form.
const HINT_TTL_MS = 2 * 60 * 1000;

export function setLastAdded(kind: PickerEntityKind, id: string): void {
  lastAdded = { kind, id, at: Date.now() };
}

export function consumeLastAdded(kind: PickerEntityKind): string | null {
  if (lastAdded && lastAdded.kind === kind) {
    const { id, at } = lastAdded;
    lastAdded = null;
    return Date.now() - at <= HINT_TTL_MS ? id : null;
  }
  return null;
}

export function clearLastAdded(): void {
  lastAdded = null;
}
