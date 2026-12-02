import { useLoadingPopup } from "../../src/globalLoading";
import { formatDateTime, formatMonthYear } from "../../src/dateFormat";
import { ConfirmPopup } from "../../src/ActionPopup";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Modal } from "../../src/AppModal";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addBhatta,
  deleteBhatta,
  deleteDriver,
  formatCurrency,
  formatDate,
  getDriverBalance,
  listAttendance,
  listBhattas,
  listCustomers,
  listDrivers,
  listExpenses,
  listMaterials,
  listTrips,
  listVehicles,
  markBhattaDayPaid,
  markBhattaPaid,
  updateDriver,
  updateUser,
} from "../../src/store";
import type {
  Attendance,
  Customer,
  Driver,
  DriverBhatta,
  Expense,
  Material,
  Trip,
  Vehicle,
} from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { HeaderActions } from "../../src/HeaderActions";
import { ActionSheet } from "../../src/ActionSheet";
import { isWalletOnlyExpense, isWalletSettlement } from "../../src/store";
import { AdvanceModal, SettleModal } from "../supervisor-advances";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { pickAvatarColor } from "../../src/CustomerCard";
import { TodayAttendanceSheet } from "../../src/TodayAttendanceSheet";
import { DriverAdvancesPanel } from "../../src/DriverAdvancesPanel";
import { AttendanceCard } from "../../src/AttendanceCard";
import { DateField } from "../../src/DateField";
import { Button, Card, Field } from "../../src/ui";
import { generatePin, showDriverLoginReady } from "../../src/driverLogin";
import { useAuth } from "../../src/auth";
import { useToast } from "../../src/Toast";
import { usePoll, useSyncedLoader } from "../../src/sync";
import { MonthChips } from "../../src/MonthChips";
import {
  buildSalarySlipHTML,
  buildSalarySlipSummary,
  sharePdf,
  shareToWhatsApp,
} from "../../src/pdf";

function groupBhattasByDate(list: DriverBhatta[]) {
  const map = new Map<string, DriverBhatta[]>();
  for (const b of list) {
    const key = b.date || "unknown";
    const arr = map.get(key) || [];
    arr.push(b);
    map.set(key, arr);
  }
  return [...map.entries()]
    .map(([date, rows]) => ({
      date,
      rows: [...rows].sort((a, b) =>
        // Newest entry first — latest on top. DC numbers increase over
        // time, so within a day this also reads highest-DC first.
        (b.createdAt || "").localeCompare(a.createdAt || ""),
      ),
      total: rows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
      // Trip-linked loads for the day. Manual bhatta rows (no tripId)
      // are allowances, not deliveries, so they are excluded from the
      // "N loads" counter shown on each day group header.
      tripLoads: rows.filter((r) => !!r.tripId).length,
    }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

function bhattaLoadLabel(b: DriverBhatta): string {
  const base = b.tripLabel || (b.tripId ? "Trip load" : "Expenses entry");
  return b.vehicleNumber ? `${base}  ${b.vehicleNumber}` : base;
}

export default function DriverDetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id, section } = useLocalSearchParams<{ id: string; section?: string }>();
  const { user: me } = useAuth();
  const toast = useToast();
  const isSupervisor = me?.role === "supervisor";
  const now = new Date();
  const [salaryMonth, setSalaryMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
  );
  const [driver, setDriver] = useState<Driver | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [attendance, setAttendanceList] = useState<Attendance[]>([]);
  // Daily Bhatta — load-wise allowance records (separate per trip/load).
  const [bhattas, setBhattas] = useState<DriverBhatta[]>([]);
  const [bhattaAmount, setBhattaAmount] = useState("");
  const [bhattaNote, setBhattaNote] = useState("");
  const [bhattaDate, setBhattaDate] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  });
  const [bhattaBusy, setBhattaBusy] = useState(false);
  const [bhattaFormOpen, setBhattaFormOpen] = useState(false);
  useLoadingPopup(bhattaBusy, "Saving...");
  const [menuOpen, setMenuOpen] = useState(false);
  const [tripWallet, setTripWallet] = useState<Awaited<ReturnType<typeof getDriverBalance>> | null>(null);
  /** Which detail section is open in the bottom sheet (null = none). */
  const [sectionOpen, setSectionOpen] = useState<
    null | "salary" | "attendance" | "bhatta" | "advances" | "trips" | "expenses"
  >(() => ((section === "bhatta" || section === "advances") && !isSupervisor ? section : null));
  const [confirmDel, setConfirmDel] = useState(false);
  // Disable/enable driver + change login PIN (from the ⋯ menu).
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [pinErr, setPinErr] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  useLoadingPopup(pinBusy, "Saving...");

  const load = useCallback(async () => {
    if (!id) return;
    const [
      drivers,
      allTrips,
      allExpenses,
      allCustomers,
      allMaterials,
      allVehicles,
      allAttendance,
      allBhattas,
    ] = await Promise.all([
      listDrivers(),
      listTrips(),
      listExpenses(),
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listAttendance(),
      listBhattas(id),
    ]);
    const d = drivers.find((x) => x.id === id) || null;
    setDriver(d);
    setTrips(
      allTrips
        .filter((t) => t.driverId === id)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    );
    setExpenses(
      allExpenses
        .filter((e) => e.driverId === id)
        .sort((a, b) => (a.date < b.date ? 1 : -1)),
    );
    setCustomers(allCustomers);
    setMaterials(allMaterials);
    setVehicles(allVehicles);
    setAttendanceList(allAttendance.filter((a) => a.driverId === id));
    setBhattas(allBhattas);
    // Trip Advance wallet balance for the Advances row.
    getDriverBalance(id).then(setTripWallet).catch(() => {});
    // Prefill the amount box from the most recent bhatta so daily entry
    // is one tap; don't clobber what the user is typing.
    setBhattaAmount((cur) =>
      cur || (allBhattas[0] ? String(allBhattas[0].amount) : ""),
    );
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);
  // Outside the tabs → own background pull so other-device changes land.
  usePoll(10000);

  const stats = useMemo(() => {
    const revenue = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    // Trip purchase cost (COGS) counts towards the driver's expenses:
    // prefer purchaseQuantity × purchaseRate, else legacy costPerUnit × qty.
    const tripPurchases = trips.reduce((s, t) => {
      if (t.purchaseQuantity != null && t.purchaseRate != null) {
        return s + Number(t.purchaseQuantity) * Number(t.purchaseRate);
      }
      if (t.costPerUnit != null && t.quantity != null) {
        return s + Number(t.costPerUnit) * Number(t.quantity);
      }
      return s;
    }, 0);
    const direct = expenses.filter((e) => !isWalletOnlyExpense(e)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const exp = direct + tripPurchases;
    return { revenue, expenses: exp, tripPurchases, directExpenses: direct, profit: revenue - exp, tripCount: trips.length };
  }, [trips, expenses]);

  const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

  // ── Daily Bhatta ────────────────────────────────────────────────────
  const bhattaThisMonth = useMemo(
    () => bhattas.filter((b) => (b.date || "").startsWith(salaryMonth)),
    [bhattas, salaryMonth],
  );
  const bhattaTotals = useMemo(() => {
    let pending = 0;
    let paid = 0;
    for (const b of bhattaThisMonth) {
      if (b.status === "paid") paid += Number(b.amount) || 0;
      else pending += Number(b.amount) || 0;
    }
    return { pending, paid, total: pending + paid };
  }, [bhattaThisMonth]);
  const pendingBhattas = useMemo(
    () => bhattas.filter((b) => b.status !== "paid"),
    [bhattas],
  );
  // Due summary cards — ONLY pending (due) amounts, split into
  // trip-linked loads vs manual expense entries. Paid entries stay in
  // the history below with a PAID pill and are never counted here;
  // deleted rows are already purged from the local cache by the sync
  // layer (and pending trip-bhattas cascade-delete with their trip),
  // so nothing deleted can leak into these numbers. (Oct 2026 request.)
  const bhattaSummary = useMemo(() => {
    let tripCount = 0;
    let tripAmount = 0;
    let expenseAmount = 0;
    for (const b of pendingBhattas) {
      const amt = Number(b.amount) || 0;
      if (b.tripId) {
        tripCount += 1;
        tripAmount += amt;
      } else {
        expenseAmount += amt;
      }
    }
    return {
      tripCount,
      tripAmount,
      expenseAmount,
      totalDue: tripAmount + expenseAmount,
    };
  }, [pendingBhattas]);
  const paidBhattas = useMemo(
    () => bhattaThisMonth.filter((b) => b.status === "paid"),
    [bhattaThisMonth],
  );
  // Expenses section — selected month only, driver running costs only.
  // Salary Advance is a normal expense and IS listed here; salary
  // payments stay in the Salary section and wallet rows in Trip Advance.
  const isSalaryRow = (e: Expense) => {
    const c = (e.category || "").toLowerCase();
    return c === "driver salary" || isWalletOnlyExpense(e) || isWalletSettlement(e);
  };
  const monthExpenses = useMemo(
    () => expenses.filter((e) => (e.date || "").startsWith(salaryMonth) && !isSalaryRow(e)),
    [expenses, salaryMonth],
  );
  const driverOnlyExp = expenses.filter((e) => !isSalaryRow(e)).reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const monthDriverExp = monthExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
  const monthTripMaterial = useMemo(
    () =>
      trips
        .filter((t) => (t.date || "").startsWith(salaryMonth))
        .reduce((s, t) => {
          if (t.purchaseQuantity != null && t.purchaseRate != null)
            return s + Number(t.purchaseQuantity) * Number(t.purchaseRate);
          if (t.costPerUnit != null && t.quantity != null)
            return s + Number(t.costPerUnit) * Number(t.quantity);
          return s;
        }, 0),
    [trips, salaryMonth],
  );
  const pendingBhattaDays = useMemo(
    () => groupBhattasByDate(pendingBhattas),
    [pendingBhattas],
  );
  const paidBhattaDays = useMemo(
    () => groupBhattasByDate(paidBhattas),
    [paidBhattas],
  );

  const todayKey = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();
  const markedToday = attendance.find((a) => a.date === todayKey)?.status;
  const [attOpen, setAttOpen] = useState(false);
  // Give Advance → Trip Advance (wallet). Salary Advance = Add Expense category.
  const [tripAdv, setTripAdv] = useState<{ kind: "driver"; targetId: string; name: string } | null>(null);
  const [settleAdv, setSettleAdv] = useState<{ kind: "driver"; targetId: string; name: string; currentBalance: number; advanceDate: string } | null>(null);
  const driverStatusById = useMemo(() => ({ [id as string]: markedToday }), [id, markedToday]);

  const onAddBhatta = useCallback(async () => {
    if (!id) return false;
    const amt = Number(bhattaAmount);
    if (!bhattaAmount || isNaN(amt) || amt <= 0) {
      toast.error("Enter the bhatta amount.");
      return false;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bhattaDate)) {
      toast.error("Pick a valid date.");
      return false;
    }
    // Note is required on every manual bhatta entry so admins keep a
    // clear reason for each allowance (extra load, waiting charge, etc.).
    if (!bhattaNote.trim()) {
      toast.error("Note is required.");
      return false;
    }
    setBhattaBusy(true);
    try {
      await addBhatta({
        driverId: id,
        date: bhattaDate,
        amount: amt,
        note: bhattaNote,
      });
      toast.success(`Bhatta saved for ${formatDate(bhattaDate + "T00:00:00")}.`);
      setBhattaNote("");
      await load();
      return true;
    } catch (e: any) {
      toast.error(e?.message || "Could not save bhatta.");
      return false;
    } finally {
      setBhattaBusy(false);
    }
  }, [id, bhattaAmount, bhattaDate, bhattaNote, toast, load]);

  const onMarkBhattaPaid = useCallback(
    async (b: DriverBhatta) => {
      try {
        await markBhattaPaid(b.id);
        toast.success("Bhatta marked as paid.");
        await load();
      } catch (e: any) {
        toast.error(e?.message || "Could not update.");
      }
    },
    [toast, load],
  );

  const onMarkBhattaDayPaid = useCallback(
    async (date: string) => {
      if (!id) return;
      try {
        const changed = await markBhattaDayPaid(id, date);
        toast.success(
          changed > 0
            ? `${changed} load${changed === 1 ? "" : "s"} marked paid for ${formatDate(date + "T00:00:00")}.`
            : "No pending bhatta for this date.",
        );
        await load();
      } catch (e: any) {
        toast.error(e?.message || "Could not clear the day.");
      }
    },
    [id, toast, load],
  );

  const [delBhatta, setDelBhatta] = useState<DriverBhatta | null>(null);
  const onDeleteBhatta = setDelBhatta;

  // Salary tracking (uses expenses with category "Driver Salary" for this driver)
  const salaryExpenses = useMemo(
    () =>
      expenses.filter(
        (e) => (e.category || "").toLowerCase() === "driver salary",
      ),
    [expenses],
  );
  // Advances (category "Driver Advance") — also counted as money given to driver
  const advanceExpenses = useMemo(
    () =>
      expenses.filter(
        // Salary Advance only — Trip Advance lives in the wallet, not salary.
        (e) => (e.category || "").toLowerCase() === "salary advance",
      ),
    [expenses],
  );

  const driverType: "salaried" | "rent" =
    (driver?.driverType as "salaried" | "rent") || "salaried";
  const salaryMonthly = driver?.monthlySalary || 0;
  const dailyRent = driver?.dailyRent || 0;

  // Payable days in the selected month — half days count 0.5. Drives
  // the auto-earning calculation.
  const presentDaysThisMonth = useMemo(() => {
    return attendance
      .filter(
        (a) =>
          a.date.startsWith(salaryMonth) &&
          (a.status === "present" || a.status === "half"),
      )
      .reduce((s, a) => s + (a.status === "half" ? 0.5 : 1), 0);
  }, [attendance, salaryMonth]);

  // Per-day earned rate rules:
  //   • Day / Night duty → monthly salary ÷ days in THAT month (30/31)
  //   • 24 Hours duty    → monthly salary ÷ 15 (double shifts)
  //   • Rent driver      → flat daily rent
  // Earned applies to Present days only. Computed PER MONTH so the
  // history table and lifetime totals use each month's own divisor
  // (August ÷31 vs September ÷30).
  const rateForMonth = useCallback(
    (monthKey: string) => {
      if (driverType === "rent") return dailyRent;
      if (driverType !== "salaried" || salaryMonthly <= 0) return 0;
      if (driver?.dutyType === "24h") return salaryMonthly / 15;
      const [y, m] = monthKey.split("-").map(Number);
      const dim = new Date(y, m, 0).getDate(); // last day of that month
      return salaryMonthly / dim;
    },
    [driverType, salaryMonthly, dailyRent, driver?.dutyType],
  );
  const daysInMonth = (() => {
    const [y, m] = salaryMonth.split("-").map(Number);
    return new Date(y, m, 0).getDate();
  })();
  const dailyRate = rateForMonth(salaryMonth);

  // Auto-earned this month = present days × daily rate
  const earnedThisMonth = Math.round(presentDaysThisMonth * dailyRate);

  const paidThisMonth = useMemo(() => {
    return salaryExpenses
      .filter((e) => (e.date || "").startsWith(salaryMonth))
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  }, [salaryExpenses, salaryMonth]);

  // Advance given this month (separate from regular salary)
  const advanceThisMonth = useMemo(() => {
    return advanceExpenses
      .filter((e) => (e.date || "").startsWith(salaryMonth))
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  }, [advanceExpenses, salaryMonth]);

  // Lifetime totals — used to auto-adjust advances against future earnings
  const lifetimePaid = useMemo(() => {
    const salary = salaryExpenses.reduce(
      (s, e) => s + (Number(e.amount) || 0),
      0,
    );
    const advance = advanceExpenses.reduce(
      (s, e) => s + (Number(e.amount) || 0),
      0,
    );
    return salary + advance;
  }, [salaryExpenses, advanceExpenses]);

  // Lifetime earned = sum over each month of (present days × that
  // month's per-day rate). Grouping by month keeps the ÷30/÷31 divisor
  // accurate for every historical month.
  const lifetimeEarned = useMemo(() => {
    const presentByMonth = new Map<string, number>();
    for (const a of attendance) {
      if (a.status !== "present" && a.status !== "half") continue;
      const mk = (a.date || "").slice(0, 7);
      if (!mk) continue;
      presentByMonth.set(
        mk,
        (presentByMonth.get(mk) || 0) + (a.status === "half" ? 0.5 : 1),
      );
    }
    let total = 0;
    for (const [mk, days] of presentByMonth) {
      total += days * rateForMonth(mk);
    }
    return Math.round(total);
  }, [attendance, rateForMonth]);

  // Positive → we still owe the driver. Negative → driver owes us
  // (i.e. past advances exceed earnings, so nothing is payable yet).
  const netOwedToDriver = lifetimeEarned - lifetimePaid;
  const netPayableNow = Math.max(0, netOwedToDriver);

  // Signed monthly balance — shows the real sign so the admin instantly
  // understands overpayment vs due. Positive = still owed to driver for
  // this month; negative = we already paid more than this month's
  // earnings (advance carried into future). No clamping — the user
  // explicitly asked for clarity (Oct 2026 redesign).
  const monthBalance = earnedThisMonth - paidThisMonth - advanceThisMonth;

  // Build last 6 months breakdown
  const monthOptions = useMemo(() => {
    const arr: { key: string; label: string }[] = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = formatMonthYear(d);
      arr.push({ key, label });
    }
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salaryHistory = useMemo(() => {
    return monthOptions.map((m) => {
      const paid = salaryExpenses
        .filter((e) => (e.date || "").startsWith(m.key))
        .reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const presentDays = attendance
        .filter(
          (a) =>
            a.date.startsWith(m.key) &&
            (a.status === "present" || a.status === "half"),
        )
        .reduce((s, a) => s + (a.status === "half" ? 0.5 : 1), 0);
      // Use THIS month's divisor — not the currently-selected month's —
      // so a 31-day month and a 30-day month never share a rate.
      const earned = Math.round(presentDays * rateForMonth(m.key));
      return { ...m, paid, earned, presentDays };
    });
  }, [monthOptions, salaryExpenses, attendance, rateForMonth]);

  const custName = (cid?: string) =>
    customers.find((c) => c.id === cid)?.name || "Customer";
  const matName = (mid?: string) =>
    materials.find((m) => m.id === mid)?.name || "—";
  const vehNum = (vid?: string) =>
    vehicles.find((v) => v.id === vid)?.number || "";

  // Balance from every month except the selected one — explains why the
  // Pay button (lifetime due) can differ from this month's balance.
  const otherMonthsDue = netOwedToDriver - monthBalance;
  const slipFile = () =>
    `Salary-Slip-${(driver?.name || "").replace(/\s+/g, "_")}-${salaryMonth}.pdf`;
  const slipArgs = () =>
    driver ? { driver, monthKey: salaryMonth, attendance, paidThisMonth, advanceThisMonth } : null;
  const onShareSlip = async () => {
    const args = slipArgs();
    if (!args || !driver) return;
    await shareToWhatsApp({
      html: buildSalarySlipHTML(args),
      summary: buildSalarySlipSummary(args),
      phone: driver.phone,
      filename: slipFile(),
    });
  };
  const onSlipPdf = async () => {
    const args = slipArgs();
    if (!args) return;
    await sharePdf(buildSalarySlipHTML(args), slipFile());
  };

  const avatar = pickAvatarColor(driver?.name || "?");

  const onDelete = async () => {
    if (!id) return;
    await deleteDriver(id);
    toast.success("Driver deleted.");
    if (router.canGoBack()) router.back();
    else router.replace("/add-driver");
  };

  // Change Login PIN — quick PIN reset from the ⋯ menu without opening
  // the full Edit Driver form. Only offered when login is enabled.
  const onSavePin = async () => {
    if (!driver?.userId) return;
    const pin = newPin.trim();
    if (!/^\d{4}$/.test(pin)) {
      setPinErr("Enter exactly 4 digits.");
      return;
    }
    setPinBusy(true);
    try {
      await updateUser(driver.userId, { pin });
      toast.success(`Login PIN updated for ${driver.name}.`);
      setPinModalOpen(false);
      setNewPin("");
      showDriverLoginReady(driver.name, driver.phone || "", pin);
    } catch (e: any) {
      setPinErr(e?.message || "Could not update PIN. Try a different one.");
    } finally {
      setPinBusy(false);
    }
  };

  // Disable/Enable — hides the driver from all pickers and blocks their
  // login (when enabled). Trips & history are untouched.
  const onToggleDisable = async () => {
    if (!driver || !id) return;
    const next = !driver.disabled;
    await updateDriver(id, { disabled: next });
    if (driver.userId) {
      try {
        await updateUser(driver.userId, { disabled: next });
      } catch {
        // Offline — the driver flag is saved; the login flag syncs on retry.
      }
    }
    toast.success(next ? `${driver.name} disabled.` : `${driver.name} enabled.`);
    await load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={driver?.name || "Driver"}
        subtitle={driver?.phone || "Driver details"}
        right={
          <HeaderActions
            phone={driver?.phone}
            name={driver?.name}
            onMore={() => setMenuOpen(true)}
            callTestID="driver-call-btn"
            moreTestID="driver-menu-btn"
          />
        }
      />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
              <Text style={[styles.avatarText, { color: avatar.fg }]}>
                {(driver?.name || "?").charAt(0).toUpperCase()}
              </Text>
            </View>
            {/* Name + phone already sit in the header — the card shows
                the driver's duty, pay and status only (no duplicates). */}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.dutyText} testID="driver-pay-text" numberOfLines={1}>
                {[
                  driver?.dutyType === "24h" ? "24h duty" : driver?.dutyType === "night" ? "Night shift" : driver?.dutyType ? "Day shift" : "",
                  driver?.driverType === "rent"
                    ? `${rs(driver?.dailyRent || 0)}/day`
                    : driver?.monthlySalary
                      ? `${rs(driver.monthlySalary)}/mo`
                      : "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "No pay set"}
              </Text>
              <View style={styles.metaLine}>
                <View
                  style={[styles.activeDot, driver?.disabled && { backgroundColor: colors.error }]}
                  testID={driver?.disabled ? "driver-disabled-badge" : "driver-active-badge"}
                />
                <Text style={styles.metaLineText} numberOfLines={1}>
                  {driver?.disabled ? "Disabled" : "Active"} · {stats.tripCount}{" "}
                  {stats.tripCount === 1 ? "trip" : "trips"}
                </Text>
              </View>
            </View>
          </View>

          {!isSupervisor ? (
            <View style={styles.statsBox}>
              <Text style={styles.statsCaption}>All time</Text>
              <View style={styles.statsGrid}>
                <StatCell label="Revenue" value={rs(stats.revenue)} testID="driver-revenue" />
                <StatCell label="Costs" value={rs(stats.expenses)} testID="driver-expenses" />
                <StatCell
                  label={
                    stats.revenue > 0
                      ? `${stats.profit >= 0 ? "Profit" : "Loss"} · ${Math.round((stats.profit / stats.revenue) * 100)}%`
                      : stats.profit >= 0 ? "Profit" : "Loss"
                  }
                  value={rs(Math.abs(stats.profit))}
                  testID="driver-profit"
                  strong
                  tone={stats.profit >= 0 ? "default" : "error"}
                />
              </View>
            </View>
          ) : null}

          {/* Quick actions — the two most common jobs, one tap each. */}
          <View style={styles.quickRow}>
            <Pressable
              testID="driver-quick-attendance"
              onPress={() => setAttOpen(true)}
              style={({ pressed }) => [
                styles.quickBtn,
                markedToday === "present" && styles.quickBtnDone,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name={markedToday ? "checkmark-circle" : "checkmark-done-outline"}
                size={18}
                color={markedToday === "present" ? colors.success : colors.brandPrimary}
              />
              <Text
                style={[styles.quickText, markedToday === "present" && { color: colors.success }]}
                numberOfLines={1}
                maxFontSizeMultiplier={1.2}
              >
                {markedToday === "present" ? "Present" : markedToday === "half" ? "Half day" : markedToday === "absent" ? "Absent" : "Attendance"}
              </Text>
            </Pressable>
            <Pressable
              testID="driver-quick-pay-salary"
              onPress={() => router.push(`/add-expense?category=${encodeURIComponent("Driver Salary")}&driverId=${id}`)}
              style={({ pressed }) => [styles.quickBtn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="cash-outline" size={18} color={colors.brandPrimary} />
              <Text style={styles.quickText} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                Pay Salary
              </Text>
            </Pressable>
            {!isSupervisor ? (
              <Pressable
                testID="driver-quick-advance"
                onPress={() => driver && setTripAdv({ kind: "driver", targetId: driver.id, name: driver.name || "Driver" })}
                style={({ pressed }) => [styles.quickBtn, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="wallet-outline" size={18} color={colors.brandPrimary} />
                <Text style={styles.quickText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>
                  Trip Advance
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Compact section list — the page stays clean; tapping a section
            opens its full details in a bottom sheet (no navigation). */}
        <View style={styles.secCard}>
          {(
            [
              {
                key: "salary" as const,
                icon: "cash-outline",
                label: "Salary",
                sub: dailyRate > 0 ? `Earned ${rs(earnedThisMonth)}` : "No salary / rent set",
                highlight: dailyRate > 0 && netPayableNow > 0 ? { text: `Payable now ${rs(netPayableNow)}`, tone: "brand" as const } : undefined,
              },
              {
                key: "attendance" as const,
                icon: "calendar-outline",
                label: "Attendance",
                sub: `${Number.isInteger(presentDaysThisMonth) ? presentDaysThisMonth : presentDaysThisMonth.toFixed(1)} payable day${presentDaysThisMonth === 1 ? "" : "s"} · ${formatMonthYear(new Date(Number(salaryMonth.slice(0, 4)), Number(salaryMonth.slice(5, 7)) - 1, 1))}`,
              },
              ...(!isSupervisor
                ? [
                    {
                      key: "bhatta" as const,
                      icon: "fast-food-outline",
                      label: "Bhatta (Allowances)",
                      sub: `This month ${rs(bhattaTotals.total)}`,
                      highlight: bhattaSummary.totalDue > 0 ? { text: `Pending ${rs(bhattaSummary.totalDue)}`, tone: "warning" as const } : undefined,
                    },
                    {
                      key: "advances" as const,
                      icon: "wallet-outline",
                      label: "Trip Advance",
                      sub: `To settle ${(tripWallet?.remaining ?? 0) < 0 ? "− " : ""}${rs(Math.abs(tripWallet?.remaining ?? 0))}`,
                    },
                    {
                      key: "trips" as const,
                      icon: "cube-outline",
                      label: "Trips",
                      sub: trips[0]
                        ? `${trips.length} trip${trips.length === 1 ? "" : "s"} · Last ${formatDate(trips[0].date)}`
                        : "No trips yet",
                    },
                    {
                      key: "expenses" as const,
                      icon: "receipt-outline",
                      label: "Expenses",
                      sub: `Trip material ${rs(stats.tripPurchases)} · Driver ${rs(driverOnlyExp)}`,
                    },
                  ]
                : []),
            ] as { key: "salary" | "attendance" | "bhatta" | "advances" | "trips" | "expenses"; icon: string; label: string; sub: string; highlight?: { text: string; tone: "brand" | "warning" } }[]
          ).map((s, i) => (
            <Pressable
              key={s.key}
              testID={`driver-sec-${s.key}`}
              onPress={() => setSectionOpen(s.key)}
              style={({ pressed }) => [
                styles.secRow,
                i > 0 && styles.secRowDivider,
                pressed && { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              <View style={styles.secIcon}>
                <Ionicons name={s.icon as any} size={18} color={colors.brand} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.secLabel}>{s.label}</Text>
                <View style={styles.secSubRow}>
                  {s.highlight ? (
                    <View
                      style={[styles.secHi, { backgroundColor: s.highlight.tone === "brand" ? colors.brandTertiary : colors.warningBg }]}
                      testID={`driver-sec-${s.key}-highlight`}
                    >
                      <Text style={[styles.secHiText, { color: s.highlight.tone === "brand" ? colors.brandPrimary : colors.warningStrong }]}>
                        {s.highlight.text}
                      </Text>
                    </View>
                  ) : null}
                  <Text style={styles.secSub} numberOfLines={1}>
                    {s.sub}
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.muted} />
            </Pressable>
          ))}
        </View>

        {/* Monthly Salary Card — inside the Salary Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "salary"}
          title="Salary Details"
          onClose={() => setSectionOpen(null)}
        >
        <View style={styles.salaryCard}>
          <View style={styles.salaryHeader}>
            <View style={{ flex: 1 }}>
              <View style={styles.salaryTitleRow}>
                <Text style={styles.salaryTitle}>
                  {driverType === "rent" ? "Rent Earnings" : "Monthly Salary"}
                </Text>
                {driver?.dutyType ? (
                  <View style={styles.dutyBadge} testID="driver-duty-badge">
                    <Ionicons
                      name={
                        driver.dutyType === "24h"
                          ? "time-outline"
                          : driver.dutyType === "night"
                            ? "moon-outline"
                            : "sunny-outline"
                      }
                      size={12}
                      color={colors.onSurfaceSecondary}
                    />
                    <Text style={styles.dutyBadgeText}>
                      {driver.dutyType === "24h" ? "24h duty" : driver.dutyType === "night" ? "Night duty" : "Day duty"}
                    </Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.salarySubtitle}>
                {driverType === "salaried"
                  ? salaryMonthly > 0
                    ? `${rs(salaryMonthly)}/month  ·  ${formatCurrency(dailyRate)}/day${driver?.dutyType === "24h" ? " (÷ 15)" : ` (÷ ${daysInMonth})`}`
                    : "No monthly salary set"
                  : dailyRent > 0
                    ? `${formatCurrency(dailyRate)}/day`
                    : "No daily rent set"}
              </Text>
            </View>
            {(driverType === "salaried" ? salaryMonthly : dailyRent) === 0 ? (
              <Pressable
                testID="driver-set-salary-btn"
                onPress={() => id && router.push(`/add-driver?editId=${id}`)}
                style={styles.setSalaryBtn}
              >
                <Ionicons name="add" size={14} color={colors.brandPrimary} />
                <Text style={styles.setSalaryText}>Set</Text>
              </Pressable>
            ) : (
              <Pressable
                testID="driver-edit-salary-btn"
                onPress={() => id && router.push(`/add-driver?editId=${id}`)}
                style={styles.editSalaryBtn}
                hitSlop={8}
                accessibilityLabel="Edit salary"
              >
                <Ionicons name="pencil-outline" size={15} color={colors.brandPrimary} />
              </Pressable>
            )}
          </View>

          <MonthChips value={salaryMonth} onChange={setSalaryMonth} testIDPrefix="driver-salary-month" />

          <View style={styles.breakdownCard}>
            {[
              {
                key: "earned",
                label: "Earned",
                hint: `${Number.isInteger(presentDaysThisMonth) ? presentDaysThisMonth : presentDaysThisMonth.toFixed(1)} day${presentDaysThisMonth === 1 ? "" : "s"}${dailyRate > 0 ? ` × ${formatCurrency(dailyRate)}` : ""}`,
                value: dailyRate > 0 ? rs(earnedThisMonth) : "—",
                zero: dailyRate <= 0 || earnedThisMonth === 0,
              },
              { key: "paid", label: "Paid", hint: "Salary payments", value: `− ${rs(paidThisMonth)}`, zero: paidThisMonth === 0 },
              { key: "advance", label: "Salary Advance", hint: "Given this month", value: `− ${rs(advanceThisMonth)}`, zero: advanceThisMonth === 0 },
            ].map((r) => (
              <View key={r.key} style={styles.breakdownRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.breakdownLabel, r.zero && { color: colors.muted }]}>{r.label}</Text>
                  <Text style={styles.breakdownHint}>{r.hint}</Text>
                </View>
                <Text
                  testID={`driver-salary-${r.key}`}
                  style={[styles.breakdownAmt, r.zero && styles.breakdownAmtZero]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.65}
                >
                  {r.value}
                </Text>
              </View>
            ))}

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownLabel}>This month balance</Text>
                <Text style={styles.breakdownHint}>
                  {dailyRate <= 0
                    ? "Set a monthly salary to see this"
                    : monthBalance > 0
                      ? "Still due to the driver"
                      : monthBalance < 0
                        ? "Overpaid — adjusts from future earnings"
                        : "All settled for this month"}
                </Text>
              </View>
              <Text testID="driver-salary-balance" style={styles.breakdownAmt} numberOfLines={1}>
                {dailyRate <= 0 ? "—" : `${monthBalance < 0 ? "− " : ""}${rs(Math.abs(monthBalance))}`}
              </Text>
            </View>

            {dailyRate > 0 && Math.round(otherMonthsDue) !== 0 ? (
              <View style={styles.breakdownRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.breakdownLabel}>Other months</Text>
                  <Text style={styles.breakdownHint}>
                    {otherMonthsDue > 0 ? "Earlier balance still due" : "Extra paid in other months"}
                  </Text>
                </View>
                <Text testID="driver-salary-other-months" style={styles.breakdownAmt} numberOfLines={1}>
                  {`${otherMonthsDue < 0 ? "− " : ""}${rs(Math.abs(otherMonthsDue))}`}
                </Text>
              </View>
            ) : null}

            {dailyRate > 0 ? (
              <View style={styles.totalPayRow}>
                <Text style={styles.breakdownTotalLabel}>Total payable now</Text>
                <Text
                  testID="driver-salary-total-payable"
                  style={styles.breakdownTotalAmt}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.6}
                >
                  {rs(netPayableNow)}
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            testID="driver-pay-salary-btn"
            onPress={() => {
              // Close the sheet first — otherwise the pushed page opens
              // UNDER the open modal and looks broken.
              setSectionOpen(null);
              router.push(`/add-expense?category=${encodeURIComponent("Driver Salary")}&driverId=${id}`);
            }}
            style={({ pressed }) => [styles.paySalaryBtn, pressed && { opacity: 0.85 }]}
          >
            <Ionicons name="cash-outline" size={18} color={colors.onBrand} />
            <Text style={styles.paySalaryText}>
              {netPayableNow > 0 ? `Pay ${rs(netPayableNow)}` : "Pay Salary"}
            </Text>
          </Pressable>

          <View style={styles.slipRow}>
            <Pressable
              testID="driver-slip-share-btn"
              onPress={onShareSlip}
              accessibilityLabel="Share salary slip on WhatsApp"
              style={({ pressed }) => [styles.iconActBtn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="logo-whatsapp" size={20} color="#25D366" />
            </Pressable>
            <Pressable
              testID="driver-slip-pdf-btn"
              onPress={onSlipPdf}
              accessibilityLabel="Salary slip PDF"
              style={({ pressed }) => [styles.iconActBtn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="document-text-outline" size={19} color={colors.onSurface} />
            </Pressable>
          </View>

          {/* Recent history — tap a month to load it above. */}
          <View style={styles.historyWrap}>
            <Text style={styles.historyTitle}>Last 6 months</Text>
            {salaryHistory.map((h) => {
              const status =
                h.earned <= 0
                  ? h.paid > 0 ? "paid" : "none"
                  : h.paid >= h.earned ? "paid" : h.paid > 0 ? "partial" : "due";
              const badge = {
                paid: { label: "Paid", bg: colors.successBg, fg: colors.success },
                partial: { label: "Partial", bg: colors.warningBg, fg: colors.warningStrong },
                due: { label: "Due", bg: colors.errorBg, fg: colors.error },
                none: { label: "No work", bg: colors.surfaceTertiary, fg: colors.muted },
              }[status];
              const active = h.key === salaryMonth;
              return (
                <Pressable
                  key={h.key}
                  onPress={() => setSalaryMonth(h.key)}
                  style={({ pressed }) => [
                    styles.historyRow,
                    active && { backgroundColor: colors.brandTertiary },
                    pressed && { opacity: 0.8 },
                  ]}
                  testID={`driver-salary-history-${h.key}`}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyMonth}>{h.label}</Text>
                    <Text style={styles.historySub}>
                      {h.earned > 0
                        ? `${Number.isInteger(h.presentDays) ? h.presentDays : h.presentDays.toFixed(1)} day${h.presentDays === 1 ? "" : "s"} · earned ${rs(h.earned)}`
                        : "No attendance"}
                      {h.paid > 0 ? ` · paid ${rs(h.paid)}` : ""}
                    </Text>
                  </View>
                  <View style={[styles.historyBadge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.historyBadgeText, { color: badge.fg }]}>{badge.label}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
        </SectionSheet>

        {/* Attendance Card — inside the Attendance Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "attendance"}
          title="Attendance Details"
          onClose={() => setSectionOpen(null)}
        >
        {id ? (
          <AttendanceCard
            driverId={id}
            attendance={attendance}
            onChange={load}
            plain
            month={salaryMonth}
            onMonthChange={setSalaryMonth}
            dailyRate={dailyRate}
          />
        ) : null}
        </SectionSheet>

        {/* Daily Bhatta — LOAD-wise records. Multiple loads on the same date
            stay as separate rows; Pending and Paid are grouped date-wise and
            a day can be cleared in one tap without losing load history.
            Inside the Allowances / Bhatta Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "bhatta"}
          title="Allowances / Bhatta Details"
          onClose={() => setSectionOpen(null)}
        >
        <Card style={styles.plainSheetCard}>
          <MonthChips value={salaryMonth} onChange={setSalaryMonth} testIDPrefix="driver-bhatta-month" />
          <View style={styles.neutralSummary} testID="bhatta-summary">
            <SummaryCell label="Pending (all)" value={rs(bhattaSummary.totalDue)} strong={bhattaSummary.totalDue > 0} />
            <View style={styles.vDiv} />
            <SummaryCell label="Given this month" value={rs(bhattaTotals.total)} />
            <View style={styles.vDiv} />
            <SummaryCell label="Paid this month" value={rs(bhattaTotals.paid)} />
          </View>

          {bhattaFormOpen ? (
            <View style={styles.bhattaForm} testID="bhatta-form">
              <View style={styles.bhattaEntryRow}>
                <View style={{ flex: 1 }}>
                  <Field
                    testID="driver-bhatta-amount"
                    label="Amount (₹)"
                    placeholder="Enter amount"
                    value={bhattaAmount}
                    onChangeText={(v) => setBhattaAmount(v.replace(/[^\d.]/g, ""))}
                    keyboardType="decimal-pad"
                    mono
                  />
                </View>
                <View style={{ width: spacing.sm }} />
                <View style={{ flex: 1 }}>
                  <DateField
                    testID="driver-bhatta-date"
                    label="Date"
                    value={(() => {
                      // DateField works in DD-MM-YYYY; bhattaDate is YYYY-MM-DD.
                      const m = bhattaDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
                      return m ? `${m[3]}-${m[2]}-${m[1]}` : bhattaDate;
                    })()}
                    onChange={(dmy) => {
                      const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
                      if (m) {
                        setBhattaDate(`${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`);
                      }
                    }}
                  />
                </View>
              </View>
              <Field
                testID="driver-bhatta-note"
                label="Note"
                placeholder="Reason, e.g. extra load"
                value={bhattaNote}
                onChangeText={setBhattaNote}
              />
              <View style={styles.bhattaFormBtns}>
                <Pressable
                  testID="driver-bhatta-cancel"
                  onPress={() => {
                    setBhattaFormOpen(false);
                    setBhattaNote("");
                  }}
                  style={({ pressed }) => [styles.bhattaCancelBtn, pressed && { opacity: 0.8 }]}
                >
                  <Text style={styles.bhattaCancelText}>Cancel</Text>
                </Pressable>
                <Pressable
                  testID="driver-bhatta-save"
                  onPress={async () => {
                    const ok = await onAddBhatta();
                    if (ok) setBhattaFormOpen(false);
                  }}
                  disabled={bhattaBusy}
                  style={({ pressed }) => [styles.bhattaSaveBtn, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="checkmark" size={18} color="#FFFFFF" />
                  <Text style={styles.bhattaSaveText}>Save Bhatta</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable
              testID="driver-bhatta-add-btn"
              onPress={() => setBhattaFormOpen(true)}
              style={({ pressed }) => [styles.dashedAddBtn, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="add" size={18} color={colors.brandPrimary} />
              <Text style={styles.dashedAddText}>Add Bhatta</Text>
            </Pressable>
          )}

          {/* Pending — grouped by date, every load stays a separate row */}
          {pendingBhattas.length > 0 ? (
            <Text style={[styles.bhattaGroup, { color: "#B45309" }]}>
              PENDING BHATTA ({pendingBhattas.length})
            </Text>
          ) : null}
          {pendingBhattaDays.map((day) => (
            <View key={day.date} style={styles.bhattaDayGroup}>
              <View style={styles.bhattaDayHead}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.bhattaDayTitle} numberOfLines={1}>
                    {formatDate(day.date + "T00:00:00")}
                    {day.tripLoads > 0
                      ? `  ${day.tripLoads} ${day.tripLoads === 1 ? "load" : "loads"}`
                      : ""}
                  </Text>
                  <Text style={styles.bhattaDayTotal}>
                    Total amount {rs(day.total)}
                  </Text>
                </View>
                <Pressable
                  testID={`bhatta-day-paid-${day.date}`}
                  onPress={() => onMarkBhattaDayPaid(day.date)}
                  hitSlop={10}
                  style={({ pressed }) => [
                    styles.bhattaDayClearBtn,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="checkmark-done" size={12} color="#FFFFFF" />
                  <Text style={styles.bhattaDayClearText}>Clear Day</Text>
                </Pressable>
              </View>
              {day.rows.map((b) => (
                <View key={b.id} style={styles.bhattaRow}>
                  <View style={styles.bhattaRowTop}>
                    <Text style={[styles.bhattaLoad, { flex: 1 }]} numberOfLines={2}>
                      {bhattaLoadLabel(b)}
                    </Text>
                    <View style={styles.bhattaPendingPill}>
                      <Text style={styles.bhattaPendingPillText}>PENDING</Text>
                    </View>
                  </View>
                  <View style={styles.bhattaRowTop}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.bhattaAmt}>
                        {rs(Number(b.amount) || 0)}
                      </Text>
                      {b.note ? (
                        <Text style={styles.bhattaNote} numberOfLines={2}>
                          {b.note}
                        </Text>
                      ) : null}
                    </View>
                  <Pressable
                    testID={`bhatta-paid-${b.id}`}
                    onPress={() => onMarkBhattaPaid(b)}
                    hitSlop={10}
                    style={({ pressed }) => [
                      styles.bhattaPayBtn,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                    <Text style={styles.bhattaPayText}>Clear</Text>
                  </Pressable>
                  {/* Delete — ADMIN ONLY, on every entry (DC/bhatta rows
                      AND expenses entries). Supervisors never see it. */}
                  {!isSupervisor ? (
                    <Pressable
                      testID={`bhatta-del-${b.id}`}
                      onPress={() => onDeleteBhatta(b)}
                      hitSlop={10}
                      style={({ pressed }) => [
                        styles.bhattaDelBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={14} color="#B91C1C" />
                    </Pressable>
                  ) : null}
                  </View>
                </View>
              ))}
            </View>
          ))}

          {/* Paid — date-wise history with paid timestamp, load rows kept */}
          {paidBhattas.length > 0 ? (
            <Text style={[styles.bhattaGroup, { color: colors.success }]}>
              PAID THIS MONTH ({paidBhattas.length})
            </Text>
          ) : null}
          {paidBhattaDays.map((day) => (
            <View key={day.date} style={styles.bhattaDayGroup}>
              <View style={styles.bhattaDayHead}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.bhattaDayTitle} numberOfLines={1}>
                    {formatDate(day.date + "T00:00:00")}
                    {day.tripLoads > 0
                      ? `  ${day.tripLoads} ${day.tripLoads === 1 ? "load" : "loads"}`
                      : ""}
                  </Text>
                  <Text style={styles.bhattaDayTotal}>
                    Total amount {rs(day.total)}
                  </Text>
                </View>
              </View>
              {day.rows.map((b) => (
                <View key={b.id} style={[styles.bhattaRow, styles.bhattaRowPaid]}>
                  <View style={styles.bhattaRowTop}>
                    <Text style={[styles.bhattaLoad, { flex: 1 }]} numberOfLines={2}>
                      {bhattaLoadLabel(b)}
                    </Text>
                    <View style={styles.bhattaPaidPill}>
                      <Text style={styles.bhattaPaidPillText}>PAID</Text>
                    </View>
                  </View>
                  <View style={styles.bhattaRowTop}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.bhattaAmt}>
                      {rs(Number(b.amount) || 0)}
                    </Text>
                    {b.note ? (
                      <Text style={styles.bhattaNote} numberOfLines={1}>
                        {b.note}
                      </Text>
                    ) : null}
                    <Text style={styles.bhattaPaidAt}>
                      Paid{" "}
                      {b.paidAt
                        ? formatDateTime(b.paidAt)
                        : ""}
                    </Text>
                  </View>
                  {/* Delete — ADMIN ONLY, every entry incl. paid rows. */}
                  {!isSupervisor ? (
                    <Pressable
                      testID={`bhatta-del-${b.id}`}
                      onPress={() => onDeleteBhatta(b)}
                      hitSlop={10}
                      style={({ pressed }) => [
                        styles.bhattaDelBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Ionicons name="trash-outline" size={14} color="#B91C1C" />
                    </Pressable>
                  ) : null}
                  </View>
                </View>
              ))}
            </View>
          ))}

          {pendingBhattas.length === 0 && paidBhattas.length === 0 ? (
            <Text style={styles.bhattaEmpty}>
              No bhatta yet. Tap Add Bhatta, or it is added automatically
              from each trip.
            </Text>
          ) : null}
        </Card>
        {/* Rendered INSIDE the sheet's Modal so it stacks on top of it —
            the global popup host opens behind an open sheet on iOS. */}
        <ConfirmPopup
          testID="bhatta-confirm-delete"
          visible={!!delBhatta}
          onClose={() => setDelBhatta(null)}
          title="Delete bhatta entry?"
          subtitle={
            delBhatta
              ? `${formatDate(delBhatta.date + "T00:00:00")} · ${rs(Number(delBhatta.amount) || 0)} will be removed.`
              : ""
          }
          cancelLabel="Keep"
          actions={[
            {
              key: "confirm",
              label: "Delete",
              tone: "danger",
              testID: "bhatta-confirm-delete-btn",
              onPress: async () => {
                if (!delBhatta) return;
                await deleteBhatta(delBhatta.id);
                toast.success("Bhatta entry removed.");
                await load();
              },
            },
          ]}
        />
        </SectionSheet>

        {/* Trip Advance — driver wallet only (Salary Advance is an expense). */}
        <SectionSheet
          visible={sectionOpen === "advances"}
          title="Trip Advance"
          onClose={() => setSectionOpen(null)}
        >
          <DriverAdvancesPanel
            wallet={tripWallet}
            onGive={() => {
              setSectionOpen(null);
              setTimeout(() => driver && setTripAdv({ kind: "driver", targetId: driver.id, name: driver.name || "Driver" }), 250);
            }}
            onSettle={(advanceDate, amount) =>
              driver && setSettleAdv({ kind: "driver", targetId: driver.id, name: driver.name || "Driver", currentBalance: amount, advanceDate })
            }
            onLedger={() => {
              setSectionOpen(null);
              router.push(`/supervisor-balance/${id}?type=driver` as any);
            }}
          />
          {/* Inside the sheet's Modal so it stacks on top (iOS). */}
          <SettleModal state={settleAdv} onClose={() => setSettleAdv(null)} onSaved={() => { setSettleAdv(null); load(); }} />
        </SectionSheet>

        {/* Trips list — inside the Trip Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "trips"}
          title={`Trip Details (${trips.length} ${trips.length === 1 ? "Trip" : "Trips"})`}
          onClose={() => setSectionOpen(null)}
        >
            {trips.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  No trips assigned to this driver yet.
                </Text>
              </View>
            ) : (
              trips.map((t) => (
                <Pressable
                  key={t.id}
                  testID={`driver-trip-${t.id}`}
                  onPress={() => {
                    // Close the sheet first so the trip page doesn't
                    // open under the modal.
                    setSectionOpen(null);
                    router.push(`/add-trip?editId=${t.id}` as any);
                  }}
                  style={({ pressed }) => [
                    styles.tripCard,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.tripTop}>
                    <Text style={styles.tripCust} numberOfLines={2}>{custName(t.customerId)}</Text>
                    <Text style={styles.tripAmt} numberOfLines={1}>{rs(Number(t.amount) || 0)}</Text>
                  </View>
                  <View style={styles.tripMetaRow}>
                    <View style={styles.tripMetaItem}>
                      <Ionicons name="calendar-outline" size={12} color={colors.muted} />
                      <Text style={styles.tripMeta}>{formatDate(t.date)}</Text>
                    </View>
                    {matName(t.materialId) ? (
                      <View style={styles.tripMetaItem}>
                        <Ionicons name="cube-outline" size={12} color={colors.muted} />
                        <Text style={styles.tripMeta} numberOfLines={1}>{matName(t.materialId)}</Text>
                      </View>
                    ) : null}
                    {vehNum(t.vehicleId) ? (
                      <View style={styles.tripMetaItem}>
                        <Ionicons name="bus-outline" size={12} color={colors.muted} />
                        <Text style={styles.tripMeta} numberOfLines={1}>{vehNum(t.vehicleId)}</Text>
                      </View>
                    ) : null}
                  </View>
                </Pressable>
              ))
            )}
        </SectionSheet>

        {/* Expenses list — inside the Expenses Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "expenses"}
          title="Expenses Details"
          onClose={() => setSectionOpen(null)}
        >
            <MonthChips value={salaryMonth} onChange={setSalaryMonth} testIDPrefix="driver-exp-month" />
            <View style={styles.neutralSummary} testID="driver-expenses-breakdown">
              <SummaryCell label="Trip material" value={rs(monthTripMaterial)} />
              <View style={styles.vDiv} />
              <SummaryCell label="Driver expenses" value={rs(monthDriverExp)} strong />
            </View>
            {monthExpenses.length === 0 ? (
              <View style={styles.expEmpty}>
                <Ionicons name="receipt-outline" size={28} color={colors.muted} />
                <Text style={styles.emptyText}>No driver expenses this month.</Text>
              </View>
            ) : (
              monthExpenses.map((e) => (
                <View key={e.id} style={styles.expRow} testID={`driver-exp-${e.id}`}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.expCat} numberOfLines={1}>{e.category || "Expense"}</Text>
                    <Text style={styles.expMeta} numberOfLines={1}>
                      {formatDate(e.date)}
                      {e.note ? ` · ${e.note}` : ""}
                    </Text>
                  </View>
                  <Text style={styles.expAmt}>{rs(Number(e.amount) || 0)}</Text>
                </View>
              ))
            )}
            {!isSupervisor ? (
              <Pressable
                testID="driver-exp-add-btn"
                onPress={() => {
                  setSectionOpen(null);
                  router.push(`/add-expense?driverId=${id}`);
                }}
                style={({ pressed }) => [styles.dashedAddBtn, pressed && { opacity: 0.8 }]}
              >
                <Ionicons name="add" size={18} color={colors.brandPrimary} />
                <Text style={styles.dashedAddText}>Add Expense</Text>
              </Pressable>
            ) : null}
        </SectionSheet>
      </KeyboardAwareScrollView>

      <ActionSheet
        testID="driver-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={driver?.name || "Driver"}
        subtitle="Actions"
        actions={[
          {
            key: "edit",
            label: "Edit Driver",
            icon: "✎",
            tone: "brand",
            testID: "driver-edit",
            onPress: () => id && router.push(`/add-driver?editId=${id}`),
          },
          ...(driver?.loginEnabled && driver?.userId
            ? [
                {
                  key: "pin",
                  label: "Change Login PIN",
                  icon: "🔑",
                  tone: "brand" as const,
                  testID: "driver-change-pin",
                  onPress: () => {
                    setNewPin("");
                    setPinErr("");
                    setPinModalOpen(true);
                  },
                },
              ]
            : []),
          {
            key: "disable",
            label: driver?.disabled ? "Enable Driver" : "Disable Driver",
            icon: driver?.disabled ? "✓" : "🚫",
            tone: driver?.disabled ? ("success" as const) : ("danger" as const),
            testID: "driver-toggle-disable",
            onPress: () => setConfirmDisable(true),
          },
          {
            key: "delete",
            label: "Delete Driver",
            icon: "🗑",
            tone: "danger",
            testID: "driver-delete",
            onPress: () => setConfirmDel(true),
          },
        ]}
      />
      <ConfirmPopup
        testID="driver-confirm-delete"
        visible={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={`Delete ${driver?.name || "driver"}?`}
        subtitle="Trips remain, but this driver will no longer be linked."
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "driver-confirm-delete-btn",
            onPress: onDelete,
          },
        ]}
      />
      <ConfirmPopup
        testID="driver-confirm-disable"
        visible={confirmDisable}
        onClose={() => setConfirmDisable(false)}
        title={
          driver?.disabled
            ? `Enable ${driver?.name || "driver"}?`
            : `Disable ${driver?.name || "driver"}?`
        }
        subtitle={
          driver?.disabled
            ? "They will show in driver lists again and their login (if any) will work."
            : "Hidden from driver pickers and login (if any) stops working. Trips & records stay."
        }
        actions={[
          {
            key: "confirm",
            label: driver?.disabled ? "Enable" : "Disable",
            icon: driver?.disabled ? "✓" : "🚫",
            tone: driver?.disabled ? "success" : "danger",
            testID: "driver-confirm-disable-btn",
            onPress: async () => {
              setConfirmDisable(false);
              await onToggleDisable();
            },
          },
        ]}
      />
      {/* Change Login PIN — quick reset without opening Edit Driver. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={pinModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setPinModalOpen(false)}
      >
        <Pressable
          style={styles.pinBackdrop}
          onPress={() => !pinBusy && setPinModalOpen(false)}
        >
          <Pressable
            style={styles.pinCard}
            onPress={() => {}}
            testID="driver-pin-modal"
          >
            <Text style={styles.pinTitle}>Change Login PIN</Text>
            <Text style={styles.pinSub}>
              {driver?.name} signs in with {driver?.phone}. Set a new 4-digit
              PIN.
            </Text>
            <Field
              testID="driver-new-pin"
              label="New 4-digit PIN"
              placeholder="Enter 4-digit PIN"
              value={newPin}
              onChangeText={(t) => {
                setNewPin(t.replace(/\D/g, "").slice(0, 4));
                if (pinErr) setPinErr("");
              }}
              keyboardType="number-pad"
              maxLength={4}
              mono
              error={pinErr || undefined}
              right={
                <Pressable
                  testID="driver-pin-generate"
                  onPress={() => {
                    setNewPin(generatePin());
                    if (pinErr) setPinErr("");
                  }}
                  hitSlop={8}
                  style={{ paddingHorizontal: 10, minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={{ color: colors.brand, fontWeight: "700", fontSize: 13 }}>Generate</Text>
                </Pressable>
              }
            />
            <Button
              testID="driver-pin-save"
              label={"Save PIN"}
              onPress={onSavePin}
              disabled={pinBusy}
              fullWidth
            />
            <Pressable
              testID="driver-pin-cancel"
              onPress={() => !pinBusy && setPinModalOpen(false)}
              style={{ minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: 4 }}
            >
              <Text style={{ color: colors.onSurfaceSecondary, fontWeight: "600", fontSize: 15 }}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <AdvanceModal
        state={tripAdv}
        onClose={() => setTripAdv(null)}
        onSaved={() => {
          setTripAdv(null);
          load();
          // Show the new advance right away in the Trip Advance sheet.
          if (!isSupervisor) setTimeout(() => setSectionOpen("advances"), 300);
        }}
      />
      {driver ? (
        <TodayAttendanceSheet
          visible={attOpen}
          onClose={() => setAttOpen(false)}
          drivers={[{ id: driver.id, name: driver.name || "Driver" }]}
          statusById={driverStatusById}
          onChanged={load}
          onHistory={() => router.push(`/attendance/${driver.id}`)}
        />
      ) : null}
    </View>
  );
}

/** Bottom-sheet wrapper for a detail section — slides up over the Driver
 *  Details page (no navigation away) with a clear Close button. */
function SectionSheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.sheetBackdrop}>
        <Pressable
          testID="section-sheet-backdrop"
          style={{ flex: 1 }}
          onPress={onClose}
        />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.sm) }]}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>{title}</Text>
            <Pressable
              testID="section-sheet-close"
              onPress={onClose}
              hitSlop={8}
              style={styles.sheetClose}
            >
              <Ionicons name="close" size={18} color={colors.onSurface} />
            </Pressable>
          </View>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.md }}
          >
            {/* Single bordered container card around the section content
                (user-approved design). */}
            <View style={styles.sheetCard}>{children}</View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function StatCell({
  label,
  value,
  testID,
  strong,
  tone = "default",
}: {
  label: string;
  value: string;
  testID?: string;
  strong?: boolean;
  tone?: "default" | "error";
}) {
  return (
    <View style={{ flex: 1, minWidth: 0 }}>
      <Text style={[styles.statLabel, strong && tone !== "error" && { color: colors.success }]} numberOfLines={1}>
        {label}
      </Text>
      <Text
        testID={testID}
        style={[
          styles.statValue,
          strong && { fontSize: 16, fontWeight: "800" },
          tone === "error" && { color: colors.error },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  secCard: {
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    overflow: "hidden",
  },
  secRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 64,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  secRowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  secSubRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  secHi: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.sm },
  secHiText: { fontSize: 12, fontWeight: "700" },
  quickRow: { flexDirection: "row", gap: spacing.sm, marginTop: 14 },
  quickBtnDone: { borderColor: colors.success, backgroundColor: colors.successBg },
  quickBtn: {
    flex: 1,
    minHeight: 56,
    paddingHorizontal: 4,
    paddingVertical: 6,
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
  },
  quickText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary, textAlign: "center" },
  secIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  secLabel: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
  },
  secSub: {
    flexShrink: 1,
    fontSize: 12,
    color: colors.muted,
    fontWeight: "500",
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    justifyContent: "flex-end",
    // Web: RNW modal portals can stack below the ScreenHeader — pin the
    // backdrop to the viewport with an explicit z-index.
    ...(Platform.OS === "web"
      ? ({
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 999,
        } as any)
      : {}),
  },
  sheet: {
    // Clean pure-white sheet — no rounded outer container, no grey bg.
    backgroundColor: colors.surface,
    maxHeight: "92%",
  },
  sheetHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  sheetCard: {
    // Bordered container card that wraps a detail section's content.
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    ...(Platform.OS === "web"
      ? ({ boxShadow: "0 1px 4px rgba(15,23,42,0.06)" } as any)
      : {
          shadowColor: "#0F172A",
          shadowOpacity: 0.06,
          shadowRadius: 4,
          shadowOffset: { width: 0, height: 1 },
          elevation: 2,
        }),
  },
  card: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    padding: 14,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 17, fontWeight: "800" },
  dutyText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  statsBox: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 12,
  },
  statsCaption: { fontSize: 12, fontWeight: "600", color: colors.muted, marginBottom: 4 },
  metaLine: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  metaLineText: { fontSize: 13, color: colors.muted, fontWeight: "500", flexShrink: 1 },
  pinBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
  },
  pinCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    width: "100%",
    maxWidth: 420,
    gap: spacing.md,
  },
  pinTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
  },
  pinSub: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
    lineHeight: 19,
  },
  statsGrid: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  vDiv: { width: 1, height: 40, backgroundColor: colors.divider, marginHorizontal: 4 },
  statLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 2,
  },
  // ── Shared section summary (Bhatta / Expenses) ──
  neutralSummary: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  summaryCell: { flex: 1, alignItems: "center", paddingHorizontal: 4 },
  summaryLabel: { fontSize: 12, fontWeight: "600", color: colors.muted, textAlign: "center" },
  summaryValue: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  dashedAddBtn: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  dashedAddText: { fontSize: 14, fontWeight: "700", color: colors.brandPrimary },
  expEmpty: { alignItems: "center", gap: 6, paddingVertical: spacing.lg },
  expRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  expCat: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  expMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  expAmt: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  // ── Daily Bhatta ──────────────────────────────────────────────────
  bhattaForm: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  bhattaFormBtns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  bhattaCancelBtn: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.inputBorder,
  },
  bhattaCancelText: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  bhattaEntryRow: {
    flexDirection: "row",
  },
  bhattaSaveBtn: {
    flex: 2,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    height: 44,
  },
  bhattaSaveText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  bhattaGroup: {
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.8,
    marginTop: spacing.sm,
    marginBottom: 2,
  },
  bhattaDayGroup: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
  },
  bhattaDayHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 6,
  },
  bhattaDayTitle: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.onSurface,
  },
  bhattaDayTotal: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    marginTop: 1,
  },
  bhattaDayClearBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: colors.success,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bhattaDayClearText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "900",
  },
  bhattaLoad: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
  },
  bhattaPendingPill: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bhattaPendingPillText: {
    color: "#92400E",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bhattaRow: {
    gap: 6,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bhattaRowTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  bhattaRowPaid: {
    opacity: 0.85,
  },
  bhattaDate: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  bhattaAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    color: colors.brandPrimary,
    marginTop: 2,
  },
  bhattaNote: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  bhattaPaidAt: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  bhattaPayBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    backgroundColor: colors.success,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  bhattaPayText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bhattaDelBtn: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FDECEC",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  bhattaPaidPill: {
    backgroundColor: "#ECFDF5",
    borderColor: "#A7F3D0",
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  bhattaPaidPillText: {
    color: "#065F46",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  bhattaEmpty: {
    fontSize: 12,
    color: colors.muted,
    fontStyle: "italic",
    marginTop: spacing.sm,
    textAlign: "center",
  },
  sectionHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  sectionSub: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
  },
  tripCard: {
    // Plain row inside the white bottom sheet — divider instead of card.
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  tripTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.md,
  },
  tripCust: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: "800", color: colors.onSurface },
  tripAmt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
    color: colors.error,
    flexShrink: 0,
    textAlign: "right",
  },
  tripMeta: { fontSize: 12, color: colors.muted, flexShrink: 1 },
  tripMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: spacing.md,
    rowGap: 4,
    marginTop: 6,
  },
  tripMetaItem: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "100%" },
  emptyCard: {
    paddingVertical: spacing.lg,
    alignItems: "center",
  },
  plainSheetCard: {
    backgroundColor: "transparent",
    borderWidth: 0,
    borderRadius: 0,
    padding: 0,
  },
  emptyText: { color: colors.muted, fontSize: 13, textAlign: "center" },
  // Salary Card
  salaryCard: {
    // Shown inside the white bottom sheet — plain, no card chrome.
    paddingVertical: spacing.xs,
  },
  salaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: spacing.md,
  },
  salaryTitleRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  dutyBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
  },
  dutyBadgeText: { fontSize: 11, fontWeight: "700", color: colors.onSurfaceSecondary },
  salaryTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  salarySubtitle: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 4,
    fontWeight: "600",
  },
  setSalaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  setSalaryText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 12,
  },
  editSalaryBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  monthChipsRow: {
    gap: 6,
    paddingBottom: spacing.md,
  },
  monthChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  monthChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurface,
  },
  // ---- This-month breakdown card (Oct 2026 redesign) ----
  breakdownCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    marginBottom: spacing.md,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    gap: spacing.sm,
  },
  breakdownAmtZero: { color: colors.muted, fontWeight: "600" },
  totalPayRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
  },
  breakdownLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
  },
  breakdownHint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginTop: 2,
  },
  breakdownAmt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    maxWidth: 150,
    textAlign: "right",
  },
  breakdownDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: 6,
  },
  breakdownTotalLabel: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  breakdownTotalAmt: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    color: colors.brandPrimary,
    maxWidth: 170,
    textAlign: "right",
  },
  paySalaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brand,
    height: 44,
    borderRadius: 12,
  },
  paySalaryText: {
    color: colors.onBrand,
    fontWeight: "800",
    fontSize: 15,
    letterSpacing: 0.2,
  },
  slipRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    justifyContent: "center",
  },
  iconActBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.inputBorder,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  historyWrap: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  historyTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  historyBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
  historyBadgeText: { fontSize: 11, fontWeight: "700" },
  historyMonth: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  historySub: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.muted,
    marginTop: 1,
  },
  historyAmt: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "800",
  },
  // Attendance Card
  attCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    borderRadius: radius.lg,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  markTodayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brand,
  },
  markTodayText: {
    color: colors.onBrand,
    fontWeight: "800",
    fontSize: 12,
  },
  attStatsRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
  },
  attStatCell: {
    flex: 1,
    alignItems: "center",
  },
  attStatLabel: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.5,
  },
  attStatValue: {
    fontFamily: monoFont,
    fontSize: 18,
    fontWeight: "900",
    marginTop: 2,
  },
  calWeekdays: {
    flexDirection: "row",
    marginBottom: 4,
  },
  calWeekday: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  calGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  calCell: {
    width: `${100 / 7}%`,
    aspectRatio: 1,
    padding: 2,
  },
  calDay: {
    flex: 1,
    borderRadius: radius.sm,
    alignItems: "center",
    justifyContent: "center",
  },
  calDayText: {
    fontSize: 13,
    fontWeight: "700",
  },
  attLegend: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 16,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
  },
});

function SummaryCell({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.summaryCell}>
      <Text style={styles.summaryLabel} numberOfLines={1}>{label}</Text>
      <Text style={[styles.summaryValue, strong && { color: colors.brandPrimary }]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
