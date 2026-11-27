import React, { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, { SlideInDown, SlideOutDown } from "react-native-reanimated";
import * as Haptics from "expo-haptics";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import { pickAvatarColor } from "./CustomerCard";
import { setAttendance } from "./store";
import { useToast } from "./Toast";
import type { AttendanceStatus } from "./types";

export const todayAttKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const OPTS: { key: AttendanceStatus; short: string; color: string; bg: string }[] = [
  { key: "present", short: "P", color: colors.success, bg: colors.successBg },
  { key: "half", short: "H", color: colors.warningStrong, bg: colors.warningBg },
  { key: "absent", short: "A", color: colors.error, bg: colors.errorBg },
];

/**
 * The ONE "mark today's attendance" flow (Drivers card button, "Not marked"
 * pill, Driver Details). Tap P / H / A → saved instantly. With one driver
 * it is the single-driver version; past dates live on the calendar page.
 */
export function TodayAttendanceSheet({
  visible,
  onClose,
  drivers,
  statusById,
  onChanged,
  onHistory,
}: {
  visible: boolean;
  onClose: () => void;
  drivers: { id: string; name: string }[];
  statusById: Record<string, AttendanceStatus | undefined>;
  onChanged: () => void;
  onHistory: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [local, setLocal] = useState(statusById);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    if (visible) setLocal(statusById);
  }, [visible, statusById]);

  const date = todayAttKey();
  const dayLabel = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
  const single = drivers.length === 1;
  // "Mark all Present" only fills drivers not marked yet — never undoes a Half / Absent.
  const unmarked = drivers.filter((d) => !local[d.id]);

  const mark = async (ids: string[], st: AttendanceStatus) => {
    if (busy || !ids.length) return;
    Haptics.selectionAsync().catch(() => {});
    const prev = local;
    setLocal((m) => ({ ...m, ...Object.fromEntries(ids.map((i) => [i, st])) }));
    setBusy(true);
    try {
      for (const id of ids) await setAttendance(id, date, st);
      onChanged();
      if (single) setTimeout(onClose, 250);
    } catch (e: any) {
      setLocal(prev);
      toast.error(e?.message || "Could not mark attendance.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} testID="att-sheet-backdrop" />
      <Animated.View
        entering={SlideInDown.duration(250)}
        exiting={SlideOutDown.duration(200)}
        testID="att-sheet"
        style={[s.sheet, { paddingBottom: insets.bottom + spacing.md }]}
      >
        <View style={s.grabber} />
        <View style={s.head}>
          <Text style={s.title} numberOfLines={1}>
            {single ? `${drivers[0].name} · ${dayLabel}` : `Today · ${dayLabel}`}
          </Text>
          {!single && drivers.length > 1 ? (
            <Pressable
              testID="att-sheet-all-present"
              disabled={busy || unmarked.length === 0}
              onPress={() => mark(unmarked.map((d) => d.id), "present")}
              style={({ pressed }) => [s.allBtn, unmarked.length === 0 && { opacity: 0.5 }, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="checkmark-done" size={15} color={colors.success} />
              <Text style={s.allText}>{unmarked.length === 0 ? "All marked" : "Mark all Present"}</Text>
            </Pressable>
          ) : null}
        </View>
        <ScrollView style={{ maxHeight: Math.max(200, winH * 0.55) }} bounces={false}>
          {drivers.map((d, i) => {
            const av = pickAvatarColor(d.name || "?");
            const cur = local[d.id];
            return (
              <View key={d.id} style={[s.row, i > 0 && s.rowDivider]} testID={`att-sheet-row-${d.id}`}>
                {single ? null : (
                  <>
                    <View style={[s.avatar, { backgroundColor: av.bg }]}>
                      <Text style={[s.avatarText, { color: av.fg }]}>{(d.name || "?").charAt(0).toUpperCase()}</Text>
                    </View>
                    <Text style={s.name} numberOfLines={1}>
                      {d.name}
                    </Text>
                  </>
                )}
                <View style={[s.opts, single && { flex: 1 }]}>
                  {OPTS.map((o) => {
                    const on = cur === o.key;
                    return (
                      <Pressable
                        key={o.key}
                        testID={`att-sheet-${o.key}-${d.id}`}
                        disabled={busy}
                        hitSlop={4}
                        onPress={() => !on && mark([d.id], o.key)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: on }}
                        accessibilityLabel={`${d.name} ${o.key}`}
                        style={({ pressed }) => [
                          s.opt,
                          single && s.optWide,
                          on ? { backgroundColor: o.color, borderColor: o.color } : { backgroundColor: colors.surface, borderColor: colors.border },
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Text style={[s.optText, { color: on ? colors.onBrand : colors.onSurfaceSecondary }, !on && { fontWeight: "600" }]}>
                          {single ? (o.key === "present" ? "Present" : o.key === "half" ? "Half day" : "Absent") : o.short}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })}
        </ScrollView>
        <Pressable
          testID="att-sheet-history"
          onPress={() => {
            onClose();
            setTimeout(onHistory, 60);
          }}
          style={({ pressed }) => [s.history, pressed && { opacity: 0.8 }]}
        >
          <Ionicons name="calendar-outline" size={16} color={colors.brand} />
          <Text style={s.historyText}>View attendance history</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.brand} />
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.md },
  head: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginBottom: spacing.sm },
  title: { flex: 1, fontSize: 17, fontWeight: "800", color: colors.onSurface },
  allBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 44, paddingHorizontal: 4 },
  allText: { fontSize: 13, fontWeight: "700", color: colors.success },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, paddingVertical: 12 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  avatar: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 14, fontWeight: "800" },
  name: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  opts: { flexDirection: "row", gap: 6 },
  opt: { width: 38, height: 38, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  optWide: { flex: 1, width: undefined, height: 44 },
  optText: { fontSize: 14, fontWeight: "800" },
  history: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, minHeight: 48, marginTop: spacing.sm },
  historyText: { fontSize: 14, fontWeight: "700", color: colors.brand },
});
