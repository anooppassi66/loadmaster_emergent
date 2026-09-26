import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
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
  addPayment,
  getPayment,
  getQuote,
  listCustomers,
  saveQuote,
  updatePayment,
} from "../src/store";
import { consumeLastAdded } from "../src/pickerHints";
import { PAYMENT_METHODS } from "../src/types";
import type { Customer, PaymentMethod } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { DateField } from "../src/DateField";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";

const METHOD_META: Record<
  PaymentMethod,
  { icon: string; tint: string }
> = {
  "Cash": { icon: "💵", tint: "#16A34A" },
  "Phone Pe": { icon: "📱", tint: "#5F259F" },
  "Google Pay": { icon: "G", tint: "#4285F4" },
  "Cheque": { icon: "🧾", tint: "#0891B2" },
  "Account Transfer": { icon: "🏦", tint: "#1A365D" },
};

type Errors = { customer?: string; amount?: string; date?: string; method?: string };

export default function AddPaymentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ customerId?: string; editId?: string; amount?: string; note?: string; invoiceId?: string }>();
  const editing = !!params.editId;
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(
    params.customerId || null,
  );
  // Pre-filled when arriving from an invoice row's "Record Payment" action.
  const [amount, setAmount] = useState(params.amount || "");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [dateText, setDateText] = useState(defaultDate());
  const [showCust, setShowCust] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const cs = await listCustomers();
    setCustomers(cs);
    const newCust = consumeLastAdded("customer");
    if (newCust && cs.some((x) => x.id === newCust)) {
      setCustomerId(newCust);
      setErrors((e) => ({ ...e, customer: undefined }));
    }
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const p = await getPayment(params.editId!);
      if (!p) return;
      setCustomerId(p.customerId);
      setAmount(String(p.amount));
      setMethod((p.method as PaymentMethod) || "Cash");
      setDateText(isoToDateText(p.date));
    })();
  }, [params.editId]);

  const custName = customers.find((c) => c.id === customerId)?.name;

  const onSave = async () => {
    const e: Errors = {};
    if (!customerId) e.customer = "Please select a customer";
    const a = parseFloat(amount);
    if (isNaN(a) || a <= 0) e.amount = "Enter a valid amount";
    const iso = parseDate(dateText);
    if (!iso) e.date = "Enter a valid date";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    setSaving(true);
    try {
      if (editing && params.editId) {
        await updatePayment(params.editId, {
          customerId: customerId!,
          amount: a,
          method,
          note: method, // keep note in sync with method label for ledger display
          date: iso!,
        });
        toast.success("Payment updated successfully");
      } else {
        await addPayment({
          customerId: customerId!,
          amount: a,
          method,
          note: params.note || method,
          date: iso!,
        });
        // Arrived from an invoice's "Record Payment" — mark it Paid when the
        // payment fully covers the invoice total.
        if (params.invoiceId) {
          try {
            const inv = await getQuote(params.invoiceId);
            if (inv && a >= (Number(inv.total) || 0)) {
              await saveQuote({ ...inv, status: "paid" });
            }
          } catch {
            /* payment is saved; status sync can happen later */
          }
        }
        toast.success(
          params.invoiceId ? "Invoice payment recorded" : "Payment added successfully",
        );
      }
      router.back();
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Payment" : "Add Payment"}
        subtitle={editing ? "Update payment details" : "Record received amount"}
      />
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
            error={errors.customer}
          />
          <DateField
            testID="add-payment-date"
            label="Date"
            value={dateText}
            onChange={setDateText}
          />
          <Field
            testID="add-payment-amount"
            label="Amount (₹)"
            placeholder="0.00"
            value={amount}
            onChangeText={(t) => {
              setAmount(t);
              if (errors.amount) setErrors((p) => ({ ...p, amount: undefined }));
            }}
            keyboardType="decimal-pad"
            mono
            error={errors.amount}
          />

          <Text style={styles.groupLabel}>PAYMENT METHOD</Text>
          <View style={styles.methodGrid}>
            {PAYMENT_METHODS.map((m) => {
              const active = method === m;
              const meta = METHOD_META[m];
              return (
                <Pressable
                  key={m}
                  testID={`add-payment-method-${m.replace(/\s+/g, "-").toLowerCase()}`}
                  onPress={() => setMethod(m)}
                  style={[
                    styles.methodCard,
                    active && {
                      borderColor: meta.tint,
                      backgroundColor: `${meta.tint}14`,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.methodIcon,
                      { backgroundColor: active ? meta.tint : colors.surfaceTertiary },
                    ]}
                  >
                    <Text
                      style={[
                        styles.methodIconText,
                        { color: active ? "#FFFFFF" : colors.onSurfaceSecondary },
                      ]}
                    >
                      {meta.icon}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.methodLabel,
                      { color: active ? meta.tint : colors.onSurface },
                    ]}
                    numberOfLines={1}
                  >
                    {m}
                  </Text>
                  {active ? (
                    <View
                      style={[
                        styles.tickBadge,
                        { backgroundColor: meta.tint },
                      ]}
                    >
                      <Text style={styles.tickBadgeText}>✓</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-payment-save"
            label={saving ? "Saving..." : editing ? "Update Payment" : "Save Payment"}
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
        onSelect={(id) => {
          setCustomerId(id);
          setErrors((e) => ({ ...e, customer: undefined }));
        }}
        emptyText="No customers yet"
        onAddNew={() =>
          router.push({
            pathname: "/add-customer",
            params: { pickerReturn: "1" },
          })
        }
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
function isoToDateText(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}

const styles = StyleSheet.create({
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  groupLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.sm,
    letterSpacing: 0.8,
  },
  methodGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  methodCard: {
    width: "47.5%",
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
    gap: spacing.sm,
    position: "relative",
  },
  methodIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  methodIconText: { fontSize: 20, fontWeight: "800" },
  methodLabel: {
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  tickBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  tickBadgeText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "800",
  },
});
