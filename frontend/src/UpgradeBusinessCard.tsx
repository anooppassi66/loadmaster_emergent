import { useCallback, useEffect, useState } from "react";
import { fmtDate as fmtStd } from "./dateFormat";
import { Pressable, StyleSheet, View } from "react-native";
import * as WebBrowser from "expo-web-browser";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { useToast } from "./Toast";
import { useAuth } from "./auth";
import { fullResync } from "./sync";
import { useLoadingPopup } from "./globalLoading";
import { apiBillingOrderStatus, apiUpgradeLink, apiUpgradeQuote, type UpgradeQuote } from "./api";
import { fmtRupees } from "./PlanPickerSheet";
import { BIZ_LABEL } from "./SubscriptionDetailsCard";

const ADD_LABEL: Record<string, string> = { vehicle_owner: "Add Material Supplier", material_supplier: "Add Vehicle Owner" };
const NEW_FEATURES: Record<string, string[]> = {
  vehicle_owner: ["Materials & material rates", "Purchase bills from suppliers", "Material trips with GST invoices", "Material sales in customer ledgers"],
  material_supplier: ["Vehicles & drivers", "Driver attendance & salary", "Bhatta / allowances", "Vehicle expenses & trip tracking"],
};
const fmtDate = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return fmtStd(d);
};

/**
 * Profile → "Upgrade Your Business": Vehicle Owner ⇄ Material Supplier
 * → both. Shows the new features and the pro-rata charge from the server;
 * new modules switch on only after Razorpay confirms the payment.
 */
export function UpgradeBusinessCard({ bare }: { bare?: boolean } = {}) {
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();
  const [q, setQ] = useState<UpgradeQuote | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Processing payment...");
  const [orderId, setOrderId] = useState<string | null>(null);

  const load = useCallback(() => {
    apiUpgradeQuote().then(setQ).catch(() => setQ(null));
  }, []);
  useEffect(load, [load]);

  const check = async (id: string, quiet = false) => {
    const r = await apiBillingOrderStatus(id);
    if (r.status === "activated") {
      setOrderId(null);
      setOpen(false);
      try {
        await fullResync();
      } catch {
        /* offline is ok */
      }
      await refresh();
      load();
      toast.success("Business upgraded! New features are now active.");
      return true;
    }
    if (!quiet) toast.show(r.status === "created" ? "Payment not received yet. If you paid, wait a minute and check again." : `Payment ${r.status}. Please try again.`, "error");
    return false;
  };

  const pay = async () => {
    setBusy(true);
    try {
      const l = await apiUpgradeLink();
      setOrderId(l.orderId);
      setBusy(false); // popup only while opening checkout; poll quietly
      await WebBrowser.openBrowserAsync(l.url);
      for (let i = 0; i < 8; i++) {
        if (await check(l.orderId, true)) return;
        await new Promise((r) => setTimeout(r, 2500));
      }
      toast.show("Payment is still pending. Tap 'Check payment status' after paying.", "error");
    } catch (e: any) {
      toast.show(e?.message || "Could not start the upgrade", "error");
    } finally {
      setBusy(false);
    }
  };

  if (!q || q.reason === "unknown_type") return null;
  const done = q.reason === "already_upgraded";
  const from = q.fromType || "";

  return (
    <View style={bare ? s.bare : s.card} testID="profile-upgrade-card">
      <View style={s.head}>
        <Ionicons name="trending-up" size={18} color={colors.brandPrimary} />
        <Text style={s.title}>Upgrade Your Business</Text>
      </View>
      {done ? (
        <View style={s.doneRow} testID="upgrade-done">
          <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          <Text style={s.doneText}>Already Upgraded · {BIZ_LABEL.both}</Text>
        </View>
      ) : (
        <>
          <Text style={s.sub}>
            {BIZ_LABEL[from]} → <Text style={{ fontWeight: "800", color: colors.onSurface }}>{BIZ_LABEL[q.toType || "both"]}</Text>
          </Text>
          <Pressable testID="upgrade-open" onPress={() => setOpen(true)} style={({ pressed }) => [s.btn, pressed && { opacity: 0.85 }]}>
            <Ionicons name="add-circle-outline" size={18} color="#FFFFFF" />
            <Text style={s.btnText}>{ADD_LABEL[from] || "Upgrade"}</Text>
          </Pressable>
        </>
      )}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <View style={s.backdrop}>
          <View style={s.sheet} testID="upgrade-sheet">
            <Text style={s.sheetTitle}>{ADD_LABEL[from] || "Upgrade"}</Text>
            <Text style={s.sub}>New features you get:</Text>
            {(NEW_FEATURES[from] || []).map((f) => (
              <View key={f} style={s.feat}>
                <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                <Text style={s.featText}>{f}</Text>
              </View>
            ))}

            {q.eligible ? (
              <View style={s.calc} testID="upgrade-calc">
                <Row label={`${q.targetPlanName} (Both)`} value={fmtRupees(q.targetPrice || 0)} />
                <Row label={`Your plan (${q.currentPlanName || "current"})`} value={`− ${fmtRupees(q.currentPrice || 0)}`} />
                <Row label="Remaining days" value={`${q.remainingDays} of ${q.totalDays}`} />
                <View style={s.totalRow}>
                  <Text style={s.totalLabel}>Upgrade Charge</Text>
                  <Text style={s.totalValue} testID="upgrade-amount">{fmtRupees(q.amount || 0)}</Text>
                </View>
                <Text style={s.note}>GST included · Valid till stays {fmtDate(q.expiresAt)}</Text>
              </View>
            ) : (
              <View style={s.warn} testID="upgrade-not-eligible">
                <Text style={s.warnText}>
                  {q.reason === "trial"
                    ? "Upgrade isn't available on the Free Trial. Buy a Vehicle Owner + Material Supplier plan when your trial ends."
                    : q.reason === "expired"
                      ? "Your plan has ended. Please renew first."
                      : "Upgrade isn't available yet — the Vehicle Owner + Material Supplier plan price must be higher than your current plan. Please contact the Super Admin."}
                </Text>
              </View>
            )}

            {q.eligible ? (
              <Pressable testID="upgrade-pay" onPress={pay} disabled={busy} style={({ pressed }) => [s.btn, (busy || pressed) && { opacity: 0.85 }]}>
                <Text style={s.btnText}>{`PAY ${fmtRupees(q.amount || 0)} & UPGRADE`}</Text>
              </Pressable>
            ) : q.reason === "expired" ? (
              <Pressable testID="upgrade-renew" onPress={() => { setOpen(false); router.push("/subscribe" as any); }} style={s.btn}>
                <Text style={s.btnText}>Renew Subscription</Text>
              </Pressable>
            ) : null}
            {orderId ? (
              <Pressable
                testID="upgrade-check"
                onPress={async () => {
                  setBusy(true);
                  try {
                    await check(orderId);
                  } catch (e: any) {
                    toast.show(e?.message || "Couldn't check the payment. Try again.", "error");
                  } finally {
                    setBusy(false);
                  }
                }}
                style={s.ghost}
              >
                <Text style={s.ghostText}>Check payment status</Text>
              </Pressable>
            ) : null}
            <Pressable testID="upgrade-close" onPress={() => setOpen(false)} style={s.ghost}>
              <Text style={[s.ghostText, { color: colors.muted }]}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text style={s.rowValue}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md },
  bare: { marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  head: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: spacing.sm },
  title: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 13, color: colors.onSurfaceSecondary, marginBottom: spacing.sm },
  doneRow: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: spacing.md },
  doneText: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.onSurface },
  btn: { minHeight: 40, borderRadius: radius.md, backgroundColor: colors.brandPrimary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: spacing.sm },
  btnText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800", letterSpacing: 0.3 },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", padding: spacing.lg },
  sheet: { width: "100%", maxWidth: 460, alignSelf: "center", backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.xs },
  feat: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 6 },
  featText: { flex: 1, fontSize: 13.5, color: colors.onSurface },
  calc: { marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm },
  row: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm, paddingVertical: 5 },
  rowLabel: { flex: 1, fontSize: 13, color: colors.muted, fontWeight: "600" },
  rowValue: { fontSize: 13.5, color: colors.onSurface, fontWeight: "700" },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: spacing.sm, marginTop: 4 },
  totalLabel: { fontSize: 15, fontWeight: "900", color: colors.onSurface },
  totalValue: { fontSize: 18, fontWeight: "900", color: colors.brandPrimary },
  note: { fontSize: 12.5, color: colors.muted, marginTop: 4 },
  warn: { marginTop: spacing.md, backgroundColor: "#FFFBEB", borderColor: "#FCD34D", borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
  warnText: { fontSize: 12.5, color: "#92400E", fontWeight: "700", lineHeight: 18 },
  ghost: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: spacing.xs },
  ghostText: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
});
