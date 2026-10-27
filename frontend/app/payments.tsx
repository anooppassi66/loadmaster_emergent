import { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { api } from "../src/api";

type Row = {
  orderId: string;
  userName?: string;
  phone?: string;
  businessName?: string;
  plan?: string;
  amount?: number;
  status?: string;
  transactionId?: string | null;
  createdAt?: string;
  startAt?: string | null;
  expiresAt?: string | null;
};

const d = (iso?: string | null) => {
  if (!iso) return "—";
  const x = new Date(iso);
  return `${String(x.getDate()).padStart(2, "0")}/${String(x.getMonth() + 1).padStart(2, "0")}/${x.getFullYear()}`;
};

const STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  activated: { label: "Paid · Active", fg: "#166534", bg: "#DCFCE7" },
  created: { label: "Awaiting payment", fg: "#B45309", bg: "#FEF3C7" },
  cancelled: { label: "Failed", fg: "#B91C1C", bg: "#FEE2E2" },
  expired: { label: "Expired link", fg: "#B91C1C", bg: "#FEE2E2" },
};

/** Super Admin → Subscription Payments (monitoring only). */
export default function PaymentsScreen() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    setErr("");
    try {
      const r = await api.get<{ items: Row[] }>("/billing/all-orders");
      setRows(r.items || []);
    } catch (e: any) {
      setErr(e?.message || "Could not load payments");
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Subscription Payments" subtitle="Razorpay payments from all Admins" />
      {loading ? (
        <ActivityIndicator style={{ marginTop: spacing.xl }} color={colors.brandPrimary} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.orderId}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl * 2 }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
          ListEmptyComponent={
            <Text style={styles.empty}>{err || "No subscription payments yet."}</Text>
          }
          renderItem={({ item }) => {
            const st = STATUS[item.status || ""] || STATUS.created;
            return (
              <View style={styles.card} testID={`payment-${item.orderId}`}>
                <View style={styles.top}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      {item.businessName || item.userName || "—"}
                    </Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {item.userName} · {item.phone}
                    </Text>
                  </View>
                  <View style={[styles.pill, { backgroundColor: st.bg }]}>
                    <Text style={[styles.pillText, { color: st.fg }]}>{st.label}</Text>
                  </View>
                </View>
                <View style={styles.grid}>
                  <Cell label="PLAN" value={item.plan || "—"} />
                  <Cell label="AMOUNT" value={`₹${Math.round(item.amount || 0).toLocaleString("en-IN")}`} />
                  <Cell label="START" value={d(item.startAt)} />
                  <Cell label="EXPIRY" value={d(item.expiresAt)} />
                </View>
                <Text style={styles.txn} selectable>
                  Txn ID: {item.transactionId || "—"} · {d(item.createdAt)}
                </Text>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellLabel}>{label}</Text>
      <Text style={styles.cellValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: "center", color: colors.muted, marginTop: spacing.xl },
  card: {
    backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1,
    borderColor: colors.border, padding: spacing.md, marginBottom: spacing.md,
  },
  top: { flexDirection: "row", alignItems: "center", gap: 8 },
  name: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pillText: { fontSize: 11, fontWeight: "800" },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: spacing.sm },
  cell: { width: "50%", paddingVertical: 4 },
  cellLabel: { fontSize: 10, fontWeight: "800", color: colors.muted, letterSpacing: 0.4 },
  cellValue: { fontSize: 14, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  txn: { fontSize: 11.5, color: colors.onSurfaceSecondary, marginTop: spacing.sm },
});
