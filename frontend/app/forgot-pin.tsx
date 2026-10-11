import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  apiForgotLookup,
  apiForgotReset,
  apiForgotSendOtp,
  apiForgotVerifyOtp,
} from "../src/api";
import { updateUser, listUsers } from "../src/store";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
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
  const [otpSent, setOtpSent] = useState(false);
  const [resendIn, setResendIn] = useState(0); // 60s resend cooldown
  const [otpExpiresIn, setOtpExpiresIn] = useState(300); // 5-minute TTL
  const [resetToken, setResetToken] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  // Resend cooldown ticker — one-shot timeout per tick, lint-clean.
  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const onIdentify = async () => {
    setError(undefined);
    if (!/^\d{10}$/.test(phone)) {
      setError("Enter your 10-digit phone number");
      return;
    }
    setBusy(true);
    try {
      const { gmailMasked } = await apiForgotLookup(phone);
      setGmailMasked(gmailMasked);
      setStep("verify");
    } catch (e: any) {
      setError(e?.message || "Unable to find your account");
    } finally {
      setBusy(false);
    }
  };

  const onSendOtp = async () => {
    setError(undefined);
    setBusy(true);
    try {
      const r = await apiForgotSendOtp(phone);
      setGmailMasked(r.gmailMasked || gmailMasked);
      setOtpSent(true);
      setOtp("");
      setResendIn(r.resendAfterSeconds || 60);
      setOtpExpiresIn(r.expiresInSeconds || 300);
      toast.success(`OTP sent to ${r.gmailMasked || gmailMasked}`);
    } catch (e: any) {
      setError(e?.message || "Could not send OTP");
    } finally {
      setBusy(false);
    }
  };

  const onVerifyOtp = async () => {
    setError(undefined);
    if (!/^\d{6}$/.test(otp)) {
      setError("Enter the 6-digit OTP");
      return;
    }
    setBusy(true);
    try {
      const { resetToken } = await apiForgotVerifyOtp(phone, otp);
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
        const match = list.find(
          (u) => u.phone.replace(/\D/g, "").endsWith(phone),
        );
        if (match) await updateUser(match.id, { pin: newPin } as any);
      } catch {
        // Best-effort local update; server is source of truth
      }
      setStep("done");
      toast.success("PIN updated. You can now sign in.");
    } catch (e: any) {
      setError(e?.message || "Failed to reset PIN");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="Forgot PIN" subtitle="Recover your account" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <Stepper step={step} />

          {step === "identify" && (
            <View style={styles.card}>
              <View style={styles.headerRow}>
                <Ionicons
                  name="call-outline"
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.cardTitle}>Identify your account</Text>
              </View>
              <Text style={styles.cardHint}>
                Enter the mobile number registered with your account.
              </Text>

              {/* Country code is fixed — this app is India-only. */}
              <Text style={styles.fieldLabel}>Registered Mobile Number</Text>
              <View style={[styles.phoneRow, error ? styles.phoneRowErr : null]}>
                <View style={styles.ccBox}>
                  <Text style={styles.ccText}>+91</Text>
                </View>
                <AppTextInput
                  testID="forgot-phone"
                  value={phone}
                  onChangeText={(t) => {
                    setPhone(t.replace(/\D/g, "").slice(0, 10));
                    setError(undefined);
                  }}
                  keyboardType="number-pad"
                  maxLength={10}
                  placeholder="10-digit mobile"
                  placeholderTextColor={colors.muted}
                  style={styles.phoneInput}
                />
              </View>

              {error ? <Text style={styles.errText}>{error}</Text> : null}
              {error && /No Gmail ID linked/i.test(error) ? (
                <View style={styles.helpBox}>
                  <Text style={styles.helpTitle}>How to fix this</Text>
                  <Text style={styles.helpBody}>
                    Your account has no Gmail ID linked, so we can&apos;t email
                    you a verification code. Ask your admin (or the Super
                    Admin if you are an admin) to open Manage → Users, edit
                    your account, and set a new PIN — and add a Gmail ID so
                    future resets work on your own.
                  </Text>
                </View>
              ) : null}
              <Button
                testID="forgot-continue"
                label={busy ? "Checking…" : "Continue"}
                onPress={onIdentify}
                disabled={busy}
                fullWidth
              />
              {error && /No Gmail ID linked/i.test(error) ? (
                <Pressable
                  testID="forgot-back-to-login"
                  onPress={() => router.replace("/login")}
                  hitSlop={8}
                  style={{ alignSelf: "center", marginTop: spacing.md }}
                >
                  <Text style={styles.linkText}>Back to Login</Text>
                </Pressable>
              ) : null}
            </View>
          )}

          {step === "verify" && (
            <View style={styles.card}>
              <View style={styles.headerRow}>
                <Ionicons
                  name="mail-outline"
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.cardTitle}>Verify your email</Text>
              </View>
              <Text style={styles.cardHint}>
                For your security, the OTP can only go to the Gmail ID
                already linked to this account.
              </Text>

              {/* Masked linked Gmail — never editable here. */}
              <View style={styles.gmailBox} testID="forgot-gmail-masked">
                <Ionicons
                  name="logo-google"
                  size={18}
                  color={colors.brandPrimary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.gmailLabel}>Registered Gmail ID</Text>
                  <Text style={styles.gmailValue}>{gmailMasked}</Text>
                </View>
                <Ionicons
                  name="lock-closed-outline"
                  size={14}
                  color={colors.muted}
                />
              </View>

              {!otpSent ? (
                <Button
                  testID="forgot-send-otp"
                  label={busy ? "Sending…" : "Send OTP"}
                  onPress={onSendOtp}
                  disabled={busy}
                  fullWidth
                />
              ) : (
                <>
                  <Field
                    testID="forgot-otp"
                    label="Enter 6-Digit OTP"
                    value={otp}
                    onChangeText={(t) => {
                      setOtp(t.replace(/\D/g, "").slice(0, 6));
                      setError(undefined);
                    }}
                    keyboardType="number-pad"
                    maxLength={6}
                    mono
                    placeholder="••••••"
                  />
                  <Text style={styles.otpNote}>
                    Code expires in {Math.round(otpExpiresIn / 60)} minutes.
                  </Text>
                  {error ? <Text style={styles.errText}>{error}</Text> : null}
                  <Button
                    testID="forgot-verify-otp"
                    label={busy ? "Verifying…" : "Verify OTP"}
                    onPress={onVerifyOtp}
                    disabled={busy}
                    fullWidth
                  />
                  <Pressable
                    testID="forgot-resend-otp"
                    onPress={onSendOtp}
                    disabled={busy || resendIn > 0}
                    hitSlop={8}
                    style={({ pressed }) => ({
                      alignSelf: "center",
                      marginTop: spacing.md,
                      opacity: resendIn > 0 ? 0.5 : pressed ? 0.7 : 1,
                    })}
                  >
                    <Text style={styles.linkText}>
                      {resendIn > 0
                        ? `Resend OTP in ${resendIn}s`
                        : "Resend OTP"}
                    </Text>
                  </Pressable>
                </>
              )}
              {error && !otpSent ? (
                <Text style={styles.errText}>{error}</Text>
              ) : null}
              <Pressable
                onPress={() => {
                  setStep("identify");
                  setOtpSent(false);
                  setOtp("");
                  setError(undefined);
                }}
                style={{ alignSelf: "center", marginTop: 10 }}
                hitSlop={8}
              >
                <Text style={styles.linkText}>Back</Text>
              </Pressable>
            </View>
          )}

          {step === "reset" && (
            <View style={styles.card}>
              <View style={styles.headerRow}>
                <Ionicons
                  name="key-outline"
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.cardTitle}>Reset your PIN</Text>
              </View>
              <Text style={styles.cardHint}>
                Pick a new 4-digit PIN. You&apos;ll use this to sign in next
                time.
              </Text>
              <Field
                testID="forgot-newpin"
                label="Enter New 4-Digit PIN"
                value={newPin}
                onChangeText={(t) => {
                  setNewPin(t.replace(/\D/g, "").slice(0, 4));
                  setError(undefined);
                }}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                mono
              />
              <Field
                testID="forgot-newpin2"
                label="Confirm New 4-Digit PIN"
                value={newPin2}
                onChangeText={(t) => {
                  setNewPin2(t.replace(/\D/g, "").slice(0, 4));
                  setError(undefined);
                }}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                mono
              />
              {error ? <Text style={styles.errText}>{error}</Text> : null}
              <Button
                testID="forgot-reset"
                label={busy ? "Saving…" : "Reset PIN"}
                onPress={onReset}
                disabled={busy}
                fullWidth
              />
            </View>
          )}

          {step === "done" && (
            <View style={styles.card}>
              <View style={styles.doneWrap}>
                <View style={styles.successCircle}>
                  <Ionicons
                    name="checkmark"
                    size={36}
                    color={colors.onBrand}
                  />
                </View>
                <Text style={styles.doneTitle}>PIN Reset Successfully</Text>
                <Text style={styles.doneHint}>
                  Your PIN has been reset. Login with your new PIN.
                </Text>
                <Button
                  testID="forgot-done"
                  label="Back to Login"
                  onPress={() => router.replace("/login")}
                  fullWidth
                />
              </View>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Stepper({ step }: { step: Step }) {
  const idx = step === "identify" ? 0 : step === "verify" ? 1 : 2;
  const labels = ["Identify", "Verify", "Reset"];
  return (
    <View style={styles.stepper}>
      {labels.map((l, i) => (
        <View key={l} style={styles.stepItem}>
          <View
            style={[
              styles.stepDot,
              i <= idx && { backgroundColor: colors.brandPrimary },
              i === idx && { transform: [{ scale: 1.15 }] },
            ]}
          >
            <Text
              style={[
                styles.stepDotText,
                i <= idx && { color: colors.onBrand },
              ]}
            >
              {i + 1}
            </Text>
          </View>
          <Text
            style={[
              styles.stepLabel,
              i <= idx && { color: colors.onSurface, fontWeight: "800" },
            ]}
          >
            {l}
          </Text>
          {i < labels.length - 1 ? (
            <View
              style={[
                styles.stepLine,
                i < idx && { backgroundColor: colors.brandPrimary },
              ]}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.md,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  cardHint: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
    marginBottom: spacing.md,
  },
  qLabel: {
    marginTop: spacing.sm,
    marginBottom: 6,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  // Email-OTP step (Oct 2026 redesign — replaces security questions)
  fieldLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    marginBottom: spacing.sm,
    overflow: "hidden",
  },
  phoneRowErr: { borderColor: colors.error },
  ccBox: {
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    backgroundColor: colors.surfaceTertiary,
    borderRightWidth: 1,
    borderRightColor: colors.border,
  },
  ccText: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
  },
  phoneInput: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: 16,
    fontWeight: "600",
    color: colors.onSurface,
  },
  gmailBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginBottom: spacing.md,
  },
  gmailLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  gmailValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 1,
  },
  otpNote: {
    fontSize: 11,
    color: colors.muted,
    marginTop: -4,
    marginBottom: spacing.sm,
  },
  errText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  helpBox: {
    marginTop: 8,
    marginBottom: 12,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  helpTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  helpBody: {
    fontSize: 12,
    color: colors.onSurface,
    fontWeight: "600",
    lineHeight: 17,
  },
  linkText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "700",
    textDecorationLine: "underline",
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
  },
  stepItem: {
    flex: 1,
    alignItems: "center",
    position: "relative",
  },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.divider,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 1,
  },
  stepDotText: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.muted,
  },
  stepLabel: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
  },
  stepLine: {
    position: "absolute",
    top: 13,
    left: "60%",
    right: "-40%",
    height: 2,
    backgroundColor: colors.divider,
  },
  doneWrap: {
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  successCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
  },
  doneTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: colors.onSurface,
  },
  doneHint: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    fontWeight: "600",
  },
});
