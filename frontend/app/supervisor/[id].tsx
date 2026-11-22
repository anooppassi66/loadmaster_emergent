import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useMemo, useState } from "react";
import { Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../../src/AppText";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useSafeAreaInsets } from "../../src/safeArea";
import {
  addSupervisorSalary,
  deleteSupervisorSalary,
  deleteUser,
  setUserDisabled,
  getSupervisorBalance,
  getUserById,
  listAttendance,
  listSupervisorSalaries,
  listTrips,
  setAttendance,
  updateUser,
} from "../../src/store";
import type { Attendance, AttendanceStatus, SupervisorSalary, Trip, User } from "../../src/types";
import { PAYMENT_METHODS } from "../../src/types";
import { colors, listCard, monoFont, radius, spacing } from "../../src/theme";
import { Button, Field } from "../../src/ui";
import { Modal } from "../../src/AppModal";
import { useToast } from "../../src/Toast";
import { useSyncedLoader } from "../../src/sync";
import { SegmentTabs } from "../../src/SegmentTabs";
import { ConfirmPopup } from "../../src/ActionPopup";
import { buildSupervisorSlip } from "../../src/supervisorSalary";
import { docFileName, downloadPdf, shareToWhatsApp } from "../../src/pdf";
import { ownerBrandName } from "../../src/bizDetails";
import { ActionSheet } from "../../src/ActionSheet";
import { AdvanceModal } from "../supervisor-advances";
import type { SupervisorLedgerRow } from "../../src/store";

const rs = (n: number) => `₹${Math.round(Math.abs(n)).toLocaleString("en-IN")}`;
const pad = (n: number) => String(n).padStart(2, "0");
const ymKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const todayYmd = () => {
  const d = new Date();
  return `${ymKey(d)}-${pad(d.getDate())}`;
};
const monthName = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
};
const shiftMonth = (ym: string, by: number) => {
  const [y, m] = ym.split("-").map(Number);
  return ymKey(new Date(y, m - 1 + by, 1));
};
const NEXT: Record<string, AttendanceStatus | null> = { none: "present", present: "half", half: "absent", absent: null };
const ST_COLOR: Record<AttendanceStatus, string> = { present: colors.success, half: colors.warningStrong, absent: colors.error };
const ST_BG: Record<AttendanceStatus, string> = { present: colors.successBg, half: colors.warningBg, absent: colors.errorBg };

type Tab = "overview" | "attendance" | "salary" | "advance";

/** Supervisor profile: Overview | Attendance | Salary | Advance (admin view). */
export default function SupervisorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("overview");
  const [sup, setSup] = useState<User | undefined>();
  const [att, setAtt] = useState<Attendance[]>([]);
  const [salaries, setSalaries] = useState<SupervisorSalary[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [advanceBal, setAdvanceBal] = useState(0);
  const [advTotals, setAdvTotals] = useState({ given: 0, used: 0, settled: 0 });
  const [advRows, setAdvRows] = useState<SupervisorLedgerRow[]>([]);
  const [advOpen, setAdvOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [month, setMonth] = useState(ymKey(new Date()));
  // Salary set / pay sheets
  const [salaryOpen, setSalaryOpen] = useState(false);
  const [salaryText, setSalaryText] = useState("");
  const [payOpen, setPayOpen] = useState(false);
  const [payAmt, setPayAmt] = useState("");
  const [deduct, setDeduct] = useState("");
  const [method, setMethod] = useState<string>("Cash");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [delId, setDelId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setSup(await getUserById(id));
    setAtt((await listAttendance()).filter((a) => a.driverId === id));
    setSalaries(await listSupervisorSalaries(id));
    setTrips((await listTrips()).filter((t) => t.createdByUserId === id));
    const bal = await getSupervisorBalance(id);
    setAdvanceBal(bal.remaining);
    setAdvTotals({ given: bal.totalAdvance, used: bal.totalExpenses, settled: bal.totalSettled });
    setAdvRows(bal.rows.filter((r) => r.kind === "advance" || r.kind === "settlement").sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt)));
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useSyncedLoader(load);

  const monthly = sup?.monthlySalary || 0;
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthAtt = useMemo(() => att.filter((a) => a.date.startsWith(month)), [att, month]);
  const present = monthAtt.filter((a) => a.status === "present").length;
  const half = monthAtt.filter((a) => a.status === "half").length;
  const absent = monthAtt.filter((a) => a.status === "absent").length;
  const elapsed = month === ymKey(new Date()) ? new Date().getDate() : month < ymKey(new Date()) ? daysInMonth : 0;
  const notMarked = Math.max(0, elapsed - present - half - absent);
  // Attendance-based: absent = full day cut, half = half day cut.
  const perDay = monthly / daysInMonth;
  const payable = Math.max(0, Math.round(monthly - perDay * (absent + half * 0.5)));
  const monthPaid = salaries.filter((s) => s.month === month).reduce((a, s) => a + s.amount + (s.advanceDeducted || 0), 0);
  const pending = Math.max(0, payable - monthPaid);
  const monthTrips = trips.filter((t) => t.status !== "cancelled" && (t.date || t.createdAt || "").startsWith(month));
  const monthSalaries = salaries.filter((s) => s.month === month);
  const waiting = monthTrips.filter((t) => t.status === "draft").length;
  const statusOf = (d: string) => monthAtt.find((a) => a.date === d)?.status;

  const onDay = async (d: string) => {
    if (d > todayYmd()) return;
    const cur = statusOf(d) || "none";
    try {
      await setAttendance(id!, d, NEXT[cur]);
      setAtt((await listAttendance()).filter((a) => a.driverId === id));
    } catch (e: any) {
      toast.error(e?.message || "Could not save attendance");
    }
  };

  const saveSalary = async () => {
    const v = parseFloat(salaryText);
    if (!(v >= 0)) return toast.error("Enter monthly salary");
    try {
      await updateUser(id!, { monthlySalary: v });
      setSalaryOpen(false);
      toast.success("Monthly salary saved");
      load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save");
    }
  };

  const openPay = () => {
    setPayAmt(pending ? String(pending) : "");
    setDeduct("");
    setMethod("Cash");
    setNote("");
    setPayOpen(true);
  };
  const onPay = async () => {
    const amt = parseFloat(payAmt) || 0;
    const ded = parseFloat(deduct) || 0;
    if (amt <= 0 && ded <= 0) return toast.error("Enter an amount");
    if (ded > Math.max(0, advanceBal)) return toast.error(`Advance balance is only ${rs(advanceBal)}`);
    setSaving(true);
    try {
      await addSupervisorSalary({ supervisorId: id!, month, amount: amt, advanceDeducted: ded, date: todayYmd(), method, note: note.trim() });
      setPayOpen(false);
      toast.success("Salary payment recorded");
      load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const onSlip = async (pay: SupervisorSalary, kind: "pdf" | "wa") => {
    try {
      const { html, summary } = buildSupervisorSlip({
        business: await ownerBrandName(),
        name: sup?.name || "Supervisor",
        phone: sup?.phone,
        monthly,
        pay,
        att,
        salaries,
      });
      const filename = docFileName(sup?.name, "Salary_Slip", pay.month);
      if (kind === "pdf") await downloadPdf(html, filename);
      else await shareToWhatsApp({ html, summary, phone: sup?.phone, filename });
    } catch (e: any) {
      toast.error(e?.message || "Could not create salary slip");
    }
  };

  const phone = (sup?.phone || "").replace(/\D/g, "");
  const monthNav = (
    <View style={styles.monthNav}>
      <Pressable testID="sup-month-prev" onPress={() => setMonth(shiftMonth(month, -1))} hitSlop={8} style={styles.navBtn}>
        <Ionicons name="chevron-back" size={18} color={colors.onSurface} />
      </Pressable>
      <Text style={styles.monthText} testID="sup-month-label">{monthName(month)}</Text>
      <Pressable
        testID="sup-month-next"
        onPress={() => setMonth(shiftMonth(month, 1))}
        disabled={month >= ymKey(new Date())}
        hitSlop={8}
        style={[styles.navBtn, month >= ymKey(new Date()) && { opacity: 0.3 }]}
      >
        <Ionicons name="chevron-forward" size={18} color={colors.onSurface} />
      </Pressable>
    </View>
  );

  const attBoxes = (
    <View style={styles.attGrid}>
      {(
        [
          ["Present", present, colors.success],
          ["Absent", absent, colors.error],
          ["Half", half, colors.warningStrong],
          ["Not marked", notMarked, colors.onSurfaceSecondary],
        ] as const
      ).map(([l, v, c]) => (
        <View key={l} style={[styles.attBox, v === 0 && { opacity: 0.45 }]} testID={`sup-att-${l.replace(" ", "-").toLowerCase()}`}>
          <Text style={[styles.attNum, { color: c }]}>{v}</Text>
          <Text style={styles.attLabel} numberOfLines={1}>{l}</Text>
        </View>
      ))}
    </View>
  );

  const firstDow = new Date(y, m - 1, 1).getDay();
  const cells: (string | null)[] = [
    ...Array.from({ length: firstDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => `${month}-${pad(i + 1)}`),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={sup?.name || "Supervisor"}
        subtitle={`Supervisor${sup?.phone ? ` · ${sup.phone}` : ""}${sup?.disabled ? " · Disabled" : ""}`}
        fallbackHref="/users"
        right={
          <View style={{ flexDirection: "row" }}>
            {phone ? (
              <>
              <Pressable testID="sup-call" onPress={() => Linking.openURL(`tel:${sup?.phone}`).catch(() => {})} style={styles.hdrBtn} accessibilityLabel="Call">
                <Ionicons name="call-outline" size={20} color={colors.onBrand} />
              </Pressable>
              <Pressable
                testID="sup-whatsapp"
                onPress={() => Linking.openURL(`https://wa.me/${phone.length === 10 ? `91${phone}` : phone}`).catch(() => {})}
                style={styles.hdrBtn}
                accessibilityLabel="WhatsApp"
              >
                <Ionicons name="logo-whatsapp" size={20} color={colors.onBrand} />
              </Pressable>
              </>
            ) : null}
            <Pressable testID="sup-menu" onPress={() => setMenuOpen(true)} style={styles.hdrBtn} accessibilityLabel="More options">
              <Ionicons name="ellipsis-vertical" size={20} color={colors.onBrand} />
            </Pressable>
          </View>
        }
      />
      <SegmentTabs<Tab>
        testIDPrefix="sup-tab"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "overview", label: "Overview" },
          { key: "attendance", label: "Attendance" },
          { key: "salary", label: "Salary", count: monthSalaries.length },
          { key: "advance", label: "Advance" },
        ]}
      />
      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 120 }}>
        {tab !== "advance" ? monthNav : null}

        {tab === "overview" ? (
          <>
            <View style={[listCard, styles.card]} testID="sup-salary-card">
              <View style={styles.rowBetween}>
                <Text style={styles.section}>Salary · {monthName(month)}</Text>
                <Pressable testID="sup-set-salary" onPress={() => { setSalaryText(monthly ? String(monthly) : ""); setSalaryOpen(true); }} style={styles.linkBtn}>
                  <Text style={styles.link}>{monthly ? "Edit" : "Set salary"}</Text>
                </Pressable>
              </View>
              <Text style={styles.big} testID="sup-pending">{rs(pending)}</Text>
              <Text style={styles.sub}>{pending > 0 ? "Pending to pay" : monthly ? "Fully paid" : "Set a monthly salary to start"}</Text>
              <View style={styles.statRow}>
                {(
                  [
                    ["Monthly", rs(monthly)],
                    ["Payable", rs(payable)],
                    ["Paid", rs(monthPaid)],
                  ] as const
                ).map(([l, v], i) => (
                  <View key={l} style={[styles.statCol, i > 0 && styles.statDiv]}>
                    <Text style={styles.statLabel}>{l}</Text>
                    <Text style={styles.statValue} testID={`sup-${l.toLowerCase()}`}>{v}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={[listCard, styles.card]}>
              <Text style={styles.section}>Attendance</Text>
              {attBoxes}
            </View>

            <Pressable
              testID="sup-advance-card"
              onPress={() => setTab("advance")}
              style={({ pressed }) => [listCard, styles.card, styles.rowBetween, pressed && { opacity: 0.85 }]}
            >
              <View>
                <Text style={styles.section}>Advance balance</Text>
                <Text style={[styles.mid, advanceBal < 0 && { color: colors.error }]}>{rs(advanceBal)}{advanceBal < 0 ? " over-spent" : ""}</Text>
              </View>
              <View style={styles.rowCenter}>
                <Text style={styles.link}>View</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.brand} />
              </View>
            </Pressable>

            <View style={[listCard, styles.card]} testID="sup-performance">
              <Text style={styles.section}>Trips handled</Text>
              <View style={[styles.statRow, { borderTopWidth: 0, paddingTop: 0 }]}>
                {(
                  [
                    ["Created", monthTrips.length],
                    ["Approved", monthTrips.length - waiting],
                    ["Waiting", waiting],
                  ] as const
                ).map(([l, v], i) => (
                  <View key={l} style={[styles.statCol, i > 0 && styles.statDiv]}>
                    <Text style={styles.statLabel}>{l}</Text>
                    <Text style={styles.statValue}>{v}</Text>
                  </View>
                ))}
              </View>
            </View>
          </>
        ) : null}

        {tab === "attendance" ? (
          <View style={[listCard, styles.card]}>
            {attBoxes}
            <Text style={[styles.sub, { marginTop: spacing.md }]}>Tap a day: Present → Half → Absent → clear</Text>
            <View style={styles.weekRow}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <Text key={i} style={styles.weekDay}>{d}</Text>
              ))}
            </View>
            <View style={styles.grid}>
              {cells.map((d, i) => {
                if (!d) return <View key={`e${i}`} style={styles.cell} />;
                const st = statusOf(d);
                const future = d > todayYmd();
                return (
                  <Pressable
                    key={d}
                    testID={`sup-day-${d}`}
                    disabled={future}
                    onPress={() => onDay(d)}
                    style={[styles.cell, styles.day, st && { backgroundColor: ST_BG[st], borderColor: ST_COLOR[st] }, future && { opacity: 0.35 }]}
                  >
                    <Text style={[styles.dayText, st && { color: ST_COLOR[st], fontWeight: "800" }]}>{Number(d.slice(8))}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ) : null}

        {tab === "salary" ? (
          monthSalaries.length === 0 ? (
            <View style={[listCard, styles.card, { alignItems: "center", paddingVertical: spacing.xl }]}>
              <Ionicons name="wallet-outline" size={28} color={colors.muted} />
              <Text style={[styles.sub, { marginTop: spacing.sm }]}>No salary paid for {monthName(month)}</Text>
            </View>
          ) : (
            monthSalaries.map((s) => (
              <Pressable key={s.id} testID="sup-salary-row" onLongPress={() => setDelId(s.id)} style={[listCard, styles.rowBetween]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowTitle}>{monthName(s.month)} salary</Text>
                  <Text style={styles.sub} numberOfLines={1}>
                    {[s.date.split("-").reverse().join("-"), s.method, s.advanceDeducted ? `${rs(s.advanceDeducted)} from advance` : null, s.note].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <Text style={styles.rowAmt}>{rs(s.amount + (s.advanceDeducted || 0))}</Text>
                <Pressable testID="sup-slip-pdf" onPress={() => onSlip(s, "pdf")} hitSlop={6} style={styles.delBtn} accessibilityLabel="Download salary slip">
                  <Ionicons name="document-text-outline" size={18} color={colors.brand} />
                </Pressable>
                <Pressable testID="sup-slip-wa" onPress={() => onSlip(s, "wa")} hitSlop={6} style={styles.delBtn} accessibilityLabel="Share salary slip on WhatsApp">
                  <Ionicons name="logo-whatsapp" size={18} color={colors.success} />
                </Pressable>
                <Pressable testID="sup-salary-delete" onPress={() => setDelId(s.id)} hitSlop={8} style={styles.delBtn} accessibilityLabel="Delete payment">
                  <Ionicons name="trash-outline" size={18} color={colors.muted} />
                </Pressable>
              </Pressable>
            ))
          )
        ) : null}
        {tab === "advance" ? (
          <>
            <View style={[listCard, styles.card]} testID="sup-adv-summary">
              <Text style={styles.section}>Advance balance</Text>
              <Text style={[styles.big, advanceBal < 0 && { color: colors.error }]} testID="sup-adv-balance">
                {rs(advanceBal)}
              </Text>
              <Text style={styles.sub}>{advanceBal < 0 ? "Over-spent from own pocket" : "Money with supervisor"}</Text>
              <View style={styles.statRow}>
                {(
                  [
                    ["Given", advTotals.given],
                    ["Used", advTotals.used],
                    ["Settled", advTotals.settled],
                  ] as const
                ).map(([l, v], i) => (
                  <View key={l} style={[styles.statCol, i > 0 && styles.statDiv]}>
                    <Text style={styles.statLabel}>{l}</Text>
                    <Text style={styles.statValue}>{rs(v)}</Text>
                  </View>
                ))}
              </View>
            </View>
            <View style={[styles.rowBetween, { marginBottom: spacing.sm }]}>
              <Text style={styles.section}>Advance History</Text>
              <Pressable testID="sup-adv-ledger" onPress={() => router.push(`/supervisor-balance/${id}`)} style={styles.linkBtn}>
                <Text style={styles.link}>Full Ledger</Text>
              </Pressable>
            </View>
            {advRows.length === 0 ? (
              <View style={[listCard, styles.card, { alignItems: "center", paddingVertical: spacing.xl }]}>
                <Ionicons name="wallet-outline" size={28} color={colors.muted} />
                <Text style={[styles.sub, { marginTop: spacing.sm }]}>No advance given yet</Text>
              </View>
            ) : (
              advRows.map((r) => (
                <View key={r.id} testID="sup-adv-row" style={[listCard, styles.rowBetween]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.rowTitle}>{r.kind === "advance" ? "Advance given" : "Settled"}</Text>
                    <Text style={styles.sub} numberOfLines={1}>
                      {[r.date.split("-").reverse().join("-"), r.paymentMethod, r.givenBy ? `by ${r.givenBy}` : null, r.note].filter(Boolean).join(" · ")}
                    </Text>
                  </View>
                  <Text style={[styles.rowAmt, r.kind !== "advance" && { color: colors.onSurface }]}>{rs(r.amount)}</Text>
                </View>
              ))
            )}
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
        {tab === "advance" ? (
          <Button testID="sup-give-advance" label="Give Advance" onPress={() => setAdvOpen(true)} fullWidth />
        ) : (
          <Button testID="sup-pay-salary" label="Pay Salary" onPress={monthly ? openPay : () => { setSalaryText(""); setSalaryOpen(true); }} fullWidth />
        )}
      </View>

      <Modal visible={salaryOpen} transparent animationType="slide" onRequestClose={() => setSalaryOpen(false)} avoidKeyboard>
        <Pressable style={styles.backdrop} onPress={() => setSalaryOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
          <Text style={styles.sheetTitle}>Monthly Salary</Text>
          <Field testID="sup-salary-input" label="Salary per month *" icon="cash-outline" prefix="₹" value={salaryText} onChangeText={(t) => setSalaryText(t.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
          <Text style={[styles.sub, { marginBottom: spacing.md }]}>Absent days are cut fully, half days by half.</Text>
          <Button testID="sup-salary-save" label="Save" onPress={saveSalary} fullWidth />
        </View>
      </Modal>

      <Modal visible={payOpen} transparent animationType="slide" onRequestClose={() => setPayOpen(false)} avoidKeyboard>
        <Pressable style={styles.backdrop} onPress={() => setPayOpen(false)} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]} testID="sup-pay-sheet">
          <Text style={styles.sheetTitle}>Pay Salary · {monthName(month)}</Text>
          <Text style={[styles.sub, { marginBottom: spacing.md }]}>Payable {rs(payable)} · Paid {rs(monthPaid)} · Pending {rs(pending)}</Text>
          <Field testID="sup-pay-amount" label="Cash paid" icon="cash-outline" prefix="₹" value={payAmt} onChangeText={(t) => setPayAmt(t.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
          {advanceBal > 0 ? (
            <Field
              testID="sup-pay-deduct"
              label={`Deduct from advance (balance ${rs(advanceBal)})`}
              icon="remove-circle-outline"
              prefix="₹"
              value={deduct}
              onChangeText={(t) => setDeduct(t.replace(/[^\d.]/g, ""))}
              keyboardType="decimal-pad"
              placeholder="0"
            />
          ) : null}
          <Text style={styles.methodLbl}>Payment Method</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
            {PAYMENT_METHODS.map((pm) => (
              <Pressable key={pm} testID={`sup-pay-method-${pm}`} onPress={() => setMethod(pm)} style={[styles.chip, method === pm && styles.chipOn]}>
                <Text style={[styles.chipText, method === pm && styles.chipTextOn]}>{pm}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ height: spacing.md }} />
          <Field testID="sup-pay-note" label="Note" icon="create-outline" value={note} onChangeText={setNote} placeholder="Reference / remarks" />
          <View style={{ height: spacing.sm }} />
          <Button testID="sup-pay-save" label={saving ? "Saving…" : "Save Payment"} onPress={onPay} disabled={saving} fullWidth />
        </View>
      </Modal>

      <AdvanceModal
        state={advOpen && sup ? { kind: "supervisor", targetId: sup.id, name: sup.name } : null}
        onClose={() => setAdvOpen(false)}
        onSaved={() => {
          setAdvOpen(false);
          load();
        }}
      />

      <ActionSheet
        testID="sup-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={sup?.name}
        subtitle="Supervisor"
        actions={[
          { key: "edit", label: "Edit Supervisor", ionicon: "create-outline", tone: "brand", testID: "sup-menu-edit", onPress: () => router.push(`/users?editId=${id}&from=sup` as any) },
          {
            key: "toggle",
            label: sup?.disabled ? "Enable Supervisor" : "Disable Supervisor",
            ionicon: sup?.disabled ? "checkmark-circle-outline" : "pause-circle-outline",
            tone: sup?.disabled ? "brand" : "danger",
            testID: "sup-menu-toggle",
            onPress: async () => {
              const next = !sup?.disabled;
              await setUserDisabled(id!, next);
              toast.show(next ? "Supervisor disabled" : "Supervisor enabled");
              load();
            },
          },
          { key: "delete", label: "Delete Supervisor", ionicon: "trash-outline", tone: "danger", testID: "sup-menu-delete", onPress: () => setConfirmDel(true) },
        ]}
      />

      <ConfirmPopup
        testID="sup-delete-confirm"
        visible={confirmDel}
        onClose={() => setConfirmDel(false)}
        title={`Delete ${sup?.name || "supervisor"}?`}
        subtitle="This supervisor will no longer be able to sign in."
        actions={[
          {
            key: "del",
            label: "Delete",
            tone: "danger",
            icon: "trash-outline",
            instant: true,
            testID: "sup-delete-yes",
            onPress: async () => {
              setConfirmDel(false);
              await deleteUser(id!);
              toast.show("Supervisor deleted");
              router.replace("/users");
            },
          },
        ]}
      />

      <ConfirmPopup
        testID="sup-salary-delete-confirm"
        visible={!!delId}
        onClose={() => setDelId(null)}
        title="Delete this salary payment?"
        subtitle="Any advance recovered with it goes back to the advance balance."
        actions={[
          {
            key: "del",
            label: "Delete Payment",
            tone: "danger",
            icon: "trash-outline",
            instant: true,
            testID: "sup-salary-delete-yes",
            onPress: async () => {
              const d = delId;
              setDelId(null);
              if (!d) return;
              try {
                await deleteSupervisorSalary(d);
                toast.success("Payment deleted");
              } catch (e: any) {
                toast.error(e?.message || "Could not delete payment");
              }
              load();
            },
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hdrBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  monthNav: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.md },
  navBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  monthText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  card: { marginBottom: spacing.md },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  rowCenter: { flexDirection: "row", alignItems: "center", gap: 2 },
  section: { fontSize: 12, fontWeight: "700", color: colors.muted, letterSpacing: 0.6, textTransform: "uppercase" },
  link: { fontSize: 13, fontWeight: "700", color: colors.brand },
  linkBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, alignItems: "flex-end", justifyContent: "center", marginVertical: -12 },
  big: { fontFamily: monoFont, fontSize: 26, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  mid: { fontFamily: monoFont, fontSize: 17, fontWeight: "700", color: colors.onSurface, marginTop: 4 },
  sub: { fontSize: 12, fontWeight: "500", color: colors.muted, marginTop: 2 },
  statRow: { flexDirection: "row", marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider },
  statCol: { flex: 1, paddingHorizontal: spacing.sm },
  statDiv: { borderLeftWidth: 1, borderLeftColor: colors.divider },
  statLabel: { fontSize: 11, fontWeight: "600", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.4 },
  statValue: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  attGrid: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  attBox: { flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  attNum: { fontFamily: monoFont, fontSize: 20, fontWeight: "700" },
  attLabel: { fontSize: 11, fontWeight: "600", color: colors.muted, marginTop: 2, paddingHorizontal: 2 },
  weekRow: { flexDirection: "row", marginTop: spacing.md },
  weekDay: { width: `${100 / 7}%`, textAlign: "center", fontSize: 11, fontWeight: "700", color: colors.muted },
  grid: { flexDirection: "row", flexWrap: "wrap", marginTop: 4 },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 3 },
  day: { alignItems: "center", justifyContent: "center", borderRadius: 10, borderWidth: 1, borderColor: "transparent" },
  dayText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  rowTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  rowAmt: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.success },
  delBtn: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.5)" },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: spacing.lg },
  sheetTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface, marginBottom: 4 },
  methodLbl: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary, marginBottom: spacing.sm },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center", backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.brand, fontWeight: "700" },
});
