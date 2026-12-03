import { useLoadingPopup } from "../src/globalLoading";
import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { Modal } from "../src/AppModal";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  commitSignIn,
  getUserById,
  hasAnyUser,
  updateUser,
  verifyLogin,
} from "../src/store";
import { fullResync } from "../src/sync";
import { apiSend2fa, apiSignIn, apiVerify2fa, setApiSession } from "../src/api";
import { setSessionToken, setRefreshToken } from "../src/sessionToken";
import { setPendingRegistration } from "../src/pendingRegistration";
import { getDeviceId, getDeviceLabel } from "../src/deviceId";
import { useAuth } from "../src/auth";
import { colors, radius, spacing, input, fieldLabelStyle } from "../src/theme";
import { useToast } from "../src/Toast";
import type { User } from "../src/types";
import { SiteSkyline } from "../src/SiteSkyline";

// Login screen no longer renders a wordmark or tagline — the
// LoadMaster hero image is the sole branding element at the top.

export default function LoginScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { refresh, markSessionUnlocked } = useAuth();

  // Responsive geometry — every dimension on the login screen scales
  // off the current viewport so the entire page ALWAYS fits on one
  // screen without scrolling. Baseline of 844 (iPhone 14 height) so
  // the reference design matches on that device; every other phone
  // gets a proportional squeeze/stretch.
  const { width: winW, height: winH } = useWindowDimensions();
  const layout = useMemo(() => {
    const usableH = Math.max(
      winH - insets.top - insets.bottom,
      480 /* absolute floor so ultra-small screens don't collapse to zero */,
    );
    // Scale factor keyed off height (never grow above 1.05 so tablets
    // don't pixelate the hero, never shrink below 0.72 so text stays
    // legible on 4.5" devices).
    const s = Math.max(0.72, Math.min(1.05, usableH / 760));
    // Hero image: the new portrait artwork (client request, Oct 2026) is
    // pinned FLUSH to the top edge of the screen — no margin/padding above
    // it. Height is bounded (~48% of usable height, or just over the
    // screen width) and rendered with `cover`, so the logo + truck stay
    // visible while the gravel road at the bottom is what gets cropped.
    // Light skyline header (Dec 2026) replaces the tipper photo: ~26%
    // of the usable height, clamped so the form gets more room.
    const heroH = Math.max(210, Math.min(usableH * 0.3, 270));
    // The card's negative overlap onto the hero image — matches the
    // curl-under look in the reference.
    const cardOverlap = Math.round(28 * s);
    return {
      s,
      heroH,
      cardOverlap,
      cardPad: Math.round(20 * s),
      inputH: input.height,
      buttonH: 48,
      gap: Math.round(12 * s),
      titleSize: Math.round(28 * s),
      subtitleSize: Math.round(14 * s),
      inputFontSize: 15,
    };
  }, [winW, winH, insets.top, insets.bottom]);

  const { phone: phoneParam } = useLocalSearchParams<{ phone?: string }>();
  const [phone, setPhone] = useState(() => (phoneParam || "").replace(/\D/g, "").slice(-10));
  const [pin, setPin] = useState("");
  const pinState = pin;
  const [showPin, setShowPin] = useState(false);
  const [focused, setFocused] = useState<"phone" | "pin" | null>(null);
  const [errors, setErrors] = useState<{ phone?: string; pin?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Signing in...");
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
  useLoadingPopup(twoFa.verifying, "Verifying...");
  useLoadingPopup(twoFa.sending, "Sending code...");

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
    // Users aren't synced before sign-in any more — ask the server
    // whether any account exists.
    try {
      const r = await fetch(`${process.env.EXPO_PUBLIC_BACKEND_URL || ""}/api/setup-status`);
      if (r.ok) setAnyUser(Boolean((await r.json()).hasUsers) || has);
    } catch {
      /* offline — keep the local answer */
    }
    const lastPhone = await AsyncStorage.getItem("gsm:last_login_phone");
    if (lastPhone) setPhone((cur) => cur || lastPhone);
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
      // Runs in the background — Home paints cached data at once (and its
      // own focus resync / first-load skeleton covers a fresh device).
      fullResync().catch(() => {
        /* offline is ok */
      });
      await refresh();
      // Explicit sign-in means the session is authenticated & unlocked
      // — AppLockGate will now let us through without a PIN prompt.
      markSessionUnlocked();
      toast.show(`Welcome, ${u.name} 👋`);
      if (u.role === "driver") router.replace("/driver-dashboard");
      else if (u.role === "supervisor") router.replace("/(tabs)");
      else router.replace("/(tabs)");
    },
    [refresh, markSessionUnlocked, router, toast],
  );

  const onLogin = async (pinOverride?: string) => {
    const pin = pinOverride ?? pinState;
    const errs: typeof errors = {};
    const p = phone.replace(/\D/g, "");
    if (!p) errs.phone = "Phone number is required";
    else if (p.length !== 10) errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "Enter your 4-digit PIN";
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      // Fresh-app race guard: on a cold open the local users cache can
      // still be mid-resync, so a valid phone may look "unknown" and
      // produce a false mismatch. Only when the phone is NOT in the
      // local cache do we force a resync and retry once — wrong PINs
      // on known phones never retry (no double lockout counting), and
      // offline simply falls through with the original error.
      let u: User;
      const deviceId = await getDeviceId();
      // Online: the SERVER verifies the PIN and issues a session token.
      // Offline: fall back to the PIN hash cached for this device.
      let token: string | null = null;
      try {
        const su = await apiSignIn(p, pin, deviceId);
        token = su.sessionToken || null;
        if (su.deviceRefreshToken) await setRefreshToken(su.deviceRefreshToken);
        delete su.sessionToken;
        delete su.deviceRefreshToken;
        u = su as User;
      } catch (e: any) {
        const m = String(e?.message || "");
        if (!/network|failed to fetch|load failed|timed? ?out/i.test(m)) throw e;
        u = await verifyLogin(p, pin);
      }
      if (token) {
        await setSessionToken(token);
        setApiSession(token);
      }
      // Super Admin 2FA gate — only kicks in when:
      //   - the account is a Super Admin
      //   - a Gmail is on file (opt-in via Profile)
      //   - this deviceId is NOT in the trustedDevices list
      // If any of those don't hold, we skip 2FA and sign in directly.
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
      const raw = e?.message || "Phone number and PIN do not match";
      // Paid plan registered but not yet paid → let them pay right here.
      if (/PAYMENT_PENDING/.test(raw)) {
        setPendingRegistration({ phone: phone.trim(), pin: pin.trim() });
        router.push("/register-subscription");
        return;
      }
      const msg = raw;
      // Show generic error under form + red borders on both fields
      setErrors({ form: msg });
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
      // Trusted Devices list can render "Windows  Chrome" instead of a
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
      if (resp.sessionToken) {
        await setSessionToken(resp.sessionToken);
        if ((resp as any).deviceRefreshToken) await setRefreshToken((resp as any).deviceRefreshToken);
        setApiSession(resp.sessionToken);
      }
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
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      {/* The hero artwork reaches the very top edge of the screen, so the
          status bar overlays the sky — translucent bar, dark icons (the
          sky is light). */}
      <StatusBar style="dark" backgroundColor="transparent" translucent />
      <KeyboardAwareScrollView
        // Production-grade keyboard handling (client request, Oct 2026):
        // when the keyboard opens for Phone/PIN the focused input is
        // auto-scrolled fully into view above the keyboard, on both
        // Android and iOS. The layout still fills the screen exactly
        // when the keyboard is closed (flexGrow), so nothing moves.
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1 }}
      >
        {/* Hero image — pinned flush to the TOP of the screen with zero
            margin/padding above it (client request, Oct 2026). `cover`
            fills the full width; the portrait artwork crops from the
            bottom so the LoadMaster logo and truck stay in view. */}
        <View
          testID="login-hero"
          style={[styles.skyHero, { height: layout.heroH, paddingTop: insets.top + 14 }]}
        >
          {/* Brand: logo + app name, centred over a calm pastel sky. */}
          <BrandMark />
          <View style={{ flex: 1 }} />
          {/* Same skyline as the app footer; the road ends where the card
              starts (marginBottom = card overlap) so it's never hidden. */}
          <SiteSkyline height={128} style={{ marginBottom: layout.cardOverlap }} />
        </View>

        {/* Welcome card — flex:1 so it consumes every remaining pixel
            of the viewport (minus safe-area bottom). Pulled up by
            `cardOverlap` so it curls under the truck exactly like the
            reference design. Content inside the card is a flex column
            with a single `flex:1` spacer between the register block
            and the bottom edge, keeping proportions clean on every
            screen size — no scroll needed. */}
        <View
          style={[
            styles.card,
            {
              marginTop: -layout.cardOverlap,
              paddingHorizontal: layout.cardPad,
              // A little extra headroom so the Welcome block doesn't
              // crowd the truck banner above it.
              paddingTop: Math.round(layout.cardPad * 1.35),
              paddingBottom: Math.max(insets.bottom + 8, layout.cardPad),
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              flex: 1,
            },
          ]}
        >
          <Text style={[styles.welcome, { fontSize: layout.titleSize }]}>
            Welcome back
          </Text>
          <Text style={[styles.subtitle, { fontSize: layout.subtitleSize }]}>
            Sign in to continue
          </Text>

          {/* Phone */}
          <Text style={[styles.fieldLabel, { marginTop: layout.gap + 8 }]}>
            Phone Number <Text style={styles.req}>*</Text>
          </Text>
          <View
            style={[
              styles.inputRow,
              {
                height: layout.inputH,
                paddingHorizontal: 14,
              },
              focused === "phone" ? styles.inputFocused : null,
              errors.phone || errors.form ? { borderColor: colors.error } : null,
            ]}
          >
            <View style={styles.iconLeft}>
              <Ionicons name="call-outline" size={18} color={colors.onSurface} />
            </View>
            <Text style={[styles.ccPrefix, { fontSize: layout.inputFontSize }]}>+91</Text>
            <TextInput
              testID="login-phone"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                if (errors.phone || errors.form)
                  setErrors((e) => ({ ...e, phone: undefined, form: undefined }));
              }}
              placeholder="Phone Number"
              placeholderTextColor="#94A3B8"
              keyboardType="number-pad"
              maxLength={10}
              style={[styles.textInput, { fontSize: layout.inputFontSize }]}
              autoComplete="tel"
              onFocus={() => setFocused("phone")}
              onBlur={() => setFocused((f) => (f === "phone" ? null : f))}
            />
          </View>
          {errors.phone ? (
            <Text style={styles.errText}>{errors.phone}</Text>
          ) : null}

          {/* PIN */}
          <Text style={[styles.fieldLabel, { marginTop: spacing.md }]}>
            PIN <Text style={styles.req}>*</Text>
          </Text>
          <View
            style={[
              styles.inputRow,
              {
                height: layout.inputH,
                paddingHorizontal: 14,
              },
              focused === "pin" ? styles.inputFocused : null,
              errors.pin || errors.form ? { borderColor: colors.error } : null,
            ]}
          >
            <View style={styles.iconLeft}>
              <Ionicons name="lock-closed-outline" size={18} color={colors.onSurface} />
            </View>
            <TextInput
              testID="login-pin"
              value={pin}
              onChangeText={(t) => {
                const next = t.replace(/[^\d]/g, "").slice(0, 4);
                setPin(next);
                if (errors.pin || errors.form)
                  setErrors((e) => ({ ...e, pin: undefined, form: undefined }));
                // Auto sign-in as soon as the 4th digit is typed.
                if (next.length === 4 && pin.length < 4 && phone.length === 10 && !busy) {
                  onLogin(next);
                }
              }}
              onFocus={() => setFocused("pin")}
              onBlur={() => setFocused((f) => (f === "pin" ? null : f))}
              placeholder="PIN"
              placeholderTextColor="#94A3B8"
              keyboardType="number-pad"
              secureTextEntry={!showPin}
              maxLength={4}
              style={[styles.textInput, { fontSize: layout.inputFontSize }]}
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
            testID="login-forgot"
            onPress={() => router.push("/forgot-pin")}
            hitSlop={10}
            style={{ alignSelf: "flex-end", marginTop: 8 }}
          >
            <Text style={[styles.forgotText, { fontSize: Math.round(13 * layout.s) }]}>
              Forgot PIN?
            </Text>
          </Pressable>

          <Pressable
            testID="login-submit"
            onPress={() => onLogin()}
            disabled={busy}
            style={({ pressed }) => [
              styles.loginBtn,
              { marginTop: layout.gap + 4, height: layout.buttonH },
              pressed && { opacity: 0.9 },
            ]}
          >
            <Text
              numberOfLines={1}
              // Cap font scaling + no letterSpacing: on phones with
              // enlarged system fonts the label used to clip its last
              // glyph ("Logi") — Android measures Inter with
              // letterSpacing slightly too narrow (client report).
              maxFontSizeMultiplier={1.2}
              style={[styles.loginBtnText, { fontSize: 16 }]}
            >
              {"Login"}
            </Text>
            <Ionicons
                name="arrow-forward"
                size={Math.round(20 * layout.s)}
                color={LOGIN_BTN_TEXT}
                style={{ marginLeft: 10 }}
              />
          </Pressable>


          {/* "New here?" divider — thin lines flanking the label. */}
          <View style={[styles.newHereWrap, { marginTop: layout.gap + 2 }]}>
            <View style={styles.newHereLine} />
            <Text style={[styles.newHereText, { fontSize: Math.round(12 * layout.s) }]}>
              New here?
            </Text>
            <View style={styles.newHereLine} />
          </View>

          {!anyUser ? (
            <Pressable
              testID="login-open-onboarding"
              onPress={() => router.replace("/onboarding")}
              style={({ pressed }) => [
                styles.registerBtn,
                { marginTop: layout.gap, height: layout.buttonH },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name="person-add-outline"
                size={Math.round(18 * layout.s)}
                color={colors.brand}
              />
              <Text style={[styles.registerBtnText, { fontSize: 16 }]}>
                Create Super Admin
              </Text>
            </Pressable>
          ) : (
            <Pressable
              testID="login-open-register-admin"
              onPress={() => router.push("/register-admin")}
              style={({ pressed }) => [
                styles.registerBtn,
                { marginTop: layout.gap, height: layout.buttonH },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name="person-add-outline"
                size={Math.round(18 * layout.s)}
                color={colors.brand}
              />
              <Text
                numberOfLines={1}
                // Same clip fix as the Login button — without the cap the
                // label wrapped and "Admin" was cut off (client report).
                maxFontSizeMultiplier={1.2}
                style={[styles.registerBtnText, { fontSize: 16 }]}
              >
                Create Business Account
              </Text>
            </Pressable>
          )}
          <Text style={styles.staffHint} testID="login-staff-hint">
            Driver or staff? Login with the phone + PIN your owner gave you
          </Text>

          {/* Flex spacer pushes the register block toward the bottom
              safe-area edge on tall phones without letting it collide
              with the buttons above on short phones. */}
          <View style={{ flex: 1 }} />
        </View>
      </KeyboardAwareScrollView>

      {/* Super Admin 2FA modal — appears after phone+PIN pass and the
          device isn't yet in the trustedDevices list. Verifying the
          6-digit code is what actually commits the session. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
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
                  {"Resend code"}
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
                  {"Verify & Sign in"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// Brand system: primary actions are navy everywhere (yellow = accent).
// Logo + name reveal together: the row stays invisible until the (small,
// bundled) logo has decoded, so the name never shows alone beside a blank
// logo slot. 800ms fallback so a decode hiccup can't hide the brand.
function BrandMark() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 800);
    return () => clearTimeout(t);
  }, []);
  return (
    <View style={[styles.brandRow, { opacity: ready ? 1 : 0 }]}>
      <Image
        testID="login-logo"
        source={require("../assets/images/login-logo.png")}
        style={styles.brandLogo}
        resizeMode="contain"
        fadeDuration={0}
        onLoad={() => setReady(true)}
      />
      <View>
        <Text style={styles.brandName}>LoadMaster</Text>
        <View testID="login-brand-underline" style={styles.brandUnderline} />
      </View>
    </View>
  );
}

const LOGIN_AMBER = colors.brand;
const LOGIN_BTN_TEXT = colors.onBrand;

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
    fontSize: 12,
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
    fontSize: 11,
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
    backgroundColor: colors.accent,
    opacity: 0.9,
  },
  card: {
    // No horizontal margin — the card is full width in the responsive
    // layout. Overlaps the hero image via negative `marginTop` applied
    // inline. Rounded top corners only; the bottom sits flush with the
    // safe-area boundary of the phone.
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  // LoadMaster hero image at the top of the login screen. Replaces the
  // old GSM SUPPLIERS wordmark + materials strip. Width and height are
  // set inline from `Dimensions.get('window').width` so the truck reads
  // at its intended landscape proportions on every phone.
  heroImage: {
    backgroundColor: "#FFFFFF",
  },
  // Soft light overlay laid over the full-screen background image so
  // the welcome card + text always stay readable no matter how the
  // photo crops on wide, tall, or square viewports.
  bgOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(255,255,255,0.35)",
  },
  welcome: {
    fontWeight: "900",
    color: "#0F172A",
    textAlign: "center",
    letterSpacing: -0.2,
  },
  subtitle: {
    marginTop: 2,
    color: "#475569",
    textAlign: "center",
    marginBottom: 4,
  },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: input.radius,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: colors.border,
  },
  fieldLabel: { ...fieldLabelStyle },
  req: { color: colors.error },
  iconLeft: {
    width: 18,
    height: 30,
    alignItems: "center",
    justifyContent: "center",
    marginRight: spacing.sm,
  },
  ccPrefix: { color: "#0F172A", fontWeight: "700", marginRight: spacing.sm },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: "#0F172A",
    fontWeight: "400",
    minWidth: 0,
    paddingVertical: Platform.OS === "ios" ? 12 : 6,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null),
  },
  eyeBtn: { padding: 6 },
  errText: {
    marginTop: 4,
    marginLeft: 6,
    color: colors.error,
    fontSize: 12,
    fontWeight: "700",
  },
  inputFocused: { borderColor: colors.brand, borderWidth: 1.5 },
  skyHero: { width: "100%", backgroundColor: "#F4F8FD", overflow: "hidden" },
  brandRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 },
  brandLogo: { width: 60, height: 60 },
  // Matches the logo's heavy, forward-leaning LM lettering.
  brandName: { fontSize: 22, fontWeight: "900", fontStyle: "italic", color: colors.brand, letterSpacing: -0.3 },
  // Brand golden yellow (same as the logo's road) — fixed in both themes.
  brandUnderline: { width: 40, height: 3, borderRadius: 2, backgroundColor: "#FDB913", marginTop: 3, marginLeft: 2 },
  staffHint: { marginTop: 12, textAlign: "center", color: colors.onSurfaceSecondary, fontSize: 13, fontWeight: "600" },
  loginBtn: {
    borderRadius: 14,
    backgroundColor: LOGIN_AMBER,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: LOGIN_AMBER,
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
  loginBtnText: {
    color: LOGIN_BTN_TEXT,
    fontWeight: "900",
    // letterSpacing removed (Oct 2026): with the custom Inter font it
    // made Android clip the label's last glyph on large-font phones.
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
    fontSize: 12,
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
    backgroundColor: colors.accent,
  },
  // "New here?" horizontal divider inside the welcome card
  newHereWrap: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  newHereLine: {
    flex: 1,
    height: 1,
    backgroundColor: "#E2E8F0",
  },
  newHereText: {
    marginHorizontal: 10,
    color: "#64748B",
    fontWeight: "700",
  },
  // Outlined red "Register as Admin" button below the divider
  registerBtn: {
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.brand,
    backgroundColor: "#FFFFFF",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  registerBtnText: {
    color: "#0F172A",
    fontWeight: "800",
    // letterSpacing removed (Oct 2026) — see loginBtnText.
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
    fontSize: 12,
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
    fontWeight: "700",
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
    backgroundColor: colors.accent,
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
