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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "./theme";
import { ADMIN_PERMISSION_MODULES, type UserPermissions } from "./types";
import { Button } from "./ui";

function PermToggle({
  testID,
  label,
  hint,
  value,
  onChange,
}: {
  testID?: string;
  label: string;
  hint?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={() => onChange(!value)}
      style={({ pressed }) => [
        styles.permRow,
        pressed && { opacity: 0.85 },
      ]}
      hitSlop={4}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.permLabel}>{label}</Text>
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
          </View>
          <Text style={styles.subtitle}>
            Toggle the features this{" "}
            {subject === "supervisor" ? "Supervisor" : "Admin"} can open. Tap
            Save to apply.
          </Text>

          <Pressable
            testID="perm-select-all"
            onPress={() => setAll(!allOn)}
            style={({ pressed }) => [
              styles.selectAllRow,
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={styles.selectAllInner}>
              <Ionicons
                name={allOn ? "checkmark-done-circle" : "checkmark-circle-outline"}
                size={18}
                color={allOn ? colors.brandPrimary : colors.muted}
              />
              <Text style={styles.selectAllText}>
                {allOn ? "Deselect All" : "Select All"}
              </Text>
            </View>
            <Text style={styles.selectAllHint}>
              {allOn ? "Turn every module off" : "Grant every module at once"}
            </Text>
          </Pressable>

          <ScrollView
            style={{ maxHeight: 380 }}
            contentContainerStyle={{ paddingBottom: spacing.sm }}
            showsVerticalScrollIndicator
          >
            {visibleModules.map((mod) => {
              const v = draft[mod.key];
              const on = v === undefined || v === null ? true : Boolean(v);
              return (
                <PermToggle
                  key={mod.key}
                  testID={`modal-perm-${mod.key}`}
                  label={mod.label}
                  hint={mod.description}
                  value={on}
                  onChange={(nv) =>
                    setDraft((p) => ({ ...p, [mod.key]: nv }))
                  }
                />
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
              <Button
                testID="perm-cancel"
                label="Cancel"
                variant="secondary"
                onPress={onCancel}
                fullWidth
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                testID="perm-save"
                label="Save Permissions"
                onPress={() => onSave(draft)}
                fullWidth
              />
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
    paddingVertical: 8,
  },
  permLabel: {
    flex: 1,
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "700",
  },
  permHint: {
    fontSize: 11,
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
  selectAllRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  selectAllInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  selectAllText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  selectAllHint: {
    fontSize: 11,
    color: colors.muted,
  },
  footer: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
