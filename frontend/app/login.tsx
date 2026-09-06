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
import { signIn } from "../src/store";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { refresh } = useAuth();
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [errors, setErrors] = useState<{ phone?: string; pin?: string }>({});
  const [busy, setBusy] = useState(false);

  const onSubmit = async () => {
    const errs: typeof errors = {};
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "Enter your 4-digit PIN";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const u = await signIn(phone, pin);
      await refresh();
      toast.show(`Welcome, ${u.name} 👋`);
      router.replace("/(tabs)");
    } catch (e: any) {
      toast.show(e?.message || "Sign in failed", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <View style={[styles.hero, { paddingTop: insets.top + spacing.xl }]}>
        <Text style={styles.eyebrow}>GSM Suppliers</Text>
        <Text style={styles.title}>Sign in</Text>
        <Text style={styles.sub}>Enter your phone number and 4-digit PIN.</Text>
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
              testID="login-phone"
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
              testID="login-pin"
              label="4-digit PIN"
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined }));
              }}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
              mono
              error={errors.pin}
            />
            <Button
              testID="login-submit"
              label={busy ? "Signing in…" : "Sign In"}
              onPress={onSubmit}
              disabled={busy}
              fullWidth
            />
          </View>
          <Pressable
            testID="login-open-onboarding"
            onPress={() => router.replace("/onboarding")}
            hitSlop={8}
            style={{ alignSelf: "center", marginTop: spacing.md }}
          >
            <Text style={styles.linkText}>
              First time here? Create Super Admin
            </Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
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
});
