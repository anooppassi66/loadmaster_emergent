import { useRouter } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { apiForgotReset, apiForgotStart, apiForgotVerify } from "../src/api";
import { updateUser, listUsers } from "../src/store";
import type { UserRole } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { ActionSheet } from "../src/ActionSheet";
import { useToast } from "../src/Toast";

const ROLES: { value: UserRole; label: string; hint: string }[] = [
  { value: "super_admin", label: "Super Admin", hint: "The main account" },
  { value: "admin", label: "Admin", hint: "Manages day-to-day work" },
  { value: "supervisor", label: "Supervisor", hint: "Adds draft trips" },
];

type Step = "identify" | "answer" | "reset" | "done";

export default function ForgotPinScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const [step, setStep] = useState<Step>("identify");
  const [role, setRole] = useState<UserRole | null>(null);
  const [phone, setPhone] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPin, setNewPin] = useState("");
  const [newPin2, setNewPin2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const roleLabel =
    ROLES.find((r) => r.value === role)?.label || "Choose role";

  const onIdentify = async () => {
    setError(undefined);
    if (!role) {
      setError("Pick a role");
      return;
    }
    if (!/^\d{10}$/.test(phone)) {
      setError("Enter your 10-digit phone number");
      return;
    }
    setBusy(true);
    try {
      const { question } = await apiForgotStart(role, phone);
      setQuestion(question);
      setStep("answer");
    } catch (e: any) {
      setError(e?.message || "Unable to start recovery");
    } finally {
      setBusy(false);
    }
  };

  const onVerify = async () => {
    setError(undefined);
    if (!answer.trim()) {
      setError("Answer is required");
      return;
    }
    if (!role) return;
    setBusy(true);
    try {
      const { resetToken } = await apiForgotVerify(role, phone, answer.trim());
      setResetToken(resetToken);
      setStep("reset");
    } catch (e: any) {
      setError(e?.message || "Incorrect answer");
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
          (u) => u.role === role && u.phone.replace(/\D/g, "").endsWith(phone),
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
                  name="person-circle-outline"
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.cardTitle}>Who are you?</Text>
              </View>
              <Text style={styles.cardHint}>
                Pick your role and enter the phone number linked to the
                account.
              </Text>

              <SelectRow
                testID="forgot-role"
                label="Role"
                value={role ? roleLabel : undefined}
                placeholder="Choose your role"
                onPress={() => setPickerOpen(true)}
              />

              <Field
                testID="forgot-phone"
                label="Phone Number"
                value={phone}
                onChangeText={(t) => {
                  setPhone(t.replace(/\D/g, "").slice(0, 10));
                  setError(undefined);
                }}
                keyboardType="number-pad"
                maxLength={10}
                mono
                placeholder="10-digit mobile"
              />

              {error ? <Text style={styles.errText}>{error}</Text> : null}
              {error && /No recovery question/i.test(error) ? (
                <View style={styles.helpBox}>
                  <Text style={styles.helpTitle}>How to fix this</Text>
                  <Text style={styles.helpBody}>
                    {role === "supervisor"
                      ? "Ask your Admin to open Manage → Users, edit your account, and set a new PIN. Sign in with the new PIN, then set a recovery question from Profile so future resets work on your own."
                      : role === "admin"
                        ? "Ask the Super Admin to open Manage → Users, edit your account, and set a new PIN. Sign in with the new PIN, then set a recovery question from Profile so future resets work on your own."
                        : "Contact support to reset the Super Admin PIN."}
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
              {error && /No recovery question/i.test(error) ? (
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

          {step === "answer" && (
            <View style={styles.card}>
              <View style={styles.headerRow}>
                <Ionicons
                  name="help-circle-outline"
                  size={20}
                  color={colors.brandPrimary}
                />
                <Text style={styles.cardTitle}>Recovery question</Text>
              </View>
              <View style={styles.questionBox}>
                <Text style={styles.questionText}>{question}</Text>
              </View>
              <Field
                testID="forgot-answer"
                label="Your Answer"
                value={answer}
                onChangeText={(t) => {
                  setAnswer(t);
                  setError(undefined);
                }}
                placeholder="Type your answer"
                autoCapitalize="none"
              />
              {error ? <Text style={styles.errText}>{error}</Text> : null}
              <Button
                testID="forgot-verify"
                label={busy ? "Verifying…" : "Verify"}
                onPress={onVerify}
                disabled={busy}
                fullWidth
              />
              <Pressable
                onPress={() => setStep("identify")}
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
                <Text style={styles.cardTitle}>Set a new PIN</Text>
              </View>
              <Text style={styles.cardHint}>
                Pick a new 4-digit PIN. You&apos;ll use this to sign in next
                time.
              </Text>
              <Field
                testID="forgot-newpin"
                label="New PIN"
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
                label="Confirm New PIN"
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
                <Text style={styles.doneTitle}>PIN Updated</Text>
                <Text style={styles.doneHint}>
                  Your PIN has been reset. Sign in with your new PIN.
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

      <ActionSheet
        testID="forgot-role-picker"
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Select Role"
        subtitle="Which account are you recovering?"
        actions={ROLES.map((r) => ({
          key: r.value,
          label: `${r.label} — ${r.hint}`,
          tone: "brand",
          testID: `forgot-role-${r.value}`,
          onPress: () => {
            setRole(r.value);
            setError(undefined);
          },
        }))}
      />
    </View>
  );
}

function Stepper({ step }: { step: Step }) {
  const idx = step === "identify" ? 0 : step === "answer" ? 1 : 2;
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
  questionBox: {
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  questionText: {
    color: colors.brandPrimary,
    fontSize: 14,
    fontWeight: "800",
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
