import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Modal } from "../src/AppModal";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { addUser, commitSignIn } from "../src/store";
import { fullResync } from "../src/sync";
import { useAuth } from "../src/auth";
import type { User } from "../src/types";
import { setSessionToken } from "../src/sessionToken";
import { RegisterPaymentSheet } from "../src/RegisterPaymentSheet";
import { colors, radius, spacing } from "../src/theme";
import { ActionSheet } from "../src/ActionSheet";
import { useToast } from "../src/Toast";
import { apiGetSubscriptionPlans, apiSignIn, plansForBiz, setApiSession, type SubPlanInfo } from "../src/api";
import { fmtRupees, PlanPickerSheet } from "../src/PlanPickerSheet";

// LoadMaster brand colours for the registration-success popup (client
// request, Oct 2026) — navy/amber brand literals, identical everywhere.
const LM_NAVY = "#1A365D";
const LM_AMBER = "#F59E0B";

/**
 * Self-service Admin registration. Anyone opening the app for the first
 * time can create their own Admin account here — the Super Admin can
 * later fine-tune their permissions from Manage → Users if needed.
 *
 * Visual match to the customer-facing reference:
 *  - Centered "User Registration" title on a soft blue backdrop
 *  - Icon-prefixed inputs (business / person / envelope / phone / lock)
 *  - Show/hide eye toggle on both PIN fields
 *  - Amber "Send OTP & Register" primary button
 *  - "Already registered? Login" divider footer
 *
 * Route: /register-admin
 */
export default function RegisterAdminScreen() {
  const router = useRouter();
  const toast = useToast();
  const { refresh, markSessionUnlocked } = useAuth();
  // Set when a Free Trial was auto-activated (no approval needed).
  const [trialUser, setTrialUser] = useState<User | null>(null);
  // Razorpay checkout for paid plans picked at Registration.
  const [payOpen, setPayOpen] = useState(false);
  // Server sign-in (issues the session token) once the account is live.
  const signInLive = async () => {
    try {
      const su = await apiSignIn(phone.trim(), pin.trim());
      if (su?.sessionToken && (su.status || "active") === "active" && su.subscriptionExpiresAt) {
        await setSessionToken(su.sessionToken);
        setApiSession(su.sessionToken);
        delete su.sessionToken;
        setTrialUser(su as User);
      }
    } catch {
      /* offline / still pending — falls back to the pending message */
    }
  };
  const insets = useSafeAreaInsets();

  // Responsive geometry mirrors the Login screen so both auth flows
  // scale consistently across every Android/iOS device. Register has
  // more fields than Login, so we KEEP the internal ScrollView (8
  // inputs cannot fit on a 4.5" phone without one) — but the hero
  // image, card overlap, paddings, input heights, button heights and
  // font sizes all scale off the current viewport.
  const { width: winW, height: winH } = useWindowDimensions();
  const layout = useMemo(() => {
    const usableH = Math.max(winH - insets.top - insets.bottom, 480);
    const s = Math.max(0.72, Math.min(1.05, usableH / 760));
    const heroH = Math.min(usableH * 0.30, winW / 1.547);
    return {
      s,
      heroH,
      cardOverlap: Math.round(28 * s),
      cardPad: Math.round(20 * s),
      inputH: Math.round(48 * s),
      buttonH: Math.round(52 * s),
      gap: Math.round(12 * s),
      titleSize: Math.round(24 * s),
      subtitleSize: Math.round(13 * s),
      inputFontSize: Math.round(15 * s),
      labelSize: Math.round(12 * s),
    };
  }, [winW, winH, insets.top, insets.bottom]);

  const [businessName, setBusinessName] = useState("");
  const [name, setName] = useState("");
  const [gmail, setGmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [showPin2, setShowPin2] = useState(false);
  // Business type chosen at registration (client request, Oct 2026) —
  // required; used to tailor app features for the business later.
  type BizType = "vehicle_owner" | "material_supplier" | "both";
  const BIZ_TYPES: { key: BizType; label: string; icon: string }[] = [
    { key: "vehicle_owner", label: "Vehicle Owner", icon: "🚛" },
    { key: "material_supplier", label: "Material Supplier", icon: "🏗️" },
    { key: "both", label: "Vehicle Owner + Material Supplier", icon: "🚛" },
  ];
  const [bizType, setBizType] = useState<BizType | "">("");
  const [bizPickerOpen, setBizPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    businessName?: string;
    businessType?: string;
    name?: string;
    gmail?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
    plan?: string;
  }>({});
  const [busy, setBusy] = useState(false);

  // Subscription plans (prices managed by the Super Admin on the backend).
  const [plans, setPlans] = useState<SubPlanInfo[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [plansErr, setPlansErr] = useState<string | undefined>(undefined);
  const [planKey, setPlanKey] = useState("");
  const [planOpen, setPlanOpen] = useState(false);
  const chosenPlan = plans.find((p) => p.key === planKey);
  const loadPlans = async () => {
    setPlansLoading(true);
    setPlansErr(undefined);
    try {
      const r = await apiGetSubscriptionPlans();
      setPlans((r.plans || []).filter((p) => p.enabled));
    } catch {
      setPlansErr("Couldn't load plans. Check your internet and try again.");
    } finally {
      setPlansLoading(false);
    }
  };
  useEffect(() => {
    apiGetSubscriptionPlans()
      .then((r) => setPlans((r.plans || []).filter((p) => p.enabled)))
      .catch(() => setPlansErr("Couldn't load plans. Check your internet and try again."))
      .finally(() => setPlansLoading(false));
  }, []);

  // OTP modal state
  const [otpOpen, setOtpOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpErr, setOtpErr] = useState<string | undefined>(undefined);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);
  // "Pending activation" success dialog shown after the admin is created.
  const [pendingOpen, setPendingOpen] = useState(false);

  // Countdown for the expiry / resend cooldown.
  useEffect(() => {
    if (!otpOpen || otpSecondsLeft <= 0) return;
    const t = setInterval(() => setOtpSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [otpOpen, otpSecondsLeft]);

  // Only EXPO_PUBLIC_* vars are inlined into the Expo client bundle at
  // build time — matches the shared client in src/api.ts. The old
  // EXPO_BACKEND_URL fallback silently resolved to "" on deployed
  // mobile builds, breaking OTP requests there.
  const API = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");

  const requestOtp = async () => {
    setOtpSending(true);
    setOtpErr(undefined);
    try {
      const r = await fetch(`${API}/api/auth/register/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gmail: gmail.trim(),
          requestedPlan: planKey,
          phone: phone.trim(),
          businessName: businessName.trim(),
          businessType: bizType,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "Could not send OTP");
      setOtpOpen(true);
      setOtp("");
      setOtpSecondsLeft(Number(j?.expiresIn) || 300);
      toast.show(`OTP sent to ${gmail.trim()}`);
    } catch (e: any) {
      toast.show(e?.message || "Could not send OTP", "error");
    } finally {
      setOtpSending(false);
    }
  };

  const verifyOtpAndRegister = async () => {
    if (!/^\d{6}$/.test(otp)) {
      setOtpErr("Enter the 6-digit code");
      return;
    }
    setOtpVerifying(true);
    setOtpErr(undefined);
    try {
      const r = await fetch(`${API}/api/auth/register/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gmail: gmail.trim(), code: otp.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "OTP verification failed");
      setOtpOpen(false);
      await createAdmin();
    } catch (e: any) {
      setOtpErr(e?.message || "OTP verification failed");
    } finally {
      setOtpVerifying(false);
    }
  };

  const createAdmin = async () => {
    setBusy(true);
    try {
      await addUser({
        name: name.trim(),
        phone: phone.trim(),
        pin: pin.trim(),
        role: "admin",
        status: "pending",
        gmail: gmail.trim(),
        businessName: businessName.trim(),
        businessType: bizType,
        requestedPlan: planKey,
      } as any);
      // Free Trial goes live instantly on the server — sign in through the
      // server (issues the session token) so the user can jump straight
      // into the Dashboard.
      if (chosenPlan && chosenPlan.price === 0) {
        await signInLive();
      }
      // Paid plan → Razorpay checkout first; the account activates only
      // after the server verifies the payment.
      if (chosenPlan && chosenPlan.price > 0) {
        setPayOpen(true);
        return;
      }
      setPendingOpen(true);
    } catch (e: any) {
      const msg: string = e?.message || "Failed to create account";
      toast.show(msg, "error");
      if (/user with this phone/i.test(msg)) {
        setTimeout(() => router.replace("/login"), 1600);
      }
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = async () => {
    const errs: typeof errors = {};
    if (!businessName.trim()) errs.businessName = "Enter your business name";
    if (!bizType) errs.businessType = "Please select your business type";
    if (!name.trim()) errs.name = "Enter your full name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail.trim()))
      errs.gmail = "Enter a valid Gmail address";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!chosenPlan) errs.plan = "Please select a subscription plan";
    if (!/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (pin !== pin2) errs.pin2 = "PINs do not match";
    setErrors(errs);
    if (Object.keys(errs).length) {
      const first =
        errs.businessName ||
        errs.businessType ||
        errs.name ||
        errs.gmail ||
        errs.phone ||
        errs.plan ||
        errs.pin ||
        errs.pin2;
      if (first) toast.show(first, "error");
      return;
    }
    await requestOtp();
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
        {/* Fixed hero image — sits at the top just like on the Login
            screen. Bounded to 30% of usable height so the form has
            plenty of room below. */}
        <Image
          source={require("../assets/images/loadmaster-hero.jpg")}
          resizeMode="cover"
          style={{
            width: winW,
            height: layout.heroH + insets.top,
            paddingTop: insets.top,
            backgroundColor: "#FFFFFF",
          }}
        />
        {/* Back arrow floats on the hero image's top-left corner so it
            takes no space above the form. */}
        <Pressable
          testID="register-admin-back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))}
          hitSlop={12}
          style={[styles.backChip, { top: insets.top + spacing.sm }]}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={Math.round(18 * layout.s)} color={colors.onSurface} />
        </Pressable>

        {/* Card holding the register form. Overlaps the hero image
            with a small negative margin so it curls under the truck
            (same treatment as the Login card). KeyboardAwareScrollView
            keeps the focused field above the keyboard on every device
            (client request, Oct 2026 — keyboard auto-adjustment). */}
        <View
          style={[
            styles.card,
            {
              marginTop: -layout.cardOverlap,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              flex: 1,
            },
          ]}
        >
          <KeyboardAwareScrollView
            bottomOffset={16}
            contentContainerStyle={{
              paddingHorizontal: layout.cardPad,
              paddingTop: layout.cardPad,
              paddingBottom: insets.bottom + spacing.xl,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { fontSize: layout.titleSize }]}>User Registration</Text>
            <Text style={[styles.subtitle, { fontSize: layout.subtitleSize, marginBottom: layout.gap + 4 }]}>
              Create your account to get started
            </Text>

            <IconField
              testID="ra-business"
              label="Name of Business"
              icon="business-outline"
              placeholder="Enter business name"
              value={businessName}
              onChangeText={(t) => {
                setBusinessName(t);
                setErrors((e) => ({ ...e, businessName: undefined }));
              }}
              autoCapitalize="words"
              error={errors.businessName}
            />
            {/* Business type — required (client request, Oct 2026).
                Captured on the user record to tailor features later. */}
            <View style={{ marginBottom: spacing.md }}>
              <Text style={styles.fieldLabel}>Business Type *</Text>
              <Pressable
                testID="ra-biztype"
                onPress={() => setBizPickerOpen(true)}
                style={[
                  styles.inputRow,
                  errors.businessType ? { borderColor: colors.error } : null,
                ]}
              >
                <Ionicons
                  name="briefcase-outline"
                  size={18}
                  color={colors.onSurface}
                  style={{ marginRight: spacing.sm }}
                />
                <Text
                  style={[
                    styles.input,
                    bizType
                      ? { fontWeight: "400" }
                      : { color: colors.muted, fontWeight: "400" },
                  ]}
                  numberOfLines={1}
                >
                  {bizType
                    ? BIZ_TYPES.find((b) => b.key === bizType)?.label
                    : "Select your business type"}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>
              {errors.businessType ? (
                <Text style={styles.errorText}>{errors.businessType}</Text>
              ) : null}
            </View>
            <IconField
              testID="ra-name"
              label="Name"
              icon="person-outline"
              placeholder="Enter your name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
            />
            <IconField
              testID="ra-gmail"
              label="Gmail Id"
              icon="mail-outline"
              placeholder="Enter your Gmail address"
              value={gmail}
              onChangeText={(t) => {
                setGmail(t);
                setErrors((e) => ({ ...e, gmail: undefined }));
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.gmail}
            />
            <IconField
              testID="ra-phone"
              label="Phone Number"
              icon="call-outline"
              placeholder="Enter 10-digit phone number"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={10}
              error={errors.phone}
            />
            {/* Subscription plan — required. Prices come from the backend
                (Super Admin edits them); the sheet opens from the bottom. */}
            <View style={{ marginBottom: spacing.md }}>
              <Text style={styles.fieldLabel}>Subscription Plan *</Text>
              <Pressable
                testID="ra-plan"
                onPress={() => {
                  if (!bizType) {
                    setErrors((e) => ({ ...e, businessType: "Select your business type first to see its plans" }));
                    return;
                  }
                  setPlanOpen(true);
                  if (!plans.length) loadPlans();
                }}
                style={[
                  styles.inputRow,
                  errors.plan ? { borderColor: colors.error } : null,
                ]}
              >
                <Ionicons
                  name="ribbon-outline"
                  size={18}
                  color={colors.onSurface}
                  style={{ marginRight: spacing.sm }}
                />
                <Text
                  style={[
                    styles.input,
                    chosenPlan
                      ? { fontWeight: "400" }
                      : { color: colors.muted, fontWeight: "400" },
                  ]}
                  numberOfLines={1}
                >
                  {chosenPlan
                    ? `${chosenPlan.displayName} · ${fmtRupees(chosenPlan.price)}`
                    : "Select subscription plan"}
                </Text>
                <Ionicons name="chevron-forward" size={16} color={colors.muted} />
              </Pressable>
              {errors.plan ? (
                <Text style={styles.errorText}>{errors.plan}</Text>
              ) : null}
            </View>
            <IconField
              testID="ra-pin"
              label="Set 4 Digit PIN"
              icon="lock-closed-outline"
              placeholder="Enter 4-digit PIN"
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined, pin2: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin}
              trailingIcon={showPin ? "eye-off-outline" : "eye-outline"}
              onTrailingPress={() => setShowPin((v) => !v)}
              error={errors.pin}
            />
            <IconField
              testID="ra-pin2"
              label="Confirm PIN"
              icon="lock-closed-outline"
              placeholder="Re-enter 4-digit PIN"
              value={pin2}
              onChangeText={(t) => {
                setPin2(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin2: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin2}
              trailingIcon={showPin2 ? "eye-off-outline" : "eye-outline"}
              onTrailingPress={() => setShowPin2((v) => !v)}
              error={errors.pin2}
            />

            <Pressable
              testID="ra-submit"
              onPress={onSubmit}
              disabled={busy || otpSending}
              style={({ pressed }) => [
                styles.primaryBtn,
                (busy || otpSending) && { opacity: 0.6 },
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.primaryBtnText}>
                {busy
                  ? "Creating…"
                  : otpSending
                    ? "Sending OTP…"
                    : "Send OTP & Register"}
              </Text>
            </Pressable>

            <View style={styles.footerRow}>
              <View style={styles.footerLine} />
              <Text style={styles.footerLabel}>
                Already registered?{" "}
                <Text
                  testID="ra-open-login"
                  style={styles.footerLink}
                  onPress={() => router.replace("/login")}
                >
                  Login
                </Text>
              </Text>
              <View style={styles.footerLine} />
            </View>
          </KeyboardAwareScrollView>
        </View>

      {/* Business type picker */}
      <ActionSheet
        testID="ra-biztype-sheet"
        visible={bizPickerOpen}
        onClose={() => setBizPickerOpen(false)}
        title="Select your business type"
        actions={BIZ_TYPES.map((b) => ({
          key: b.key,
          label: b.label,
          icon: b.icon,
          tone: bizType === b.key ? ("brand" as const) : ("default" as const),
          testID: `ra-biztype-${b.key}`,
          onPress: () => {
            setBizType(b.key);
            // Plans differ per Business Type — drop a plan of another type.
            const cur = plans.find((p) => p.key === planKey);
            if (cur?.businessType && cur.businessType !== b.key) setPlanKey("");
            setBizPickerOpen(false);
            setErrors((e) => ({ ...e, businessType: undefined }));
          },
        }))}
      />

      {/* OTP verification modal — appears after tapping Send OTP. */}
      <PlanPickerSheet
        visible={planOpen}
        plans={plansForBiz(plans, bizType)}
        loading={plansLoading}
        error={plansErr}
        onRetry={loadPlans}
        initial={planKey}
        onClose={() => setPlanOpen(false)}
        onSelect={(p) => {
          setPlanKey(p.key);
          setErrors((e) => ({ ...e, plan: undefined }));
          setPlanOpen(false);
        }}
      />
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={otpOpen}
        animationType="fade"
        onRequestClose={() => setOtpOpen(false)}
      >
        <Pressable
          style={styles.otpBackdrop}
          onPress={() => (!otpVerifying ? setOtpOpen(false) : null)}
        >
          <Pressable style={styles.otpCard} onPress={() => {}}>
            <Text style={styles.otpTitle}>Verify email</Text>
            <Text style={styles.otpSub} numberOfLines={2}>
              We sent a 6-digit code to{"\n"}
              <Text style={{ fontWeight: "800", color: colors.onSurface }}>
                {gmail.trim()}
              </Text>
            </Text>
            <TextInput
              testID="ra-otp-input"
              value={otp}
              onChangeText={(t) => {
                setOtp(t.replace(/\D/g, "").slice(0, 6));
                setOtpErr(undefined);
              }}
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
              placeholder="••••••"
              placeholderTextColor={colors.muted}
              style={[styles.otpInput, otpErr && { borderColor: colors.error }]}
            />
            {otpErr ? (
              <Text style={styles.otpErr}>{otpErr}</Text>
            ) : (
              <Text style={styles.otpMeta}>
                {otpSecondsLeft > 0
                  ? `Code expires in ${Math.floor(otpSecondsLeft / 60)}m ${otpSecondsLeft % 60}s`
                  : "Code expired — request a new one"}
              </Text>
            )}
            <View style={styles.otpBtnRow}>
              <Pressable
                testID="ra-otp-resend"
                disabled={otpSecondsLeft > 30 || otpSending}
                onPress={requestOtp}
                style={({ pressed }) => [
                  styles.otpGhostBtn,
                  (otpSecondsLeft > 30 || otpSending) && { opacity: 0.5 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.otpGhostBtnText}>
                  {otpSending ? "Sending…" : "Resend OTP"}
                </Text>
              </Pressable>
              <Pressable
                testID="ra-otp-verify"
                disabled={otpVerifying || otp.length !== 6}
                onPress={verifyOtpAndRegister}
                style={({ pressed }) => [
                  styles.otpPrimaryBtn,
                  (otpVerifying || otp.length !== 6) && { opacity: 0.5 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.otpPrimaryBtnText}>
                  {otpVerifying ? "Verifying…" : "Verify & Create"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Post-registration confirmation — pending Super Admin activation.
          Redesigned (client request, Oct 2026): LoadMaster wordmark,
          simple pending clock icon, navy/amber/white brand colours,
          prominent Back to Login button. */}
      <RegisterPaymentSheet
        visible={payOpen}
        phone={phone.trim()}
        pin={pin.trim()}
        onPaid={async () => {
          setPayOpen(false);
          await signInLive();
          setPendingOpen(true);
        }}
        onClose={() => {
          // Pay later → account stays pending (shown as awaiting).
          setPayOpen(false);
          setPendingOpen(true);
        }}
      />
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={pendingOpen}
        animationType="fade"
        onRequestClose={() => setPendingOpen(false)}
      >
        <View style={styles.otpBackdrop}>
          <View style={[styles.otpCard, styles.pendingCard]}>
            {/* LoadMaster wordmark — text-rendered so it stays crisp at
                every device density; navy "Load" + amber "Master". */}
            <Text style={styles.pendingWordmark} maxFontSizeMultiplier={1.2}>
              <Text style={{ color: LM_NAVY }}>Load</Text>
              <Text style={{ color: LM_AMBER }}>Master</Text>
            </Text>

            {/* Simple pending indicator — clock in a soft amber disc,
                tells the user approval is pending at a glance. */}
            <View style={styles.pendingIconDisc}>
              <Ionicons
                name={trialUser ? "checkmark-circle-outline" : "time-outline"}
                size={36}
                color={LM_AMBER}
              />
            </View>

            <Text style={styles.pendingTitle} maxFontSizeMultiplier={1.3}>
              {trialUser
                ? (trialUser.subscriptionPrice || 0) > 0
                  ? "Subscription Activated!"
                  : "Free Trial Activated!"
                : "Registration Successful!"}
            </Text>
            <Text style={styles.pendingSub} testID={trialUser ? "ra-trial-active" : undefined}>
              {name.trim() ? `Thanks, ${name.trim().split(" ")[0]}! ` : ""}
              {trialUser
                ? `Your ${trialUser.subscriptionPlanName || "Free Trial"}${(trialUser.subscriptionPrice || 0) > 0 ? " plan" : ""} is active till ${fmtDay(trialUser.subscriptionExpiresAt)}. Start using LoadMaster right away.`
                : "Your account is awaiting approval. You'll be able to log in once approved."}
            </Text>

            <Pressable
              testID={trialUser ? "ra-trial-go-dashboard" : "ra-pending-go-login"}
              onPress={async () => {
                setPendingOpen(false);
                if (trialUser) {
                  await commitSignIn(trialUser);
                  try {
                    await fullResync();
                  } catch {
                    /* offline is ok */
                  }
                  await refresh();
                  markSessionUnlocked();
                  router.replace("/(tabs)");
                  return;
                }
                router.replace("/login");
              }}
              style={({ pressed }) => [
                styles.pendingBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Ionicons
                name={trialUser ? "speedometer-outline" : "log-in-outline"}
                size={18}
                color="#FFFFFF"
              />
              <Text style={styles.pendingBtnText}>
                {trialUser ? "Go to Dashboard" : "Back to Login"}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

/** DD/MM/YYYY for the trial-activated message. */
function fmtDay(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

/**
 * Icon-prefixed text field with an optional trailing icon (used for the
 * PIN eye-toggle). Matches the reference visual language: soft border,
 * generous vertical padding, uppercase-friendly label above the input.
 */
function IconField(props: {
  testID?: string;
  label: string;
  icon: string;
  placeholder?: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: "default" | "email-address" | "number-pad";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  maxLength?: number;
  secureTextEntry?: boolean;
  error?: string;
  trailingIcon?: string;
  onTrailingPress?: () => void;
  compact?: boolean;
}) {
  return (
    <View style={{ marginBottom: props.compact ? spacing.sm : spacing.md }}>
      <Text style={styles.fieldLabel}>{props.label}</Text>
      <View
        style={[
          styles.inputRow,
          props.error ? { borderColor: colors.error } : null,
        ]}
      >
        <Ionicons
          // @ts-expect-error ionicons names are typed as a union; we pass a valid one
          name={props.icon}
          size={18}
          color={colors.onSurface}
          style={{ marginRight: spacing.sm }}
        />
        <TextInput
          testID={props.testID}
          value={props.value}
          onChangeText={props.onChangeText}
          placeholder={props.placeholder}
          placeholderTextColor={colors.muted}
          keyboardType={props.keyboardType}
          autoCapitalize={props.autoCapitalize}
          maxLength={props.maxLength}
          secureTextEntry={props.secureTextEntry}
          style={styles.input}
        />
        {props.trailingIcon ? (
          <Pressable
            onPress={props.onTrailingPress}
            hitSlop={12}
            style={{ paddingLeft: spacing.sm }}
            testID={`${props.testID}-trailing`}
          >
            <Ionicons
              // @ts-expect-error see above
              name={props.trailingIcon}
              size={18}
              color={colors.muted}
            />
          </Pressable>
        ) : null}
      </View>
      {props.error ? <Text style={styles.errorText}>{props.error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // LoadMaster hero image at the top — mirrors the Login screen so both
  // flows share the same branding. Width & height are set inline from
  // `Dimensions.get('window').width` so the truck renders at its native
  // landscape proportions on every phone.
  heroImage: {
    backgroundColor: "#FFFFFF",
  },
  backChip: {
    position: "absolute",
    left: spacing.md,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    // Now the OUTER wrapper — full width, rounded top corners, with a
    // shadow that lifts it off the hero image. Bottom corners stay
    // flush with the safe-area boundary.
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  title: {
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 4,
    color: colors.muted,
    textAlign: "center",
    fontWeight: "500",
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 8,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: Platform.OS === "ios" ? 14 : 4,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: colors.onSurface,
    paddingVertical: Platform.OS === "ios" ? 0 : 12,
  },
  errorText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.error,
    fontWeight: "600",
  },
  primaryBtn: {
    backgroundColor: "#FDB913",
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    shadowColor: "#F59E0B",
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  primaryBtnText: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  footerRow: {
    marginTop: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  footerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  footerLabel: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: "500",
  },
  footerLink: {
    color: colors.brandPrimary,
    fontWeight: "800",
  },
  otpBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  otpCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
  },
  otpTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 6,
    letterSpacing: 0.3,
  },
  otpSub: {
    fontSize: 13,
    color: colors.muted,
    marginBottom: 14,
    lineHeight: 18,
  },
  otpInput: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
    fontSize: 24,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
    letterSpacing: 12,
    backgroundColor: colors.surfaceSecondary,
    marginBottom: 6,
  },
  otpErr: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  otpMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  otpBtnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  otpGhostBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  otpGhostBtnText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
  },
  otpPrimaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  otpPrimaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
  // --- Registration success popup (Oct 2026 redesign) ----------------
  pendingCard: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 24,
  },
  pendingWordmark: {
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: 0.2,
    marginBottom: spacing.lg,
  },
  pendingIconDisc: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#FFF7E6",
    borderWidth: 2,
    borderColor: "#FDE3B3",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  pendingTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: LM_NAVY,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  pendingSub: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    marginBottom: spacing.lg,
  },
  pendingBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "stretch",
    backgroundColor: LM_NAVY,
    borderRadius: 14,
    paddingVertical: 14,
  },
  pendingBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});
