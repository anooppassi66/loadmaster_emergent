// PIN hashing utilities (client-side).
//
// All 4-digit user PINs are stored as bcrypt hashes on the server and
// pushed to every device in the `pinHash` field of the `User` record.
// This module provides the two operations we need on the client:
//
//   1. `hashPinLocal(pin)` — used when creating/updating a user, so the
//      device can update its local cache with the same hash the backend
//      will store. Uses bcryptjs's `hashSync` with 10 rounds to match the
//      server (bcrypt.gensalt(rounds=10)).
//   2. `verifyPinLocal(entered, user)` — offline sign-in path. Prefers
//      `user.pinHash` (bcrypt.compareSync); silently falls back to the
//      legacy plaintext `pin` field so upgrades from an older client
//      cache don't lock the user out until the next sync.
//
// bcryptjs is a pure-JS bcrypt implementation and works on both Hermes
// (native React Native) and Expo Web without any native modules.
//
// SECURITY NOTE: bcrypt on a 4-digit PIN adds ~100ms of compute to any
// brute-force attempt, but a determined attacker with local database
// access can still enumerate all 10,000 combinations offline. The
// on-server hash prevents *server* database dumps from leaking usable
// PINs; the client-side hash protects the on-device cache from a casual
// dump. The offline sign-in lockout in store.ts adds a rate limit on
// top of that.

import bcrypt from "bcryptjs";
import type { User } from "./types";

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
