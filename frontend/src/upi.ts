/**
 * UPI payment hand-off helper.
 *
 * Builds a standard `upi://pay?pa=…&pn=…&am=…&cu=INR&tn=…` deep link
 * and hands it to the user's UPI app (PhonePe / Google Pay / system
 * chooser). Used by the Give Advance sheet to pay a driver's advance
 * directly from the app (client feature, Oct 2026).
 *
 * IMPORTANT: UPI apps do NOT return a reliable success/failure result
 * to the calling app — after the hand-off the user confirms in the
 * UPI app, returns, and taps "record" manually. The `tn` (transaction
 * note) carries a unique reference (ADV-<driver>-<date>-<amount>) so
 * the payment can be matched against the bank/UPI statement later and
 * duplicate entries spotted.
 */
import { Linking, Platform } from "react-native";
import * as IntentLauncher from "expo-intent-launcher";

export type UpiTargetApp = "any" | "phonepe" | "gpay";

const PHONEPE_PKG = "com.phonepe.app";
const GPAY_PKG = "com.google.android.apps.nbu.paisa.user";

export function buildUpiUrl(opts: {
  vpa: string;
  name?: string;
  amount: number;
  note?: string;
}): string {
  const params = new URLSearchParams();
  params.set("pa", opts.vpa.trim());
  if (opts.name && opts.name.trim()) params.set("pn", opts.name.trim());
  params.set("am", opts.amount.toFixed(2));
  params.set("cu", "INR");
  params.set("tn", opts.note || "Advance payment");
  return `upi://pay?${params.toString()}`;
}

/** Fire the UPI hand-off. Returns true when a UPI app was (very
 *  likely) opened; false when no UPI app handled the link — the caller
 *  should then tell the user to install PhonePe/GPay or pay manually. */
export async function openUpiPayment(
  targetApp: UpiTargetApp,
  opts: { vpa: string; name?: string; amount: number; note?: string },
): Promise<boolean> {
  const upiUrl = buildUpiUrl(opts);
  const query = upiUrl.slice("upi://pay?".length);

  if (Platform.OS === "android") {
    const pkg =
      targetApp === "phonepe"
        ? PHONEPE_PKG
        : targetApp === "gpay"
          ? GPAY_PKG
          : undefined;
    // Try the specific app first; if it isn't installed fall back to
    // the system UPI chooser, then to Linking as a last resort.
    try {
      await IntentLauncher.startActivityAsync(
        "android.intent.action.VIEW",
        pkg ? { data: upiUrl, packageName: pkg } : { data: upiUrl },
      );
      return true;
    } catch {
      if (pkg) {
        try {
          await IntentLauncher.startActivityAsync(
            "android.intent.action.VIEW",
            { data: upiUrl },
          );
          return true;
        } catch {
          /* fall through to Linking */
        }
      }
    }
    const can = await Linking.canOpenURL(upiUrl).catch(() => false);
    if (can) {
      await Linking.openURL(upiUrl);
      return true;
    }
    return false;
  }

  if (Platform.OS === "web") {
    // Same convention as the supplier Pay Now flow: Android Chrome gets
    // an intent:// URL pinned to the chosen app, other browsers get the
    // app scheme (phonepe:// / tez://) or the generic upi:// link.
    const isAndroid =
      typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);
    let targetUrl: string;
    if (isAndroid) {
      const pkg =
        targetApp === "phonepe"
          ? PHONEPE_PKG
          : targetApp === "gpay"
            ? GPAY_PKG
            : null;
      targetUrl = pkg
        ? `intent://pay?${query}#Intent;scheme=upi;package=${pkg};end`
        : upiUrl;
    } else {
      targetUrl =
        targetApp === "phonepe"
          ? `phonepe://pay?${query}`
          : targetApp === "gpay"
            ? `tez://upi/pay?${query}`
            : upiUrl;
    }
    try {
      const a = document.createElement("a");
      a.href = targetUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          document.body.removeChild(a);
        } catch {
          /* noop */
        }
      }, 600);
    } catch {
      window.location.assign(targetUrl);
    }
    return true;
  }

  // iOS native.
  const can = await Linking.canOpenURL(upiUrl).catch(() => false);
  if (!can) return false;
  await Linking.openURL(upiUrl);
  return true;
}
