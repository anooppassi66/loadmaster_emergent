import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { hasAnyUser, signIn } from "../src/store";
import { pullFromServer } from "../src/sync";
import { apiGetBusinessSettings } from "../src/api";
import { useAuth } from "../src/auth";
import { colors, spacing } from "../src/theme";
import { useToast } from "../src/Toast";

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { refresh } = useAuth();

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [errors, setErrors] = useState<{ phone?: string; pin?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [anyUser, setAnyUser] = useState(true);
  const [brand, setBrand] = useState<{
    name: string;
    tagline: string;
    logo?: string;
  }>({ name: "GSM Suppliers", tagline: "GOOD SERVICE & MATERIALS" });

  const load = useCallback(async () => {
    // Pull latest users from server so multi-device login works.
    try {
      await pullFromServer();
    } catch {
      // offline — fall back to local cache
    }
    const has = await hasAnyUser();
    setAnyUser(has);
    const lastPhone = await AsyncStorage.getItem("gsm:last_login_phone");
    if (lastPhone) setPhone(lastPhone);
    try {
      const s = await apiGetBusinessSettings();
      setBrand({
        name: s.businessName || "GSM Suppliers",
        tagline: (s.tagline || "Good Service & Materials").toUpperCase(),
        logo: s.logo,
      });
    } catch {
      // keep defaults
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const onLogin = async () => {
    const errs: typeof errors = {};
    const p = phone.replace(/\D/g, "");
    if (p.length < 10) errs.phone = "Enter a valid phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "Enter your 4-digit PIN";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const u = await signIn(p, pin);
      await AsyncStorage.setItem("gsm:last_login_phone", p);
      // Full data pull after login so local cache mirrors the cloud
      try {
        await pullFromServer();
      } catch {
        /* offline is ok */
      }
      await refresh();
      toast.show(`Welcome, ${u.name} 👋`);
      if (u.role === "supervisor") router.replace("/(tabs)/trips");
      else router.replace("/(tabs)");
    } catch (e: any) {
      const msg = e?.message || "Phone number and PIN do not match";
      // Show generic error under form + red borders on both fields
      setErrors({ form: msg });
      toast.show(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#EAF2FA" }}>
      <LinearGradient
        colors={["#E8F1FB", "#F3F7FC", "#FFFFFF"]}
        start={{ x: 0.2, y: 0 }}
        end={{ x: 0.8, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingTop: insets.top + spacing.md,
            paddingBottom: insets.bottom,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Top decorative labels */}
          <View style={styles.topRow}>
            <View style={styles.leftLabel}>
              <Text style={styles.leftLabelText}>QUALITY</Text>
              <Text style={styles.leftLabelText}>MATERIALS</Text>
              <Text style={styles.leftLabelText}>RELIABLE</Text>
              <Text style={styles.leftLabelText}>SUPPLY</Text>
              <View style={styles.leftUnderline} />
            </View>
            <View style={styles.rightLabel}>
              <Text style={styles.rightLine1}>Building</Text>
              <Text style={styles.rightLine2}>a Stronger</Text>
              <Text style={styles.rightLine3}>Tomorrow</Text>
              <View style={styles.rightUnderline} />
            </View>
          </View>

          {/* Brand logo */}
          <View style={styles.logoWrap}>
            {brand.logo ? (
              <Image
                source={{ uri: brand.logo }}
                style={styles.brandLogoImg}
                resizeMode="contain"
              />
            ) : (
              <>
                <Text style={styles.gsmText}>GSM</Text>
                <Text style={styles.suppliersText}>SUPPLIERS</Text>
              </>
            )}
            {brand.logo ? (
              <Text style={styles.brandNameText}>{brand.name}</Text>
            ) : null}
            <View style={styles.tagWrap}>
              <View style={styles.tagLine} />
              <Text style={styles.tagText}>{brand.tagline}</Text>
              <View style={styles.tagLine} />
            </View>
          </View>

          {/* Welcome Card */}
          <View style={styles.card}>
            <Text style={styles.welcome}>Welcome</Text>
            <Text style={styles.subtitle}>
              Sign in with your phone number and 4-digit PIN
            </Text>

            {/* Phone */}
            <View
              style={[
                styles.inputRow,
                { marginTop: 4 },
                errors.phone || errors.form ? { borderColor: colors.error } : null,
              ]}
            >
              <View style={styles.iconLeft}>
                <Ionicons name="call-outline" size={20} color="#0F172A" />
              </View>
              <TextInput
                testID="login-phone"
                value={phone}
                onChangeText={(t) => {
                  setPhone(t.replace(/[^\d]/g, "").slice(0, 15));
                  if (errors.phone || errors.form)
                    setErrors((e) => ({ ...e, phone: undefined, form: undefined }));
                }}
                placeholder="Phone number"
                placeholderTextColor="#94A3B8"
                keyboardType="phone-pad"
                maxLength={15}
                style={styles.textInput}
                autoComplete="tel"
              />
            </View>
            {errors.phone ? (
              <Text style={styles.errText}>{errors.phone}</Text>
            ) : null}

            {/* PIN */}
            <View
              style={[
                styles.inputRow,
                { marginTop: spacing.md, backgroundColor: "#F1F5F9", borderColor: "#E2E8F0" },
                errors.pin || errors.form ? { borderColor: colors.error } : null,
              ]}
            >
              <View style={styles.iconLeft}>
                <Ionicons name="lock-closed-outline" size={20} color="#0F172A" />
              </View>
              <TextInput
                testID="login-pin"
                value={pin}
                onChangeText={(t) => {
                  setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                  if (errors.pin || errors.form)
                    setErrors((e) => ({ ...e, pin: undefined, form: undefined }));
                }}
                placeholder="4-digit PIN"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                secureTextEntry={!showPin}
                maxLength={4}
                style={styles.textInput}
              />
              <Pressable
                onPress={() => setShowPin((v) => !v)}
                hitSlop={8}
                style={styles.eyeBtn}
                testID="login-toggle-pin"
              >
                <Ionicons
                  name={showPin ? "eye-outline" : "eye-off-outline"}
                  size={18}
                  color="#64748B"
                />
              </Pressable>
            </View>
            {errors.pin ? (
              <Text style={styles.errText}>{errors.pin}</Text>
            ) : null}
            {errors.form ? (
              <Text style={[styles.errText, { marginTop: 6 }]}>{errors.form}</Text>
            ) : null}

            <Pressable
              testID="login-submit"
              onPress={onLogin}
              disabled={busy}
              style={({ pressed }) => [
                styles.loginBtn,
                pressed && { opacity: 0.9 },
                busy && { opacity: 0.7 },
              ]}
            >
              <Text style={styles.loginBtnText}>
                {busy ? "Signing in…" : "Login"}
              </Text>
            </Pressable>

            <Pressable
              testID="login-forgot"
              onPress={() => router.push("/forgot-pin")}
              hitSlop={8}
              style={{ alignSelf: "center", marginTop: 12 }}
            >
              <Text style={styles.forgotText}>Forgot PIN?</Text>
            </Pressable>

            <Pressable
              testID="login-open-register"
              onPress={() => router.push("/onboarding")}
              hitSlop={8}
              style={{ alignSelf: "center", marginTop: 10 }}
            >
              <Text style={styles.registerText}>
                New user?{" "}
                <Text style={{ textDecorationLine: "underline" }}>Register</Text>
              </Text>
            </Pressable>

            <View style={styles.taglineWrap}>
              <View style={styles.taglineLine} />
              <Text style={styles.tagline}>
                Let&apos;s build a better tomorrow together
              </Text>
              <View style={styles.taglineLine} />
            </View>

            {!anyUser ? (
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
            ) : null}
          </View>

          <View style={{ height: spacing.xl }} />

          {/* Illuminated bottom feature strip */}
          <View style={[styles.features, { paddingBottom: insets.bottom + 8 }]}>
            <View style={styles.featCell}>
              <View style={styles.featIcon}>
                <MaterialCommunityIcons name="office-building" size={16} color="#0F172A" />
              </View>
              <Text style={styles.featLabel}>Quality{"\n"}Materials</Text>
            </View>
            <View style={styles.featCell}>
              <View style={styles.featIcon}>
                <MaterialCommunityIcons name="truck-fast-outline" size={16} color="#0F172A" />
              </View>
              <Text style={styles.featLabel}>On-Time{"\n"}Delivery</Text>
            </View>
            <View style={styles.featCell}>
              <View style={styles.featIcon}>
                <Ionicons name="people-outline" size={16} color="#0F172A" />
              </View>
              <Text style={styles.featLabel}>Trusted{"\n"}Partner</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
  },
  leftLabel: { alignSelf: "flex-start" },
  leftLabelText: {
    color: "#0F172A",
    fontWeight: "900",
    fontSize: 11,
    letterSpacing: 0.4,
    lineHeight: 14,
  },
  leftUnderline: {
    marginTop: 4,
    width: 32,
    height: 2,
    backgroundColor: "#DC2626",
    borderRadius: 2,
  },
  rightLabel: { alignSelf: "flex-start", alignItems: "flex-end" },
  rightLine1: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: -0.2,
    lineHeight: 19,
  },
  rightLine2: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: -0.2,
    lineHeight: 19,
  },
  rightLine3: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: -0.2,
    lineHeight: 19,
  },
  rightUnderline: {
    marginTop: 4,
    width: 54,
    height: 2,
    backgroundColor: "#DC2626",
    borderRadius: 2,
  },
  logoWrap: {
    alignItems: "center",
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  gsmText: {
    color: "#DC2626",
    fontSize: 46,
    fontWeight: "900",
    letterSpacing: 1,
    lineHeight: 48,
  },
  suppliersText: {
    color: "#0F172A",
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 2.5,
    marginTop: 2,
  },
  brandLogoImg: {
    width: 96,
    height: 96,
    borderRadius: 16,
    marginBottom: 6,
  },
  brandNameText: {
    color: "#0F172A",
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 0.5,
    marginTop: 2,
  },
  tagWrap: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
  },
  tagLine: { width: 28, height: 1, backgroundColor: "#0F172A" },
  tagText: {
    color: "#0F172A",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.6,
    marginHorizontal: 8,
  },
  card: {
    marginHorizontal: spacing.lg,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  welcome: {
    fontSize: 18,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 11,
    color: "#475569",
    textAlign: "center",
    marginBottom: spacing.md,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 50,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: "#FFFFFF",
    borderWidth: 1.5,
    borderColor: "#0F172A",
  },
  iconLeft: {
    width: 30,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: "#0F172A",
    fontWeight: "700",
    paddingVertical: Platform.OS === "ios" ? 12 : 6,
  },
  eyeBtn: { padding: 6 },
  errText: {
    marginTop: 4,
    marginLeft: 6,
    color: colors.error,
    fontSize: 11,
    fontWeight: "700",
  },
  loginBtn: {
    marginTop: spacing.md,
    height: 48,
    borderRadius: 12,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#DC2626",
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  loginBtnText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  taglineWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.md,
  },
  taglineLine: {
    flex: 1,
    maxWidth: 24,
    height: 1,
    backgroundColor: "#CBD5E1",
  },
  tagline: {
    marginHorizontal: 8,
    color: "#334155",
    fontSize: 11,
    fontStyle: "italic",
    fontWeight: "700",
  },
  linkText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  forgotText: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: "800",
    textDecorationLine: "underline",
  },
  registerText: {
    color: colors.onSurface,
    fontSize: 13,
    fontWeight: "700",
  },
  features: {
    marginTop: spacing.md,
    marginHorizontal: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    shadowColor: "#DC2626",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  featCell: {
    flex: 1,
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 4,
  },
  featIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
  },
  featLabel: {
    color: "#0F172A",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.2,
    textAlign: "center",
    lineHeight: 11,
  },
});
