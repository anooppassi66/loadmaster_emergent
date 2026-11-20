import { useLoadingPopup } from "../src/globalLoading";
import { customerBadge } from "../src/gstin";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import {
  addPayment,
  formatCurrency,
  getAllCustomerBalances,
  getCustomerAllocations,
  getMyAdminScope,
  listQuotes,
  getPayment,
  listCustomers,
  listPayments,
  settleInvoicesForCustomer,
  updatePayment,
} from "../src/store";
import { apiPeekPaymentSerial } from "../src/api";
import { consumeLastAdded } from "../src/pickerHints";
import { PAYMENT_METHODS } from "../src/types";
import type { Customer, PaymentMethod } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { DateField } from "../src/DateField";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import { markNewTrip } from "../src/newTripFlash";
import { useFormDraft } from "../src/useFormDraft";

// Short chip labels — the saved value stays the full method name.
const METHOD_META: Record<PaymentMethod, { icon: string; short: string }> = {
  "Cash": { icon: "cash-outline", short: "Cash" },
  "PhonePe": { icon: "phone-portrait-outline", short: "PhonePe" },
  "Google Pay": { icon: "logo-google", short: "GPay" },
  "Cheque": { icon: "document-text-outline", short: "Cheque" },
  "Account Transfer": { icon: "business-outline", short: "Bank" },
};

type Errors = { customer?: string; amount?: string; date?: string; method?: string; receipt?: string };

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
  const pickedFromHereRef = useRef(false);
  // Pre-filled when arriving from an invoice row's "Record Payment" action.
  const [amount, setAmount] = useState(params.amount || "");
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [dateText, setDateText] = useState(defaultDate());
  // Receipt serial (#001, #002…) — auto-fills as the selected customer's
  // next payment number, and stays editable like the invoice number.
  const [receiptNo, setReceiptNo] = useState("");
  const [receiptNoEdited, setReceiptNoEdited] = useState(false);
  const [showCust, setShowCust] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  // Invoice-wise payment (client request, Jun 2026): null = Auto (oldest
  // pending invoice first); an id = settle THAT invoice first.
  const [invoiceId, setInvoiceId] = useState<string | null>(params.invoiceId || null);
  // Selected customer's outstanding (+ due, − advance) — same number as Customers list.
  const [balFor, setBalFor] = useState<{ id: string; net: number } | null>(null);
  const custBal = balFor && balFor.id === customerId ? balFor.net : null;
  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    getAllCustomerBalances()
      .then((all) => {
        const b = all.find((x) => x.customer.id === customerId);
        if (alive && b) setBalFor({ id: customerId, net: b.net });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [customerId]);
  const [pendingInv, setPendingInv] = useState<{ id: string; label: string; due: number; bos?: boolean }[]>([]);

  // Preserve the in-progress payment across App Lock / process death
  // (client request, Oct 2026). Create mode only — editing reloads from
  // the saved payment. Photos n/a; receipt serial included.
  const paymentDraft = useFormDraft(
    `add-payment:${params.customerId || "new"}`,
    { customerId, amount, method, dateText, receiptNo, receiptNoEdited },
    (d) => {
      if (d.customerId !== undefined) setCustomerId(d.customerId as any);
      if (d.amount !== undefined) setAmount(String(d.amount));
      if (d.method !== undefined) setMethod(d.method as PaymentMethod);
      if (d.dateText !== undefined) setDateText(String(d.dateText));
      if (d.receiptNo !== undefined) setReceiptNo(String(d.receiptNo));
      if (d.receiptNoEdited !== undefined)
        setReceiptNoEdited(!!d.receiptNoEdited);
    },
    { enabled: !editing },
  );

  const load = useCallback(async () => {
    const cs = await listCustomers();
    setCustomers(cs);
    const newCust = consumeLastAdded("customer");
    // A + Payment for a specific customer ignores hints from elsewhere.
    if (newCust && cs.some((x) => x.id === newCust) && !(params.customerId && !pickedFromHereRef.current)) {
      setCustomerId(newCust);
      setErrors((e) => ({ ...e, customer: undefined }));
    }
    pickedFromHereRef.current = false;
  }, [params.customerId]);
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
      setReceiptNo(p.receiptNo || "");
      setReceiptNoEdited(true); // keep the stored serial — don't auto-regenerate
      setInvoiceId(p.invoiceId || null);
    })();
  }, [params.editId]);

  // GST invoices of the chosen customer that still have a balance due.
  useEffect(() => {
    if (!customerId) {
      setPendingInv([]);
      return;
    }
    let off = false;
    (async () => {
      const [qs, alloc] = await Promise.all([listQuotes(), getCustomerAllocations(customerId)]);
      if (off) return;
      // When editing, this payment's own share is still "available" to it.
      const own = params.editId ? alloc.paymentAllocations[params.editId] || [] : [];
      const list = qs
        .filter((q) => q.documentType === "invoice" && q.customerId === customerId)
        .map((q) => {
          const back = own.filter((a) => a.invoiceId === q.id).reduce((x, a) => x + a.amount, 0);
          const due = (Number(q.total) || 0) - (alloc.invoicePaid[q.id] || 0) + back;
          const digits = (q.number || "").replace(/[^0-9]/g, "");
          // Bill of Supply → "BOS 005", GST tax invoice → "INV 003".
          const isBos = !!q.billOfSupply || (q.number || "").toUpperCase().startsWith("BOS");
          const pre = isBos ? "BOS" : "INV";
          return {
            id: q.id,
            label: digits ? `${pre} ${String(parseInt(digits, 10)).padStart(3, "0")}` : q.number,
            bos: isBos,
            num: digits ? parseInt(digits, 10) : 0,
            due: +due.toFixed(2),
            date: q.date || "",
          };
        })
        .filter((x) => x.due > 0.004 || x.id === invoiceId)
        .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.num - b.num));
      setPendingInv(list);
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, params.editId]);

  // Auto-generate the next receipt serial for the chosen customer (count of
  // their payments + 1). Runs only for new payments and stays out of the way
  // once the user types their own number.
  useEffect(() => {
    if (editing || !customerId || receiptNoEdited) return;
    let cancelled = false;
    (async () => {
      // Prefer the backend's authoritative peek (it counts tombstoned
      // serials too — a used number is never recycled). Offline
      // fallback: derive from the local cache.
      try {
        const scope = await getMyAdminScope();
        const r = await apiPeekPaymentSerial(customerId, scope);
        if (cancelled) return;
        setReceiptNo(r.next);
        return;
      } catch {
        /* offline — fall through to the local estimate */
      }
      try {
        // Serials are business-wide (Jun 2026) — scan ALL payments.
        const list = await listPayments();
        if (cancelled) return;
        // Respect any stored serials too: the next number is one past the
        // highest "#00N" already stored, so edited serials never get reused.
        const maxStored = list.reduce((mx, p) => {
          const m = (p.receiptNo || "").match(/^#0*(\d+)$/);
          return m ? Math.max(mx, parseInt(m[1], 10)) : mx;
        }, 0);
        const next = maxStored + 1;
        setReceiptNo(`#${String(next).padStart(3, "0")}`);
      } catch {
        /* leave blank — the backend assigns on save */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customerId, editing, receiptNoEdited]);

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
      // A payment is NEVER saved without its serial (client request,
      // Oct 2026): if the field was cleared, derive the next free
      // per-customer number from the local cache now — the backend
      // re-validates/assigns authoritatively on sync.
      let finalReceipt = receiptNo.trim();
      if (!finalReceipt) {
        try {
          const list0 = await listPayments();
          const maxStored0 = list0.reduce((mx, p) => {
            const m = (p.receiptNo || "").match(/^#0*(\d+)$/);
            return m ? Math.max(mx, parseInt(m[1], 10)) : mx;
          }, 0);
          finalReceipt = `#${String(maxStored0 + 1).padStart(3, "0")}`;
          setReceiptNo(finalReceipt);
        } catch {
          /* backend assigns on sync */
        }
      }
      // Serial numbers are business-wide and must NEVER repeat — the
      // auto-fill already picks the next free number, so this guards
      // hand-typed duplicates (edit mode excludes the payment itself).
      if (finalReceipt) {
        const num = (v?: string | null) => {
          const m = (v || "").match(/^#0*(\d+)$/);
          return m ? parseInt(m[1], 10) : -1;
        };
        const existing = await listPayments();
        const clash = existing.some(
          (p) => num(p.receiptNo) === num(finalReceipt) && p.id !== params.editId,
        );
        if (clash) {
          setErrors((x) => ({
            ...x,
            receipt: `${finalReceipt} is already used`,
          }));
          setSaving(false);
          return;
        }
      }
      if (editing && params.editId) {
        await updatePayment(params.editId, {
          customerId: customerId!,
          amount: a,
          method,
          note: method, // keep note in sync with method label for ledger display
          date: iso!,
          receiptNo: finalReceipt || null,
          invoiceId: invoiceId || null,
        });
        try {
          await settleInvoicesForCustomer(customerId!);
        } catch {
          /* status sync can happen later */
        }
        toast.success("Payment updated successfully");
      } else {
        const createdPay = await addPayment({
          customerId: customerId!,
          amount: a,
          method,
          note: params.note || method,
          date: iso!,
          invoiceId: invoiceId || undefined,
          receiptNo: finalReceipt || undefined,
        } as any);
        markNewTrip(createdPay.id);
        // Any payment entered — directly or from an invoice — settles the
        // customer's pending invoices oldest-first (marks them Paid once
        // covered by total payments).
        try {
          await settleInvoicesForCustomer(customerId!);
        } catch {
          /* payment is saved; status sync can happen later */
        }
        toast.success(
          invoiceId ? "Invoice payment recorded" : "Payment added successfully",
        );
      }
      paymentDraft.clear();
      if (router.canGoBack()) router.back();
      else router.replace((customerId ? `/customer/${customerId}` : "/") as any);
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
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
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
          {customerId && custBal !== null ? (
            <View
              testID="add-payment-cust-balance"
              style={[
                styles.balRow,
                { backgroundColor: custBal > 0.004 ? colors.errorBg : colors.successBg },
              ]}
            >
              <Ionicons
                name={custBal > 0.004 ? "alert-circle-outline" : "checkmark-circle-outline"}
                size={16}
                color={custBal > 0.004 ? colors.error : colors.successStrong}
              />
              <Text style={[styles.balText, { color: custBal > 0.004 ? colors.error : colors.successStrong }]}>
                {custBal > 0.004
                  ? `Balance due ${formatCurrency(custBal)}`
                  : custBal < -0.004
                    ? `Advance ${formatCurrency(-custBal)}`
                    : "No balance due"}
              </Text>
            </View>
          ) : null}
          <DateField
            testID="add-payment-date"
            label="Date"
            value={dateText}
            onChange={setDateText}
          />
          <Field
            testID="add-payment-receipt-no"
            label="Serial No"
            placeholder="Auto after customer"
            value={receiptNo}
            onChangeText={(t) => {
              setReceiptNo(t);
              setReceiptNoEdited(true);
              if (errors.receipt)
                setErrors((p) => ({ ...p, receipt: undefined }));
            }}
            autoCapitalize="characters"
            error={errors.receipt}
            mono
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
            style={{ fontWeight: "700" }}
            error={errors.amount}
          />

          {pendingInv.length ? (
            <>
              <Text style={styles.groupLabel}>
                {pendingInv.some((x) => x.bos)
                  ? pendingInv.some((x) => !x.bos)
                    ? "AGAINST INVOICE / BILL OF SUPPLY"
                    : "AGAINST BILL OF SUPPLY"
                  : "AGAINST INVOICE"}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.invRow}
                keyboardShouldPersistTaps="handled"
              >
                {[{ id: "", label: "Auto", due: -1 }, ...pendingInv].map((inv) => {
                  const active = (invoiceId || "") === inv.id;
                  return (
                    <Pressable
                      key={inv.id || "auto"}
                      testID={`add-payment-invoice-${inv.id || "auto"}`}
                      onPress={() => {
                        setInvoiceId(inv.id || null);
                        // Auto-fill that invoice's due (still editable).
                        if (inv.id && inv.due > 0) {
                          const v = Math.round(inv.due * 100) / 100;
                          setAmount(Number.isInteger(v) ? String(v) : v.toFixed(2));
                        }
                      }}
                      style={[styles.invChip, active && styles.invChipOn]}
                    >
                      <Text style={[styles.invChipTitle, active && { color: colors.brandPrimary }]}>
                        {inv.label}
                      </Text>
                      <Text style={styles.invChipSub}>
                        {inv.id ? `₹${inv.due.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(Math.round(inv.due * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 })} due` : "Oldest first"}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : null}

          <Text style={[styles.groupLabel, { marginTop: spacing.md }]}>PAYMENT METHOD</Text>
          <View style={styles.methodGrid}>
            {PAYMENT_METHODS.map((m) => {
              const active = method === m;
              const meta = METHOD_META[m];
              return (
                <Pressable
                  key={m}
                  testID={`add-payment-method-${m.replace(/\s+/g, "-").toLowerCase()}`}
                  onPress={() => setMethod(m)}
                  accessibilityRole="button"
                  accessibilityLabel={m}
                  accessibilityState={{ selected: active }}
                  aria-selected={active}
                  style={[styles.methodChip, active && styles.methodChipOn]}
                >
                  <Ionicons
                    name={(active ? "checkmark-circle" : meta.icon) as any}
                    size={18}
                    color={active ? colors.brandPrimary : colors.onSurfaceSecondary}
                  />
                  <Text
                    style={[styles.methodLabel, active && styles.methodLabelOn]}
                    numberOfLines={1}
                  >
                    {meta.short}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-payment-save"
            label={editing ? "Update Payment" : "Save Payment"}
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
        options={customers.map((c) => ({ id: c.id, label: c.name, badge: customerBadge(c) }))}
        onSelect={(id) => {
          setCustomerId(id);
          setErrors((e) => ({ ...e, customer: undefined }));
        }}
        emptyText="No customers yet"
        onAddNew={() => {
          pickedFromHereRef.current = true;
          router.push({
            pathname: "/add-customer",
            params: { pickerReturn: "1" },
          });
        }}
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
  invRow: { gap: spacing.sm, paddingBottom: spacing.xs },
  invChip: {
    minWidth: 104,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  invChipOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  invChipTitle: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  invChipSub: { fontSize: 11.5, fontWeight: "600", color: colors.muted, marginTop: 2 },
  methodGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  methodChip: {
    flexGrow: 1,
    flexBasis: "30%",
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  methodChipOn: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  methodLabel: {
    fontSize: 14,
    fontWeight: "500",
    color: colors.onSurface,
  },
  methodLabelOn: { color: colors.brandPrimary, fontWeight: "600" },
  balRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: -spacing.xs,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 10,
  },
  balText: { fontSize: 13, fontWeight: "600" },
});
