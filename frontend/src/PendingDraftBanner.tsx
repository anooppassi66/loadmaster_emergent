import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { router } from "expo-router";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { formatDate, formatDcNo } from "./store";
import { colors, radius, spacing } from "./theme";
import type { Trip } from "./types";

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft · awaiting approval",
  new: "Assigned · not started",
  loading: "Driver on trip",
};

/** Inline heads-up on Add Trip: the picked customer already has pending
 *  Draft / Drop entries. Non-blocking — the user just keeps filling the form. */
export function PendingDraftBanner({ customerName: rawName, trips }: { customerName: string; trips: Trip[] }) {
  const [open, setOpen] = useState(false);
  // ✕ hides the hint for this exact set of pending trips only.
  const key = trips.map((t) => t.id).join(",");
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  if (!trips.length || dismissedKey === key) return null;
  const customerName = rawName.trim();
  const latest = trips[0];
  const n = trips.length;
  return (
    <>
      <View style={s.banner} testID="pending-draft-banner">
        <Ionicons name="alert-circle" size={16} color={colors.warningStrong} />
        <Text style={s.title} numberOfLines={1}>
          {n} pending {n === 1 ? "trip" : "trips"}
          {n === 1 && latest.dcNo ? ` (DC ${formatDcNo(latest.dcNo)})` : ""}
        </Text>
        <Pressable
          testID="pending-draft-view"
          onPress={() => setOpen(true)}
          hitSlop={8}
          style={({ pressed }) => [s.btn, pressed && { opacity: 0.6 }]}
          accessibilityRole="button"
        >
          <Text style={s.btnText}>View</Text>
        </Pressable>
        <Pressable
          testID="pending-draft-dismiss"
          onPress={() => setDismissedKey(key)}
          hitSlop={10}
          style={s.dismiss}
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
        >
          <Ionicons name="close" size={16} color={colors.warningStrong} />
        </Pressable>
      </View>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={s.backdrop} onPress={() => setOpen(false)} />
        <View style={s.sheet} testID="pending-draft-sheet">
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle} numberOfLines={2}>Pending for {customerName}</Text>
            <Pressable testID="pending-draft-close" onPress={() => setOpen(false)} hitSlop={10} style={s.close}>
              <Ionicons name="close" size={20} color={colors.onSurface} />
            </Pressable>
          </View>
          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ paddingBottom: spacing.sm }}>
            {trips.map((t) => (
              <Pressable
                key={t.id}
                testID={`pending-draft-item-${t.id}`}
                onPress={() => {
                  setOpen(false);
                  router.push(`/add-trip?editId=${t.id}` as any);
                }}
                style={({ pressed }) => [s.item, pressed && { backgroundColor: colors.surfaceSecondary }]}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.itemTitle} numberOfLines={1}>
                    {t.dcNo ? `DC ${formatDcNo(t.dcNo)}` : "No DC yet"} · {formatDate(t.date)}
                  </Text>
                  <Text style={s.itemSub} numberOfLines={1}>
                    {[t.vehicleNumber, t.materialName, STATUS_LABEL[t.status || ""] || t.status]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={colors.muted} />
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            testID="pending-draft-continue"
            onPress={() => setOpen(false)}
            style={({ pressed }) => [s.continueBtn, pressed && { opacity: 0.85 }]}
          >
            <Text style={s.continueText}>Continue to Create Trip</Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.warningBg,
    borderColor: colors.warning,
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: 40,
    paddingVertical: 4,
    paddingLeft: spacing.md,
    paddingRight: 4,
    marginTop: -spacing.xs,
    marginBottom: spacing.md,
  },
  title: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "700", color: colors.warningStrong },
  btn: {
    minHeight: 32,
    paddingHorizontal: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  dismiss: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  btnText: { fontSize: 13, fontWeight: "800", color: colors.warningStrong, textDecorationLine: "underline" },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", marginBottom: spacing.sm },
  sheetTitle: { flex: 1, fontSize: 17, fontWeight: "800", color: colors.onSurface },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    minHeight: 52,
  },
  itemTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  itemSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  continueBtn: {
    marginTop: spacing.md,
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  continueText: { fontSize: 14, fontWeight: "800", color: "#fff" },
});
