import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { User, UserPermissions, UserRole } from "./types";
import { getCurrentUser } from "./store";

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
    return tab === "trips" || tab === "drivers";
  }
  // Admin & super_admin: everything except the supervisor-only drivers tab
  // (they use the Manage screen for driver management).
  if (tab === "drivers") return false;
  return true;
}

/**
 * Central gate: does the current user have access to the given feature key?
 * - Super admins always have full access.
 * - Supervisors: currently share the tenant's Admin module access implicitly
 *   (their fine-grained toggles live on the boolean supervisor keys).
 * - Admins: check their own `permissions[key]`. `undefined` treated as
 *   granted so existing accounts aren't accidentally locked after upgrade.
 */
export function hasAccess(
  user: User | null | undefined,
  key: keyof UserPermissions,
): boolean {
  if (!user) return false;
  if (user.role === "super_admin") return true;
  if (user.role === "admin") {
    const v = user.permissions?.[key];
    return v === undefined ? true : Boolean(v);
  }
  // Supervisor: rely on the boolean supervisor-scope keys only.
  if (
    key === "canAddCustomer" ||
    key === "canAddVehicle" ||
    key === "canAddDriver" ||
    key === "canAddExpense" ||
    key === "canMarkAttendance"
  ) {
    const v = user.permissions?.[key];
    return v === undefined ? true : Boolean(v);
  }
  // For admin-scope keys (canAccess*), supervisors inherit their creator's
  // access implicitly — we don't scope those any further today.
  return true;
}
