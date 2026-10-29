import { useLoadingPopup } from "../../src/globalLoading";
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  addBhatta,
  deleteBhatta,
  deleteDriver,
  formatCurrency,
  formatDate,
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
import { ActionSheet } from "../../src/ActionSheet";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { pickAvatarColor } from "../../src/CustomerCard";
import { AttendanceCard } from "../../src/AttendanceCard";
import { DateField } from "../../src/DateField";
import { Button, Card, Field } from "../../src/ui";
import { useAuth } from "../../src/auth";
import { useToast } from "../../src/Toast";
import { usePoll, useSyncedLoader } from "../../src/sync";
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
  useLoadingPopup(bhattaBusy, "Saving...");
  const [menuOpen, setMenuOpen] = useState(false);
  /** Which detail section is open in the bottom sheet (null = none). */
  const [sectionOpen, setSectionOpen] = useState<
    null | "salary" | "attendance" | "bhatta" | "trips" | "expenses"
  >(() => (section === "bhatta" && !isSupervisor ? "bhatta" : null));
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
    const direct = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const exp = direct + tripPurchases;
    return { revenue, expenses: exp, tripPurchases, directExpenses: direct, profit: revenue - exp, tripCount: trips.length };
  }, [trips, expenses]);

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
    () => bhattas.filter((b) => b.status === "paid"),
    [bhattas],
  );
  // Selected entry-date stats (Daily Total / Pending / Paid) so the card
  // answers "how much bhatta is due on this exact date" at a glance.
  // The LOADS counter only counts trip-linked bhattas — manual entries
  // are standalone allowances, not deliveries, so they must never be
  // reported as "N loads/trips".
  const bhattaDayStats = useMemo(() => {
    const dayRows = bhattas.filter((b) => b.date === bhattaDate);
    let pending = 0;
    let paid = 0;
    for (const b of dayRows) {
      if (b.status === "paid") paid += Number(b.amount) || 0;
      else pending += Number(b.amount) || 0;
    }
    const tripLoads = dayRows.filter((b) => !!b.tripId).length;
    return { pending, paid, total: pending + paid, count: tripLoads };
  }, [bhattas, bhattaDate]);
  const pendingBhattaDays = useMemo(
    () => groupBhattasByDate(pendingBhattas),
    [pendingBhattas],
  );
  const paidBhattaDays = useMemo(
    () => groupBhattasByDate(paidBhattas),
    [paidBhattas],
  );

  const onAddBhatta = useCallback(async () => {
    if (!id) return;
    const amt = Number(bhattaAmount);
    if (!bhattaAmount || isNaN(amt) || amt <= 0) {
      toast.error("Enter the bhatta amount.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bhattaDate)) {
      toast.error("Pick a valid date.");
      return;
    }
    // Note is required on every manual bhatta entry so admins keep a
    // clear reason for each allowance (extra load, waiting charge, etc.).
    if (!bhattaNote.trim()) {
      toast.error("Note is required.");
      return;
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
    } catch (e: any) {
      toast.error(e?.message || "Could not save bhatta.");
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
        (e) => (e.category || "").toLowerCase() === "driver advance",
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
      const label = d.toLocaleDateString("en-IN", {
        month: "short",
        year: "numeric",
      });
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
          <Pressable
            testID="driver-menu-btn"
            onPress={() => setMenuOpen(true)}
            style={styles.menuBtn}
            hitSlop={8}
          >
            <Ionicons name="ellipsis-horizontal" size={20} color="#fff" />
          </Pressable>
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
            <View style={{ flex: 1 }}>
              <View style={styles.nameRowWrap}>
                <Text style={styles.name}>{driver?.name || "Driver"}</Text>
                {driver?.disabled ? (
                  <View
                    style={styles.disabledPill}
                    testID="driver-disabled-badge"
                  >
                    <Text style={styles.disabledPillText}>Disabled</Text>
                  </View>
                ) : null}
              </View>
              {driver?.phone ? (
                // Plain text phone number — no call icon, no button
                // styling; the number is display-only on this card.
                <Text style={styles.phonePlain} testID="driver-phone-text">
                  {driver.phone}
                </Text>
              ) : (
                <Text style={styles.phoneMuted}>No phone on file</Text>
              )}
            </View>
            {/* Trips badge beside the driver name — Revenue & Expenses stay
                together in the stats row below. */}
            <View style={styles.tripCountBadge} testID="driver-trips-badge">
              <Text style={styles.tripCountValue}>{stats.tripCount}</Text>
              <Text style={styles.tripCountLabel}>
                {stats.tripCount === 1 ? "trip" : "trips"}
              </Text>
            </View>
          </View>

          {!isSupervisor ? (
            <>
              <View style={styles.statsGrid}>
                <StatCell
                  label="Revenue"
                  value={formatCurrency(stats.revenue)}
                  tint={colors.success}
                  testID="driver-revenue"
                />
                <View style={styles.vDiv} />
                <StatCell
                  label="Expenses"
                  value={formatCurrency(stats.expenses)}
                  tint={colors.error}
                  testID="driver-expenses"
                />
              </View>

              <View
                style={[
                  styles.profitPill,
                  {
                    backgroundColor:
                      stats.profit >= 0 ? colors.successBg : colors.errorBg,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.profitLabel,
                    {
                      color: stats.profit >= 0 ? colors.success : colors.error,
                    },
                  ]}
                >
                  {stats.profit >= 0 ? "PROFIT" : "LOSS"}
                </Text>
                <Text
                  testID="driver-profit"
                  style={[
                    styles.profitValue,
                    {
                      color: stats.profit >= 0 ? colors.success : colors.error,
                    },
                  ]}
                >
                  {formatCurrency(Math.abs(stats.profit))}
                </Text>
              </View>
            </>
          ) : null}
        </View>

        {/* Compact section list — the page stays clean; tapping a section
            opens its full details in a bottom sheet (no navigation). */}
        <View style={styles.secCard}>
          {(
            [
              {
                key: "salary" as const,
                icon: "cash-outline",
                label: "Salary Details",
                sub:
                  dailyRate > 0
                    ? `Earned ${formatCurrency(earnedThisMonth)}  Balance ${formatCurrency(monthBalance)}`
                    : "No salary / rent set",
              },
              {
                key: "attendance" as const,
                icon: "calendar-outline",
                label: "Attendance Details",
                sub: `${Number.isInteger(presentDaysThisMonth) ? presentDaysThisMonth : presentDaysThisMonth.toFixed(1)} payable days this month`,
              },
              ...(!isSupervisor
                ? [
                    {
                      key: "bhatta" as const,
                      icon: "fast-food-outline",
                      label: "Allowances / Bhatta Details",
                      sub: `Pending ${formatCurrency(bhattaTotals.pending)}  This month ${formatCurrency(bhattaTotals.total)}`,
                    },
                    {
                      key: "trips" as const,
                      icon: "cube-outline",
                      label: "Trip Details",
                      sub: `${trips.length} trip${trips.length === 1 ? "" : "s"}  ${formatCurrency(stats.revenue)}`,
                    },
                    {
                      key: "expenses" as const,
                      icon: "receipt-outline",
                      label: "Expenses Details",
                      sub: `Purchases ${formatCurrency(stats.tripPurchases)} + ${expenses.length} entr${expenses.length === 1 ? "y" : "ies"}  ${formatCurrency(stats.expenses)}`,
                    },
                  ]
                : []),
            ]
          ).map((s) => (
            <Pressable
              key={s.key}
              testID={`driver-sec-${s.key}`}
              onPress={() => setSectionOpen(s.key)}
              style={({ pressed }) => [
                styles.secRow,
                pressed && { backgroundColor: colors.surfaceSecondary },
              ]}
            >
              <View style={styles.secIcon}>
                <Ionicons name={s.icon as any} size={20} color={colors.onBrandSecondary} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.secLabel}>{s.label}</Text>
                <Text style={styles.secSub} numberOfLines={2}>
                  {s.sub}
                </Text>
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
              <Text style={styles.salaryTitle}>
                {driverType === "rent" ? "Rent Earnings" : "Monthly Salary"}
                {driver?.dutyType === "24h"
                  ? "    🕛 24h"
                  : driver?.dutyType === "night"
                    ? "    🌙 Night"
                    : driver?.dutyType === "day"
                      ? "    ☀️ Day"
                      : ""}
              </Text>
              <Text style={styles.salarySubtitle}>
                {driverType === "salaried"
                  ? salaryMonthly > 0
                    ? `₹${salaryMonthly.toLocaleString("en-IN")}/mo  ₹${Math.round(dailyRate).toLocaleString("en-IN")} per Present day${driver?.dutyType === "24h" ? " (24h: ÷ 15)" : ` (÷ ${daysInMonth})`}`
                    : "No monthly salary set"
                  : dailyRent > 0
                    ? `₹${Math.round(dailyRate).toLocaleString("en-IN")} per Present day`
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
              >
                <Ionicons
                  name="pencil"
                  size={14}
                  color={colors.brandPrimary}
                />
              </Pressable>
            )}
          </View>

          {/* Month chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.monthChipsRow}
          >
            {monthOptions.map((m) => {
              const active = m.key === salaryMonth;
              return (
                <Pressable
                  key={m.key}
                  testID={`driver-salary-month-${m.key}`}
                  onPress={() => setSalaryMonth(m.key)}
                  style={[
                    styles.monthChip,
                    active && {
                      backgroundColor: colors.brand,
                      borderColor: colors.brand,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.monthChipText,
                      active && { color: colors.onBrand },
                    ]}
                  >
                    {m.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* ---- This month breakdown ----
              Clear, receipt-style vertical layout. Reads top-to-bottom:
                Earned  −  Paid  −  Advance  =  Balance
              Plus a plain-language sign-aware explanation. User
              explicitly asked for a simple, confusion-free view
              (Oct 2026 redesign). The old 2×2 grid is gone. */}
          <View style={styles.breakdownCard}>
            <View style={styles.breakdownHeader}>
              <Text style={styles.breakdownTitle}>This month</Text>
              <Text style={styles.breakdownSub}>
                {(() => {
                  const [y, m] = salaryMonth.split("-").map(Number);
                  return new Date(y, (m || 1) - 1, 1).toLocaleString(
                    "en-US",
                    { month: "long", year: "numeric" },
                  );
                })()}
              </Text>
            </View>

            <View style={styles.breakdownRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownLabel}>Earned</Text>
                <Text style={styles.breakdownHint}>
                  {Number.isInteger(presentDaysThisMonth)
                    ? presentDaysThisMonth
                    : presentDaysThisMonth.toFixed(1)}{" "}
                  payable day
                  {presentDaysThisMonth === 1 ? "" : "s"}
                  {dailyRate > 0 ? ` × ${formatCurrency(dailyRate)}` : ""}
                </Text>
              </View>
              <Text
                testID="driver-salary-earned"
                style={[styles.breakdownAmt, { color: colors.brandPrimary }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
              >
                +{dailyRate > 0 ? formatCurrency(earnedThisMonth) : "—"}
              </Text>
            </View>

            <View style={styles.breakdownRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownLabel}>Paid</Text>
                <Text style={styles.breakdownHint}>Salary payments</Text>
              </View>
              <Text
                testID="driver-salary-paid"
                style={[styles.breakdownAmt, { color: colors.success }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
              >
                −{formatCurrency(paidThisMonth)}
              </Text>
            </View>

            <View style={[styles.breakdownRow, styles.breakdownRowLast]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownLabel}>Advance</Text>
                <Text style={styles.breakdownHint}>
                  Given during this month
                </Text>
              </View>
              <Text
                testID="driver-salary-advance"
                style={[styles.breakdownAmt, { color: "#B45309" }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
              >
                −{formatCurrency(advanceThisMonth)}
              </Text>
            </View>

            <View style={styles.breakdownDivider} />

            <View style={styles.breakdownRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.breakdownTotalLabel}>
                  Balance for this month
                </Text>
                <Text style={styles.breakdownHint}>
                  {dailyRate <= 0
                    ? "Set a monthly salary to see this"
                    : monthBalance > 0
                      ? "Still due to the driver this month"
                      : monthBalance < 0
                        ? "Overpaid — adjusts from future earnings"
                        : "All settled for this month"}
                </Text>
              </View>
              <Text
                testID="driver-salary-balance"
                style={[
                  styles.breakdownTotalAmt,
                  {
                    color:
                      monthBalance > 0
                        ? colors.error
                        : monthBalance < 0
                          ? "#B45309"
                          : colors.success,
                  },
                ]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
              >
                {dailyRate <= 0
                  ? "—"
                  : `${monthBalance < 0 ? "−" : ""}${formatCurrency(Math.abs(monthBalance))}`}
              </Text>
            </View>
          </View>

          {/* (Oct 2026) The "Net payable now" green box and the "% of
              earned amount paid" progress bar were REMOVED per client
              request — the signed "Balance for this month" row above
              already tells the admin exactly what is due or overpaid,
              so both were redundant/misleading (the bar clamped at 100%
              even when 800%+ was paid). netPayableNow is still computed
              below and used only to label the Pay button. */}

          <View style={styles.paySalaryRow}>
            <Pressable
              testID="driver-pay-salary-btn"
              onPress={() => {
                // Close the sheet first — otherwise the pushed page opens
                // UNDER the open modal and looks broken.
                setSectionOpen(null);
                router.push(
                  `/add-expense?category=${encodeURIComponent(
                    "Driver Salary",
                  )}&driverId=${id}`,
                );
              }}
              style={({ pressed }) => [
                styles.paySalaryBtn,
                { flex: 1 },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="cash" size={16} color={colors.onBrand} />
              <Text style={styles.paySalaryText}>
                {netPayableNow > 0
                  ? `Pay ${formatCurrency(netPayableNow)}`
                  : "Pay Salary"}
              </Text>
            </Pressable>
            <View style={{ width: spacing.sm }} />
            <Pressable
              testID="driver-give-advance-btn"
              onPress={() => {
                // Close the sheet first — see Pay Salary above.
                setSectionOpen(null);
                router.push(
                  `/add-expense?category=${encodeURIComponent(
                    "Driver Advance",
                  )}&driverId=${id}`,
                );
              }}
              style={({ pressed }) => [
                styles.paySalaryBtn,
                {
                  flex: 1,
                  backgroundColor: "#F59E0B",
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="wallet" size={16} color="#fff" />
              <Text style={styles.paySalaryText}>Give Advance</Text>
            </Pressable>
          </View>

          <View style={styles.slipRow}>
            <Pressable
              testID="driver-slip-share-btn"
              onPress={async () => {
                if (!driver) return;
                const html = buildSalarySlipHTML({
                  driver,
                  monthKey: salaryMonth,
                  attendance,
                  paidThisMonth,
                });
                const summary = buildSalarySlipSummary({
                  driver,
                  monthKey: salaryMonth,
                  attendance,
                  paidThisMonth,
                });
                await shareToWhatsApp({
                  html,
                  summary,
                  phone: driver.phone,
                  filename: `Salary-Slip-${driver.name.replace(/\s+/g, "_")}-${salaryMonth}.pdf`,
                });
              }}
              style={({ pressed }) => [
                styles.slipBtn,
                { backgroundColor: "#25D366" },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="logo-whatsapp" size={16} color="#fff" />
              <Text style={styles.slipBtnText}>Share Slip</Text>
            </Pressable>
            <View style={{ width: spacing.sm }} />
            <Pressable
              testID="driver-slip-pdf-btn"
              onPress={async () => {
                if (!driver) return;
                const html = buildSalarySlipHTML({
                  driver,
                  monthKey: salaryMonth,
                  attendance,
                  paidThisMonth,
                });
                await sharePdf(
                  html,
                  `Salary-Slip-${driver.name.replace(/\s+/g, "_")}-${salaryMonth}.pdf`,
                );
              }}
              style={({ pressed }) => [
                styles.slipBtn,
                {
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="document-text" size={16} color={colors.onSurface} />
              <Text style={[styles.slipBtnText, { color: colors.onSurface }]}>
                Salary PDF
              </Text>
            </Pressable>
          </View>

          {/* Recent history */}
          <View style={styles.historyWrap}>
            <Text style={styles.historyTitle}>Last 6 months</Text>
            {salaryHistory.map((h) => {
              const hasTarget = h.earned > 0;
              const status = hasTarget
                ? h.paid >= h.earned
                  ? "paid"
                  : h.paid > 0
                    ? "partial"
                    : "due"
                : h.paid > 0
                  ? "paid"
                  : "due";
              const dotColor =
                status === "paid"
                  ? colors.success
                  : status === "partial"
                    ? colors.warning || "#f59e0b"
                    : colors.divider;
              return (
                <View
                  key={h.key}
                  style={styles.historyRow}
                  testID={`driver-salary-history-${h.key}`}
                >
                  <View
                    style={[styles.statusDot, { backgroundColor: dotColor }]}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.historyMonth}>{h.label}</Text>
                    {hasTarget ? (
                      <Text style={styles.historySub}>
                        {Number.isInteger(h.presentDays)
                          ? h.presentDays
                          : h.presentDays.toFixed(1)}
                        d payable  earned {formatCurrency(h.earned)}
                      </Text>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.historyAmt,
                      {
                        color:
                          h.paid > 0 ? colors.onSurface : colors.muted,
                      },
                    ]}
                  >
                    {h.paid > 0 ? formatCurrency(h.paid) : "—"}
                  </Text>
                </View>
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
          <Text style={styles.sectionTitle}>Daily Bhatta</Text>
          {/* Due summary cards — ONLY what is still payable to the
              driver right now: pending trip loads, pending expense
              entries, and their automatic total. Paid amounts are
              never mixed in (Oct 2026 client request). */}
          <View style={styles.dueCardsRow}>
            <View style={styles.dueCard} testID="bhatta-due-trips">
              <Text style={styles.dueCardLabel}>PENDING TRIPS</Text>
              <Text style={styles.dueCardBig}>
                {bhattaSummary.tripCount}{" "}
                {bhattaSummary.tripCount === 1 ? "Trip" : "Trips"}
              </Text>
              <Text style={styles.dueCardDue}>
                {formatCurrency(bhattaSummary.tripAmount)} Due
              </Text>
            </View>
            <View style={styles.dueCard} testID="bhatta-due-expenses">
              <Text style={styles.dueCardLabel}>PENDING EXPENSES</Text>
              <Text style={styles.dueCardBig}>
                {formatCurrency(bhattaSummary.expenseAmount)}
              </Text>
              <Text style={styles.dueCardDue}>Due</Text>
            </View>
          </View>
          <View style={styles.dueTotalCard} testID="bhatta-due-total">
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.dueTotalLabel}>TOTAL DUE</Text>
              <Text style={styles.dueTotalSub} numberOfLines={1}>
                Trips {formatCurrency(bhattaSummary.tripAmount)} + Expenses{" "}
                {formatCurrency(bhattaSummary.expenseAmount)}
              </Text>
            </View>
            <Text
              style={styles.dueTotalAmt}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {formatCurrency(bhattaSummary.totalDue)} Due
            </Text>
          </View>
          <Text style={styles.sectionSub}>
            Selected day ({formatDate(bhattaDate + "T00:00:00")}): Total{" "}
            {formatCurrency(bhattaDayStats.total)}  Pending{" "}
            {formatCurrency(bhattaDayStats.pending)}  Paid{" "}
            {formatCurrency(bhattaDayStats.paid)}
            {bhattaDayStats.count > 0 ? `  Loads ${bhattaDayStats.count}` : ""}
          </Text>

          {/* Entry row — amount + date + save. Amount is prefilled from
              the last entry so daily logging is one tap. */}
          <View style={styles.bhattaEntryRow}>
            <View style={{ flex: 1 }}>
              <Field
                testID="driver-bhatta-amount"
                label="Amount (₹)"
                placeholder="Enter Amount"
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
                    setBhattaDate(
                      `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`,
                    );
                  }
                }}
              />
            </View>
          </View>
          <Field
            testID="driver-bhatta-note"
            label="Note"
            placeholder="Note write"
            value={bhattaNote}
            onChangeText={setBhattaNote}
          />
          <Pressable
            testID="driver-bhatta-save"
            onPress={onAddBhatta}
            disabled={bhattaBusy}
            style={({ pressed }) => [
              styles.bhattaSaveBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="add-circle" size={16} color="#FFFFFF" />
            <Text style={styles.bhattaSaveText}>
              {"Save Expenses"}
            </Text>
          </Pressable>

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
                    Total amount {formatCurrency(day.total)}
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
                        {formatCurrency(b.amount)}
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
              PAID / CLEARED BHATTA ({paidBhattas.length})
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
                    Total amount {formatCurrency(day.total)}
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
                      {formatCurrency(b.amount)}
                    </Text>
                    {b.note ? (
                      <Text style={styles.bhattaNote} numberOfLines={1}>
                        {b.note}
                      </Text>
                    ) : null}
                    <Text style={styles.bhattaPaidAt}>
                      Paid{" "}
                      {b.paidAt
                        ? `${formatDate(b.paidAt)} ${new Date(b.paidAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}`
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

          {bhattas.length === 0 ? (
            <Text style={styles.bhattaEmpty}>
              No bhatta entries yet. Add an allowance above or from Add Trip —
              every load is saved as its own record.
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
              ? `${formatDate(delBhatta.date + "T00:00:00")}  ${formatCurrency(delBhatta.amount)} will be removed.`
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

        {/* Trips list — inside the Trip Details bottom sheet. */}
        <SectionSheet
          visible={sectionOpen === "trips"}
          title="Trip Details"
          onClose={() => setSectionOpen(null)}
        >
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Trips ({trips.length})</Text>
            </View>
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
                    // Close the sheet first so the customer page doesn't
                    // open under the modal.
                    setSectionOpen(null);
                    router.push(`/customer/${t.customerId}`);
                  }}
                  style={({ pressed }) => [
                    styles.tripCard,
                    pressed && { opacity: 0.9 },
                  ]}
                >
                  <View style={styles.tripTop}>
                    <Text style={styles.tripCust}>{custName(t.customerId)}</Text>
                    <Text style={styles.tripAmt}>{formatCurrency(t.amount)}</Text>
                  </View>
                  <Text style={styles.tripMeta}>
                    {formatDate(t.date)}  {matName(t.materialId)}
                    {vehNum(t.vehicleId) ? `  ${vehNum(t.vehicleId)}` : ""}
                  </Text>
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
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Expenses ({expenses.length})
              </Text>
            </View>
            {stats.tripPurchases > 0 ? (
              <Text
                style={[styles.secSub, { marginBottom: spacing.sm }]}
                testID="driver-expenses-breakdown"
              >
                Trip purchases {formatCurrency(stats.tripPurchases)}  Other
                expenses {formatCurrency(stats.directExpenses)}  Total{" "}
                {formatCurrency(stats.expenses)}
              </Text>
            ) : null}
            {expenses.length === 0 ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyText}>
                  No expenses logged for this driver.
                </Text>
              </View>
            ) : (
              expenses.map((e) => (
                <View key={e.id} style={styles.tripCard}>
                  <View style={styles.tripTop}>
                    <Text style={styles.tripCust}>{e.category || "Expense"}</Text>
                    <Text style={[styles.tripAmt, { color: colors.error }]}>
                      {formatCurrency(e.amount)}
                    </Text>
                  </View>
                  <Text style={styles.tripMeta}>
                    {formatDate(e.date)}
                    {e.note ? `  ${e.note}` : ""}
                  </Text>
                </View>
              ))
            )}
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
              secureTextEntry
              mono
              error={pinErr || undefined}
            />
            <Button
              testID="driver-pin-save"
              label={"Save PIN"}
              onPress={onSavePin}
              disabled={pinBusy}
              fullWidth
            />
          </Pressable>
        </Pressable>
      </Modal>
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
  tint,
  testID,
}: {
  label: string;
  value: string;
  tint: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text testID={testID} style={[styles.statValue, { color: tint }]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  secCard: {
    marginHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  secRow: {
    // Same card style as the Manage page rows (design reference).
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  secIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.brandSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  secLabel: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
  },
  secSub: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
    marginTop: 2,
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
    fontSize: 16,
    fontWeight: "900",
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
  tripCountBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
    borderWidth: 1,
  },
  tripCountValue: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "800",
    color: colors.brand,
    lineHeight: 22,
  },
  tripCountLabel: {
    fontSize: 9,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },
  card: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 26, fontWeight: "900" },
  name: { fontSize: 17, fontWeight: "900", color: colors.onSurface, letterSpacing: -0.2 },
  nameRowWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  disabledPill: {
    backgroundColor: colors.errorBg,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  disabledPillText: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.error,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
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
  phonePlain: {
    marginTop: 2,
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
  },
  phoneMuted: { fontSize: 12, color: colors.muted, marginTop: 2 },
  statsGrid: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  vDiv: { width: 1, height: 40, backgroundColor: colors.divider, marginHorizontal: 4 },
  statLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  statValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 4,
    textAlign: "center",
  },
  // ── Daily Bhatta ──────────────────────────────────────────────────
  bhattaEntryRow: {
    flexDirection: "row",
    marginTop: spacing.sm,
  },
  bhattaSaveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    paddingVertical: 12,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  bhattaSaveText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  bhattaGroup: {
    fontSize: 11,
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
    fontSize: 11,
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
    fontSize: 11,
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
    fontSize: 10,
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
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  bhattaPaidAt: {
    fontSize: 11,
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
    fontSize: 10,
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
    fontSize: 10,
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
  profitPill: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  profitLabel: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  profitValue: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "900",
  },
  sectionHeader: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  sectionSub: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    marginTop: 2,
  },
  // ---- Due summary cards (Oct 2026) — pending trips / pending
  // expenses / total due. Amber = pending, red = total due. ----
  dueCardsRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  dueCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#FDE68A",
    backgroundColor: "#FFFBEB",
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 2,
  },
  dueCardLabel: {
    fontSize: 10,
    fontWeight: "900",
    color: "#92400E",
    letterSpacing: 0.5,
  },
  dueCardBig: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    marginTop: 2,
  },
  dueCardDue: {
    fontSize: 11,
    fontWeight: "800",
    color: "#B45309",
  },
  dueTotalCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: "#FECACA",
    backgroundColor: "#FEF2F2",
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  dueTotalLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.error,
    letterSpacing: 0.5,
  },
  dueTotalSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 2,
  },
  dueTotalAmt: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "900",
    color: colors.error,
    maxWidth: 180,
    textAlign: "right",
  },
  tripCard: {
    // Plain row inside the white bottom sheet — divider instead of card.
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  tripTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tripCust: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  tripAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.error,
  },
  tripMeta: { marginTop: 4, fontSize: 12, color: colors.muted },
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
  salaryTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  salarySubtitle: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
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
  breakdownHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  breakdownTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.3,
  },
  breakdownSub: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
  },
  breakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    gap: spacing.sm,
  },
  breakdownRowLast: {
    paddingBottom: 2,
  },
  breakdownLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
  },
  breakdownHint: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginTop: 2,
  },
  breakdownAmt: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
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
    maxWidth: 170,
    textAlign: "right",
  },
  paySalaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brand,
    paddingVertical: 12,
    borderRadius: radius.pill,
  },
  paySalaryRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
  paySalaryText: {
    color: colors.onBrand,
    fontWeight: "900",
    fontSize: 14,
    letterSpacing: 0.2,
  },
  slipRow: {
    flexDirection: "row",
    marginTop: spacing.sm,
  },
  slipBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  slipBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 12.5,
    letterSpacing: 0.2,
  },
  historyWrap: {
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  historyTitle: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  historyRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 10,
  },
  historyMonth: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  historySub: {
    fontSize: 10,
    fontWeight: "700",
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
    fontSize: 10,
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
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
});
