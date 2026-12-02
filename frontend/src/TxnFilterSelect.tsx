import React from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";

export type TxnFilter = "all" | "invoices" | "bos" | "drafts" | "purchases" | "payments" | "trips" | "void";

const OPTS: Record<TxnFilter, { label: string; icon: string }> = {
  all: { label: "All", icon: "layers-outline" },
  invoices: { label: "Invoices", icon: "document-text-outline" },
  bos: { label: "Bill of Supply (BOS)", icon: "cube-outline" },
  drafts: { label: "Drafts", icon: "create-outline" },
  purchases: { label: "Purchases", icon: "cart-outline" },
  payments: { label: "Payments", icon: "cash-outline" },
  trips: { label: "Trips", icon: "bus-outline" },
  void: { label: "Void", icon: "close-circle-outline" },
};

/** Options shown depend on the customer's GST status: GST customers get
 *  Invoices + BOS + Void, non-GST customers get BOS. */
export function txnFilterOptions(isGst: boolean): TxnFilter[] {
  return isGst
    ? ["all", "invoices", "bos", "drafts", "payments", "trips", "void"]
    : ["all", "bos", "drafts", "payments", "trips"];
}

/** The closed select box (sits beside "View Statements"). */
export function TxnFilterButton<K extends TxnFilter>({
  value,
  open,
  onToggle,
}: {
  value: K;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Pressable
      testID="ledger-txn-filter"
      onPress={onToggle}
      style={[styles.box, open && styles.boxOpen]}
    >
      <Text style={styles.boxText} numberOfLines={1}>
        {OPTS[value].label}
      </Text>
      <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.brand} />
    </Pressable>
  );
}

/** The option list, rendered in-flow right under the button row. */
export function TxnFilterMenu<K extends TxnFilter>({
  options,
  value,
  onSelect,
}: {
  options: K[];
  value: K;
  onSelect: (v: K) => void;
}) {
  return (
    <View style={styles.menu} testID="ledger-txn-filter-menu">
      {options.map((k) => {
        const active = k === value;
        return (
          <Pressable
            key={k}
            testID={`ledger-txn-filter-${k}`}
            onPress={() => onSelect(k)}
            style={({ pressed }) => [styles.item, active && styles.itemActive, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name={OPTS[k].icon as any} size={18} color={colors.brand} />
            <Text style={[styles.itemText, active && { color: colors.brand }]}>{OPTS[k].label}</Text>
            {active ? <Ionicons name="checkmark" size={18} color={colors.brand} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flex: 1,
    flexBasis: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  boxOpen: { borderColor: colors.brand },
  boxText: { flex: 1, color: colors.brand, fontWeight: "800", fontSize: 12.5 },
  menu: {
    marginTop: spacing.sm,
    padding: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.sm,
  },
  itemActive: { backgroundColor: colors.brandTertiary },
  itemText: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface },
});
