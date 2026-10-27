import { useEffect, useState } from "react";
import { useAuth } from "./auth";
import { getUserById } from "./store";

/** True when this tenant is a Material Supplier — the admin's own
 *  Business Type, or the parent admin's for supervisors / drivers.
 *  Supplier trip forms skip Driver, Bhatta, Vehicle, Loading Point and
 *  the Loading → Unloading flow. */
export function useIsSupplier(): boolean {
  const { user: me } = useAuth();
  const [biz, setBiz] = useState<string | undefined>(
    me?.role === "admin" ? me?.businessType : undefined,
  );
  useEffect(() => {
    if (!me) return;
    if (me.role === "admin") {
      setBiz(me.businessType);
      return;
    }
    if (me.createdBy) getUserById(me.createdBy).then((a) => setBiz(a?.businessType));
  }, [me]);
  return biz === "material_supplier";
}
