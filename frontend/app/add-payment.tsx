import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { addPayment, listCustomers } from "../src/store";
import type { Customer } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";

export default function AddPaymentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ customerId?: string }>();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(
    params.customerId || null,
  );
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [dateText, setDateText] = useState(defaultDate());
  const [showCust, setShowCust] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setCustomers(await listCustomers());
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const custName = customers.find((c) => c.id === customerId)?.name;

  const onSave = async () => {
    if (!customerId) {
      setError("Please select a customer");
      return;
    }
    const a = parseFloat(amount);
    if (isNaN(a) || a <= 0) {
      setError("Enter a valid amount");
      return;
    }
    const iso = parseDate(dateText);
    if (!iso) {
      setError("Enter date as DD-MM-YYYY");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await addPayment({ customerId, amount: a, note, date: iso });
      router.back();
    } catch (e: any) {
      setError(e?.message || "Failed to save payment");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Add Payment" subtitle="Record received amount" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 160 }}
          keyboardShouldPersistTaps="handled"
        >
          <SelectRow
            testID="add-payment-customer"
            label="Customer"
            value={custName}
            placeholder="Select customer"
            onPress={() => setShowCust(true)}
          />
          <Field
            testID="add-payment-date"
            label="Date"
            placeholder="DD-MM-YYYY"
            value={dateText}
            onChangeText={setDateText}
            mono
          />
          <Field
            testID="add-payment-amount"
            label="Amount (₹)"
            placeholder="0.00"
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            mono
          />
          <Field
            testID="add-payment-note"
            label="Note (optional)"
            placeholder="e.g. Account Pay to ravi"
            value={note}
            onChangeText={setNote}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-payment-save"
            label={saving ? "Saving..." : "Save Payment"}
            onPress={onSave}
            disabled={saving}
            variant="success"
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      <PickerModal
        visible={showCust}
        onClose={() => setShowCust(false)}
        title="Select Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, hint: c.phone }))}
        onSelect={setCustomerId}
        emptyText="No customers yet"
        onAddNew={() => router.push("/add-customer")}
      />
    </View>
  );
}

function defaultDate() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}
function parseDate(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10) - 1;
  const year = parseInt(m[3], 10);
  const d = new Date(year, mon, day);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  error: { color: colors.error, marginTop: spacing.sm },
});
