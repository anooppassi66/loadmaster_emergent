import { SearchBar } from "./SearchBar";
import { useLoadingPopup } from "./globalLoading";
import React, { useEffect, useMemo, useState } from "react";
import {
  FlatList,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { colors, radius, spacing } from "./theme";
import Ionicons from "@react-native-vector-icons/ionicons";

export type PickerOption = {
  id: string;
  label: string;
  hint?: string;
  /** Muted second line under the label (phone, vehicle type, A/c …). */
  subtitle?: string;
  /** Small GST / NON-GST tag shown right after the label. */
  badge?: "GST" | "NON-GST";
};

export type PickerHeaderAction = {
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  onPress: () => void | Promise<void>;
  loading?: boolean;
  testID?: string;
};

export function PickerModal({
  visible,
  onClose,
  title,
  options,
  onSelect,
  emptyText,
  onAddNew,
  onCreateFromQuery,
  onRemoveOption,
  headerAction,
  testID,
  selectedId,
  addNewLabel,
  addNewTestID,
}: {
  /** Bottom outline action (e.g. "Add New Material") below the list. */
  addNewLabel?: string;
  addNewTestID?: string;
  visible: boolean;
  onClose: () => void;
  title: string;
  options: PickerOption[];
  onSelect: (id: string) => void;
  emptyText?: string;
  onAddNew?: () => void;
  /** When provided and the search text doesn't exactly match any option,
   *  the list shows a "+ Add "<text>"" row that calls this with the typed
   *  text (quick-create, e.g. a new vehicle number typed inline). */
  onCreateFromQuery?: (text: string) => void | Promise<void>;
  /** When provided, each option row shows a small ✕ that calls this
   *  with the option's id — used for "remove from recent" lists like
   *  saved site locations. Rows whose id starts with "__" (action
   *  placeholders) never show the remove affordance. */
  onRemoveOption?: (id: string) => void;
  headerAction?: PickerHeaderAction;
  testID?: string;
  /** Option id to mark with a ✓ (the current choice). */
  selectedId?: string | null;
}) {
  const insets = useSafeAreaInsets();
  useLoadingPopup(headerAction?.loading, "Getting location...");
  const [q, setQ] = useState("");
  // Fresh search every time the picker opens.
  useEffect(() => {
    if (visible) setQ("");
  }, [visible]);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter(
      (o) => o.label.toLowerCase().includes(s) || (o.subtitle || "").toLowerCase().includes(s),
    );
  }, [q, options]);
  const createText = q.trim();
  // Quick-create row (client request, Oct 2026): when the typed search
  // text doesn't exactly match any option, offer "+ Add "<text>"" at the
  // top of the list — used by Add Trip to save a new vehicle inline.
  const showCreate =
    !!onCreateFromQuery &&
    createText.length > 0 &&
    !options.some(
      (o) => o.label.trim().toLowerCase() === createText.toLowerCase(),
    );
  const rows: PickerOption[] = showCreate
    ? [{ id: "__create__", label: `+ Add "${createText}"` }, ...filtered]
    : filtered;

  return (
    <Modal
      avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View
        style={[
          styles.sheet,
          {
            paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm),
          },
        ]}
        testID={testID}
      >
        <View style={styles.grabber} />
        <View style={styles.headerRow}>
          <Text style={styles.title}>{title}</Text>
          <Pressable onPress={onClose} testID="picker-close" hitSlop={8} style={styles.closeBtn} accessibilityLabel="Close">
            <Ionicons name="close" size={20} color={colors.onSurfaceSecondary} />
          </Pressable>
        </View>
        {/* Search only for long lists — short lists (drivers, vehicles)
            stay compact like the Give Advance sheet. */}
        {/* Search: entity lists (anything you can add to) always; other
            lists once they grow past 7 options. */}
        {options.length > 7 || q || onAddNew || onCreateFromQuery ? (
          <SearchBar
            value={q}
            onChangeText={setQ}
            placeholder="Search"
            style={styles.search}
            testID="picker-search"
          />
        ) : null}
        {headerAction ? (
          <Pressable
            testID={headerAction.testID || "picker-header-action"}
            onPress={async () => {
              await headerAction.onPress();
            }}
            disabled={headerAction.loading}
            style={({ pressed }) => [
              styles.headerAction,
              pressed && { opacity: 0.85 },
              headerAction.loading && { opacity: 0.6 },
            ]}
          >
            {headerAction.icon ? (
              <View style={styles.headerActionIcon}>{headerAction.icon}</View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.headerActionLabel}>
                {headerAction.label}
              </Text>
              {headerAction.hint ? (
                <Text style={styles.headerActionHint}>{headerAction.hint}</Text>
              ) : null}
            </View>
          </Pressable>
        ) : null}
        {onAddNew ? (
          <Pressable
            testID={addNewLabel ? addNewTestID || "picker-add-new" : "picker-add-new"}
            onPress={() => {
              onClose();
              onAddNew();
            }}
            style={({ pressed }) => [styles.addRow, pressed && { opacity: 0.6 }]}
            accessibilityRole="button"
          >
            <Ionicons name="add-circle-outline" size={20} color={colors.brand} />
            <Text style={styles.addRowText}>
              {addNewLabel || `Add New ${title.replace(/^(Select|Pick|Choose)\s+/i, "")}`}
            </Text>
          </Pressable>
        ) : null}
        <FlatList
          data={rows}
          keyExtractor={(i) => i.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: spacing.xs }}
          ListEmptyComponent={
            <View style={{ padding: spacing.lg, alignItems: "center" }}>
              <Text style={{ color: colors.muted }}>
                {q ? "No matches" : emptyText || "Nothing here yet"}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={
                item.id === "__create__"
                  ? "picker-create-from-query"
                  : `picker-option-${item.id}`
              }
              accessible
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => {
                if (item.id === "__create__") {
                  const text = createText;
                  onClose();
                  void onCreateFromQuery?.(text);
                  return;
                }
                onSelect(item.id);
                onClose();
              }}
              style={({ pressed }) => [
                item.id === "__create__" ? styles.createItem : styles.item,
                item.id !== "__create__" && selectedId != null && item.id === selectedId && styles.itemOn,
                pressed && { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              <View style={{ flex: 1, minWidth: 0, pointerEvents: "none" }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
                <Text
                  testID={`picker-option-label-${item.id}`}
                  style={[
                    item.id === "__create__"
                      ? styles.createItemLabel
                      : styles.itemLabel,
                    { flexShrink: 1 },
                  ]}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                {/* Exception-only tag: GST shows, Non-GST is the default. */}
                {item.badge === "GST" ? (
                  <View
                    testID={`picker-badge-${item.id}`}
                    style={[styles.badge, item.badge === "GST" ? styles.badgeGst : styles.badgeNon]}
                  >
                    <Text style={[styles.badgeText, { color: item.badge === "GST" ? colors.brand : colors.onSurfaceSecondary }]}>
                      {item.badge}
                    </Text>
                  </View>
                ) : null}
                {item.hint ? (
                  <Text style={styles.itemHint} numberOfLines={1}>{item.hint}</Text>
                ) : null}
              </View>
              {item.subtitle ? (
                <Text style={styles.itemSub} numberOfLines={1}>{item.subtitle}</Text>
              ) : null}
              </View>
              {selectedId != null && item.id === selectedId ? (
                <Ionicons
                  testID={`picker-selected-${item.id}`}
                  name="checkmark"
                  size={20}
                  color={colors.brand}
                  style={styles.itemTick}
                />
              ) : null}
              {onRemoveOption && !item.id.startsWith("__") ? (
                <Pressable
                  testID={`picker-remove-${item.id}`}
                  onPress={(e) => {
                    e.stopPropagation?.();
                    onRemoveOption(item.id);
                  }}
                  hitSlop={10}
                  style={styles.itemRemove}
                >
                  <Ionicons name="close" size={14} color={colors.error} />
                </Pressable>
              ) : null}
            </Pressable>
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
  },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "75%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 44,
    marginBottom: spacing.sm,
  },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  search: { marginBottom: spacing.md },
  headerAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#86EFAC",
    marginBottom: spacing.sm + 2,
  },
  headerActionIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  headerActionLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.success,
    letterSpacing: 0.2,
  },
  headerActionHint: {
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    marginTop: 2,
  },
  // Clean list rows (Dec 2026 select standard): 56px, hairline dividers.
  item: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 56,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  itemOn: { backgroundColor: colors.brandTertiary, borderRadius: radius.md, borderBottomColor: "transparent" },
  itemSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  addRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 48, paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  addRowText: { fontSize: 15, fontWeight: "700", color: colors.brand },
  itemLabel: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  badge: { borderRadius: 4, paddingHorizontal: 6, paddingVertical: 2, flexShrink: 0 },
  badgeGst: { backgroundColor: colors.brandTertiary },
  badgeNon: { backgroundColor: colors.surfaceTertiary },
  badgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4 },
  itemHint: { marginLeft: "auto", flexShrink: 0, fontSize: 12.5, color: colors.muted },
  itemTick: { marginLeft: spacing.sm },
  itemRemove: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
    marginLeft: spacing.sm,
  },
  // Quick-create row shown at the top of the list when the search text
  // matches nothing (see onCreateFromQuery) — same accent treatment as
  // the "+ Add New" footer button.
  createItem: {
    minHeight: 48,
    justifyContent: "center",
    paddingHorizontal: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.divider,
  },
  createItemLabel: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.brand,
  },
});
