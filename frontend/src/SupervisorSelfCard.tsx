import { useFocusEffect } from "expo-router";
import React, { useCallback, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "./AppText";
import { getUserById, listAttendance, listSupervisorSalaries } from "./store";
import type { Attendance, SupervisorSalary, User } from "./types";
import { colors, listCard, monoFont, radius, spacing } from "./theme";
import { buildSupervisorSlip, monthName, supervisorMonth, ymKey } from "./supervisorSalary";
import { docFileName, downloadPdf } from "./pdf";
import { ownerBrandName } from "./bizDetails";
import { useToast } from "./Toast";
import { useSyncedLoader } from "./sync";

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

/** Supervisor Home: own attendance + salary status for this month. */
export function SupervisorSelfCard({ me }: { me: User }) {
  const toast = useToast();
  const [monthly, setMonthly] = useState(me.monthlySalary || 0);
  const [att, setAtt] = useState<Attendance[]>([]);
  const [sal, setSal] = useState<SupervisorSalary[]>([]);
  const load = useCallback(async () => {
    const u = await getUserById(me.id);
    setMonthly(u?.monthlySalary ?? me.monthlySalary ?? 0);
    setAtt((await listAttendance()).filter((a) => a.driverId === me.id));
    setSal(await listSupervisorSalaries(me.id));
  }, [me.id, me.monthlySalary]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  const month = ymKey(new Date());
  const c = supervisorMonth(monthly, month, att, sal);
  const last = sal[0];

  const onSlip = async () => {
    if (!last) return;
    try {
      const { html } = buildSupervisorSlip({ business: await ownerBrandName(), name: me.name, phone: me.phone, monthly, pay: last, att, salaries: sal });
      await downloadPdf(html, docFileName(me.name, "Salary_Slip", last.month));
    } catch (e: any) {
      toast.error(e?.message || "Could not create salary slip");
    }
  };

  return (
    <View style={[listCard, styles.card]} testID="home-sup-self">
      <Text style={styles.section}>My attendance & salary · {monthName(month)}</Text>
      <View style={styles.grid}>
        {(
          [
            ["Present", c.present, colors.success],
            ["Absent", c.absent, colors.error],
            ["Half", c.half, colors.warningStrong],
            ["Not marked", c.notMarked, colors.onSurfaceSecondary],
          ] as const
        ).map(([l, v, col]) => (
          <View key={l} style={[styles.box, v === 0 && { opacity: 0.45 }]}>
            <Text style={[styles.num, { color: col }]}>{v}</Text>
            <Text style={styles.lbl} numberOfLines={1}>{l}</Text>
          </View>
        ))}
      </View>
      {monthly > 0 ? (
        <View style={styles.statRow}>
          {(
            [
              ["Payable", rs(c.payable), "home-sup-payable"],
              ["Paid", rs(c.paid), "home-sup-paid"],
              ["Pending", rs(c.pending), "home-sup-pending"],
            ] as const
          ).map(([l, v, tid], i) => (
            <View key={l} style={[styles.col, i > 0 && styles.colDiv]}>
              <Text style={styles.statLbl}>{l}</Text>
              <Text testID={tid} style={[styles.statVal, l === "Pending" && c.pending > 0 && { color: colors.error }]}>{v}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={styles.hint}>Your admin hasn&apos;t set a monthly salary yet.</Text>
      )}
      {last ? (
        <Pressable testID="home-sup-slip" onPress={onSlip} style={({ pressed }) => [styles.slipBtn, pressed && { opacity: 0.8 }]}>
          <Ionicons name="document-text-outline" size={16} color={colors.brand} />
          <Text style={styles.slipText} numberOfLines={1}>
            {`Salary slip · ${monthName(last.month)} · ${rs(last.amount + (last.advanceDeducted || 0))}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 0 },
  section: { fontSize: 12, fontWeight: "700", color: colors.muted, letterSpacing: 0.6, textTransform: "uppercase" },
  grid: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  box: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  num: { fontFamily: monoFont, fontSize: 20, fontWeight: "700" },
  lbl: { fontSize: 12, fontWeight: "600", color: colors.muted, marginTop: 2, paddingHorizontal: 2 },
  statRow: { flexDirection: "row", marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  col: { flex: 1, paddingHorizontal: spacing.sm },
  colDiv: { borderLeftWidth: 1, borderLeftColor: colors.divider },
  statLbl: { fontSize: 12, fontWeight: "600", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  statVal: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  hint: { fontSize: 12, color: colors.muted, marginTop: spacing.md },
  slipBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, marginTop: spacing.sm, paddingHorizontal: 12, borderRadius: radius.md, backgroundColor: colors.brandTertiary },
  slipText: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.brand },
});
