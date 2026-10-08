import { useRouter } from "expo-router";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { addUser, signIn } from "../src/store";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { ActionSheet } from "../src/ActionSheet";
import { SECURITY_QUESTIONS } from "../src/types";
import { useToast } from "../src/Toast";

export default function OnboardingScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { refresh, markSessionUnlocked } = useAuth();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [secQ, setSecQ] = useState<string>(SECURITY_QUESTIONS[0]);
  const [secA, setSecA] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
    secA?: string;
  }>({});
  const [busy, setBusy] = useState(false);

  const onSubmit = async () => {
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = "Enter your full name";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (pin !== pin2) errs.pin2 = "PINs do not match";
    if (!secA.trim())
      errs.secA = "Answer is required so you can recover your PIN later";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await addUser({
        name: name.trim(),
        phone: phone.trim(),
        pin: pin.trim(),
        role: "super_admin",
        securityQuestion: secQ,
        securityAnswer: secA.trim(),
      });
      await signIn(phone.trim(), pin.trim());
      await refresh();
      // Fresh sign-in — bypass App Lock for this session.
      markSessionUnlocked();
      toast.show("Welcome! You are the Super Admin ✨");
      router.replace("/(tabs)");
    } catch (e: any) {
      const msg: string = e?.message || "Failed to create account";
      toast.show(msg, "error");
      // If the phone is already in use (someone else's account on this
      // shared server), gently route to Login.
      if (/user with this phone/i.test(msg)) {
        setTimeout(() => router.replace("/login"), 1600);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <View style={[styles.hero, { paddingTop: insets.top + spacing.xl }]}>
        <Text style={styles.eyebrow}>Welcome to GSM Suppliers</Text>
        <Text style={styles.title}>Create Super Admin</Text>
        <Text style={styles.sub}>
          Register your account here. Once done, you can add Admins and
          Supervisors from Manage Users on the Home screen.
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
              testID="onboard-name"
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
              testID="onboard-phone"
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
              testID="onboard-pin"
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
              testID="onboard-pin2"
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

            {/* Recovery: security question */}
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
                testID="onboard-secq"
                onPress={() => setPickerOpen(true)}
                style={styles.qPicker}
              >
                <Text style={styles.qPickerText} numberOfLines={2}>
                  {secQ}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>

              <Field
                testID="onboard-seca"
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
              testID="onboard-submit"
              label={busy ? "Creating…" : "Create Super Admin"}
              onPress={onSubmit}
              disabled={busy}
              fullWidth
            />
          </View>
          <Pressable
            testID="onboard-open-login"
            onPress={() => router.replace("/login")}
            hitSlop={8}
            style={{ alignSelf: "center", marginTop: spacing.md }}
          >
            <Text style={styles.linkText}>Already have an account? Sign in</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
      <ActionSheet
        testID="onboard-secq-sheet"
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
});
