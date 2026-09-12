import React, { useMemo, useState } from "react";
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, spacing } from "./theme";

export type PickerOption = {
  id: string;
  label: string;
  hint?: string;
};

export function PickerModal({
  visible,
  onClose,
  title,
  options,
  onSelect,
  emptyText,
  onAddNew,
  testID,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  options: PickerOption[];
  onSelect: (id: string) => void;
  emptyText?: string;
  onAddNew?: () => void;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  const [q, setQ] = useState("");
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return options;
    return options.filter((o) => o.label.toLowerCase().includes(s));
  }, [q, options]);

  return (
    <Modal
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
          <Pressable onPress={onClose} testID="picker-close">
            <Text style={styles.close}>✕</Text>
          </Pressable>
        </View>
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search"
          placeholderTextColor={colors.muted}
          style={styles.search}
          testID="picker-search"
        />
        <FlatList
          data={filtered}
          keyExtractor={(i) => i.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingBottom: spacing.xl }}
          ListEmptyComponent={
            <View style={{ padding: spacing.lg, alignItems: "center" }}>
              <Text style={{ color: colors.muted }}>
                {emptyText || "Nothing here yet"}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`picker-option-${item.id}`}
              accessible
              accessibilityRole="button"
              accessibilityLabel={item.label}
              onPress={() => {
                onSelect(item.id);
                onClose();
              }}
              style={({ pressed }) => [styles.item, pressed && { opacity: 0.85 }]}
            >
              <Text testID={`picker-option-label-${item.id}`} style={[styles.itemLabel, { pointerEvents: "none" }]}>
                {item.label}
              </Text>
              {item.hint ? (
                <Text style={[styles.itemHint, { pointerEvents: "none" }]}>{item.hint}</Text>
              ) : null}
            </Pressable>
          )}
        />
        {onAddNew ? (
          <Pressable
            testID="picker-add-new"
            onPress={() => {
              onClose();
              onAddNew();
            }}
            style={styles.addNew}
          >
            <Text style={styles.addNewText}>+ Add New</Text>
          </Pressable>
        ) : null}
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
    maxHeight: "85%",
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
    marginBottom: spacing.md,
  },
  title: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  close: { fontSize: 18, color: colors.muted, paddingHorizontal: 6 },
  search: {
    backgroundColor: colors.surfaceSecondary,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 14,
    marginBottom: spacing.md,
    color: colors.onSurface,
  },
  item: {
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    marginBottom: spacing.xs + 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemLabel: { fontSize: 15, fontWeight: "600", color: colors.onSurface },
  itemHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  addNew: {
    marginTop: spacing.sm,
    paddingVertical: 14,
    alignItems: "center",
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  addNewText: { color: colors.onBrandTertiary, fontWeight: "800" },
});
