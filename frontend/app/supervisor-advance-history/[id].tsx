import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  getSupervisorBalance,
  getUserById,
} from "../../src/store";
import type { SupervisorLedgerRow } from "../../src/store";
import type { User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { colors, radius, spacing } from "../../src/theme";
import { useSyncedLoader } from "../../src/sync";

/**
 * Full history of Advance-Received rows for a given supervisor, grouped
 * by date (newest day first). Reached from the main wallet page via
 * "See All". Layout intentionally mirrors the wallet's advance card so
 * the two pages feel like one continuous flow.
 */
export default function SupervisorAdvanceHistoryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ id: string }>();
  const supervisorId = params.id as string;

  const [supervisor, setSupervisor] = useState<User | null>(null);
  const [rows, setRows] = useState<SupervisorLedgerRow[]>([]);

  const load = useCallback(async () => {
    if (!supervisorId) return;
    const [u, s] = await Promise.all([
      getUserById(supervisorId),
      getSupervisorBalance(supervisorId),
    ]);
    setSupervisor(u || null);
    setRows(s.rows.filter((r) => r.kind === "advance"));
  }, [supervisorId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const totalAdvanced = rows.reduce((s, r) => s + Math.max(0, r.amount), 0);

  const grouped = useMemo(() => {
    const map = new Map<string, SupervisorLedgerRow[]>();
    for (const r of rows) {
      const key = (r.date || "—").slice(0, 10);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    }
    return Array.from(map.entries())
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, list]) => ({
        date,
        rows: list.sort((a, b) =>
          (b.createdAt || "").localeCompare(a.createdAt || ""),
        ),
        total: list.reduce((s, x) => s + Math.max(0, x.amount), 0),
      }));
  }, [rows]);

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={supervisor ? supervisor.name : "Advance History"}
        subtitle="All advance payments received"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View style={styles.hero}>
          <Text style={styles.heroLbl}>TOTAL ADVANCE RECEIVED</Text>
          <Text style={styles.heroAmt}>{formatCurrency(totalAdvanced)}</Text>
          <Text style={styles.heroSub}>
            {rows.length} advance{rows.length === 1 ? "" : "s"} across{" "}
            {grouped.length} day{grouped.length === 1 ? "" : "s"}
          </Text>
        </View>

        {grouped.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="wallet-outline" size={28} color={colors.muted} />
            <Text style={styles.emptyTxt}>
              No advance payments recorded yet.
            </Text>
          </View>
        ) : (
          grouped.map((g) => (
            <View key={g.date} style={styles.dayCard}>
              <View style={styles.dayHead}>
                <Text style={styles.dayLabel}>{formatDay(g.date)}</Text>
                <Text style={styles.dayTotal}>
                  +{formatCurrency(g.total)}
                </Text>
              </View>
              {g.rows.map((r, idx) => (
                <View
                  key={r.id}
                  style={[
                    styles.row,
                    idx === 0 ? styles.rowFirst : null,
                  ]}
                >
                  <View style={styles.dateBox}>
                    <Text style={styles.dateDay}>{formatAdvDay(r.date)}</Text>
                    <Text style={styles.dateMon}>{formatAdvMon(r.date)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowLabel}>{r.label || "Advance"}</Text>
                    {r.note ? (
                      <Text style={styles.rowNote}>{r.note}</Text>
                    ) : null}
                    {r.paymentMethod ? (
                      <View style={styles.chip}>
                        <Ionicons
                          name="card-outline"
                          size={10}
                          color={colors.brandPrimary}
                        />
                        <Text style={styles.chipTxt}>{r.paymentMethod}</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={styles.amt}>
                    +{formatCurrency(Math.max(0, r.amount))}
                  </Text>
                </View>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

function formatDay(iso: string): string {
  if (!iso || iso === "—") return "No date";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const wd = d.toLocaleDateString(undefined, { weekday: "short" });
  return `${wd}, ${dd}/${mm}/${d.getFullYear()}`;
}
function formatAdvDay(iso: string): string {
  if (!iso || iso === "—") return "—";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "—";
  return String(d.getDate()).padStart(2, "0");
}
function formatAdvMon(iso: string): string {
  if (!iso || iso === "—") return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  hero: {
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    gap: 4,
  },
  heroLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  heroAmt: {
    fontSize: 30,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
  },
  heroSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.brandPrimary,
    opacity: 0.75,
    marginTop: 2,
  },
  dayCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    marginBottom: spacing.md,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  dayHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: "#DCFCE7",
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dayLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  dayTotal: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.success,
    fontVariant: ["tabular-nums"],
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowFirst: { borderTopWidth: 0 },
  dateBox: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  dateDay: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.brandPrimary,
    lineHeight: 18,
  },
  dateMon: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
  },
  rowLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  rowNote: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 1,
  },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.brandTertiary,
  },
  chipTxt: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  amt: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.success,
    fontVariant: ["tabular-nums"],
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    gap: 8,
  },
  emptyTxt: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
});
