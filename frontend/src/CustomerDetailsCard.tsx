import { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { colors, radius, spacing } from "./theme";
import { useToast } from "./Toast";
import type { Customer } from "./types";

/** One rule for GST vs Non-GST everywhere: the Customer Type field, or —
 *  for legacy / imported customers without it — whether a GSTIN is saved. */
export function isGstCustomer(c?: Pick<Customer, "customerType" | "gstin"> | null): boolean {
  if (!c) return false;
  return c.customerType != null ? c.customerType === "gst" : !!(c.gstin || "").trim();
}

/** Collapsible Customer Details card for the Ledger page. Collapsed it shows
 *  one line (phone · GST badge); expanded it lists GSTIN, address and site. */
export function CustomerDetailsCard({
  customer,
  onEdit,
}: {
  customer: Customer;
  onEdit?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const isGst = isGstCustomer(customer);
  const phone = (customer.phone || "").trim();
  const gstin = (customer.gstin || "").trim();
  const address = (customer.address || "").trim();
  const ledgerName = (customer.ledgerName || "").trim();
  const hasSite = customer.siteLat != null && customer.siteLng != null;

  const copy = async (v: string, what: string) => {
    await Clipboard.setStringAsync(v);
    toast.show(`${what} copied`, "success");
  };
  const openSite = () => {
    const q = `${customer.siteLat},${customer.siteLng}`;
    Linking.openURL(
      Platform.OS === "ios"
        ? `http://maps.apple.com/?q=${q}`
        : `https://www.google.com/maps/search/?api=1&query=${q}`,
    );
  };

  return (
    <View style={styles.card} testID="ledger-details-card">
      <Pressable
        testID="ledger-details-toggle"
        onPress={() => setOpen((o) => !o)}
        style={styles.head}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="person-circle-outline" size={20} color={colors.brandPrimary} />
        <View style={styles.headText}>
          <Text style={styles.title} numberOfLines={1}>Customer Details</Text>
          <Text style={styles.sub} numberOfLines={1}>{phone || "No phone on file"}</Text>
        </View>
        <View style={[styles.badge, isGst ? styles.badgeGst : styles.badgeNon]}>
          <Text style={[styles.badgeText, { color: isGst ? colors.brandPrimary : colors.muted }]}>
            {isGst ? "GST" : "NON-GST"}
          </Text>
        </View>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>

      {open ? (
        <View style={styles.body}>
          <Row icon="person-outline" label={isGst ? "Customer Display Name" : "Customer Name"} value={customer.name} />
          <Row icon="call-outline" label="Phone" value={phone || "—"}>
            {phone ? (
              <IconBtn testID="ledger-details-call" icon="call" onPress={() => Linking.openURL(`tel:${phone}`)} />
            ) : null}
          </Row>
          {isGst || gstin ? (
            <Row icon="document-text-outline" label="GSTIN" value={gstin || "—"} mono>
              {gstin ? (
                <IconBtn testID="ledger-details-copy-gstin" icon="copy-outline" onPress={() => copy(gstin, "GSTIN")} />
              ) : null}
            </Row>
          ) : null}
          {ledgerName ? (
            <Row icon="business-outline" label="Business / Ledger Name" value={ledgerName}>
              <IconBtn testID="ledger-details-copy-ledger" icon="copy-outline" onPress={() => copy(ledgerName, "Ledger Name")} />
            </Row>
          ) : null}
          <Row icon="location-outline" label="Address" value={address || "—"}>
            {address ? (
              <IconBtn testID="ledger-details-copy-address" icon="copy-outline" onPress={() => copy(address, "Address")} />
            ) : null}
          </Row>
          {hasSite ? (
            <Row icon="map-outline" label="Site Location" value="Saved pin">
              <IconBtn testID="ledger-details-open-site" icon="navigate-outline" onPress={openSite} />
            </Row>
          ) : null}
          {onEdit ? (
            <Pressable testID="ledger-details-edit" onPress={onEdit} style={styles.editBtn} hitSlop={4}>
              <Ionicons name="create-outline" size={16} color={colors.brandPrimary} />
              <Text style={styles.editText}>Edit Customer</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function Row({
  icon,
  label,
  value,
  mono,
  children,
}: {
  icon: string;
  label: string;
  value: string;
  mono?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.row}>
      <Ionicons name={icon as any} size={16} color={colors.muted} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[styles.rowValue, mono && { letterSpacing: 0.5 }]} selectable>
          {value}
        </Text>
      </View>
      {children}
    </View>
  );
}

function IconBtn({ icon, onPress, testID }: { icon: string; onPress: () => void; testID: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={styles.iconBtn} hitSlop={4}>
      <Ionicons name={icon as any} size={16} color={colors.brandPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    overflow: "hidden",
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 44,
  },
  headText: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 6 },
  title: { fontSize: 13.5, fontWeight: "800", color: colors.onSurface, flexShrink: 1 },
  sub: { fontSize: 12, color: colors.muted, fontWeight: "500", flexShrink: 0 },
  badge: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2, borderWidth: 1 },
  badgeGst: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  badgeNon: { borderColor: colors.border, backgroundColor: colors.surfaceTertiary },
  badgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.3 },
  body: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: 4,
  },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 6 },
  rowLabel: { fontSize: 10.5, fontWeight: "700", color: colors.muted, letterSpacing: 0.3, textTransform: "uppercase" },
  rowValue: { fontSize: 13, color: colors.onSurface, fontWeight: "600", marginTop: 1, lineHeight: 18 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  editBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 44,
    marginTop: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  editText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
});
