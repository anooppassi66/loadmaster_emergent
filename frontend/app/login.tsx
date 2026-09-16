import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ImageBackground,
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
import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  commitSignIn,
  getUserById,
  hasAnyUser,
  updateUser,
  verifyLogin,
} from "../src/store";
import { fullResync } from "../src/sync";
import { apiSend2fa, apiVerify2fa } from "../src/api";
import { getDeviceId, getDeviceLabel } from "../src/deviceId";
import { useAuth } from "../src/auth";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import type { User } from "../src/types";

// Login screen branding is intentionally FIXED to "GSM Suppliers".
// It does NOT read from Business Settings, so the app's identity screen
// always shows the same logo/name to users regardless of admin changes.
const BRAND_TAGLINE = "GOOD SERVICE & MATERIALS";

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { refresh, markSessionUnlocked } = useAuth();

  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [errors, setErrors] = useState<{ phone?: string; pin?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [anyUser, setAnyUser] = useState(true);
  // --- Super Admin two-factor (email OTP) state ---
  // The user object is captured after phone+PIN pass but before we set
  // the session, so we can bail if 2FA fails.
  const [twoFa, setTwoFa] = useState<{
    open: boolean;
    user?: User;
    code: string;
    err?: string;
    sending: boolean;
    verifying: boolean;
    deliveredTo?: string;
    secondsLeft: number;
  }>({ open: false, code: "", sending: false, verifying: false, secondsLeft: 0 });

  // Tick the 5-minute expiry countdown on the 2FA modal.
  useEffect(() => {
    if (!twoFa.open || twoFa.secondsLeft <= 0) return;
    const t = setInterval(
      () =>
        setTwoFa((s) => ({
          ...s,
          secondsLeft: Math.max(0, s.secondsLeft - 1),
        })),
      1000,
    );
    return () => clearInterval(t);
  }, [twoFa.open, twoFa.secondsLeft]);

  const load = useCallback(async () => {
    // Pull latest users from server so multi-device login works. Use
    // a FULL resync (ignore last-sync timestamp) — a stale timestamp
    // from a prior session on this device would return only the delta
    // and skip existing users, making a valid phone appear "unknown".
    try {
      await fullResync();
    } catch {
      // offline — fall back to local cache
    }
    const has = await hasAnyUser();
    setAnyUser(has);
    const lastPhone = await AsyncStorage.getItem("gsm:last_login_phone");
    if (lastPhone) setPhone(lastPhone);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const finalizeLogin = useCallback(
    async (u: User) => {
      await commitSignIn(u);
      await AsyncStorage.setItem("gsm:last_login_phone", u.phone);
      // Full data pull after login so local cache mirrors the cloud
      // exactly — every trip / payment / customer created on any other
      // device becomes visible immediately, regardless of when this
      // device last synced. Backend DB is the single source of truth.
      try {
        await fullResync();
      } catch {
        /* offline is ok */
      }
      await refresh();
      // Explicit sign-in means the session is authenticated & unlocked
      // — AppLockGate will now let us through without a PIN prompt.
      markSessionUnlocked();
      toast.show(`Welcome, ${u.name} 👋`);
      if (u.role === "supervisor") router.replace("/(tabs)/trips");
      else router.replace("/(tabs)");
    },
    [refresh, markSessionUnlocked, router, toast],
  );

  const onLogin = async () => {
    const errs: typeof errors = {};
    const p = phone.replace(/\D/g, "");
    if (!p) errs.phone = "Phone number is required";
    else if (p.length !== 10) errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "Enter your 4-digit PIN";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const u = await verifyLogin(p, pin);
      // Super Admin 2FA gate — only kicks in when:
      //   - the account is a Super Admin
      //   - a Gmail is on file (opt-in via Profile)
      //   - this deviceId is NOT in the trustedDevices list
      // If any of those don't hold, we skip 2FA and sign in directly.
      const deviceId = await getDeviceId();
      const isTrusted =
        Array.isArray(u.trustedDevices) &&
        u.trustedDevices.includes(deviceId);
      const canDo2fa =
        u.role === "super_admin" && !!u.gmail && u.gmail.includes("@");
      if (canDo2fa && !isTrusted) {
        // Fire the code — this can throw if the backend can't email.
        try {
          setTwoFa((s) => ({ ...s, sending: true, err: undefined }));
          const resp = await apiSend2fa(u.id, deviceId);
          setTwoFa({
            open: true,
            user: u,
            code: "",
            sending: false,
            verifying: false,
            deliveredTo: resp.deliveredTo,
            secondsLeft: resp.expiresIn || 300,
          });
        } catch (e: any) {
          setTwoFa((s) => ({ ...s, sending: false }));
          const msg = String(e?.message || "");
          // If the backend says 2FA can't run (no gmail on the server,
          // wrong role, etc.), fall through and sign in normally rather
          // than dead-ending the user. The local cache can be stale
          // versus the server after a DB fix — this keeps login working.
          const opt_out =
            /No Gmail on file for 2FA/i.test(msg) ||
            /2FA is only enabled for the Super Admin/i.test(msg) ||
            /User not found/i.test(msg);
          if (opt_out) {
            try {
              // Best-effort: mirror the server's "no gmail" state into
              // the local cache so we don't hit this on the next login.
              await updateUser(u.id, { gmail: null } as any);
            } catch {
              /* ignore — proceed with sign-in anyway */
            }
            await finalizeLogin(u);
            return;
          }
          setErrors({ form: msg || "Could not send verification code" });
          toast.show(msg || "Could not send verification code", "error");
        }
        return;
      }
      // Regular path — no 2FA required.
      await finalizeLogin(u);
    } catch (e: any) {
      const msg = e?.message || "Phone number and PIN do not match";
      // Show generic error under form + red borders on both fields
      setErrors({ form: msg });
      toast.show(msg, "error");
    } finally {
      setBusy(false);
    }
  };

  const resend2fa = async () => {
    if (!twoFa.user) return;
    setTwoFa((s) => ({ ...s, sending: true, err: undefined }));
    try {
      const deviceId = await getDeviceId();
      const resp = await apiSend2fa(twoFa.user.id, deviceId);
      setTwoFa((s) => ({
        ...s,
        sending: false,
        code: "",
        deliveredTo: resp.deliveredTo,
        secondsLeft: resp.expiresIn || 300,
      }));
      toast.show("New code sent");
    } catch (e: any) {
      setTwoFa((s) => ({
        ...s,
        sending: false,
        err: e?.message || "Could not send code",
      }));
    }
  };

  const submit2fa = async () => {
    if (!twoFa.user) return;
    if (!/^\d{6}$/.test(twoFa.code)) {
      setTwoFa((s) => ({ ...s, err: "Enter the 6-digit code" }));
      return;
    }
    setTwoFa((s) => ({ ...s, verifying: true, err: undefined }));
    try {
      const deviceId = await getDeviceId();
      // Human-readable device label (see `getDeviceLabel` for the OS +
      // browser derivation). Passed to /2fa/verify so the Super Admin's
      // Trusted Devices list can render "Windows · Chrome" instead of a
      // raw UUID.
      const deviceLabel = getDeviceLabel();
      // apiVerify2fa returns the updated user (with the new deviceId
      // appended to trustedDevices). We echo the change into the local
      // store so subsequent sign-ins on the same device skip 2FA even
      // when offline.
      const resp = await apiVerify2fa(
        twoFa.user.id,
        deviceId,
        twoFa.code,
        deviceLabel,
      );
      const serverUser = resp.user as User;
      try {
        await updateUser(serverUser.id, {
          trustedDevices: serverUser.trustedDevices || [deviceId],
        } as any);
      } catch {
        /* local mirror best-effort — server is source of truth */
      }
      const merged =
        (await getUserById(serverUser.id)) || {
          ...twoFa.user,
          trustedDevices: serverUser.trustedDevices || [deviceId],
        };
      setTwoFa({
        open: false,
        code: "",
        sending: false,
        verifying: false,
        secondsLeft: 0,
      });
      await finalizeLogin(merged);
    } catch (e: any) {
      setTwoFa((s) => ({
        ...s,
        verifying: false,
        err: e?.message || "Verification failed",
      }));
    }
  };

  return (
    <ImageBackground
      source={require("../assets/images/login-bg.jpg")}
      resizeMode="cover"
      style={{ flex: 1, width: "100%", height: "100%" }}
      // Solid white fallback while the image decodes so the screen is
      // never a jarring empty color on first paint.
      imageStyle={{ width: "100%", height: "100%" }}
    >
      {/* Soft light overlay so the white welcome card + text stays
          readable across every device size and image crop. */}
      <View pointerEvents="none" style={styles.bgOverlay} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            paddingBottom: insets.bottom + spacing.md,
          }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          bounces={false}
          overScrollMode="never"
        >
          {/* Compact fixed GSM Suppliers wordmark — kept above the
              welcome card so the brand is present even on the login
              screen, now sitting on top of the responsive full-screen
              background image. */}
          <View style={[styles.logoWrap, { marginTop: insets.top + spacing.sm }]}>
            <View style={{ flexDirection: "row", alignItems: "baseline" }}>
              <Text style={styles.gsmText}>GSM</Text>
              <Text style={[styles.suppliersText, { marginLeft: 8 }]}>
                SUPPLIERS
              </Text>
            </View>
            <View style={styles.tagWrap}>
              <View style={styles.tagLine} />
              <Text style={styles.tagText}>{BRAND_TAGLINE}</Text>
              <View style={styles.tagLine} />
            </View>
          </View>

          {/* Material grades strip — matches the reference login art.
              Purely decorative; not clickable. Uses `flexWrap` so on
              narrow devices it wraps to two lines instead of clipping. */}
          <View style={styles.materialsStrip}>
            {[
              "ROBO SAND",
              "20MM",
              "10MM",
              "40MM",
              "6MM",
              "GSB/MIX",
              "RIVER SAND",
            ].map((m, i, arr) => (
              <View
                key={m}
                style={{ flexDirection: "row", alignItems: "center" }}
              >
                <Text style={styles.materialChip}>{m}</Text>
                {i < arr.length - 1 ? (
                  <View style={styles.materialSep} />
                ) : null}
              </View>
            ))}
          </View>

          {/* Script tagline — "Your Construction Partner" with the
              yellow underline swoosh from the reference. */}
          <View style={styles.scriptTagWrap}>
            <Text style={styles.scriptTag}>Your Construction Partner</Text>
            <View style={styles.scriptTagSwoosh} />
          </View>

          {/* Welcome Card — floats on top of the full-screen background */}
          <View style={styles.card}>
            <Text style={styles.welcome}>Welcome</Text>
            <Text style={styles.subtitle}>Sign in to continue</Text>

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
                  setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                  if (errors.phone || errors.form)
                    setErrors((e) => ({ ...e, phone: undefined, form: undefined }));
                }}
                placeholder="10-digit phone number"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={10}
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
              {!busy ? (
                <Ionicons
                  name="arrow-forward"
                  size={20}
                  color="#FFFFFF"
                  style={{ marginLeft: 10 }}
                />
              ) : null}
            </Pressable>

            <Pressable
              testID="login-forgot"
              onPress={() => router.push("/forgot-pin")}
              hitSlop={8}
              style={{ alignSelf: "flex-end", marginTop: 10 }}
            >
              <Text style={styles.forgotText}>Forgot PIN?</Text>
            </Pressable>

            {/* "New here?" divider — thin lines flanking the label. */}
            <View style={styles.newHereWrap}>
              <View style={styles.newHereLine} />
              <Text style={styles.newHereText}>New here?</Text>
              <View style={styles.newHereLine} />
            </View>

            {!anyUser ? (
              <Pressable
                testID="login-open-onboarding"
                onPress={() => router.replace("/onboarding")}
                style={({ pressed }) => [
                  styles.registerBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="person-add-outline"
                  size={18}
                  color={colors.error}
                />
                <Text style={styles.registerBtnText}>
                  Create Super Admin
                </Text>
              </Pressable>
            ) : (
              <Pressable
                testID="login-open-register-admin"
                onPress={() => router.push("/register-admin")}
                style={({ pressed }) => [
                  styles.registerBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="person-add-outline"
                  size={18}
                  color={colors.error}
                />
                <Text style={styles.registerBtnText}>Register as Admin</Text>
              </Pressable>
            )}

            <Text style={styles.registerHint}>
              New user? Register here to create your account and get
              started with GSM Suppliers.
            </Text>
          </View>

          <View style={{ flex: 1, minHeight: spacing.md }} />

          {/* "Let's Build Together" script tag — right-aligned inline
              between the card and the features strip so it never sits
              on top of the Register button on small screens. */}
          <View pointerEvents="none" style={styles.bottomScriptWrap}>
            <Text style={styles.bottomScriptText}>
              {"Let's Build\nTogether"}
            </Text>
            <View style={styles.bottomScriptSwoosh} />
          </View>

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

      {/* Super Admin 2FA modal — appears after phone+PIN pass and the
          device isn't yet in the trustedDevices list. Verifying the
          6-digit code is what actually commits the session. */}
      <Modal
        transparent
        visible={twoFa.open}
        animationType="fade"
        onRequestClose={() => {
          if (twoFa.verifying) return;
          setTwoFa({
            open: false,
            code: "",
            sending: false,
            verifying: false,
            secondsLeft: 0,
          });
        }}
      >
        <Pressable
          style={styles.tfaBackdrop}
          onPress={() => {
            if (twoFa.verifying) return;
            setTwoFa({
              open: false,
              code: "",
              sending: false,
              verifying: false,
              secondsLeft: 0,
            });
          }}
        >
          <Pressable style={styles.tfaCard} onPress={() => {}}>
            <View style={styles.tfaIconWrap}>
              <Ionicons
                name="shield-checkmark"
                size={22}
                color={colors.brandPrimary}
              />
            </View>
            <Text style={styles.tfaTitle}>Verify this device</Text>
            <Text style={styles.tfaSub} numberOfLines={3}>
              We just emailed a 6-digit code to{"\n"}
              <Text style={{ fontWeight: "800", color: colors.onSurface }}>
                {twoFa.deliveredTo || "your Super Admin email"}
              </Text>
              . Enter it below to trust this device.
            </Text>
            <TextInput
              testID="tfa-code-input"
              value={twoFa.code}
              onChangeText={(t) =>
                setTwoFa((s) => ({
                  ...s,
                  code: t.replace(/\D/g, "").slice(0, 6),
                  err: undefined,
                }))
              }
              keyboardType="number-pad"
              maxLength={6}
              autoFocus
              placeholder="••••••"
              placeholderTextColor={colors.muted}
              style={[
                styles.tfaInput,
                twoFa.err ? { borderColor: colors.error } : null,
              ]}
            />
            {twoFa.err ? (
              <Text style={styles.tfaErr}>{twoFa.err}</Text>
            ) : (
              <Text style={styles.tfaMeta}>
                {twoFa.secondsLeft > 0
                  ? `Code expires in ${Math.floor(twoFa.secondsLeft / 60)}m ${twoFa.secondsLeft % 60}s`
                  : "Code expired — request a new one"}
              </Text>
            )}
            <View style={styles.tfaBtnRow}>
              <Pressable
                testID="tfa-resend"
                disabled={twoFa.sending || twoFa.secondsLeft > 240}
                onPress={resend2fa}
                style={({ pressed }) => [
                  styles.tfaGhostBtn,
                  (twoFa.sending || twoFa.secondsLeft > 240) && {
                    opacity: 0.5,
                  },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={styles.tfaGhostBtnText}>
                  {twoFa.sending ? "Sending…" : "Resend code"}
                </Text>
              </Pressable>
              <Pressable
                testID="tfa-verify"
                disabled={twoFa.verifying || twoFa.code.length !== 6}
                onPress={submit2fa}
                style={({ pressed }) => [
                  styles.tfaPrimaryBtn,
                  (twoFa.verifying || twoFa.code.length !== 6) && {
                    opacity: 0.5,
                  },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.tfaPrimaryBtnText}>
                  {twoFa.verifying ? "Verifying…" : "Verify & Sign in"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </ImageBackground>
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
    marginBottom: spacing.sm,
  },
  gsmText: {
    color: "#DC2626",
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: 1,
    lineHeight: 30,
  },
  suppliersText: {
    color: "#0F172A",
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 2,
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
  hero: {
    width: "100%",
    height: 200,
    marginTop: spacing.xs,
    overflow: "hidden",
  },
  heroImg: {
    width: "100%",
    height: "100%",
  },
  heroCrescent: {
    position: "absolute",
    right: -30,
    bottom: -30,
    width: 100,
    height: 100,
    borderRadius: 50,
    backgroundColor: "#FCD34D",
    opacity: 0.9,
  },
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.xl,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  // Soft light overlay laid over the full-screen background image so
  // the welcome card + text always stay readable no matter how the
  // photo crops on wide, tall, or square viewports.
  bgOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.35)",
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
    height: 52,
    borderRadius: 12,
    backgroundColor: "#DC2626",
    flexDirection: "row",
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
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  // Material grades strip below the wordmark — reference: ROBO SAND |
  // 20MM | 10MM | 40MM | 6MM | GSB/MIX | RIVER SAND
  materialsStrip: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    flexWrap: "wrap",
    marginTop: 8,
    paddingHorizontal: spacing.lg,
    columnGap: 4,
    rowGap: 4,
  },
  materialChip: {
    color: colors.onSurface,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  materialSep: {
    width: 1,
    height: 12,
    backgroundColor: "#94A3B8",
    marginHorizontal: 6,
  },
  // "Your Construction Partner" script tag + yellow swoosh underline
  scriptTagWrap: {
    alignSelf: "center",
    alignItems: "center",
    marginTop: 12,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  scriptTag: {
    color: colors.onSurface,
    fontSize: 22,
    fontStyle: "italic",
    fontWeight: "700",
    // On iOS "cursive" isn't real but React Native falls back safely;
    // web uses the browser's script family.
    fontFamily: Platform.select({
      web: "'Brush Script MT', 'Segoe Script', cursive",
      default: undefined,
    }),
  },
  scriptTagSwoosh: {
    marginTop: 2,
    height: 3,
    width: 180,
    borderRadius: 2,
    backgroundColor: "#FBBF24",
  },
  // "New here?" horizontal divider inside the welcome card
  newHereWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: spacing.md,
  },
  newHereLine: {
    flex: 1,
    height: 1,
    backgroundColor: "#E2E8F0",
  },
  newHereText: {
    marginHorizontal: 10,
    color: "#64748B",
    fontSize: 13,
    fontWeight: "700",
  },
  // Outlined red "Register as Admin" button below the divider
  registerBtn: {
    marginTop: spacing.md,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#DC2626",
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  registerBtnText: {
    color: "#0F172A",
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  registerHint: {
    marginTop: 10,
    textAlign: "center",
    color: "#64748B",
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    paddingHorizontal: 8,
  },
  // Retained for legacy references — no longer rendered.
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
  // Bottom-right script tag "Let's Build Together" with yellow swoosh.
  // Sits inline between the welcome card and the features strip so it
  // stays clear of the Register button on every screen size (no more
  // absolute overlaps).
  bottomScriptWrap: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
    marginRight: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  bottomScriptText: {
    color: colors.onSurface,
    fontSize: 18,
    fontStyle: "italic",
    fontWeight: "700",
    textAlign: "right",
    lineHeight: 22,
    fontFamily: Platform.select({
      web: "'Brush Script MT', 'Segoe Script', cursive",
      default: undefined,
    }),
  },
  bottomScriptSwoosh: {
    marginTop: 2,
    height: 3,
    width: 120,
    borderRadius: 2,
    backgroundColor: "#FBBF24",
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
  // Super Admin 2FA modal
  tfaBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  tfaCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
  },
  tfaIconWrap: {
    alignSelf: "center",
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  tfaTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 6,
    letterSpacing: 0.3,
    textAlign: "center",
  },
  tfaSub: {
    fontSize: 13,
    color: colors.muted,
    marginBottom: 14,
    lineHeight: 18,
    textAlign: "center",
  },
  tfaInput: {
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 14,
    fontSize: 24,
    fontWeight: "900",
    color: colors.onSurface,
    textAlign: "center",
    letterSpacing: 12,
    backgroundColor: "#F1F5F9",
    marginBottom: 6,
  },
  tfaErr: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
    textAlign: "center",
  },
  tfaMeta: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
    textAlign: "center",
  },
  tfaBtnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  tfaGhostBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  tfaGhostBtnText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
  },
  tfaPrimaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  tfaPrimaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
});
