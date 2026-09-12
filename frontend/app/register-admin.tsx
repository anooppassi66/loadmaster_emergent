import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { addUser } from "../src/store";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { ActionSheet } from "../src/ActionSheet";
import { SECURITY_QUESTIONS } from "../src/types";
import { useToast } from "../src/Toast";

/**
 * Self-service Admin registration. Anyone opening the app for the first
 * time can create their own Admin account here — the Super Admin can
 * later fine-tune their permissions from Manage → Users if needed.
 *
 * Route: /register-admin
 */
export default function RegisterAdminScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState("");
  const [gmail, setGmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [secQ, setSecQ] = useState<string>(SECURITY_QUESTIONS[0]);
  const [secA, setSecA] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    gmail?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
    secA?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  // OTP modal state
  const [otpOpen, setOtpOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpErr, setOtpErr] = useState<string | undefined>(undefined);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);
  // "Pending activation" success dialog shown after the admin is created.
  const [pendingOpen, setPendingOpen] = useState(false);

  // Countdown for the 60s expiry / resend cooldown.
  useEffect(() => {
    if (!otpOpen || otpSecondsLeft <= 0) return;
    const t = setInterval(() => setOtpSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [otpOpen, otpSecondsLeft]);

  const API = (process.env.EXPO_PUBLIC_BACKEND_URL || process.env.EXPO_BACKEND_URL || "").replace(/\/$/, "");

  const requestOtp = async () => {
    setOtpSending(true);
    setOtpErr(undefined);
    try {
      const r = await fetch(`${API}/api/auth/register/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gmail: gmail.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "Could not send OTP");
      setOtpOpen(true);
      setOtp("");
      // Backend now returns expiresIn (5 minutes) — mirror that in the
      // countdown so it stays in sync with the server-side TTL.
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
      // OTP verified → create the admin account & sign in.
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
        securityQuestion: secQ,
        securityAnswer: secA.trim(),
        // Self-registered admins land in "pending" and cannot sign in
        // until the Super Admin activates them.
        status: "pending",
        gmail: gmail.trim(),
      });
      // DO NOT auto sign-in. Show the pending confirmation screen instead.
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
    if (!name.trim()) errs.name = "Enter your full name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail.trim()))
      errs.gmail = "Enter a valid Gmail address";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (pin !== pin2) errs.pin2 = "PINs do not match";
    if (!secA.trim())
      errs.secA = "Answer is required so you can recover your PIN later";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    // Kick off OTP flow — actual account creation happens after verify.
    await requestOtp();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <View style={[styles.hero, { paddingTop: insets.top + spacing.xl }]}>
        <View style={styles.headerRow}>
          <Pressable
            testID="register-admin-back"
            onPress={() => router.back()}
            hitSlop={12}
            style={styles.backBtn}
          >
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
        <Text style={styles.eyebrow}>Register as Admin</Text>
        <Text style={styles.title}>Set up your Admin login</Text>
        <Text style={styles.sub}>
          Enter your phone and a 4-digit PIN. You&apos;ll be signed in as an
          Admin so you can add supervisors and start logging trips right away.
        </Text>
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <Field
              testID="ra-name"
              label="Your Name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
            />
            <Field
              testID="ra-gmail"
              label="Gmail ID"
              placeholder="you@gmail.com"
              value={gmail}
              onChangeText={(t) => {
                setGmail(t);
                setErrors((e) => ({ ...e, gmail: undefined }));
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.gmail}
            />
            <Field
              testID="ra-phone"
              label="Phone Number"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={10}
              mono
              error={errors.phone}
            />
            <Field
              testID="ra-pin"
              label="Set 4-digit PIN"
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined, pin2: undefined }));
              }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              mono
              error={errors.pin}
            />
            <Field
              testID="ra-pin2"
              label="Confirm PIN"
              value={pin2}
              onChangeText={(t) => {
                setPin2(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin2: undefined }));
              }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              mono
              error={errors.pin2}
            />

            <View style={styles.recoveryBox}>
              <View style={styles.recoveryHeader}>
                <Ionicons
                  name="shield-checkmark-outline"
                  size={16}
                  color={colors.brandPrimary}
                />
                <Text style={styles.recoveryTitle}>Recovery question</Text>
              </View>
              <Text style={styles.recoveryHint}>
                You&apos;ll use this to reset your PIN if you forget it.
              </Text>
              <Text style={styles.qLabel}>Question</Text>
              <Pressable
                testID="ra-secq"
                onPress={() => setPickerOpen(true)}
                style={styles.qPicker}
              >
                <Text style={styles.qPickerText} numberOfLines={2}>
                  {secQ}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>
              <Field
                testID="ra-seca"
                label="Answer"
                placeholder="Something only you would know"
                value={secA}
                onChangeText={(t) => {
                  setSecA(t);
                  setErrors((e) => ({ ...e, secA: undefined }));
                }}
                error={errors.secA}
                autoCapitalize="none"
              />
            </View>

            <Button
              testID="ra-submit"
              label={
                busy
                  ? "Creating…"
                  : otpSending
                    ? "Sending OTP…"
                    : "Send OTP & Register"
              }
              onPress={onSubmit}
              disabled={busy || otpSending}
              fullWidth
            />
          </View>
          <Pressable
            testID="ra-open-login"
            onPress={() => router.replace("/login")}
            hitSlop={8}
            style={{ alignSelf: "center", marginTop: spacing.md }}
          >
            <Text style={styles.linkText}>Already have an account? Sign in</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      <ActionSheet
        testID="ra-secq-sheet"
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Pick a recovery question"
        actions={SECURITY_QUESTIONS.map((q) => ({
          key: q,
          label: q,
          onPress: () => {
            setSecQ(q);
            setPickerOpen(false);
          },
        }))}
      />

      {/* OTP verification modal — appears after tapping Send OTP. Verifying
          the 6-digit code is what finally creates the admin account. */}
      <Modal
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
                disabled={otpSecondsLeft > 240 || otpSending}
                onPress={requestOtp}
                style={({ pressed }) => [
                  styles.otpGhostBtn,
                  (otpSecondsLeft > 240 || otpSending) && { opacity: 0.5 },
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
      {/* Post-registration confirmation — appears after the admin record is
          created. The account sits in "pending" until the Super Admin
          activates it, so we never auto sign-in here. */}
      <Modal
        transparent
        visible={pendingOpen}
        animationType="fade"
        onRequestClose={() => setPendingOpen(false)}
      >
        <View style={styles.otpBackdrop}>
          <View style={styles.otpCard}>
            <View style={styles.pendingIconWrap}>
              <Ionicons
                name="hourglass-outline"
                size={28}
                color={colors.brandPrimary}
              />
            </View>
            <Text style={styles.otpTitle}>Awaiting approval</Text>
            <Text style={styles.otpSub}>
              Thanks{name.trim() ? `, ${name.trim().split(" ")[0]}` : ""}! Your
              Admin account was created and is now{" "}
              <Text style={{ fontWeight: "800", color: colors.onSurface }}>
                pending Super Admin activation
              </Text>
              . You&apos;ll be able to sign in as soon as it&apos;s approved.
            </Text>
            <Pressable
              testID="ra-pending-go-login"
              onPress={() => {
                setPendingOpen(false);
                router.replace("/login");
              }}
              style={({ pressed }) => [
                styles.otpPrimaryBtn,
                pressed && { opacity: 0.9 },
                { marginTop: 6 },
              ]}
            >
              <Text style={styles.otpPrimaryBtnText}>Back to Login</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.brand,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerRow: {
    flexDirection: "row",
    marginBottom: spacing.md,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: "#CBD5E1",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  title: { color: "#fff", fontSize: 24, fontWeight: "900", marginTop: 6 },
  sub: { color: "#CBD5E1", fontSize: 13, marginTop: 6, lineHeight: 18 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: -spacing.md,
  },
  linkText: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
  recoveryBox: {
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.brandTertiary,
  },
  recoveryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  recoveryTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.2,
  },
  recoveryHint: {
    marginTop: 4,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  qLabel: {
    marginTop: spacing.sm,
    marginBottom: 6,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  qPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  qPickerText: {
    flex: 1,
    color: colors.onSurface,
    fontSize: 14,
    fontWeight: "700",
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
    backgroundColor: colors.background,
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
  pendingIconWrap: {
    alignSelf: "center",
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
});
