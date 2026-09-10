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
  const { me } = useAuth();
  const params = useLocalSearchParams<{
    editId?: string;
    category?: string;
    driverId?: string;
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
  const [rowSheet, setRowSheet] = useState<{ open: boolean; item?: Expense }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; item?: Expense }>({ open: false });

  const load = useCallback(async () => {
    const [list, dr] = await Promise.all([listExpenses(), listDrivers()]);
    // Freshly recorded expense first (falls back to date for legacy entries).
    setItems(
      list.sort((a, b) => {
        const ca = a.createdAt || "";
        const cb = b.createdAt || "";
        if (ca !== cb) return ca < cb ? 1 : -1;
        return a.date < b.date ? 1 : -1;
      }),
    );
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
    })();
  }, [params.editId, params.category, params.driverId]);

  const onSave = async () => {
    const e: { amount?: string; date?: string } = {};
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
});
