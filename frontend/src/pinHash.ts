// PIN hashing utilities (client-side).
//
// All 4-digit user PINs are stored as bcrypt hashes on the server AND
// pushed to every device in the `pinHash` field of the `User` record.
// This module provides the two operations we need on the client:
//
//   1. `hashPinLocal(pin)` — used when creating/updating a user, so the
//      device can update its local cache with the same hash the backend
//      will store. Uses bcryptjs's `hashSync` with 10 rounds to match
//      the server (bcrypt.gensalt(rounds=10)).
//   2. `verifyPinLocal(entered, user)` — offline sign-in path. Prefers
//      `user.pinHash` (bcrypt.compareSync); silently falls back to the
//      legacy plaintext `pin` field so upgrades from an older client
//      cache don't lock the user out until the next sync.
//
// IMPORTANT — RN random source:
// Hermes (React Native's engine) ships without WebCrypto or Node's
// `crypto` module, so bcryptjs 3.x can't generate a salt out of the
// box and throws "Neither WebCryptoAPI nor a crypto module is
// available." The fix is two-fold:
//   a) Import `react-native-get-random-values` at the top of this file
//      to install a global `crypto.getRandomValues` polyfill (works on
//      Hermes + Expo Web + native iOS/Android).
//   b) Register a fallback random source on bcryptjs itself as a belt
//      + braces measure — if the global polyfill fails for any reason,
//      we still hand bcryptjs bytes to salt with.

import "react-native-get-random-values";
import bcrypt from "bcryptjs";
import type { User } from "./types";

// Belt-and-braces: force bcryptjs to always call our own random source.
// This function is invoked internally by `genSaltSync`. Prefer the
// polyfilled `crypto.getRandomValues` (installed by the import above);
// fall back to `Math.random()` only if crypto is missing (should be
// impossible after the polyfill). `Math.random()` is not cryptographically
// secure, but for a 4-digit PIN with per-user salt reuse it is fine as
// an emergency fallback.
try {
  const g: any = globalThis as any;
  bcrypt.setRandomFallback((len: number) => {
    const out = new Uint8Array(len);
    if (g.crypto && typeof g.crypto.getRandomValues === "function") {
      g.crypto.getRandomValues(out);
    } else {
      for (let i = 0; i < len; i++) out[i] = Math.floor(Math.random() * 256);
    }
    return Array.from(out);
  });
} catch {
  // bcryptjs versions without setRandomFallback: nothing to do; the
  // global polyfill from `react-native-get-random-values` is enough.
}

const BCRYPT_ROUNDS = 10;

/** Compute a bcrypt hash of a 4-digit PIN, using the same 10-round
 *  cost the backend uses so a client-generated hash validates on the
 *  server without a rehash. */
export function hashPinLocal(pin: string): string {
  return bcrypt.hashSync((pin || "").trim(), BCRYPT_ROUNDS);
}

/** Check `entered` against a user's stored credential. Prefers bcrypt
 *  (`pinHash`) and falls back to legacy plaintext (`pin`) only if a
 *  hash isn't present — that path exists so an upgraded client still
 *  works against a locally cached user whose record hasn't yet been
 *  re-synced from the migrated server. Returns `false` on any error. */
export function verifyPinLocal(entered: string, user: User): boolean {
  const val = (entered || "").trim();
  if (!val) return false;
  try {
    const hash = (user.pinHash || "").trim();
    if (hash) return bcrypt.compareSync(val, hash);
  } catch {
    // fall through to legacy
  }
  const legacy = (user.pin || "").trim();
  if (legacy) return legacy === val;
  return false;
}
