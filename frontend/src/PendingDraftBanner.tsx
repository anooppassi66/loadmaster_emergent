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
  if (!trips.length) return null;
  const customerName = rawName.trim();
  const drafts = trips.filter((t) => t.status === "draft").length;
  const latest = trips[0];
  const n = trips.length;
  return (
    <>
      <View style={s.banner} testID="pending-draft-banner">
        <Ionicons name="alert-circle" size={18} color={colors.warningStrong} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title} numberOfLines={2}>
            {customerName} has {n} pending {drafts === n ? (n === 1 ? "draft" : "drafts") : n === 1 ? "entry" : "entries"}
          </Text>
          <Text style={s.sub} numberOfLines={2}>
            Latest: {latest.dcNo ? `DC ${formatDcNo(latest.dcNo)} · ` : ""}
            {formatDate(latest.date)}
          </Text>
        </View>
        <Pressable
          testID="pending-draft-view"
          onPress={() => setOpen(true)}
          hitSlop={6}
          style={({ pressed }) => [s.btn, pressed && { opacity: 0.8 }]}
        >
          <Text style={s.btnText}>View Drafts</Text>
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
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    marginTop: -spacing.xs,
    marginBottom: spacing.md,
  },
  title: { fontSize: 13, fontWeight: "800", color: colors.warningStrong },
  sub: { fontSize: 11.5, color: colors.warningStrong, marginTop: 1 },
  btn: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.warning,
    alignItems: "center",
    justifyContent: "center",
  },
  btnText: { fontSize: 12.5, fontWeight: "800", color: colors.warningStrong },
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.4)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
  },
  sheetHead: { flexDirection: "row", alignItems: "center", marginBottom: spacing.sm },
  sheetTitle: { flex: 1, fontSize: 16, fontWeight: "800", color: colors.onSurface },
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
