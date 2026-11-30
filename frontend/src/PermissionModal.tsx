/**
 * Permission editor modal — shared between the Users screen (Add/Edit User)
 * and the SubscriptionManager activation checklist. Extracted from users.tsx
 * so both screens toggle the same module list (avoids a circular import
 * between the route file and SubscriptionManager).
 */
import React, { useEffect, useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { ADMIN_PERMISSION_MODULES, type UserPermissions } from "./types";
import { Button } from "./ui";

const GROUPS: { title: string; keys: (keyof UserPermissions)[] }[] = [
  { title: "Sales", keys: ["canAccessCustomers", "canAccessTrips", "canAccessPayments", "canAccessQuotesInvoices", "canCreateBill"] },
  { title: "Fleet", keys: ["canAccessDrivers", "canAccessVehicles", "canAccessMaterials", "canAccessExpenses"] },
  { title: "Reports", keys: ["canAccessReports", "canViewDashboardAnalytics"] },
  { title: "Admin", keys: ["canManageSupervisors", "canEditBranding"] },
];
/** Owner-level access — flagged so it is never granted by accident. */
export const SENSITIVE_PERMISSIONS: (keyof UserPermissions)[] = [
  "canManageSupervisors",
  "canEditBranding",
  "canViewDashboardAnalytics",
];

function PermToggle({
  testID,
  label,
  hint,
  value,
  onChange,
  sensitive,
  first,
}: {
  testID?: string;
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  sensitive?: boolean;
  first?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [
        styles.permRow,
        !first && styles.permDivider,
        pressed && { opacity: 0.85 },
      ]}
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <View style={styles.labelRow}>
          <Text style={[styles.permLabel, !value && { color: colors.muted }]}>{label}</Text>
          {sensitive ? <Text style={styles.sensTag}>Sensitive</Text> : null}
        </View>
        {hint ? <Text style={styles.permHint}>{hint}</Text> : null}
      </View>
      <View
        style={[
          styles.permSwitch,
          { backgroundColor: value ? colors.brand : "#CBD5E1" },
        ]}
      >
        <View
          style={[
            styles.permKnob,
            value ? { alignSelf: "flex-end" } : { alignSelf: "flex-start" },
          ]}
        />
      </View>
    </Pressable>
  );
}

export function PermissionModal({
  visible,
  initial,
  onCancel,
  onSave,
  subject = "admin",
  allowedKeys,
}: {
  visible: boolean;
  initial: UserPermissions;
  onCancel: () => void;
  onSave: (perms: UserPermissions) => void;
  /** Whose permissions we're setting — changes copy only. */
  subject?: "admin" | "supervisor";
  /** When present, only the listed module keys are shown/toggle-able.
   * Used to restrict an Admin editing a Supervisor so they cannot grant
   * modules the Admin themselves lacks. */
  allowedKeys?: (keyof UserPermissions)[];
}) {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<UserPermissions>(initial);

  // Reset local state whenever the modal is (re)opened with a fresh snapshot.
  useEffect(() => {
    if (visible) setDraft({ ...initial });
  }, [visible, initial]);

  const visibleModules = useMemo(
    () =>
      allowedKeys
        ? ADMIN_PERMISSION_MODULES.filter((m) => allowedKeys.includes(m.key))
        : ADMIN_PERMISSION_MODULES,
    [allowedKeys],
  );
  const total = visibleModules.length;
  const granted = visibleModules.reduce(
    (n, m) => {
      const v = draft[m.key];
      const isGranted = v === undefined || v === null ? true : Boolean(v);
      return n + (isGranted ? 1 : 0);
    },
    0,
  );
  const allOn = total > 0 && granted === total;

  const setAll = (v: boolean) => {
    setDraft((p) => {
      const next: UserPermissions = { ...p };
      for (const mod of visibleModules) {
        (next as any)[mod.key] = v;
      }
      return next;
    });
  };

  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.sheet,
            { paddingBottom: insets.bottom + spacing.md },
          ]}
        >
          <View style={styles.grabber} />
          <View style={styles.header}>
            <Ionicons
              name="shield-checkmark"
              size={18}
              color={colors.brandPrimary}
            />
            <Text style={styles.title}>Set Permissions</Text>
            <View style={styles.countPill}>
              <Text style={styles.countText}>
                {granted}/{total}
              </Text>
            </View>
            <Pressable testID="perm-select-all" onPress={() => setAll(!allOn)} hitSlop={8} style={styles.allLink}>
              <Text style={styles.allLinkText}>{allOn ? "Clear all" : "Select all"}</Text>
            </Pressable>
          </View>
          <Text style={styles.subtitle}>
            Choose what this {subject === "supervisor" ? "supervisor" : "admin"} can open
          </Text>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: spacing.sm }}
            showsVerticalScrollIndicator
          >
            {GROUPS.map((g) => {
              const mods = visibleModules.filter((m) => g.keys.includes(m.key));
              if (!mods.length) return null;
              return (
                <View key={g.title}>
                  <Text style={styles.groupTitle}>{g.title}</Text>
                  <View style={styles.groupCard}>
                    {mods.map((mod, i) => {
                      const v = draft[mod.key];
                      const on = v === undefined || v === null ? true : Boolean(v);
                      return (
                        <PermToggle
                          key={mod.key}
                          testID={`modal-perm-${mod.key}`}
                          label={mod.label}
                          hint={mod.description}
                          value={on}
                          first={i === 0}
                          sensitive={SENSITIVE_PERMISSIONS.includes(mod.key)}
                          onChange={(nv) => setDraft((p) => ({ ...p, [mod.key]: nv }))}
                        />
                      );
                    })}
                  </View>
                </View>
              );
            })}
            {visibleModules.length === 0 ? (
              <Text style={styles.emptyHint}>
                Your Super Admin hasn&apos;t granted you any modules yet, so
                there&apos;s nothing to hand off to a supervisor.
              </Text>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            <View style={{ flex: 1 }}>
              <Button testID="perm-cancel" label="Cancel" variant="secondary" onPress={onCancel} fullWidth singleLine />
            </View>
            <View style={{ flex: 2 }}>
              <Button testID="perm-save" label="Save" onPress={() => onSave(draft)} fullWidth singleLine />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  permRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    minHeight: 56,
  },
  permDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  sensTag: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.warningStrong,
    backgroundColor: colors.warningBg,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    overflow: "hidden",
  },
  groupTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  groupCard: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, overflow: "hidden" },
  allLink: { paddingHorizontal: 4, minHeight: 32, justifyContent: "center", marginLeft: 4 },
  allLinkText: { fontSize: 13, fontWeight: "700", color: colors.brand },
  permLabel: {
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "700",
  },
  permHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  permSwitch: {
    width: 42,
    height: 24,
    borderRadius: 12,
    padding: 2,
  },
  permKnob: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#fff",
  },
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    height: "90%",
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    marginBottom: 4,
  },
  title: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.onSurface,
    flex: 1,
  },
  countPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: colors.brandTertiary,
  },
  countText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "800",
  },
  subtitle: {
    color: colors.muted,
    fontSize: 12,
    marginBottom: spacing.sm,
    lineHeight: 16,
  },
  emptyHint: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
    padding: spacing.md,
    textAlign: "center",
    lineHeight: 18,
  },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
