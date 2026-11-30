import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSyncExternalStore } from "react";
import { TE } from "./i18n.te";

/** App UI language. English strings in the code ARE the keys — any text
 *  without a translation simply stays English. User data (names, notes),
 *  amounts and dates are never translated; PDFs stay English. */
export type Lang = "en" | "te";
export const LANGS: { id: Lang; label: string; hint: string }[] = [
  { id: "en", label: "English", hint: "English" },
  { id: "te", label: "తెలుగు", hint: "Telugu" },
];

/** Device "last used" language — only for the login screen. Each signed-in
 *  user has their own choice (KEY.<userId> locally + `language` on the
 *  server), so an Admin's change never affects a Driver/Supervisor. */
const KEY = "lm.lang";
const userKey = (id: string) => `${KEY}.${id}`;
const pendingKey = (id: string) => `${KEY}.pending.${id}`;
/** Language picked on the Welcome screen before any account existed. */
const PRE_KEY = `${KEY}.prelogin`;
const DICTS: Record<Exclude<Lang, "en">, Record<string, string>> = { te: lowerKeys(TE) };
let current: Lang = "en";
let activeUserId: string | null = null;
/** True for a Driver/Supervisor who has never picked a language. */
let needsChoice = false;
const listeners = new Set<() => void>();
const isLang = (v: unknown): v is Lang => v === "en" || v === "te";
const emit = () => listeners.forEach((fn) => fn());

async function pushToServer(uid: string, l: Lang) {
  try {
    const { apiSetMyLanguage } = await import("./api");
    await apiSetMyLanguage(l);
    await AsyncStorage.removeItem(pendingKey(uid));
  } catch {
    await AsyncStorage.setItem(pendingKey(uid), l).catch(() => {});
  }
}

/** Called on every sign-in / account switch / sign-out. */
export async function bindUserLang(u: { id: string; role?: string; language?: string } | null) {
  if (!u) {
    activeUserId = null;
    needsChoice = false;
    emit();
    return;
  }
  activeUserId = u.id;
  const [local, pending, pre] = await Promise.all([
    AsyncStorage.getItem(userKey(u.id)).catch(() => null),
    AsyncStorage.getItem(pendingKey(u.id)).catch(() => null),
    AsyncStorage.getItem(PRE_KEY).catch(() => null),
  ]);
  if (activeUserId !== u.id) return;
  let chosen = isLang(local) ? local : isLang(u.language) ? u.language : null;
  // First sign-in after picking a language on Welcome → keep that choice
  // for this account (no second "choose your language" prompt).
  if (!chosen && isLang(pre)) {
    chosen = pre;
    pushToServer(u.id, pre);
  }
  if (isLang(pre)) AsyncStorage.removeItem(PRE_KEY).catch(() => {});
  if (chosen) {
    current = chosen;
    needsChoice = false;
    AsyncStorage.setItem(KEY, chosen).catch(() => {});
    if (!isLang(local)) AsyncStorage.setItem(userKey(u.id), chosen).catch(() => {});
  } else {
    // No saved choice: start in English (never the previous account's
    // language); staff are also asked once.
    needsChoice = u.role === "driver" || u.role === "supervisor";
    current = "en";
  }
  if (isLang(pending)) pushToServer(u.id, pending);
  emit();
}

export function useNeedsLangChoice(): boolean {
  return useSyncExternalStore(subscribe, () => needsChoice, () => needsChoice);
}

function lowerKeys(d: Record<string, string>) {
  const o: Record<string, string> = {};
  for (const k of Object.keys(d)) o[k.trim().toLowerCase()] = d[k];
  return o;
}

AsyncStorage.getItem(KEY)
  .then((v) => {
    if (!activeUserId && v === "te" && current !== v) {
      current = v;
      emit();
    }
  })
  .catch(() => {});

export function getLang(): Lang {
  return current;
}

/** Sets the language for the signed-in user only (and device last-used). */
export function setLang(l: Lang, opts?: { preLogin?: boolean }) {
  const changed = l !== current || needsChoice;
  current = l;
  needsChoice = false;
  AsyncStorage.setItem(KEY, l).catch(() => {});
  if (opts?.preLogin) AsyncStorage.setItem(PRE_KEY, l).catch(() => {});
  const uid = activeUserId;
  if (uid) {
    AsyncStorage.setItem(userKey(uid), l).catch(() => {});
    pushToServer(uid, l);
  }
  if (changed) emit();
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};

/** Re-renders the caller whenever the language changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

/** Translate an English UI string (case-insensitive; whitespace kept). */
export function tr(s: string, lang: Lang = current): string {
  if (lang === "en" || !s) return s;
  const k = s.trim();
  if (!k || k.length > 120) return s;
  const hit = lookup(lang, k) ?? compose(lang, k);
  if (hit == null) return s;
  return s === k ? hit : s.replace(k, hit);
}

function lookup(lang: Exclude<Lang, "en">, k: string): string | undefined {
  const d = DICTS[lang];
  const hit = d[k.toLowerCase()];
  if (hit) return hit;
  // "Customer *" / "Vehicle Number:" / "+ Add New Customer" / "Record Payment ·" → bare label.
  const m = k.match(/^(\+\s*)?(.*?)(\s*[*:·•—–]\s*)?$/);
  if (!m || !(m[1] || m[3])) return undefined;
  const base = d[m[2].trim().toLowerCase()];
  return base ? (m[1] || "") + base + (m[3] || "") : undefined;
}

/** "ITEMS · 17", "5 payments", "Overdue 3 days", "You'll get ₹500" →
 *  translate the word parts, keep numbers/amounts as they are. */
function compose(lang: Exclude<Lang, "en">, k: string, depth = 0): string | undefined {
  if (depth > 2) return undefined;
  const one = (p: string) => lookup(lang, p) ?? compose(lang, p, depth + 1);
  if (k.includes(" · ")) {
    const parts = k.split(" · ");
    const out = parts.map((p) => one(p.trim()));
    return out.some((x) => x != null) ? out.map((x, i) => x ?? parts[i]).join(" · ") : undefined;
  }
  // "% margin" / "· Received / Credited ₹X" → keep the leading mark.
  let m = k.match(/^([·•%,—–-]+\s*)(.+)$/);
  if (m) {
    const t = one(m[2]);
    return t != null ? m[1] + t : undefined;
  }
  m = k.match(/^([₹\d][\d,.%₹]*(?:L|K|Cr)?)\s+(.+)$/);
  if (m) {
    const t = one(m[2]);
    return t != null ? `${m[1]} ${t}` : undefined;
  }
  m = k.match(/^(.+?)\s+([₹\d][\d,.%₹]*(?:L|K|Cr)?)(\s+.+)?$/);
  if (m) {
    const head = one(m[1]);
    const tail = m[3] ? one(m[3].trim()) : "";
    if (head == null && !tail) return undefined;
    return `${head ?? m[1]} ${m[2]}${m[3] ? " " + (tail || m[3].trim()) : ""}`;
  }
  return undefined;
}
