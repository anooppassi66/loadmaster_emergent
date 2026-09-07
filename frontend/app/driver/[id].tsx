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
  setAttendance,
} from "../../src/store";
import type {
  Attendance,
  AttendanceStatus,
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

export default function DriverDetailsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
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

  const now = new Date();
  const [salaryMonth, setSalaryMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
  );

  const salaryMonthly = driver?.monthlySalary || 0;

  const paidThisMonth = useMemo(() => {
    return salaryExpenses
      .filter((e) => (e.date || "").startsWith(salaryMonth))
      .reduce((s, e) => s + (Number(e.amount) || 0), 0);
  }, [salaryExpenses, salaryMonth]);

  const salaryBalance = Math.max(salaryMonthly - paidThisMonth, 0);
  const salaryPercent =
    salaryMonthly > 0
      ? Math.min(100, Math.round((paidThisMonth / salaryMonthly) * 100))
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
      return { ...m, paid };
    });
  }, [monthOptions, salaryExpenses]);

  // ------------------ Attendance ------------------
  const [attMonth, setAttMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
  );

  const attByDate = useMemo(() => {
    const map = new Map<string, AttendanceStatus>();
    for (const a of attendance) map.set(a.date, a.status);
    return map;
  }, [attendance]);

  // Build calendar grid (with padding for the first day-of-week)
  const calendar = useMemo(() => {
    const [yStr, mStr] = attMonth.split("-");
    const y = Number(yStr);
    const mm = Number(mStr) - 1;
    const first = new Date(y, mm, 1);
    const daysInMonth = new Date(y, mm + 1, 0).getDate();
    const startPad = first.getDay(); // 0=Sun
    const cells: (null | {
      date: string;
      day: number;
      status?: AttendanceStatus;
      isToday: boolean;
      isFuture: boolean;
    })[] = [];
    for (let i = 0; i < startPad; i++) cells.push(null);
    const todayIso = new Date().toISOString().slice(0, 10);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(mm + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({
        date: iso,
        day: d,
        status: attByDate.get(iso),
        isToday: iso === todayIso,
        isFuture: iso > todayIso,
      });
    }
    // Pad end to fill last row (multiple of 7)
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [attMonth, attByDate]);

  const attStats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let half = 0;
    for (const a of attendance) {
      if (!a.date.startsWith(attMonth)) continue;
      if (a.status === "present") present++;
      else if (a.status === "absent") absent++;
      else if (a.status === "half") half++;
    }
    // Payable = P + 0.5*Half
    const payableDays = present + half * 0.5;
    return { present, absent, half, payableDays };
  }, [attendance, attMonth]);

  const cycleAttendance = async (date: string) => {
    if (!id) return;
    const cur = attByDate.get(date);
    let next: AttendanceStatus | null;
    if (!cur) next = "present";
    else if (cur === "present") next = "half";
    else if (cur === "half") next = "absent";
    else next = null;
    await setAttendance(id, date, next);
    await load();
  };

  const markToday = async () => {
    if (!id) return;
    const todayIso = new Date().toISOString().slice(0, 10);
    await setAttendance(id, todayIso, "present");
    await load();
  };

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
        </View>

        {/* Monthly Salary Card */}
        <View style={styles.salaryCard}>
          <View style={styles.salaryHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.salaryTitle}>Monthly Salary</Text>
              <Text style={styles.salarySubtitle}>
                {salaryMonthly > 0
                  ? `₹${salaryMonthly.toLocaleString("en-IN")} per month`
                  : "No monthly salary set"}
              </Text>
            </View>
            {salaryMonthly === 0 ? (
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

          {/* Paid / Balance breakdown */}
          <View style={styles.salaryRow}>
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>PAID</Text>
              <Text
                testID="driver-salary-paid"
                style={[styles.salaryCellValue, { color: colors.success }]}
              >
                {formatCurrency(paidThisMonth)}
              </Text>
            </View>
            <View style={styles.vDivSalary} />
            <View style={styles.salaryCell}>
              <Text style={styles.salaryCellLabel}>BALANCE</Text>
              <Text
                testID="driver-salary-balance"
                style={[
                  styles.salaryCellValue,
                  {
                    color:
                      salaryBalance > 0 ? colors.error : colors.success,
                  },
                ]}
              >
                {salaryMonthly > 0 ? formatCurrency(salaryBalance) : "—"}
              </Text>
            </View>
          </View>

          {/* Progress bar */}
          {salaryMonthly > 0 ? (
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
                {salaryPercent}% of monthly salary paid
              </Text>
            </View>
          ) : null}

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
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="cash" size={16} color={colors.onBrand} />
            <Text style={styles.paySalaryText}>
              {salaryMonthly > 0 && salaryBalance > 0
                ? `Pay ${formatCurrency(salaryBalance)}`
                : "Pay Salary"}
            </Text>
          </Pressable>

          {/* Recent history */}
          <View style={styles.historyWrap}>
            <Text style={styles.historyTitle}>Last 6 months</Text>
            {salaryHistory.map((h) => {
              const isTarget = salaryMonthly > 0;
              const status = isTarget
                ? h.paid >= salaryMonthly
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
                  <Text style={styles.historyMonth}>{h.label}</Text>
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
        <View style={styles.attCard}>
          <View style={styles.salaryHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.salaryTitle}>Attendance</Text>
              <Text style={styles.salarySubtitle}>
                Tap a date to cycle Present → Half → Absent
              </Text>
            </View>
            <Pressable
              testID="driver-mark-today-btn"
              onPress={markToday}
              style={styles.markTodayBtn}
              hitSlop={6}
            >
              <Ionicons name="checkmark" size={14} color={colors.onBrand} />
              <Text style={styles.markTodayText}>Mark Today</Text>
            </Pressable>
          </View>

          {/* Month chip strip (reuses same styles as salary card) */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.monthChipsRow}
          >
            {monthOptions.map((m) => {
              const active = m.key === attMonth;
              return (
                <Pressable
                  key={m.key}
                  testID={`driver-att-month-${m.key}`}
                  onPress={() => setAttMonth(m.key)}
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

          {/* Stats row */}
          <View style={styles.attStatsRow}>
            <View style={styles.attStatCell}>
              <Text style={styles.attStatLabel}>PRESENT</Text>
              <Text
                testID="driver-att-present"
                style={[styles.attStatValue, { color: colors.success }]}
              >
                {attStats.present}
              </Text>
            </View>
            <View style={styles.vDivSalary} />
            <View style={styles.attStatCell}>
              <Text style={styles.attStatLabel}>HALF</Text>
              <Text
                testID="driver-att-half"
                style={[
                  styles.attStatValue,
                  { color: colors.warning || "#f59e0b" },
                ]}
              >
                {attStats.half}
              </Text>
            </View>
            <View style={styles.vDivSalary} />
            <View style={styles.attStatCell}>
              <Text style={styles.attStatLabel}>ABSENT</Text>
              <Text
                testID="driver-att-absent"
                style={[styles.attStatValue, { color: colors.error }]}
              >
                {attStats.absent}
              </Text>
            </View>
            <View style={styles.vDivSalary} />
            <View style={styles.attStatCell}>
              <Text style={styles.attStatLabel}>DAYS</Text>
              <Text
                testID="driver-att-days"
                style={[styles.attStatValue, { color: colors.brandPrimary }]}
              >
                {attStats.payableDays.toString()}
              </Text>
            </View>
          </View>

          {/* Weekday labels */}
          <View style={styles.calWeekdays}>
            {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => (
              <Text key={i} style={styles.calWeekday}>
                {w}
              </Text>
            ))}
          </View>

          {/* Calendar grid */}
          <View style={styles.calGrid}>
            {calendar.map((cell, idx) => {
              if (!cell) {
                return <View key={`e-${idx}`} style={styles.calCell} />;
              }
              const bg =
                cell.status === "present"
                  ? colors.success
                  : cell.status === "half"
                    ? colors.warning || "#f59e0b"
                    : cell.status === "absent"
                      ? colors.error
                      : "transparent";
              const fg =
                cell.status
                  ? colors.onBrand
                  : cell.isFuture
                    ? colors.muted
                    : colors.onSurface;
              return (
                <Pressable
                  key={cell.date}
                  testID={`driver-att-day-${cell.date}`}
                  onPress={() => !cell.isFuture && cycleAttendance(cell.date)}
                  disabled={cell.isFuture}
                  style={styles.calCell}
                >
                  <View
                    style={[
                      styles.calDay,
                      { backgroundColor: bg },
                      cell.isToday &&
                        !cell.status && {
                          borderWidth: 1.5,
                          borderColor: colors.brandPrimary,
                        },
                    ]}
                  >
                    <Text
                      style={[
                        styles.calDayText,
                        { color: fg },
                        cell.isFuture && { opacity: 0.4 },
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          {/* Legend */}
          <View style={styles.attLegend}>
            <View style={styles.legendItem}>
              <View
                style={[styles.legendDot, { backgroundColor: colors.success }]}
              />
              <Text style={styles.legendText}>Present</Text>
            </View>
            <View style={styles.legendItem}>
              <View
                style={[
                  styles.legendDot,
                  { backgroundColor: colors.warning || "#f59e0b" },
                ]}
              />
              <Text style={styles.legendText}>Half day</Text>
            </View>
            <View style={styles.legendItem}>
              <View
                style={[styles.legendDot, { backgroundColor: colors.error }]}
              />
              <Text style={styles.legendText}>Absent</Text>
            </View>
          </View>
        </View>

        {/* Trips list */}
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

        {/* Expenses list */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Expenses ({expenses.length})</Text>
        </View>
        {expenses.length === 0 ? (
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>No expenses logged for this driver.</Text>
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
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
  },
  salaryCell: {
    flex: 1,
    alignItems: "center",
  },
  vDivSalary: {
    width: 1,
    height: 32,
    backgroundColor: colors.divider,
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
  paySalaryText: {
    color: colors.onBrand,
    fontWeight: "900",
    fontSize: 14,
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
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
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
