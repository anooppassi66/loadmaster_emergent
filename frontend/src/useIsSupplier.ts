import { useEffect, useState } from "react";
import { useAuth } from "./auth";
import { getUserById } from "./store";

/** This tenant's Business Type — the admin's own, or the parent admin's
 *  for supervisors / drivers: "vehicle_owner" | "material_supplier" | "both". */
export function useBusinessType(): string | undefined {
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
  return biz;
}

/** True when this tenant is a Material Supplier. Supplier trip forms skip
 *  Driver, Bhatta, Vehicle, Loading Point and the Loading → Unloading flow. */
export function useIsSupplier(): boolean {
  return useBusinessType() === "material_supplier";
}
