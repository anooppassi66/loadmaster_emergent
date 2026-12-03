import { useMemo, useState } from "react";
import { fmtDate } from "./dateFormat";
import {
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "./AppText";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";
import { formatCurrency, setAttendance } from "./store";
import { MonthChips } from "./MonthChips";
import { ActionSheet } from "./ActionSheet";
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
  /** Controlled month (YYYY-MM) — shared with the other driver sections. */
  month?: string;
  onMonthChange?: (key: string) => void;
  /** Per-day pay — shows "N days × rate = earned" under the stats. */
  dailyRate?: number;
};

/** Local-timezone YYYY-MM-DD for "today". NEVER use
 *  `toISOString().slice(0,10)` here — that's UTC, so for IST users
 *  after ~6:30 PM the calendar flips to tomorrow early and greys out
 *  the entire visible month. */
function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}


export function AttendanceCard({
  driverId,
  attendance,
  onChange,
  plain,
  readOnly,
  month,
  onMonthChange,
  dailyRate = 0,
}: Props) {
  const [ownMonth, setOwnMonth] = useState(() => todayIso().slice(0, 7));
  const attMonth = month ?? ownMonth;
  const setAttMonth = onMonthChange ?? setOwnMonth;
  // Inline reason note — explains WHY a date tap did nothing (e.g.
  // future dates can't be marked). Cleared on any successful mark.
  const [notice, setNotice] = useState<string | null>(null);
  // Tapped date → small Present / Half day / Absent / Clear picker.
  const [pick, setPick] = useState<string | null>(null);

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
    // Past/today dates with no mark — shown so "Absent 0" never misleads.
    const today = todayIso();
    const [y, m] = attMonth.split("-").map(Number);
    const dim = new Date(y, m, 0).getDate();
    let elapsed = 0;
    for (let d = 1; d <= dim; d++) {
      const iso = `${attMonth}-${String(d).padStart(2, "0")}`;
      if (iso <= today) elapsed++;
    }
    const notMarked = Math.max(0, elapsed - present - half - absent);
    return { present, half, absent, payableDays, notMarked };
  }, [attendance, attMonth]);

  const mark = async (date: string, next: AttendanceStatus | null) => {
    try {
      await setAttendance(driverId, date, next);
      setNotice(null);
      if (onChange) await onChange();
    } catch (e: any) {
      setNotice(e?.message || "Could not save attendance. Please try again.");
    }
  };

  /** Tapping a greyed (future) date does nothing — without feedback
   *  that feels like a bug. Explain the reason inline instead. */
  const explainFuture = (date: string) => {
    const d = new Date(`${date}T00:00:00`);
    const label = fmtDate(d);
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
          <MonthChips value={attMonth} onChange={(k) => { setAttMonth(k); setNotice(null); }} testIDPrefix="driver-att-month" />
        </View>
      </View>

      <View style={styles.attStatsRow}>
        <Stat
          first
          label="PRESENT"
          value={String(attStats.present)}
          color={colors.success}
          testID="driver-att-present"
        />
        <Stat
          label="HALF"
          value={String(attStats.half)}
          color={colors.warningStrong}
          testID="driver-att-half"
        />
        <Stat
          label="ABSENT"
          value={String(attStats.absent)}
          color={colors.error}
          testID="driver-att-absent"
        />
        <Stat
          label="PAYABLE"
          value={
            attStats.payableDays % 1 === 0
              ? attStats.payableDays.toString()
              : attStats.payableDays.toFixed(1)
          }
          color={colors.brandPrimary}
          testID="driver-att-days"
        />
      </View>

      {attStats.notMarked > 0 || dailyRate > 0 ? (
        <Text style={styles.attInfo} testID="driver-att-info">
          {dailyRate > 0
            ? `${attStats.payableDays % 1 === 0 ? attStats.payableDays : attStats.payableDays.toFixed(1)} day${attStats.payableDays === 1 ? "" : "s"} × ${formatCurrency(dailyRate)} = ₹${Math.round(attStats.payableDays * dailyRate).toLocaleString("en-IN")} earned`
            : ""}
          {attStats.notMarked > 0 && dailyRate > 0 ? "\n" : ""}
          {attStats.notMarked > 0 ? `${attStats.notMarked} day${attStats.notMarked === 1 ? "" : "s"} not marked` : ""}
        </Text>
      ) : null}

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
              ? colors.successBg
              : cell.status === "half"
                ? colors.warningBg
                : cell.status === "absent"
                  ? colors.errorBg
                  : "transparent";
          const fg = cell.status === "present"
            ? colors.success
            : cell.status === "half"
              ? colors.warningStrong
              : cell.status === "absent"
                ? colors.error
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
                return setPick(cell.date);
              }}
              style={styles.calCell}
            >
              <View
                style={[
                  styles.calDay,
                  { backgroundColor: bg },
                  cell.isToday && {
                    borderWidth: 1.5,
                    borderColor: colors.brand,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.calDayText,
                    { color: fg },
                    !!cell.status && { fontWeight: "800" },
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
        <Legend color={colors.warning} label="Half Day (½ pay)" />
        <Legend color={colors.error} label="Absent" />
      </View>
      {readOnly ? null : (
        <Text style={styles.attHint}>Tap any date to mark or change</Text>
      )}
      <ActionSheet
        testID="att-day-sheet"
        visible={!!pick}
        onClose={() => setPick(null)}
        title={pick ? fmtDate(new Date(`${pick}T00:00:00`)) : ""}
        horizontal
        actions={[
          { key: "present", label: pick && attByDate.get(pick) === "present" ? "✓ Present" : "Present", tone: "success" as const, testID: "att-day-present", onPress: () => pick && mark(pick, "present") },
          { key: "half", label: pick && attByDate.get(pick) === "half" ? "✓ Half day" : "Half day", tone: "default" as const, testID: "att-day-half", onPress: () => pick && mark(pick, "half") },
          { key: "absent", label: pick && attByDate.get(pick) === "absent" ? "✓ Absent" : "Absent", tone: "danger" as const, testID: "att-day-absent", onPress: () => pick && mark(pick, "absent") },
          ...(pick && attByDate.get(pick)
            ? [{ key: "clear", label: "Clear", tone: "default" as const, testID: "att-day-clear", onPress: () => pick && mark(pick, null) }]
            : []),
        ]}
      />
    </View>
  );
}

function Stat({
  label,
  value,
  color,
  testID,
  first,
}: {
  label: string;
  value: string;
  color: string;
  testID?: string;
  first?: boolean;
}) {
  return (
    <View style={[styles.attStatCell, !first && styles.attStatDivider]}>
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
  },
  attInfo: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.muted,
    textAlign: "right",
    marginBottom: spacing.md,
  },
  attHint: { fontSize: 12, color: colors.muted, textAlign: "center", marginTop: spacing.sm },
  attStatsRow: {
    // One light row, thin dividers between the 4 numbers.
    flexDirection: "row",
    alignItems: "stretch",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
    overflow: "hidden",
  },
  attStatCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: spacing.sm,
    minHeight: 56,
    justifyContent: "center",
  },
  attStatDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
  attStatLabel: {
    fontSize: 11,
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
    padding: 3,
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
    fontSize: 12,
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
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
  },
});
