import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { formatCurrency, formatDate, listTripsMissingBillPhoto } from "../src/store";
import type { Trip } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button } from "../src/ui";
import { useSyncedLoader } from "../src/sync";

/**
 * Reminder feed: every trip that was saved without a bill photo. Tapping a
 * row jumps to the trip edit form pre-focused on the Bill Photo section.
 */
export default function MissingBillsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setTrips(await listTripsMissingBillPhoto());
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  };

  // Group by month for a scannable feed.
  const sections = useMemo(() => {
    const buckets = new Map<string, Trip[]>();
    for (const t of trips) {
      const d = new Date(t.date || t.createdAt || Date.now());
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key)!.push(t);
    }
    // Newest month first, newest trip within month first
    const keys = Array.from(buckets.keys()).sort((a, b) => (a < b ? 1 : -1));
    return keys.map((k) => ({
      key: k,
      title: monthLabel(k),
      items: (buckets.get(k) || []).sort((a, b) =>
        (a.createdAt || "") < (b.createdAt || "") ? 1 : -1,
      ),
    }));
  }, [trips]);

  const totalMoney = useMemo(
    () => trips.reduce((s, t) => s + (t.amount || 0), 0),
    [trips],
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Bill Photo Missing"
        subtitle={`${trips.length} trip${trips.length === 1 ? "" : "s"} pending`}
        fallbackHref="/notifications"
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xl,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {trips.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIcon}>
              <Ionicons name="checkmark-done-circle" size={26} color={colors.success} />
            </View>
            <Text style={styles.emptyTitle}>You{"'"}re all caught up</Text>
            <Text style={styles.emptyHint}>
              Every saved trip has a bill photo attached. Nothing to remind you
              about right now.
            </Text>
            <View style={{ height: spacing.md }} />
            <Button
              testID="missing-back"
              label="Back to Notifications"
              variant="secondary"
              onPress={() => router.back()}
              fullWidth
            />
          </View>
        ) : (
          <>
            <View style={styles.hero}>
              <View style={styles.heroIcon}>
                <Ionicons name="camera-outline" size={20} color="#B45309" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroTitle}>
                  {trips.length} trip{trips.length === 1 ? "" : "s"} without a bill
                  photo
                </Text>
                <Text style={styles.heroSub}>
                  Total value {formatCurrency(totalMoney)}. Attach a photo so the
                  proof isn{"'"}t lost when it{"'"}s time to bill or claim.
                </Text>
              </View>
            </View>

            {sections.map((sec) => (
              <View key={sec.key} style={{ marginTop: spacing.md }}>
                <Text style={styles.sectionTitle}>{sec.title}</Text>
                {sec.items.map((t) => (
                  <Pressable
                    key={t.id}
                    testID={`missing-trip-${t.id}`}
                    onPress={() =>
                      router.push({
                        pathname: "/add-trip",
                        params: { editId: t.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.row,
                      pressed && { opacity: 0.9 },
                    ]}
                  >
                    <View style={styles.rowIcon}>
                      <Ionicons name="camera" size={16} color="#B45309" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {t.customerName || "Customer"} · {t.materialName || "—"}
                      </Text>
                      <Text style={styles.rowMeta}>
                        {formatDate(t.date)} · {t.dcNo ? `DC ${t.dcNo} · ` : ""}
                        {t.siteLandmark || "No site"}
                      </Text>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={styles.rowAmount}>
                        {formatCurrency(t.amount || 0)}
                      </Text>
                      <Text style={styles.rowCta}>Add photo →</Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function monthLabel(key: string): string {
  const [y, m] = key.split("-").map((s) => parseInt(s, 10));
  const d = new Date(y, (m || 1) - 1, 1);
  return d.toLocaleString(undefined, { month: "long", year: "numeric" });
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FCD34D",
    alignItems: "flex-start",
  },
  heroIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FDE68A",
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: { fontSize: 14, fontWeight: "800", color: "#78350F" },
  heroSub: { fontSize: 12, color: "#92400E", marginTop: 3, lineHeight: 17 },
  sectionTitle: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  rowTitle: { fontSize: 13, fontWeight: "700", color: colors.onSurface },
  rowMeta: { fontSize: 11, color: colors.muted, marginTop: 2 },
  rowAmount: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  rowCta: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.brandPrimary,
    marginTop: 3,
    letterSpacing: 0.4,
  },
  empty: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#DCFCE7",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  emptyTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  emptyHint: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 17,
  },
});
