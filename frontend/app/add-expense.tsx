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
  addExpense,
  deleteExpense,
  getExpense,
  getSupervisorBalance,
  listDrivers,
  listExpenses,
  updateExpense,
} from "../src/store";
import { useAuth } from "../src/auth";
import { consumeLastAdded } from "../src/pickerHints";
import type { Driver, Expense } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { DateField } from "../src/DateField";
import { ActionSheet } from "../src/ActionSheet";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";

const CATEGORIES = [
  "Fuel",
  "Vehicle Service",
  "Driver Salary",
  "Driver Advance",
  "Toll",
  "Labour",
  "Office",
  "Other",
];

function defaultDate() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}
function parseDate(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  return isNaN(d.getTime()) ? null : d.toISOString();
}
function isoToDateText(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}
function formatCurrency(n: number): string {
  const abs = Math.abs(n).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n < 0 ? "-" : ""}₹${abs}`;
}

export default function AddExpenseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const params = useLocalSearchParams<{
    editId?: string;
    category?: string;
    driverId?: string;
    amount?: string;
  }>();
  const editing = !!params.editId;

  const [category, setCategory] = useState("Fuel");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [dateText, setDateText] = useState(defaultDate());
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [showDriver, setShowDriver] = useState(false);
  const [error, setError] = useState<{ amount?: string; date?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<Expense[]>([]);
  // Unfiltered expense list (including driver categories) — powers the
  // per-category "recent amount" suggestion chips under the Amount field.
  const [allItems, setAllItems] = useState<Expense[]>([]);
  // Whose cash covered this expense — only meaningful for supervisor
  // authored expenses. Admin/super_admin expenses are implicitly
  // "admin_paid" and never touch a supervisor ledger.
  const [paymentSource, setPaymentSource] = useState<"advance" | "admin_paid">(
    "advance",
  );
  const [advanceBalance, setAdvanceBalance] = useState<number | null>(null);
  const [rowSheet, setRowSheet] = useState<{ open: boolean; item?: Expense }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; item?: Expense }>({ open: false });

  const load = useCallback(async () => {
    const [list, dr] = await Promise.all([listExpenses(), listDrivers()]);
    // Hide driver-wallet rows from the main Expenses screen. These
    // categories (Driver Advance, Driver Salary, Driver Advance Used)
    // are tracked separately inside the Driver detail page's Salary
    // tab and on the Advances screen — showing them here too makes
    // the list noisy and double-counts them in the admin's mental
    // model. The storage still keeps every row intact.
    const HIDDEN = new Set([
      "driver advance",
      "driver salary",
      "driver advance used",
    ]);
    const visible = list.filter(
      (e) => !HIDDEN.has((e.category || "").toLowerCase()),
    );
    // Freshly recorded expense first (falls back to date for legacy entries).
    const sorted = [...list].sort((a, b) => {
      const ca = a.createdAt || "";
      const cb = b.createdAt || "";
      if (ca !== cb) return ca < cb ? 1 : -1;
      return a.date < b.date ? 1 : -1;
    });
    setItems(
      visible.sort((a, b) => {
        const ca = a.createdAt || "";
        const cb = b.createdAt || "";
        if (ca !== cb) return ca < cb ? 1 : -1;
        return a.date < b.date ? 1 : -1;
      }),
    );
    setAllItems(sorted);
    setDrivers(dr);
    const newDrv = consumeLastAdded("driver");
    if (newDrv && dr.some((x) => x.id === newDrv)) {
      setDriverId(newDrv);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  useEffect(() => {
    if (!params.editId) {
      // Preset defaults from query params (e.g., "Pay Salary" quick action)
      if (params.category) setCategory(params.category);
      if (params.driverId) setDriverId(params.driverId);
      // "Settle Paid" on the Advances screen prefills the salary amount
      // with the outstanding advance so the admin can confirm & save
      // without retyping. User can still edit the amount before saving.
      if (params.amount) {
        const n = Number(params.amount);
        if (!isNaN(n) && n > 0) setAmount(String(Math.round(n)));
      }
      return;
    }
    (async () => {
      const e = await getExpense(params.editId!);
      if (!e) return;
      setCategory(e.category);
      setAmount(String(e.amount));
      setNote(e.note || "");
      setDateText(isoToDateText(e.date));
      setDriverId(e.driverId ?? null);
      // Preserve the original payment source on edit; default to
      // "advance" for pre-feature entries.
      setPaymentSource(
        e.paymentSource === "admin_paid" ? "admin_paid" : "advance",
      );
    })();
  }, [params.editId, params.category, params.driverId, params.amount]);

  useEffect(() => {
    // Fetch supervisor's remaining advance balance so we can show a
    // real-time warning if they pick Advance Payment while short on cash.
    if (!isSupervisor || !me?.id) return;
    (async () => {
      const snap = await getSupervisorBalance(me.id);
      setAdvanceBalance(snap.remaining);
      // When the wallet is empty we hide the picker entirely, so lock
      // the payment source to "admin_paid" — otherwise a stale local
      // default of "advance" would ping the (empty) ledger.
      if ((snap.remaining || 0) <= 0) {
        setPaymentSource("admin_paid");
      }
    })();
  }, [isSupervisor, me?.id]);

  // Recent amounts for the currently-selected category — shown as
  // tappable chips under the Amount field so repeat expenses (daily
  // fuel, tolls, salaries) take one tap instead of retyping. Up to 4
  // distinct amounts, newest first.
  const recentAmounts: number[] = (() => {
    const seen = new Set<number>();
    const out: number[] = [];
    for (const e of allItems) {
      if ((e.category || "").toLowerCase() !== category.toLowerCase())
        continue;
      const a = Number(e.amount) || 0;
      if (a <= 0 || seen.has(a)) continue;
      seen.add(a);
      out.push(a);
      if (out.length >= 4) break;
    }
    return out;
  })();

  const onSave = async () => {    const e: { amount?: string; date?: string } = {};
    const a = parseFloat(amount);
    if (isNaN(a) || a <= 0) e.amount = "Enter a valid amount";
    const iso = parseDate(dateText);
    if (!iso) e.date = "Enter a valid date";
    setError(Object.keys(e).length ? e : null);
    if (Object.keys(e).length > 0) return;
    setSaving(true);
    try {
      if (editing && params.editId) {
        await updateExpense(params.editId, {
          category,
          amount: a,
          note,
          date: iso!,
          driverId: driverId || null,
          paymentSource: isSupervisor ? paymentSource : "admin_paid",
        });
        toast.success("Expense updated successfully");
      } else {
        await addExpense({
          category,
          amount: a,
          note,
          date: iso!,
          driverId: driverId || null,
          createdByUserId: me?.id || null,
          // Admin & super_admin authored expenses never touch a
          // supervisor advance ledger, so we default them to
          // "admin_paid" implicitly.
          paymentSource: isSupervisor ? paymentSource : "admin_paid",
        });
        toast.success("Expense added successfully");
      }
      // Reset form or exit
      if (editing) {
        router.back();
      } else {
        setAmount("");
        setNote("");
        setDriverId(null);
        setDateText(defaultDate());
        await load();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Expense" : "Add Expense"}
        subtitle="Track your daily overheads"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 160 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.groupLabel}>CATEGORY</Text>
          <View style={styles.catRow}>
            {CATEGORIES.map((c) => (
              <Pressable
                key={c}
                testID={`expense-cat-${c}`}
                onPress={() => setCategory(c)}
                style={[
                  styles.catChip,
                  category === c && {
                    backgroundColor: colors.brand,
                    borderColor: colors.brand,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.catChipText,
                    category === c && { color: colors.onBrand },
                  ]}
                >
                  {c}
                </Text>
              </Pressable>
            ))}
          </View>

          <DateField
            testID="add-expense-date"
            label="Date"
            value={dateText}
            onChange={setDateText}
          />
          <Field
            testID="add-expense-amount"
            label="Amount (₹)"
            value={amount}
            onChangeText={(t) => {
              setAmount(t);
              if (error?.amount) setError((p) => ({ ...(p || {}), amount: undefined }));
            }}
            keyboardType="decimal-pad"
            mono
            error={error?.amount}
          />

          {/* Recent amounts for this category — auto-shown as soon as a
              category with history is picked; tap a chip to fill the
              amount instantly. Hidden while editing an existing expense. */}
          {!editing && recentAmounts.length > 0 ? (
            <View style={styles.suggestWrap} testID="expense-amount-suggestions">
              <Text style={styles.suggestLabel}>
                RECENT {category.toUpperCase()}
              </Text>
              <View style={styles.suggestRow}>
                {recentAmounts.map((a) => (
                  <Pressable
                    key={a}
                    testID={`expense-amount-suggest-${a}`}
                    onPress={() => {
                      setAmount(String(a));
                      if (error?.amount)
                        setError((p) => ({ ...(p || {}), amount: undefined }));
                    }}
                    style={({ pressed }) => [
                      styles.suggestChip,
                      parseFloat(amount) === a && styles.suggestChipActive,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.suggestChipText,
                        parseFloat(amount) === a && styles.suggestChipTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {formatCurrency(a)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}

          {/* Supervisor-only Payment Type picker — mirrors the trip
              purchase flow so the wallet stays in sync no matter
              whether an out-of-pocket expense comes from the
              supervisor's advance or a direct admin payment. Hidden
              entirely when the supervisor has zero advance so the UI
              doesn't imply an option that can't be taken. */}
          {isSupervisor &&
          advanceBalance !== null &&
          advanceBalance > 0 ? (
            <View style={styles.paymentSourceWrap} testID="expense-payment-source">
              <View style={styles.paymentHeaderRow}>
                <Text style={styles.paymentSourceLabel}>Payment Type</Text>
                <Text style={styles.advanceBalPill}>
                  Balance: {formatCurrency(advanceBalance)}
                </Text>
              </View>
              <View style={styles.paymentSourceRow}>
                <Pressable
                  testID="expense-payment-source-advance"
                  onPress={() => setPaymentSource("advance")}
                  style={[
                    styles.paymentSourceBtn,
                    paymentSource === "advance" &&
                      styles.paymentSourceBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.paymentSourceText,
                      paymentSource === "advance" &&
                        styles.paymentSourceTextActive,
                    ]}
                  >
                    Advance Payment
                  </Text>
                </Pressable>
                <Pressable
                  testID="expense-payment-source-admin"
                  onPress={() => setPaymentSource("admin_paid")}
                  style={[
                    styles.paymentSourceBtn,
                    paymentSource === "admin_paid" &&
                      styles.paymentSourceBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.paymentSourceText,
                      paymentSource === "admin_paid" &&
                        styles.paymentSourceTextActive,
                    ]}
                  >
                    Company Payment
                  </Text>
                </Pressable>
              </View>
              {(() => {
                const parsed = parseFloat(amount) || 0;
                if (
                  paymentSource === "advance" &&
                  parsed > advanceBalance
                ) {
                  return (
                    <Text style={styles.paymentSourceWarn}>
                      ⚠️ Insufficient Advance Balance — you only have{" "}
                      {formatCurrency(advanceBalance)}. Ask your admin for
                      a fresh advance or switch to Company Payment.
                    </Text>
                  );
                }
                return (
                  <Text style={styles.paymentSourceHint}>
                    {paymentSource === "advance"
                      ? `${formatCurrency(parsed)} will be deducted from your advance balance.`
                      : "This expense won't touch your advance balance — company paid directly."}
                  </Text>
                );
              })()}
            </View>
          ) : null}

          <Field
            testID="add-expense-note"
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
          />
          <SelectRow
            testID="add-expense-driver"
            label="Driver (optional)"
            value={drivers.find((d) => d.id === driverId)?.name}
            placeholder="Link this expense to a driver"
            onPress={() => setShowDriver(true)}
          />
          {null}

          {!editing ? (
            <>
              <Text style={styles.section}>RECENT EXPENSES</Text>
              {items.length === 0 ? (
                <Text style={styles.empty}>No expenses yet</Text>
              ) : (
                items.slice(0, 12).map((e) => (
                  <Pressable
                    key={e.id}
                    testID={`expense-row-${e.id}`}
                    onPress={() => setRowSheet({ open: true, item: e })}
                    style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
                  >
                    <View style={styles.rowDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowCat}>{e.category}</Text>
                      <Text style={styles.rowNote}>
                        {isoToDateText(e.date)}
                        {e.driverId
                          ? ` · 👤 ${drivers.find((d) => d.id === e.driverId)?.name || "Driver"}`
                          : ""}
                        {e.note ? ` · ${e.note}` : ""}
                      </Text>
                    </View>
                    <Text style={styles.rowAmt}>{formatCurrency(e.amount)}</Text>
                  </Pressable>
                ))
              )}
            </>
          ) : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-expense-save"
            label={saving ? "Saving..." : editing ? "Update Expense" : "Save Expense"}
            onPress={onSave}
            disabled={saving}
            variant="danger"
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      <ActionSheet
        testID="expense-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={rowSheet.item ? formatCurrency(rowSheet.item.amount) : "Expense"}
        subtitle={
          rowSheet.item
            ? `${rowSheet.item.category} · ${isoToDateText(rowSheet.item.date)}`
            : undefined
        }
        actions={[
          {
            key: "edit",
            label: "Edit Expense",
            icon: "✎",
            tone: "brand",
            testID: "expense-edit",
            onPress: () =>
              rowSheet.item && router.push(`/add-expense?editId=${rowSheet.item.id}`),
          },
          {
            key: "delete",
            label: "Delete Expense",
            icon: "🗑",
            tone: "danger",
            testID: "expense-delete",
            onPress: () =>
              rowSheet.item &&
              setConfirmDel({ open: true, item: rowSheet.item }),
          },
        ]}
      />
      <ActionSheet
        testID="expense-confirm-delete"
        visible={confirmDel.open}
        onClose={() => setConfirmDel({ open: false })}
        title="Delete this expense?"
        subtitle="This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "expense-confirm-delete-btn",
            onPress: async () => {
              if (!confirmDel.item) return;
              await deleteExpense(confirmDel.item.id);
              await load();
            },
          },
        ]}
      />

      <PickerModal
        visible={showDriver}
        onClose={() => setShowDriver(false)}
        title="Select Driver"
        options={drivers.map((d) => ({ id: d.id, label: d.name, hint: d.phone }))}
        onSelect={setDriverId}
        emptyText="No drivers yet"
        onAddNew={() =>
          router.push({
            pathname: "/add-driver",
            params: { pickerReturn: "1" },
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  groupLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.xs + 2,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  catRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs + 2,
    marginBottom: spacing.lg,
  },
  catChip: {
    paddingVertical: 8,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  catChipText: { color: colors.onSurfaceSecondary, fontWeight: "700", fontSize: 12 },
  // ── Recent-amount suggestion chips (under Amount) ─────────────
  suggestWrap: {
    marginTop: -spacing.xs,
    marginBottom: spacing.sm,
  },
  suggestLabel: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 10,
    letterSpacing: 0.8,
    marginBottom: spacing.xs,
  },
  suggestRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.xs + 2,
  },
  suggestChip: {
    paddingVertical: 6,
    paddingHorizontal: spacing.sm + 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  suggestChipActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  suggestChipText: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
  },
  suggestChipTextActive: {
    color: colors.brandPrimary,
  },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  error: { color: colors.error, marginTop: spacing.sm },
  section: {
    color: colors.muted,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.xl,
    marginBottom: spacing.sm,
  },
  empty: { color: colors.muted, textAlign: "center", padding: spacing.lg },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
  },
  rowDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
  },
  rowCat: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  rowNote: { fontSize: 11, color: colors.muted, marginTop: 2 },
  rowAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.error,
  },
  // ── Payment Type block (supervisor only) ─────────────────────
  paymentSourceWrap: {
    marginTop: spacing.md,
    gap: 8,
  },
  paymentSourceLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  paymentSourceRow: {
    flexDirection: "row",
    gap: 8,
  },
  paymentSourceBtn: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  paymentSourceBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  paymentSourceText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.muted,
  },
  paymentSourceTextActive: {
    color: colors.brandPrimary,
  },
  paymentSourceHint: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 15,
  },
  paymentSourceWarn: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.danger,
    lineHeight: 17,
    backgroundColor: "#FEE2E2",
    padding: 8,
    borderRadius: 8,
  },
  paymentHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  advanceBalPill: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
});
