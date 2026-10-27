import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../../src/AppText";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { listUsers } from "../../src/store";
import { apiBillingOrders, apiSubscriptionHistory } from "../../src/api";
import { SubscriptionManager, summarizeSubscription } from "../../src/SubscriptionManager";
import type { User } from "../../src/types";
import { useAuth } from "../../src/auth";

const fmt = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};
const inr = (n?: number) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;

const ORDER_STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  activated: { label: "Paid", fg: colors.success, bg: colors.successBg },
  paid: { label: "Paid", fg: colors.success, bg: colors.successBg },
  created: { label: "Awaiting", fg: "#B45309", bg: "#FEF3C7" },
  cancelled: { label: "Failed", fg: colors.error, bg: colors.errorBg },
  expired: { label: "Link expired", fg: colors.error, bg: colors.errorBg },
};

/** Super Admin → one Admin's Subscription Details (plan, dates,
 *  history, online payments) with the full Manage sheet. */
export default function AdminSubscriptionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { user: me } = useAuth();
  const isSuper = me?.role === "super_admin";
  const [admin, setAdmin] = useState<User | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [mgrOpen, setMgrOpen] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const users = await listUsers();
      setAdmin(users.find((u) => u.id === id) || null);
    } finally {
      setLoading(false);
    }
    apiSubscriptionHistory(id).then((r) => setHistory(r.items || [])).catch(() => {});
    apiBillingOrders(id).then((r) => setOrders(r.items || [])).catch(() => {});
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const s = summarizeSubscription(admin);
  const expired = s.status === "expired";
  const soon = s.status === "active" && (s.remainingDays ?? 99) <= 7;
  const tone = expired || s.status === "disabled" ? colors.error : soon ? "#B45309" : colors.success;
  const statusLabel =
    s.status === "expired" ? "Expired" : s.status === "disabled" ? "Disabled" : s.status === "none" ? "No Plan" : "Active";

  return (
    <View style={styles.root}>
      <ScreenHeader title="Subscription Details" subtitle={admin?.name} testID="admin-sub-header" />
      {loading ? (
        <ActivityIndicator style={{ marginTop: spacing.xl }} color={colors.brandPrimary} />
      ) : !admin ? (
        <Text style={styles.empty}>Admin not found.</Text>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={styles.body}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            {/* Admin info */}
            <View style={styles.card} testID="admin-sub-info">
              <Text style={styles.name}>{admin.businessName || admin.name}</Text>
              <Text style={styles.meta}>
                {admin.name} · {admin.phone}
              </Text>
              {admin.gmail ? <Text style={styles.meta}>{admin.gmail}</Text> : null}
              {admin.businessType ? (
                <Text style={styles.meta}>
                  {admin.businessType === "material_supplier"
                    ? "Material Supplier"
                    : admin.businessType === "both"
                      ? "Vehicle Owner + Material Supplier"
                      : "Vehicle Owner"}
                </Text>
              ) : null}
            </View>

            {/* Plan summary */}
            <View style={styles.card} testID="admin-sub-summary">
              <View style={styles.rowBetween}>
                <Text style={styles.planName}>{s.planLabel}</Text>
                <View style={[styles.pill, { borderColor: tone }]}>
                  <Text style={[styles.pillText, { color: tone }]} testID="admin-sub-status">
                    {statusLabel}
                  </Text>
                </View>
              </View>
              <View style={styles.daysBox}>
                <Text style={styles.label}>DAYS LEFT</Text>
                <Text style={[styles.days, { color: tone }]} testID="admin-sub-days">
                  {s.remainingDays == null ? "—" : s.remainingDays}
                </Text>
              </View>
              <View style={styles.datesRow}>
                <View style={styles.dateBox}>
                  <Text style={styles.label}>START DATE</Text>
                  <Text style={styles.dateValue}>{fmt(s.startAt)}</Text>
                </View>
                <View style={styles.dateBox}>
                  <Text style={styles.label}>{expired ? "EXPIRED ON" : "VALID TILL"}</Text>
                  <Text style={styles.dateValue}>{fmt(s.expiresAt)}</Text>
                </View>
              </View>
              <Text style={styles.metaSmall}>
                Auto Disable on Expiry: {s.autoDisable ? "On" : "Off"}
              </Text>
            </View>

            {/* Subscription history */}
            <View style={styles.card} testID="admin-sub-history">
              <Text style={styles.sectionTitle}>Subscription History</Text>
              {history.length ? (
                history.map((h) => (
                  <View key={h.id} style={styles.listRow}>
                    <Text style={styles.rowMain}>
                      {h.planName || h.plan} · {inr(h.price)} · {h.days} days
                    </Text>
                    <Text style={styles.rowSub}>
                      {fmt(h.startAt)} → {fmt(h.expiresAt)} ·{" "}
                      {h.source === "razorpay" ? "Paid online" : `Manual ${h.action || ""}`}
                      {h.reason ? ` · ${h.reason}` : ""}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={styles.metaSmall}>No history yet.</Text>
              )}
            </View>

            {/* Online payments */}
            <View style={styles.card} testID="admin-sub-payments">
              <Text style={styles.sectionTitle}>Online Payments</Text>
              {orders.length ? (
                orders.map((o) => {
                  const st = ORDER_STATUS[o.status || ""] || ORDER_STATUS.created;
                  return (
                    <View key={o.orderId || o.id} style={[styles.listRow, styles.rowBetween]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowMain}>
                          {o.planName || o.plan} · {inr(o.amount)}
                        </Text>
                        <Text style={styles.rowSub} selectable>
                          {fmt(o.createdAt)}
                          {o.paymentId || o.transactionId ? ` · ${o.paymentId || o.transactionId}` : ""}
                        </Text>
                      </View>
                      <View style={[styles.smallPill, { backgroundColor: st.bg }]}>
                        <Text style={[styles.smallPillText, { color: st.fg }]}>{st.label}</Text>
                      </View>
                    </View>
                  );
                })
              ) : (
                <Text style={styles.metaSmall}>No online payments yet.</Text>
              )}
            </View>
          </ScrollView>

          {isSuper ? (
          <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
            <Pressable
              testID="admin-sub-manage"
              onPress={() => setMgrOpen(true)}
              style={({ pressed }) => [styles.manageBtn, pressed && { opacity: 0.9 }]}
            >
              <Ionicons name="settings-outline" size={18} color="#FFFFFF" />
              <Text style={styles.manageText}>Change / Extend / Renew Plan</Text>
            </Pressable>
          </View>
          ) : null}

          <SubscriptionManager
            visible={mgrOpen}
            user={admin}
            onClose={() => setMgrOpen(false)}
            onChanged={(u) => {
              setAdmin(u);
              load();
            }}
          />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  body: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl },
  empty: { textAlign: "center", color: colors.muted, marginTop: spacing.xl },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  name: { fontSize: 17, fontWeight: "900", color: colors.onSurface },
  meta: { fontSize: 13, color: colors.muted, marginTop: 3, fontWeight: "600" },
  metaSmall: { fontSize: 12, color: colors.muted, marginTop: spacing.sm, fontWeight: "600" },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  planName: { flex: 1, fontSize: 18, fontWeight: "800", color: colors.onSurface },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 12, fontWeight: "800" },
  daysBox: {
    alignItems: "center",
    marginTop: spacing.md,
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
  },
  days: { fontSize: 30, fontWeight: "900", marginTop: 4 },
  label: { fontSize: 10, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  datesRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  dateBox: { flex: 1, backgroundColor: colors.surfaceTertiary, borderRadius: radius.md, padding: spacing.md },
  dateValue: { fontSize: 15, fontWeight: "800", color: colors.onSurface, marginTop: 4 },
  sectionTitle: { fontSize: 15, fontWeight: "900", color: colors.onSurface, marginBottom: 4 },
  listRow: { paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  rowMain: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  rowSub: { fontSize: 11.5, color: colors.muted, marginTop: 2 },
  smallPill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  smallPillText: { fontSize: 11, fontWeight: "800" },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  manageBtn: {
    minHeight: 50,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  manageText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
