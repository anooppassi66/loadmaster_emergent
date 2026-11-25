import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Linking, Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { fmtDayMonYear } from "../src/PickDateField";
import { ScreenHeader } from "../src/ScreenHeader";
import { SearchBar } from "../src/SearchBar";
import { useSafeAreaInsets } from "../src/safeArea";
import { listSites } from "../src/store";
import { useSyncedLoader } from "../src/sync";
import { colors, radius, spacing } from "../src/theme";
import type { Site } from "../src/types";

/** Notes → Sites: saved building sites with builder contact. */
export default function SitesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [sites, setSites] = useState<Site[]>([]);
  const [q, setQ] = useState("");
  const load = useCallback(async () => setSites(await listSites()), []);
  useFocusEffect(useCallback(() => void load(), [load]));
  useSyncedLoader(load);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return sites;
    return sites.filter((s) =>
      [s.name, s.builderName, s.builderPhone, s.location, s.notes].join(" ").toLowerCase().includes(t),
    );
  }, [sites, q]);

  const digits = (p?: string) => (p || "").replace(/\D/g, "").slice(-10);

  return (
    <View style={styles.root} testID="sites-screen">
      <ScreenHeader title="Sites" subtitle="Site & builder details" fallbackHref="/(tabs)" />
      <View style={styles.searchWrap}>
        <SearchBar testID="sites-search" placeholder="Search site, builder or location" value={q} onChangeText={setQ} />
      </View>
      <FlatList
        data={shown}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 96, gap: spacing.sm }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="business-outline" size={36} color={colors.muted} />
            <Text style={styles.emptyTitle}>{q ? "No sites match" : "No sites yet"}</Text>
            {!q ? <Text style={styles.emptySub}>Save a site with its builder contact for future reference</Text> : null}
          </View>
        }
        renderItem={({ item: s }) => (
          <Pressable
            testID={`site-card-${s.id}`}
            onPress={() => router.push(`/site-form?id=${s.id}`)}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.name}>{s.name}</Text>
              {s.builderName || s.builderPhone ? (
                <Text style={styles.sub}>{["Builder: " + (s.builderName || "—"), s.builderPhone].filter(Boolean).join(" · ")}</Text>
              ) : null}
              {s.reminderAt ? (
                (() => {
                  const d = new Date(s.reminderAt);
                  const today = new Date();
                  today.setHours(0, 0, 0, 0);
                  const due = d < today;
                  const when = fmtDayMonYear(d);
                  return (
                    <View style={[styles.remChip, due && styles.remChipDue]} testID={`site-reminder-${s.id}`}>
                      <Ionicons name="alarm-outline" size={12} color={due ? colors.error : colors.brand} />
                      <Text style={[styles.remText, due && { color: colors.error }]} numberOfLines={1}>
                        {[s.reminderNote, when].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                  );
                })()
              ) : null}
              {s.location ? (
                <Text style={styles.meta}>
                  <Ionicons name="location-outline" size={12} color={colors.muted} />
                  {` ${s.location}`}
                </Text>
              ) : null}
            </View>
            <View style={styles.actions}>
              {digits(s.builderPhone) ? (
                <>
                  <Pressable testID={`site-call-${s.id}`} hitSlop={6} style={styles.iconBtn} onPress={() => Linking.openURL(`tel:${digits(s.builderPhone)}`)}>
                    <Ionicons name="call-outline" size={18} color={colors.brand} />
                  </Pressable>
                  <Pressable testID={`site-wa-${s.id}`} hitSlop={6} style={styles.iconBtn} onPress={() => Linking.openURL(`https://wa.me/91${digits(s.builderPhone)}`)}>
                    <Ionicons name="logo-whatsapp" size={18} color={colors.success} />
                  </Pressable>
                </>
              ) : null}
              {s.lat != null && s.lng != null ? (
                <Pressable testID={`site-map-${s.id}`} hitSlop={6} style={styles.iconBtn} onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${s.lat},${s.lng}`)}>
                  <Ionicons name="map-outline" size={18} color={colors.brand} />
                </Pressable>
              ) : null}
            </View>
          </Pressable>
        )}
      />
      <Pressable
        testID="sites-add"
        onPress={() => router.push("/site-form")}
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + spacing.lg }, pressed && { opacity: 0.9 }]}
      >
        <Ionicons name="add" size={20} color={colors.onBrand} />
        <Text style={styles.fabText}>Add Site</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  searchWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  sub: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2 },
  meta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  remChip: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", marginTop: 4, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.brandTertiary, maxWidth: "100%" },
  remChipDue: { backgroundColor: colors.errorBg },
  remText: { fontSize: 11, fontWeight: "700", color: colors.brand, flexShrink: 1 },
  actions: { flexDirection: "row", gap: 6 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  empty: { alignItems: "center", paddingVertical: 48, gap: 6 },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  emptySub: { fontSize: 13, color: colors.muted, textAlign: "center", maxWidth: 260 },
  fab: {
    position: "absolute",
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: colors.brand,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: colors.onBrand, fontWeight: "700", fontSize: 14 },
});
