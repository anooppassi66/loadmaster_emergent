import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { User, UserPermissions, UserRole } from "./types";
import { SUPERVISOR_KEY_REQUIRES } from "./types";
import { getCurrentUser } from "./store";
import { setApiActor } from "./api";

type AuthCtx = {
  user: User | null;
  ready: boolean; // initial load done
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
};

const Ctx = createContext<AuthCtx>({
  user: null,
  ready: false,
  refresh: async () => {},
  setUser: () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);

  const refresh = async () => {
    const u = await getCurrentUser();
    setUser(u);
    // Keep the API layer's actor id in sync so every backend call
    // carries the X-User-Id header for the disabled-account guard.
    setApiActor(u ? u.id : null);
  };

  useEffect(() => {
    (async () => {
      try {
        await refresh();
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const value = useMemo<AuthCtx>(
    () => ({ user, ready, refresh, setUser }),
    [user, ready],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  return useContext(Ctx);
}

export function hasRoleAtLeast(role: UserRole | undefined, min: UserRole): boolean {
  if (!role) return false;
  const rank: Record<UserRole, number> = {
    supervisor: 1,
    admin: 2,
    super_admin: 3,
  };
  return rank[role] >= rank[min];
}

export function canAccessTab(role: UserRole | undefined, tab: string): boolean {
  if (!role) return false;
  if (role === "supervisor") {
    return tab === "trips" || tab === "drivers" || tab === "wallet";
  }
  // Admin & super_admin: everything except the supervisor-only drivers tab
  // (they use the Manage screen for driver management) and the wallet tab
  // (admins view supervisor wallets via Manage → Advances instead).
  if (tab === "drivers" || tab === "wallet") return false;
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
