import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useRouter } from "expo-router";
import { apiBootstrapStatus } from "../src/api";
import { useEffect, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import { addUser, signIn } from "../src/store";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { Button, Field } from "../src/ui";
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
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Creating account...");
  // First-run only: once any account exists this page sends people to Login.
  useEffect(() => {
    apiBootstrapStatus()
      .then((r) => {
        if (r?.hasUsers) router.replace("/login");
      })
      .catch(() => {});
  }, [router]);

  const onSubmit = async () => {
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = "Enter your full name";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (pin !== pin2) errs.pin2 = "PINs do not match";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      await addUser({
        name: name.trim(),
        phone: phone.trim(),
        pin: pin.trim(),
        role: "super_admin",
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
        <Text style={styles.eyebrow}>Welcome to LoadMaster</Text>
        <Text style={styles.title}>Create Super Admin</Text>
        <Text style={styles.sub}>
          Register your account here. Once done, you can add Admins and
          Supervisors from Manage Users on the Home screen.
        </Text>
      </View>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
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

            <Button
              testID="onboard-submit"
              label={"Create Super Admin"}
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
        </KeyboardAwareScrollView>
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
  title: { color: "#fff", fontSize: 24, fontWeight: "800", marginTop: 6 },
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
