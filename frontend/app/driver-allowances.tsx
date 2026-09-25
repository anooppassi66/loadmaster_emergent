import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  deleteBhatta,
  formatCurrency,
  formatDate,
  listBhattas,
  listDrivers,
  markBhattaPaid,
} from "../src/store";
import type { Driver, DriverBhatta } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { EmptyState } from "../src/ui";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useSyncedLoader } from "../src/sync";

/**
 * Driver Allowance Grid — a load-wise ledger of every driver's bhatta
 * records. Columns: Date · Driver · Trip/Load · Amount · Status ·
 * Clear/Paid · Delete. Multiple loads on the same date stay as separate
 * rows. Pending and Paid are summarised at the top; rows sort newest-first.
 * All records live in driver_bhattas and sync across devices.
 */

const COL = { date: 56, driver: 54, load: 58, amount: 64, action: 82 } as const;
function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function shortDate(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return formatDate(ymd + "T00:00:00");
  return `${m[3]}-${m[2]}-${m[1].slice(2)}`;
}
function shortTime(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
export default function DriverAllowancesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const [rows, setRows] = useState<DriverBhatta[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [tab, setTab] = useState<"pending" | "paid">("pending");

  const load = useCallback(async () => {
    const [b, d] = await Promise.all([listBhattas(), listDrivers()]);
    setRows(b);
    setDrivers(d);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const driverName = useCallback(
    (id: string) => drivers.find((d) => d.id === id)?.name || "—",
    [drivers],
  );

  const totals = useMemo(() => {
    let pending = 0;
    let paid = 0;
    for (const r of rows) {
      if (r.status === "paid") paid += Number(r.amount) || 0;
      else pending += Number(r.amount) || 0;
    }
    return { pending, paid, total: pending + paid };
  }, [rows]);

  const pending = useMemo(() => rows.filter((r) => r.status !== "paid"), [rows]);
  const paid = useMemo(() => rows.filter((r) => r.status === "paid"), [rows]);
  const shown = tab === "pending" ? pending : paid;

  const onPaid = useCallback(
    async (r: DriverBhatta) => {
      try {
        await markBhattaPaid(r.id);
        toast.success("Allowance marked as paid.");
        await load();
      } catch (e: any) {
        toast.error(e?.message || "Could not update.");
      }
    },
    [toast, load],
  );

  const onDelete = useCallback(
    (r: DriverBhatta) => {
      const doDelete = async () => {
        try {
          await deleteBhatta(r.id);
          toast.success("Allowance entry deleted.");
          await load();
        } catch (e: any) {
          toast.error(e?.message || "Could not delete.");
        }
      };
      const msg = `${formatDate(r.date + "T00:00:00")} · ${driverName(r.driverId)} · ${formatCurrency(
        r.amount,
      )} will be permanently removed. The driver and trip are not affected.`;
      if (typeof (globalThis as any).confirm === "function") {
        if ((globalThis as any).confirm(`Delete allowance entry?\n${msg}`)) {
          void doDelete();
        }
        return;
      }
      Alert.alert("Delete allowance entry?", msg, [
        { text: "Keep", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void doDelete();
          },
        },
      ]);
    },
    [toast, load, driverName],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Driver Allowances"
        subtitle="Daily bhatta grid — all drivers"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}
      >
        {/* Summary */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>PENDING</Text>
            <Text
              testID="allowance-pending-total"
              style={[styles.summaryValue, { color: "#B45309" }]}
            >
              {formatCurrency(totals.pending)}
            </Text>
          </View>
          <View style={styles.vDiv} />
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>PAID</Text>
            <Text
              testID="allowance-paid-total"
              style={[styles.summaryValue, { color: colors.success }]}
            >
              {formatCurrency(totals.paid)}
            </Text>
          </View>
          <View style={styles.vDiv} />
          <View style={styles.summaryCell}>
            <Text style={styles.summaryLabel}>TOTAL</Text>
            <Text
              testID="allowance-grand-total"
              style={[styles.summaryValue, { color: colors.brandPrimary }]}
            >
              {formatCurrency(totals.total)}
            </Text>
          </View>
        </View>

        {/* Pending / Paid tabs */}
        <View style={styles.tabRow}>
          <Pressable
            testID="allowance-tab-pending"
            onPress={() => setTab("pending")}
            style={[styles.tab, tab === "pending" && styles.tabActive]}
          >
            <Text
              style={[styles.tabText, tab === "pending" && styles.tabTextActive]}
            >
              Pending ({pending.length})
            </Text>
          </Pressable>
          <Pressable
            testID="allowance-tab-paid"
            onPress={() => setTab("paid")}
            style={[styles.tab, tab === "paid" && styles.tabActive]}
          >
            <Text style={[styles.tabText, tab === "paid" && styles.tabTextActive]}>
              Paid ({paid.length})
            </Text>
          </Pressable>
        </View>

        {/* Grid header — fixed columns keep the five fields separated */}
        <View style={styles.gridHeader}>
          <Text style={[styles.gHead, styles.cDate]}>Date</Text>
          <Text style={[styles.gHead, styles.cDriver]}>Driver</Text>
          <Text style={[styles.gHead, styles.cLoad]}>Trip/Load</Text>
          <Text style={[styles.gHead, styles.cAmount]}>Amount</Text>
          <Text style={[styles.gHead, styles.cAction, { textAlign: "center" }]}>
            {tab === "pending" ? "Action" : "Paid At"}
          </Text>
        </View>

        {shown.length === 0 ? (
          <View style={{ paddingHorizontal: spacing.lg, marginTop: spacing.md }}>
            <EmptyState
              icon="cash-outline"
              title={`No ${tab} allowances`}
              subtitle={
                tab === "pending"
                  ? "Save a trip with bhatta — every load appears here as its own row."
                  : "Cleared allowances move here with their paid time."
              }
            />
          </View>
        ) : (
          shown.map((r) => (
            <View key={r.id} style={styles.gridRow} testID={`allowance-row-${r.id}`}>
              <View style={styles.cDate}>
                <Text style={styles.gDate} numberOfLines={1}>
                  {shortDate(r.date)}
                </Text>
                {r.status === "paid" && r.paidAt ? (
                  <Text style={styles.gPaidAt} numberOfLines={1}>
                    {shortTime(r.paidAt)}
                  </Text>
                ) : null}
              </View>
              <Text
                style={[styles.gDriver, styles.cDriver]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {driverName(r.driverId)}
              </Text>
              <Text
                style={[styles.gLoad, styles.cLoad]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {r.tripLabel || (r.tripId ? "Trip load" : "Manual")}
              </Text>
              <Text
                style={[styles.gAmount, styles.cAmount]}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {formatCurrency(r.amount)}
              </Text>
              {tab === "pending" ? (
                <View style={[styles.gActions, styles.cAction]}>
                  <Pressable
                    testID={`allowance-paid-${r.id}`}
                    onPress={() => onPaid(r)}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.payBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                    <Text style={styles.payBtnText}>Paid</Text>
                  </Pressable>
                  <Pressable
                    testID={`allowance-del-${r.id}`}
                    onPress={() => onDelete(r)}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.delBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={14} color="#B91C1C" />
                  </Pressable>
                </View>
              ) : (
                <View style={[styles.gActions, styles.cAction]}>
                  <View style={styles.paidPill}>
                    <Text style={styles.paidPillText}>PAID</Text>
                  </View>
                  <Pressable
                    testID={`allowance-del-${r.id}`}
                    onPress={() => onDelete(r)}
                    hitSlop={8}
                    style={({ pressed }) => [
                      styles.delBtn,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="trash-outline" size={14} color="#B91C1C" />
                  </Pressable>
                </View>
              )}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryCard: {
    flexDirection: "row",
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.md,
  },
  summaryCell: { flex: 1, alignItems: "center" },
  summaryLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.8,
  },
  summaryValue: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 4,
  },
  vDiv: { width: 1, backgroundColor: colors.divider },
  tabRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
  },
  tabActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  tabText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
  },
  tabTextActive: { color: colors.onBrand },
  gridHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.lg,
    paddingVertical: 8,
    backgroundColor: colors.surfaceSecondary,
  },
  gHead: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  gridRow: {
    flexDirection: "row",
    alignItems: "center",
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 6,
    marginBottom: spacing.xs,
    gap: 6,
  },
  cDate: { width: COL.date, flexShrink: 0 },
  cDriver: { width: COL.driver, flexShrink: 0 },
  cLoad: { width: COL.load, flexShrink: 0 },
  cAmount: { width: COL.amount, flexShrink: 0 },
  cAction: { width: COL.action, flexShrink: 0 },
  gDate: {
    fontFamily: monoFont,
    fontSize: 10,
    fontWeight: "800",
    color: colors.onSurface,
  },
  gPaidAt: {
    fontFamily: monoFont,
    fontSize: 9,
    color: colors.muted,
    marginTop: 2,
  },
  gDriver: { fontSize: 11, fontWeight: "700", color: colors.onSurface },
  gLoad: { fontSize: 10, fontWeight: "600", color: colors.onSurfaceSecondary },
  gAmount: {
    fontFamily: monoFont,
    fontSize: 11,
    fontWeight: "900",
    color: colors.brandPrimary,
    textAlign: "right",
  },
  gActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 6,
  },
  payBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    backgroundColor: colors.success,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  payBtnText: { color: "#FFFFFF", fontSize: 10, fontWeight: "900" },
  delBtn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDECEC",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  paidPill: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  paidPillText: {
    color: "#065F46",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
});
