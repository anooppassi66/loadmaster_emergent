import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { emojiToIonicon } from "../src/emojiIcon";
import { Modal } from "../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { commitSignIn } from "../src/store";
import { fullResync } from "../src/sync";
import { setSessionToken } from "../src/sessionToken";
import type { User } from "../src/types";
import { api, apiGetSubscriptionPlans, apiSignIn, plansForBiz, setApiSession, type SubPlanInfo } from "../src/api";
import { fmtRupees, planValidity } from "../src/PlanPickerSheet";
import { RegisterPaymentSheet } from "../src/RegisterPaymentSheet";
import { useLoadingPopup } from "../src/globalLoading";
import { getPendingRegistration, setPendingRegistration } from "../src/pendingRegistration";

// LoadMaster brand literals — identical in every theme.
const LM_NAVY = "#1A365D";
const LM_AMBER = "#F59E0B";

type BizType = "vehicle_owner" | "material_supplier" | "both";
const BIZ_TYPES: { key: BizType; label: string; icon: string }[] = [
  { key: "vehicle_owner", label: "Vehicle Owner", icon: "🚛" },
  { key: "material_supplier", label: "Material Supplier", icon: "🏗️" },
  { key: "both", label: "Vehicle Owner + Material Supplier", icon: "🚛" },
];
const bizLabel = (k?: string | null) => BIZ_TYPES.find((b) => b.key === k)?.label || "—";

type Profile = {
  status: string;
  trialUsed?: boolean;
  name?: string;
  businessName?: string;
  businessType?: string;
  requestedPlan?: string | null;
  subscriptionPlanName?: string | null;
  subscriptionStartAt?: string | null;
  subscriptionExpiresAt?: string | null;
};
type Success = { transactionId?: string | null; planName: string; startAt?: string | null; expiresAt?: string | null; amount: number };

const fmtDay = (iso?: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
};

/**
 * Registration Step 2 — choose a plan and pay (Razorpay). Step 3 — the
 * success summary. The account activates only after the server confirms
 * the payment with Razorpay (or, for a ₹0 Free Trial, on the server here).
 * Route: /register-subscription
 */
export default function RegisterSubscriptionScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const twoCol = width >= 720;
  const { refresh, markSessionUnlocked } = useAuth();
  const pending = useMemo(() => getPendingRegistration(), []);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [plans, setPlans] = useState<SubPlanInfo[]>([]);
  const [loadErr, setLoadErr] = useState("");
  const [sel, setSel] = useState("");
  const [busy, setBusy] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [success, setSuccess] = useState<Success | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  // Single popup while saving / preparing checkout. The payment sheet
  // shows its own status, and the final sign-in has its own popup.
  useLoadingPopup(busy && !payOpen && !success, editOpen ? "Saving..." : "Processing payment...");
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState<BizType | "">("");

  const load = async () => {
    if (!pending) return;
    setLoadErr("");
    try {
      const [p, r] = await Promise.all([
        api.post<Profile>("/billing/register-select", { phone: pending.phone, pin: pending.pin }),
        apiGetSubscriptionPlans(),
      ]);
      setProfile(p);
      // Free Trial is once per Gmail / phone / business — hide it when used.
      const list = plansForBiz((r.plans || []).filter((x) => x.enabled && !(p.trialUsed && x.price === 0)), p.businessType);
      setPlans(list);
      setSel((cur) =>
        list.some((x) => x.key === cur)
          ? cur
          : list.find((x) => x.key === p.requestedPlan)?.key || list.find((x) => x.recommended)?.key || list[0]?.key || "",
      );
    } catch (e: any) {
      const msg = e?.message || "Couldn't load your details";
      if (/already active/i.test(msg)) {
        toast.show("Your account is already active. Please sign in.");
        router.replace("/login");
        return;
      }
      setLoadErr(msg);
    }
  };

  useEffect(() => {
    if (!pending) {
      router.replace("/login");
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const plan = plans.find((p) => p.key === sel);
  const isFree = !!plan && plan.price === 0;

  const saveBusiness = async () => {
    if (!pending || !editName.trim() || !editType) return;
    setBusy(true);
    try {
      const p = await api.post<Profile>("/billing/register-select", {
        phone: pending.phone,
        pin: pending.pin,
        businessName: editName.trim(),
        businessType: editType,
      });
      setEditOpen(false);
      toast.success("Business details updated");
      // Always reload — a new name/type can change plans and trial eligibility.
      if (p.businessType !== profile?.businessType) setSel("");
      await load();
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save", "error");
    } finally {
      setBusy(false);
    }
  };

  const proceed = async () => {
    if (!pending || !plan || busy) return;
    setBusy(true);
    try {
      const p = await api.post<Profile>("/billing/register-select", {
        phone: pending.phone,
        pin: pending.pin,
        plan: plan.key,
      });
      if (p.status === "active") {
        // Free Trial — activated by the server.
        setSuccess({
          planName: p.subscriptionPlanName || plan.displayName,
          startAt: p.subscriptionStartAt,
          expiresAt: p.subscriptionExpiresAt,
          amount: 0,
        });
        return;
      }
      setPayOpen(true);
    } catch (e: any) {
      toast.show(e?.message || "Could not continue", "error");
    } finally {
      setBusy(false);
    }
  };

  const onPaid = async (orderId: string) => {
    setPayOpen(false);
    try {
      const r = await api.get<{ status: string; planName?: string; transactionId?: string; startAt?: string; expiresAt?: string; amount?: number }>(
        `/billing/register-status/${orderId}`,
      );
      if (r.status !== "activated") return; // never show success unless confirmed
      setSuccess({
        transactionId: r.transactionId,
        planName: r.planName || plan?.displayName || "Plan",
        startAt: r.startAt,
        expiresAt: r.expiresAt,
        amount: Number(r.amount ?? plan?.price ?? 0),
      });
    } catch {
      toast.show("Payment confirmed. Please sign in to continue.");
      router.replace("/login");
    }
  };

  const continueToApp = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const su = await apiSignIn(pending.phone, pending.pin);
      if (su?.sessionToken) {
        await setSessionToken(su.sessionToken);
        setApiSession(su.sessionToken);
        delete su.sessionToken;
      }
      await commitSignIn(su as User);
      setPendingRegistration(null);
      try {
        await fullResync();
      } catch {
        /* offline is ok */
      }
      await refresh();
      markSessionUnlocked();
      router.replace("/(tabs)");
    } catch (e: any) {
      toast.show(e?.message || "Please sign in to continue", "error");
      router.replace("/login");
    } finally {
      setBusy(false);
    }
  };

  const toLogin = () => {
    setPendingRegistration(null);
    router.replace("/login");
  };

  const first = (profile?.name || pending?.name || "").trim().split(" ")[0];

  // ---------- Step 3: success ----------
  if (success) {
    return (
      <View style={[s.root, { paddingTop: insets.top }]}>
        <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + spacing.xl }]}>
          <View style={s.wrap}>
            <Wordmark />
            <View style={s.successDisc}>
              <Ionicons name="checkmark" size={44} color="#FFFFFF" />
            </View>
            <Text style={s.successTitle} testID="rs-success-title">
              {success.amount > 0 ? "Payment Successful" : "Free Trial Activated"}
            </Text>
            <Text style={s.successSub}>
              {first ? `Thanks, ${first}! ` : ""}Your LoadMaster subscription is now active.
            </Text>
            <View style={s.card} testID="rs-success-card">
              {success.amount > 0 ? (
                <Row label="Transaction ID" value={success.transactionId || "—"} mono testID="rs-txn" />
              ) : null}
              <Row label="Plan" value={success.planName} testID="rs-plan" />
              {success.amount > 0 ? <Row label="Amount Paid" value={fmtRupees(success.amount)} /> : null}
              <Row label="Start Date" value={fmtDay(success.startAt)} testID="rs-start" />
              <Row label="Expiry Date" value={fmtDay(success.expiresAt)} testID="rs-expiry" last />
            </View>
          </View>
        </ScrollView>
        <View style={[s.bottomBar, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={s.wrapBar}>
            <Pressable testID="rs-continue" onPress={continueToApp} disabled={busy} style={({ pressed }) => [s.payBtn, pressed && { opacity: 0.9 }]}>
              <Text style={s.payText}>Continue to LoadMaster</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  }

  // ---------- Step 2: subscription ----------
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[s.scroll, { paddingBottom: insets.bottom + 180 }]}>
        <View style={s.wrap}>
          <Wordmark />
          <Text style={s.welcome} testID="rs-welcome">{first ? `Welcome, ${first}!` : "Welcome!"}</Text>
          <Text style={s.welcomeSub}>Choose a plan to activate your LoadMaster account.</Text>

          <View style={s.stepRow}>
            <Step n={1} label="Register" done />
            <View style={s.stepLine} />
            <Step n={2} label="Subscribe" active />
            <View style={s.stepLine} />
            <Step n={3} label="Start" />
          </View>

          {!profile && !loadErr ? <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} /> : null}
          {loadErr ? (
            <View style={s.card}>
              <Text style={s.errText}>{loadErr}</Text>
              <Pressable testID="rs-retry" onPress={load} style={s.linkBtn}>
                <Text style={s.linkText}>Try again</Text>
              </Pressable>
            </View>
          ) : null}

          {profile ? (
            <>
              <View style={s.card} testID="rs-biz-card">
                <View style={s.cardHead}>
                  <Text style={s.cardTitle}>Business Details</Text>
                  <Pressable
                    testID="rs-biz-edit"
                    hitSlop={10}
                    onPress={() => {
                      setEditName(profile.businessName || "");
                      setEditType((profile.businessType as BizType) || "");
                      setEditOpen(true);
                    }}
                    style={s.editBtn}
                  >
                    <Ionicons name="create-outline" size={16} color={colors.brandPrimary} />
                    <Text style={s.editText}>Edit</Text>
                  </Pressable>
                </View>
                <Row label="Business Name" value={profile.businessName || "—"} testID="rs-biz-name" />
                <Row label="Business Type" value={bizLabel(profile.businessType)} testID="rs-biz-type" last />
              </View>

              <Text style={s.section}>Choose Your Plan</Text>
              {plans.length === 0 ? (
                <Text style={s.muted}>No plans are available for this business type right now.</Text>
              ) : (
                <View style={[s.planGrid, twoCol && { flexDirection: "row", flexWrap: "wrap" }]}>
                  {plans.map((p) => {
                    const on = p.key === sel;
                    return (
                      <Pressable
                        key={p.key}
                        testID={`rs-plan-${p.key}`}
                        onPress={() => setSel(p.key)}
                        style={[s.plan, twoCol && { width: "48.5%" }, on && s.planOn]}
                      >
                        <View style={s.planTop}>
                          <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={22} color={on ? colors.brandPrimary : colors.muted} />
                          <Text style={s.planName} numberOfLines={2}>{p.displayName}</Text>
                          {p.badge || p.recommended ? (
                            <View style={s.badge}>
                              <Text style={s.badgeText}>{p.badge || "Recommended"}</Text>
                            </View>
                          ) : null}
                        </View>
                        <View style={s.priceRow}>
                          <Text style={s.price}>{p.price === 0 ? "FREE" : fmtRupees(p.price)}</Text>
                          <Text style={s.per}>{` / ${planValidity(p)}`}</Text>
                        </View>
                        {p.description ? <Text style={s.desc}>{p.description}</Text> : null}
                        {(p.features || []).slice(0, 4).map((f, i) => (
                          <View key={i} style={s.feat}>
                            <Ionicons name="checkmark-circle" size={15} color={colors.success} />
                            <Text style={s.featText}>{f}</Text>
                          </View>
                        ))}
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {plan ? (
                <View style={s.card} testID="rs-summary">
                  <Text style={[s.cardTitle, { marginBottom: spacing.sm }]}>Payment Summary</Text>
                  <Row label={`Plan Amount (${plan.displayName})`} value={fmtRupees(plan.price)} />
                  <Row label="Duration" value={planValidity(plan)} />
                  <Row label="GST" value={plan.price === 0 ? "—" : "Included"} />
                  <View style={s.totalRow}>
                    <Text style={s.totalLabel}>Total Payable</Text>
                    <Text style={s.totalValue} testID="rs-total">{fmtRupees(plan.price)}</Text>
                  </View>
                </View>
              ) : null}

              <Pressable testID="rs-to-login" onPress={toLogin} style={s.linkBtn}>
                <Text style={[s.linkText, { color: colors.muted }]}>Back to Login</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      </ScrollView>

      {profile && plan ? (
        <View style={[s.bottomBar, { paddingBottom: insets.bottom + spacing.md }]}>
          <View style={s.wrapBar}>
            <Pressable
              testID="rs-proceed"
              onPress={proceed}
              disabled={busy}
              style={({ pressed }) => [s.payBtn, busy && { opacity: 0.6 }, pressed && { opacity: 0.9 }]}
            >
              <Ionicons name={isFree ? "rocket-outline" : "lock-closed"} size={18} color="#FFFFFF" />
              <Text style={s.payText}>{isFree ? "START FREE TRIAL" : `PROCEED TO PAY ${fmtRupees(plan.price)}`}</Text>
            </Pressable>
            {!isFree ? <Text style={s.secure}>Secure payment by Razorpay · UPI, Cards, Net Banking</Text> : null}
          </View>
        </View>
      ) : null}

      {pending ? (
        <RegisterPaymentSheet
          visible={payOpen}
          phone={pending.phone}
          pin={pending.pin}
          onPaid={onPaid}
          onClose={() => setPayOpen(false)}
        />
      ) : null}

      <Modal visible={editOpen} transparent animationType="fade" onRequestClose={() => setEditOpen(false)} avoidKeyboard statusBarTranslucent>
        <View style={s.backdrop}>
          <View style={s.sheet} testID="rs-edit-sheet">
            <Text style={s.cardTitle}>Edit Business Details</Text>
            <Text style={s.fieldLabel}>Business Name</Text>
            <TextInput
              testID="rs-edit-name"
              value={editName}
              onChangeText={setEditName}
              placeholder="Enter business name"
              placeholderTextColor={colors.muted}
              autoCapitalize="words"
              style={s.input}
            />
            <Text style={s.fieldLabel}>Business Type</Text>
            {BIZ_TYPES.map((b) => {
              const on = editType === b.key;
              return (
                <Pressable key={b.key} testID={`rs-edit-type-${b.key}`} onPress={() => setEditType(b.key)} style={[s.typeRow, on && s.planOn]}>
                  <Ionicons name={emojiToIonicon(b.icon) as any} size={20} color={colors.brand} />
                  <Text style={s.typeText}>{b.label}</Text>
                  <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? colors.brandPrimary : colors.muted} />
                </Pressable>
              );
            })}
            <Text style={s.note}>Changing the business type shows the plans for that type.</Text>
            <View style={s.sheetBtns}>
              <Pressable testID="rs-edit-cancel" onPress={() => setEditOpen(false)} style={[s.ghostBtn]}>
                <Text style={s.ghostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="rs-edit-save"
                onPress={saveBusiness}
                disabled={busy || !editName.trim() || !editType}
                style={[s.saveBtn, (busy || !editName.trim() || !editType) && { opacity: 0.5 }]}
              >
                <Text style={s.payText}>Save</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Wordmark() {
  return (
    <View style={s.brand}>
      <View style={s.logoDisc}>
        <Ionicons name="bus" size={26} color="#FFFFFF" />
      </View>
      <Text style={s.wordmark} maxFontSizeMultiplier={1.2}>
        <Text style={{ color: LM_NAVY }}>Load</Text>
        <Text style={{ color: LM_AMBER }}>Master</Text>
      </Text>
    </View>
  );
}

function Step({ n, label, done, active }: { n: number; label: string; done?: boolean; active?: boolean }) {
  return (
    <View style={s.step}>
      <View style={[s.stepDot, done && { backgroundColor: colors.success, borderColor: colors.success }, active && { backgroundColor: LM_NAVY, borderColor: LM_NAVY }]}>
        {done ? <Ionicons name="checkmark" size={13} color="#FFFFFF" /> : <Text style={[s.stepN, active && { color: "#FFFFFF" }]}>{n}</Text>}
      </View>
      <Text style={[s.stepLabel, (done || active) && { color: colors.onSurface }]}>{label}</Text>
    </View>
  );
}

function Row({ label, value, mono, last, testID }: { label: string; value: string; mono?: boolean; last?: boolean; testID?: string }) {
  return (
    <View style={[s.row, !last && s.rowSep]}>
      <Text style={s.rowLabel}>{label}</Text>
      <Text testID={testID} style={[s.rowValue, mono && { fontFamily: undefined, letterSpacing: 0.3 }]} selectable>
        {value}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  scroll: { paddingHorizontal: spacing.md, paddingTop: spacing.lg },
  wrap: { width: "100%", maxWidth: 760, alignSelf: "center" },
  wrapBar: { width: "100%", maxWidth: 760, alignSelf: "center" },
  brand: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  logoDisc: { width: 44, height: 44, borderRadius: 12, backgroundColor: LM_NAVY, alignItems: "center", justifyContent: "center" },
  wordmark: { fontSize: 28, fontWeight: "900", letterSpacing: 0.2 },
  welcome: { fontSize: 22, fontWeight: "900", color: colors.onSurface, textAlign: "center", marginTop: spacing.lg },
  welcomeSub: { fontSize: 14, color: colors.onSurfaceSecondary, textAlign: "center", marginTop: 4 },
  stepRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", marginTop: spacing.lg, marginBottom: spacing.md },
  step: { alignItems: "center", gap: 4, minWidth: 64 },
  stepDot: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface },
  stepN: { fontSize: 12, fontWeight: "800", color: colors.muted },
  stepLabel: { fontSize: 11, fontWeight: "700", color: colors.muted },
  stepLine: { flex: 1, maxWidth: 56, height: 2, backgroundColor: colors.border, marginBottom: 16 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginTop: spacing.md },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.xs },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  editBtn: { flexDirection: "row", alignItems: "center", gap: 4, minHeight: 36, paddingHorizontal: spacing.sm },
  editText: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md, paddingVertical: 10 },
  rowSep: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowLabel: { fontSize: 13, color: colors.muted, fontWeight: "600", flexShrink: 1 },
  rowValue: { fontSize: 14, color: colors.onSurface, fontWeight: "700", textAlign: "right", flexShrink: 1 },
  section: { fontSize: 13, fontWeight: "800", color: colors.muted, letterSpacing: 0.5, textTransform: "uppercase", marginTop: spacing.lg, marginBottom: spacing.sm },
  muted: { color: colors.muted, fontSize: 13 },
  planGrid: { gap: spacing.sm, justifyContent: "space-between" },
  plan: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.border, padding: spacing.md },
  planOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  planTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  planName: { flex: 1, fontSize: 16, fontWeight: "800", color: colors.onSurface },
  badge: { backgroundColor: "#FEF3C7", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { color: "#92400E", fontSize: 10.5, fontWeight: "800" },
  priceRow: { flexDirection: "row", alignItems: "flex-end", marginTop: spacing.sm, marginLeft: 30 },
  price: { fontSize: 24, fontWeight: "900", color: LM_NAVY },
  per: { fontSize: 13, color: colors.muted, fontWeight: "600", marginBottom: 3 },
  desc: { fontSize: 12.5, color: colors.onSurfaceSecondary, marginTop: 4, marginLeft: 30 },
  feat: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6, marginLeft: 30 },
  featText: { fontSize: 12.5, color: colors.onSurfaceSecondary, flex: 1 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingTop: spacing.md, marginTop: spacing.xs, borderTopWidth: 1, borderTopColor: colors.border },
  totalLabel: { fontSize: 15, fontWeight: "900", color: colors.onSurface },
  totalValue: { fontSize: 20, fontWeight: "900", color: LM_NAVY },
  bottomBar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  payBtn: { minHeight: 40, borderRadius: radius.md, backgroundColor: LM_NAVY, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm },
  payText: { color: "#FFFFFF", fontWeight: "900", fontSize: 15.5, letterSpacing: 0.4 },
  secure: { textAlign: "center", color: colors.muted, fontSize: 11.5, marginTop: 6 },
  linkBtn: { alignItems: "center", justifyContent: "center", minHeight: 44, marginTop: spacing.md },
  linkText: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  errText: { color: colors.error, fontSize: 13, textAlign: "center" },
  successDisc: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.success, alignItems: "center", justifyContent: "center", alignSelf: "center", marginTop: spacing.xl },
  successTitle: { fontSize: 22, fontWeight: "900", color: colors.onSurface, textAlign: "center", marginTop: spacing.md },
  successSub: { fontSize: 14, color: colors.onSurfaceSecondary, textAlign: "center", marginTop: 4, marginBottom: spacing.sm },
  backdrop: { flex: 1, backgroundColor: "rgba(15,23,42,0.55)", justifyContent: "center", padding: spacing.lg },
  sheet: { width: "100%", maxWidth: 460, alignSelf: "center", backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.lg },
  fieldLabel: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginTop: spacing.md, marginBottom: 6 },
  input: { borderWidth: 1, borderColor: colors.inputBorder, borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 48, fontSize: 15, color: colors.onSurface },
  typeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, minHeight: 48, marginBottom: spacing.sm },
  typeText: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  note: { fontSize: 12, color: colors.muted },
  sheetBtns: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.lg },
  ghostBtn: { flex: 1, minHeight: 40, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  ghostText: { color: colors.onSurface, fontWeight: "800" },
  saveBtn: { flex: 1, minHeight: 40, borderRadius: radius.md, backgroundColor: LM_NAVY, alignItems: "center", justifyContent: "center" },
});
