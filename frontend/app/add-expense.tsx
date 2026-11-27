import { footerBar, footerPadBottom } from "../src/footerBar";
import { RequiredStar } from "../src/RequiredStar";
import { useLoadingPopup } from "../src/globalLoading";
import { formatDate } from "../src/dateFormat";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { ConfirmPopup } from "../src/ActionPopup";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import {
  addExpense,
  deleteExpense,
  getExpense,
  getSupervisorBalance,
  listDrivers,
  listExpenses,
  listVehicles,
  updateExpense,
} from "../src/store";
import { useAuth } from "../src/auth";
import { consumeLastAdded } from "../src/pickerHints";
import type { Driver, Expense, Vehicle } from "../src/types";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import { ScreenHeader } from "../src/ScreenHeader";
import { ListSkeleton } from "../src/ListSkeleton";
import { colors, monoFont, radius, spacing, fieldLabelStyle } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { DateField } from "../src/DateField";
import { ActionSheet } from "../src/ActionSheet";
import { PickerModal } from "../src/Picker";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import { BillPhotoField } from "../src/BillPhotoField";
import { BillPhotoPreview } from "../src/BillPhotoPreview";

// key = stored category value (unchanged for reports); label = short tile text.
const CATEGORIES: { key: string; label: string; icon: string; legacy?: boolean }[] = [
  { key: "Fuel", label: "Fuel", icon: "gas-station-outline" },
  { key: "Vehicle Service", label: "Service", icon: "wrench-outline" },
  { key: "Toll", label: "Toll", icon: "boom-gate-outline" },
  { key: "Labour", label: "Labour", icon: "account-hard-hat-outline" },
  { key: "Driver Salary", label: "Salary", icon: "account-cash-outline" },
  { key: "Office", label: "Office", icon: "office-building-outline" },
  { key: "Other", label: "Other", icon: "dots-horizontal-circle-outline" },
  // Driver advances belong to Give Advance; kept only for old rows / deep links.
  { key: "Driver Advance", label: "Trip Advance", icon: "hand-coin-outline", legacy: true },
  // Salary Advance — opened from Driver Details → Give Advance (P&L expense).
  { key: "Salary Advance", label: "Salary Advance", icon: "account-cash-outline", legacy: true },
];
const VEHICLE_CATS = ["Fuel", "Vehicle Service", "Toll"];
const DRIVER_CATS = ["Driver Salary", "Driver Advance", "Salary Advance"];
const PAID_VIA = ["Cash", "UPI", "Bank"];
const PAID_ICON: Record<string, string> = { Cash: "cash-outline", UPI: "phone-portrait-outline", Bank: "business-outline" };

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
    // Opened from Add Trip "+ Add Expenses": link each saved expense to
    // that load and return to the trip after saving.
    tripId?: string;
    tripLabel?: string;
    date?: string; // DD-MM-YYYY prefill (trip's DC date)
  }>();
  const editing = !!params.editId;

  const [category, setCategory] = useState("Fuel");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  // Optional bill/receipt photo for the expense (client request, Oct
  // 2026) — stored as billPhoto on the expense (data URL, same
  // convention as trip weigh slips).
  const [billPhoto, setBillPhoto] = useState("");
  // Full-screen bill preview for the "View Bill" row action (client
  // request, Oct 2026) — opens only when the expense has a billPhoto.
  const [viewBill, setViewBill] = useState<string | null>(null);
  const [dateText, setDateText] = useState(defaultDate());
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [showDriver, setShowDriver] = useState(false);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [showVehicle, setShowVehicle] = useState(false);
  const [paidVia, setPaidVia] = useState("Cash");
  const [error, setError] = useState<{ amount?: string; date?: string; driver?: string } | null>(null);
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  // Full recent-expense list — every category is shown here, including
  // Driver Advance / Driver Salary (the admin asked to see those
  // amounts on this screen too). The main Expenses ledger page applies
  // its own filtering; this screen's list is a quick recent-reference.
  const [items, setItems] = useState<Expense[]>([]);
  // Whose cash covered this expense — only meaningful for supervisor
  // authored expenses. Admin/super_admin expenses are implicitly
  // "admin_paid" and never touch a supervisor ledger.
  const [paymentSource, setPaymentSource] = useState<"advance" | "admin_paid">(
    "advance",
  );
  // Preserve the in-progress expense across App Lock / process death
  // (client request, Oct 2026). Create mode only.
  const expenseDraft = useFormDraft(
    "add-expense",
    { category, amount, note, dateText, driverId, paymentSource, vehicleId, paidVia },
    (d) => {
      if (d.category !== undefined) setCategory(String(d.category));
      if (d.amount !== undefined) setAmount(String(d.amount));
      if (d.note !== undefined) setNote(String(d.note));
      if (d.dateText !== undefined) setDateText(String(d.dateText));
      if (d.driverId !== undefined) setDriverId(d.driverId as any);
      if (d.vehicleId !== undefined) setVehicleId(d.vehicleId as any);
      if (d.paidVia !== undefined) setPaidVia(String(d.paidVia));
      if (d.paymentSource !== undefined)
        setPaymentSource(d.paymentSource as "advance" | "admin_paid");
    },
    { enabled: !editing },
  );
  const [advanceBalance, setAdvanceBalance] = useState<number | null>(null);
  const [rowSheet, setRowSheet] = useState<{ open: boolean; item?: Expense }>({ open: false });
  const [confirmDel, setConfirmDel] = useState<{ open: boolean; item?: Expense }>({ open: false });

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const [list, dr, vs] = await Promise.all([listExpenses(), listDrivers(), listVehicles()]);
    setVehicles(vs);
    // Freshly recorded expense first (falls back to date for legacy
    // entries). Every category is shown — Driver Advance / Driver Salary
    // included — so the admin can see those amounts here too.
    setItems(
      [...list].sort((a, b) => {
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
    setFirstLoadDone(true);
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
      if (params.date) setDateText(String(params.date));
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
      setVehicleId(e.vehicleId ?? null);
      if (e.paymentMethod) setPaidVia(e.paymentMethod);
      setBillPhoto(e.billPhoto || "");
      // Preserve the original payment source on edit; default to
      // "advance" for pre-feature entries.
      setPaymentSource(
        e.paymentSource === "admin_paid" ? "admin_paid" : "advance",
      );
    })();
  }, [params.editId, params.category, params.driverId, params.amount, params.date]);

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

  const onSave = async () => {
    const e: { amount?: string; date?: string; driver?: string } = {};
    if (DRIVER_CATS.includes(category) && !driverId) e.driver = "Select the driver";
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
          driverId: DRIVER_CATS.includes(category) ? driverId || null : null,
          vehicleId: VEHICLE_CATS.includes(category) ? vehicleId || null : null,
          paymentMethod: isSupervisor ? undefined : paidVia,
          paymentSource: isSupervisor ? paymentSource : "admin_paid",
          billPhoto: billPhoto || null,
        });
        toast.success("Expense updated successfully");
      } else {
        await addExpense({
          category,
          amount: a,
          note,
          date: iso!,
          driverId: DRIVER_CATS.includes(category) ? driverId || null : null,
          vehicleId: VEHICLE_CATS.includes(category) ? vehicleId || null : null,
          paymentMethod: isSupervisor ? undefined : paidVia,
          createdByUserId: me?.id || null,
          // Admin & super_admin authored expenses never touch a
          // supervisor advance ledger, so we default them to
          // "admin_paid" implicitly.
          paymentSource: isSupervisor ? paymentSource : "admin_paid",
          billPhoto: billPhoto || undefined,
          ...(params.tripId ? { tripId: params.tripId } : {}),
        });
        toast.success("Expense added successfully");
      }
      expenseDraft.clear();
      // Opened from Add Trip → back to the trip (its Net Profit refreshes).
      // Salary Advance from Driver Details → straight back to the driver.
      if ((params.tripId || (category === "Salary Advance" && params.driverId)) && !editing) {
        router.back();
        return;
      }
      // Reset form or exit
      if (editing) {
        if (router.canGoBack()) router.back();
        else router.replace("/add-expense" as any);
      } else {
        setAmount("");
        setNote("");
        setBillPhoto("");
        setDriverId(null);
        setDateText(defaultDate());
        if (isSupervisor && me?.id) getSupervisorBalance(me.id).then((b) => setAdvanceBalance(b.remaining)).catch(() => {});
        // Keep vehicle + paid-via: consecutive entries are usually for the same lorry.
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
        subtitle={
          params.tripId
            ? `Linked to load${params.tripLabel ? ` · ${params.tripLabel}` : ""}`
            : "Track your daily overheads"
        }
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
          {/* Amount first — the one thing every expense needs. */}
          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Amount<RequiredStar /></Text>
            <View style={styles.amountRow}>
              <Text style={styles.amountRs}>₹</Text>
              <TextInput
                testID="add-expense-amount"
                value={amount}
                onChangeText={(t) => {
                  setAmount(t.replace(/[^\d.]/g, ""));
                  if (error?.amount) setError((p) => ({ ...(p || {}), amount: undefined }));
                }}
                keyboardType="decimal-pad"
                placeholder="0"
                placeholderTextColor={colors.muted}
                autoFocus={!editing && !params.amount}
                style={[styles.amountInput, Platform.OS === "web" ? ({ outlineWidth: 0, outlineStyle: "none" } as any) : null]}
              />
            </View>
            {error?.amount ? <Text style={styles.fieldErr}>{error.amount}</Text> : null}
          </View>

          <Text style={styles.groupLabel}>Category</Text>
          <View style={styles.catGrid}>
            {CATEGORIES.filter((c) => !c.legacy || category === c.key).map((c) => {
              const on = category === c.key;
              return (
                <Pressable
                  key={c.key}
                  testID={`expense-cat-${c.key}`}
                  onPress={() => setCategory(c.key)}
                  style={styles.catCell}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <View style={[styles.catIcon, on && styles.catIconOn]}>
                    <MaterialCommunityIcons
                      name={c.icon as any}
                      size={22}
                      color={on ? colors.onBrandPrimary : colors.brandPrimary}
                    />
                  </View>
                  <Text style={[styles.catLabel, on && styles.catLabelOn]} numberOfLines={1}>
                    {c.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {VEHICLE_CATS.includes(category) ? (
            <SelectRow
              testID="add-expense-vehicle"
              label="Vehicle"
              value={vehicles.find((v) => v.id === vehicleId)?.number}
              placeholder="Which lorry is this for?"
              onPress={() => setShowVehicle(true)}
            />
          ) : null}
          {DRIVER_CATS.includes(category) ? (
            <SelectRow
              testID="add-expense-driver"
              label="Driver *"
              value={drivers.find((d) => d.id === driverId)?.name}
              placeholder="Select driver"
              onPress={() => setShowDriver(true)}
              error={error?.driver}
            />
          ) : null}
          {!isSupervisor && !editing && category !== "Driver Advance" && category !== "Salary Advance" ? (
            <Pressable
              testID="add-expense-give-advance-link"
              onPress={() => router.push("/supervisor-advances?mode=driver")}
              style={styles.advLink}
              hitSlop={6}
            >
              <Ionicons name="wallet-outline" size={15} color={colors.brandPrimary} />
              <Text style={styles.advLinkText}>Giving a driver advance? Use Give Advance</Text>
              <Ionicons name="chevron-forward" size={14} color={colors.brandPrimary} />
            </Pressable>
          ) : null}

          <View style={styles.dateRow}>
            <View style={{ flex: 1 }}>
              <DateField testID="add-expense-date" label="Date" value={dateText} onChange={setDateText} error={error?.date} />
            </View>
            {!isSupervisor ? (
              <View style={{ flex: 1.15 }}>
                <Text style={styles.paidLabel}>Paid via</Text>
                <View style={styles.paidRow}>
                  {PAID_VIA.map((m) => (
                    <Pressable
                      key={m}
                      testID={`add-expense-paid-${m}`}
                      onPress={() => setPaidVia(m)}
                      style={[styles.paidChip, paidVia === m && styles.paidChipOn]}
                    >
                      <Ionicons
                        name={(paidVia === m ? "checkmark-circle" : PAID_ICON[m]) as any}
                        size={16}
                        color={paidVia === m ? colors.brandPrimary : colors.onSurfaceSecondary}
                      />
                      <Text style={[styles.paidText, paidVia === m && styles.paidTextOn]}>{m}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </View>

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
                      <Ionicons name="warning-outline" size={13} color={colors.error} /> Insufficient Advance Balance — you only have{" "}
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
            label="Note"
            value={note}
            onChangeText={setNote}
          />
          <BillPhotoField
            label="Bill Photo"
            value={billPhoto}
            onChange={(u) => setBillPhoto(u || "")}
            testID="add-expense-bill-photo"
          />

          {!editing ? (
            <>
              <View style={styles.recentHead}>
                <Text style={[styles.section, { marginTop: 0, marginBottom: 0 }]}>RECENT EXPENSES</Text>
                {items.length > 3 ? (
                  <Pressable testID="add-expense-view-all" onPress={() => router.push("/monthly-expense-report")} hitSlop={8}>
                    <Text style={styles.viewAll}>View all</Text>
                  </Pressable>
                ) : null}
              </View>
              {!firstLoadDone && items.length === 0 ? (
                <ListSkeleton rows={3} />
              ) : items.length === 0 ? (
                <Text style={styles.empty}>No expenses yet</Text>
              ) : (
                items.slice(0, 3).map((e) => {
                  const cat = CATEGORIES.find((c) => c.key === e.category);
                  const drv = e.driverId ? drivers.find((d) => d.id === e.driverId)?.name : "";
                  const veh = e.vehicleId ? vehicles.find((v) => v.id === e.vehicleId)?.number : "";
                  return (
                    <Pressable
                      key={e.id}
                      testID={`expense-row-${e.id}`}
                      onPress={() => setRowSheet({ open: true, item: e })}
                      style={({ pressed }) => [styles.row, pressed && { opacity: 0.85 }]}
                    >
                      <View style={styles.rowIcon}>
                        <MaterialCommunityIcons name={(cat?.icon || "cash-minus") as any} size={18} color={colors.brandPrimary} />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.rowCat}>{e.category}</Text>
                        <Text style={styles.rowNote} numberOfLines={1}>
                          {[formatDate(e.date), veh, drv, e.paymentMethod, e.note].filter(Boolean).join(" • ")}
                        </Text>
                      </View>
                      {e.billPhoto ? <Ionicons name="receipt-outline" size={15} color={colors.muted} /> : null}
                      <Text style={styles.rowAmt}>{formatCurrency(e.amount)}</Text>
                    </Pressable>
                  );
                })
              )}
            </>
          ) : null}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <Button
            testID="add-expense-save"
            label={editing ? "Update Expense" : "Save Expense"}
            onPress={onSave}
            disabled={saving}
            variant="primary"
            fullWidth
            singleLine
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
            ? `${rowSheet.item.category}  ${formatDate(rowSheet.item.date)}`
            : undefined
        }
        actions={[
          // View Bill — only when the expense has an attached bill photo.
          // Tapping opens the full-screen preview right from this popup.
          ...(rowSheet.item?.billPhoto
            ? [
                {
                  key: "view-bill",
                  label: "View Bill",
                  icon: "🧾",
                  tone: "brand" as const,
                  testID: "expense-view-bill",
                  onPress: () =>
                    rowSheet.item?.billPhoto &&
                    setViewBill(rowSheet.item.billPhoto),
                },
              ]
            : []),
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
      {/* Full-screen bill photo preview (opened from the row sheet's
          "View Bill" action). */}
      <BillPhotoPreview
        testID="expense-bill-preview"
        uri={viewBill || undefined}
        visible={viewBill !== null}
        onClose={() => setViewBill(null)}
      />

      <ConfirmPopup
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
              toast.success("Expense deleted.");
              await load();
            },
          },
        ]}
      />

      <PickerModal
        visible={showVehicle}
        onClose={() => setShowVehicle(false)}
        title="Select Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={setVehicleId}
        emptyText="No vehicles yet"
        testID="add-expense-vehicle-picker"
      />
      <PickerModal
        visible={showDriver}
        onClose={() => setShowDriver(false)}
        title="Select Driver"
        options={drivers
          .filter((d) => !d.disabled || d.id === driverId)
          .map((d) => ({ id: d.id, label: d.name, hint: d.phone }))}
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
  amountCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginBottom: spacing.lg,
  },
  amountLabel: { ...fieldLabelStyle },
  amountRow: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  amountRs: { fontSize: 28, fontWeight: "700", color: colors.onSurface, marginRight: 6 },
  amountInput: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: "700", color: colors.onSurface, paddingVertical: 4 },
  fieldErr: { color: colors.error, fontSize: 12, fontWeight: "600", marginTop: 4 },
  catGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: spacing.md, marginBottom: spacing.lg },
  catCell: { width: "25%", alignItems: "center", gap: 6, minHeight: 72 },
  catIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  catIconOn: { backgroundColor: colors.brandPrimary },
  catLabel: { fontSize: 12.5, fontWeight: "500", color: colors.onSurfaceSecondary },
  catLabelOn: { color: colors.brandPrimary, fontWeight: "700" },
  advLink: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, marginTop: -4, marginBottom: spacing.md },
  advLinkText: { fontSize: 13, fontWeight: "500", color: colors.brandPrimary },
  dateRow: { flexDirection: "row", gap: spacing.md },
  paidLabel: { ...fieldLabelStyle },
  paidRow: { flexDirection: "row", gap: 6 },
  paidChip: { flex: 1, minHeight: 52, gap: 2, borderRadius: 8, borderWidth: 1, borderColor: colors.inputBorder, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  paidChipOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  paidText: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  paidTextOn: { color: colors.brandPrimary, fontWeight: "700" },
  recentHead: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: spacing.xl, marginBottom: spacing.sm },
  viewAll: { fontSize: 13, fontWeight: "600", color: colors.brandPrimary },
  rowIcon: { width: 34, height: 34, borderRadius: 17, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  groupLabel: { ...fieldLabelStyle },


  footer: { ...footerBar, },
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
    marginBottom: spacing.lg,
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
