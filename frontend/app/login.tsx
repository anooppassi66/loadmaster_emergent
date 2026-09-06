import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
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
import AsyncStorage from "@react-native-async-storage/async-storage";
import { listUsers, signInByRole } from "../src/store";
import type { UserRole } from "../src/types";
import { useAuth } from "../src/auth";
import { colors, spacing } from "../src/theme";
import { ActionSheet } from "../src/ActionSheet";
import { useToast } from "../src/Toast";

const ROLES: { value: UserRole; label: string; hint: string }[] = [
  { value: "super_admin", label: "Super Admin", hint: "Full access & user management" },
  { value: "admin", label: "Admin", hint: "Manage trips, customers, payments" },
  { value: "supervisor", label: "Supervisor", hint: "Add trips (as drafts) for approval" },
];

function roleIconFor(r: UserRole): any {
  if (r === "super_admin") return "star-outline";
  if (r === "admin") return "shield-outline";
  return "person-outline";
}

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { refresh } = useAuth();

  const [availableRoles, setAvailableRoles] = useState<Set<UserRole>>(new Set());
  const [selectedRole, setSelectedRole] = useState<UserRole | null>(null);
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{ role?: string; pwd?: string }>({});
  const [busy, setBusy] = useState(false);
  const [anyUser, setAnyUser] = useState(true);

  const load = useCallback(async () => {
    const list = await listUsers();
    setAvailableRoles(new Set(list.map((u) => u.role)));
    setAnyUser(list.length > 0);
    const last = (await AsyncStorage.getItem(
      "gsm:last_login_role",
    )) as UserRole | null;
    if (last && list.some((u) => u.role === last)) setSelectedRole(last);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selectedRoleMeta = useMemo(
    () => ROLES.find((r) => r.value === selectedRole) || null,
    [selectedRole],
  );

  const onLogin = async () => {
    const errs: typeof errors = {};
    if (!selectedRole) errs.role = "Please select your role";
    if (!/^\d{4}$/.test(password)) errs.pwd = "Enter your 4-digit password";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const u = await signInByRole(selectedRole!, password);
      await AsyncStorage.setItem("gsm:last_login_role", u.role);
      await refresh();
      toast.show(`Welcome, ${u.name} 👋`);
      if (u.role === "supervisor") router.replace("/(tabs)/trips");
      else router.replace("/(tabs)");
    } catch (e: any) {
      toast.show(e?.message || "Incorrect password", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#EAF2FA" }}>
      <LinearGradient
        colors={["#DCEBFA", "#F5F0E6", "#F1EFEA"]}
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
            <Text style={styles.gsmText}>GSM</Text>
            <Text style={styles.suppliersText}>SUPPLIERS</Text>
            <View style={styles.tagWrap}>
              <View style={styles.tagLine} />
              <Text style={styles.tagText}>GOOD SERVICE & MATERIALS</Text>
              <View style={styles.tagLine} />
            </View>
          </View>

          {/* Welcome Card */}
          <View style={styles.card}>
            <Text style={styles.welcome}>Welcome</Text>
            <Text style={styles.subtitle}>
              Login to your GSM Suppliers account
            </Text>

            {/* Role selector — thick outlined pill */}
            <Pressable
              testID="login-role-btn"
              onPress={() => setPickerOpen(true)}
              style={[
                styles.roleRow,
                errors.role ? { borderColor: colors.error } : null,
              ]}
              hitSlop={4}
            >
              <View style={styles.iconLeft}>
                <Ionicons
                  name={roleIconFor(selectedRole || "supervisor")}
                  size={26}
                  color="#0F172A"
                />
              </View>
              <View style={{ flex: 1 }}>
                {selectedRoleMeta ? (
                  <>
                    <Text style={styles.selectedTitle} numberOfLines={1}>
                      {selectedRoleMeta.label}
                    </Text>
                    <Text style={styles.selectedSub}>
                      {selectedRoleMeta.hint}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.placeholder}>Select Role</Text>
                )}
              </View>
              <Ionicons name="chevron-down" size={22} color="#0F172A" />
            </Pressable>
            {errors.role ? (
              <Text style={styles.errText}>{errors.role}</Text>
            ) : null}

            {/* Password */}
            <View
              style={[
                styles.pwdRow,
                { marginTop: spacing.md },
                errors.pwd ? { borderColor: colors.error } : null,
              ]}
            >
              <View style={styles.iconLeft}>
                <Ionicons name="lock-closed-outline" size={24} color="#0F172A" />
              </View>
              <TextInput
                testID="login-password"
                value={password}
                onChangeText={(t) => {
                  setPassword(t.replace(/[^\d]/g, "").slice(0, 4));
                  if (errors.pwd) setErrors((e) => ({ ...e, pwd: undefined }));
                }}
                placeholder="Password"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                secureTextEntry={!showPwd}
                maxLength={4}
                style={styles.pwdInput}
              />
              <Pressable
                onPress={() => setShowPwd((v) => !v)}
                hitSlop={8}
                style={styles.eyeBtn}
                testID="login-toggle-pwd"
              >
                <Ionicons
                  name={showPwd ? "eye-outline" : "eye-off-outline"}
                  size={22}
                  color="#64748B"
                />
              </Pressable>
            </View>
            {errors.pwd ? (
              <Text style={styles.errText}>{errors.pwd}</Text>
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
        </ScrollView>
      </KeyboardAvoidingView>

      <ActionSheet
        testID="login-role-picker"
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Select Role"
        subtitle="Pick your role, then enter your password"
        actions={ROLES.filter((r) => availableRoles.has(r.value) || !anyUser).map(
          (r) => ({
            key: r.value,
            label: `${r.label} — ${r.hint}`,
            icon:
              r.value === "super_admin"
                ? "★"
                : r.value === "admin"
                  ? "◆"
                  : "●",
            tone: "brand",
            testID: `login-role-${r.value}`,
            onPress: () => {
              setSelectedRole(r.value);
              setErrors((e) => ({ ...e, role: undefined }));
            },
          }),
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
  },
  leftLabel: { alignSelf: "flex-start" },
  leftLabelText: {
    color: "#0F172A",
    fontWeight: "900",
    fontSize: 14,
    letterSpacing: 0.4,
    lineHeight: 18,
  },
  leftUnderline: {
    marginTop: 6,
    width: 44,
    height: 3,
    backgroundColor: "#DC2626",
    borderRadius: 2,
  },
  rightLabel: { alignSelf: "flex-start", alignItems: "flex-end" },
  rightLine1: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
    lineHeight: 26,
  },
  rightLine2: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
    lineHeight: 26,
  },
  rightLine3: {
    color: "#0F172A",
    fontStyle: "italic",
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.5,
    lineHeight: 26,
  },
  rightUnderline: {
    marginTop: 6,
    width: 78,
    height: 3,
    backgroundColor: "#DC2626",
    borderRadius: 2,
  },
  logoWrap: {
    alignItems: "center",
    marginTop: spacing.xl,
    marginBottom: spacing.xl,
  },
  gsmText: {
    color: "#DC2626",
    fontSize: 96,
    fontWeight: "900",
    letterSpacing: 2,
    lineHeight: 96,
  },
  suppliersText: {
    color: "#0F172A",
    fontSize: 42,
    fontWeight: "900",
    letterSpacing: 4,
    marginTop: 2,
  },
  tagWrap: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
  },
  tagLine: { width: 40, height: 1.5, backgroundColor: "#0F172A" },
  tagText: {
    color: "#0F172A",
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 2,
    marginHorizontal: 10,
  },
  card: {
    marginHorizontal: spacing.lg,
    backgroundColor: "#FFFFFF",
    borderRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  welcome: {
    fontSize: 34,
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    letterSpacing: -0.6,
  },
  subtitle: {
    marginTop: 6,
    fontSize: 14,
    color: "#475569",
    textAlign: "center",
    marginBottom: spacing.lg,
  },
  roleRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    paddingHorizontal: spacing.md,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 2,
    borderColor: "#0F172A",
  },
  pwdRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 60,
    paddingHorizontal: spacing.md,
    borderRadius: 14,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  iconLeft: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 6,
  },
  placeholder: {
    color: "#0F172A",
    fontSize: 17,
    fontWeight: "800",
  },
  selectedTitle: {
    color: "#0F172A",
    fontSize: 17,
    fontWeight: "900",
  },
  selectedSub: {
    color: "#64748B",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
    marginTop: 2,
  },
  pwdInput: {
    flex: 1,
    fontSize: 17,
    color: "#0F172A",
    fontWeight: "700",
    paddingVertical: Platform.OS === "ios" ? 14 : 8,
  },
  eyeBtn: { padding: 6 },
  errText: {
    marginTop: 6,
    marginLeft: 8,
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
  },
  loginBtn: {
    marginTop: spacing.lg,
    height: 60,
    borderRadius: 14,
    backgroundColor: "#DC2626",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#DC2626",
    shadowOpacity: 0.3,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  loginBtnText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  taglineWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.lg,
  },
  taglineLine: {
    flex: 1,
    maxWidth: 30,
    height: 1,
    backgroundColor: "#CBD5E1",
  },
  tagline: {
    marginHorizontal: 10,
    color: "#334155",
    fontSize: 13,
    fontStyle: "italic",
    fontWeight: "700",
  },
  linkText: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: "700",
  },
});
