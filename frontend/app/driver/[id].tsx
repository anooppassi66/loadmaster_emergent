import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  deleteDriver,
  formatCurrency,
  formatDate,
  listAttendance,
  listCustomers,
  listDrivers,
  listExpenses,
  listMaterials,
  listTrips,
  listVehicles,
} from "../../src/store";
import type {
  Attendance,
  Customer,
  Driver,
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
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import {
  buildSalarySlipHTML,
  buildSalarySlipSummary,
  sharePdf,
  shareToWhatsApp,
} from "../../src/pdf";

export default function DriverDetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const [driver, setDriver] = useState<Driver | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [attendance, setAttendanceList] = useState<Attendance[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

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
    ] = await Promise.all([
      listDrivers(),
      listTrips(),
      listExpenses(),
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listAttendance(),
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
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const stats = useMemo(() => {
    const revenue = trips.reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const exp = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
    return { revenue, expenses: exp, profit: revenue - exp, tripCount: trips.length };
  }, [trips, expenses]);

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

  const now = new Date();
  const [salaryMonth, setSalaryMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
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
  // (i.e. outstanding advance that hasn't been worked off yet).
  const netOwedToDriver = lifetimeEarned - lifetimePaid;
  const outstandingAdvance = Math.max(0, -netOwedToDriver);
  const netPayableNow = Math.max(0, netOwedToDriver);

  // Kept for the "% paid" progress bar within the current month
  const salaryBalance = Math.max(
    earnedThisMonth - paidThisMonth - advanceThisMonth,
    0,
  );
  const salaryPercent =
    earnedThisMonth > 0
      ? Math.min(
          100,
          Math.round(
            ((paidThisMonth + advanceThisMonth) / earnedThisMonth) * 100,
          ),
        )
      : 0;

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
    router.back();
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
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={[styles.avatar, { backgroundColor: avatar.bg }]}>
              <Text style={[styles.avatarText, { color: avatar.fg }]}>
                {(driver?.name || "?").charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{driver?.name || "Driver"}</Text>
              {driver?.phone ? (
                <Pressable
                  testID="driver-call-btn"
                  onPress={() => Linking.openURL(`tel:${driver.phone}`)}
                  hitSlop={6}
                  style={styles.callChip}
                >
                  <Ionicons name="call" size={14} color={colors.brandPrimary} />
                  <Text style={styles.callChipText}>{driver.phone}</Text>
                </Pressable>
              ) : (
                <Text style={styles.phoneMuted}>No phone on file</Text>
              )}
            </View>
          </View>

          {!isSupervisor ? (
            <>
              <View style={styles.statsGrid}>
                <StatCell
                  label="Trips"
                  value={String(stats.tripCount)}
                  tint={colors.brand}
                  testID="driver-trip-count"
                />
                <View style={styles.vDiv} />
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

        {/* Monthly Salary Card */}
        <View style={styles.salaryCard}>
          <View style={styles.salaryHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.salaryTitle}>
                {driverType === "rent" ? "Rent Earnings" : "Monthly Salary"}
                {driver?.dutyType === "24h"
                  ? "  ·  🕛 24h"
                  : driver?.dutyType === "night"
                    ? "  ·  🌙 Night"
                    : driver?.dutyType === "day"
                      ? "  ·  ☀️ Day"
                      : ""}
              </Text>
              <Text style={styles.salarySubtitle}>
                {driverType === "salaried"
                  ? salaryMonthly > 0
                    ? `₹${salaryMonthly.toLocaleString("en-IN")}/mo · ₹${Math.round(dailyRate).toLocaleString("en-IN")} per Present day${driver?.dutyType === "24h" ? " (24h: ÷ 15)" : ` (÷ ${daysInMonth})`}`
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

          {/* Earned (auto from attendance) / Paid / Advance / Balance —
              2×2 grid so long amounts (₹52,000.00) never overlap on
              narrow phones. Dividers dropped in favour of card spacing. */}
          <View style={styles.salaryRow}>
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>EARNED</Text>
              <Text
                testID="driver-salary-earned"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[styles.salaryCellValue, { color: colors.brandPrimary }]}
              >
                {dailyRate > 0 ? formatCurrency(earnedThisMonth) : "—"}
              </Text>
              <Text style={styles.salaryCellSub}>
                {Number.isInteger(presentDaysThisMonth)
                  ? presentDaysThisMonth
                  : presentDaysThisMonth.toFixed(1)}{" "}
                payable day
                {presentDaysThisMonth === 1 ? "" : "s"}
              </Text>
            </View>
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>PAID</Text>
              <Text
                testID="driver-salary-paid"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[styles.salaryCellValue, { color: colors.success }]}
              >
                {formatCurrency(paidThisMonth)}
              </Text>
            </View>
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>ADVANCE</Text>
              <Text
                testID="driver-salary-advance"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  styles.salaryCellValue,
                  { color: "#B45309" },
                ]}
              >
                {formatCurrency(advanceThisMonth)}
              </Text>
            </View>
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>BALANCE</Text>
              <Text
                testID="driver-salary-balance"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  styles.salaryCellValue,
                  {
                    color:
                      salaryBalance > 0 ? colors.error : colors.success,
                  },
                ]}
              >
                {dailyRate > 0 ? formatCurrency(salaryBalance) : "—"}
              </Text>
            </View>
          </View>

          {/* Lifetime carry-over — auto-adjusts advances against future earnings */}
          {outstandingAdvance > 0 ? (
            <View style={styles.carryPill} testID="driver-advance-carry">
              <Ionicons name="wallet-outline" size={14} color="#B45309" />
              <Text style={styles.carryText}>
                Outstanding advance to recover:{" "}
                <Text style={styles.carryAmt}>
                  {formatCurrency(outstandingAdvance)}
                </Text>
                {"  "}(auto-adjusts from next earnings)
              </Text>
            </View>
          ) : netPayableNow > 0 ? (
            <View
              style={[styles.carryPill, { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0" }]}
              testID="driver-net-payable"
            >
              <Ionicons name="cash-outline" size={14} color="#16A34A" />
              <Text style={[styles.carryText, { color: "#166534" }]}>
                Net payable now (after all past advances):{" "}
                <Text style={[styles.carryAmt, { color: "#16A34A" }]}>
                  {formatCurrency(netPayableNow)}
                </Text>
              </Text>
            </View>
          ) : null}

          {/* Progress bar */}
          {dailyRate > 0 && earnedThisMonth > 0 ? (
            <View style={styles.progressWrap}>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    {
                      width: `${salaryPercent}%`,
                      backgroundColor:
                        salaryPercent >= 100
                          ? colors.success
                          : colors.brandPrimary,
                    },
                  ]}
                />
              </View>
              <Text style={styles.progressText}>
                {salaryPercent}% of earned amount paid
              </Text>
            </View>
          ) : null}

          <View style={styles.paySalaryRow}>
            <Pressable
              testID="driver-pay-salary-btn"
              onPress={() =>
                router.push(
                  `/add-expense?category=${encodeURIComponent(
                    "Driver Salary",
                  )}&driverId=${id}`,
                )
              }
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
              onPress={() =>
                router.push(
                  `/add-expense?category=${encodeURIComponent(
                    "Driver Advance",
                  )}&driverId=${id}`,
                )
              }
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
                        d payable · earned {formatCurrency(h.earned)}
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

        {/* Attendance Card */}
        {id ? (
          <AttendanceCard
            driverId={id}
            attendance={attendance}
            onChange={load}
          />
        ) : null}

        {/* Trips list — hidden for supervisors (performance data) */}
        {!isSupervisor ? (
          <>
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
                  onPress={() => router.push(`/customer/${t.customerId}`)}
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
                    {formatDate(t.date)} · {matName(t.materialId)}
                    {vehNum(t.vehicleId) ? ` · ${vehNum(t.vehicleId)}` : ""}
                  </Text>
                </Pressable>
              ))
            )}

            {/* Expenses list — hidden for supervisors */}
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Expenses ({expenses.length})
              </Text>
            </View>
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
                    {e.note ? ` · ${e.note}` : ""}
                  </Text>
                </View>
              ))
            )}
          </>
        ) : null}
      </ScrollView>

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
      <ActionSheet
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
    </View>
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
  card: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.lg,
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
  name: { fontSize: 22, fontWeight: "900", color: colors.onSurface, letterSpacing: -0.3 },
  callChip: {
    marginTop: 6,
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  callChipText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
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
  tripCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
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
    marginHorizontal: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
  },
  emptyText: { color: colors.muted, fontSize: 13, textAlign: "center" },
  // Salary Card
  salaryCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    borderRadius: radius.lg,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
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
  salaryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.xs,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  salaryCell: {
    // 2×2 grid — each cell takes half the row minus the gap so four
    // amounts never collide, no matter how long the ₹ value gets.
    width: "48.8%",
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    paddingVertical: spacing.sm,
  },
  salaryCellLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
  },
  salaryCellValue: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "900",
    marginTop: 4,
  },
  salaryCellSub: {
    fontSize: 9,
    fontWeight: "700",
    color: colors.muted,
    marginTop: 2,
    textAlign: "center",
  },
  progressWrap: {
    marginBottom: spacing.md,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 4,
  },
  progressText: {
    marginTop: 6,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
    textAlign: "center",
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
  carryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: spacing.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  carryText: {
    flex: 1,
    color: "#92400E",
    fontSize: 11.5,
    fontWeight: "700",
  },
  carryAmt: {
    fontFamily: monoFont,
    fontWeight: "900",
    color: "#B45309",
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
