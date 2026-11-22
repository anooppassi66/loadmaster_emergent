import { appAlert } from "../../src/ActionPopup";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import { colors, radius, spacing } from "../../src/theme";
import {
  clearAllBillPhotos,
  getStorageUsage,
} from "../../src/store";
import { useToast } from "../../src/Toast";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();

  const [usedBytes, setUsedBytes] = useState(0);
  const [limitBytes, setLimitBytes] = useState(5 * 1024 * 1024);
  const [topKey, setTopKey] = useState<{ key: string; bytes: number } | null>(null);

  const loadUsage = useCallback(async () => {
    try {
      const u = await getStorageUsage();
      setUsedBytes(u.usedBytes);
      setLimitBytes(u.limitBytes);
      setTopKey(u.byKey[0] || null);
    } catch {
      /* noop */
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadUsage();
    }, [loadUsage]),
  );

  const pct = Math.min(100, Math.round((usedBytes / limitBytes) * 100));
  const tone: "ok" | "warn" | "danger" =
    pct < 60 ? "ok" : pct < 85 ? "warn" : "danger";
  const barBg =
    tone === "ok" ? "#DCFCE7" : tone === "warn" ? "#FEF3C7" : "#FEE2E2";
  const barFill =
    tone === "ok" ? colors.success : tone === "warn" ? "#B45309" : colors.error;
  const chipBg =
    tone === "ok"
      ? colors.successBg
      : tone === "warn"
        ? "#FEF3C7"
        : colors.errorBg;
  const chipFg =
    tone === "ok" ? colors.success : tone === "warn" ? "#B45309" : colors.error;

  const onFreeSpace = () => {
    appAlert(
      "Free up space",
      "This removes every saved bill photo across your trips. Trip amounts and details stay intact — only the attached photos are cleared. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear all bill photos",
          style: "destructive",
          onPress: async () => {
            try {
              const removed = await clearAllBillPhotos();
              toast.success(
                removed > 0
                  ? `Removed ${removed} bill photo${removed === 1 ? "" : "s"}`
                  : "No bill photos to remove",
              );
              await loadUsage();
            } catch (e: any) {
              toast.error(e?.message || "Couldn't clear photos");
            }
          },
        },
      ],
    );
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Settings</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
        <Text style={styles.groupTitle}>STORAGE</Text>
        <View style={styles.storageCard} testID="settings-storage-card">
          <View style={styles.storageHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.storageLabel}>Device Storage</Text>
              <Text style={styles.storageSub}>
                {formatBytes(usedBytes)} of {formatBytes(limitBytes)} used
              </Text>
            </View>
            <View style={[styles.chip, { backgroundColor: chipBg }]}>
              <Text style={[styles.chipText, { color: chipFg }]}>{pct}%</Text>
            </View>
          </View>
          <View style={[styles.bar, { backgroundColor: barBg }]}>
            <View
              style={[
                styles.barFill,
                { width: `${pct}%`, backgroundColor: barFill },
              ]}
            />
          </View>
          {topKey && topKey.bytes > 0 ? (
            <Text style={styles.storageHint} numberOfLines={1}>
              Largest: <Text style={styles.storageHintStrong}>{prettyKey(topKey.key)}</Text>{" "}
               {formatBytes(topKey.bytes)}
            </Text>
          ) : null}
          {pct >= 60 ? (
            <Pressable
              testID="settings-free-space"
              onPress={onFreeSpace}
              style={({ pressed }) => [
                styles.freeBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.freeBtnText}>Free up space</Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.groupTitle}>MANAGE</Text>
        <Row
          testID="settings-materials"
          icon="▤"
          label="Materials"
          hint="Add/manage material types"
          onPress={() => router.push("/add-material")}
        />
        <Row
          testID="settings-vehicles"
          icon="⛟"
          label="Vehicles"
          hint="Add/manage vehicle numbers"
          onPress={() => router.push("/add-vehicle")}
        />
        <Row
          testID="settings-customers"
          icon="◉"
          label="Customers"
          hint="View or add customers"
          onPress={() => router.push("/(tabs)/customers")}
        />

        <Text style={styles.groupTitle}>ABOUT</Text>
        <View style={styles.aboutCard}>
          <Text style={styles.aboutTitle}>LoadMaster</Text>
          <Text style={styles.aboutSub}>
            Simple offline ledger for construction material suppliers. Data is stored on
            this device.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function Row({
  icon,
  label,
  hint,
  onPress,
  testID,
}: {
  icon: string;
  label: string;
  hint: string;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      <View style={styles.rowIcon}>
        <Text style={styles.rowIconText}>{icon}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowHint}>{hint}</Text>
      </View>
      <Text style={{ color: colors.muted, fontSize: 18 }}>›</Text>
    </Pressable>
  );
}

// Format bytes as "X.X MB" / "X KB" for the storage chip.
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Turn "gsm:trips" → "Trips" for a friendlier hint label.
function prettyKey(k: string): string {
  const cleaned = k.replace(/^gsm:/, "").replace(/_/g, " ");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  // Main page header standard: 56px, 22/800 title, 1px divider.
  header: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 6,
    minHeight: 56,
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  title: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  groupTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: colors.muted,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    textTransform: "uppercase",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  rowIconText: { color: colors.brand, fontSize: 18, fontWeight: "800" },
  rowLabel: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  rowHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  aboutCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  aboutTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  aboutSub: { fontSize: 13, color: colors.muted, marginTop: 4 },
  storageCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
  },
  storageHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  storageLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  storageSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  bar: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  storageHint: {
    marginTop: 10,
    fontSize: 11.5,
    color: colors.muted,
  },
  storageHintStrong: {
    color: colors.onSurfaceSecondary,
    fontWeight: "700",
  },
  freeBtn: {
    marginTop: spacing.md,
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  freeBtnText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.3,
  },
});
