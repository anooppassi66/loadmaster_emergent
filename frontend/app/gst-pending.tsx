import { useFocusEffect, useRouter } from "expo-router";
import { formatMonthYear } from "../src/dateFormat";
import { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button } from "../src/ui";
import { useToast } from "../src/Toast";
import {
  currentGstMonth,
  dismissGstReminder,
  isGstReminderDismissed,
} from "../src/gstReminder";
import { getMyAdminScope } from "../src/store";

const CHECKLIST: { title: string; hint: string }[] = [
  {
    title: "Download GSTR-2B for the previous month",
    hint: "Open the GST portal → Returns Dashboard → GSTR-2B → download JSON / PDF.",
  },
  {
    title: "Match every purchase invoice",
    hint: "Every purchase invoice you booked should also appear in GSTR-2B. Flag any that are missing.",
  },
  {
    title: "Follow up with vendors of missing invoices",
    hint: "Share the invoice number with the supplier and ask them to file/amend GSTR-1 before the deadline.",
  },
  {
    title: "Verify GST credit (ITC) claimable",
    hint: "Only invoices reflected in GSTR-2B are eligible for input tax credit under Rule 36(4).",
  },
  {
    title: "Reconcile debit / credit notes",
    hint: "Check for any credit notes issued by vendors and adjust your ITC accordingly.",
  },
  {
    title: "File GSTR-3B before the 20th",
    hint: "Once verified, file GSTR-3B and pay tax before the monthly due date to avoid interest.",
  },
];

export default function GstPendingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [scope, setScope] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const s = await getMyAdminScope();
        setScope(s);
        setDismissed(await isGstReminderDismissed(s));
      })();
    }, []),
  );

  const onMarkDone = async () => {
    await dismissGstReminder(scope);
    setDismissed(true);
    toast.success("GST reminder marked as done for this month");
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="GST Pending Verification"
        subtitle={`For ${formatMonthYear(currentGstMonth() + "-01")}`}
        fallbackHref="/notifications"
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="document-text" size={22} color={colors.brandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroTitle}>Check GSTR-2B</Text>
            <Text style={styles.heroSub}>
              Please verify all pending purchase invoices and confirm the GST
              credit available for this month.
            </Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>What to do</Text>
        {CHECKLIST.map((it, idx) => (
          <View key={idx} style={styles.item}>
            <View style={styles.itemNum}>
              <Text style={styles.itemNumText}>{idx + 1}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{it.title}</Text>
              <Text style={styles.itemHint}>{it.hint}</Text>
            </View>
          </View>
        ))}

        <Pressable
          testID="gst-open-portal"
          onPress={() =>
            import("react-native").then(({ Linking }) =>
              Linking.openURL("https://www.gst.gov.in/").catch(() => {}),
            )
          }
          style={({ pressed }) => [
            styles.portalRow,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons name="open-outline" size={16} color={colors.brandPrimary} />
          <Text style={styles.portalText}>Open the GST Portal</Text>
        </Pressable>

        <View style={{ height: spacing.md }} />

        {dismissed ? (
          <View style={styles.doneCard}>
            <Ionicons name="checkmark-done-circle" size={22} color={colors.success} />
            <Text style={styles.doneText}>
              You{"'"}ve marked this month{"'"}s GST verification as done. See you on the
              14th next month!
            </Text>
          </View>
        ) : (
          <Button
            testID="gst-mark-done"
            label="Mark as Done for this month"
            onPress={onMarkDone}
            fullWidth
          />
        )}

        <View style={{ height: spacing.sm }} />
        <Button
          testID="gst-back"
          label="Back to Notifications"
          variant="secondary"
          onPress={() => router.back()}
          fullWidth
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    flexDirection: "row",
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    alignItems: "flex-start",
  },
  heroIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  heroTitle: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  heroSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 4,
    lineHeight: 18,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: spacing.sm,
  },
  item: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
    alignItems: "flex-start",
  },
  itemNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  itemNumText: { color: "#FFFFFF", fontWeight: "800", fontSize: 12 },
  itemTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  itemHint: { fontSize: 12, color: colors.muted, marginTop: 4, lineHeight: 18 },
  portalRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    marginTop: spacing.xs,
    justifyContent: "center",
  },
  portalText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  doneCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: "#DCFCE7",
    borderWidth: 1,
    borderColor: "#86EFAC",
  },
  doneText: { flex: 1, color: "#166534", fontWeight: "700", fontSize: 13 },
});
