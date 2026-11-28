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

const KEY = "lm.lang";
const DICTS: Record<Exclude<Lang, "en">, Record<string, string>> = { te: lowerKeys(TE) };
let current: Lang = "en";
const listeners = new Set<() => void>();

function lowerKeys(d: Record<string, string>) {
  const o: Record<string, string> = {};
  for (const k of Object.keys(d)) o[k.trim().toLowerCase()] = d[k];
  return o;
}

AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === "te" && current !== v) {
      current = v;
      listeners.forEach((l) => l());
    }
  })
  .catch(() => {});

export function getLang(): Lang {
  return current;
}

export function setLang(l: Lang) {
  if (l === current) return;
  current = l;
  AsyncStorage.setItem(KEY, l).catch(() => {});
  listeners.forEach((fn) => fn());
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
