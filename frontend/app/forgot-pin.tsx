import { useLoadingPopup } from "../src/globalLoading";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  apiForgotLookup,
  apiForgotReset,
  apiForgotSendOtp,
  apiForgotVerifyOtp,
} from "../src/api";
import { updateUser, listUsers } from "../src/store";
import { OtpBoxes } from "../src/OtpBoxes";
import { colors, radius, spacing, type } from "../src/theme";
import { Field } from "../src/ui";
import { useToast } from "../src/Toast";

type Step = "identify" | "verify" | "reset" | "done";

export default function ForgotPinScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const [step, setStep] = useState<Step>("identify");
  const [phone, setPhone] = useState("");
  // Email-OTP recovery (client redesign, Oct 2026 — replaces security
  // questions): OTP goes ONLY to the Gmail already linked to the
  // account; the UI shows it masked (g***@gmail.com).
  const [gmailMasked, setGmailMasked] = useState("");
  const [otp, setOtp] = useState("");
  const [resendIn, setResendIn] = useState(0); // 60s resend cooldown
  const [otpExpiresIn, setOtpExpiresIn] = useState(300); // 5-minute TTL
  const [resetToken, setResetToken] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [showPin2, setShowPin2] = useState(false);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Please wait...");
  const [error, setError] = useState<string | undefined>();

  // Resend cooldown ticker — one-shot timeout per tick, lint-clean.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  // Live OTP expiry countdown.
  useEffect(() => {
    if (step !== "verify" || otpExpiresIn <= 0) return;
    const t = setTimeout(() => setOtpExpiresIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [step, otpExpiresIn]);

  const sendOtp = async () => {
    const r = await apiForgotSendOtp(phone);
    setGmailMasked(r.gmailMasked || gmailMasked);
    setOtp("");
    setResendIn(r.resendAfterSeconds || 60);
    setOtpExpiresIn(r.expiresInSeconds || 300);
    toast.success(`OTP sent to ${r.gmailMasked || gmailMasked}`);
  };

  // Step 1 → finds the account AND emails the OTP in one tap.
  const onIdentify = async () => {
    setError(undefined);
    if (!/^\d{10}$/.test(phone)) {
      setError("Enter your 10-digit mobile number");
      return;
    }
    setBusy(true);
    try {
      const { gmailMasked } = await apiForgotLookup(phone);
      setGmailMasked(gmailMasked);
      await sendOtp();
      setStep("verify");
    } catch (e: any) {
      setError(e?.message || "Unable to find your account");
    } finally {
      setBusy(false);
    }
  };

  const onResend = async () => {
    setError(undefined);
    setBusy(true);
    try {
      await sendOtp();
    } catch (e: any) {
      setError(e?.message || "Could not send OTP");
    } finally {
      setBusy(false);
    }
  };

  const onVerifyOtp = async (code: string = otp) => {
    setError(undefined);
    if (!/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit code");
      return;
    }
    setBusy(true);
    try {
      const { resetToken } = await apiForgotVerifyOtp(phone, code);
      setResetToken(resetToken);
      setStep("reset");
    } catch (e: any) {
      setError(e?.message || "Incorrect OTP");
    } finally {
      setBusy(false);
    }
  };

  const onReset = async () => {
    setError(undefined);
    if (!/^\d{4}$/.test(newPin)) {
      setError("New PIN must be 4 digits");
      return;
    }
    if (newPin !== newPin2) {
      setError("PINs do not match");
      return;
    }
    setBusy(true);
    try {
      await apiForgotReset(resetToken, newPin);
      // Also update the local cache so login works offline right away
      try {
        const list = await listUsers();
        const match = list.find((u) => u.phone.replace(/\D/g, "").endsWith(phone));
        if (match) await updateUser(match.id, { pin: newPin } as any);
      } catch {
        // Best-effort local update; server is source of truth
      }
      setStep("done");
    } catch (e: any) {
      setError(e?.message || "Failed to reset PIN");
    } finally {
      setBusy(false);
    }
  };

  const goLogin = () => router.replace({ pathname: "/login", params: { phone } });
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;

  return (
    <View style={{ flex: 1, backgroundColor: colors.surface }}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <Pressable
          testID="forgot-back"
          onPress={() => (step === "done" ? goLogin() : router.canGoBack() ? router.back() : router.replace("/login"))}
          hitSlop={12}
          style={styles.backChip}
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={20} color={colors.onSurface} />
        </Pressable>
      </View>
      <KeyboardAwareScrollView
        bottomOffset={16}
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
        keyboardShouldPersistTaps="handled"
      >
        {step !== "done" ? (
          <>
            <Text style={styles.title}>Forgot PIN?</Text>
            <Text style={styles.subtitle}>Reset your PIN in 3 simple steps</Text>
            <Stepper step={step} />
          </>
        ) : null}

        {step === "identify" && (
          <View style={styles.card}>
            <Field
              testID="forgot-phone"
              label="Mobile Number *"
              icon="call-outline"
              prefix="+91"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/\D/g, "").slice(0, 10));
                setError(undefined);
              }}
              keyboardType="number-pad"
              maxLength={10}
              placeholder="10-digit mobile number"
              inputWrapStyle={error ? { borderColor: colors.error, backgroundColor: colors.errorBg } : undefined}
            />
            <Text style={styles.hint}>We will send a code to the Gmail linked to this number</Text>
            {error ? <Text style={styles.errText}>{error}</Text> : null}
            {error && /No Gmail ID linked/i.test(error) ? (
              <View style={styles.helpBox}>
                <Text style={styles.helpTitle}>How to fix this</Text>
                <Text style={styles.helpBody}>
                  {/Ask your owner/i.test(error)
                    ? "Drivers don't need a Gmail ID. Your owner can set a new PIN for you from the Drivers page and share it with you on WhatsApp."
                    : "Your account has no Gmail ID linked, so we can't email you a verification code. Ask your admin (or the Super Admin if you are an admin) to open Manage → Users, edit your account, and set a new PIN — and add a Gmail ID so future resets work on your own."}
                </Text>
              </View>
            ) : null}
            <AmberButton testID="forgot-continue" label="Continue" onPress={onIdentify} disabled={busy} />
          </View>
        )}

        {step === "verify" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Enter the 6-digit code</Text>
            <Text style={styles.cardSub} testID="forgot-gmail-masked">
              Sent to <Text style={styles.strong}>{gmailMasked}</Text>
            </Text>
            <OtpBoxes
              testID="forgot-otp"
              value={otp}
              error={!!error}
              onChange={(next) => {
                setOtp(next);
                setError(undefined);
                if (next.length === 6 && otp.length < 6 && !busy) onVerifyOtp(next);
              }}
            />
            {error ? (
              <Text style={[styles.errText, styles.center]}>{error}</Text>
            ) : (
              <Text style={styles.meta}>
                {otpExpiresIn > 0 ? `Code expires in ${mmss(otpExpiresIn)}` : "Code expired. Please resend."}
              </Text>
            )}
            <AmberButton
              testID="forgot-verify-otp"
              label="Verify"
              onPress={() => onVerifyOtp()}
              disabled={busy || otp.length !== 6 || otpExpiresIn <= 0}
            />
            <View style={styles.resendRow}>
              <Text style={styles.metaInline}>{"Didn't get it? "}</Text>
              {resendIn > 0 ? (
                <Text testID="forgot-resend-otp" style={styles.metaInline}>Resend in {mmss(resendIn)}</Text>
              ) : (
                <Pressable testID="forgot-resend-otp" onPress={onResend} disabled={busy} hitSlop={14}>
                  <Text style={styles.linkText}>Resend code</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.spam}>Check your Spam folder too</Text>
          </View>
        )}

        {step === "reset" && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Set a new PIN</Text>
            <Text style={styles.cardSub}>You will use this PIN to sign in</Text>
            <View style={styles.pinRow}>
              <View style={{ flex: 1 }}>
                <Field
                  testID="forgot-newpin"
                  label="New PIN *"
                  icon="lock-closed-outline"
                  placeholder="4 digits"
                  value={newPin}
                  onChangeText={(t) => {
                    setNewPin(t.replace(/\D/g, "").slice(0, 4));
                    setError(undefined);
                  }}
                  keyboardType="number-pad"
                  secureTextEntry={!showPin}
                  maxLength={4}
                  right={<EyeToggle shown={showPin} onPress={() => setShowPin((v) => !v)} testID="forgot-newpin-eye" />}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  testID="forgot-newpin2"
                  label="Confirm PIN *"
                  icon="lock-closed-outline"
                  placeholder="Re-enter"
                  value={newPin2}
                  onChangeText={(t) => {
                    setNewPin2(t.replace(/\D/g, "").slice(0, 4));
                    setError(undefined);
                  }}
                  keyboardType="number-pad"
                  secureTextEntry={!showPin2}
                  maxLength={4}
                  right={<EyeToggle shown={showPin2} onPress={() => setShowPin2((v) => !v)} testID="forgot-newpin2-eye" />}
                />
              </View>
            </View>
            {error ? <Text style={styles.errText}>{error}</Text> : null}
            <AmberButton testID="forgot-reset" label="Reset PIN" onPress={onReset} disabled={busy} />
          </View>
        )}

        {step === "done" && (
          <View style={styles.doneWrap}>
            <View style={styles.successCircle}>
              <Ionicons name="checkmark" size={40} color={colors.onBrand} />
            </View>
            <Text style={styles.doneTitle}>PIN reset successfully</Text>
            <Text style={styles.doneHint}>Sign in with your new PIN</Text>
            <AmberButton testID="forgot-done" label="Go to Login" onPress={goLogin} />
          </View>
        )}

        {step !== "done" ? (
          <Pressable testID="forgot-back-to-login" onPress={goLogin} hitSlop={12} style={styles.backLink}>
            <Text style={styles.linkText}>Back to Login</Text>
          </Pressable>
        ) : null}
      </KeyboardAwareScrollView>
    </View>
  );
}

function EyeToggle({ shown, onPress, testID }: { shown: boolean; onPress: () => void; testID: string }) {
  return (
    <Pressable onPress={onPress} hitSlop={12} testID={testID} style={{ paddingLeft: spacing.xs }}>
      <Ionicons name={shown ? "eye-off-outline" : "eye-outline"} size={18} color={colors.muted} />
    </Pressable>
  );
}

function AmberButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled?: boolean; testID: string }) {
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.amberBtn, disabled && { opacity: 0.55 }, pressed && { opacity: 0.9 }]}
    >
      <Text style={styles.amberBtnText}>{label}</Text>
    </Pressable>
  );
}

function Stepper({ step }: { step: Step }) {
  const idx = step === "identify" ? 0 : step === "verify" ? 1 : 2;
  const labels = ["Identify", "Verify", "Reset"];
  return (
    <View style={styles.stepper}>
      {labels.map((l, i) => (
        <React.Fragment key={l}>
          <View style={styles.stepItem} testID={`forgot-step-${i + 1}`}>
            <View style={[styles.stepDot, i <= idx && styles.stepDotOn]}>
              {i < idx ? (
                <Ionicons name="checkmark" size={15} color={colors.onBrand} />
              ) : (
                <Text style={[styles.stepDotText, i <= idx && { color: colors.onBrand }]}>{i + 1}</Text>
              )}
            </View>
            <Text style={[styles.stepLabel, i <= idx && styles.stepLabelOn]}>{l}</Text>
          </View>
          {i < labels.length - 1 ? <View style={[styles.stepLine, i < idx && styles.stepLineOn]} /> : null}
        </React.Fragment>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  backChip: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  title: { fontSize: 24, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm },
  subtitle: { fontSize: 13, color: colors.muted, marginTop: 4 },
  card: { marginTop: spacing.lg },
  cardTitle: { fontSize: 17, fontWeight: "800", color: colors.onSurface },
  cardSub: { fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: spacing.lg },
  strong: { fontWeight: "700", color: colors.onSurface },
  hint: { fontSize: 12, color: colors.muted, marginTop: -spacing.sm, marginBottom: spacing.md },
  center: { textAlign: "center", marginTop: 10 },
  meta: { fontSize: 12.5, color: colors.muted, textAlign: "center", marginTop: 10 },
  metaInline: { fontSize: 13, color: colors.muted },
  resendRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: spacing.md, minHeight: 32 },
  spam: { fontSize: 12, color: colors.muted, textAlign: "center", marginTop: 4 },
  pinRow: { flexDirection: "row", gap: spacing.sm },
  errText: { color: colors.error, fontSize: 12, fontWeight: "600", marginBottom: spacing.sm },
  helpBox: {
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  helpTitle: { ...type.body, fontWeight: "700", color: colors.brandPrimary, marginBottom: spacing.xs },
  helpBody: { ...type.body, color: colors.onSurface, lineHeight: 18 },
  linkText: { color: colors.brandPrimary, fontSize: 13, fontWeight: "700" },
  backLink: { alignSelf: "center", marginTop: spacing.lg, minHeight: 32, justifyContent: "center" },
  amberBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: "#FDB913",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "stretch",
    marginTop: spacing.lg,
  },
  amberBtnText: { color: "#111827", fontSize: 16, fontWeight: "900" },
  stepper: { flexDirection: "row", alignItems: "flex-start", marginTop: spacing.lg },
  stepItem: { alignItems: "center", width: 64 },
  stepDot: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1.5,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stepDotOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  stepDotText: { fontSize: 13, fontWeight: "700", color: colors.muted },
  stepLabel: { marginTop: 6, fontSize: 12, fontWeight: "600", color: colors.muted },
  stepLabelOn: { color: colors.onSurface, fontWeight: "700" },
  stepLine: { flex: 1, height: 2, marginTop: 13, backgroundColor: colors.border, borderRadius: 1 },
  stepLineOn: { backgroundColor: colors.brand },
  doneWrap: { alignItems: "center", paddingTop: spacing.xl * 2 },
  successCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  doneTitle: { fontSize: 20, fontWeight: "800", color: colors.onSurface },
  doneHint: { fontSize: 13, color: colors.muted, marginTop: 6, marginBottom: spacing.sm },
});
