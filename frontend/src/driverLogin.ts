import * as Clipboard from "expo-clipboard";
import { Linking } from "react-native";
import { appAlert } from "./ActionPopup";

/** Random 4-digit PIN, skipping easy guesses (1111, 1234, 4321 …). */
export function generatePin(): string {
  for (;;) {
    const p = String(Math.floor(1000 + Math.random() * 9000));
    const d = p.split("").map(Number);
    const same = d.every((x) => x === d[0]);
    const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
    const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
    if (!same && !up && !down) return p;
  }
}

/** "Login ready" popup after the admin sets a driver PIN — share the
 *  phone + PIN on WhatsApp or copy it, so nothing is passed by memory. */
export function showDriverLoginReady(name: string, phone: string, pin: string) {
  const text =
    `LoadMaster login for ${name}\n` +
    `Phone: ${phone}\n` +
    `PIN: ${pin}\n` +
    `Open the LoadMaster app → Login with this phone and PIN.`;
  appAlert(
    "Driver login ready",
    `${name} can sign in now.\n\nPhone: ${phone}\nPIN: ${pin}`,
    [
      {
        text: "Share on WhatsApp",
        instant: true,
        onPress: () => {
          const digits = phone.replace(/\D/g, "");
          const to = digits.length === 10 ? `91${digits}` : digits;
          Linking.openURL(`https://wa.me/${to}?text=${encodeURIComponent(text)}`).catch(() => {});
        },
      },
      { text: "Copy", instant: true, onPress: () => Clipboard.setStringAsync(text).then(() => {}) },
      { text: "Done", style: "cancel" },
    ],
    { variant: "info" },
  );
}
