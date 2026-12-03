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

/** Select Customer sheet — same row style as the Customers tab (avatar,
 *  name, phone, GST / Non-GST tag). Existing customers only. */
export function CustomerPickerSheet({
  visible,
  customers,
  selectedId,
  onClose,
  onSelect,
  onAddNew,
}: {
  visible: boolean;
  customers: Customer[];
  selectedId?: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  /** Footer "+ Add New Customer" (below the list). */
  onAddNew?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const [q, setQ] = useState("");
  useEffect(() => {
    if (visible) setQ("");
  }, [visible]);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    return customers
      .filter((c) => !t || (c.name || "").toLowerCase().includes(t) || (c.phone || "").includes(t))
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  }, [customers, q]);

  return (
    <Modal statusBarTranslucent navigationBarTranslucent visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} testID="cust-sheet-backdrop" />
      <KeyboardAvoidingView behavior="padding" style={s.kav} pointerEvents="box-none">
        <Animated.View
          entering={SlideInDown.duration(250)}
          exiting={SlideOutDown.duration(200)}
          testID="quote-cust-modal"
          style={[s.sheet, { paddingBottom: insets.bottom + spacing.sm, maxHeight: winH * 0.75 }]}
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
          {onAddNew ? (
            <Pressable
              testID="quote-cust-add-new"
              onPress={onAddNew}
              style={({ pressed }) => [s.addRow, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.brand} />
              <Text style={s.addText}>Add New Customer</Text>
            </Pressable>
          ) : null}
          <FlatList
            style={{ flexGrow: 0, marginTop: spacing.xs }}
            data={rows}
            keyExtractor={(c) => c.id}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={
              <Text style={s.empty} testID="cust-sheet-empty">
                {customers.length === 0 ? (onAddNew ? "No customers yet. Tap Add New Customer above." : "No customers yet. Add one from the Customers tab.") : "No matching customers."}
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
                  style={({ pressed }) => [s.row, sel && s.rowOn, pressed && { backgroundColor: colors.surfaceSecondary }]}
                >
                  <View style={[s.avatar, { backgroundColor: av.bg }]}>
                    <Text style={[s.avatarText, { color: av.fg }]}>{(c.name || "?").charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.name} numberOfLines={1}>{c.name}</Text>
                    <View style={s.metaRow}>
                      <Text style={s.meta} numberOfLines={1}>{c.phone || ""}</Text>
                      {/* Exception-only tag: GST shows, Non-GST is the default. */}
                      {gst ? (
                        <View style={s.tag}>
                          <Text style={s.tagText}>GST</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  {sel ? <Ionicons testID={`cust-sheet-selected-${c.id}`} name="checkmark" size={20} color={colors.brand} /> : null}
                </Pressable>
              );
            }}
          />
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
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 8, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  rowOn: { backgroundColor: colors.brandTertiary, borderRadius: radius.md, borderBottomColor: "transparent" },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.sm, marginTop: spacing.xs, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 17, fontWeight: "800" },
  name: { fontSize: 16, fontWeight: "700", color: colors.onSurface, letterSpacing: -0.2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  meta: { fontSize: 13, color: colors.muted, flexShrink: 1 },
  tag: { backgroundColor: colors.brandSecondary, borderRadius: radius.sm, paddingHorizontal: 6, paddingVertical: 1 },
  tagText: { fontSize: 11, fontWeight: "800", color: colors.onBrandSecondary, letterSpacing: 0.4 },
  empty: { textAlign: "center", color: colors.muted, fontSize: 13, paddingVertical: spacing.xl },
  addText: { fontSize: 15, fontWeight: "700", color: colors.brand },
});
