import { useLoadingPopup } from "../src/globalLoading";
import { fmtDate } from "../src/dateFormat";
import { KeyboardAvoidingView, KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { ConfirmPopup } from "../src/ActionPopup";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addUser,
  deleteUser,
  getActiveTenantId,
  listUsers,
  setActiveTenantId,
  setUserDisabled,
  updateUser,
  updateUserSubscription,
} from "../src/store";
import { fullResync, pullFromServer, useSyncedLoader } from "../src/sync";
import { ListSkeleton } from "../src/ListSkeleton";
import { apiCleanupUsers, apiGetSubscriptionPlans, apiPendingAdmins, plansForBiz, type PendingReason, type SubPlanInfo } from "../src/api";
import { fmtRupees, PlanPickerSheet } from "../src/PlanPickerSheet";
import type { User, UserPermissions, UserRole } from "../src/types";
import {
  ADMIN_PERMISSION_MODULES,
  DEFAULT_ADMIN_PERMISSIONS,
  bizDefaultPermissions,
  DEFAULT_SUPERVISOR_PERMISSIONS,
  SUBSCRIPTION_PLANS,
  adminCanGrant,
  clipSupervisorPermissions,
} from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { useAuth } from "../src/auth";
import { colors, radius, spacing, fieldLabelStyle } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { ActionSheet } from "../src/ActionSheet";
import { PrimaryFab, useFabCollapse } from "../src/PrimaryFab";
import { useToast } from "../src/Toast";
import { pickAvatarColor } from "../src/CustomerCard";
import {
  SubscriptionManager,
  summarizeSubscription,
} from "../src/SubscriptionManager";
import { PermissionModal, SENSITIVE_PERMISSIONS } from "../src/PermissionModal";
import { TenantBusinessCard } from "../src/TenantBusinessCard";
import { newPayInput, PaymentFields, payToApi, type PayInput } from "../src/PaymentFields";
import {
  matchesQuery,
  subBucket,
  UserSearchFilter,
  type SubFilter,
} from "../src/UserSearchFilter";

const fmtDmy = (d: Date) => fmtDate(d);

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

// Same business types + labels as the User Registration page.
const BIZ_TYPES = [
  { key: "vehicle_owner", label: "Vehicle Owner", icon: "🚛" },
  { key: "material_supplier", label: "Material Supplier", icon: "🏗️" },
  { key: "both", label: "Vehicle Owner + Material Supplier", icon: "🚛" },
];


export default function UsersScreen() {
  const insets = useSafeAreaInsets();
  const fab = useFabCollapse();
  const router = useRouter();
  const toast = useToast();
  const { user: me, refresh } = useAuth();
  const params = useLocalSearchParams<{ editId?: string; from?: string }>();
  const editId = params.editId;

  const [items, setItems] = useState<User[]>([]);
  const [userQuery, setUserQuery] = useState("");
  const [subFilter, setSubFilter] = useState<SubFilter>("all");
  // Server-verified pending Admins → why each is still pending.
  const [pendingFresh, setPendingFresh] = useState<Map<string, PendingReason> | null>(null);
  // Super Admin's selected Admin (tenant switcher) — null = all tenants.
  const [tenantId, setTenantId] = useState<string | null>(null);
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
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
    businessName?: string;
    businessType?: string;
    gmail?: string;
    plan?: string;
    payment?: string;
  }>({});
  // New-Admin fields (Super Admin → Add User → Role Admin) — same details
  // the self-Registration page collects.
  const [pin2, setPin2] = useState("");
  const [salary, setSalary] = useState("");
  const [bizName, setBizName] = useState("");
  const [bizType, setBizType] = useState("");
  const [bizPickerOpen, setBizPickerOpen] = useState(false);
  const [showPin2, setShowPin2] = useState(false);
  const [gmail, setGmail] = useState("");
  const [planKey, setPlanKey] = useState("");
  const [payIn, setPayIn] = useState<PayInput>(newPayInput());
  const [planOpen, setPlanOpen] = useState(false);
  const [plans, setPlans] = useState<SubPlanInfo[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const chosenPlan = plans.find((p) => p.key === planKey);
  const loadPlans = async () => {
    setPlansLoading(true);
    try {
      const r = await apiGetSubscriptionPlans();
      setPlans(r.plans || []);
    } catch {
      /* sheet shows retry */
    } finally {
      setPlansLoading(false);
    }
  };
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving...");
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
  // Super Admin reject-reason modal. When the Super Admin taps "Reject"
  // on a pending admin we don't flip the status immediately — we open
  // this modal first and ask them to type a short reason so the admin
  // sees it on their next sign-in attempt and knows what to fix.
  const [rejectModal, setRejectModal] = useState<{
    open: boolean;
    user?: User;
    reason: string;
    busy: boolean;
  }>({ open: false, reason: "", busy: false });
  useLoadingPopup(rejectModal.busy, "Rejecting...");

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    let list = await listUsers();
    const savedTenant = await getActiveTenantId();
    if (me?.role === "super_admin") {
      // Pending Admins come fresh from the server (it re-checks their
      // Razorpay payments) — never from the possibly stale local cache.
      try {
        const r = await apiPendingAdmins();
        const fresh = new Map(r.items.map((u) => [u.id, u.pendingReason as PendingReason]));
        setPendingFresh(fresh);
        const stale = list.some(
          (u) => u.role === "admin" && (u.status || "active") === "pending" && !fresh.has(u.id),
        );
        if (stale) {
          await pullFromServer().catch(() => {});
          list = await listUsers();
        }
      } catch {
        setPendingFresh(null); // offline → fall back to the cached status
      }
    }
    // A saved selection pointing to a deleted Admin is cleared so the
    // list never stays filtered to nobody.
    let tenant = savedTenant;
    if (tenant && !list.some((u) => u.id === tenant)) {
      await setActiveTenantId(null);
      tenant = null;
    }
    setTenantId(tenant);
    // sort: super_admin first, then admin, then supervisor. Within each by createdAt.
    const rank: Record<UserRole, number> = {
      super_admin: 0,
      admin: 1,
      supervisor: 2,
      driver: 3,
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
        setSalary(editing.monthlySalary ? String(editing.monthlySalary) : "");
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
        setFormOpen(true);
      }
    }
    setFirstLoadDone(true);
  }, [editId, me?.role]);

  // Ref on the main list ScrollView so we can jump-scroll to the top
  // whenever the user (Admin or Super Admin) taps "Edit" on a row. The
  // edit form is rendered above the list — without this, the tap looks
  // like it did nothing because the form is scrolled out of view.
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  const formScrollRef = useRef<KeyboardAwareScrollViewRef>(null);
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
    setPin2("");
    setSalary("");
    setBizName("");
    setBizType("");
    setGmail("");
    setPlanKey("");
    setPayIn(newPayInput());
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
    if (!editId && pin !== pin2) errs.pin2 = "PINs don't match";
    if (newAdminForm) {
      if (!bizName.trim()) errs.businessName = "Enter business name";
      if (!bizType) errs.businessType = "Select business type";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail.trim())) errs.gmail = "Enter a valid Gmail id";
      if (!chosenPlan) errs.plan = "Select a subscription plan";
      else {
        const pr = payToApi(payIn, chosenPlan.price);
        if (pr.error) errs.payment = pr.error;
      }
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      // Bring the first invalid field (top of the form) into view.
      formScrollRef.current?.scrollTo({ y: 0, animated: true });
      return;
    }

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
          ...(effectiveRole === "supervisor" ? { monthlySalary: parseFloat(salary) || 0 } : {}),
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
        } as any);
        toast.success(editingSuper ? "Super Admin updated" : "User updated");
      } else {
        const finalRole: UserRole = isAdmin ? "supervisor" : role;
        const created = await addUser({
          ...(newAdminForm
            ? {
                businessName: bizName.trim(),
                businessType: bizType,
                gmail: gmail.trim(),
                requestedPlan: planKey,
              }
            : {}),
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
          createdBy:
            isSuperAdmin && tenantId && finalRole === "supervisor"
              ? tenantId
              : me?.id,
        } as any);
        if (finalRole === "supervisor" && created?.id && parseFloat(salary) > 0) {
          await updateUser(created.id, { monthlySalary: parseFloat(salary) } as any);
        }
        // Super Admin-created Admins are active right away: the chosen
        // plan starts today (snapshot + history, "Created by Super Admin").
        if (newAdminForm && created?.id) {
          try {
            await updateUserSubscription(created.id, {
              action: "assign",
              plan: planKey,
              reason: "Created by Super Admin",
              ...(payToApi(payIn, chosenPlan?.price).body || {}),
            });
          } catch (e: any) {
            toast.show(
              `Admin added, but the plan could not be assigned: ${e?.message || "error"}. Assign it from Subscription.`,
              "error",
            );
          }
        }
        toast.success(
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
      // Edit opened from Supervisor Details → return there.
      if (editId && params.from === "sup" && router.canGoBack()) {
        router.back();
        return;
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
  // Super Admin creating a NEW Admin → also collect business, Gmail & plan.
  const newAdminForm = isSuperAdmin && !editId && role === "admin";

  // Admins only see supervisors they created (or legacy orphaned supervisors
  // whose createdBy was never set — usually from the pre-fix era). Super
  // Admin sees everyone EXCEPT pending admins (they show in the Pending
  // Approvals card) and driver-role users (they're managed from the Add
  // Driver form's "Enable Driver Login" toggle, not from Users mgmt).
  const visibleItems = useMemo(() => {
    if (isSuperAdmin && tenantId) {
      // Selected Admin → only THAT admin's own users (supervisors,
      // drivers, …). The admin itself, other admins and the Super Admin
      // never appear in this list.
      return items.filter(
        (u) =>
          u.id !== tenantId &&
          u.role !== "admin" &&
          u.role !== "super_admin" &&
          (u.createdBy === tenantId || (u as any).adminId === tenantId),
      );
    }
    if (isSuperAdmin) {
      return items.filter(
        (u) =>
          u.role !== "driver" &&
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
  }, [items, isSuperAdmin, isAdmin, me?.id, tenantId]);

  // Search + subscription filter (filter chips only for Super Admin's
  // all-tenants view — that's where subscriptions are managed).
  const showSubFilter = isSuperAdmin && !tenantId;
  const searched = useMemo(
    () => visibleItems.filter((u) => matchesQuery(u, userQuery)),
    [visibleItems, userQuery],
  );
  const subCounts = useMemo(() => {
    const c = { all: searched.length, free: 0, monthly: 0, six: 0, year: 0, three: 0, expired: 0 } as Record<SubFilter, number>;
    for (const u of searched) {
      const b = subBucket(u);
      if (b) c[b] += 1;
    }
    return c;
  }, [searched]);
  const listItems = useMemo(
    () =>
      !showSubFilter || subFilter === "all"
        ? searched
        : searched.filter((u) => subBucket(u) === subFilter),
    [searched, subFilter, showSubFilter],
  );

  const tenantAdmin =
    isSuperAdmin && tenantId ? items.find((u) => u.id === tenantId) || null : null;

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
        (u) =>
          u.role === "admin" &&
          (u.status || "active") === "pending" &&
          (!pendingFresh || pendingFresh.has(u.id)),
      ),
    [items, pendingFresh],
  );

  // Activation goes THROUGH the subscription manager: the Super Admin must
  // pick a plan first — saving a plan flips the status to "active" (see the
  // SubscriptionManager onChanged handler below). Closing the modal without
  // picking a plan leaves the admin pending.
  const activateAdmin = (u: User) => {
    setSubMgr({ open: true, user: u });
  };

  const rejectAdmin = (u: User) => {
    // Open the reason modal — the actual reject happens on submit.
    setRejectModal({
      open: true,
      user: u,
      reason: (u as any).rejectionReason || "",
      busy: false,
    });
  };

  const confirmRejectAdmin = async () => {
    const u = rejectModal.user;
    if (!u) return;
    const reason = rejectModal.reason.trim();
    if (!reason) {
      toast.show("Please type a short reason", "error");
      return;
    }
    setRejectModal((m) => ({ ...m, busy: true }));
    try {
      // Soft reject — keep the record for audit but block sign-in.
      // The reason is surfaced back to the admin on their next login
      // attempt (backend handles it) and shown here for Super Admin audit.
      await updateUser(u.id, {
        status: "rejected",
        disabled: true,
        rejectionReason: reason,
      } as any);
      await load();
      toast.show(`${u.name} rejected`);
      setRejectModal({ open: false, reason: "", busy: false });
    } catch (e: any) {
      toast.show(e?.message || "Could not reject", "error");
      setRejectModal((m) => ({ ...m, busy: false }));
    }
  };

  // "Un-reject" a previously rejected admin — flips status back to active
  // and re-enables the account so the admin can log in again. This is the
  // one-tap undo the Super Admin needs when they reject someone by mistake.
  const restoreAdmin = async (u: User) => {
    try {
      await updateUser(u.id, {
        status: "active",
        disabled: false,
        // Clear the old rejection note so it doesn't linger on the row.
        rejectionReason: "",
      } as any);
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
        title={isAdmin ? "Supervisors" : "Manage Users"}
        subtitle={isAdmin ? "Salary, attendance, advance & access" : "Each user signs in with their phone number and PIN"}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          ref={scrollRef}
          onScroll={fab.onScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + 96,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Dashboard stat cards */}
          {isSuperAdmin && tenantId ? (
            <>
              <TenantBusinessCard admin={tenantAdmin} />
              <View style={styles.statsRow}>
                <StatCard
                  label="Supervisors"
                  value={visibleItems.filter((u) => u.role === "supervisor").length}
                  icon="people"
                  tint={colors.success}
                  testID="stats-tenant-supervisors"
                />
                <StatCard
                  label="Drivers"
                  value={visibleItems.filter((u) => u.role === "driver").length}
                  icon="car"
                  tint={colors.brand}
                  testID="stats-tenant-drivers"
                />
                <StatCard
                  label="Total"
                  value={visibleItems.length}
                  icon="person"
                  tint={colors.info}
                  testID="stats-tenant-total"
                />
              </View>
            </>
          ) : isSuperAdmin ? (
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
                label="Supervisors"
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


          <Modal
            avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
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
                <KeyboardAwareScrollView
                  ref={formScrollRef}
                  bottomOffset={24}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: spacing.lg }}
                >
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              {isAdmin ? (editId ? "Edit Supervisor" : "Add Supervisor") : editId ? "Edit User" : "Add New User"}
            </Text>
            {isAdmin ? (
              <Text style={styles.cardSub}>Signs in with phone number &amp; 4-digit PIN</Text>
            ) : null}
            {!newAdminForm && !editingSuper && (isAdmin || role === "supervisor") ? <Text style={styles.formSection}>Basic Details</Text> : null}
            {/* Same inputs + design as the User Registration page
                (register-admin.tsx). Only Role & Permissions below are
                Super-Admin specific. */}
            {newAdminForm ? (
              <>
                <Field
                  testID="user-business"
                  icon="business-outline"
                  label="Name of Business *"
                  placeholder="Enter business name"
                  value={bizName}
                  onChangeText={(t) => {
                    setBizName(t);
                    setErrors((e) => ({ ...e, businessName: undefined }));
                  }}
                  autoCapitalize="words"
                  error={errors.businessName}
                />
                <SelectRow
                  testID="user-biztype"
                  icon="briefcase-outline"
                  label="Business Type *"
                  value={BIZ_TYPES.find((b) => b.key === bizType)?.label}
                  placeholder="Select your business type"
                  onPress={() => setBizPickerOpen(true)}
                  error={errors.businessType}
                />
              </>
            ) : null}
            <Field
              testID="user-name"
              icon="person-outline"
              label="Name *"
              placeholder={isAdmin ? "Supervisor full name" : "Enter full name"}
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
            />
            {newAdminForm ? (
              <Field
                testID="user-gmail"
                icon="mail-outline"
                label="Gmail Id *"
                placeholder="Enter your Gmail address"
                value={gmail}
                onChangeText={(t) => {
                  setGmail(t.trim());
                  setErrors((e) => ({ ...e, gmail: undefined }));
                }}
                autoCapitalize="none"
                keyboardType="email-address"
                error={errors.gmail}
              />
            ) : null}
            <Field
              testID="user-phone"
              icon="call-outline"
              label="Phone Number *"
              placeholder="10-digit mobile number"
              prefix="+91"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={10}
              error={errors.phone}
            />
            {newAdminForm ? (
              <SelectRow
                testID="user-plan"
                icon="ribbon-outline"
                label="Subscription Plan *"
                value={
                  chosenPlan
                    ? `${chosenPlan.displayName} · ${fmtRupees(chosenPlan.price)}`
                    : undefined
                }
                placeholder="Select subscription plan"
                onPress={() => {
                  if (!bizType) {
                    setErrors((e) => ({ ...e, businessType: "Select the business type first to see its plans" }));
                    return;
                  }
                  setPlanOpen(true);
                  if (!plans.length) loadPlans();
                }}
                error={errors.plan}
              />
            ) : null}
            {newAdminForm && chosenPlan ? (
              <>
                <Text style={styles.planDates} testID="user-plan-dates">
                  Start {fmtDmy(new Date())} · Expiry{" "}
                  {fmtDmy(new Date(Date.now() + (chosenPlan.days || 0) * 86_400_000))}
                </Text>
                <PaymentFields
                  testIDPrefix="user-pay"
                  value={payIn}
                  onChange={(v) => {
                    setPayIn(v);
                    setErrors((e) => ({ ...e, payment: undefined }));
                  }}
                  price={chosenPlan.price}
                />
                {errors.payment ? <Text style={styles.payErr}>{errors.payment}</Text> : null}
              </>
            ) : null}
            {!newAdminForm && !editingSuper && (isAdmin || role === "supervisor") ? <Text style={styles.formSection}>Login PIN</Text> : null}
            <View style={!editId ? styles.pinRow : undefined}>
            <View style={!editId ? styles.pinCol : undefined}>
            <Field
              testID="user-pin"
              icon="lock-closed-outline"
              label={editId ? "4-digit PIN" : "PIN *"}
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined }));
              }}
              placeholder={editId ? "Leave blank to keep current PIN" : "4 digits"}
              keyboardType="number-pad"
              secureTextEntry={!showPin}
              maxLength={4}
              error={errors.pin}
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
            </View>
            {editId && !pin ? (
              <Text style={styles.pinHint}>
                🔒 This user hasn&apos;t re-saved their PIN yet, so it
                isn&apos;t visible here. Type a new 4-digit PIN to reset
                it — the new one will be visible from now on.
              </Text>
            ) : null}
            {!editId ? (
              <View style={styles.pinCol}>
              <Field
                testID="user-pin2"
                icon="lock-closed-outline"
                label="Confirm PIN *"
                value={pin2}
                onChangeText={(t) => {
                  setPin2(t.replace(/[^\d]/g, "").slice(0, 4));
                  setErrors((e) => ({ ...e, pin2: undefined }));
                }}
                placeholder="Re-enter"
                keyboardType="number-pad"
                secureTextEntry={!showPin2}
                maxLength={4}
                error={errors.pin2}
                right={
                  <Pressable
                    testID="user-pin2-toggle"
                    onPress={() => setShowPin2((v) => !v)}
                    hitSlop={10}
                    style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                  >
                    <Ionicons
                      name={showPin2 ? "eye-off-outline" : "eye-outline"}
                      size={20}
                      color={colors.muted}
                    />
                  </Pressable>
                }
              />
              </View>
            ) : null}
            </View>
            {!newAdminForm && !editingSuper && (isAdmin || role === "supervisor") ? <Text style={styles.formSection}>Salary</Text> : null}
            {!editingSuper && (isAdmin || role === "supervisor") ? (
              <>
              <Field
                testID="user-salary"
                label="Monthly Salary"
                icon="cash-outline"
                prefix="₹"
                value={salary}
                onChangeText={(t) => setSalary(t.replace(/[^\d.]/g, ""))}
                keyboardType="decimal-pad"
                placeholder="0"
              />
              <Text style={styles.pinHint}>Absent days are cut from salary; half days by half.</Text>
              </>
            ) : null}
            {!isAdmin ? (
            <SelectRow
              testID="user-role"
              icon="shield-checkmark-outline"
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
            ) : null}

            {!newAdminForm && !editingSuper && (isAdmin || role === "supervisor") ? <Text style={styles.formSection}>Access</Text> : null}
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
                  testID="reset-biz-permissions"
                  onPress={() =>
                    setPermissions(
                      bizDefaultPermissions(
                        editId
                          ? items.find((x) => x.id === editId)?.businessType
                          : bizType,
                      ),
                    )
                  }
                  hitSlop={8}
                  style={{ alignSelf: "flex-start", paddingVertical: 6, marginBottom: 4 }}
                >
                  <Text style={{ color: colors.brandPrimary, fontWeight: "700", fontSize: 13 }}>
                    Reset to Business Type defaults
                  </Text>
                </Pressable>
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

          </View>
                </KeyboardAwareScrollView>
                <View style={[styles.formFooter, { paddingBottom: insets.bottom + spacing.sm }]}>
                  <View style={{ flex: 1 }}>
                    <Button testID="user-cancel-edit" label="Cancel" variant="secondary" onPress={reset} fullWidth singleLine />
                  </View>
                  <View style={{ flex: 2 }}>
                    <Button
                      testID="user-submit"
                      label={editId ? "Update" : me?.role === "super_admin" ? "Add User" : "Add Supervisor"}
                      onPress={onSubmit}
                      disabled={busy}
                      fullWidth
                      singleLine
                    />
                  </View>
                </View>
              </View>
            </View>
          </Modal>

          {/* Pending Admin approvals — Super Admin only. */}
          {isSuperAdmin ? (
            <Pressable
              testID="users-sub-plans"
              onPress={() => router.push("/subscription-plans" as any)}
              style={({ pressed }) => [styles.plansLink, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="pricetags-outline" size={16} color={colors.brandPrimary} />
              <Text style={styles.plansLinkText}>Subscription Plans & Prices</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.brandPrimary} />
            </Pressable>
          ) : null}
          {isSuperAdmin && !tenantId && pendingAdmins.length > 0 ? (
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
                  Pending Admins
                </Text>
                <View style={styles.pendingCountPill}>
                  <Text style={styles.pendingCountText}>
                    {pendingAdmins.length}
                  </Text>
                </View>
              </View>
              <Text style={styles.pendingHint}>
                Paid Admins activate automatically. Only &quot;Needs Approval&quot;
                Admins need your action.
              </Text>
              {pendingAdmins.map((u) => {
                const av = pickAvatarColor(u.name);
                const reason: PendingReason = pendingFresh?.get(u.id) || "approval_pending";
                const badge = PENDING_BADGE[reason];
                const needsApproval = reason === "approval_pending";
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
                        {u.gmail ? `  ${u.gmail}` : ""}
                      </Text>
                      {u.requestedPlan ? (
                        <Text
                          style={[styles.rowPhone, { color: colors.brandPrimary, fontWeight: "700" }]}
                          numberOfLines={1}
                          testID={`pending-plan-${u.id}`}
                        >
                          Plan: {u.requestedPlanName || SUBSCRIPTION_PLANS.find((p) => p.key === u.requestedPlan)?.label || u.requestedPlan}
                        </Text>
                      ) : null}
                      <View
                        testID={`pending-reason-${u.id}`}
                        style={[styles.reasonBadge, { backgroundColor: badge.bg }]}
                      >
                        <Text style={[styles.reasonBadgeText, { color: badge.fg }]}>
                          {badge.label}
                        </Text>
                      </View>
                      {!needsApproval ? (
                        <Pressable
                          testID={`pending-manual-activate-${u.id}`}
                          onPress={() => activateAdmin(u)}
                          hitSlop={6}
                        >
                          <Text style={styles.manualActivateText}>
                            Paid by cash/UPI? Activate manually
                          </Text>
                        </Pressable>
                      ) : null}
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
                      {needsApproval ? (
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
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>
          ) : null}

          <View style={styles.sectionHeader}>
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
              <Text style={styles.sectionTitle}>
                {tenantAdmin ? `${tenantAdmin.name}'s Users` : isAdmin ? "Supervisors" : "All Users"}
              </Text>
              <Text testID="users-count" style={styles.listCount}>
                {listItems.length === visibleItems.length
                  ? `(${visibleItems.length})`
                  : `${listItems.length} of ${visibleItems.length}`}
              </Text>
            </View>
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
          {visibleItems.length > 0 ? (
            <UserSearchFilter
              query={userQuery}
              onQuery={setUserQuery}
              filter={subFilter}
              onFilter={setSubFilter}
              counts={showSubFilter ? subCounts : null}
            />
          ) : null}
          {!firstLoadDone && visibleItems.length === 0 ? (
            <ListSkeleton rows={4} />
          ) : null}
          {visibleItems.length > 0 && listItems.length === 0 ? (
            <View testID="users-empty" style={styles.noMatch}>
              <Ionicons name="search-outline" size={28} color={colors.muted} />
              <Text style={styles.noMatchText}>No users match</Text>
              <Pressable
                testID="users-clear-filters"
                onPress={() => {
                  setUserQuery("");
                  setSubFilter("all");
                }}
                style={styles.refreshBtn}
              >
                <Text style={styles.refreshText}>Clear filters</Text>
              </Pressable>
            </View>
          ) : null}
          {listItems.map((u) => {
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
                onPress={() =>
                  u.role === "supervisor" && !isSuperAdmin
                    ? router.push(`/supervisor/${u.id}` as any)
                    : setRowSheet({ open: true, user: u })
                }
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
                    {isSuperAdmin && creator ? `  added by ${creator.name}` : ""}
                  </Text>
                  {isRejected && (u as any).rejectionReason ? (
                    <Text style={styles.rejectReasonLine} numberOfLines={2}>
                      ✕ {(u as any).rejectionReason}
                    </Text>
                  ) : null}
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
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      {!formOpen ? (
        <PrimaryFab
          testID="open-add-user"
          label={me?.role === "super_admin" ? "Add User" : "Add Supervisor"}
          onPress={() => {
            reset();
            // New supervisors start WITHOUT owner-level access.
            if (isAdmin) setPermissions({ ...DEFAULT_ADMIN_PERMISSIONS, ...Object.fromEntries(SENSITIVE_PERMISSIONS.map((k) => [k, false])) });
            setFormOpen(true);
          }}
          collapsed={fab.collapsed}
          bottom={insets.bottom + spacing.lg}
        />
      ) : null}

      {/* Business type picker — same sheet as the Registration page. */}
      <ActionSheet
        testID="user-biztype-sheet"
        visible={bizPickerOpen}
        onClose={() => setBizPickerOpen(false)}
        title="Select your business type"
        actions={BIZ_TYPES.map((b) => ({
          key: b.key,
          label: b.label,
          icon: b.icon,
          tone: bizType === b.key ? ("brand" as const) : ("default" as const),
          testID: `user-biztype-${b.key}`,
          onPress: () => {
            setBizType(b.key);
            // Features follow the Business Type (Super Admin can still
            // override in Admin Permissions below).
            setPermissions(bizDefaultPermissions(b.key));
            // Plans differ per Business Type — drop a plan of another type.
            const cur = plans.find((p) => p.key === planKey);
            if (cur?.businessType && cur.businessType !== b.key) setPlanKey("");
            setBizPickerOpen(false);
            setErrors((e) => ({ ...e, businessType: undefined }));
          },
        }))}
      />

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

      <ConfirmPopup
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

      {/* Reject reason modal. Lets the Super Admin type a short reason
          before an admin is marked rejected — the reason is surfaced
          back to the admin on their next sign-in so they know what
          to fix. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={rejectModal.open}
        transparent
        animationType="fade"
        onRequestClose={() =>
          !rejectModal.busy &&
          setRejectModal({ open: false, reason: "", busy: false })
        }
        testID="reject-reason-modal"
      >
        <View style={styles.formBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() =>
              !rejectModal.busy &&
              setRejectModal({ open: false, reason: "", busy: false })
            }
          />
          <View style={styles.formSheet}>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Reject {rejectModal.user?.name || "Admin"}?
              </Text>
              <Text style={styles.rejectReasonHint}>
                Type a short reason so{" "}
                {rejectModal.user?.name
                  ? `${rejectModal.user.name.split(" ")[0]}`
                  : "they"}{" "}
                knows what to fix. They&apos;ll see this on their next
                sign-in attempt.
              </Text>
              <Field
                testID="reject-reason-input"
                label="Reason"
                value={rejectModal.reason}
                onChangeText={(t) =>
                  setRejectModal((m) => ({ ...m, reason: t.slice(0, 160) }))
                }
                placeholder="Enter Reason"
                multiline
                autoFocus
                maxLength={160}
                labelStyle={styles.popupFieldLabel}
                inputWrapStyle={styles.popupFieldWrap}
                style={[styles.popupFieldInput, { minHeight: 72 }]}
              />
              <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm }}>
                <View style={{ flex: 1 }}>
                  <Button
                    testID="reject-reason-cancel"
                    label="Cancel"
                    variant="secondary"
                    onPress={() =>
                      setRejectModal({ open: false, reason: "", busy: false })
                    }
                    disabled={rejectModal.busy}
                    fullWidth
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    testID="reject-reason-confirm"
                    label={"Reject"}
                    variant="danger"
                    onPress={confirmRejectAdmin}
                    disabled={rejectModal.busy || !rejectModal.reason.trim()}
                    fullWidth
                  />
                </View>
              </View>
            </View>
          </View>
        </View>
      </Modal>
      <PlanPickerSheet
        visible={planOpen}
        plans={plansForBiz(plans, bizType)}
        loading={plansLoading}
        error={!plansLoading && !plans.length ? "Couldn't load plans." : undefined}
        onRetry={loadPlans}
        initial={planKey}
        onClose={() => setPlanOpen(false)}
        onSelect={(p) => {
          setPlanKey(p.key);
          setErrors((e) => ({ ...e, plan: undefined }));
          setPlanOpen(false);
        }}
      />
    </View>
  );
}

function roleLabelFor(r: UserRole): string {
  if (r === "super_admin") return "Super Admin";
  if (r === "admin") return "Admin";
  if (r === "driver") return "Driver";
  return "Supervisor";
}
function roleShort(r: UserRole): string {
  if (r === "super_admin") return "SUPER";
  if (r === "admin") return "ADMIN";
  if (r === "driver") return "DRIVER";
  return "SUPERVISOR";
}
function rolePillBg(r: UserRole): string {
  if (r === "super_admin") return "#FEF3C7";
  if (r === "admin") return colors.brandTertiary;
  if (r === "driver") return "#E0F2FE";
  return colors.successBg;
}
function rolePillFg(r: UserRole): string {
  if (r === "super_admin") return "#92400E";
  if (r === "admin") return colors.brand;
  if (r === "driver") return colors.info;
  return colors.success;
}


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

const PENDING_BADGE: Record<PendingReason, { label: string; bg: string; fg: string }> = {
  payment_pending: { label: "Payment Pending", bg: colors.warningBg, fg: colors.onSurface },
  payment_failed: { label: "Payment Failed / Link Expired", bg: colors.errorBg, fg: colors.error },
  plan_not_chosen: { label: "Plan Not Chosen", bg: colors.warningBg, fg: colors.onSurface },
  approval_pending: { label: "Needs Approval", bg: colors.successBg, fg: colors.onSurface },
};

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
  cardSub: { fontSize: 12, color: colors.muted, marginTop: -spacing.sm, marginBottom: spacing.sm },
  formSection: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  pinRow: { flexDirection: "row", gap: spacing.sm },
  pinCol: { flex: 1, minWidth: 0 },
  formFooter: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  forbid: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  forbidTitle: { fontSize: 14, color: colors.muted, textAlign: "center", paddingHorizontal: spacing.xl },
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
  popupFieldLabel: { ...fieldLabelStyle },
  popupFieldWrap: {
    borderRadius: 14,
  },
  popupFieldInput: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  listCount: { fontSize: 12, fontWeight: "700", color: colors.muted },
  planDates: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary, marginBottom: spacing.sm },
  payErr: { fontSize: 12, color: colors.error, marginTop: -spacing.sm, marginBottom: spacing.sm },
  noMatch: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xl },
  noMatchText: { fontSize: 14, fontWeight: "700", color: colors.onSurfaceSecondary },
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
  rejectReasonLine: {
    marginTop: 3,
    fontSize: 12,
    color: "#92400E",
    fontStyle: "italic",
    lineHeight: 16,
  },
  rejectReasonHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
    lineHeight: 16,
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
  plansLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    marginBottom: spacing.md,
  },
  plansLinkText: { flex: 1, color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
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
  reasonBadge: {
    alignSelf: "flex-start",
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  reasonBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  manualActivateText: {
    paddingVertical: 8,
    fontSize: 11,
    fontWeight: "700",
    color: colors.brandPrimary,
    textDecorationLine: "underline",
  },
  pendingRejectBtn: {
    minHeight: 44,
    justifyContent: "center",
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
    minHeight: 44,
    justifyContent: "center",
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
    marginBottom: spacing.lg,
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
  pinHint: {
    fontSize: 12,
    color: colors.muted,
    lineHeight: 17,
    marginTop: -8,
    marginBottom: 8,
    paddingHorizontal: 2,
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
