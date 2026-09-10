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
import { addUser, signIn } from "../src/store";
import { useAuth } from "../src/auth";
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
  const { refresh } = useAuth();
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
        role: "admin",
        securityQuestion: secQ,
        securityAnswer: secA.trim(),
      });
      await signIn(phone.trim(), pin.trim());
      await refresh();
      toast.show(`Welcome, ${name.trim().split(" ")[0]}! 🎉`);
      router.replace("/(tabs)");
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
              label={busy ? "Creating…" : "Create Admin Account"}
              onPress={onSubmit}
              disabled={busy}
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
});
