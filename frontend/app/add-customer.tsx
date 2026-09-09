import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addCustomer, getCustomer, updateCustomer } from "../src/store";
import { setLastAdded } from "../src/pickerHints";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";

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
  const [opening, setOpening] = useState("");
  const [advance, setAdvance] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const c = await getCustomer(params.editId!);
      if (!c) return;
      setName(c.name);
      setPhone(c.phone || "");
      setAddress(c.address || "");
      setOpening(c.openingBalance != null ? String(c.openingBalance) : "");
      setAdvance(c.advancePayment != null ? String(c.advancePayment) : "");
    })();
  }, [params.editId]);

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
        await updateCustomer(params.editId, payload);
        toast.success("Customer updated successfully");
      } else {
        const created = await addCustomer(payload);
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
});
