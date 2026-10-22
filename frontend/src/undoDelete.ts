/**
 * Undo-able deletes (client request, Jun 2026).
 *
 * A confirmed delete of a trip / payment is NOT written immediately: the
 * row is hidden on screen and the real delete runs after UNDO_MS. Tapping
 * "Undo" on the toast cancels the timer, so nothing ever reaches the
 * local store, the outbox or the server — no tombstone to resurrect.
 */
export const UNDO_MS = 5000;

const pending = new Map<string, ReturnType<typeof setTimeout>>();

export function scheduleDelete(id: string, run: () => Promise<void>): void {
  cancelDelete(id);
  pending.set(
    id,
    setTimeout(async () => {
      pending.delete(id);
      try {
        await run();
      } catch {
        /* delete failed — row simply stays in the list on next load */
      }
    }, UNDO_MS + 300),
  );
}

/** Returns true if a pending delete was cancelled. */
export function cancelDelete(id: string): boolean {
  const t = pending.get(id);
  if (!t) return false;
  clearTimeout(t);
  pending.delete(id);
  return true;
}

export function isPendingDelete(id: string): boolean {
  return pending.has(id);
}
