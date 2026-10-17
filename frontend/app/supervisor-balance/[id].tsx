import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  formatDcNo,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { BillPhotoField } from "../../src/BillPhotoField";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addDriverAdvance,
  addDriverSettlement,
  addExpense,
  addSupervisorAdvance,
  addSupervisorSettlement,
  deleteExpense,
  deleteSupervisorLedgerEntry,
  deleteTrip,
  formatCurrency,
  dayKeyOf,
  getDriver,
  getDriverBalance,
  getSupervisorBalance,
  getUserById,
  listTrips,
  updateExpense,
  updateSupervisorLedgerEntry,
} from "../../src/store";
import type {
  SupervisorLedgerRow,
} from "../../src/store";
import type { SupervisorLedgerType, Trip, User } from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { DateField } from "../../src/DateField";
import { colors, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";
import { useAuth } from "../../src/auth";

/**
 * Detail page for a single supervisor's advance & expense ledger.
 * Admin can see date-wise transactions and add advances or record a
 * settlement. Supervisors themselves can also open this page to view
 * their own balance (route is gated by AuthGate → only accessible for
 * the supervisor whose id matches the current session).
 */
export default function SupervisorBalanceDetailScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // `type=driver` reuses this same screen to render a driver's advance
  // ledger using the EXACT same layout as the supervisor balance page.
  // Everything else (styles, modals, section headers) stays identical;
  // only the data source and the save/edit calls swap when kind=driver.
  const params = useLocalSearchParams<{ id: string; type?: string }>();
  const supervisorId = params.id as string;
  const kind: "supervisor" | "driver" =
    params.type === "driver" ? "driver" : "supervisor";
  const isDriver = kind === "driver";

  // VIEWER's role — settlements are an owner-side action, so the PAY
  // pill is hidden when a DRIVER is viewing the ledger (client rule,
  // Oct 2026). Admin and Supervisor keep seeing it exactly as before.
  const { user: me } = useAuth();
  const canSettle = me?.role !== "driver";

  const [supervisor, setSupervisor] = useState<User | null>(null);
  // Only set when kind=driver. Carries the display name + optional
  // phone used in the header subtitle.
  const [driverName, setDriverName] = useState<string>("");
  const [snapshot, setSnapshot] = useState<Awaited<
    ReturnType<typeof getSupervisorBalance>
  > | null>(null);
  // Trips + the driver's linked login id — needed by the date-wise
  // Advance Payments section to list each load (Customer / DC / Qty /
  // Rate / Amount) that deducted from a day's advance.
  const [allTrips, setAllTrips] = useState<Trip[]>([]);
  const [driverUserId, setDriverUserId] = useState<string | null>(null);
  const [addAdvanceOpen, setAddAdvanceOpen] = useState(false);
  // Dedicated "Add Diesel / Fuel" sheet — captures amount, date and an
  // optional note (pump name / litres) and posts an expense entry
  // categorised "Diesel/Fuel" so the summary tile and ledger rows pick
  // it up automatically (Oct 2026 client request).
  const [addFuelOpen, setAddFuelOpen] = useState(false);
  const [fuelAmount, setFuelAmount] = useState("");
  const [fuelNote, setFuelNote] = useState("");
  const [fuelDate, setFuelDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [fuelSaving, setFuelSaving] = useState(false);
  // Diesel bill photo (REQUIRED per client, Oct 2026) + the ledger's
  // tappable-thumbnail preview state.
  const [fuelPhoto, setFuelPhoto] = useState("");
  const [fuelPhotoErr, setFuelPhotoErr] = useState<string | undefined>();
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const win = useWindowDimensions();
  const [settleOpen, setSettleOpen] = useState(false);
  // Direction of the settlement sheet. "collect" = Driver returns
  // money to Owner (reduces positive remaining); "pay" = Owner
  // reimburses the Driver (closes a negative remaining toward ₹0,
  // written as a settlement row tagged "[REIM]" so the math stays
  // simple). The two directions share the SAME sheet UI, only the
  // header + prefill differ.
  const [settleMode, setSettleMode] = useState<"collect" | "pay">("collect");
  // Cap enforced on the amount input so a settlement can never flip
  // the sign of the section (accounting-safety rule, Oct 2026).
  const [settleCap, setSettleCap] = useState<number>(0);
  // Date the settlement posts to. Editable in the modal (YYYY-MM-DD).
  // Section SETTLE prefills the section's own date so that section
  // flips to SETTLED; the generic Settle button defaults to today.
  const [settleDate, setSettleDate] = useState<string | null>(null);
  // The date-wise advance section this settlement BELONGS to (the card
  // where SETTLE was tapped). Stored on the record as `advanceDate` so
  // the settlement stays inside that card even when the user picks a
  // different settlement date. Null = generic settle (not from a card).
  const [settleAdvanceDate, setSettleAdvanceDate] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  // Payment mode for the new Advance (Cash / UPI / Bank / Cheque). We
  // default to Cash because it's the most common walk-up scenario.
  const [advanceMethod, setAdvanceMethod] = useState("Cash");

  // Edit / clear state for the "Transaction History — Today" card.
  // The "L:" prefix on ledger rows must be stripped before hitting the
  // backend. Trip/expense rows are read-only from this screen.
  const [editRow, setEditRow] = useState<SupervisorLedgerRow | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editType, setEditType] = useState<SupervisorLedgerType>("advance");
  const [editMode, setEditMode] = useState("");
  const [editDate, setEditDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editErr, setEditErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supervisorId) return;
    if (isDriver) {
      const [d, s, ts] = await Promise.all([
        getDriver(supervisorId),
        getDriverBalance(supervisorId),
        listTrips(),
      ]);
      setDriverName(d?.name || "Driver");
      setDriverUserId(d?.userId || null);
      setSupervisor(null);
      setSnapshot(s);
      setAllTrips(ts);
    } else {
      const [u, s, ts] = await Promise.all([
        getUserById(supervisorId),
        getSupervisorBalance(supervisorId),
        listTrips(),
      ]);
      setSupervisor(u || null);
      setDriverName("");
      setDriverUserId(null);
      setSnapshot(s);
      setAllTrips(ts);
    }
  }, [supervisorId, isDriver]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);
  /* ── Date-wise Advance Payment sections ─────────────────────────
     One section per date that received a wallet advance. Under each
     date heading we list every load (Customer / DC / Qty / Rate /
     Amount) and expense usage that deducted from that day's advance
     in chronological order, showing the running Remaining Balance
     after each deduction. Same-date settlements appear inside the
     same section. Footer: SETTLED when the day's advance is fully
     consumed/returned, otherwise REMAINING ₹X. New advance days
     create new sections — previous records are never touched. */
  const advanceSections = useMemo(() => {
    if (!snapshot) return [];
    type Item = {
      id: string;
      kind: "load" | "usage" | "settlement";
      sortKey: string;
      title: string;
      lines: string[];
      amount: number;
      remainingAfter: number;
      // Diesel/Fuel bill photo (usage rows only) — tappable thumbnail.
      photo?: string | null;
    };
    // Per-date wallet advances — keep the individual payment rows too,
    // so a date with MULTIPLE payments (Cash + PhonePe + GPay…) can
    // show a payment-wise breakdown inside its card (Oct 2026).
    // (Admin direct-pay rows carry amount 0 in the snapshot feed, so
    // they never open a section.)
    const advByDate = new Map<
      string,
      { total: number; rows: SupervisorLedgerRow[] }
    >();
    const usageByDate = new Map<string, SupervisorLedgerRow[]>();
    const settleByDate = new Map<string, SupervisorLedgerRow[]>();
    for (const r of snapshot.rows) {
      const d = dayKeyOf(r.date);
      if (!d) continue;
      if (r.kind === "advance" && r.amount > 0) {
        const cur = advByDate.get(d) || { total: 0, rows: [] };
        cur.total += r.amount;
        cur.rows.push(r);
        advByDate.set(d, cur);
      } else if (r.kind === "expense") {
        const list = usageByDate.get(d) || [];
        list.push(r);
        usageByDate.set(d, list);
      } else if (r.kind === "settlement") {
        // Settlements initiated from a section carry `advanceDate` —
        // they stay inside THAT advance card even when the settlement
        // date itself is different. Legacy rows (no advanceDate) fall
        // back to same-date attachment.
        const key = dayKeyOf(r.advanceDate) || d;
        const list = settleByDate.get(key) || [];
        list.push(r);
        settleByDate.set(key, list);
      }
    }
    if (advByDate.size === 0) return [];
    // Loads that deducted from the advance wallet — the exact same
    // filters the balance math uses, so the sections always tie out.
    // Trip dates are converted to the LOCAL calendar day (an ISO
    // timestamp like 2026-10-05T18:30Z IS 06-10 in IST).
    const loadTrips = allTrips.filter((t) => {
      const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
      if (amt <= 0) return false;
      if (isDriver) {
        return (
          t.driverId === supervisorId &&
          t.paymentSource === "advance" &&
          // Self-loaded by the driver OR pinned to this driver's wallet
          // by an admin/supervisor on the Loading sheet (Oct 2026).
          ((driverUserId != null && t.loadingByUserId === driverUserId) ||
            t.advanceWalletDriverId === supervisorId)
        );
      }
      return (
        t.createdByUserId === supervisorId &&
        t.paymentSource !== "admin_paid" &&
        // Driver-wallet trips deduct from the driver's advance, never
        // from the supervisor's — no double count.
        !t.advanceWalletDriverId
      );
    });
    // One section per advance date, oldest first for FIFO allocation.
    const sectionsArr: {
      date: string;
      advanceTotal: number;
      payments: SupervisorLedgerRow[];
      items: Item[];
      remaining: number;
    }[] = [...advByDate.entries()]
      .map(([date, v]) => ({
        date,
        advanceTotal: v.total,
        payments: [...v.rows].sort((a, b) =>
          (a.createdAt || "").localeCompare(b.createdAt || ""),
        ),
        items: [] as Item[],
        remaining: v.total,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
    // Every load / usage that drew from the advance wallet, in
    // chronological order. STRICT DATE LINKAGE (client request, Oct
    // 2026): a deduction belongs ONLY to the advance recorded on its
    // OWN date — other dates' advances never absorb it, and a day
    // with no advance shows nothing here.
    type Deduction = Item & { date: string };
    const allDeductions: Deduction[] = [];
    for (const t of loadTrips) {
      const amt = (t.purchaseQuantity || 0) * (t.purchaseRate || 0);
      allDeductions.push({
        id: `load-${t.id}`,
        kind: "load",
        date: dayKeyOf(t.date),
        sortKey: t.createdAt || "",
        title: `Customer: ${t.customerName || "-"}`,
        lines: [
          `DC ${formatDcNo(t.dcNo) || "-"}`,
          `Quantity: ${t.purchaseQuantity} Ton  Rate: ${formatCurrency(t.purchaseRate || 0)}`,
        ],
        amount: amt,
        remainingAfter: 0,
      });
    }
    for (const [d, rows] of usageByDate) {
      for (const r of rows) {
        allDeductions.push({
          id: `usage-${r.id}`,
          kind: "usage",
          date: d,
          sortKey: r.createdAt || "",
          title: r.label,
          lines: r.note ? [r.note] : [],
          amount: Math.abs(r.amount),
          remainingAfter: 0,
          photo: r.billPhoto || null,
        });
      }
    }
    allDeductions.sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.sortKey.localeCompare(b.sortKey),
    );
    for (const d of allDeductions) {
      // Same-date ONLY: the advance date itself decides what sits under
      // it. No FIFO carry-over, no fallback section.
      const sec = sectionsArr.find((s) => s.date === d.date);
      if (!sec) continue;
      sec.remaining -= d.amount;
      d.remainingAfter = sec.remaining;
      sec.items.push(d);
    }
    // Settlements land inside the card they belong to (advanceDate
    // link), applied chronologically, each showing its own selected
    // settlement date. Notes starting with "[REIM]" are the reverse
    // direction — Owner paid the Driver/Supervisor; those ADD to
    // remaining (push it toward ₹0 from the red side).
    for (const [date, rows] of settleByDate) {
      const sec = sectionsArr.find((s) => s.date === date);
      if (!sec) continue;
      const chrono = [...rows].sort((a, b) =>
        (a.createdAt || "").localeCompare(b.createdAt || ""),
      );
      for (const r of chrono) {
        const isReim = (r.note || "").trim().startsWith("[REIM]");
        if (isReim) {
          sec.remaining += Math.abs(r.amount);
        } else {
          sec.remaining -= Math.abs(r.amount);
        }
        const cleanNote = (r.note || "")
          .replace(/^\s*\[REIM\]\s*/, "")
          .trim();
        const dateLine = `Settlement for ${formatSecDate(r.date)}`;
        sec.items.push({
          id: `settle-${r.id}`,
          kind: "settlement",
          sortKey: r.createdAt || "",
          title: isReim
            ? "Paid to Driver by Owner"
            : "Collected from Driver",
          lines: [
            dateLine,
            ...(cleanNote &&
            cleanNote !== dateLine &&
            cleanNote !== "Balance settled"
              ? [cleanNote]
              : []),
          ],
          amount: Math.abs(r.amount),
          // Deductions display shows amount with a leading "−". For
          // REIM rows we want it to read as a credit; the deduction
          // row component flips sign based on the `kind` label.
          remainingAfter: sec.remaining,
        });
      }
    }
    // Display newest date first; previous records are never altered.
    sectionsArr.sort((a, b) => b.date.localeCompare(a.date));
    return sectionsArr;
  }, [snapshot, allTrips, isDriver, supervisorId, driverUserId]);


  const openAddAdvance = () => {
    setAmount("");
    setNote("");
    setAdvanceMethod("Cash");
    setAddAdvanceOpen(true);
  };
  const openSettle = () => {
    setAmount("");
    setNote("");
    setSettleDate(new Date().toISOString().slice(0, 10));
    setSettleAdvanceDate(null);
    setSettleOpen(true);
  };
  // Reset + open the dedicated Diesel / Fuel sheet. Amount is the only
  // required field; today's date and an empty note are the defaults.
  const openAddFuel = () => {
    setFuelAmount("");
    setFuelNote("");
    setFuelDate(new Date().toISOString().slice(0, 10));
    setFuelPhoto("");
    setFuelPhotoErr(undefined);
    setAddFuelOpen(true);
  };
  const saveFuel = async () => {
    const amt = Number((fuelAmount || "").replace(/,/g, ""));
    if (!amt || amt <= 0) {
      toast.show("Enter a valid fuel amount", "error");
      return;
    }
    // Bill photo is REQUIRED (client rule, Oct 2026) — the diesel bill
    // is the proof for this wallet deduction.
    if (!fuelPhoto) {
      setFuelPhotoErr("Diesel bill photo is required");
      toast.show("Please upload the diesel bill photo", "error");
      return;
    }
    setFuelSaving(true);
    try {
      // Diesel/Fuel is just a regular wallet expense with a fixed
      // category — the snapshot picker in store.ts matches it by
      // /diesel|fuel/i to roll into totalDiesel and the ledger rows
      // flow through as "usage" items on the matching advance date.
      await addExpense({
        date: fuelDate,
        category: "Diesel/Fuel",
        amount: amt,
        note: fuelNote.trim() || undefined,
        driverId: isDriver ? supervisorId : null,
        createdByUserId: isDriver ? null : supervisorId,
        paymentSource: "advance",
        billPhoto: fuelPhoto,
      });
      toast.show("Diesel / Fuel entry saved", "success");
      setFuelPhoto("");
      setFuelPhotoErr(undefined);
      setAddFuelOpen(false);
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Could not save fuel entry", "error");
    } finally {
      setFuelSaving(false);
    }
  };

  // ── Section-level actions (SETTLE / EDIT / DELETE per advance date)
  // Pre-fills the Settle modal with the section's current remaining
  // balance and the section's date as the default settlement date —
  // both editable. The settlement is tagged with the section's date
  // (advanceDate) so it ALWAYS stays inside this card, while the entry
  // itself displays whatever settlement date the user picked.
  const openSectionSettle = (sec: {
    date: string;
    remaining: number;
  }) => {
    setSettleMode("collect");
    setSettleCap(Math.max(0, sec.remaining));
    setAmount(sec.remaining > 0 ? String(Math.round(sec.remaining)) : "");
    setNote("");
    setSettleDate(sec.date);
    setSettleAdvanceDate(sec.date);
    setSettleOpen(true);
  };
  // Mirror of openSectionSettle for the OPPOSITE direction: Owner is
  // paying the Driver/Supervisor the extra amount owed. Writes a
  // "[REIM]"-tagged settlement so the balance math treats it as a
  // negative settlement and the section climbs back toward ₹0.
  const openSectionPay = (sec: { date: string; remaining: number }) => {
    const owed = Math.max(0, -sec.remaining);
    setSettleMode("pay");
    setSettleCap(owed);
    setAmount(owed > 0 ? String(Math.round(owed)) : "");
    setNote("");
    setSettleDate(sec.date);
    setSettleAdvanceDate(sec.date);
    setSettleOpen(true);
  };
  // Opens the Edit modal pre-pointed at the day's advance row. If the
  // day had multiple advances we edit the first — subsequent edits
  // can be done row-by-row from the full "See History" page.
  // DELETE scoped to a single advance date — allowed ONLY once the
  // section is fully settled (Remaining = ₹0.00, client rule Oct
  // 2026). The confirmation modal is mandatory; on confirm we
  // permanently remove EVERYTHING linked to that advance: the advance
  // payment rows, same-date usage/diesel expenses, settlements AND
  // the linked trips (soft-delete tombstones, so they vanish from
  // History / Ledger / Reports / Dashboard on every synced device).
  const [deleteSectionTarget, setDeleteSectionTarget] = useState<{
    date: string;
  } | null>(null);
  const deleteSectionAdvance = (sec: { date: string; remaining: number }) => {
    // Hard guard — the button is hidden unless Remaining is exactly
    // ₹0, but never trust UI state alone for a destructive action.
    if (sec.remaining !== 0) return;
    setDeleteSectionTarget({ date: sec.date });
  };
  const confirmDeleteSectionAdvance = async () => {
    const target = deleteSectionTarget;
    setDeleteSectionTarget(null);
    if (!target || !snapshot) return;
    const sec = advanceSections.find((s) => s.date === target.date);
    if (!sec || sec.remaining !== 0) return;
    let removed = 0;
    const dropRow = async (prefixedId: string) => {
      const raw = prefixedId.replace(/^[LE]:/, "");
      if (prefixedId.startsWith("L:")) {
        await deleteSupervisorLedgerEntry(raw);
      } else {
        await deleteExpense(raw);
      }
      removed++;
    };
    // 1) The advance payment rows themselves.
    for (const r of sec.payments) {
      try {
        await dropRow(r.id);
      } catch {
        /* best-effort — continue */
      }
    }
    // 2) Everything the advance paid for + its settlements.
    for (const it of sec.items) {
      try {
        if (it.kind === "load") {
          await deleteTrip(it.id.replace(/^load-/, ""));
          removed++;
        } else if (it.kind === "usage") {
          await dropRow(it.id.replace(/^usage-/, ""));
        } else if (it.kind === "settlement") {
          await dropRow(it.id.replace(/^settle-/, ""));
        }
      } catch {
        /* best-effort — continue */
      }
    }
    toast.show(
      removed
        ? `Advance deleted permanently  ${removed} linked ${
            removed === 1 ? "record" : "records"
          } removed`
        : "Nothing to delete",
      removed ? "success" : "info",
    );
    await load();
  };
  // Per-payment delete (breakdown rows inside a date card) — removes
  // ONLY that single payment, never its siblings on the same date.
  const [deleteRowTarget, setDeleteRowTarget] =
    useState<SupervisorLedgerRow | null>(null);
  const confirmDeleteRow = async () => {
    const r = deleteRowTarget;
    setDeleteRowTarget(null);
    if (!r) return;
    const raw = r.id.replace(/^[LE]:/, "");
    try {
      if (r.id.startsWith("L:")) {
        await deleteSupervisorLedgerEntry(raw);
      } else {
        await deleteExpense(raw);
      }
      toast.show("Advance payment deleted", "success");
    } catch (e: any) {
      toast.show(e?.message || "Could not delete payment", "error");
    }
    await load();
  };
  // Icon per payment method for the breakdown rows.
  const methodIcon = (m?: string | null): string => {
    const v = (m || "").toLowerCase();
    if (v === "cash") return "cash-outline";
    if (v.includes("phone") || v.includes("gpay") || v.includes("upi") || v.includes("paytm"))
      return "phone-portrait-outline";
    if (v.includes("bank") || v.includes("card") || v.includes("online"))
      return "card-outline";
    return "wallet-outline";
  };
  const submitAdvance = async () => {
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      toast.show("Enter a valid amount");
      return;
    }
    setSaving(true);
    try {
      if (isDriver) {
        await addDriverAdvance(supervisorId, a, {
          note: note.trim() || `${advanceMethod} advance`,
          paymentMethod: advanceMethod,
        });
      } else {
        await addSupervisorAdvance(supervisorId, a, {
          note: note.trim() || `${advanceMethod} advance`,
          paymentMethod: advanceMethod,
        });
      }
      toast.show(
        `Advance of ${formatCurrency(a)}  ${advanceMethod} recorded`,
      );
      setAddAdvanceOpen(false);
      await load();
    } finally {
      setSaving(false);
    }
  };
  const submitSettle = async () => {
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      toast.show("Enter a valid amount");
      return;
    }
    // Accounting-safety: never let a settlement flip the sign of the
    // section. If the user tries to over-settle (collect more than
    // owed, or over-pay more than extra), cap silently at the exact
    // remaining — mirrors how a bank won't let you overpay a loan.
    const capped = settleCap > 0 ? Math.min(a, settleCap) : a;
    setSaving(true);
    try {
      // Validate the editable date (YYYY-MM-DD). Section-initiated
      // settles default to the section's own date so that section
      // deducts it and flips to SETTLED.
      const date = (settleDate || "").trim();
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        toast.show("Enter the date as YYYY-MM-DD");
        setSaving(false);
        return;
      }
      // `advanceDate` pins the settlement to the section it was
      // initiated from (never moves to another date's card); `date` is
      // the user-selected settlement date shown on the entry.
      const advanceDate = settleAdvanceDate || undefined;
      // Note tag — [REIM] means "Owner paid the Driver" so the
      // balance math treats this as a credit toward ₹0 instead of a
      // debit (see getSupervisorBalance / getDriverBalance + the
      // advanceSections memo).
      const userNote = note.trim();
      const defaultLabel =
        settleMode === "pay"
          ? "Paid to Driver by Owner"
          : "Collected from Driver";
      const finalNote =
        settleMode === "pay"
          ? `[REIM] ${userNote || defaultLabel}`
          : userNote || defaultLabel;
      if (isDriver) {
        await addDriverSettlement(supervisorId, capped, {
          note: finalNote,
          date: date || undefined,
          advanceDate,
        });
      } else {
        await addSupervisorSettlement(supervisorId, capped, {
          note: finalNote,
          date: date || undefined,
          advanceDate,
        });
      }
      toast.show(
        settleMode === "pay"
          ? `Paid ${formatCurrency(capped)} to Driver`
          : `Collected ${formatCurrency(capped)} from Driver`,
      );
      setSettleOpen(false);
      setSettleDate(null);
      setSettleAdvanceDate(null);
      setSettleMode("collect");
      setSettleCap(0);
      await load();
    } finally {
      setSaving(false);
    }
  };

  const openEdit = (r: SupervisorLedgerRow) => {
    setEditRow(r);
    setEditAmount(String(Math.abs(r.amount)));
    setEditType(r.kind === "advance" ? "advance" : "settlement");
    setEditMode(r.paymentMethod || "");
    setEditDate((r.date || "").slice(0, 10));
    setEditNote(r.note || "");
    setEditErr(null);
  };

  const saveEdit = async () => {
    if (!editRow) return;
    const amt = parseFloat(editAmount);
    if (!amt || amt <= 0) {
      setEditErr("Enter a valid amount");
      return;
    }
    if (!editDate) {
      setEditErr("Pick a date");
      return;
    }
    setEditSaving(true);
    setEditErr(null);
    try {
      if (editRow.id.startsWith("E:")) {
        // Driver advance rows (and the supervisor "trip purchase" /
        // "expense" rows that reach this branch for completeness) are
        // backed by the expenses collection — not supervisor_ledger.
        // We patch the Expense directly and let the balance snapshot
        // re-compute on reload.
        const rawId = editRow.id.replace(/^E:/, "");
        // Map ledger type back to the matching expense category so
        // flipping advance ↔ settlement during edit works for drivers.
        const nextCategory =
          editType === "advance"
            ? "Driver Advance"
            : // The "settlement" type on a driver row is a salary pay-out.
              "Driver Salary";
        await updateExpense(rawId, {
          amount: amt,
          date: editDate,
          note: editNote.trim() || undefined,
          paymentMethod: editMode.trim() || null,
          ...(isDriver ? { category: nextCategory } : {}),
        } as any);
      } else {
        const rawId = editRow.id.replace(/^L:/, "");
        await updateSupervisorLedgerEntry(rawId, {
          type: editType,
          amount: amt,
          date: editDate,
          note: editNote.trim() || undefined,
          paymentMethod: editMode.trim() || null,
        });
      }
      toast.show("Transaction updated");
      setEditRow(null);
      await load();
    } catch (e: any) {
      setEditErr(e?.message || "Could not save changes");
    } finally {
      setEditSaving(false);
    }
  };

  if ((!supervisor && !isDriver) || !snapshot) {
    return (
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <ScreenHeader
          title={isDriver ? "Driver Balance" : "Supervisor Balance"}
          onBack={() => router.back()}
        />
        <View style={styles.emptyBox}>
          <Text style={styles.emptyTxt}>Loading…</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={isDriver ? driverName : supervisor?.name || ""}
        subtitle="Advance & expense ledger"
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
      >
        <View style={styles.summaryCard} testID="sup-balance-summary">
          <Text style={styles.summaryLbl}>Remaining Balance</Text>
          <Text
            style={[
              styles.summaryAmt,
              snapshot.remaining < 0 && { color: colors.danger },
            ]}
          >
            {formatCurrency(snapshot.remaining)}
          </Text>
          <View style={styles.summaryGrid}>
            <SummaryCell
              label="Total Advance"
              value={formatCurrency(snapshot.totalAdvance)}
            />
            <SummaryCell
              label="Today's Expenses"
              value={formatCurrency(snapshot.todayExpenses)}
            />
            <SummaryCell
              label="Total Expenses"
              value={formatCurrency(snapshot.totalExpenses)}
            />
            <SummaryCell
              label="Settled"
              value={formatCurrency(snapshot.totalSettled)}
            />
            <SummaryCell
              label="Trip Purchases"
              value={formatCurrency(snapshot.totalTrips)}
            />
            <SummaryCell
              label="Diesel / Fuel"
              value={formatCurrency(snapshot.totalDiesel)}
            />
          </View>
        </View>

        {/* Primary quick-action — diesel/fuel paid out of the advance
            wallet. CONDITION (client rule, Oct 2026): active & clickable
            ONLY while the wallet actually holds advance money (Total
            Advance > 0 AND Remaining > 0). With no advance — or after
            everything is settled/deleted — it stays visible but greyed
            and non-clickable, and re-enables automatically the moment
            a fresh advance lands. */}
        {(() => {
          const canAddFuel =
            !!snapshot &&
            (snapshot.totalAdvance || 0) > 0 &&
            (snapshot.remaining || 0) > 0;
          return (
            <View style={styles.quickActions}>
              <Pressable
                testID="ledger-add-fuel"
                onPress={canAddFuel ? openAddFuel : undefined}
                disabled={!canAddFuel}
                style={({ pressed }) => [
                  styles.fuelBtn,
                  !canAddFuel && styles.fuelBtnDisabled,
                  pressed && canAddFuel && { opacity: 0.9 },
                ]}
              >
                <Ionicons
                  name="car-outline"
                  size={18}
                  color={canAddFuel ? "#FFFFFF" : colors.muted}
                />
                <Text
                  style={[
                    styles.fuelBtnText,
                    !canAddFuel && { color: colors.muted },
                  ]}
                >
                  Add Diesel / Fuel
                </Text>
              </Pressable>
            </View>
          );
        })()}

        <View style={{ height: spacing.sm }} />

        {/* ── ADVANCE PAYMENTS — DATE WISE ──────────────────────────
            One card per advance date: heading carries the day's total
            advance, loads/usage rows deduct with a running Remaining
            Balance after each, same-date settlements sit inside, and
            the footer stamps SETTLED or REMAINING ₹X. */}
        {advanceSections.length > 0 ? (
          <>
            <View style={styles.sectionHead}>
              <View style={{ flex: 1 }}>
                <Text style={styles.timelineTitle}>Advance Payments</Text>
                <Text style={styles.sectionSub}>
                  Date-wise advance & load deduction
                </Text>
              </View>
            </View>
            {advanceSections.map((sec) => (
              <View
                key={sec.date}
                style={styles.advSecCard}
                testID={`advsec-${sec.date}`}
              >
                {/* Header — date + payment count on the left, the day's
                    total advance on the right. One calm row, no noise. */}
                <View style={styles.advSecHeadRow}>
                  <View style={{ flex: 1 }}>
                    <Text
                      style={styles.advSecDate}
                      maxFontSizeMultiplier={1.1}
                    >
                      {formatSecDate(sec.date)}
                    </Text>
                    <Text
                      style={styles.advSecDateSub}
                      numberOfLines={1}
                      maxFontSizeMultiplier={1.1}
                    >
                      Advance Amount
                      {sec.payments.length > 1
                        ? `  ${sec.payments.length} payments`
                        : ""}
                    </Text>
                  </View>
                  <Text
                    style={styles.advSecTotal}
                    numberOfLines={1}
                    maxFontSizeMultiplier={1.1}
                  >
                    {formatCurrency(sec.advanceTotal)}
                  </Text>
                </View>
                <View style={styles.advSecDivider} />
                {/* Payment rows — ALWAYS shown (client rule, Oct 2026):
                    every advance must display where the money came
                    from (method + "Given by" + time) and carry its own
                    edit/delete icons, even on single-payment days.
                    Amount stays in a strict right column so the numbers
                    scan like a bank statement. */}
                {sec.payments.map((p, pi) => (
                  <View
                    key={p.id}
                    style={[styles.advSecRow, pi > 0 && styles.advSecRowBorder]}
                  >
                    <View style={styles.advSecIconBox}>
                      <Ionicons
                        name={methodIcon(p.paymentMethod) as any}
                        size={16}
                        color={colors.onSurfaceSecondary}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={styles.advSecRowTitle}
                        maxFontSizeMultiplier={1.1}
                      >
                        {p.paymentMethod || "Payment"}
                      </Text>
                      <Text
                        style={styles.advSecRowSub}
                        maxFontSizeMultiplier={1.1}
                      >
                        {[
                          formatTimeHM(p.createdAt),
                          p.givenBy ? `Given by ${p.givenBy}` : null,
                        ]
                          .filter(Boolean)
                          .join("  ")}
                      </Text>
                    </View>
                    <Text
                      style={styles.advSecPayAmt}
                      maxFontSizeMultiplier={1.1}
                    >
                      {formatCurrency(p.amount)}
                    </Text>
                    {/* Compact ghost actions pinned to the right of
                        the amount — keeps the title column clean
                        and stops the icons from dominating the row.
                        Hidden for DRIVER viewers (client rule, Oct
                        2026) — edit/delete stay admin/supervisor-only. */}
                    {canSettle ? (
                      <View style={styles.advSecRowActions}>
                        <Pressable
                          testID={`pay-edit-${p.id}`}
                          onPress={() => openEdit(p)}
                          hitSlop={10}
                          style={({ pressed }) =>
                            pressed && { opacity: 0.6 }
                          }
                        >
                          <Ionicons
                            name="create-outline"
                            size={13}
                            color={colors.muted}
                          />
                        </Pressable>
                        <Pressable
                          testID={`pay-del-${p.id}`}
                          onPress={() => setDeleteRowTarget(p)}
                          hitSlop={10}
                          style={({ pressed }) =>
                            pressed && { opacity: 0.6 }
                          }
                        >
                          <Ionicons
                            name="trash-outline"
                            size={13}
                            color={colors.muted}
                          />
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))}
                {/* Deductions & settlements — running balance tucked
                    directly under each amount so the right edge reads
                    as ONE financial column. */}
                {sec.items.length === 0 ? (
                  <Text style={styles.advSecEmpty}>
                    No loads or settlements on this date.
                  </Text>
                ) : (
                  sec.items.map((it, ii) => (
                    <View
                      key={it.id}
                      style={[
                        styles.advSecRow,
                        // Payment rows above always render, so every
                        // deduction row needs the hairline separator.
                        styles.advSecRowBorder,
                      ]}
                    >
                      <View style={styles.advSecIconBox}>
                        <Ionicons
                          name={
                            it.kind === "load"
                              ? "cube-outline"
                              : it.kind === "settlement"
                                ? "arrow-undo-outline"
                                : /diesel|fuel/i.test(it.title)
                                  ? "car-outline"
                                  : "receipt-outline"
                          }
                          size={16}
                          color={colors.onSurfaceSecondary}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={styles.advSecRowTitle}
                          maxFontSizeMultiplier={1.1}
                        >
                          {it.title}
                        </Text>
                        {formatTimeHM(it.sortKey) ? (
                          <Text
                            style={styles.advSecRowSub}
                            maxFontSizeMultiplier={1.1}
                          >
                            {formatTimeHM(it.sortKey)}
                          </Text>
                        ) : null}
                        {it.lines.map((l, i) => (
                          <Text
                            key={i}
                            style={styles.advSecRowSub}
                            maxFontSizeMultiplier={1.1}
                          >
                            {l}
                          </Text>
                        ))}
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text
                          style={[
                            styles.advSecDedAmt,
                            it.kind === "settlement" &&
                              styles.advSecSettleAmt,
                          ]}
                          maxFontSizeMultiplier={1.1}
                        >
                          {it.kind === "settlement" &&
                          it.title === "Paid to Driver by Owner"
                            ? "+"
                            : "−"}
                          {formatCurrency(it.amount)}
                        </Text>
                        <Text
                          style={styles.advSecRem}
                          maxFontSizeMultiplier={1.1}
                        >
                          Rem: {formatCurrency(it.remainingAfter)}
                        </Text>
                        {/* Diesel/Fuel bill photo — tappable thumbnail
                            opens the framed preview (Oct 2026). */}
                        {it.photo ? (
                          <Pressable
                            testID={`usage-photo-${it.id}`}
                            onPress={() => setPhotoPreview(it.photo || null)}
                            hitSlop={6}
                            style={({ pressed }) => [
                              styles.usageThumb,
                              pressed && { opacity: 0.8 },
                            ]}
                          >
                            <Image
                              source={{ uri: it.photo }}
                              style={styles.usageThumbImg}
                              resizeMode="cover"
                            />
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  ))
                )}
                {/* Status strip (client-final COMPACT design, Oct 2026)
                    — slim single-row strip: small icon, one-line title,
                    small amount, one compact action pill. Lifecycle:
                    pending → PAY, settled → DELETE. No EDIT anywhere.
                    > 0 → amber "Pending  Driver to pay Owner" + PAY
                    = 0 → green "Settled  Advance fully adjusted" + DEL
                    < 0 → blue "Overpaid  Owner to pay Driver" + PAY */}
                {sec.remaining === 0 ? (
                  <View
                    style={[
                      styles.advSecStatusCard,
                      { backgroundColor: "#ECFDF5" },
                    ]}
                    testID={`advsec-settled-${sec.date}`}
                  >
                    <View
                      style={[
                        styles.advSecStatusIcon,
                        { backgroundColor: "#059669" },
                      ]}
                    >
                      <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={styles.advSecStatusTitle}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.1}
                      >
                        Settled  Advance fully adjusted
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => deleteSectionAdvance(sec)}
                      testID={`advsec-delete-${sec.date}`}
                      style={({ pressed }) => [
                        styles.advSecDeletePill,
                        pressed && { opacity: 0.8 },
                        // Hidden for DRIVER viewers — delete stays an
                        // admin/supervisor action.
                        !canSettle && { display: "none" },
                      ]}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={12}
                        color={colors.danger}
                      />
                      <Text style={styles.advSecDeletePillTxt}>DELETE</Text>
                    </Pressable>
                  </View>
                ) : sec.remaining > 0 ? (
                  <View
                    style={[
                      styles.advSecStatusCard,
                      { backgroundColor: "#FFFBEB" },
                    ]}
                    testID={`advsec-remaining-${sec.date}`}
                  >
                    <View
                      style={[
                        styles.advSecStatusIcon,
                        { backgroundColor: "#D97706" },
                      ]}
                    >
                      <Ionicons name="arrow-down" size={14} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={styles.advSecStatusTitle}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.1}
                      >
                        Pending  {isDriver ? "Driver" : "Supervisor"} to pay
                        Owner
                      </Text>
                      <Text
                        style={[styles.advSecStatusAmt, { color: "#B45309" }]}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.1}
                      >
                        {formatCurrency(sec.remaining)}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => openSectionSettle(sec)}
                      testID={`advsec-settle-${sec.date}`}
                      style={({ pressed }) => [
                        styles.advSecPayPill,
                        pressed && { opacity: 0.85 },
                        !canSettle && { display: "none" },
                      ]}
                    >
                      <View style={styles.advSecPayPillIcon}>
                        <Ionicons
                          name="arrow-up"
                          size={10}
                          color={colors.brandPrimary}
                        />
                      </View>
                      <Text style={styles.advSecPayPillTxt}>PAY</Text>
                    </Pressable>
                  </View>
                ) : (
                  <View
                    style={[
                      styles.advSecStatusCard,
                      { backgroundColor: "#EFF6FF" },
                    ]}
                    testID={`advsec-extra-${sec.date}`}
                  >
                    <View
                      style={[
                        styles.advSecStatusIcon,
                        { backgroundColor: "#2563EB" },
                      ]}
                    >
                      <Ionicons name="person" size={14} color="#FFFFFF" />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={styles.advSecStatusTitle}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.1}
                      >
                        Overpaid  Owner to pay{" "}
                        {isDriver ? "Driver" : "Supervisor"}
                      </Text>
                      <Text
                        style={[styles.advSecStatusAmt, { color: "#2563EB" }]}
                        numberOfLines={1}
                        maxFontSizeMultiplier={1.1}
                      >
                        {formatCurrency(Math.abs(sec.remaining))}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => openSectionPay(sec)}
                      testID={`advsec-pay-${sec.date}`}
                      style={({ pressed }) => [
                        styles.advSecPayPill,
                        pressed && { opacity: 0.85 },
                        !canSettle && { display: "none" },
                      ]}
                    >
                      <View style={styles.advSecPayPillIcon}>
                        <Ionicons
                          name="arrow-up"
                          size={10}
                          color={colors.brandPrimary}
                        />
                      </View>
                      <Text style={styles.advSecPayPillTxt}>PAY</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))}
            <View style={{ height: spacing.sm }} />
          </>
        ) : null}

        {/* The old "Advance Received — Today" card, the
            "Transaction History — Today" section AND the "See History"
            entry point were all removed per client request (Oct 2026) —
            the date-wise Advance Payments cards above carry everything,
            with per-row edit/delete built into each card. */}
      </ScrollView>

      {/* Add Advance modal */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={addAdvanceOpen}
        onRequestClose={() => setAddAdvanceOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Advance</Text>
            <Text style={styles.modalHint}>
              Hand cash to {isDriver ? driverName : supervisor?.name || "them"}. It will be added to their
              available balance and logged in this ledger.
            </Text>
            <TextInput
              testID="advance-amount"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              style={styles.input}
            />
            <Text style={styles.editLbl}>Payment Mode</Text>
            <View style={styles.editChipRow}>
              {["Cash", "UPI", "Bank", "Cheque"].map((m) => {
                const active = advanceMethod === m;
                return (
                  <Pressable
                    key={m}
                    testID={`adv-method-${m.toLowerCase()}`}
                    onPress={() => setAdvanceMethod(m)}
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
                      ]}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TextInput
              testID="advance-note"
              placeholder="Note (optional)"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setAddAdvanceOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="advance-save"
                disabled={saving}
                onPress={submitAdvance}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  saving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {saving ? "Saving…" : "Save Advance"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Add Diesel / Fuel modal — standalone sheet so the admin never
          has to leave the ledger page. Saves as an expense with
          category "Diesel/Fuel"; the summary + usage rows pick it up. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={addFuelOpen}
        onRequestClose={() => setAddFuelOpen(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          {/* Scrollable card — the photo field makes the sheet taller
              than small phones can fit (Oct 2026). */}
          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0, maxHeight: win.height * 0.85 }}
          >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Add Diesel / Fuel</Text>
            <Text style={styles.modalHint}>
              Fuel paid out of {isDriver ? driverName : supervisor?.name || "their"}&rsquo;s advance
              wallet. It will reduce the Remaining Balance and appear
              under Diesel / Fuel.
            </Text>
            <TextInput
              testID="fuel-amount"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={fuelAmount}
              onChangeText={setFuelAmount}
              // Regular weight — matches the Date field (client request,
              // Oct 2026). Size/color/spacing unchanged.
              style={[styles.input, { fontWeight: "400" }]}
              autoFocus
            />
            {/* Date picker — the shared DateField (tap to open the
                calendar; always displays date-month-year, e.g.
                07/10/2026, never a raw typed ISO string). */}
            <DateField
              label="Date"
              testID="fuel-date"
              value={isoToDmy(fuelDate)}
              onChange={(v) => setFuelDate(dmyToIso(v))}
            />
            <TextInput
              testID="fuel-note"
              placeholder="Pump / Litres (optional)"
              placeholderTextColor={colors.muted}
              value={fuelNote}
              onChangeText={setFuelNote}
              // Regular weight — matches the Date field (client request,
              // Oct 2026). Size/color/spacing unchanged.
              style={[styles.input, { fontWeight: "400" }]}
            />
            {/* Diesel bill photo — REQUIRED (client request, Oct 2026).
                Uses the shared BillPhotoField: camera/gallery with the
                standard permission flow, thumbnail preview, Replace and
                Remove. Saved on the expense as billPhoto and shown as a
                tappable thumbnail on the ledger row. */}
            <BillPhotoField
              label="Diesel Bill Photo"
              value={fuelPhoto}
              onChange={(v) => {
                setFuelPhoto(v);
                if (v) setFuelPhotoErr(undefined);
              }}
              error={fuelPhotoErr}
              testID="fuel-bill-photo"
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setAddFuelOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="fuel-save"
                disabled={fuelSaving}
                onPress={saveFuel}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  fuelSaving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {fuelSaving ? "Saving…" : "Save Fuel"}
                </Text>
              </Pressable>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* Ledger photo preview — framed card, ✕ close in the header
          (never deletes the photo; mirrors the shared BillPhotoField
          preview design). */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={!!photoPreview}
        onRequestClose={() => setPhotoPreview(null)}
      >
        <View style={styles.photoPrevBg}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setPhotoPreview(null)}
            testID="ledger-photo-backdrop"
          />
          <View style={styles.photoPrevCard}>
            <View style={styles.photoPrevHeader}>
              <Text style={styles.photoPrevTitle} numberOfLines={1}>
                Diesel Bill Photo
              </Text>
              <Pressable
                testID="ledger-photo-close"
                onPress={() => setPhotoPreview(null)}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.photoPrevClose,
                  pressed && { opacity: 0.7 },
                ]}
              >
                <Text style={styles.photoPrevCloseText}>✕</Text>
              </Pressable>
            </View>
            <View style={styles.photoPrevFrame}>
              {photoPreview ? (
                <Image
                  source={{ uri: photoPreview }}
                  style={{ width: "100%", height: Math.round(win.height * 0.6) }}
                  resizeMode="contain"
                />
              ) : null}
            </View>
          </View>
        </View>
      </Modal>


      {/* Settle modal */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={settleOpen}
        onRequestClose={() => {
          setSettleOpen(false);
          setSettleDate(null);
          setSettleAdvanceDate(null);
        }}
      >
        <KeyboardAvoidingView
          style={styles.modalWrap}
          behavior={Platform.OS === "ios" ? "padding" : undefined}
        >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {settleMode === "pay"
                ? `Pay to ${isDriver ? "Driver" : "Supervisor"}`
                : `Collect from ${isDriver ? "Driver" : "Supervisor"}`}
            </Text>
            <Text style={styles.modalHint}>
              {settleMode === "pay"
                ? `Record cash given to ${isDriver ? driverName : supervisor?.name || "them"} to cover extra spending on this advance. Max ${formatCurrency(settleCap)}.`
                : `Record cash returned by ${isDriver ? driverName : supervisor?.name || "them"} to the Owner. Max ${formatCurrency(settleCap)}.`}
            </Text>
            <TextInput
              testID="settle-amount"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              style={styles.input}
            />
            {/* Calendar date picker (📅 popup) — same DateField used
                across the app. Value converts ISO ↔ DD-MM-YYYY at the
                boundary since settleDate stays ISO for the backend. */}
            <DateField
              label="Date"
              testID="settle-date"
              value={isoToDmy(settleDate)}
              onChange={(v) => setSettleDate(dmyToIso(v))}
            />
            <TextInput
              testID="settle-note"
              placeholder="Note (optional)"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              style={styles.input}
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => {
                  setSettleOpen(false);
                  setSettleDate(null);
                  setSettleAdvanceDate(null);
                }}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="settle-save"
                disabled={saving}
                onPress={submitSettle}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  saving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {saving
                    ? "Saving…"
                    : settleMode === "pay"
                      ? "Record Payment"
                      : "Record Collection"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Edit-row modal */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        animationType="fade"
        visible={!!editRow}
        onRequestClose={() => setEditRow(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={styles.modalWrap}
        >
          <View style={styles.editCard}>
            <View style={styles.editHeadRow}>
              <Text style={styles.modalTitle}>Edit transaction</Text>
              <Pressable
                onPress={() => setEditRow(null)}
                hitSlop={6}
                style={({ pressed }) => pressed && { opacity: 0.6 }}
              >
                <Ionicons name="close" size={20} color={colors.muted} />
              </Pressable>
            </View>
            {editErr ? (
              <View style={styles.editErr}>
                <Ionicons
                  name="alert-circle"
                  size={14}
                  color={colors.danger}
                />
                <Text style={styles.editErrTxt}>{editErr}</Text>
              </View>
            ) : null}

            <Text style={styles.editLbl}>Transaction type</Text>
            <View style={styles.editChipRow}>
              {[
                { key: "advance" as const, label: "Advance" },
                { key: "settlement" as const, label: "Settled" },
              ].map((opt) => {
                const active = editType === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    testID={`edit-type-${opt.key}`}
                    onPress={() => setEditType(opt.key)}
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.editLbl}>Amount</Text>
            <TextInput
              testID="edit-amount"
              value={editAmount}
              onChangeText={setEditAmount}
              keyboardType="decimal-pad"
              placeholder="₹ Amount"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.editLbl}>Payment mode</Text>
            <View style={styles.editChipRow}>
              {["Cash", "UPI", "Bank", "Cheque", "Other"].map((m) => {
                const active = editMode.toLowerCase() === m.toLowerCase();
                return (
                  <Pressable
                    key={m}
                    testID={`edit-mode-${m.toLowerCase()}`}
                    onPress={() => setEditMode(active ? "" : m)}
                    style={[styles.editChip, active && styles.editChipActive]}
                  >
                    <Text
                      style={[
                        styles.editChipTxt,
                        active && styles.editChipTxtActive,
                      ]}
                    >
                      {m}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.editLbl}>Date (YYYY-MM-DD)</Text>
            <TextInput
              testID="edit-date"
              value={editDate}
              onChangeText={setEditDate}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <Text style={styles.editLbl}>Remarks (optional)</Text>
            <TextInput
              testID="edit-note"
              value={editNote}
              onChangeText={setEditNote}
              placeholder="Enter Note"
              placeholderTextColor={colors.muted}
              style={styles.input}
            />

            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setEditRow(null)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="edit-save"
                onPress={saveEdit}
                disabled={editSaving}
                style={[
                  styles.modalBtn,
                  styles.modalBtnPrimary,
                  editSaving && { opacity: 0.6 },
                ]}
              >
                <Text style={styles.modalBtnText}>
                  {editSaving ? "Saving…" : "Save"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Delete-advance (whole date) confirmation — in-app modal
          (Alert.alert is a no-op on web and unreliable over modals on
          Android). */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={!!deleteSectionTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteSectionTarget(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="trash-outline" size={22} color="#B91C1C" />
            </View>
            <Text style={styles.confirmTitle}>Delete Advance Permanently?</Text>
            <Text style={styles.confirmMsg}>
              {deleteSectionTarget
                ? (() => {
                    const sec = advanceSections.find(
                      (s) => s.date === deleteSectionTarget.date,
                    );
                    if (!sec) return "";
                    const trips = sec.items.filter(
                      (i) => i.kind === "load",
                    ).length;
                    const usages = sec.items.filter(
                      (i) => i.kind === "usage",
                    ).length;
                    const settles = sec.items.filter(
                      (i) => i.kind === "settlement",
                    ).length;
                    const parts = [
                      `${sec.payments.length} advance payment${
                        sec.payments.length === 1 ? "" : "s"
                      }`,
                      trips
                        ? `${trips} linked trip${trips === 1 ? "" : "s"}`
                        : null,
                      usages
                        ? `${usages} expense / diesel entr${
                            usages === 1 ? "y" : "ies"
                          }`
                        : null,
                      settles
                        ? `${settles} settlement${settles === 1 ? "" : "s"}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(", ");
                    return `Delete the fully-settled advance of ${formatCurrency(
                      sec.advanceTotal,
                    )} from ${formatSecDate(sec.date)}? ${parts} will be permanently deleted and will disappear from History, Ledger, Reports and Dashboard. This cannot be undone.`;
                  })()
                : ""}
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                testID="advsec-del-cancel"
                onPress={() => setDeleteSectionTarget(null)}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.confirmBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="advsec-del-confirm"
                onPress={confirmDeleteSectionAdvance}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  styles.confirmBtnDanger,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.confirmBtnText, { color: "#FFFFFF" }]}>
                  Delete
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Delete a SINGLE payment from a date's breakdown — siblings on
          the same date are untouched. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={!!deleteRowTarget}
        transparent
        animationType="fade"
        onRequestClose={() => setDeleteRowTarget(null)}
      >
        <View style={styles.confirmBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconWrap}>
              <Ionicons name="trash-outline" size={22} color="#B91C1C" />
            </View>
            <Text style={styles.confirmTitle}>Delete payment?</Text>
            <Text style={styles.confirmMsg}>
              {deleteRowTarget
                ? `Delete this ${deleteRowTarget.paymentMethod || "advance"} payment of ${formatCurrency(deleteRowTarget.amount)}? Other payments on this date are kept.`
                : ""}
            </Text>
            <View style={styles.confirmRow}>
              <Pressable
                testID="pay-del-cancel"
                onPress={() => setDeleteRowTarget(null)}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.confirmBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="pay-del-confirm"
                onPress={confirmDeleteRow}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  styles.confirmBtnDanger,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.confirmBtnText, { color: "#FFFFFF" }]}>
                  Delete
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryCell}>
      <Text style={styles.summaryCellLabel}>{label}</Text>
      <Text style={styles.summaryCellValue}>{value}</Text>
    </View>
  );
}

// "2026-10-01" → "01-10-2026" for the Advance Payment section headings.
function formatSecDate(dayKey: string): string {
  const m = (dayKey || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dayKey;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

// ISO timestamp → "10:25 AM" (local) for payment / deduction subtitles.
function formatTimeHM(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, "0");
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

// ISO (backend) ↔ DD-MM-YYYY (DateField calendar popup) converters,
// shared by the Settle modal and the Diesel/Fuel sheet date pickers.
function isoToDmy(iso: string | null): string {
  const m = (iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : "";
}
function dmyToIso(dmy: string): string {
  const m = (dmy || "").trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m
    ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
    : dmy;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  summaryCard: {
    backgroundColor: colors.brandTertiary,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.md,
    gap: 6,
  },
  summaryLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  summaryAmt: {
    fontSize: 30,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginBottom: 4,
  },
  summaryGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: 4,
  },
  summaryCell: {
    width: "50%",
    paddingVertical: 6,
  },
  // Quick-action row above Advance Payments (Add Diesel / Fuel button)
  quickActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  fuelBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
  },
  // Disabled look for Add Diesel/Fuel when the wallet holds no advance
  // money — light grey + muted text so it clearly reads untappable.
  fuelBtnDisabled: {
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fuelBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  summaryCellLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.brandPrimary,
    letterSpacing: 0.3,
    textTransform: "uppercase",
    opacity: 0.7,
  },
  summaryCellValue: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  actionBtnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  actionBtnSecondary: {
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "800",
  },
  timelineTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginTop: 8,
    marginBottom: 8,
  },
  sectionHead: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing.sm,
    marginTop: 8,
    marginBottom: 8,
  },
  sectionSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    marginTop: -2,
    letterSpacing: 0.2,
  },
  linkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  linkBtnText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brandPrimary,
    letterSpacing: 0.2,
  },
  emptyBox: {
    padding: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTxt: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  modalWrap: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    padding: spacing.lg,
    justifyContent: "center",
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  modalHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 17,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: 15,
    // Semibold — money/quantity entry in the wallet sheets.
    fontWeight: "600",
    color: colors.onSurface,
    backgroundColor: colors.background,
  },
  // Ledger-row diesel bill thumbnail + its framed preview modal.
  usageThumb: {
    width: 44,
    height: 44,
    borderRadius: 8,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
    marginTop: 4,
  },
  usageThumbImg: { width: "100%", height: "100%" },
  photoPrevBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.92)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  photoPrevCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  photoPrevHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  photoPrevTitle: {
    flex: 1,
    marginRight: spacing.md,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.6,
    textTransform: "uppercase",
    color: colors.onSurfaceSecondary,
  },
  photoPrevClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  photoPrevCloseText: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  photoPrevFrame: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.surfaceTertiary,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: 6,
  },
  modalBtn: {
    flex: 1,
    borderRadius: radius.md,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  modalBtnGhost: {
    backgroundColor: colors.surfaceSecondary,
  },
  modalBtnGhostText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.muted,
  },
  // Delete-advance confirmation modal
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  confirmCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 340,
    alignItems: "center",
  },
  confirmIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#FEE2E2",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  confirmTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: 4,
  },
  confirmMsg: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    marginBottom: spacing.md,
  },
  confirmRow: {
    flexDirection: "row",
    gap: spacing.sm,
    width: "100%",
  },
  confirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
  },
  confirmBtnDanger: {
    backgroundColor: "#B91C1C",
    borderColor: "#B91C1C",
  },
  confirmBtnText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  modalBtnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  modalBtnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
  // ── Date-wise Advance Payment sections ─────────────────────────
  // ── Advance date card (clean redesign, Oct 2026) ─────────────────
  // White card, 1px hairline border, comfortable padding, md gap
  // between stacked cards. Color is semantic only: red = deduction,
  // green = money returned, amber/green/gray = status strip tint.
  // Font sizes intentionally modest — the client phone runs enlarged
  // system fonts, so every Text in the card also carries
  // maxFontSizeMultiplier={1.1} in the JSX.
  advSecCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  advSecHeadRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  advSecDate: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  advSecDateSub: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
  },
  advSecTotal: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  advSecDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginTop: spacing.md,
  },
  advSecEmpty: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    paddingVertical: spacing.sm,
  },
  advSecRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 8,
  },
  advSecRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  advSecIconBox: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  advSecRowTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  advSecRowSub: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
    fontVariant: ["tabular-nums"],
  },
  advSecRowActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginLeft: 4,
  },
  advSecPayAmt: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  advSecDedAmt: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.danger,
    fontVariant: ["tabular-nums"],
  },
  advSecSettleAmt: {
    color: "#059669",
  },
  advSecRem: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 3,
    fontVariant: ["tabular-nums"],
  },
  // Compact status strip at the bottom of each advance section
  // (client-final, Oct 2026): small icon + one-line title + small
  // amount + one compact pill. Sized to match the rest of the app's
  // density — never a big card. PAY for pending/overpaid, DELETE once
  // settled. No EDIT anywhere on the card.
  advSecStatusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: spacing.sm,
  },
  advSecStatusIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  advSecStatusTitle: {
    fontSize: 11.5,
    fontWeight: "800",
    color: colors.onSurface,
  },
  advSecStatusAmt: {
    fontSize: 14,
    fontWeight: "900",
    marginTop: 1,
    fontVariant: ["tabular-nums"],
  },
  advSecPayPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.brandPrimary,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  advSecPayPillIcon: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  advSecPayPillTxt: {
    color: colors.onBrand,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  advSecDeletePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.danger,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  advSecDeletePillTxt: {
    color: colors.danger,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  // ── Edit modal controls ─────────────────────────────────────────
  editCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 420,
    gap: 6,
  },
  editHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  editLbl: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 6,
  },
  editErr: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF2F2",
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 4,
  },
  editErrTxt: {
    color: colors.danger,
    fontSize: 12,
    fontWeight: "700",
    flex: 1,
  },
  editChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  editChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  editChipActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  editChipTxt: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
  },
  editChipTxtActive: {
    color: "#FFFFFF",
  },
});
