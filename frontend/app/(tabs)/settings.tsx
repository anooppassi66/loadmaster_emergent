import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "../../src/theme";

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title}>Settings</Text>
      </View>
      <ScrollView contentContainerStyle={{ padding: spacing.lg }}>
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
          <Text style={styles.aboutTitle}>GSM Suppliers</Text>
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  groupTitle: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
    color: colors.muted,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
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
});
