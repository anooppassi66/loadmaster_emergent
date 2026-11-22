import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { getSupplierLedger, listSuppliers } from "./store";
import type { Customer } from "./types";
import { colors, monoFont, radius, spacing } from "./theme";
import { useSafeAreaInsets } from "./safeArea";
import { useSyncedLoader } from "./sync";
import { EmptyScene } from "./HomeToday";

type Row = { s: Customer; toPay: number };
const rs = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;

/** Khata Book → Suppliers: who we have to pay (mirror of the Customers list). */
export function SupplierList() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    const sups = await listSuppliers();
    const withBal = await Promise.all(
      sups.map(async (s) => ({ s, toPay: (await getSupplierLedger(s.id)).toPay })),
    );
    setRows(withBal.sort((a, b) => b.toPay - a.toPay));
    setLoaded(true);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? rows.filter((r) => r.s.name.toLowerCase().includes(t) || (r.s.phone || "").includes(t)) : rows;
  }, [rows, q]);
  const total = rows.reduce((s, r) => s + Math.max(0, r.toPay), 0);

  return (
    <FlatList
      data={shown}
      keyExtractor={(r) => r.s.id}
      contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 140 }}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />
      }
      ListHeaderComponent={
        <View>
          <View style={styles.summary} testID="suppliers-summary">
            <Text style={styles.sumLbl}>{"You'll Pay"}</Text>
            <Text style={styles.sumAmt} testID="suppliers-total-to-pay">{rs(total)}</Text>
            <Text style={styles.sumSub}>{rows.length} {rows.length === 1 ? "supplier" : "suppliers"}</Text>
          </View>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={colors.muted} />
            <TextInput
              testID="suppliers-search"
              value={q}
              onChangeText={setQ}
              placeholder="Search suppliers"
              placeholderTextColor={colors.muted}
              style={styles.searchInput}
            />
          </View>
        </View>
      }
      ListEmptyComponent={
        loaded ? (
          <EmptyScene
            title={q ? "No matching suppliers" : "No suppliers yet"}
            hint={q ? "Try another name or phone" : "Add the quarries / plants you buy material from"}
          />
        ) : null
      }
      renderItem={({ item }) => (
        <Pressable
          testID={`supplier-row-${item.s.id}`}
          onPress={() => router.push(`/supplier/${item.s.id}`)}
          style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
        >
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{(item.s.name || "?").charAt(0).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.name} numberOfLines={1}>{item.s.name}</Text>
            <Text style={styles.meta} numberOfLines={1}>{item.s.phone || "No phone"}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[styles.amt, item.toPay <= 0 && { color: colors.success }]}>{rs(item.toPay)}</Text>
            <Text style={styles.amtLbl}>{item.toPay > 0 ? "To pay" : item.toPay < 0 ? "Advance" : "Settled"}</Text>
          </View>
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  summary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderLeftWidth: 4,
    borderLeftColor: colors.warningStrong,
    borderRadius: 16,
    padding: spacing.lg,
  },
  sumLbl: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  sumAmt: { fontFamily: monoFont, fontSize: 24, fontWeight: "800", color: colors.onSurface, marginTop: 4 },
  sumSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    height: 48,
    paddingHorizontal: 14,
    marginTop: spacing.md,
    marginBottom: spacing.md,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, color: colors.onSurface },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.warningBg, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 16, fontWeight: "800", color: colors.warningStrong },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  amt: { fontFamily: monoFont, fontSize: 15, fontWeight: "800", color: colors.error },
  amtLbl: { fontSize: 11, color: colors.muted, marginTop: 2 },
});
