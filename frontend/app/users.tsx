import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addUser,
  deleteUser,
  listUsers,
  setUserDisabled,
  updateUser,
} from "../src/store";
import { fullResync, useSyncedLoader } from "../src/sync";
import { apiCleanupUsers } from "../src/api";
import type { User, UserPermissions, UserRole } from "../src/types";
import {
  ADMIN_PERMISSION_MODULES,
  DEFAULT_ADMIN_PERMISSIONS,
  DEFAULT_SUPERVISOR_PERMISSIONS,
  SECURITY_QUESTIONS,
  adminCanGrant,
  clipSupervisorPermissions,
} from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { ActionSheet } from "../src/ActionSheet";
import { useToast } from "../src/Toast";
import { pickAvatarColor } from "../src/CustomerCard";
import {
  SubscriptionManager,
  summarizeSubscription,
} from "../src/SubscriptionManager";

const ROLE_OPTIONS: { value: UserRole; label: string; hint: string }[] = [
  {
    value: "admin",
    label: "Admin",
    hint: "Full access to their tenant, except managing users",
  },
  {
    value: "supervisor",
    label: "Supervisor",
    hint: "Can only add trips (as drafts) for admin approval",
  },
];

function countGranted(perms: UserPermissions): number {
  // Treat undefined/null as granted (defaults-are-on model) — matches
  // the runtime `hasAccess()` semantics so the count pill and the actual
  // access always agree.
  return ADMIN_PERMISSION_MODULES.reduce(
    (n, m) => {
      const v = perms[m.key];
      const granted = v === undefined || v === null ? true : Boolean(v);
      return n + (granted ? 1 : 0);
    },
    0,
  );
}

export default function UsersScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user: me, refresh } = useAuth();
  const params = useLocalSearchParams<{ editId?: string }>();
  const editId = params.editId;

  const [items, setItems] = useState<User[]>([]);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [role, setRole] = useState<UserRole>(
    // Admins can only create supervisors; Super Admin defaults to admin.
    "admin",
  );
  const editingSuper = useMemo(
    () => (editId ? items.find((u) => u.id === editId)?.role === "super_admin" : false),
    [editId, items],
  );
  const [permissions, setPermissions] = useState<UserPermissions>({
    ...DEFAULT_ADMIN_PERMISSIONS,
  });
  const [rolePickerOpen, setRolePickerOpen] = useState(false);
  const [secQ, setSecQ] = useState<string>(SECURITY_QUESTIONS[0]);
  const [secA, setSecA] = useState("");
  const [secPickerOpen, setSecPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    pin?: string;
    secA?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  const [rowSheet, setRowSheet] = useState<{ open: boolean; user?: User }>({
    open: false,
  });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; user?: User }>({
    open: false,
  });
  const [permModalOpen, setPermModalOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [subMgr, setSubMgr] = useState<{ open: boolean; user?: User }>({
    open: false,
  });

  const load = useCallback(async () => {
    const list = await listUsers();
    // sort: super_admin first, then admin, then supervisor. Within each by createdAt.
    const rank: Record<UserRole, number> = {
      super_admin: 0,
      admin: 1,
      supervisor: 2,
    };
    list.sort(
      (a, b) =>
        rank[a.role] - rank[b.role] ||
        // Newest-created user first within each role — so the freshly added
        // supervisor / admin lands right at the top of its group.
        ((a.createdAt || "") < (b.createdAt || "") ? 1 : -1),
    );
    setItems(list);
    if (editId) {
      const editing = list.find((u) => u.id === editId);
      if (editing) {
        setName(editing.name);
        setPhone(editing.phone);
        // Pre-fill the PIN if we still have the plaintext on-device
        // (small-business ledger app: Super Admins routinely help users
        // recover forgotten PINs). If it's blank the admin can either
        // leave it blank to keep the existing PIN, or type a new one.
        setPin(editing.pin || "");
        // Keep the real role — including super_admin — so the edit doesn't
        // silently downgrade the Super Admin.
        setRole(editing.role === "supervisor" ? "supervisor" : "admin");
        // Merge whatever the user has today with the full default set so
        // the picker always shows every toggle (missing keys stay unchecked
        // for supervisors and checked for admins by default).
        const base =
          editing.role === "supervisor"
            ? DEFAULT_SUPERVISOR_PERMISSIONS
            : DEFAULT_ADMIN_PERMISSIONS;
        setPermissions({ ...base, ...(editing.permissions || {}) });
        if (editing.securityQuestion) setSecQ(editing.securityQuestion);
        setSecA("");
        setFormOpen(true);
      }
    }
  }, [editId]);

  // Ref on the main list ScrollView so we can jump-scroll to the top
  // whenever the user (Admin or Super Admin) taps "Edit" on a row. The
  // edit form is rendered above the list — without this, the tap looks
  // like it did nothing because the form is scrolled out of view.
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    if (!editId) return;
    // Retry a few times because the form takes a moment to lay out —
    // ScrollView content height can lag by 1-2 frames on web and the
    // first scrollTo can be a no-op if content isn't tall enough yet.
    let cancelled = false;
    const attempts = [40, 120, 260, 500];
    const timers = attempts.map((ms) =>
      setTimeout(() => {
        if (cancelled) return;
        scrollRef.current?.scrollTo({ x: 0, y: 0, animated: ms > 40 });
        // Web fallback — RN-Web renders ScrollView as a <div> that may
        // not scroll the browser window itself when the form pushes it
        // taller than the viewport. Belt-and-braces:
        try {
          if (typeof window !== "undefined" && window.scrollTo) {
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        } catch {
          /* native — no window */
        }
      }, ms),
    );
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
    };
  }, [editId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const reset = () => {
    setName("");
    setPhone("");
    setPin("");
    setShowPin(false);
    setRole("admin");
    setPermissions({ ...DEFAULT_ADMIN_PERMISSIONS });
    setSecQ(SECURITY_QUESTIONS[0]);
    setSecA("");
    setErrors({});
    setFormOpen(false);
    if (editId) router.setParams({ editId: undefined as any });
  };

  const onSubmit = async () => {
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = "Enter name";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone";
    // On edit, PIN is optional — leave blank to keep the existing PIN.
    // On create, a 4-digit PIN is required.
    const pinChanged = pin.trim().length > 0;
    if (!editId && !/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (editId && pinChanged && !/^\d{4}$/.test(pin))
      errs.pin = "PIN must be 4 digits";
    // Answer required only on create; on edit it's optional (only to change it)
    if (!editId && !secA.trim())
      errs.secA = "Recovery answer required so they can reset their PIN";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      if (editId) {
        // Preserve super_admin role when editing the Super Admin.
        const effectiveRole: UserRole = editingSuper ? "super_admin" : role;
        await updateUser(editId, {
          name: name.trim(),
          phone: phone.trim(),
          // Only send `pin` when the admin actually typed a new one.
          ...(pinChanged ? { pin: pin.trim() } : {}),
          role: effectiveRole,
          // Persist permissions for both supervisors AND admins so Super
          // Admin's per-Admin toggles stick. Super admin has full access
          // implicitly, so we drop it there. For supervisors clip the
          // requested permissions against the admin's own permissions so
          // an admin can never grant a supervisor more than they have.
          permissions:
            effectiveRole === "super_admin"
              ? undefined
              : effectiveRole === "supervisor"
                ? clipSupervisorPermissions(permissions, me?.permissions)
                : permissions,
          // Only update security answer if user typed a new one
          ...(secA.trim()
            ? {
                securityQuestion: secQ,
                securityAnswer: secA.trim(),
              }
            : { securityQuestion: secQ }),
        } as any);
        toast.show(editingSuper ? "Super Admin updated" : "User updated");
      } else {
        const finalRole: UserRole = isAdmin ? "supervisor" : role;
        await addUser({
          name: name.trim(),
          phone: phone.trim(),
          pin: pin.trim(),
          role: finalRole,
          permissions:
            finalRole === "super_admin"
              ? undefined
              : finalRole === "supervisor"
                ? clipSupervisorPermissions(permissions, me?.permissions)
                : permissions,
          createdBy: me?.id,
          securityQuestion: secQ,
          securityAnswer: secA.trim(),
        } as any);
        toast.show(
          `${(isAdmin ? "Supervisor" : role === "admin" ? "Admin" : "Supervisor")} added`,
        );
      }
      reset();
      // Only refresh the auth context if we just edited the currently
      // signed-in user (their PIN/permissions/security answer may have
      // changed). For fresh sign-ups we skip it — otherwise a stale
      // AuthGate re-run can bounce the Super Admin back to the dashboard.
      if (editId && me?.id === editId) {
        await refresh();
      }
      await load();
      // Belt & braces — some Android WebViews reset the stack after Toast
      // shows; explicitly pin the user on the Users screen so they never
      // bounce back to the Home dashboard after "Add User".
      if (router.canDismiss?.()) {
        try {
          router.dismissAll();
        } catch {
          /* noop */
        }
      }
      router.replace("/users");
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setBusy(false);
    }
  };

  const isSuperAdmin = me?.role === "super_admin";
  const isAdmin = me?.role === "admin";
  const isAdminOrSuper = isSuperAdmin || isAdmin;

  // Admins only see supervisors they created (or legacy orphaned supervisors
  // whose createdBy was never set — usually from the pre-fix era). Super
  // Admin sees everyone EXCEPT pending admins — those are shown separately
  // in the Pending Approvals card so they don't double up in the main list.
  const visibleItems = useMemo(() => {
    if (isSuperAdmin) {
      return items.filter(
        (u) =>
          !(u.role === "admin" && (u.status || "active") === "pending"),
      );
    }
    if (isAdmin) {
      return items.filter(
        (u) =>
          u.role === "supervisor" &&
          (u.createdBy === me?.id || !u.createdBy),
      );
    }
    return [];
  }, [items, isSuperAdmin, isAdmin, me?.id]);

  // Dashboard stats
  const adminCount = items.filter((u) => u.role === "admin").length;
  const supervisorCount = items.filter((u) => u.role === "supervisor").length;
  const totalUsers = items.length;

  // For admin dashboard: their supervisors + legacy orphans they can adopt.
  const mySupervisors = items.filter(
    (u) =>
      u.role === "supervisor" && (u.createdBy === me?.id || !u.createdBy),
  );
  const activeSupers = mySupervisors.filter((u) => !u.disabled).length;
  const disabledSupers = mySupervisors.filter((u) => u.disabled).length;

  // Pending Admins waiting for Super Admin approval. Only Super Admin sees them.
  const pendingAdmins = useMemo(
    () =>
      items.filter(
        (u) => u.role === "admin" && (u.status || "active") === "pending",
      ),
    [items],
  );

  const activateAdmin = async (u: User) => {
    try {
      await updateUser(u.id, { status: "active" } as any);
      await load();
      toast.show(`${u.name} activated`);
    } catch (e: any) {
      toast.show(e?.message || "Could not activate", "error");
    }
  };

  const rejectAdmin = async (u: User) => {
    try {
      // Soft reject — keep the record for audit but block sign-in.
      await updateUser(u.id, { status: "rejected", disabled: true } as any);
      await load();
      toast.show(`${u.name} rejected`);
    } catch (e: any) {
      toast.show(e?.message || "Could not reject", "error");
    }
  };

  // "Un-reject" a previously rejected admin — flips status back to active
  // and re-enables the account so the admin can log in again. This is the
  // one-tap undo the Super Admin needs when they reject someone by mistake.
  const restoreAdmin = async (u: User) => {
    try {
      await updateUser(u.id, { status: "active", disabled: false } as any);
      await load();
      toast.show(`${u.name} restored — can sign in again`);
    } catch (e: any) {
      toast.show(e?.message || "Could not restore", "error");
    }
  };

  if (!isAdminOrSuper) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader title="Users" subtitle="Access restricted" />
        <View style={styles.forbid}>
          <Ionicons name="lock-closed" size={40} color={colors.muted} />
          <Text style={styles.forbidTitle}>Only Admins can manage users.</Text>
        </View>
      </View>
    );
  }

  const roleLabel = ROLE_OPTIONS.find((r) => r.value === role)?.label || "Admin";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Manage Users"
        subtitle="Passwords must be unique within a role"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Dashboard stat cards */}
          {isSuperAdmin ? (
            <View style={styles.statsRow}>
              <StatCard
                label="Admins"
                value={adminCount}
                icon="shield-checkmark"
                tint={colors.brand}
                testID="stats-admins"
              />
              <StatCard
                label="Supervisors"
                value={supervisorCount}
                icon="people"
                tint={colors.success}
                testID="stats-supervisors"
              />
              <StatCard
                label="Total"
                value={totalUsers}
                icon="person"
                tint={colors.info}
                testID="stats-total"
              />
            </View>
          ) : (
            <View style={styles.statsRow}>
              <StatCard
                label="My Supers"
                value={mySupervisors.length}
                icon="people"
                tint={colors.brand}
                testID="stats-my-supers"
              />
              <StatCard
                label="Active"
                value={activeSupers}
                icon="checkmark-circle"
                tint={colors.success}
                testID="stats-active"
              />
              <StatCard
                label="Disabled"
                value={disabledSupers}
                icon="pause-circle"
                tint={colors.error}
                testID="stats-disabled"
              />
            </View>
          )}

          <View style={styles.addUserWrap}>
            <Button
              testID="open-add-user"
              label="+ Add User"
              onPress={() => {
                reset();
                setFormOpen(true);
              }}
              fullWidth
            />
          </View>


          <Modal
            visible={formOpen}
            transparent
            animationType="slide"
            onRequestClose={reset}
            testID="user-form-modal"
          >
            <View style={styles.formBackdrop}>
              <Pressable
                testID="user-form-backdrop"
                style={StyleSheet.absoluteFill}
                onPress={reset}
              />
              <View style={styles.formSheet}>
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: spacing.lg }}
                >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {editId ? "Edit User" : "Add New User"}
            </Text>
            <Field
              testID="user-name"
              label="Full Name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
              labelStyle={styles.popupFieldLabel}
              inputWrapStyle={styles.popupFieldWrap}
              style={styles.popupFieldInput}
            />
            <Field
              testID="user-phone"
              label="Phone Number"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={10}
              mono
              error={errors.phone}
              labelStyle={styles.popupFieldLabel}
              inputWrapStyle={styles.popupFieldWrap}
              style={styles.popupFieldInput}
            />
            <Field
              testID="user-pin"
              label={editId ? "4-digit PIN" : "4-digit PIN"}
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined }));
              }}
              placeholder={editId ? "Leave blank to keep current PIN" : "e.g. 1234"}
              keyboardType="number-pad"
              secureTextEntry={!showPin}
              maxLength={4}
              mono
              error={errors.pin}
              labelStyle={styles.popupFieldLabel}
              inputWrapStyle={styles.popupFieldWrap}
              style={styles.popupFieldInput}
              right={
                <Pressable
                  testID="user-pin-toggle"
                  onPress={() => setShowPin((v) => !v)}
                  hitSlop={10}
                  style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                >
                  <Ionicons
                    name={showPin ? "eye-off-outline" : "eye-outline"}
                    size={20}
                    color={colors.muted}
                  />
                </Pressable>
              }
            />
            {editId && !pin ? (
              <Text style={styles.pinHint}>
                🔒 This user hasn&apos;t re-saved their PIN yet, so it
                isn&apos;t visible here. Type a new 4-digit PIN to reset
                it — the new one will be visible from now on.
              </Text>
            ) : null}
            <SelectRow
              testID="user-role"
              label="Role"
              value={
                editingSuper
                  ? "Super Admin"
                  : isAdmin
                    ? "Supervisor"
                    : roleLabel
              }
              onPress={() => {
                if (editingSuper) return;
                if (isAdmin) return; // Admins can only create supervisors
                setRolePickerOpen(true);
              }}
            />

            {isAdmin && !editingSuper && !editId ? (
              <Text style={styles.roleLockHint}>
                Admins can only add Supervisors. Contact the Super Admin to
                create another Admin.
              </Text>
            ) : null}

            {(editingSuper ? null : (isAdmin ? true : role === "supervisor")) ? (
              <View style={styles.permBox} testID="supervisor-permissions-box">
                <View style={styles.permHeaderRow}>
                  <Text style={styles.permHeader}>Supervisor Permissions</Text>
                  <Text style={styles.permCountPill}>
                    {ADMIN_PERMISSION_MODULES.filter(
                      (m) =>
                        // Treat undefined/null as granted so newly-created
                        // supervisors show "13/13 on" instead of "1/13 on".
                        (permissions[m.key] === undefined ||
                          permissions[m.key] === null ||
                          Boolean(permissions[m.key])) &&
                        (isSuperAdmin || adminCanGrant(me?.permissions, m.key)),
                    ).length}{" "}
                    /{" "}
                    {isAdmin
                      ? ADMIN_PERMISSION_MODULES.filter((m) =>
                          adminCanGrant(me?.permissions, m.key),
                        ).length
                      : ADMIN_PERMISSION_MODULES.length}{" "}
                    on
                  </Text>
                </View>
                <Text style={styles.permSubHint}>
                  {isAdmin
                    ? "Tap “Set Permissions” to choose which of your modules this supervisor can open."
                    : "Toggle the features this supervisor can open."}
                </Text>
                <View style={styles.permChipsRow}>
                  {ADMIN_PERMISSION_MODULES.filter(
                    (m) =>
                      (permissions[m.key] === undefined ||
                        permissions[m.key] === null ||
                        Boolean(permissions[m.key])) &&
                      (isSuperAdmin || adminCanGrant(me?.permissions, m.key)),
                  )
                    .slice(0, 6)
                    .map((m) => (
                      <View key={m.key} style={styles.permChip}>
                        <Text style={styles.permChipText}>{m.label}</Text>
                      </View>
                    ))}
                  {(() => {
                    const allowedGranted = ADMIN_PERMISSION_MODULES.filter(
                      (m) =>
                        (permissions[m.key] === undefined ||
                          permissions[m.key] === null ||
                          Boolean(permissions[m.key])) &&
                        (isSuperAdmin || adminCanGrant(me?.permissions, m.key)),
                    ).length;
                    return allowedGranted > 6 ? (
                      <View style={styles.permChip}>
                        <Text style={styles.permChipText}>
                          +{allowedGranted - 6}
                        </Text>
                      </View>
                    ) : allowedGranted === 0 ? (
                      <Text style={styles.permChipEmpty}>
                        No modules enabled yet
                      </Text>
                    ) : null;
                  })()}
                </View>
                {isAdmin &&
                ADMIN_PERMISSION_MODULES.every(
                  (m) => !adminCanGrant(me?.permissions, m.key),
                ) ? (
                  <Text style={styles.permGateEmpty}>
                    Your Super Admin hasn&apos;t given you any grantable
                    permissions yet. Ask them to enable at least one module
                    before adding supervisors.
                  </Text>
                ) : (
                  <Pressable
                    testID="open-supervisor-permissions-modal"
                    onPress={() => setPermModalOpen(true)}
                    style={({ pressed }) => [
                      styles.addPermBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="shield-checkmark"
                      size={16}
                      color="#FFFFFF"
                    />
                    <Text style={styles.addPermBtnText}>Set Permissions</Text>
                  </Pressable>
                )}
              </View>
            ) : null}

            {/* Admin Permissions — visible only to Super Admin creating/editing an Admin. */}
            {isSuperAdmin && !editingSuper && role === "admin" ? (
              <View style={styles.permBox} testID="admin-permissions-box">
                <View style={styles.permHeaderRow}>
                  <Text style={styles.permHeader}>Admin Permissions</Text>
                  <Text style={styles.permCountPill}>
                    {countGranted(permissions)} / {ADMIN_PERMISSION_MODULES.length} on
                  </Text>
                </View>
                <Text style={styles.permSubHint}>
                  Tap {"\"Add Permission\""} to choose which features this Admin can open.
                </Text>
                <View style={styles.permChipsRow}>
                  {ADMIN_PERMISSION_MODULES.filter((m) => {
                    const v = permissions[m.key];
                    return v === undefined || v === null
                      ? true
                      : Boolean(v);
                  })
                    .slice(0, 6)
                    .map((m) => (
                      <View key={m.key} style={styles.permChip}>
                        <Text style={styles.permChipText}>{m.label}</Text>
                      </View>
                    ))}
                  {countGranted(permissions) > 6 ? (
                    <View style={styles.permChip}>
                      <Text style={styles.permChipText}>
                        +{countGranted(permissions) - 6}
                      </Text>
                    </View>
                  ) : null}
                  {countGranted(permissions) === 0 ? (
                    <Text style={styles.permChipEmpty}>No modules enabled yet</Text>
                  ) : null}
                </View>
                <Pressable
                  testID="open-permissions-modal"
                  onPress={() => setPermModalOpen(true)}
                  style={({ pressed }) => [
                    styles.addPermBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="shield-checkmark" size={16} color="#FFFFFF" />
                  <Text style={styles.addPermBtnText}>Add Permission</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Recovery question */}
            <View style={styles.recoveryBox}>
              <View style={styles.recoveryHeader}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={16}
                  color={colors.brandPrimary}
                />
                <Text style={styles.recoveryTitle}>Recovery question</Text>
              </View>
              <Text style={styles.recoveryHint}>
                Used if the user forgets their PIN. Share the question with
                them so they remember the answer.
              </Text>

              <Text style={styles.qLabel}>Question</Text>
              <Pressable
                testID="user-secq"
                onPress={() => setSecPickerOpen(true)}
                style={styles.qPicker}
              >
                <Text style={styles.qPickerText} numberOfLines={2}>
                  {secQ}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>

              <Field
                testID="user-seca"
                label={editId ? "New answer (leave blank to keep)" : "Answer"}
                placeholder="Something the user will remember"
                value={secA}
                onChangeText={(t) => {
                  setSecA(t);
                  setErrors((e) => ({ ...e, secA: undefined }));
                }}
                error={errors.secA}
                autoCapitalize="none"
                labelStyle={styles.popupFieldLabel}
                inputWrapStyle={styles.popupFieldWrap}
                style={styles.popupFieldInput}
              />
            </View>

            <View style={{ flexDirection: "row", gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button
                  testID="user-submit"
                  label={busy ? "Saving…" : editId ? "Update" : "Add User"}
                  onPress={onSubmit}
                  disabled={busy}
                  fullWidth
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  testID="user-cancel-edit"
                  label="Cancel"
                  variant="secondary"
                  onPress={reset}
                  fullWidth
                />
              </View>
            </View>
          </View>
                </ScrollView>
              </View>
            </View>
          </Modal>

          {/* Pending Admin approvals — Super Admin only. */}
          {isSuperAdmin && pendingAdmins.length > 0 ? (
            <View style={styles.pendingCard} testID="pending-admins-card">
              <View style={styles.pendingHeader}>
                <View style={styles.pendingIconDot}>
                  <Ionicons
                    name="hourglass-outline"
                    size={14}
                    color={colors.brandPrimary}
                  />
                </View>
                <Text style={styles.pendingTitle}>
                  Pending Admin Approvals
                </Text>
                <View style={styles.pendingCountPill}>
                  <Text style={styles.pendingCountText}>
                    {pendingAdmins.length}
                  </Text>
                </View>
              </View>
              <Text style={styles.pendingHint}>
                New Admins who verified email but haven&apos;t been activated
                yet.
              </Text>
              {pendingAdmins.map((u) => {
                const av = pickAvatarColor(u.name);
                return (
                  <View
                    key={u.id}
                    testID={`pending-admin-${u.id}`}
                    style={styles.pendingRow}
                  >
                    <View
                      style={[styles.avatar, { backgroundColor: av.bg }]}
                    >
                      <Text style={[styles.avatarText, { color: av.fg }]}>
                        {u.name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowName}>{u.name}</Text>
                      {u.businessName ? (
                        <Text style={styles.rowPhone} numberOfLines={1}>
                          🏢 {u.businessName}
                        </Text>
                      ) : null}
                      <Text style={styles.rowPhone} numberOfLines={1}>
                        {u.phone}
                        {u.gmail ? ` · ${u.gmail}` : ""}
                      </Text>
                    </View>
                    <View style={styles.pendingActions}>
                      <Pressable
                        testID={`pending-reject-${u.id}`}
                        onPress={() => rejectAdmin(u)}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.pendingRejectBtn,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Text style={styles.pendingRejectText}>Reject</Text>
                      </Pressable>
                      <Pressable
                        testID={`pending-activate-${u.id}`}
                        onPress={() => activateAdmin(u)}
                        hitSlop={6}
                        style={({ pressed }) => [
                          styles.pendingActivateBtn,
                          pressed && { opacity: 0.9 },
                        ]}
                      >
                        <Text style={styles.pendingActivateText}>
                          Activate
                        </Text>
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>All Users</Text>
            <Pressable
              testID="users-refresh"
              onPress={async () => {
                try {
                  const res = await apiCleanupUsers();
                  await fullResync();
                  await load();
                  if (res.removed.length > 0) {
                    toast.success(
                      `Cleaned ${res.removed.length} duplicate${res.removed.length === 1 ? "" : "s"}`,
                    );
                  } else {
                    toast.success("Refreshed from server");
                  }
                } catch (e: any) {
                  toast.show(e?.message || "Unable to refresh", "error");
                }
              }}
              style={styles.refreshBtn}
              hitSlop={8}
            >
              <Ionicons
                name="refresh"
                size={14}
                color={colors.brandPrimary}
              />
              <Text style={styles.refreshText}>Refresh</Text>
            </Pressable>
          </View>
          {visibleItems.map((u) => {
            const av = pickAvatarColor(u.name);
            const creator =
              u.role === "supervisor" && u.createdBy
                ? items.find((x) => x.id === u.createdBy)
                : null;
            const isRejected = (u.status || "active") === "rejected";
            const canRestore =
              isSuperAdmin && isRejected && u.role !== "super_admin";
            return (
              <Pressable
                key={u.id}
                testID={`user-row-${u.id}`}
                onPress={() => setRowSheet({ open: true, user: u })}
                style={({ pressed }) => [styles.row, pressed && { opacity: 0.9 }]}
              >
                <View style={[styles.avatar, { backgroundColor: av.bg }]}>
                  <Text style={[styles.avatarText, { color: av.fg }]}>
                    {u.name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={styles.rowName}>{u.name}</Text>
                    {u.disabled && !isRejected ? (
                      <View style={styles.disabledPill}>
                        <Text style={styles.disabledPillText}>DISABLED</Text>
                      </View>
                    ) : null}
                    {isRejected ? (
                      <View style={styles.rejectedPill}>
                        <Text style={styles.rejectedPillText}>REJECTED</Text>
                      </View>
                    ) : null}
                  </View>
                  {u.businessName && (u.role === "admin" || u.role === "super_admin") ? (
                    <Text style={styles.rowBusiness} numberOfLines={1}>
                      🏢 {u.businessName}
                    </Text>
                  ) : null}
                  <Text style={styles.rowPhone}>
                    {u.phone}
                    {isSuperAdmin && creator ? ` · added by ${creator.name}` : ""}
                  </Text>
                  {u.role !== "super_admin" ? (() => {
                    const s = summarizeSubscription(u);
                    if (s.status === "none") return null;
                    const tone =
                      s.status === "active"
                        ? styles.subChipActive
                        : s.status === "expired"
                          ? styles.subChipExpired
                          : styles.subChipMuted;
                    const toneText =
                      s.status === "active"
                        ? styles.subChipTextActive
                        : s.status === "expired"
                          ? styles.subChipTextExpired
                          : styles.subChipTextMuted;
                    return (
                      <View style={styles.subLineRow}>
                        <View style={[styles.subChip, tone]}>
                          <Text style={[styles.subChipText, toneText]}>
                            {s.planShort.toUpperCase()}
                          </Text>
                        </View>
                        <Text
                          style={[
                            styles.subLineDays,
                            s.status === "expired" && { color: colors.error },
                          ]}
                        >
                          {s.status === "expired"
                            ? "Expired"
                            : s.remainingDays != null
                              ? `${s.remainingDays}d left`
                              : ""}
                        </Text>
                      </View>
                    );
                  })() : null}
                </View>
                {canRestore ? (
                  <Pressable
                    testID={`user-restore-${u.id}`}
                    onPress={(e) => {
                      // Prevent the row Pressable from opening the sheet.
                      e.stopPropagation?.();
                      restoreAdmin(u);
                    }}
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.restoreBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="arrow-undo"
                      size={11}
                      color={colors.brandPrimary}
                    />
                    <Text style={styles.restoreBtnText}>Restore</Text>
                  </Pressable>
                ) : (
                  <View
                    style={[
                      styles.rolePill,
                      { backgroundColor: rolePillBg(u.role) },
                    ]}
                  >
                    <Text style={[styles.rolePillText, { color: rolePillFg(u.role) }]}>
                      {roleShort(u.role)}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          })}
        </ScrollView>
      </KeyboardAvoidingView>

      <ActionSheet
        testID="role-picker"
        visible={rolePickerOpen}
        onClose={() => setRolePickerOpen(false)}
        title="Select Role"
        subtitle="What can this user do?"
        actions={ROLE_OPTIONS.map((o) => ({
          key: o.value,
          label: `${o.label} — ${o.hint}`,
          icon: o.value === "admin" ? "★" : "✓",
          tone: "brand",
          testID: `role-${o.value}`,
          onPress: () => setRole(o.value),
        }))}
      />

      <ActionSheet
        testID="user-secq-sheet"
        visible={secPickerOpen}
        onClose={() => setSecPickerOpen(false)}
        title="Pick a recovery question"
        actions={SECURITY_QUESTIONS.map((q) => ({
          key: q,
          label: q,
          onPress: () => {
            setSecQ(q);
            setSecPickerOpen(false);
          },
        }))}
      />

      <ActionSheet
        testID="user-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={rowSheet.user?.name}
        subtitle={rowSheet.user ? roleLabelFor(rowSheet.user.role) : undefined}
        actions={(
          [
            // Super Admin viewing a rejected admin → surface Restore as the
            // primary action right at the top of the sheet.
            isSuperAdmin &&
              rowSheet.user &&
              rowSheet.user.role !== "super_admin" &&
              (rowSheet.user.status || "active") === "rejected" && {
                key: "restore",
                label: "Restore Admin",
                icon: "↺",
                tone: "brand",
                testID: "user-row-restore",
                onPress: async () => {
                  if (!rowSheet.user) return;
                  await restoreAdmin(rowSheet.user);
                },
              },
            {
              key: "edit",
              label:
                rowSheet.user?.role === "super_admin"
                  ? "Change Name / PIN"
                  : "Edit User",
              icon: "✎",
              tone: "brand",
              testID: "user-row-edit",
              onPress: () =>
                rowSheet.user &&
                router.setParams({ editId: rowSheet.user.id as any }),
            },
            isSuperAdmin &&
              rowSheet.user &&
              rowSheet.user.role !== "super_admin" &&
              (rowSheet.user.status || "active") !== "rejected" && {
                key: "subscription",
                label: "Manage Subscription",
                icon: "🗓",
                tone: "brand",
                testID: "user-row-subscription",
                onPress: () => {
                  const target = rowSheet.user!;
                  setRowSheet({ open: false });
                  setSubMgr({ open: true, user: target });
                },
              },
            rowSheet.user?.role !== "super_admin" &&
              (rowSheet.user?.status || "active") !== "rejected" && {
                key: "toggle",
                label: rowSheet.user?.disabled ? "Enable User" : "Disable User",
                icon: rowSheet.user?.disabled ? "✓" : "⏸",
                tone: rowSheet.user?.disabled ? "brand" : "danger",
                testID: "user-row-toggle-disabled",
                onPress: async () => {
                  if (!rowSheet.user) return;
                  await setUserDisabled(
                    rowSheet.user.id,
                    !rowSheet.user.disabled,
                  );
                  await load();
                  toast.show(
                    rowSheet.user.disabled ? "User enabled" : "User disabled",
                  );
                },
              },
            rowSheet.user?.role !== "super_admin" && {
              key: "delete",
              label: "Delete User",
              icon: "🗑",
              tone: "danger",
              testID: "user-row-delete",
              onPress: () =>
                rowSheet.user &&
                setConfirmDel({ open: true, user: rowSheet.user }),
            },
          ] as any[]
        ).filter(Boolean)}
      />

      <ActionSheet
        testID="user-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title={`Delete ${confirmDel.user?.name}?`}
        subtitle="This user will no longer be able to sign in."
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "user-confirm-delete-btn",
            onPress: async () => {
              if (!confirmDel.user) return;
              await deleteUser(confirmDel.user.id);
              await load();
              toast.show("User deleted");
            },
          },
        ]}
      />

      <PermissionModal
        visible={permModalOpen}
        initial={permissions}
        subject={
          // For an admin editing a supervisor, tell the modal to filter
          // the module list down to only what the admin themselves have.
          isAdmin && !editingSuper ? "supervisor" : "admin"
        }
        allowedKeys={
          isAdmin && !editingSuper
            ? ADMIN_PERMISSION_MODULES.filter((m) =>
                adminCanGrant(me?.permissions, m.key),
              ).map((m) => m.key)
            : undefined
        }
        onCancel={() => setPermModalOpen(false)}
        onSave={(next) => {
          setPermissions((p) => ({ ...p, ...next }));
          setPermModalOpen(false);
        }}
      />

      <SubscriptionManager
        visible={subMgr.open}
        user={subMgr.user || null}
        onClose={() => setSubMgr({ open: false })}
        onChanged={async (u) => {
          setSubMgr((s) => ({ ...s, user: u }));
          await load();
        }}
      />
    </View>
  );
}

function roleLabelFor(r: UserRole): string {
  if (r === "super_admin") return "Super Admin";
  if (r === "admin") return "Admin";
  return "Supervisor";
}
function roleShort(r: UserRole): string {
  if (r === "super_admin") return "SUPER";
  if (r === "admin") return "ADMIN";
  return "SUPERVISOR";
}
function rolePillBg(r: UserRole): string {
  if (r === "super_admin") return "#FEF3C7";
  if (r === "admin") return colors.brandTertiary;
  return colors.successBg;
}
function rolePillFg(r: UserRole): string {
  if (r === "super_admin") return "#92400E";
  if (r === "admin") return colors.brand;
  return colors.success;
}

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

function PermissionModal({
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
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onCancel}
    >
      <View style={modalStyles.backdrop}>
        <View
          style={[
            modalStyles.sheet,
            { paddingBottom: insets.bottom + spacing.md },
          ]}
        >
          <View style={modalStyles.grabber} />
          <View style={modalStyles.header}>
            <Ionicons
              name="shield-checkmark"
              size={18}
              color={colors.brandPrimary}
            />
            <Text style={modalStyles.title}>Set Permissions</Text>
            <View style={modalStyles.countPill}>
              <Text style={modalStyles.countText}>
                {granted}/{total}
              </Text>
            </View>
          </View>
          <Text style={modalStyles.subtitle}>
            Toggle the features this{" "}
            {subject === "supervisor" ? "Supervisor" : "Admin"} can open. Tap
            Save to apply.
          </Text>

          <Pressable
            testID="perm-select-all"
            onPress={() => setAll(!allOn)}
            style={({ pressed }) => [
              modalStyles.selectAllRow,
              pressed && { opacity: 0.85 },
            ]}
          >
            <View style={modalStyles.selectAllInner}>
              <Ionicons
                name={allOn ? "checkmark-done-circle" : "checkmark-circle-outline"}
                size={18}
                color={allOn ? colors.brandPrimary : colors.muted}
              />
              <Text style={modalStyles.selectAllText}>
                {allOn ? "Deselect All" : "Select All"}
              </Text>
            </View>
            <Text style={modalStyles.selectAllHint}>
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
              <Text style={modalStyles.emptyHint}>
                Your Super Admin hasn&apos;t granted you any modules yet, so
                there&apos;s nothing to hand off to a supervisor.
              </Text>
            ) : null}
          </ScrollView>

          <View style={modalStyles.footer}>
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

const modalStyles = StyleSheet.create({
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

function StatCard({
  label,
  value,
  icon,
  tint,
  testID,
}: {
  label: string;
  value: number;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  tint: string;
  testID?: string;
}) {
  return (
    <View style={styles.statCard} testID={testID}>
      <View style={[styles.statIcon, { backgroundColor: `${tint}22` }]}>
        <Ionicons name={icon} size={16} color={tint} />
      </View>
      <Text style={[styles.statValue, { color: tint }]}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  statsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: spacing.md,
  },
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    minHeight: 78,
  },
  statIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.4,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    marginTop: 2,
  },
  roleLockHint: {
    color: colors.muted,
    fontSize: 11,
    marginTop: 6,
    marginBottom: 4,
    fontStyle: "italic",
  },
  forbid: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  forbidTitle: { fontSize: 14, color: colors.muted, textAlign: "center", paddingHorizontal: spacing.xl },
  addUserWrap: {
    marginBottom: spacing.md,
  },
  formBackdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "flex-end",
  },
  formSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    maxHeight: "92%",
    padding: spacing.md,
    paddingTop: spacing.sm,
  },

  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: spacing.md,
  },
  // Inputs inside the Add/Edit User popup — matched to the "Give Advance"
  // popup (supervisor-advances.tsx): bold dark uppercase label, 14px
  // rounded border, 15px bold input text.
  popupFieldLabel: {
    fontWeight: "900",
    color: colors.onSurface,
  },
  popupFieldWrap: {
    borderRadius: 14,
  },
  popupFieldInput: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  refreshBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  refreshText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 11,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontWeight: "900", fontSize: 16 },
  rowName: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  rowPhone: { fontSize: 12, color: colors.muted, marginTop: 2 },
  // Subscription mini-summary shown below the phone line on user rows.
  subLineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  subChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    borderWidth: 1,
  },
  subChipActive: {
    backgroundColor: colors.successBg,
    borderColor: "#A7F3D0",
  },
  subChipExpired: {
    backgroundColor: colors.errorBg,
    borderColor: "#FCA5A5",
  },
  subChipMuted: {
    backgroundColor: "#F1F5F9",
    borderColor: colors.border,
  },
  subChipText: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  subChipTextActive: { color: colors.success },
  subChipTextExpired: { color: colors.error },
  subChipTextMuted: { color: colors.muted },
  subLineDays: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
  },
  rowBusiness: {
    fontSize: 12,
    color: colors.onSurfaceSecondary,
    marginTop: 2,
    fontWeight: "600",
  },
  rolePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  rolePillText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  disabledPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#FEE2E2",
    borderWidth: 1,
    borderColor: "#FCA5A5",
  },
  disabledPillText: {
    color: "#991B1B",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  rejectedPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  rejectedPillText: {
    color: "#92400E",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  restoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  restoreBtnText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  pendingCard: {
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    padding: spacing.md,
  },
  pendingHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  pendingIconDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  pendingTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  pendingCountPill: {
    minWidth: 24,
    paddingHorizontal: 8,
    height: 22,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandPrimary,
  },
  pendingCountText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900",
  },
  pendingHint: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    marginBottom: spacing.sm,
  },
  pendingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  pendingActions: {
    flexDirection: "row",
    gap: 6,
  },
  pendingRejectBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  pendingRejectText: {
    color: colors.error,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  pendingActivateBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.brand,
  },
  pendingActivateText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  permBox: {
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  permHeader: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginBottom: spacing.sm,
  },
  permGateHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 17,
    marginBottom: spacing.sm,
    marginTop: -4,
  },
  permGateEmpty: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.danger,
    lineHeight: 17,
    marginTop: spacing.sm,
  },
  permMirrorList: {
    gap: 10,
  },
  permMirrorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  permMirrorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  permMirrorDotOn: {
    backgroundColor: colors.success,
  },
  permMirrorDotOff: {
    backgroundColor: colors.border,
  },
  permMirrorLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
  },
  permMirrorLabelOff: {
    color: colors.muted,
  },
  permMirrorPill: {
    fontSize: 10,
    fontWeight: "900",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    overflow: "hidden",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  permMirrorPillOn: {
    backgroundColor: colors.brandTertiary,
    color: colors.brandPrimary,
  },
  permMirrorPillOff: {
    backgroundColor: colors.border,
    color: colors.muted,
  },
  permHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  permCountPill: {
    fontSize: 10,
    fontWeight: "900",
    color: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    overflow: "hidden",
  },
  permChipsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
  },
  permChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.brandSecondary,
  },
  permChipText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.onBrandSecondary,
  },
  permChipEmpty: {
    fontSize: 12,
    fontStyle: "italic",
    color: colors.muted,
  },
  addPermBtn: {
    marginTop: spacing.xs,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  addPermBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
    letterSpacing: 0.3,
  },
  permSubHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
    lineHeight: 16,
  },
  permHint: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  pinHint: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
    marginTop: -8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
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
  recoveryBox: {
    marginTop: spacing.md,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.brandTertiary,
  },
  recoveryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  recoveryTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.2,
  },
  recoveryHint: {
    marginTop: 4,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  qLabel: {
    marginTop: spacing.sm,
    marginBottom: 6,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  qPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  qPickerText: {
    flex: 1,
    color: colors.onSurface,
    fontSize: 14,
    fontWeight: "700",
  },
});
