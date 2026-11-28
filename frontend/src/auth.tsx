import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { User, UserPermissions, UserRole } from "./types";
import { SUPERVISOR_KEY_REQUIRES } from "./types";
import { getCurrentUser, signOut } from "./store";
import { setApiActor, setApiSession } from "./api";
import { getSessionToken } from "./sessionToken";
import { tryRestoreSession } from "./sessionRestore";
import { fullResync } from "./sync";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { bindUserLang } from "./i18n";

const TOKEN_MIGRATED = "gsm:session_token_migrated";

type AuthCtx = {
  user: User | null;
  ready: boolean; // initial load done
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  /** True once the user has explicitly signed in (or completed the
   *  App Lock PIN) in this JS session. Reset to false whenever the
   *  app is cold-launched, which is exactly what App Lock needs. */
  sessionUnlocked: boolean;
  /** Called by the Login screen after a successful sign-in and by the
   *  App Lock gate after the correct PIN is entered. */
  markSessionUnlocked: () => void;
  /** Called by the App Lock gate when the app foregrounds / a browser
   *  tab becomes visible again, so that a re-locked session forces the
   *  PIN prompt without needing a full JS reload. */
  resetSessionUnlocked: () => void;
};

const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  refresh: async () => {},
  setUser: () => {},
  sessionUnlocked: false,
  markSessionUnlocked: () => {},
  resetSessionUnlocked: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  // Whether the current JS session is authenticated & unlocked. Reset
  // to false on every cold-start (module reload), which is what makes
  // App Lock re-prompt after the OS kills the process.
  const [sessionUnlocked, setSessionUnlocked] = useState(false);

  const refresh = useCallback(async () => {
    let u = await getCurrentUser();
    const token = await getSessionToken();
    // One-time migration: sessions from before server-verified sign-in
    // have no token — sign in once more so the server can issue one.
    // (Later offline sign-ins legitimately have no token; they're kept.)
    if (u && !token && !(await AsyncStorage.getItem(TOKEN_MIGRATED))) {
      await signOut();
      u = null;
    }
    await AsyncStorage.setItem(TOKEN_MIGRATED, "1");
    setApiSession(token);
    // Signed in offline earlier and now online → silent session restore.
    if (u && !token) {
      const uid = u.id;
      tryRestoreSession(uid).then((ok) => {
        if (ok) fullResync().catch(() => {});
      });
    }
    setUser(u);
    // Each user's own language (never another account's choice).
    bindUserLang(u as any).catch(() => {});
    // Keep the API layer's actor id in sync so every backend call
    // carries the X-User-Id header for the disabled-account guard.
    setApiActor(u ? u.id : null);
    // Signing out (u === null) also clears the unlocked flag so a
    // subsequent sign-in starts locked again on cold restart.
    if (!u) setSessionUnlocked(false);
  }, []);

  const markSessionUnlocked = useCallback(() => setSessionUnlocked(true), []);
  const resetSessionUnlocked = useCallback(() => setSessionUnlocked(false), []);

  useEffect(() => {
    (async () => {
      try {
        await refresh();
      } finally {
        setReady(true);
      }
    })();
  }, [refresh]);

  const value = useMemo<AuthCtx>(
    () => ({
      user,
      ready,
      refresh,
      setUser,
      sessionUnlocked,
      markSessionUnlocked,
      resetSessionUnlocked,
    }),
    [user, ready, sessionUnlocked, refresh, markSessionUnlocked, resetSessionUnlocked],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  return useContext(Ctx);
}

export function hasRoleAtLeast(role: UserRole | undefined, min: UserRole): boolean {
  if (!role) return false;
  const rank: Record<UserRole, number> = {
    driver: 0,
    supervisor: 1,
    admin: 2,
    super_admin: 3,
  };
  return rank[role] >= rank[min];
}

export function canAccessTab(role: UserRole | undefined, tab: string): boolean {
  if (!role) return false;
  if (role === "driver") {
    // Drivers have their own dashboard screen and no bottom tabs at all.
    return false;
  }
  if (role === "supervisor") {
    // Supervisors see Home + Trips + Drivers (Drivers greys out in the
    // tab bar unless the admin granted Drivers access).
    return tab === "index" || tab === "trips" || tab === "drivers";
  }
  // Admin & super_admin: everything except the supervisor-only drivers tab
  // (they use the Manage screen for driver management).
  if (tab === "drivers") return false;
  return true;
}

/**
 * Central gate: does the current user have access to the given feature key?
 * - Super admins always have full access.
 * - Admins: check their own `permissions[key]`. `undefined` treated as
 *   granted so existing accounts aren't accidentally locked after upgrade.
 * - Supervisors: strict subset of their admin's permissions. For
 *   supervisor-scope keys (canAdd*, canMarkAttendance) we check BOTH the
 *   supervisor's own toggle AND the parent admin's module access via
 *   `SUPERVISOR_KEY_REQUIRES`. For admin-scope module keys (canAccess*)
 *   we check the supervisor's own toggle — the parent admin's cascade
 *   is applied at write time so if the admin loses access it is also
 *   flipped off on every supervisor's record.
 */
export function hasAccess(
  user: User | null | undefined,
  key: keyof UserPermissions,
  parentAdmin?: User | null,
): boolean {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  // Drivers have no admin/supervisor permissions — every module gate
  // returns false so bottom-nav actions & Manage links stay hidden
  // even if a driver's User row somehow ends up on this screen.
  if (user.role === "driver") return false;
  if (user.role === "admin") {
    const v = user.permissions?.[key];
    // Treat both undefined and null (Mongo-echoed unset Optional) as
    // "not explicitly denied" → granted. Only a literal `false` blocks.
    return v === undefined || v === null ? true : Boolean(v);
  }
  // ---- Supervisor path ----
  const ownVal = user.permissions?.[key];
  const ownAllows = ownVal === undefined || ownVal === null ? true : Boolean(ownVal);
  if (!ownAllows) return false;
  const gate = SUPERVISOR_KEY_REQUIRES[key];
  if (gate && parentAdmin) {
    const adminVal = parentAdmin.permissions?.[gate];
    const adminAllows =
      adminVal === undefined || adminVal === null ? true : Boolean(adminVal);
    if (!adminAllows) return false;
  }
  return true;
}
