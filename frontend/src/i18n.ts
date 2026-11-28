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
  const [local, pending] = await Promise.all([
    AsyncStorage.getItem(userKey(u.id)).catch(() => null),
    AsyncStorage.getItem(pendingKey(u.id)).catch(() => null),
  ]);
  if (activeUserId !== u.id) return;
  const chosen = isLang(local) ? local : isLang(u.language) ? u.language : null;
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
export function setLang(l: Lang) {
  const changed = l !== current || needsChoice;
  current = l;
  needsChoice = false;
  AsyncStorage.setItem(KEY, l).catch(() => {});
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
  let hit = DICTS[lang][k.toLowerCase()];
  if (!hit) {
    // "Customer *" / "Vehicle Number:" / "+ Add New Customer" → translate the bare label.
    const m = k.match(/^(\+\s*)?(.*?)(\s*[*:])?$/);
    const base = m && (m[1] || m[3]) ? DICTS[lang][m[2].trim().toLowerCase()] : undefined;
    if (!base) return s;
    hit = (m![1] || "") + base + (m![3] || "");
  }
  return s === k ? hit : s.replace(k, hit);
}
