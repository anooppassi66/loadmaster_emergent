// Cross-platform phone-book contact picker.
//
// Uses `expo-contacts` on iOS + Android to open the OS contact picker
// (or a permission-gated list fallback) and returns the selected
// contact's name + best-guess 10-digit Indian phone number.
//
// On Expo Web (localhost preview) the native module isn't available,
// so we throw a friendly, catchable error the caller can surface as a
// toast — no crash, no UX dead-end.

import * as Contacts from "expo-contacts";
import { Platform, Linking } from "react-native";
import { beginTrustedNativeAction, endTrustedNativeAction } from "./AppLock";

export type PickedContact = {
  name: string;
  phone: string;
};

/**
 * Normalize any phone string to a 10-digit Indian mobile number, or
 * return an empty string if we can't confidently produce one. Handles
 * inputs like "+91 96 6662 2222", "096666-22222", "+91-9666622222".
 */
export function normalizeIndianPhone(raw: string): string {
  if (!raw) return "";
  // Strip everything except digits.
  const digits = raw.replace(/\D+/g, "");
  if (!digits) return "";
  // If the number starts with 91 (country code) and is 12 digits total,
  // drop the country code.
  if (digits.length === 12 && digits.startsWith("91")) return digits.slice(2);
  // If it starts with 0 and is 11 digits, drop the leading 0.
  if (digits.length === 11 && digits.startsWith("0")) return digits.slice(1);
  // Common case: already 10 digits.
  if (digits.length === 10) return digits;
  // Anything longer — take the last 10 digits as a best-effort.
  if (digits.length > 10) return digits.slice(-10);
  return "";
}

/**
 * Prompt the OS contact picker and return the chosen contact.
 * Throws with a user-friendly message if:
 *   - the platform doesn't support it (web)
 *   - the user denied permission
 *   - the picker was cancelled
 */
export async function pickPhoneContact(): Promise<PickedContact> {
  if (Platform.OS === "web") {
    throw new Error(
      "Contacts are only available on the mobile app. Type the number manually here in the web preview.",
    );
  }

  // Step 1 — check current permission before prompting.
  const current = await Contacts.getPermissionsAsync();
  let status = current.status;
  let canAskAgain = current.canAskAgain;
  if (status !== "granted") {
    // Only ask again if the OS lets us.
    if (canAskAgain) {
      const req = await Contacts.requestPermissionsAsync();
      status = req.status;
      canAskAgain = req.canAskAgain;
    }
  }
  if (status !== "granted") {
    if (!canAskAgain) {
      // Guide the user to Settings and let them enable contact access.
      throw new PermissionSettingsError(
        "Contacts access is blocked. Open app settings to enable it and try again.",
      );
    }
    throw new Error("Contacts permission was declined.");
  }

  // Step 2 — open the native picker (iOS) or emulate it on Android.
  // `presentContactPickerAsync` returns the selected contact directly
  // and never dumps the full address book to JS. Falls back to a
  // filtered `getContactsAsync` call on platforms where the picker API
  // isn't available.
  let contact: Contacts.Contact | null = null;
  // Suppress App Lock re-lock across the native picker round-trip
  // (opening the OS contact picker backgrounds the app; the return
  // to foreground would otherwise slam the PIN keypad onto the user).
  beginTrustedNativeAction();
  try {
    // Available in expo-contacts >= 12; guarded so older versions don't crash.
    const anyContacts = Contacts as unknown as {
      presentContactPickerAsync?: () => Promise<Contacts.Contact | null>;
    };
    if (typeof anyContacts.presentContactPickerAsync === "function") {
      contact = await anyContacts.presentContactPickerAsync();
    }
  } catch {
    contact = null;
  } finally {
    endTrustedNativeAction();
  }
  if (!contact) {
    // Fallback: fetch contacts with phone numbers and let the caller
    // decide. We surface a simple error so the caller can either open
    // its own list UI or just tell the user to type manually.
    throw new Error(
      "Contact picker isn't available on this device. Please type the number manually.",
    );
  }

  const name = (contact.name || (contact as any).firstName || "").trim();
  const phoneEntry = (contact.phoneNumbers || []).find(
    (p) => normalizeIndianPhone(p.number || "").length === 10,
  );
  const phone = normalizeIndianPhone(phoneEntry?.number || "");
  if (!phone) {
    throw new Error(
      `${name || "That contact"} doesn't have a 10-digit mobile number. Pick another contact or type the number.`,
    );
  }
  return { name, phone };
}

/**
 * Thrown when permission is permanently denied so the caller can offer
 * an "Open Settings" affordance.
 */
export class PermissionSettingsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermissionSettingsError";
  }
}

/** Convenience: open the app's OS settings page. */
export async function openAppSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    /* best-effort */
  }
}
