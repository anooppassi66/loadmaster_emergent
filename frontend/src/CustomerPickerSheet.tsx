import React, { useEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, { SlideInDown, SlideOutDown } from "react-native-reanimated";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import { pickAvatarColor } from "./CustomerCard";
import type { Customer } from "./types";

type Tab = "all" | "gst" | "non_gst";
const TABS: [Tab, string][] = [
  ["all", "All"],
  ["gst", "GST"],
  ["non_gst", "Non-GST"],
];

/** Select Customer sheet — same row style as the Customers tab (avatar,
 *  name, phone, GST / Non-GST tag). Existing customers only. */
export function CustomerPickerSheet({
  visible,
  customers,
  selectedId,
  showTabs,
  onClose,
  onSelect,
  onAddNew,
}: {
  visible: boolean;
  customers: Customer[];
  selectedId?: string | null;
  /** Hide tabs when the list is already GST-only. */
  showTabs: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  /** Footer "+ Add New Customer" (below the list). */
  onAddNew?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  useEffect(() => {
    if (visible) {
      setQ("");
      setTab("all");
    }
  }, [visible]);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return customers
      .filter((c) => {
        const gst = !!(c.gstin || "").trim();
        if (tab === "gst" && !gst) return false;
        if (tab === "non_gst" && gst) return false;
        return !t || (c.name || "").toLowerCase().includes(t) || (c.phone || "").includes(t);
      })
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [customers, q, tab]);

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} testID="cust-sheet-backdrop" />
      <KeyboardAvoidingView behavior="padding" style={s.kav} pointerEvents="box-none">
        <Animated.View
          entering={SlideInDown.duration(250)}
          exiting={SlideOutDown.duration(200)}
          testID="quote-cust-modal"
          style={[s.sheet, { paddingBottom: insets.bottom + spacing.sm, height: winH * 0.78 }]}
        >
          <View style={s.grabber} />
          <View style={s.head}>
            <Text style={s.title}>Select Customer</Text>
            <Pressable testID="cust-sheet-close" onPress={onClose} hitSlop={10} style={s.close} accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={colors.muted} />
            </Pressable>
          </View>
          <View style={s.search}>
            <Ionicons name="search" size={18} color={colors.muted} />
            <TextInput
              testID="cust-sheet-search"
              value={q}
              onChangeText={setQ}
              placeholder="Search customer"
              placeholderTextColor={colors.muted}
              style={s.searchInput}
              autoCorrect={false}
            />
          </View>
          {showTabs ? (
            <View style={s.tabs}>
              {TABS.map(([k, l]) => {
                const on = tab === k;
                return (
                  <Pressable
                    key={k}
                    testID={`cust-sheet-tab-${k}`}
                    onPress={() => setTab(k)}
                    hitSlop={4}
                    style={[s.tab, on && s.tabOn]}
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[s.tabText, on && s.tabTextOn]}>{l}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          <FlatList
            style={{ flex: 1 }}
            data={rows}
            keyExtractor={(c) => c.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={s.empty} testID="cust-sheet-empty">
                {customers.length === 0 ? (onAddNew ? "No customers yet. Tap Add New Customer below." : "No customers yet. Add one from the Customers tab.") : "No matching customers."}
              </Text>
            }
            renderItem={({ item: c }) => {
              const av = pickAvatarColor(c.name || "?");
              const gst = !!(c.gstin || "").trim();
              const sel = c.id === selectedId;
              return (
                <Pressable
                  testID={`cust-sheet-row-${c.id}`}
                  onPress={() => onSelect(c.id)}
                  style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
                >
                  <View style={[s.avatar, { backgroundColor: av.bg }]}>
                    <Text style={[s.avatarText, { color: av.fg }]}>{(c.name || "?").charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.name} numberOfLines={1}>{c.name}</Text>
                    <View style={s.metaRow}>
                      <Text style={s.meta} numberOfLines={1}>{c.phone || "No phone"}</Text>
                      <View style={[s.tag, !gst && s.tagNon]}>
                        <Text style={[s.tagText, !gst && s.tagTextNon]}>{gst ? "GST" : "Non-GST"}</Text>
                      </View>
                    </View>
                  </View>
                  {sel ? <Ionicons name="checkmark-circle" size={22} color={colors.brandPrimary} /> : null}
                </Pressable>
              );
            }}
          />
          {onAddNew ? (
            <View style={s.footer}>
              <Pressable
                testID="quote-cust-add-new"
                onPress={onAddNew}
                style={({ pressed }) => [s.addBtn, pressed && { opacity: 0.85 }]}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={18} color={colors.brand} />
                <Text style={s.addText}>Add New Customer</Text>
              </Pressable>
            </View>
          ) : null}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(15,23,42,0.5)" },
  kav: { flex: 1, justifyContent: "flex-end" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: spacing.sm },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.inputBorder, paddingHorizontal: spacing.md, marginTop: spacing.xs },
  searchInput: { flex: 1, fontSize: 15, color: colors.onSurface, height: 44 },
  tabs: { flexDirection: "row", gap: 6, marginTop: spacing.sm, marginBottom: spacing.xs },
  tab: { height: 34, paddingHorizontal: 14, borderRadius: 17, justifyContent: "center", borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface },
  tabOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  tabText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  tabTextOn: { color: colors.onBrandPrimary },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 17, fontWeight: "800" },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface, letterSpacing: -0.2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  meta: { fontSize: 13, color: colors.muted, flexShrink: 1 },
  tag: { backgroundColor: colors.brandSecondary, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1 },
  tagText: { fontSize: 10, fontWeight: "800", color: colors.onBrandSecondary, letterSpacing: 0.4 },
  tagNon: { backgroundColor: colors.surfaceTertiary },
  tagTextNon: { color: colors.onSurfaceTertiary },
  empty: { textAlign: "center", color: colors.muted, fontSize: 13, paddingVertical: spacing.xl },
  footer: { paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  addBtn: { height: 44, borderRadius: 12, borderWidth: 1, borderColor: colors.brand, backgroundColor: colors.surface, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  addText: { fontSize: 14, fontWeight: "700", color: colors.brand },
});
