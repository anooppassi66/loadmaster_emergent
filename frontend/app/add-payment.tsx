import { useLoadingPopup } from "../src/globalLoading";
import { customerBadge } from "../src/gstin";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  getMyAdminScope,
  getCustomer,
  listTripsForCustomer,
  listPaymentsForCustomer,
  listCreditNotes,
  creditNotesAsPayments,
  isDraftInvoice,
  listQuotes,
  getPayment,
  listCustomers,
  listPayments,
  settleInvoicesForCustomer,
  updatePayment,
  formatInvNo,
} from "../src/store";
import { apiPeekPaymentSerial } from "../src/api";
import { consumeLastAdded } from "../src/pickerHints";
import { PAYMENT_METHODS } from "../src/types";
import { previewAutoApply } from "../src/autoApply";
import { computeDebitStatus } from "../src/ledgerStatus";
import type { Payment, QuoteRecord, Trip } from "../src/types";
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

  // Customer ledger snapshot for the "Oldest first" preview.
  const [ledger, setLedger] = useState<{ c: Customer; trips: Trip[]; pays: Payment[]; inv: QuoteRecord[] } | null>(null);
  useEffect(() => {
    if (!customerId) {
      setLedger(null);
      return;
    }
    let off = false;
    (async () => {
      const [c, t, p, q, cns] = await Promise.all([
        getCustomer(customerId),
        listTripsForCustomer(customerId),
        listPaymentsForCustomer(customerId),
        listQuotes(),
        listCreditNotes(),
      ]);
      if (off || !c) return;
      const inv = q.filter((x) => x.documentType === "invoice" && x.customerId === customerId && !x.voided && !isDraftInvoice(x));
      // Editing: leave this payment out so its amount is re-applied fresh.
      const pays = p.filter((x) => x.id !== params.editId);
      setLedger({
        c,
        trips: t,
        pays: [...pays, ...creditNotesAsPayments(cns.filter((x) => x.customerId === customerId), inv)],
        inv,
      });
    })();
    return () => {
      off = true;
    };
  }, [customerId, params.editId]);
  const todayKey = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }, []);
  const amtNum = parseFloat(amount) || 0;
  const autoPlan = useMemo(
    () => (ledger && !invoiceId && amtNum > 0 ? previewAutoApply(ledger.c, ledger.trips, ledger.pays, ledger.inv, amtNum, todayKey) : null),
    [ledger, invoiceId, amtNum, todayKey],
  );
  const appliedIds = new Set((autoPlan?.rows || []).filter((r) => r.applied > 0.004).map((r) => r.id));
  const oldestPending = useMemo(
    () => (ledger ? previewAutoApply(ledger.c, ledger.trips, ledger.pays, ledger.inv, 1e12, todayKey).rows[0] : undefined),
    [ledger, todayKey],
  );
  const fmtAmt = (n: number) => {
    const v = Math.round(n * 100) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  };

  // GST invoices with a balance due — from the SAME ledger engine as the
  // preview and the customer ledger (opening + trips + invoices FIFO).
  const pendingInv = useMemo(() => {
    if (!ledger) return [] as { id: string; label: string; due: number; bos?: boolean }[];
    const st = computeDebitStatus(ledger.c, ledger.trips, ledger.pays, ledger.inv, todayKey);
    return ledger.inv
      .map((q) => ({
        id: q.id,
        label: formatInvNo(q.number),
        bos: !!q.billOfSupply || (q.number || "").toUpperCase().startsWith("BOS"),
        due: +(st.get(q.id)?.due ?? 0).toFixed(2),
        date: q.date || "",
        at: q.createdAt || "",
      }))
      .filter((x) => x.due > 0.004 || x.id === invoiceId)
      .sort((x, y) => (x.date === y.date ? x.at.localeCompare(y.at) : x.date.localeCompare(y.date)));
  }, [ledger, todayKey, invoiceId]);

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
              <Text style={styles.groupLabel}>APPLY PAYMENT TO</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.invRow}
                keyboardShouldPersistTaps="handled"
              >
                {[{ id: "", label: "Oldest first", due: -1 }, ...pendingInv].map((inv) => {
                  const active = (invoiceId || "") === inv.id;
                  // In "Oldest first" mode, invoices receiving money are highlighted too.
                  const autoHit = !invoiceId && !!inv.id && appliedIds.has(inv.id);
                  return (
                    <Pressable
                      key={inv.id || "auto"}
                      testID={`add-payment-invoice-${inv.id || "auto"}`}
                      onPress={() => {
                        setInvoiceId(inv.id || null);
                        // Oldest first: empty amount → oldest pending item's due.
                        if (!inv.id && !amount.trim() && oldestPending) setAmount(fmtAmt(oldestPending.due));
                        // Auto-fill that invoice's due (still editable).
                        if (inv.id && inv.due > 0) {
                          const v = Math.round(inv.due * 100) / 100;
                          setAmount(Number.isInteger(v) ? String(v) : v.toFixed(2));
                        }
                      }}
                      style={[styles.invChip, active && styles.invChipOn, autoHit && styles.invChipAuto]}
                    >
                      <Text style={[styles.invChipTitle, (active || autoHit) && { color: colors.brandPrimary }]}>
                        {inv.label}
                      </Text>
                      <Text style={styles.invChipSub}>
                        {inv.id ? `₹${inv.due.toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(Math.round(inv.due * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 })} due` : "Auto-adjust"}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          ) : null}
          {autoPlan && (autoPlan.rows.some((r) => r.applied > 0.004) || autoPlan.advance > 0.004) ? (
            <View style={styles.planCard} testID="add-payment-auto-plan">
              <Text style={styles.planTitle}>Applied to (oldest first)</Text>
              {autoPlan.rows
                .filter((r) => r.applied > 0.004)
                .map((r) => {
                  const full = r.applied + 0.005 >= r.due;
                  return (
                    <View key={r.id} style={styles.planRow} testID={`add-payment-plan-${r.id}`}>
                      <Text style={styles.planLabel} numberOfLines={1}>{r.label}</Text>
                      <Text style={styles.planAmt}>
                        {formatCurrency(r.applied)}
                        {full ? "" : ` of ${formatCurrency(r.due)}`}
                      </Text>
                      <Text style={[styles.planTag, full ? styles.planTagPaid : styles.planTagPart]}>
                        {full ? "Paid" : "Partial"}
                      </Text>
                    </View>
                  );
                })}
              {autoPlan.advance > 0.004 ? (
                <View style={styles.planRow} testID="add-payment-plan-advance">
                  <Text style={styles.planLabel}>Extra → Advance</Text>
                  <Text style={styles.planAmt}>{formatCurrency(autoPlan.advance)}</Text>
                  <Text style={[styles.planTag, styles.planTagPart]}>Advance</Text>
                </View>
              ) : null}
            </View>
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
  invChipAuto: { borderColor: colors.brandPrimary, borderStyle: "dashed" },
  planCard: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  planTitle: { fontSize: 12, fontWeight: "600", color: colors.muted, marginBottom: 2 },
  planRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 28 },
  planLabel: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: "600", color: colors.onSurface },
  planAmt: { flexShrink: 0, fontSize: 12.5, fontWeight: "500", color: colors.onSurface },
  planTag: { fontSize: 11, fontWeight: "700", paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" },
  planTagPaid: { color: colors.success, backgroundColor: colors.successBg },
  planTagPart: { color: colors.onSurfaceSecondary, backgroundColor: colors.surfaceTertiary },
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
