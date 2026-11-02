import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { useToast } from "./Toast";
import { Modal } from "./AppModal";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import { apiGetMeSilent, apiSetPinnedTenants } from "./api";
import { pickAvatarColor } from "./CustomerCard";
import type { User } from "./types";
import { colors, radius, spacing } from "./theme";

const CACHE_KEY = "gsm:pinned_tenants";

type Props = {
  visible: boolean;
  onClose: () => void;
  admins: User[];
  /** "__all__" | "__sa_dashboard__" | admin id */
  selectedId: string;
  onSelect: (id: string) => void;
  initialPinned?: string[] | null;
};

function fmtPhone(p?: string) {
  const d = (p || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `+91 ${d.slice(0, 5)} ${d.slice(5)}` : p || "";
}

export function TenantSwitchSheet({ visible, onClose, admins, selectedId, onSelect, initialPinned }: Props) {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [pinned, setPinned] = useState<string[]>(initialPinned || []);

  // Cached copy first (offline), then the account copy from the server.
  useEffect(() => {
    if (!visible) return;
    setQ("");
    let alive = true;
    AsyncStorage.getItem(CACHE_KEY).then((v) => {
      if (alive && v) setPinned(JSON.parse(v));
    }).catch(() => {});
    apiGetMeSilent()
      .then((me) => {
        if (!alive || !Array.isArray(me?.pinnedTenantIds)) return;
        setPinned(me.pinnedTenantIds);
        void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(me.pinnedTenantIds));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visible]);

  const saveSeq = useRef(0);
  const togglePin = (id: string) => {
    const next = pinned.includes(id) ? pinned.filter((x) => x !== id) : [...pinned, id];
    setPinned(next);
    void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(next));
    // Only the latest tap's list wins; a failed save rolls back + warns.
    const seq = ++saveSeq.current;
    const prev = pinned;
    apiSetPinnedTenants(next).catch(() => {
      if (seq !== saveSeq.current) return;
      setPinned(prev);
      void AsyncStorage.setItem(CACHE_KEY, JSON.stringify(prev));
      toast.show("Couldn't save pin. Check internet and try again.", "error");
    });
  };

  const { pinnedList, others } = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "").replace(/^(91|0)(?=\d{10})/, "");
    const match = (a: User) =>
      !t ||
      (a.name || "").toLowerCase().includes(t) ||
      (a.businessName || "").toLowerCase().includes(t) ||
      (digits.length > 0 && (a.phone || "").replace(/\D/g, "").includes(digits));
    const list = admins.filter(match);
    const byName = (a: User, b: User) => (a.name || "").localeCompare(b.name || "");
    return {
      pinnedList: pinned
        .map((id) => list.find((a) => a.id === id))
        .filter(Boolean) as User[],
      others: list.filter((a) => !pinned.includes(a.id)).sort(byName),
    };
  }, [admins, pinned, q]);

  const choose = (id: string) => {
    onSelect(id);
    onClose();
  };

  const specialRow = (id: string, icon: string, label: string, hint?: string) => {
    const on = selectedId === id;
    return (
      <Pressable
        key={id}
        testID={`tenant-option-${id}`}
        onPress={() => choose(id)}
        style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && { opacity: 0.85 }]}
      >
        <View style={styles.iconBox}>
          <Ionicons name={icon as any} size={18} color={colors.brandPrimary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{label}</Text>
          {hint ? <Text style={styles.sub} numberOfLines={1}>{hint}</Text> : null}
        </View>
        {on ? <Ionicons testID={`tenant-selected-${id}`} name="checkmark-circle" size={22} color={colors.brandPrimary} /> : null}
      </Pressable>
    );
  };

  const tenantRow = (a: User) => {
    const on = selectedId === a.id;
    const isPinned = pinned.includes(a.id);
    const av = pickAvatarColor(a.name);
    return (
      <Pressable
        key={a.id}
        testID={`tenant-option-${a.id}`}
        onPress={() => choose(a.id)}
        style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && { opacity: 0.85 }]}
      >
        <View style={[styles.avatar, { backgroundColor: av.bg }]}>
          <Text style={[styles.avatarText, { color: av.fg }]}>
            {(a.name || "?").charAt(0).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>{a.name}</Text>
          {a.businessName ? (
            <View style={styles.subRow}>
              <Ionicons name="business-outline" size={12} color={colors.muted} />
              <Text style={styles.sub} numberOfLines={1}>{a.businessName}</Text>
            </View>
          ) : null}
          <View style={styles.subRow}>
            <Ionicons name="call-outline" size={12} color={colors.muted} />
            <Text style={styles.sub}>{fmtPhone(a.phone)}</Text>
          </View>
        </View>
        <Pressable
          testID={`tenant-pin-${a.id}`}
          accessibilityLabel={isPinned ? "Unpin tenant" : "Pin tenant"}
          onPress={(e) => {
            e.stopPropagation?.();
            togglePin(a.id);
          }}
          hitSlop={6}
          style={[styles.pinBtn, isPinned && styles.pinBtnOn]}
        >
          <Ionicons
            name={isPinned ? "pin" : "pin-outline"}
            size={18}
            color={isPinned ? colors.brandPrimary : colors.muted}
          />
        </Pressable>
        <View style={styles.tickBox}>
          {on ? <Ionicons testID={`tenant-selected-${a.id}`} name="checkmark-circle" size={22} color={colors.brandPrimary} /> : null}
        </View>
      </Pressable>
    );
  };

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
        testID="tenant-switch-sheet"
        style={[styles.sheet, { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm) }]}
      >
        <View style={styles.grabber} />
        <View style={styles.headerRow}>
          <Text style={styles.title}>Switch Tenant</Text>
          <Pressable onPress={onClose} testID="tenant-switch-close" hitSlop={10}>
            <Ionicons name="close" size={22} color={colors.muted} />
          </Pressable>
        </View>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput
            testID="tenant-search"
            value={q}
            onChangeText={setQ}
            placeholder="Search name, business or mobile"
            placeholderTextColor={colors.muted}
            style={styles.searchInput}
            autoCorrect={false}
          />
          {q ? (
            <Pressable onPress={() => setQ("")} hitSlop={10} testID="tenant-search-clear">
              <Ionicons name="close-circle" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: spacing.xl }}>
          {!q ? (
            <>
              {specialRow("__all__", "globe-outline", "All Tenants (Super Admin view)")}
              {specialRow("__sa_dashboard__", "shield-checkmark-outline", "Super Admin Dashboard", "Approvals, subscriptions, plans & tenants overview")}
            </>
          ) : null}
          {pinnedList.length > 0 ? (
            <>
              <View style={styles.sectionRow}>
                <Ionicons name="pin" size={12} color={colors.brandPrimary} />
                <Text style={[styles.section, { color: colors.brandPrimary }]}>PINNED</Text>
              </View>
              {pinnedList.map(tenantRow)}
            </>
          ) : null}
          <View style={styles.sectionRow}>
            <Text style={styles.section}>
              {pinnedList.length > 0 ? "OTHER TENANTS" : "ALL TENANTS"} ({others.length})
            </Text>
          </View>
          {others.map(tenantRow)}
          {admins.length === 0 ? (
            <Text style={styles.empty}>No Admin users yet. Create one from Manage → Users.</Text>
          ) : pinnedList.length + others.length === 0 ? (
            <Text style={styles.empty}>No tenants match “{q.trim()}”</Text>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: "88%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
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
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    marginBottom: spacing.md,
  },
  searchInput: { flex: 1, fontSize: 16, color: colors.onSurface, paddingVertical: 12 },
  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  section: { fontSize: 12, fontWeight: "800", letterSpacing: 0.5, color: colors.muted },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs + 2,
  },
  rowOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brandSecondary },
  iconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 16, fontWeight: "800" },
  name: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  subRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  sub: { fontSize: 12.5, color: colors.muted, flexShrink: 1 },
  pinBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  pinBtnOn: { backgroundColor: colors.brandSecondary },
  tickBox: { width: 22, alignItems: "center" },
  empty: { color: colors.muted, textAlign: "center", padding: spacing.lg },
});
