import { appAlert } from "../src/ActionPopup";
import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import { clearAllBillPhotos, getStorageUsage, signOut } from "../src/store";
import { hasAccess, useAuth } from "../src/auth";
import { ScreenHeader } from "../src/ScreenHeader";
import { useToast } from "../src/Toast";
import { colors, radius, spacing } from "../src/theme";
import { PickerModal } from "../src/Picker";
import { LANGS, setLang, useLang, type Lang } from "../src/i18n";

export default function ManageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user: me, refresh: refreshAuth } = useAuth();
  const toast = useToast();
  const lang = useLang();
  const [langOpen, setLangOpen] = useState(false);

  // --- Storage health ---
  const [storage, setStorage] = useState<{
    usedBytes: number;
    limitBytes: number;
    top?: { key: string; bytes: number };
  }>({ usedBytes: 0, limitBytes: 5 * 1024 * 1024 });

  const loadStorage = useCallback(async () => {
    try {
      const u = await getStorageUsage();
      setStorage({
        usedBytes: u.usedBytes,
        limitBytes: u.limitBytes,
        top: u.byKey[0],
      });
    } catch {
      /* noop */
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStorage();
    }, [loadStorage]),
  );

  const pct = Math.min(
    100,
    Math.round((storage.usedBytes / storage.limitBytes) * 100),
  );
  const tone: "ok" | "warn" | "danger" =
    pct < 60 ? "ok" : pct < 85 ? "warn" : "danger";
  const barBg =
    tone === "ok" ? "#DCFCE7" : tone === "warn" ? "#FEF3C7" : "#FEE2E2";
  const barFill =
    tone === "ok" ? colors.success : tone === "warn" ? "#B45309" : colors.error;
  const chipBg =
    tone === "ok"
      ? colors.successBg
      : tone === "warn"
        ? "#FEF3C7"
        : colors.errorBg;
  const chipFg =
    tone === "ok" ? colors.success : tone === "warn" ? "#B45309" : colors.error;

  const onFreeSpace = () => {
    appAlert(
      "Free up space",
      "This removes every saved bill photo across your trips. Trip amounts and details stay intact — only the attached photos are cleared. Continue?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear all bill photos",
          style: "destructive",
          onPress: async () => {
            try {
              const removed = await clearAllBillPhotos();
              toast.success(
                removed > 0
                  ? `Removed ${removed} bill photo${removed === 1 ? "" : "s"}`
                  : "No bill photos to remove",
              );
              await loadStorage();
            } catch (e: any) {
              toast.error(e?.message || "Couldn't clear photos");
            }
          },
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Manage" subtitle="Vehicles, materials, users & app settings" />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        <Pressable
          testID="manage-profile"
          onPress={() => router.push("/profile")}
          style={({ pressed }) => [styles.profileCard, pressed && { opacity: 0.9 }]}
        >
          <View style={styles.profileAvatar}>
            <Text style={styles.profileAvatarText}>
              {(me?.name || "?").trim().charAt(0).toUpperCase()}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.label} numberOfLines={1}>{me?.name || "My Profile"}</Text>
            <Text style={styles.hint} numberOfLines={1}>
              {(me?.role || "").replace("_", " ").toUpperCase()} · View profile
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        <Group title="MASTER DATA">
        {hasAccess(me, "canAccessMaterials") ? (
          <Row
            icon="cube-outline"
            label="Materials"
            hint="Add & edit material types"
            testID="manage-materials"
            onPress={() => router.push("/add-material")}
          />
        ) : null}
        {hasAccess(me, "canAccessVehicles") ? (
          <Row
            icon="bus-outline"
            label="Vehicles"
            hint="Add & edit vehicle numbers"
            testID="manage-vehicles"
            onPress={() => router.push("/add-vehicle")}
          />
        ) : null}
        {hasAccess(me, "canAccessVehicles") ? (
          <Row
            icon="location-outline"
            label="Loading Points"
            hint="Save quarries/plants with GPS pin"
            testID="manage-loading-points"
            onPress={() => router.push("/add-loading-point")}
          />
        ) : null}
        </Group>
        <Group title="DRIVERS & STAFF">
        {hasAccess(me, "canAccessDrivers") ? (
          <Row
            icon="car-outline"
            label="Drivers"
            hint="Drivers · Attendance · Performance"
            testID="manage-drivers"
            onPress={() => router.push("/drivers")}
          />
        ) : null}
        {hasAccess(me, "canAccessDrivers") ? (
          <Row
            icon="cash-outline"
            label="Driver Daily Bhatta"
            hint="Daily bhatta · Pending & paid"
            testID="manage-driver-allowances"
            onPress={() => router.push("/driver-allowances")}
          />
        ) : null}
        {me?.role === "super_admin" ||
        (me?.role === "admin" && hasAccess(me, "canManageSupervisors")) ? (
          <Row
            icon="people-outline"
            label="Users"
            hint={
              me?.role === "super_admin"
                ? "Add Admins & Supervisors"
                : "Manage your Supervisors"
            }
            testID="manage-users"
            onPress={() => router.push("/users")}
          />
        ) : null}
        </Group>
        <Group title="BILLING & GST">
        {/* Quotation and Invoice are two SEPARATE features — never merge
            them (client request, Oct 2026). Each gets its own Manage row
            pointing at its own dedicated page. The old combined
            "Quotes & Invoices" row (/quotes-history) is gone from here. */}
        {hasAccess(me, "canAccessQuotesInvoices") ? (
          <Row
            icon="document-text-outline"
            label="Quotation"
            hint="Quotes — history, re-open, edit, delete"
            testID="manage-quotes"
            onPress={() => router.push("/quotes")}
          />
        ) : null}
        {hasAccess(me, "canAccessQuotesInvoices") ? (
          <Row
            icon="documents-outline"
            label="Invoice"
            hint="Invoices — history, re-open, edit, delete"
            testID="manage-invoices"
            onPress={() => router.push("/invoices")}
          />
        ) : null}
        {hasAccess(me, "canAccessReports") ? (
          <Row
            icon="calculator-outline"
            label="GST Statement"
            hint="Monthly GSTR-1 sales statement & PDF"
            testID="manage-gst-statement"
            onPress={() => router.push("/gst-statement")}
          />
        ) : null}
        {hasAccess(me, "canAccessReports") ? (
          <Row
            icon="receipt-outline"
            label="Invoice Tracker"
            hint="Vendor invoices pending, received & filed"
            testID="manage-purchase-bills"
            onPress={() => router.push("/purchase-bills")}
          />
        ) : null}
        </Group>
        <Group title="MONEY & REPORTS">
        {hasAccess(me, "canAccessExpenses") ? (
          <Row
            icon="wallet-outline"
            label="Expenses"
            hint="Track daily overheads"
            testID="manage-expenses"
            onPress={() => router.push("/add-expense")}
          />
        ) : null}
        {/* Customer Reports — moved here from the Home quick-actions
            grid (client request, Oct 2026). Same /customer-report
            target, same visibility (no gate, exactly as before). */}
        <Row
          icon="bar-chart-outline"
          label="Reports"
          hint="Customer statement & report"
          testID="manage-reports"
          onPress={() => router.push("/customer-report")}
        />
        {/* Monthly Expense Report — per-driver bhatta + expense roll-up
            for a chosen month, shareable as PDF (client request, Oct
            2026). */}
        <Row
          icon="trending-up-outline"
          label="Monthly Expense Report"
          hint="Bhatta + driver expenses, month-wise"
          testID="manage-monthly-expense"
          onPress={() => router.push("/monthly-expense-report")}
        />
        {hasAccess(me, "canAccessVehicles") && hasAccess(me, "canViewDashboardAnalytics") ? (
          <Row
            icon="bar-chart-outline"
            label="Vehicle ROI"
            hint="Per-truck profit, cost & idle days"
            testID="manage-vehicle-roi"
            onPress={() => router.push("/vehicle-roi")}
          />
        ) : null}
        </Group>
        <Group title="SETTINGS & DATA">
        {/* Supervisor Advances row removed from Manage per user request
            (Oct 2026) — the Home page entry points stay untouched. */}
        {me?.role !== "supervisor" && hasAccess(me, "canEditBranding") ? (
          <Row
            icon="business-outline"
            label="Business Settings"
            hint="Name · Logo · GST · Bank"
            testID="manage-business"
            onPress={() => router.push("/business-settings")}
          />
        ) : null}
        <Row
          icon="language-outline"
          label="Language"
          hint="App language"
          value={LANGS.find((l) => l.id === lang)?.label}
          testID="manage-language"
          onPress={() => setLangOpen(true)}
        />
        <Row
          icon="cloud-outline"
          label="Data Backup"
          hint="Export all data to a JSON file"
          testID="manage-backup"
          onPress={() => router.push("/backup")}
        />
        </Group>
        {/* Storage Health */}
        <View style={styles.storageCard} testID="manage-storage-card">
          <View style={styles.storageHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.storageLabel}>Device Storage</Text>
              <Text style={styles.storageSub}>
                {formatBytes(storage.usedBytes)} of {formatBytes(storage.limitBytes)} used
                {storage.top && storage.top.bytes > 0
                  ? ` · Largest: ${prettyKey(storage.top.key)}`
                  : ""}
              </Text>
            </View>
            <View style={[styles.chip, { backgroundColor: chipBg }]}>
              <Text style={[styles.chipText, { color: chipFg }]}>{pct}%</Text>
            </View>
          </View>
          <View style={[styles.bar, { backgroundColor: barBg }]}>
            <View
              style={[
                styles.barFill,
                { width: `${pct}%`, backgroundColor: barFill },
              ]}
            />
          </View>
          {pct >= 60 ? (
            <Pressable
              testID="manage-free-space"
              onPress={onFreeSpace}
              style={({ pressed }) => [
                styles.freeBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.freeBtnText}>Free up space</Text>
            </Pressable>
          ) : null}
        </View>

        <Group>
        <Row
          icon="log-out-outline"
          label={me ? `Sign out (${me.name})` : "Sign out"}
          hint="Switch to another account"
          testID="manage-signout"
          danger
          onPress={async () => {
            await signOut();
            await refreshAuth();
            router.replace("/login");
          }}
        />
        </Group>
      </ScrollView>
      <PickerModal
        testID="language-sheet"
        visible={langOpen}
        onClose={() => setLangOpen(false)}
        title="Language / భాష"
        selectedId={lang}
        options={LANGS.map((l) => ({ id: l.id, label: l.label, ...(l.id !== "en" ? { hint: l.hint } : {}) }))}
        onSelect={(id) => {
          if (id === lang) return;
          setLang(id as Lang);
          toast.success("Language changed");
        }}
      />
    </View>
  );
}

/** One white card per group; rows split by hairline dividers. */
function Group({ title, children }: { title?: string; children: React.ReactNode }) {
  const items = React.Children.toArray(children).filter(Boolean);
  if (items.length === 0) return null;
  return (
    <View style={{ marginBottom: spacing.md }}>
      {title ? <Text style={styles.groupTitle}>{title}</Text> : null}
      <View style={styles.groupCard}>
        {items.map((child, i) => (
          <View key={i}>
            {i > 0 ? <View style={styles.divider} /> : null}
            {child}
          </View>
        ))}
      </View>
    </View>
  );
}

function Row({
  icon,
  label,
  hint,
  testID,
  onPress,
  danger,
  value,
}: {
  icon: string;
  label: string;
  hint: string;
  testID?: string;
  onPress: () => void;
  danger?: boolean;
  /** Current value shown before the chevron (e.g. selected language). */
  value?: string;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSecondary }]}
    >
      <View
        style={[
          styles.icon,
          {
            backgroundColor: danger ? colors.errorBg : colors.brandTertiary,
          },
        ]}
      >
        <Ionicons
          name={icon as any}
          size={18}
          color={danger ? colors.error : colors.brand}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            danger && { color: colors.error },
          ]}
        >
          {label}
        </Text>
        <Text style={styles.hint} numberOfLines={1}>{hint}</Text>
      </View>
      {value ? <Text style={styles.rowValue} numberOfLines={1}>{value}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.muted} />
    </Pressable>
  );
}

// Format bytes as "X.X MB" / "X KB" for the storage chip.
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Turn "gsm:trips" → "Trips" for a friendlier hint label.
function prettyKey(k: string): string {
  const cleaned = k.replace(/^gsm:/, "").replace(/_/g, " ");
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

const styles = StyleSheet.create({
  rowValue: { fontSize: 13, fontWeight: "700", color: colors.brand, marginRight: 2 },
  storageCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  storageHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  storageLabel: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  storageSub: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginLeft: 8,
  },
  chipText: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  bar: {
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  barFill: {
    height: "100%",
    borderRadius: 4,
  },
  freeBtn: {
    marginTop: spacing.sm + 2,
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  freeBtnText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.3,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 56,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  groupTitle: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    color: colors.muted,
    marginBottom: spacing.xs + 2,
    marginLeft: spacing.xs,
    textTransform: "uppercase",
  },
  groupCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: 64 },
  profileCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg,
  },
  profileAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  profileAvatarText: { fontSize: 18, fontWeight: "800", color: colors.brand },
  icon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  hint: { fontSize: 12, color: colors.muted, marginTop: 1, fontWeight: "500" },
});
