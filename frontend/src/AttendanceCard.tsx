import { useMemo, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";
import { setAttendance } from "./store";
import type { Attendance, AttendanceStatus } from "./types";

type Props = {
  driverId: string;
  attendance: Attendance[];
  onChange?: () => void | Promise<void>;
  /** Plain mode — no card chrome (used inside bottom sheets). */
  plain?: boolean;
  /** Read-only calendar (driver dashboard). Taps do nothing, "Mark
   *  today" button is hidden, but month navigation + legend stay. */
  readOnly?: boolean;
};

export function AttendanceCard({ driverId, attendance, onChange, plain, readOnly }: Props) {
  const now = new Date();
  const [attMonth, setAttMonth] = useState(
    () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`,
  );
  // Inline reason note — explains WHY a date tap did nothing (e.g.
  // future dates can't be marked). Cleared on any successful mark.
  const [notice, setNotice] = useState<string | null>(null);

  /** Local-timezone YYYY-MM-DD for "today". NEVER use
   *  `toISOString().slice(0,10)` here — that's UTC, so for IST users
   *  after ~6:30 PM the calendar flips to tomorrow early and greys out
   *  the entire visible month. */
  const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  // Build last 6 months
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

  const attByDate = useMemo(() => {
    const map = new Map<string, AttendanceStatus>();
    for (const a of attendance) map.set(a.date, a.status);
    return map;
  }, [attendance]);

  const calendar = useMemo(() => {
    const [yStr, mStr] = attMonth.split("-");
    const y = Number(yStr);
    const mm = Number(mStr) - 1;
    const first = new Date(y, mm, 1);
    const daysInMonth = new Date(y, mm + 1, 0).getDate();
    const startPad = first.getDay();
    const cells: (null | {
      date: string;
      day: number;
      status?: AttendanceStatus;
      isToday: boolean;
      isFuture: boolean;
    })[] = [];
    for (let i = 0; i < startPad; i++) cells.push(null);
    const today = todayIso();
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${y}-${String(mm + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({
        date: iso,
        day: d,
        status: attByDate.get(iso),
        isToday: iso === today,
        isFuture: iso > today,
      });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [attMonth, attByDate]);

  const attStats = useMemo(() => {
    let present = 0;
    let half = 0;
    let absent = 0;
    for (const a of attendance) {
      if (!a.date.startsWith(attMonth)) continue;
      if (a.status === "present") present++;
      else if (a.status === "half") half++;
      else if (a.status === "absent") absent++;
    }
    // Half days earn 50% of the per-day rate — payable days count them
    // at half weight.
    const payableDays = present + half * 0.5;
    return { present, half, absent, payableDays };
  }, [attendance, attMonth]);

  const cycle = async (date: string) => {
    const cur = attByDate.get(date);
    // Cycle: unmarked → Present → Half Day → Absent → clear
    let next: AttendanceStatus | null;
    if (!cur) next = "present";
    else if (cur === "present") next = "half";
    else if (cur === "half") next = "absent";
    else next = null;
    await setAttendance(driverId, date, next);
    setNotice(null);
    if (onChange) await onChange();
  };

  const markToday = async () => {
    await setAttendance(driverId, todayIso(), "present");
    setNotice(null);
    if (onChange) await onChange();
  };

  /** Tapping a greyed (future) date does nothing — without feedback
   *  that feels like a bug. Explain the reason inline instead. */
  const explainFuture = (date: string) => {
    const d = new Date(`${date}T00:00:00`);
    const label = d.toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
    });
    setNotice(
      `${label} is in the future — you can only mark today or a past date.`,
    );
  };

  return (
    <View style={[styles.attCard, plain && styles.attCardPlain]}>
      {/* The sheet title ("Attendance Details") is the only heading —
          here just the how-to hint + Mark Today. */}
      <View style={styles.salaryHeader}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.salarySubtitle}>
            {readOnly ? "Your monthly attendance" : "Tap a date: Present → Half → Absent"}
          </Text>
        </View>
        {readOnly ? null : (
          <Pressable
            testID="driver-mark-today-btn"
            onPress={markToday}
            style={styles.markTodayBtn}
            hitSlop={6}
          >
            <Ionicons name="checkmark" size={14} color={colors.onBrand} />
            <Text style={styles.markTodayText}>Mark Today</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.monthScroll}
        contentContainerStyle={styles.monthChipsRow}
      >
        {monthOptions.map((m) => {
          const active = m.key === attMonth;
          return (
            <Pressable
              key={m.key}
              testID={`driver-att-month-${m.key}`}
              onPress={() => {
                setAttMonth(m.key);
                setNotice(null);
              }}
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

      <View style={styles.attStatsRow}>
        <Stat
          label="PRESENT"
          value={String(attStats.present)}
          color={colors.success}
          testID="driver-att-present"
        />
        <Stat
          label="HALF"
          value={String(attStats.half)}
          color="#B45309"
          testID="driver-att-half"
        />
        <Stat
          label="ABSENT"
          value={String(attStats.absent)}
          color={colors.error}
          testID="driver-att-absent"
        />
        <Stat
          label="DAYS"
          value={
            attStats.payableDays % 1 === 0
              ? attStats.payableDays.toString()
              : attStats.payableDays.toFixed(1)
          }
          color={colors.brandPrimary}
          testID="driver-att-days"
        />
      </View>

      <View style={styles.calWeekdays}>
        {["S", "M", "T", "W", "T", "F", "S"].map((w, i) => (
          <Text key={i} style={styles.calWeekday}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.calGrid}>
        {calendar.map((cell, idx) => {
          if (!cell) {
            return <View key={`e-${idx}`} style={styles.calCell} />;
          }
          const bg =
            cell.status === "present"
              ? colors.success
              : cell.status === "half"
                ? "#F59E0B"
                : cell.status === "absent"
                  ? colors.error
                  : "transparent";
          const fg = cell.status
            ? colors.onBrand
            : cell.isFuture
              ? colors.muted
              : colors.onSurface;
          return (
            <Pressable
              key={cell.date}
              testID={`driver-att-day-${cell.date}`}
              onPress={() => {
                if (readOnly) return;
                if (cell.isFuture) return explainFuture(cell.date);
                return cycle(cell.date);
              }}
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

      {/* Reason note — appears when a greyed (future) date is tapped so
          the user knows WHY nothing happened. */}
      {notice ? (
        <View style={styles.noticeWrap} testID="att-notice">
          <Ionicons
            name="information-circle-outline"
            size={14}
            color="#B45309"
          />
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      <View style={styles.attLegend}>
        <Legend color={colors.success} label="Present" />
        <Legend color="#F59E0B" label="Half Day (½ pay)" />
        <Legend color={colors.error} label="Absent" />
      </View>
    </View>
  );
}

function Stat({
  label,
  value,
  color,
  testID,
}: {
  label: string;
  value: string;
  color: string;
  testID?: string;
}) {
  return (
    <View style={styles.attStatCell}>
      <Text style={styles.attStatLabel}>{label}</Text>
      <Text testID={testID} style={[styles.attStatValue, { color }]}>
        {value}
      </Text>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  attCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    borderRadius: radius.lg,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  attCardPlain: {
    backgroundColor: "transparent",
    marginHorizontal: 0,
    marginBottom: 0,
    borderRadius: 0,
    borderWidth: 0,
    padding: 0,
  },
  salaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  salarySubtitle: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: "600",
  },
  markTodayBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 14,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.brand,
  },
  markTodayText: {
    color: colors.onBrand,
    fontWeight: "800",
    fontSize: 12,
  },
  monthChipsRow: {
    gap: spacing.sm,
    paddingRight: spacing.xs,
  },
  monthScroll: { flexGrow: 0, marginBottom: spacing.lg },
  monthChip: {
    minWidth: 84,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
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
  attStatsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  attStatCell: {
    // Soft grey cell inside the bordered container card.
    flex: 1,
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
    justifyContent: "center",
  },
  attStatLabel: {
    fontSize: 10,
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
  noticeWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    marginTop: spacing.sm,
  },
  noticeText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    color: "#B45309",
    lineHeight: 15,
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
