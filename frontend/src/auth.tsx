import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { User, UserRole } from "./types";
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
    return tab === "trips" || tab === "drivers" || tab === "customers";
  }
  // Admin & super_admin: everything except the supervisor-only drivers tab
  // (they use the Manage screen for driver management).
  if (tab === "drivers") return false;
  return true;
}
