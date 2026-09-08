import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatCurrency,
  formatDate,
  getAllCustomerBalances,
  updateCustomer,
} from "../src/store";
import type { CustomerBalance } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";

type SortKey = "date" | "amount";

function daysUntil(iso?: string | null): number {
  if (!iso) return 9999;
  const t = new Date(iso).getTime();
  if (isNaN(t)) return 9999;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffMs = t - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

function relLabel(days: number): { text: string; tone: "overdue" | "today" | "soon" | "later" } {
  if (days < 0) return { text: `${Math.abs(days)}d overdue`, tone: "overdue" };
  if (days === 0) return { text: "Today", tone: "today" };
  if (days === 1) return { text: "Tomorrow", tone: "soon" };
  if (days <= 7) return { text: `in ${days}d`, tone: "soon" };
  return { text: `in ${days}d`, tone: "later" };
}

export default function NotificationsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [all, setAll] = useState<CustomerBalance[]>([]);
  const [sortBy, setSortBy] = useState<SortKey>("date");

  const load = useCallback(async () => {
    const list = await getAllCustomerBalances();
    setAll(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const flagged = useMemo(() => {
    const list = all.filter((cb) => cb.customer.followUp);
    if (sortBy === "amount") {
      return [...list].sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
    }
    // by nearest date (overdue first)
    return [...list].sort(
      (a, b) => daysUntil(a.customer.followUpAt) - daysUntil(b.customer.followUpAt),
    );
  }, [all, sortBy]);

  const stats = useMemo(() => {
    let overdue = 0;
    let today = 0;
    let upcoming = 0;
    let totalPending = 0;
    for (const cb of flagged) {
      const d = daysUntil(cb.customer.followUpAt);
      if (d < 0) overdue += 1;
      else if (d === 0) today += 1;
      else upcoming += 1;
      if (cb.net > 0) totalPending += cb.net;
    }
    return { overdue, today, upcoming, totalPending, count: flagged.length };
  }, [flagged]);

  const onClear = async (id: string) => {
    await updateCustomer(id, {
      followUp: false,
      followUpAt: null,
      followUpNote: "",
    });
    await load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Follow-ups"
        subtitle={`${stats.count} customer${stats.count === 1 ? "" : "s"} flagged`}
        fallbackHref="/(tabs)"
      />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {/* Summary stats */}
        <View style={styles.statsGrid}>
          <View style={[styles.statCard, { backgroundColor: "#FEE2E2" }]}>
            <Text style={[styles.statValue, { color: "#B91C1C" }]}>
              {stats.overdue}
            </Text>
            <Text style={[styles.statLabel, { color: "#B91C1C" }]}>Overdue</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: "#FEF3C7" }]}>
            <Text style={[styles.statValue, { color: "#B45309" }]}>
              {stats.today}
            </Text>
            <Text style={[styles.statLabel, { color: "#B45309" }]}>Today</Text>
          </View>
          <View style={[styles.statCard, { backgroundColor: "#DBEAFE" }]}>
            <Text style={[styles.statValue, { color: "#1E3A8A" }]}>
              {stats.upcoming}
            </Text>
            <Text style={[styles.statLabel, { color: "#1E3A8A" }]}>Upcoming</Text>
          </View>
        </View>

        {stats.totalPending > 0 ? (
          <View style={styles.pendingCard}>
            <View>
              <Text style={styles.pendingLabel}>TOTAL PENDING</Text>
              <Text style={styles.pendingSub}>
                Across all flagged customers
              </Text>
            </View>
            <Text style={styles.pendingValue}>
              {formatCurrency(stats.totalPending)}
            </Text>
          </View>
        ) : null}

        {/* Sort toggle */}
        {flagged.length > 0 ? (
          <View style={styles.sortRow}>
            <Text style={styles.sortLabel}>Sort by</Text>
            <View style={styles.sortToggle}>
              <Pressable
                testID="sort-date"
                onPress={() => setSortBy("date")}
                style={[
                  styles.sortBtn,
                  sortBy === "date" && styles.sortBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sortBtnText,
                    sortBy === "date" && styles.sortBtnTextActive,
                  ]}
                >
                  Nearest date
                </Text>
              </Pressable>
              <Pressable
                testID="sort-amount"
                onPress={() => setSortBy("amount")}
                style={[
                  styles.sortBtn,
                  sortBy === "amount" && styles.sortBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sortBtnText,
                    sortBy === "amount" && styles.sortBtnTextActive,
                  ]}
                >
                  Biggest balance
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {/* List */}
        {flagged.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons
                name="notifications-off-outline"
                size={36}
                color={colors.muted}
              />
            </View>
            <Text style={styles.emptyTitle}>No follow-ups yet</Text>
            <Text style={styles.emptyText}>
              Mark a customer for follow-up from the 3-dot menu on their
              ledger and they will appear here.
            </Text>
            <Pressable
              testID="empty-back-home"
              onPress={() => router.replace("/(tabs)")}
              style={styles.emptyCta}
            >
              <Text style={styles.emptyCtaText}>Back to Home</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.listWrap}>
            {flagged.map((cb) => {
              const d = daysUntil(cb.customer.followUpAt);
              const rel = relLabel(d);
              const chipBg =
                rel.tone === "overdue"
                  ? "#FEE2E2"
                  : rel.tone === "today"
                    ? "#FEF3C7"
                    : rel.tone === "soon"
                      ? "#DBEAFE"
                      : colors.surfaceSecondary;
              const chipFg =
                rel.tone === "overdue"
                  ? "#B91C1C"
                  : rel.tone === "today"
                    ? "#B45309"
                    : rel.tone === "soon"
                      ? "#1E3A8A"
                      : colors.muted;
              return (
                <Pressable
                  key={cb.customer.id}
                  testID={`followup-row-${cb.customer.id}`}
                  onPress={() => router.push(`/customer/${cb.customer.id}`)}
                  style={({ pressed }) => [
                    styles.row,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.rowTop}>
                    <View style={styles.bellWrap}>
                      <Ionicons
                        name="notifications"
                        size={16}
                        color="#B45309"
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name} numberOfLines={1}>
                        {cb.customer.name}
                      </Text>
                      <Text style={styles.phone} numberOfLines={1}>
                        {cb.customer.phone || "No phone"}
                      </Text>
                    </View>
                    <View
                      style={[styles.relChip, { backgroundColor: chipBg }]}
                    >
                      <Text style={[styles.relChipText, { color: chipFg }]}>
                        {rel.text}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.rowMid}>
                    <Ionicons
                      name="calendar-outline"
                      size={13}
                      color={colors.muted}
                    />
                    <Text style={styles.dateText}>
                      {cb.customer.followUpAt
                        ? formatDate(cb.customer.followUpAt.slice(0, 10))
                        : "—"}
                    </Text>
                    {cb.customer.followUpNote ? (
                      <Text style={styles.noteText} numberOfLines={1}>
                        · {cb.customer.followUpNote}
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.rowBottom}>
                    <View style={styles.balancePill}>
                      <Text
                        style={[
                          styles.balanceLabel,
                          {
                            color:
                              cb.net >= 0 ? colors.error : colors.success,
                          },
                        ]}
                      >
                        {cb.net >= 0 ? "WILL GIVE" : "ADVANCE"}
                      </Text>
                      <Text
                        style={[
                          styles.balanceValue,
                          {
                            color:
                              cb.net >= 0 ? colors.error : colors.success,
                          },
                        ]}
                      >
                        {formatCurrency(Math.abs(cb.net))}
                      </Text>
                    </View>
                    <View style={styles.actionsRow}>
                      {cb.customer.phone ? (
                        <Pressable
                          testID={`row-call-${cb.customer.id}`}
                          onPress={(e) => {
                            e.stopPropagation?.();
                            Linking.openURL(`tel:${cb.customer.phone}`);
                          }}
                          hitSlop={6}
                          style={styles.actionBtn}
                        >
                          <Ionicons name="call" size={16} color="#16A34A" />
                        </Pressable>
                      ) : null}
                      <Pressable
                        testID={`row-clear-${cb.customer.id}`}
                        onPress={(e) => {
                          e.stopPropagation?.();
                          onClear(cb.customer.id);
                        }}
                        hitSlop={6}
                        style={[styles.actionBtn, styles.actionBtnDanger]}
                      >
                        <Ionicons
                          name="checkmark"
                          size={16}
                          color={colors.muted}
                        />
                      </Pressable>
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  statsGrid: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  statCard: {
    flex: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: "center",
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "900",
  },
  statLabel: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },
  pendingCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pendingLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  pendingSub: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  pendingValue: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    color: colors.error,
  },
  sortRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  sortLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sortToggle: {
    flex: 1,
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.pill,
    padding: 3,
  },
  sortBtn: {
    flex: 1,
    paddingVertical: 6,
    alignItems: "center",
    borderRadius: radius.pill,
  },
  sortBtnActive: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  sortBtnText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
  },
  sortBtnTextActive: {
    color: colors.brand,
  },
  listWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  row: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  rowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  bellWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  name: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  phone: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
    marginTop: 2,
  },
  relChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  relChipText: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  rowMid: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 34 + spacing.sm,
  },
  dateText: {
    fontSize: 12,
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
  },
  noteText: {
    flex: 1,
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
  },
  rowBottom: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingLeft: 34 + spacing.sm,
  },
  balancePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: colors.surfaceSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  balanceLabel: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  balanceValue: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "900",
  },
  actionsRow: {
    flexDirection: "row",
    gap: 6,
  },
  actionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnDanger: {
    backgroundColor: colors.surfaceSecondary,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    marginTop: spacing.lg,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: spacing.xs,
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: "center",
    marginBottom: spacing.lg,
    lineHeight: 20,
  },
  emptyCta: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
});
