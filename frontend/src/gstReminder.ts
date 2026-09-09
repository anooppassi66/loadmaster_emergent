import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * GST Monthly Reminder
 * --------------------
 * Every month on the 14th (and every day after it, until the month rolls over),
 * every active Admin who opens the app sees a "GST Reminder" card in their
 * Notifications page and gets the bell badge incremented by 1.
 *
 * Once the Admin taps "Mark as done" for the current month, it's dismissed
 * until next month.
 */

const DISMISS_KEY_PREFIX = "gst:dismissed:";

/** Returns YYYY-MM for the given Date (defaults to now). */
export function currentGstMonth(now: Date = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** The 14th of the current month is the trigger day. Every day from the
 * 14th until the month rolls over, active admins will see the reminder
 * (until they mark it as done for that month). */
export function isGstReminderDueToday(now: Date = new Date()): boolean {
  return now.getDate() >= 14;
}

/** Read-only: has this admin already dismissed this month's reminder? */
export async function isGstReminderDismissed(
  adminScope: string | null,
  month: string = currentGstMonth(),
): Promise<boolean> {
  const key = `${DISMISS_KEY_PREFIX}${adminScope ?? "singleton"}:${month}`;
  const v = await AsyncStorage.getItem(key);
  return v === "1";
}

/**
 * True when the admin should see the GST reminder card *right now* — the
 * calendar has passed the 14th AND they have not yet dismissed this month.
 */
export async function shouldShowGstReminder(
  adminScope: string | null,
  now: Date = new Date(),
): Promise<boolean> {
  if (!isGstReminderDueToday(now)) return false;
  const done = await isGstReminderDismissed(adminScope, currentGstMonth(now));
  return !done;
}

/** Mark the current month's reminder as done for this admin. */
export async function dismissGstReminder(
  adminScope: string | null,
  month: string = currentGstMonth(),
): Promise<void> {
  const key = `${DISMISS_KEY_PREFIX}${adminScope ?? "singleton"}:${month}`;
  await AsyncStorage.setItem(key, "1");
}
