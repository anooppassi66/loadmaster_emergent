import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import {
  addDriverAdvance,
  addDriverSettlement,
  addSupervisorAdvance,
  addSupervisorSettlement,
  formatCurrency,
  listDriverAdvanceCards,
  listDrivers,
  listSupervisorBalanceCards,
} from "../src/store";
import type { DriverAdvanceCard } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useSyncedLoader } from "../src/sync";
import { openUpiPayment, buildUpiUrl } from "../src/upi";
import { withAppLockSuppressed } from "../src/AppLock";
import { useFormDraft } from "../src/useFormDraft";
import * as Clipboard from "expo-clipboard";
import QRCode from "react-native-qrcode-svg";

/**
 * "Manage → Advances" screen. Lists every supervisor under the current
 * admin (or every supervisor tenant-wide for the Super Admin) with their
 * current advance snapshot. Tapping a card opens the full ledger.
 */
export default function SupervisorAdvancesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // mode=supervisor | driver filters the list down to a single section so
  // the chooser on the Home dashboard can route the admin directly to
  // the relevant view. Default (no mode) keeps both sections visible
  // for backwards compatibility.
  const params = useLocalSearchParams<{ mode?: "supervisor" | "driver" }>();
  const mode = (params?.mode === "driver"
    ? "driver"
    : params?.mode === "supervisor"
      ? "supervisor"
      : "all") as "supervisor" | "driver" | "all";
  const [rows, setRows] = useState<
    Awaited<ReturnType<typeof listSupervisorBalanceCards>>
  >([]);
  const [driverRows, setDriverRows] = useState<DriverAdvanceCard[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  // If the balance loader throws (bad local cache, corrupt supervisor
  // record, etc.), we surface a red banner + a Retry button instead of
  // leaving the user staring at an empty screen with no explanation.
  const [loadError, setLoadError] = useState<string | null>(null);
  // Give/Settle modal state. We keep a `kind` field so the SAME modal
  // can write a supervisor_ledger row OR a driver expense row depending
  // on which card launched it. This is what gives drivers the exact
  // same inline Give-Advance popup supervisors have had.
  const [advanceModal, setAdvanceModal] = useState<{
    kind: "supervisor" | "driver";
    targetId: string;
    name: string;
  } | null>(null);
  const [settleModal, setSettleModal] = useState<{
    kind: "supervisor" | "driver";
    targetId: string;
    name: string;
    currentBalance: number;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      setLoadError(null);
      const [sup, drv] = await Promise.all([
        listSupervisorBalanceCards(),
        listDriverAdvanceCards(),
      ]);
      setRows(sup);
      setDriverRows(drv);
    } catch (e: any) {
      const msg = e?.message || "Could not load advances";
      console.warn("[Advances] load failed:", msg, e);
      setLoadError(msg);
      toast.show(msg, "error");
    }
  }, [toast]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  // Supervisor totals — computed from SUPERVISOR cards only.
  // Given − Used − Settled = Outstanding, no driver data mixed in.
  const supTotals = rows.reduce(
    (acc, r) => ({
      advance: acc.advance + r.totalAdvance,
      expenses: acc.expenses + r.totalExpenses,
      settled: acc.settled + r.totalSettled,
      remaining: acc.remaining + r.remaining,
    }),
    { advance: 0, expenses: 0, settled: 0, remaining: 0 },
  );
  // Driver totals — computed from DRIVER cards only, each driver's
  // balance verified independently (Advance − Used − Settled) and the
  // outstanding is the sum of just those driver balances.
  const drvTotals = driverRows.reduce(
    (acc, d) => ({
      advance: acc.advance + d.totalAdvance,
      expenses: acc.expenses + d.totalUsed, // "advance used" is the driver expense equivalent
      settled: acc.settled + d.totalSettled,
      remaining: acc.remaining + d.remaining,
    }),
    { advance: 0, expenses: 0, settled: 0, remaining: 0 },
  );
  // The summary card reflects ONLY the section being viewed:
  // mode=driver → driver totals; mode=supervisor → supervisor totals.
  // The legacy combined "all" view shows business-wide exposure.
  const totals =
    mode === "driver"
      ? drvTotals
      : mode === "supervisor"
        ? supTotals
        : {
            advance: supTotals.advance + drvTotals.advance,
            expenses: supTotals.expenses + drvTotals.expenses,
            settled: supTotals.settled + drvTotals.settled,
            remaining: supTotals.remaining + drvTotals.remaining,
          };
  // Memoize list filtering so the mode doesn't force unnecessary rerenders.
  const visibleSupervisorRows = useMemo(
    () => (mode === "driver" ? [] : rows),
    [mode, rows],
  );
  const visibleDriverRows = useMemo(
    () => (mode === "supervisor" ? [] : driverRows),
    [mode, driverRows],
  );
  // Reference the memoized arrays so TS doesn't complain if we later
  // start iterating them for additional UI like counts in the header.
  void visibleSupervisorRows;
  void visibleDriverRows;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={
          mode === "driver"
            ? "Driver Advances"
            : mode === "supervisor"
              ? "Supervisor Advances"
              : "Advances"
        }
        subtitle={
          mode === "driver"
            ? "Driver advance balances"
            : mode === "supervisor"
              ? "Supervisor advance balances"
              : "Supervisor & driver advance balances"
        }
        onBack={() => router.back()}
      />
      <ScrollView
        contentContainerStyle={{
          padding: spacing.lg,
          paddingBottom: insets.bottom + 24,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {loadError ? (
          <Pressable
            testID="advances-load-error"
            onPress={onRefresh}
            style={styles.errorCard}
          >
            <Text style={styles.errorTitle}>Couldn&apos;t load advances</Text>
            <Text style={styles.errorMsg} numberOfLines={3}>
              {loadError}
            </Text>
            <Text style={styles.errorRetry}>Tap to retry ↻</Text>
          </Pressable>
        ) : null}
        <View style={styles.summaryCard} testID="advances-summary">
          <Text style={styles.summaryLbl}>Total Outstanding</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              styles.summaryAmt,
              totals.remaining < 0 && { color: "#B91C1C" },
              totals.remaining > 0 && { color: colors.success },
            ]}
          >
            {formatCurrency(totals.remaining)}
          </Text>
          <View style={styles.summaryDivider} />
          <View style={styles.summaryGrid}>
            <SummaryCell
              label="Given"
              value={formatCurrency(totals.advance)}
              tone="#10B981"
            />
            <View style={styles.summaryCellDivider} />
            <SummaryCell
              label="Used"
              value={formatCurrency(totals.expenses)}
              tone="#F59E0B"
            />
            <View style={styles.summaryCellDivider} />
            <SummaryCell
              label="Settled"
              value={formatCurrency(totals.settled)}
              tone={colors.brandPrimary}
            />
          </View>
        </View>

        {mode !== "driver" ? (
          rows.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No supervisors yet</Text>
              <Text style={styles.emptyText}>
                Add a supervisor from Manage → Users to start giving advances.
              </Text>
              <Pressable
                onPress={() => router.push("/users")}
                style={styles.emptyBtn}
              >
                <Text style={styles.emptyBtnText}>Manage Users</Text>
              </Pressable>
            </View>
          ) : (
            <>
            <View style={styles.sectionHeader}>
              <Ionicons name="person" size={14} color={colors.brandPrimary} />
              <Text style={styles.sectionTitle}>Supervisors</Text>
              <View style={styles.sectionCountPill}>
                <Text style={styles.sectionCountText}>{rows.length}</Text>
              </View>
            </View>
            {rows.map((b) => (
            <View
              key={b.supervisorId}
              testID={`advance-card-${b.supervisorId}`}
              style={[
                styles.card,
                b.remaining < 0
                  ? styles.cardDanger
                  : b.remaining === 0
                    ? styles.cardMuted
                    : styles.cardHealthy,
              ]}
            >
              {/* Same card rules as the Driver cards (Oct 2026 client
                  request): NOT clickable, no chevron — the ONLY way in
                  is the "View Details" button below. */}
              <View>
                <View style={styles.cardHeader}>
                  <View style={styles.avatar}>
                    <Text style={styles.avatarText}>
                      {(b.supervisor.name || "?").slice(0, 1).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>
                      {b.supervisor.name}
                    </Text>
                    <Text style={styles.role}>Supervisor</Text>
                  </View>
                </View>
                <View style={styles.cardBigRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bigLbl}>Advance Balance</Text>
                    <Text
                      style={[
                        styles.bigAmt,
                        b.remaining < 0 && { color: colors.danger },
                      ]}
                    >
                      {formatCurrency(b.remaining)}
                    </Text>
                  </View>
                </View>
                <View style={styles.grid}>
                  <Cell
                    label="Total Advance"
                    value={formatCurrency(b.totalAdvance)}
                  />
                  <Cell label="Today" value={formatCurrency(b.todayExpenses)} />
                  <Cell
                    label="Total Used"
                    value={formatCurrency(b.totalExpenses)}
                  />
                  <Cell
                    label="Settled"
                    value={formatCurrency(b.totalSettled)}
                  />
                </View>
              </View>
              <View style={styles.actionsRow}>
                <Pressable
                  testID={`btn-give-advance-${b.supervisorId}`}
                  onPress={() =>
                    setAdvanceModal({
                      kind: "supervisor",
                      targetId: b.supervisorId,
                      name: b.supervisor.name,
                    })
                  }
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.actionBtnPrimary,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="add-circle" size={14} color="#FFFFFF" />
                  <Text style={styles.actionBtnText}>Give Advance</Text>
                </Pressable>
                {/* "Settle Paid" removed — replaced by "View Details"
                    (same slot, same secondary style), identical to the
                    driver cards. */}
                <Pressable
                  testID={`btn-view-supervisor-${b.supervisorId}`}
                  onPress={() =>
                    router.push(`/supervisor-balance/${b.supervisorId}`)
                  }
                  style={({ pressed }) => [
                    styles.actionBtn,
                    styles.actionBtnSecondary,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons
                    name="eye-outline"
                    size={14}
                    color={colors.brandPrimary}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      { color: colors.brandPrimary },
                    ]}
                  >
                    View Details
                  </Text>
                </Pressable>
              </View>
            </View>
            ))}
          </>
          )
        ) : null}

        {/* -------- Drivers advance section -------- */}
        {mode !== "supervisor" ? (
          driverRows.length === 0 ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No drivers yet</Text>
              <Text style={styles.emptyText}>
                Add a driver from Manage → Drivers to start giving advances.
              </Text>
              <Pressable
                onPress={() => router.push("/drivers")}
                style={styles.emptyBtn}
              >
                <Text style={styles.emptyBtnText}>Manage Drivers</Text>
              </Pressable>
            </View>
          ) : (
          <>
            <View style={[styles.sectionHeader, mode === "all" && { marginTop: spacing.lg }]}>
              <Ionicons
                name="car-sport"
                size={14}
                color={colors.brandPrimary}
              />
              <Text style={styles.sectionTitle}>Drivers</Text>
              <View style={styles.sectionCountPill}>
                <Text style={styles.sectionCountText}>
                  {driverRows.length}
                </Text>
              </View>
            </View>
            {driverRows.map((d) => (
              <View
                key={d.driverId}
                testID={`driver-advance-card-${d.driverId}`}
                style={[
                  styles.card,
                  d.remaining === 0 ? styles.cardMuted : styles.cardHealthy,
                ]}
              >
                {/* Card body is NOT clickable — per client request (Oct
                    2026) the ONLY way into the Driver Advance Details
                    page is the "View Details" button below. No chevron,
                    no tap-anywhere navigation. */}
                <View>
                  <View style={styles.cardHeader}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {(d.driver.name || "?").slice(0, 1).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name} numberOfLines={1}>
                        {d.driver.name}
                      </Text>
                      <Text style={styles.role}>Driver</Text>
                    </View>
                  </View>
                  <View style={styles.cardBigRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.bigLbl}>Advance Balance</Text>
                      <Text
                        style={styles.bigAmt}
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.65}
                      >
                        {formatCurrency(d.remaining)}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.grid}>
                    <Cell
                      label="Total Advance"
                      value={formatCurrency(d.totalAdvance)}
                    />
                    <Cell
                      label="Today"
                      value={formatCurrency(d.todayAdvance)}
                    />
                    <Cell
                      label="Total Used"
                      value={formatCurrency(d.totalUsed)}
                    />
                    <Cell
                      label="Settled"
                      value={formatCurrency(d.totalSettled)}
                    />
                  </View>
                </View>
                <View style={styles.actionsRow}>
                  <Pressable
                    testID={`btn-give-driver-advance-${d.driverId}`}
                    onPress={() =>
                      setAdvanceModal({
                        kind: "driver",
                        targetId: d.driverId,
                        name: d.driver.name,
                      })
                    }
                    style={({ pressed }) => [
                      styles.actionBtn,
                      styles.actionBtnPrimary,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons name="add-circle" size={14} color="#FFFFFF" />
                    <Text style={styles.actionBtnText}>Give Advance</Text>
                  </Pressable>
                  {/* "Settle Paid" removed per client request — replaced
                      by "View Details" (same slot, same secondary style),
                      the single navigation trigger into the driver's
                      Advance Details page. Always enabled. */}
                  <Pressable
                    testID={`btn-view-driver-${d.driverId}`}
                    onPress={() =>
                      router.push(
                        `/supervisor-balance/${d.driverId}?type=driver`,
                      )
                    }
                    style={({ pressed }) => [
                      styles.actionBtn,
                      styles.actionBtnSecondary,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="eye-outline"
                      size={14}
                      color={colors.brandPrimary}
                    />
                    <Text
                      style={[
                        styles.actionBtnText,
                        { color: colors.brandPrimary },
                      ]}
                    >
                      View Details
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))}
          </>
          )
        ) : null}
      </ScrollView>
      <AdvanceModal
        state={advanceModal}
        onClose={() => setAdvanceModal(null)}
        onSaved={() => {
          setAdvanceModal(null);
          load();
        }}
      />
      <SettleModal
        state={settleModal}
        onClose={() => setSettleModal(null)}
        onSaved={() => {
          setSettleModal(null);
          load();
        }}
      />
    </View>
  );
}

function SummaryCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: string;
}) {
  return (
    <View style={styles.summaryCell}>
      <View style={styles.summaryDotRow}>
        <View style={[styles.summaryDot, { backgroundColor: tone }]} />
        <Text style={styles.summaryCellLbl}>{label}</Text>
      </View>
      {/* One line always — long amounts shrink instead of wrapping. */}
      <Text
        style={styles.summaryCellVal}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.65}
      >
        {value}
      </Text>
    </View>
  );
}
function Cell({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.cell}>
      <Text style={styles.cellLbl}>{label}</Text>
      <Text
        style={styles.cellVal}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {value}
      </Text>
    </View>
  );
}

// -------- Date input helpers --------
function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function toIso(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function parseIso(v: string): Date {
  const m = v?.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return new Date();
  const d = new Date(
    parseInt(m[1], 10),
    parseInt(m[2], 10) - 1,
    parseInt(m[3], 10),
  );
  return isNaN(d.getTime()) ? new Date() : d;
}
function toDisplay(v: string): string {
  const d = parseIso(v);
  return `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`;
}

/**
 * Compact date input designed for the Advance / Settle modals. Renders a
 * tap-to-open native picker on Android, an inline spinner on iOS, and a
 * native `<input type="date">` on the web preview so the same YYYY-MM-DD
 * value flows through in every environment.
 */
function DateInput({
  value,
  onChange,
  testID,
}: {
  value: string;
  onChange: (v: string) => void;
  testID?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = parseIso(value);

  if (Platform.OS === "web") {
    // The transparent native input overlays the row and opens the
    // browser calendar on tap; the visible text always shows DD/MM/YYYY.
    return (
      <View style={modalStyles.dateWrap}>
        <Text style={modalStyles.dateText}>{toDisplay(value)}</Text>
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
        {/* @ts-ignore React Native Web accepts native <input> */}
        <input
          data-testid={testID}
          type="date"
          value={value}
          onChange={(e: any) => {
            if (e?.target?.value) onChange(e.target.value);
          }}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            width: "100%",
            height: "100%",
            opacity: 0,
            cursor: "pointer",
            border: "none",
            padding: 0,
            margin: 0,
          }}
        />
      </View>
    );
  }

  const handleChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === "android") setOpen(false);
    if (event.type === "dismissed") {
      if (Platform.OS === "ios") setOpen(false);
      return;
    }
    if (selected) onChange(toIso(selected));
  };

  return (
    <View>
      <Pressable
        testID={testID}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          modalStyles.dateWrap,
          pressed && { opacity: 0.85 },
        ]}
      >
        <Text style={modalStyles.dateText}>{toDisplay(value)}</Text>
        <Ionicons name="calendar-outline" size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <DateTimePicker
          value={current}
          mode="date"
          display={Platform.OS === "ios" ? "spinner" : "default"}
          onChange={handleChange}
        />
      ) : null}
      {Platform.OS === "ios" && open ? (
        <Pressable onPress={() => setOpen(false)} style={modalStyles.iosDone}>
          <Text style={modalStyles.iosDoneText}>Done</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Simplified Give Advance popup (Oct 2026): 4 inputs only — Amount,
    Date, Given By (free text) and Payment Method. */
function AdvanceModal({
  state,
  onClose,
  onSaved,
}: {
  state: {
    kind: "supervisor" | "driver";
    targetId: string;
    name: string;
  } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [amount, setAmount] = useState("");
  const [amountErr, setAmountErr] = useState<string | undefined>(undefined);
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>("Cash");
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  // Simplified Give Advance popup (client rule, Oct 2026) — exactly 4
  // inputs: Amount, Date, Given By (free-text, NOT a dropdown) and
  // Payment Method. No note / UPI-reference fields.
  const [givenBy, setGivenBy] = useState("");
  const [picker, setPicker] = useState<"method" | null>(null);
  // UPI direct-pay (client feature, Oct 2026): when the method is
  // PhonePe / Google Pay and the driver has a UPI ID on their profile,
  // the sheet shows a "Pay via <app>" button that fires a pre-filled
  // UPI intent. The record is still saved manually below — UPI apps
  // don't return a success result to us.
  const [driverUpiId, setDriverUpiId] = useState<string | null>(null);
  const [upiSent, setUpiSent] = useState(false);
  const [upiBusy, setUpiBusy] = useState(false);
  useLoadingPopup(upiBusy, "Opening UPI app...");
  const [showQr, setShowQr] = useState(false);
  // ── Smart payment-confirm flow (client request, Oct 2026) ──
  // Direct UPI gives NO success callback, so true auto-detection is
  // impossible without a payment gateway. What we CAN detect: the user
  // leaving for a UPI app and coming back (AppState). On return we ask
  // for a one-tap confirm; 30s with no signal → "Payment Pending".
  // The QR hides ONLY on confirm, and the record saves exactly once.
  type PayPhase = "idle" | "paying" | "confirm" | "pending" | "paid";
  const [payPhase, setPayPhase] = useState<PayPhase>("idle");
  const payTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const payAttemptAtRef = useRef(0);
  const paySavedRef = useRef(false);
  const startPayWindow = useCallback(() => {
    payAttemptAtRef.current = Date.now();
    setPayPhase("paying");
    if (payTimerRef.current) clearTimeout(payTimerRef.current);
    payTimerRef.current = setTimeout(() => {
      setPayPhase((p) => (p === "paying" ? "pending" : p));
    }, 30000);
  }, []);
  // Returning to the app during an active pay window → ask to confirm.
  // The 3s floor stops instant app-switch flickers from prompting.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => {
      if (st !== "active") return;
      setPayPhase((p) =>
        p === "paying" && Date.now() - payAttemptAtRef.current >= 3000
          ? "confirm"
          : p,
      );
    });
    return () => sub.remove();
  }, []);
  useEffect(
    () => () => {
      if (payTimerRef.current) clearTimeout(payTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    if (state) {
      setAmount("");
      setAmountErr(undefined);
      setDate(new Date().toISOString().slice(0, 10));
      setMethod("Cash");
      setGivenBy("");
      setPicker(null);
      setUpiSent(false);
      setUpiBusy(false);
      setShowQr(false);
      setPayPhase("idle");
      paySavedRef.current = false;
      if (payTimerRef.current) clearTimeout(payTimerRef.current);
      setDriverUpiId(null);
      if (state.kind === "driver") {
        let alive = true;
        listDrivers()
          .then((list) => {
            if (!alive) return;
            const d = list.find((x) => x.id === state.targetId);
            setDriverUpiId(d?.upiId || null);
          })
          .catch(() => {});
        return () => {
          alive = false;
        };
      }
    }
  }, [state]);
  // Preserve the in-progress advance across App Lock / process death
  // (client request, Oct 2026). Keyed per payee so a draft for one
  // driver never leaks into another's sheet.
  const advanceDraft = useFormDraft(
    `give-advance:${state?.kind || "none"}:${state?.targetId || "none"}`,
    { amount, date, method, givenBy },
    (d) => {
      if (d.amount !== undefined) setAmount(String(d.amount));
      if (d.date !== undefined) setDate(String(d.date));
      if (d.method !== undefined)
        setMethod(d.method as (typeof PAYMENT_METHODS)[number]);
      if (d.givenBy !== undefined) setGivenBy(String(d.givenBy));
    },
    { enabled: !!state },
  );
  const amtNum = parseFloat(amount) || 0;
  // Unique reference in the transaction note so the payment can be
  // matched against the UPI/bank statement and duplicates spotted:
  // ADV-<driver>-<date>-<amount>. Shared by the intent AND the QR.
  const upiNote = `ADV-${state?.name || ""}-${date}-${amtNum.toFixed(2)}`.slice(0, 80);
  const upiLaunch = async () => {
    if (!driverUpiId || !(amtNum > 0) || upiBusy) return;
    setUpiBusy(true);
    try {
      // Suppress App Lock for the hand-off — switching to the UPI app
      // is a trusted transition (same convention as the camera/map
      // pickers), so returning within 60s must not slam the PIN
      // keypad in front of the payment-confirm banner.
      const ok = await withAppLockSuppressed(() =>
        openUpiPayment(
          method === "PhonePe" ? "phonepe" : "gpay",
          { vpa: driverUpiId, name: state!.name, amount: amtNum, note: upiNote },
        ),
      );
      if (ok) {
        setUpiSent(true);
        startPayWindow();
      } else {
        toast.show(
          "No UPI app found — install PhonePe / Google Pay or pay manually.",
          "error",
        );
      }
    } finally {
      setUpiBusy(false);
    }
  };
  const copyVpa = async () => {
    if (!driverUpiId) return;
    await Clipboard.setStringAsync(driverUpiId);
    toast.show(`Copied UPI ID: ${driverUpiId}`, "success");
  };
  const submit = async () => {
    // Duplicate-save guard — the UPI confirm path and the Give Advance
    // button both land here, and a payment must be recorded EXACTLY
    // once (client rule, Oct 2026).
    if (paySavedRef.current) return;
    const a = parseFloat(amount);
    if (!a || a <= 0) {
      // In-popup ONLY: show the red banner at the top of the modal +
      // the inline red text under the field + a red border on the
      // input. Do NOT fire a global toast — Android Modals hide the
      // toast layer behind the popup which looks broken and creates
      // a duplicate of the same message inside vs behind the popup.
      const msg = !amount.trim()
        ? "Please enter an advance amount"
        : "Amount must be greater than 0";
      setAmountErr(msg);
      return;
    }
    const giver = givenBy.trim();
    paySavedRef.current = true;
    setSaving(true);
    try {
      if (state!.kind === "driver") {
        await addDriverAdvance(state!.targetId, a, {
          date,
          paymentMethod: method,
          givenBy: giver || undefined,
        });
      } else {
        await addSupervisorAdvance(state!.targetId, a, {
          date,
          paymentMethod: method,
          givenBy: giver || undefined,
        });
      }
      toast.show(
        `Advance added successfully  ${formatCurrency(a)} ${method}`,
        "success",
      );
      advanceDraft.clear();
      onSaved();
    } catch (err) {
      // Real failure — release the guard so the user can retry.
      paySavedRef.current = false;
      throw err;
    } finally {
      setSaving(false);
    }
  };
  // User confirmed the UPI payment succeeded → hide the QR immediately
  // and save the record exactly once (the guard lives in submit).
  const markPaid = async () => {
    if (paySavedRef.current) return;
    setPayPhase("paid");
    setShowQr(false);
    if (payTimerRef.current) clearTimeout(payTimerRef.current);
    await submit();
  };
  return (
    // Bottom-sheet modal (Oct 2026 client request): slides up from the
    // bottom edge, rounded TOP corners, clean white card, grabber
    // handle, dimmed backdrop tap-to-dismiss. Content is unchanged —
    // the same 4 inputs (Amount / Date / Given By / Payment Method).
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      transparent
      animationType="slide"
      visible={!!state}
      onRequestClose={onClose}
    >
      <View style={modalStyles.wrapSheet}>
        <Pressable
          testID="give-advance-backdrop"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <KeyboardAwareScrollView
            bottomOffset={24}
            keyboardShouldPersistTaps="handled"
            style={{ flexGrow: 0 }}
          >
            <View
              style={[
                modalStyles.cardSheet,
                { paddingBottom: Math.max(insets.bottom, spacing.md) + spacing.sm },
              ]}
            >
              <View style={modalStyles.grabber} />
            <Text style={modalStyles.title}>Give Advance</Text>
            {state ? (
              <Text style={modalStyles.hint}>
                Recording an advance for {state.name}. The amount will be
                added to their available balance immediately.
              </Text>
            ) : null}
            {amountErr ? (
              <View style={modalStyles.errBanner}>
                <Text style={modalStyles.errBannerIcon}>⚠️</Text>
                <Text style={modalStyles.errBannerText}>{amountErr}</Text>
              </View>
            ) : null}
            <Text style={modalStyles.lbl}>Advance Payment Amount</Text>
            <View
              style={[
                modalStyles.inputWrap,
                amountErr
                  ? { borderColor: colors.error, borderWidth: 1.5 }
                  : null,
              ]}
            >
              <Text style={modalStyles.currencyIcon}>₹</Text>
              <TextInput
                testID="give-advance-amount"
                placeholder="Enter Amount"
                placeholderTextColor={colors.muted}
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={(t) => {
                  setAmount(t);
                  if (amountErr) setAmountErr(undefined);
                }}
                style={modalStyles.inputFlex}
              />
            </View>
            {/* Inline text under the input intentionally removed — the
                red banner at the top of the popup + the red border on
                the input are enough. Repeating the same message a third
                time here just looks noisy. */}
            <Text style={modalStyles.lbl}>Date</Text>
            <DateInput
              testID="give-advance-date"
              value={date}
              onChange={setDate}
            />
            {/* Given By — free-text input per client rule (Oct 2026):
                the user TYPES who handed over the cash; no dropdown,
                no "Other" flow, no option list. */}
            <Text style={modalStyles.lbl}>Given By / Paid By</Text>
            <View style={modalStyles.inputWrap}>
              <Ionicons
                name="person-outline"
                size={18}
                color={colors.muted}
                style={modalStyles.inputIcon}
              />
              <TextInput
                testID="give-advance-givenby"
                placeholder="Enter who gave the advance"
                placeholderTextColor={colors.muted}
                value={givenBy}
                onChangeText={setGivenBy}
                // Free-text name — regular weight (amount stays 600).
                style={[modalStyles.inputFlex, { fontWeight: "400" }]}
              />
            </View>
            <Text style={modalStyles.lbl}>Payment Method</Text>
            <Pressable
              testID="give-advance-method"
              onPress={() => setPicker(picker === "method" ? null : "method")}
              style={modalStyles.inputWrap}
            >
              <Ionicons
                name={METHOD_ICONS[method] || "card-outline"}
                size={18}
                color={colors.muted}
                style={modalStyles.inputIcon}
              />
              <Text style={modalStyles.inputFlex} numberOfLines={1}>
                {method || "Select payment method"}
              </Text>
              <Ionicons
                name={picker === "method" ? "chevron-up" : "chevron-down"}
                size={18}
                color={colors.muted}
              />
            </Pressable>
            {picker === "method" ? (
              <View style={modalStyles.optionList}>
                {PAYMENT_METHODS.map((m) => (
                  <Pressable
                    key={m}
                    testID={`advance-method-${m}`}
                    onPress={() => {
                      setMethod(m);
                      setPicker(null);
                    }}
                    style={[
                      modalStyles.optionRow,
                      method === m && modalStyles.optionRowActive,
                    ]}
                  >
                    <Ionicons
                      name={METHOD_ICONS[m]}
                      size={16}
                      color={
                        method === m ? colors.brandPrimary : colors.muted
                      }
                    />
                    <Text
                      style={[
                        modalStyles.optionText,
                        method === m && modalStyles.optionTextActive,
                      ]}
                    >
                      {m}
                    </Text>
                    {method === m ? (
                      <Ionicons
                        name="checkmark"
                        size={16}
                        color={colors.brandPrimary}
                      />
                    ) : null}
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* UPI direct-pay strip — shown only when the method is
                PhonePe / Google Pay. Fires a pre-filled UPI intent to
                the driver's saved UPI ID; the record itself is still
                saved with the Give Advance button below (UPI apps do
                not return a success result to us). */}
            {state &&
            state.kind === "driver" &&
            (method === "PhonePe" || method === "Google Pay") ? (
              driverUpiId ? (
                <View style={modalStyles.upiCard}>
                  <View style={modalStyles.upiRow}>
                    <Ionicons
                      name="phone-portrait-outline"
                      size={16}
                      color={colors.brandPrimary}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={modalStyles.upiTitle}>
                        Pay {state.name} directly
                      </Text>
                      <Text style={modalStyles.upiVpa}>{driverUpiId}</Text>
                    </View>
                    {/* Copy the VPA — pasting the UPI ID inside GPay /
                        PhonePe always works even when the direct
                        deep-link payment is declined for security. */}
                    <Pressable
                      testID="give-advance-upi-copy"
                      onPress={copyVpa}
                      hitSlop={10}
                      style={({ pressed }) => [
                        modalStyles.upiCopyBtn,
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <Ionicons
                        name="copy-outline"
                        size={14}
                        color={colors.brandPrimary}
                      />
                      <Text style={modalStyles.upiCopyText}>Copy</Text>
                    </Pressable>
                  </View>
                  <Pressable
                    testID="give-advance-upi-pay"
                    onPress={upiLaunch}
                    disabled={upiBusy || !(amtNum > 0)}
                    style={({ pressed }) => [
                      modalStyles.upiPayBtn,
                      pressed && { opacity: 0.85 },
                      !(amtNum > 0) && { opacity: 0.45 },
                    ]}
                  >
                    <Ionicons name="arrow-up-circle" size={16} color="#FFFFFF" />
                    <Text style={modalStyles.upiPayText}>
                      {upiSent
                          ? "Re-open UPI app"
                          : `Pay via ${method}`}
                    </Text>
                  </Pressable>
                  {upiSent ? (
                    <Text style={modalStyles.upiHint}>
                      Complete the payment in the UPI app, then come back
                      and tap Give Advance below to record it.{"\n"}If the
                      app declines the payment for security reasons
                      (a GPay/PhonePe anti-fraud rule for deep-link
                      payments — not an app bug), scan the QR or paste
                      the copied UPI ID inside the app instead.
                    </Text>
                  ) : null}
                  {/* Payment-confirm prompts. Direct UPI has NO success
                      callback, so after the user returns from the UPI
                      app we ask once; 30s silent → Pending banner. The
                      QR stays visible until an explicit "Paid" confirm
                      (markPaid hides it and saves exactly once). */}
                  {payPhase === "confirm" ? (
                    <View
                      style={[
                        modalStyles.payBanner,
                        {
                          backgroundColor: colors.successBg,
                          borderColor: colors.success,
                        },
                      ]}
                    >
                      <Text style={modalStyles.payBannerTitle}>
                        Did the payment of {formatCurrency(amtNum)} succeed?
                      </Text>
                      <Text style={modalStyles.payBannerSub}>
                        Confirm only if the UPI app showed Success.
                      </Text>
                      <View style={modalStyles.payBannerRow}>
                        <Pressable
                          testID="give-advance-upi-paid"
                          onPress={markPaid}
                          disabled={saving}
                          style={({ pressed }) => [
                            modalStyles.payBannerBtn,
                            { backgroundColor: colors.success },
                            pressed && { opacity: 0.85 },
                          ]}
                        >
                          <Text style={modalStyles.payBannerBtnText}>
                            ✓ Yes, Paid — Save
                          </Text>
                        </Pressable>
                        <Pressable
                          testID="give-advance-upi-notyet"
                          onPress={startPayWindow}
                          style={({ pressed }) => [
                            modalStyles.payBannerBtn,
                            modalStyles.payBannerBtnGhost,
                            pressed && { opacity: 0.8 },
                          ]}
                        >
                          <Text style={modalStyles.payBannerBtnGhostText}>
                            Not yet
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                  {payPhase === "pending" ? (
                    <View
                      style={[
                        modalStyles.payBanner,
                        { backgroundColor: "#FEF3C7", borderColor: colors.warning },
                      ]}
                    >
                      <Text style={modalStyles.payBannerTitle}>
                        ⏳ Payment Pending – Check Status
                      </Text>
                      <Text style={modalStyles.payBannerSub}>
                        Check the UPI app or bank SMS. Tap I&apos;ve Paid
                        only after you see Success there.
                      </Text>
                      <View style={modalStyles.payBannerRow}>
                        <Pressable
                          testID="give-advance-upi-paid"
                          onPress={markPaid}
                          disabled={saving}
                          style={({ pressed }) => [
                            modalStyles.payBannerBtn,
                            { backgroundColor: colors.success },
                            pressed && { opacity: 0.85 },
                          ]}
                        >
                          <Text style={modalStyles.payBannerBtnText}>
                            I&apos;ve Paid — Save
                          </Text>
                        </Pressable>
                        <Pressable
                          testID="give-advance-upi-notyet"
                          onPress={startPayWindow}
                          style={({ pressed }) => [
                            modalStyles.payBannerBtn,
                            modalStyles.payBannerBtnGhost,
                            pressed && { opacity: 0.8 },
                          ]}
                        >
                          <Text style={modalStyles.payBannerBtnGhostText}>
                            Not Yet
                          </Text>
                        </Pressable>
                      </View>
                    </View>
                  ) : null}
                  {/* QR alternative — scanning bypasses the payment
                      app's deep-link security block entirely. */}
                  <Pressable
                    testID="give-advance-upi-qr-toggle"
                    onPress={() => {
                      // Showing the QR starts the 30s payment window —
                      // scanning means leaving for a UPI app, so the
                      // return is detectable via AppState.
                      if (!showQr && payPhase === "idle") startPayWindow();
                      setShowQr(!showQr);
                    }}
                    style={({ pressed }) => [
                      modalStyles.upiQrToggle,
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <Ionicons
                      name="qr-code-outline"
                      size={15}
                      color={colors.brandPrimary}
                    />
                    <Text style={modalStyles.upiQrToggleText}>
                      {showQr ? "Hide UPI QR" : "Show UPI QR"}
                    </Text>
                  </Pressable>
                  {showQr ? (
                    amtNum > 0 ? (
                      <View style={modalStyles.upiQrWrap}>
                        <QRCode
                          value={buildUpiUrl({
                            vpa: driverUpiId,
                            name: state.name,
                            amount: amtNum,
                            note: upiNote,
                          })}
                          size={180}
                          backgroundColor="#FFFFFF"
                          color={colors.onSurface}
                        />
                        <Text style={modalStyles.upiQrHint}>
                          Scan with any UPI app — {formatCurrency(amtNum)}
                        </Text>
                      </View>
                    ) : (
                      <Text style={modalStyles.upiHint}>
                        Enter the amount first to generate the QR.
                      </Text>
                    )
                  ) : null}
                </View>
              ) : (
                <Text style={modalStyles.upiMissing}>
                  No UPI ID saved for this driver — add it from Edit
                  Driver to pay directly from here.
                </Text>
              )
            ) : null}
            <View style={modalStyles.actions}>
              <Pressable
                onPress={onClose}
                style={[modalStyles.btn, modalStyles.btnGhost]}
              >
                <Text style={modalStyles.btnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="give-advance-ok"
                disabled={saving}
                onPress={submit}
                style={[
                  modalStyles.btn,
                  modalStyles.btnPrimary,
                ]}
              >
                <Text style={modalStyles.btnText}>
                  {"Give Advance"}
                </Text>
              </Pressable>
            </View>
          </View>
          </KeyboardAwareScrollView>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

const PAYMENT_METHODS = [
  "Cash",
  "PhonePe",
  "Google Pay",
  "Paytm",
  "UPI Scan",
  "Bank Transfer",
  "Other",
] as const;

/** Leading icon per payment method in the Give Advance dropdown. */
const METHOD_ICONS = {
  Cash: "cash-outline",
  PhonePe: "phone-portrait-outline",
  "Google Pay": "logo-google",
  Paytm: "wallet-outline",
  "UPI Scan": "qr-code-outline",
  "Bank Transfer": "business-outline",
  Other: "ellipsis-horizontal-outline",
} as const;

function SettleModal({
  state,
  onClose,
  onSaved,
}: {
  state: {
    kind: "supervisor" | "driver";
    targetId: string;
    name: string;
    currentBalance: number;
  } | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [customAmount, setCustomAmount] = useState(false);
  const [amount, setAmount] = useState("");
  const [receivedBy, setReceivedBy] = useState("");
  const [method, setMethod] = useState("Cash");
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [saving, setSaving] = useState(false);
  const [amountErr, setAmountErr] = useState<string | undefined>(undefined);

  // Reset defaults whenever we (re)open with a new target.
  useEffect(() => {
    if (state) {
      setCustomAmount(false);
      setAmount(String(state.currentBalance || ""));
      setReceivedBy("");
      setMethod("Cash");
      setDate(new Date().toISOString().slice(0, 10));
      setAmountErr(undefined);
    }
  }, [state]);

  const shownAmount = customAmount
    ? amount
    : String(state?.currentBalance || "");
  const effective = parseFloat(shownAmount);

  const submit = async () => {
    if (!state) return;
    if (!effective || effective <= 0) {
      const msg = !shownAmount.trim()
        ? "Please enter a settlement amount"
        : "Amount must be greater than 0";
      // In-popup only, no global toast — Android Modals hide the toast
      // layer behind the popup and it looks like a duplicate leak.
      setAmountErr(msg);
      return;
    }
    setSaving(true);
    try {
      if (state.kind === "driver") {
        await addDriverSettlement(state.targetId, effective, {
          receivedBy: receivedBy.trim() || undefined,
          paymentMethod: method,
          note: receivedBy.trim()
            ? `${method} settled by ${receivedBy.trim()}`
            : `${method} settled`,
          date,
        });
      } else {
        await addSupervisorSettlement(state.targetId, effective, {
          receivedBy: receivedBy.trim() || undefined,
          paymentMethod: method,
          note: receivedBy.trim()
            ? `${method} settled by ${receivedBy.trim()}`
            : `${method} settled`,
          date,
        });
      }
      toast.show(
        `Settlement payment saved successfully  ${formatCurrency(effective)} ${method}`,
        "success",
      );
      onSaved();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      transparent
      animationType="fade"
      visible={!!state}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={modalStyles.wrap}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={24} keyboardShouldPersistTaps="handled">
          <View style={modalStyles.card}>
            <Text style={modalStyles.title}>Settle Paid</Text>
            {state ? (
              <Text style={modalStyles.hint}>
                Record cash / payment received from {state.name}. Current
                balance: {formatCurrency(state.currentBalance)}. Any leftover
                stays in their advance.
              </Text>
            ) : null}
            {amountErr ? (
              <View style={modalStyles.errBanner}>
                <Text style={modalStyles.errBannerIcon}>⚠️</Text>
                <Text style={modalStyles.errBannerText}>{amountErr}</Text>
              </View>
            ) : null}
            <Text style={modalStyles.lbl}>Amount</Text>
            <TextInput
              testID="settle-amount-main"
              placeholder="Amount"
              placeholderTextColor={colors.muted}
              keyboardType="decimal-pad"
              editable={customAmount}
              value={shownAmount}
              onChangeText={(t) => {
                setAmount(t);
                if (amountErr) setAmountErr(undefined);
              }}
              style={[
                modalStyles.input,
                !customAmount && { backgroundColor: colors.surfaceSecondary },
              ]}
            />
            <Pressable
              testID="settle-custom-toggle"
              onPress={() => setCustomAmount((v) => !v)}
              style={modalStyles.checkboxRow}
            >
              <View
                style={[
                  modalStyles.checkbox,
                  customAmount && modalStyles.checkboxOn,
                ]}
              >
                {customAmount ? (
                  <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                ) : null}
              </View>
              <Text style={modalStyles.checkboxLabel}>Custom Amount</Text>
            </Pressable>
            <Text style={modalStyles.lbl}>Who Received (optional)</Text>
            <TextInput
              testID="settle-received-by"
              placeholder="Enter Name"
              placeholderTextColor={colors.muted}
              value={receivedBy}
              onChangeText={setReceivedBy}
              // Free-text name — regular weight (amount stays 600).
              style={[modalStyles.input, { fontWeight: "400" }]}
            />
            <Text style={modalStyles.lbl}>Date</Text>
            <DateInput
              testID="settle-date"
              value={date}
              onChange={setDate}
            />
            <Text style={modalStyles.lbl}>Payment Type</Text>
            <View style={modalStyles.methodRow}>
              {PAYMENT_METHODS.map((m) => (
                <Pressable
                  key={m}
                  testID={`settle-method-${m}`}
                  onPress={() => setMethod(m)}
                  style={[
                    modalStyles.methodBtn,
                    method === m && modalStyles.methodBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      modalStyles.methodText,
                      method === m && modalStyles.methodTextActive,
                    ]}
                  >
                    {m}
                  </Text>
                </Pressable>
              ))}
            </View>
            <View style={modalStyles.actions}>
              <Pressable
                onPress={onClose}
                style={[modalStyles.btn, modalStyles.btnGhost]}
              >
                <Text style={modalStyles.btnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="settle-paid"
                disabled={saving}
                onPress={submit}
                style={[
                  modalStyles.btn,
                  modalStyles.btnPrimary,
                ]}
              >
                <Text style={modalStyles.btnText}>
                  {"Paid"}
                </Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: spacing.sm,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  sectionCountPill: {
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionCountText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  errorCard: {
    padding: spacing.md,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: "#DC2626",
    backgroundColor: "#FEF2F2",
  },
  errorTitle: {
    color: "#991B1B",
    fontWeight: "900",
    fontSize: 13,
    letterSpacing: 0.3,
    marginBottom: 4,
  },
  errorMsg: {
    color: "#7F1D1D",
    fontSize: 12,
    lineHeight: 16,
    marginBottom: 6,
  },
  errorRetry: {
    color: "#DC2626",
    fontWeight: "800",
    fontSize: 12,
  },
  summaryCard: {
    backgroundColor: colors.surface,
    padding: spacing.lg,
    borderRadius: radius.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    // Soft elevation instead of loud brand color to make the card
    // feel calm and premium on light backgrounds.
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  summaryLbl: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  summaryAmt: {
    fontSize: 25,
    fontWeight: "900",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
    marginTop: 4,
    marginBottom: 14,
    letterSpacing: -0.5,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  summaryGrid: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  summaryCell: {
    flex: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
  summaryDotRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  summaryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  summaryCellLbl: {
    fontSize: 9,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  summaryCellVal: {
    color: colors.onSurface,
    fontSize: 12,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
    letterSpacing: -0.2,
  },
  summaryCellDivider: {
    width: 1,
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  card: {
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  cardHealthy: {},
  cardMuted: {
    backgroundColor: colors.surfaceSecondary,
  },
  cardDanger: {
    borderColor: colors.danger,
    backgroundColor: "#FEE2E2",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 8,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    fontWeight: "900",
    color: colors.brandPrimary,
    fontSize: 14,
  },
  name: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
  },
  role: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  cardBigRow: {
    flexDirection: "row",
  },
  bigLbl: {
    fontSize: 10,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  bigAmt: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.brandPrimary,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  grid: {
    marginTop: 8,
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "50%",
    paddingVertical: 4,
  },
  cellLbl: {
    fontSize: 9,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  cellVal: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  empty: {
    padding: spacing.xl,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    marginBottom: 4,
  },
  emptyText: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    marginBottom: 12,
  },
  emptyBtn: {
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  emptyBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
  actionsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  actionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  actionBtnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  actionBtnSecondary: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  actionBtnText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
  },
});

const modalStyles = StyleSheet.create({
  wrap: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  // Bottom-sheet host (Give Advance): sheet pinned to the bottom edge,
  // backdrop dims the page behind it.
  wrapSheet: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.55)",
    justifyContent: "flex-end",
  },
  cardSheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    gap: 8,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.sm,
  },
  // UPI direct-pay strip inside the Give Advance sheet.
  upiCard: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    gap: 10,
  },
  upiRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  upiTitle: { fontSize: 13, fontWeight: "800", color: colors.onSurface },
  upiVpa: { fontSize: 12, color: colors.muted, marginTop: 1 },
  upiPayBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.md,
    paddingVertical: 11,
  },
  upiPayText: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  upiHint: { fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  upiMissing: { fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  upiCopyBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  upiCopyText: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary },
  upiQrToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 8,
  },
  upiQrToggleText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  upiQrWrap: {
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  upiQrHint: { fontSize: 12, fontWeight: "700", color: colors.onSurface },
  // Payment-confirm / pending banners inside the UPI card.
  payBanner: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 6,
  },
  payBannerTitle: { fontSize: 13, fontWeight: "800", color: colors.onSurface },
  payBannerSub: { fontSize: 11.5, color: colors.muted, lineHeight: 16 },
  payBannerRow: { flexDirection: "row", gap: spacing.sm, marginTop: 4 },
  payBannerBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  payBannerBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800" },
  payBannerBtnGhost: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  payBannerBtnGhostText: {
    color: colors.onSurface,
    fontSize: 13,
    fontWeight: "700",
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  hint: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 17,
    marginBottom: 4,
  },
  lbl: {
    // Match the Add Trip form: darker uppercase label sitting close to
    // the input for a stronger visual hierarchy.
    fontSize: 12,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginTop: 14,
    marginBottom: 6,
  },
  input: {
    // Rounded outlined input matching Add Trip: white background,
    // subtle border, generous padding.
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: 15,
    // Semibold — this style serves the settle AMOUNT entry; the
    // free-text "Who Received" field overrides to 400 inline.
    fontWeight: "600",
    color: colors.onSurface,
    backgroundColor: colors.surface,
    marginTop: 0,
  },
  inlineErr: {
    marginTop: 6,
    fontSize: 12,
    fontWeight: "800",
    color: colors.error,
  },
  errBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: "#FEE2E2",
    borderWidth: 1.5,
    borderColor: colors.error,
  },
  errBannerIcon: {
    fontSize: 16,
  },
  errBannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: colors.error,
    letterSpacing: 0.1,
  },
  dateWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    backgroundColor: colors.surface,
    marginTop: 0,
  },
  dateText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    fontVariant: ["tabular-nums"],
  },
  iosDone: {
    alignSelf: "flex-end",
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    marginTop: 4,
  },
  iosDoneText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 14,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
    marginBottom: 4,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  checkboxLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  methodRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 0,
  },
  methodBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  methodBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  methodText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.muted,
  },
  methodTextActive: {
    color: colors.brandPrimary,
    fontWeight: "900",
  },
  // Give Advance popup (Oct 2026 mockup): bordered row that holds a
  // leading icon + the actual TextInput / selected value.
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
  },
  inputIcon: {
    marginRight: 10,
  },
  currencyIcon: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.muted,
    marginRight: 10,
  },
  hashIcon: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.muted,
    marginRight: 10,
  },
  inputFlex: {
    flex: 1,
    paddingVertical: 14,
    fontSize: 15,
    // Semibold — this style serves the advance AMOUNT entry (and the
    // payment-method display text); the free-text "Given By" field
    // overrides to 400 inline.
    fontWeight: "600",
    color: colors.onSurface,
  },
  optionList: {
    marginTop: 6,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
  },
  optionRowActive: {
    backgroundColor: colors.brandTertiary,
  },
  optionText: {
    flex: 1,
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
  },
  optionTextActive: {
    color: colors.brandPrimary,
    fontWeight: "900",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
  },
  btn: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  btnGhost: {
    backgroundColor: colors.surfaceSecondary,
  },
  btnGhostText: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.muted,
  },
  btnPrimary: {
    backgroundColor: colors.brandPrimary,
  },
  btnText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
});
