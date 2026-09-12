import { useRouter } from "expo-router";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { signOut } from "../src/store";
import { hasAccess, useAuth } from "../src/auth";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";

export default function ManageScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user: me, refresh: refreshAuth } = useAuth();

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Manage" subtitle="Everything in one place" />
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingTop: spacing.md,
          paddingBottom: insets.bottom + spacing.xl,
        }}
      >
        <Row
          icon="👤"
          label="My Profile"
          hint="Update your name, phone & PIN"
          testID="manage-profile"
          onPress={() => router.push("/profile")}
        />
        {hasAccess(me, "canAccessMaterials") ? (
          <Row
            icon="▤"
            label="Materials"
            hint="Add/manage material types"
            testID="manage-materials"
            onPress={() => router.push("/add-material")}
          />
        ) : null}
        {hasAccess(me, "canAccessVehicles") ? (
          <Row
            icon="⛟"
            label="Vehicles"
            hint="Add/manage vehicle numbers"
            testID="manage-vehicles"
            onPress={() => router.push("/add-vehicle")}
          />
        ) : null}
        {hasAccess(me, "canAccessDrivers") ? (
          <Row
            icon="🚚"
            label="Drivers"
            hint="Add/manage driver names"
            testID="manage-drivers"
            onPress={() => router.push("/add-driver")}
          />
        ) : null}
        {hasAccess(me, "canAccessDrivers") && hasAccess(me, "canViewDashboardAnalytics") ? (
          <Row
            icon="📈"
            label="Driver Performance"
            hint="See trips, revenue & profit per driver"
            testID="manage-driver-performance"
            onPress={() => router.push("/driver-performance")}
          />
        ) : null}
        {hasAccess(me, "canAccessDrivers") ? (
          <Row
            icon="🗓"
            label="Attendance"
            hint="Mark daily driver attendance"
            testID="manage-attendance"
            onPress={() => router.push("/attendance")}
          />
        ) : null}
        {hasAccess(me, "canAccessExpenses") ? (
          <Row
            icon="💸"
            label="Expenses"
            hint="Track daily overheads"
            testID="manage-expenses"
            onPress={() => router.push("/add-expense")}
          />
        ) : null}
        {hasAccess(me, "canAccessQuotesInvoices") ? (
          <Row
            icon="📄"
            label="Quotes & Invoices"
            hint="History · Re-open · Edit · Delete"
            testID="manage-quotes"
            onPress={() => router.push("/quotes-history")}
          />
        ) : null}
        {hasAccess(me, "canAccessReports") ? (
          <Row
            icon="🧾"
            label="Purchase Bills"
            hint="Track GSTR-2B & return filing status"
            testID="manage-purchase-bills"
            onPress={() => router.push("/purchase-bills")}
          />
        ) : null}
        <Row
          icon="☁︎"
          label="Data Backup"
          hint="Export all data to a JSON file"
          testID="manage-backup"
          onPress={() => router.push("/backup")}
        />
        {me?.role === "super_admin" ||
        (me?.role === "admin" && hasAccess(me, "canManageSupervisors")) ? (
          <Row
            icon="👥"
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
        {me?.role !== "supervisor" ? (
          <Row
            icon="💰"
            label="Supervisor Advances"
            hint="Give cash advances · track daily expenses"
            testID="manage-advances"
            onPress={() => router.push("/supervisor-advances")}
          />
        ) : null}
        {me?.role !== "supervisor" && hasAccess(me, "canEditBranding") ? (
          <Row
            icon="🏢"
            label="Business Settings"
            hint="Name · Logo · GST · Bank details"
            testID="manage-business"
            onPress={() => router.push("/business-settings")}
          />
        ) : null}
        <Row
          icon="⎋"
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
      </ScrollView>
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
}: {
  icon: string;
  label: string;
  hint: string;
  testID?: string;
  onPress: () => void;
  danger?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
    >
      <View
        style={[
          styles.icon,
          {
            backgroundColor: danger ? "#FEE2E2" : colors.brandSecondary,
          },
        ]}
      >
        <Text
          style={[
            styles.iconText,
            { color: danger ? colors.error : colors.onBrandSecondary },
          ]}
        >
          {icon}
        </Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={[
            styles.label,
            danger && { color: colors.error },
          ]}
        >
          {label}
        </Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Text style={styles.chev}>›</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  iconText: { fontSize: 18, fontWeight: "800" },
  label: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  hint: { fontSize: 12, color: colors.muted, marginTop: 2, fontWeight: "600" },
  chev: { color: colors.muted, fontSize: 24, marginLeft: 8, lineHeight: 24 },
});
