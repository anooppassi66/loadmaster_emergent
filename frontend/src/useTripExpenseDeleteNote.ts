import { useEffect, useState } from "react";
import { formatCurrency, getTripLinkedExpenses } from "./store";

/**
 * Warning line for trip delete popups: the load's linked expenses
 * (added via Add Trip "+ Add Expenses") are deleted together with it.
 * Returns "" when the trip has none.
 */
export function useTripExpenseDeleteNote(tripId?: string | null): string {
  const [note, setNote] = useState("");
  useEffect(() => {
    let alive = true;
    if (!tripId) {
      setNote("");
      return;
    }
    getTripLinkedExpenses(tripId).then(({ count, total }) => {
      if (!alive) return;
      setNote(
        count > 0
          ? `Its ${count} linked expense${count === 1 ? "" : "s"} (${formatCurrency(total)}) will also be deleted.`
          : "",
      );
    });
    return () => {
      alive = false;
    };
  }, [tripId]);
  return note;
}
