import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addCustomer,
  getCustomer,
  listAdmins,
  updateCustomer,
} from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import type { User } from "../src/types";
import {
  openAppSettings,
  PermissionSettingsError,
  pickPhoneContact,
} from "../src/pickPhoneContact";
import Ionicons from "@react-native-vector-icons/ionicons";

type Errors = Partial<Record<"name" | "phone", string>>;

export default function AddCustomerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ editId?: string }>();
  const editing = !!params.editId;

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [opening, setOpening] = useState("");
  const [advance, setAdvance] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const { user: me } = useAuth();
  const isSuperAdmin = me?.role === "super_admin";
  const [admins, setAdmins] = useState<User[]>([]);
  const [ownerAdminId, setOwnerAdminId] = useState<string | null>(null);
  const [showOwnerPicker, setShowOwnerPicker] = useState(false);

  useEffect(() => {
    if (!isSuperAdmin) return;
    (async () => {
      setAdmins(await listAdmins());
    })();
  }, [isSuperAdmin]);

  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const c = await getCustomer(params.editId!);
      if (!c) return;
      setName(c.name);
      setPhone(c.phone || "");
      setAddress(c.address || "");
      setGstin(c.gstin || "");
      setOpening(c.openingBalance != null ? String(c.openingBalance) : "");
      setAdvance(c.advancePayment != null ? String(c.advancePayment) : "");
      setOwnerAdminId(c.adminId || null);
    })();
  }, [params.editId]);

  const onPickContact = async () => {
    try {
      const c = await pickPhoneContact();
      setPhone(c.phone);
      // Auto-fill the customer name only when the user hasn't typed
      // anything yet — never overwrite what they've already entered.
      if (!name.trim() && c.name) setName(c.name);
      if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
      toast.success(`Imported ${c.name || "contact"}`);
    } catch (err: any) {
      if (err instanceof PermissionSettingsError) {
        Alert.alert(
          "Contacts blocked",
          err.message,
          [
            { text: "Not now", style: "cancel" },
            { text: "Open Settings", onPress: () => openAppSettings() },
          ],
          { cancelable: true },
        );
        return;
      }
      toast.show(err?.message || "Couldn't pick a contact.", "info");
    }
  };

  const onSave = async () => {
    const e: Errors = {};
    if (!name.trim()) e.name = "Customer name is required";
    if (phone && !/^\d{10}$/.test(phone))
      e.phone = "Phone must be exactly 10 digits";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setSaving(true);
    try {
      const openingBalance = opening ? parseFloat(opening) : undefined;
      const advancePayment = advance ? parseFloat(advance) : undefined;
      const payload = {
        name,
        phone,
        address,
        gstin: gstin.trim().toUpperCase() || undefined,
        openingBalance:
          openingBalance != null && !isNaN(openingBalance) && openingBalance !== 0
            ? openingBalance
            : undefined,
        advancePayment:
          advancePayment != null && !isNaN(advancePayment) && advancePayment !== 0
            ? advancePayment
            : undefined,
      };
      if (editing && params.editId) {
        await updateCustomer(params.editId, {
          ...payload,
          // Only super admin may reassign a customer to a different tenant.
          ...(isSuperAdmin ? { adminId: ownerAdminId || undefined } : {}),
        });
        toast.success("Customer updated successfully");
      } else {
        // Super admin may explicitly choose the owner Admin. Otherwise the
        // caller's current tenant scope is used automatically.
        const created = await addCustomer(
          isSuperAdmin && ownerAdminId
            ? { ...payload, adminIdOverride: ownerAdminId }
            : payload,
        );
        setLastAdded("customer", created.id);
        toast.success("Customer added successfully");
      }
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Customer" : "New Customer"}
        subtitle={editing ? "Update customer details" : "Add a new client"}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 120 }}
          keyboardShouldPersistTaps="handled"
        >
          {isSuperAdmin ? (
            <SelectRow
              testID="add-customer-owner"
              label="Owner Admin"
              placeholder="All Tenants (unassigned)"
              value={
                ownerAdminId
                  ? admins.find((a) => a.id === ownerAdminId)?.name ||
                    "Unknown admin"
                  : ""
              }
              onPress={() => setShowOwnerPicker(true)}
            />
          ) : null}
          <Field
            testID="add-customer-name"
            label="Customer Name"
            placeholder="Enter customer name"
            value={name}
            onChangeText={(t) => {
              setName(t);
              if (errors.name) setErrors((p) => ({ ...p, name: undefined }));
            }}
            autoFocus={!editing}
            error={errors.name}
          />
          <Field
            testID="add-customer-phone"
            label="Phone Number"
            placeholder="10-digit mobile number"
            value={phone}
            onChangeText={(t) => {
              setPhone(t.replace(/\D/g, "").slice(0, 10));
              if (errors.phone) setErrors((p) => ({ ...p, phone: undefined }));
            }}
            keyboardType="phone-pad"
            maxLength={10}
            mono
            error={errors.phone}
            right={
              <Pressable
                testID="add-customer-pick-contact"
                onPress={onPickContact}
                style={({ pressed }) => [
                  styles.contactBtn,
                  pressed && { opacity: 0.85 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Pick from Contacts"
                hitSlop={8}
              >
                <Ionicons name="person-circle" size={22} color="#FFFFFF" />
              </Pressable>
            }
          />
          <Field
            testID="add-customer-address"
            label="Address (optional)"
            placeholder="Street, area, city, pincode"
            value={address}
            onChangeText={setAddress}
            multiline
            numberOfLines={3}
            style={{ minHeight: 76, textAlignVertical: "top" }}
          />
          <Field
            testID="add-customer-gstin"
            label="GSTIN (optional)"
            placeholder="e.g. 36AAACK8655L1Z1 — auto-fills on invoices"
            value={gstin}
            onChangeText={(t) => setGstin(t.toUpperCase())}
            autoCapitalize="characters"
            maxLength={15}
            mono
          />
          <Field
            testID="add-customer-opening"
            label="Opening Balance (optional)"
            placeholder="Amount customer already owes"
            value={opening}
            onChangeText={setOpening}
            keyboardType="decimal-pad"
            mono
          />
          <Field
            testID="add-customer-advance"
            label="Advance Payment (optional)"
            placeholder="Amount customer already paid"
            value={advance}
            onChangeText={setAdvance}
            keyboardType="decimal-pad"
            mono
          />
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-customer-save"
            label={saving ? "Saving..." : editing ? "Update Customer" : "Save Customer"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>
      {isSuperAdmin ? (
        <PickerModal
          visible={showOwnerPicker}
          onClose={() => setShowOwnerPicker(false)}
          title="Assign to Admin"
          emptyText="No Admin users yet. Create one from Manage → Users."
          options={[
            { id: "__none__", label: "All Tenants (unassigned)" },
            ...admins.map((a) => ({ id: a.id, label: a.name, hint: a.phone })),
          ]}
          onSelect={(id) => setOwnerAdminId(id === "__none__" ? null : id)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  phoneRow: {
    // (legacy) previously used to sit the Contacts button beside
    // the input; the button now lives INSIDE the field via the
    // Field's `right` slot, so this row style is unused. Kept as a
    // no-op to avoid re-plumbing the JSX.
    flexDirection: "row",
    alignItems: "flex-end",
    gap: spacing.sm,
  },
  contactBtn: {
    // Icon-only circular button that sits inside the phone Field's
    // right slot. Matching the eye-toggle style used elsewhere.
    alignItems: "center",
    justifyContent: "center",
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.brandPrimary,
    marginLeft: spacing.xs,
  },
  contactBtnText: {
    // No longer rendered — kept so any old imports don't break.
    display: "none",
  },
});
