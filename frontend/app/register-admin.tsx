import { useLoadingPopup } from "../src/globalLoading";
import { useRouter } from "expo-router";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import type { TextInput as RNTextInput } from "react-native";
import { Modal } from "../src/AppModal";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { addUser } from "../src/store";
import { setPendingRegistration } from "../src/pendingRegistration";
import { colors, radius, spacing, input, fieldLabelStyle } from "../src/theme";
import { ActionSheet } from "../src/ActionSheet";
import { useToast } from "../src/Toast";

// LoadMaster brand colours for the registration-success popup (client
// request, Oct 2026) — navy/amber brand literals, identical everywhere.
const LM_NAVY = "#1A365D";

/**
 * Self-service Admin registration. Anyone opening the app for the first
 * time can create their own Admin account here — the Super Admin can
 * later fine-tune their permissions from Manage → Users if needed.
 *
 * Visual match to the customer-facing reference:
 *  - Centered "User Registration" title on a soft blue backdrop
 *  - Icon-prefixed inputs (business / person / envelope / phone / lock)
 *  - Show/hide eye toggle on both PIN fields
 *  - Amber "Send OTP & Register" primary button
 *  - "Already registered? Login" divider footer
 *
 * Route: /register-admin
 */
export default function RegisterAdminScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();

  // Responsive geometry mirrors the Login screen so both auth flows
  // scale consistently across every Android/iOS device. Register has
  // more fields than Login, so we KEEP the internal ScrollView (8
  // inputs cannot fit on a 4.5" phone without one) — but the hero
  // image, card overlap, paddings, input heights, button heights and
  // font sizes all scale off the current viewport.
  const { width: winW, height: winH } = useWindowDimensions();
  const layout = useMemo(() => {
    const usableH = Math.max(winH - insets.top - insets.bottom, 480);
    const s = Math.max(0.72, Math.min(1.05, usableH / 760));
    const heroH = winW / 3; // 3:1 banner shows in full, no crop
    return {
      s,
      heroH,
      cardOverlap: 0,
      cardPad: Math.round(20 * s),
      inputH: Math.round(48 * s),
      buttonH: Math.round(52 * s),
      gap: Math.round(12 * s),
      titleSize: Math.round(24 * s),
      subtitleSize: Math.round(13 * s),
      inputFontSize: Math.round(15 * s),
      labelSize: Math.round(12 * s),
    };
  }, [winW, winH, insets.top, insets.bottom]);

  const [businessName, setBusinessName] = useState("");
  const [name, setName] = useState("");
  const [gmail, setGmail] = useState("");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [showPin, setShowPin] = useState(false);
  const nameRef = useRef<RNTextInput>(null);
  const gmailRef = useRef<RNTextInput>(null);
  const phoneRef = useRef<RNTextInput>(null);
  const pinRef = useRef<RNTextInput>(null);
  const pin2Ref = useRef<RNTextInput>(null);
  const [showPin2, setShowPin2] = useState(false);
  // Business type chosen at registration (client request, Oct 2026) —
  // required; used to tailor app features for the business later.
  type BizType = "vehicle_owner" | "material_supplier" | "both";
  const BIZ_TYPES: { key: BizType; label: string; icon: string }[] = [
    { key: "vehicle_owner", label: "Vehicle Owner", icon: "bus-outline" },
    { key: "material_supplier", label: "Material Supplier", icon: "cube-outline" },
    { key: "both", label: "Vehicle Owner + Material Supplier", icon: "layers-outline" },
  ];
  const [bizType, setBizType] = useState<BizType | "">("");
  const [bizPickerOpen, setBizPickerOpen] = useState(false);
  const [errors, setErrors] = useState<{
    businessName?: string;
    businessType?: string;
    name?: string;
    gmail?: string;
    phone?: string;
    pin?: string;
    pin2?: string;
  }>({});
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Creating account...");

  // OTP modal state
  const [otpOpen, setOtpOpen] = useState(false);
  const [otp, setOtp] = useState("");
  const [otpErr, setOtpErr] = useState<string | undefined>(undefined);
  const [otpSending, setOtpSending] = useState(false);
  useLoadingPopup(otpSending, "Sending OTP...");
  const [otpVerifying, setOtpVerifying] = useState(false);
  useLoadingPopup(otpVerifying, "Verifying OTP...");
  const [otpSecondsLeft, setOtpSecondsLeft] = useState(0);
  const [resendLeft, setResendLeft] = useState(0);
  const [otpFocused, setOtpFocused] = useState(false);
  const otpInputRef = useRef<RNTextInput>(null);

  // Countdown for the expiry / resend cooldown.
  useEffect(() => {
    if (!otpOpen || otpSecondsLeft <= 0) return;
    const t = setInterval(() => {
      setOtpSecondsLeft((s) => Math.max(0, s - 1));
      setResendLeft((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [otpOpen, otpSecondsLeft]);

  // Only EXPO_PUBLIC_* vars are inlined into the Expo client bundle at
  // build time — matches the shared client in src/api.ts. The old
  // EXPO_BACKEND_URL fallback silently resolved to "" on deployed
  // mobile builds, breaking OTP requests there.
  const API = (process.env.EXPO_PUBLIC_BACKEND_URL || "").replace(/\/$/, "");

  const requestOtp = async () => {
    setOtpSending(true);
    setOtpErr(undefined);
    try {
      const r = await fetch(`${API}/api/auth/register/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gmail: gmail.trim(),
          phone: phone.trim(),
          businessName: businessName.trim(),
          businessType: bizType,
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "Could not send OTP");
      setOtpOpen(true);
      setOtp("");
      setTimeout(() => otpInputRef.current?.focus(), 50);
      setOtpSecondsLeft(Number(j?.expiresIn) || 300);
      setResendLeft(30);
      toast.show(`OTP sent to ${gmail.trim()}`);
    } catch (e: any) {
      toast.show(e?.message || "Could not send OTP", "error");
    } finally {
      setOtpSending(false);
    }
  };

  const verifyOtpAndRegister = async (codeOverride?: string) => {
    const code = codeOverride ?? otp;
    if (!/^\d{6}$/.test(code)) {
      setOtpErr("Enter the 6-digit code");
      return;
    }
    setOtpVerifying(true);
    setOtpErr(undefined);
    try {
      const r = await fetch(`${API}/api/auth/register/verify-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gmail: gmail.trim(), code: code.trim() }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.detail || "OTP verification failed");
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
        status: "pending",
        gmail: gmail.trim(),
        businessName: businessName.trim(),
        businessType: bizType,
      } as any);
      // Step 2 — choose a plan on the Subscription page (no plan or
      // payment on Registration any more).
      setPendingRegistration({ phone: phone.trim(), pin: pin.trim(), name: name.trim() });
      router.replace("/register-subscription");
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
    if (!businessName.trim()) errs.businessName = "Enter your business name";
    if (!bizType) errs.businessType = "Please select your business type";
    if (!name.trim()) errs.name = "Enter your full name";
    if (!/^[^\s@]+@gmail\.com$/i.test(gmail.trim()))
      errs.gmail = "Enter a valid Gmail address (@gmail.com)";
    if (!/^\d{10}$/.test(phone.replace(/\D/g, "")))
      errs.phone = "Enter a 10-digit phone number";
    if (!/^\d{4}$/.test(pin)) errs.pin = "PIN must be 4 digits";
    if (pin !== pin2) errs.pin2 = "PINs do not match";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    await requestOtp();
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
        {/* Fixed hero image — sits at the top just like on the Login
            screen. Bounded to 30% of usable height so the form has
            plenty of room below. */}
        <View style={{ paddingTop: insets.top, backgroundColor: "#FBF7F0" }}>
          <Image
            source={require("../assets/images/register-banner.jpg")}
            resizeMode="cover"
            style={{ width: winW, height: layout.heroH }}
          />
          <Text testID="ra-wordmark" style={[styles.wordmark, { top: insets.top + 10 }]}>
            Load<Text style={{ color: "#F59E0B" }}>Master</Text>
          </Text>
        </View>
        {/* Back arrow floats on the hero image's top-left corner so it
            takes no space above the form. */}
        <Pressable
          testID="register-admin-back"
          onPress={() => (router.canGoBack() ? router.back() : router.replace("/login"))}
          hitSlop={12}
          style={[styles.backChip, { top: insets.top + spacing.sm }]}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="arrow-back" size={Math.round(20 * layout.s)} color={colors.onSurface} />
        </Pressable>

        {/* Card holding the register form. Overlaps the hero image
            with a small negative margin so it curls under the truck
            (same treatment as the Login card). KeyboardAwareScrollView
            keeps the focused field above the keyboard on every device
            (client request, Oct 2026 — keyboard auto-adjustment). */}
        <View
          style={[
            styles.card,
            {
              marginTop: -layout.cardOverlap,
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              flex: 1,
            },
          ]}
        >
          <KeyboardAwareScrollView
            bottomOffset={16}
            contentContainerStyle={{
              paddingHorizontal: layout.cardPad,
              paddingTop: layout.cardPad,
              paddingBottom: insets.bottom + spacing.xl,
            }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.title, { fontSize: layout.titleSize }]}>Create Account</Text>
            <Text style={[styles.subtitle, { fontSize: layout.subtitleSize }]}>
              Register your business on LoadMaster
            </Text>
            <Text testID="ra-step" style={styles.stepLine}>
              Step 1 of 3  ·  Details → Verify → Plan
            </Text>

            <IconField
              testID="ra-business"
              label="Business Name"
              icon="business-outline"
              placeholder="Enter business name"
              value={businessName}
              onChangeText={(t) => {
                setBusinessName(t);
                setErrors((e) => ({ ...e, businessName: undefined }));
              }}
              autoCapitalize="words"
              autoComplete="organization"
              error={errors.businessName}
            />
            {/* Business type — required (client request, Oct 2026).
                Captured on the user record to tailor features later. */}
            <View style={{ marginBottom: spacing.md }}>
              <Text style={styles.fieldLabel}>Business Type <Text style={styles.req}>*</Text></Text>
              <Pressable
                testID="ra-biztype"
                onPress={() => setBizPickerOpen(true)}
                style={[
                  styles.inputRow,
                  errors.businessType ? { borderColor: colors.error } : null,
                ]}
              >
                <Ionicons
                  name="briefcase-outline"
                  size={18}
                  color={colors.onSurface}
                  style={{ marginRight: spacing.sm }}
                />
                <Text
                  style={[
                    styles.input,
                    bizType
                      ? { fontWeight: "400" }
                      : { color: colors.muted, fontWeight: "400" },
                  ]}
                  numberOfLines={1}
                >
                  {bizType
                    ? BIZ_TYPES.find((b) => b.key === bizType)?.label
                    : "Select your business type"}
                </Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>
              {errors.businessType ? (
                <Text style={styles.errorText}>{errors.businessType}</Text>
              ) : null}
            </View>
            <IconField
              testID="ra-name"
              inputRef={nameRef}
              returnKeyType="next"
              onSubmitEditing={() => gmailRef.current?.focus()}
              autoComplete="name"
              label="Your Name"
              icon="person-outline"
              placeholder="Enter your name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
            />
            <IconField
              testID="ra-gmail"
              inputRef={gmailRef}
              returnKeyType="next"
              onSubmitEditing={() => phoneRef.current?.focus()}
              autoComplete="email"
              hint="OTP will be sent to this Gmail"
              label="Gmail ID"
              icon="mail-outline"
              placeholder="Enter your Gmail address"
              value={gmail}
              onChangeText={(t) => {
                setGmail(t);
                setErrors((e) => ({ ...e, gmail: undefined }));
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.gmail}
            />
            <IconField
              testID="ra-phone"
              inputRef={phoneRef}
              returnKeyType="next"
              onSubmitEditing={() => pinRef.current?.focus()}
              autoComplete="tel"
              label="Phone Number"
              icon="call-outline"
              prefix="+91"
              placeholder="Enter 10-digit phone number"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/[^\d]/g, "").slice(0, 10));
                setErrors((e) => ({ ...e, phone: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={10}
              error={errors.phone}
            />
            <View style={styles.pinRow}>
            <View style={{ flex: 1 }}>
            <IconField
              testID="ra-pin"
              inputRef={pinRef}
              returnKeyType="next"
              onSubmitEditing={() => pin2Ref.current?.focus()}
              label="Create PIN"
              icon="lock-closed-outline"
              placeholder="4 digits"
              value={pin}
              onChangeText={(t) => {
                setPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin: undefined, pin2: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin}
              trailingIcon={showPin ? "eye-off-outline" : "eye-outline"}
              onTrailingPress={() => setShowPin((v) => !v)}
              error={errors.pin}
            />
            </View>
            <View style={{ flex: 1 }}>
            <IconField
              testID="ra-pin2"
              inputRef={pin2Ref}
              returnKeyType="done"
              onSubmitEditing={onSubmit}
              label="Confirm PIN"
              icon="lock-closed-outline"
              placeholder="Re-enter"
              value={pin2}
              onChangeText={(t) => {
                setPin2(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, pin2: undefined }));
              }}
              keyboardType="number-pad"
              maxLength={4}
              secureTextEntry={!showPin2}
              trailingIcon={showPin2 ? "eye-off-outline" : "eye-outline"}
              onTrailingPress={() => setShowPin2((v) => !v)}
              error={errors.pin2}
            />
            </View>
            </View>

            <Pressable
              testID="ra-submit"
              onPress={onSubmit}
              disabled={busy || otpSending}
              style={({ pressed }) => [
                styles.primaryBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.primaryBtnText}>
                Continue
              </Text>
            </Pressable>

            <View style={styles.footerRow}>
              <View style={styles.footerLine} />
              <Text style={styles.footerLabel}>
                Already registered?{" "}
                <Text
                  testID="ra-open-login"
                  style={styles.footerLink}
                  onPress={() => router.replace("/login")}
                >
                  Login
                </Text>
              </Text>
              <View style={styles.footerLine} />
            </View>
          </KeyboardAwareScrollView>
        </View>

      {/* Business type picker */}
      <ActionSheet
        testID="ra-biztype-sheet"
        visible={bizPickerOpen}
        onClose={() => setBizPickerOpen(false)}
        title="Select your business type"
        actions={BIZ_TYPES.map((b) => ({
          key: b.key,
          label: b.label,
          ionicon: bizType === b.key ? "checkmark-circle" : b.icon,
          tone: bizType === b.key ? ("brand" as const) : ("default" as const),
          testID: `ra-biztype-${b.key}`,
          onPress: () => {
            setBizType(b.key);
            setBizPickerOpen(false);
            setErrors((e) => ({ ...e, businessType: undefined }));
          },
        }))}
      />

      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={otpOpen}
        animationType="fade"
        onRequestClose={() => setOtpOpen(false)}
      >
        <Pressable
          style={styles.otpBackdrop}
          onPress={() => {}}
        >
          <Pressable style={styles.otpCard} onPress={() => {}} focusable={false}>
            <View style={styles.otpIconDisc}>
              <Ionicons name="mail-outline" size={24} color={colors.brand} />
            </View>
            <Text style={styles.otpTitle}>Verify your Gmail</Text>
            <Text style={styles.otpSub}>We sent a 6-digit code to</Text>
            <View style={styles.otpEmailRow}>
              <Text style={styles.otpEmail} numberOfLines={2}>{gmail.trim()}</Text>
              <Pressable
                testID="ra-otp-change-email"
                onPress={() => setOtpOpen(false)}
                disabled={otpVerifying}
                hitSlop={14}
                style={styles.linkTap}
              >
                <Text style={styles.changeEmail}>Change</Text>
              </Pressable>
            </View>

            {/* 6 visual boxes over one invisible input — paste and
                one-time-code autofill keep working. */}
            <View style={styles.otpBoxes}>
              {Array.from({ length: 6 }).map((_, i) => {
                const active = otpFocused && i === Math.min(otp.length, 5);
                return (
                  <View
                    key={i}
                    style={[
                      styles.otpBox,
                      active && styles.otpBoxActive,
                      otpErr ? { borderColor: colors.error } : null,
                    ]}
                  >
                    <Text style={styles.otpDigit}>{otp[i] || ""}</Text>
                  </View>
                );
              })}
              <TextInput
                testID="ra-otp-input"
                value={otp}
                onChangeText={(t) => {
                  const next = t.replace(/\D/g, "").slice(0, 6);
                  setOtp(next);
                  setOtpErr(undefined);
                  // Auto-verify as soon as all 6 digits are in.
                  if (next.length === 6 && otp.length < 6 && !otpVerifying) verifyOtpAndRegister(next);
                }}
                onFocus={() => setOtpFocused(true)}
                onBlur={() => setOtpFocused(false)}
                ref={otpInputRef}
                keyboardType="number-pad"
                autoFocus
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                caretHidden
                style={styles.otpHiddenInput}
              />
            </View>

            {otpErr ? (
              <Text style={styles.otpErr}>{otpErr}</Text>
            ) : (
              <Text style={styles.otpMeta}>
                {otpSecondsLeft > 0
                  ? `Code expires in ${Math.floor(otpSecondsLeft / 60)}:${String(otpSecondsLeft % 60).padStart(2, "0")}`
                  : "Code expired. Please resend."}
              </Text>
            )}

            <Pressable
              testID="ra-otp-verify"
              disabled={otpVerifying || otp.length !== 6}
              onPress={() => verifyOtpAndRegister()}
              style={({ pressed }) => [
                styles.primaryBtn,
                styles.otpVerifyBtn,
                (otpVerifying || otp.length !== 6) && { opacity: 0.55 },
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.primaryBtnText}>Verify & Continue</Text>
            </Pressable>

            <View style={styles.otpResendRow}>
              <Text style={styles.otpResendText}>{"Didn't get it? "}</Text>
              {resendLeft > 0 ? (
                <Text testID="ra-otp-resend" style={styles.otpResendText}>
                  Resend in 0:{String(resendLeft).padStart(2, "0")}
                </Text>
              ) : (
                <Pressable testID="ra-otp-resend" onPress={requestOtp} disabled={otpSending} hitSlop={14} style={styles.linkTap}>
                  <Text style={styles.changeEmail}>Resend code</Text>
                </Pressable>
              )}
            </View>
            <Text style={styles.otpSpamHint}>Check your Spam folder too</Text>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/**
 * Icon-prefixed text field with an optional trailing icon (used for the
 * PIN eye-toggle). Matches the reference visual language: soft border,
 * generous vertical padding, uppercase-friendly label above the input.
 */
function IconField(props: {
  testID?: string;
  label: string;
  icon: string;
  placeholder?: string;
  value: string;
  onChangeText: (t: string) => void;
  keyboardType?: "default" | "email-address" | "number-pad";
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  maxLength?: number;
  secureTextEntry?: boolean;
  error?: string;
  trailingIcon?: string;
  onTrailingPress?: () => void;
  compact?: boolean;
  prefix?: string;
  hint?: string;
  inputRef?: React.RefObject<RNTextInput | null>;
  returnKeyType?: "next" | "done";
  onSubmitEditing?: () => void;
  autoComplete?: "name" | "email" | "tel" | "organization";
}) {
  return (
    <View style={{ marginBottom: props.compact ? spacing.sm : spacing.md }}>
      <Text style={styles.fieldLabel}>{props.label} <Text style={styles.req}>*</Text></Text>
      <View
        style={[
          styles.inputRow,
          props.error ? { borderColor: colors.error } : null,
        ]}
      >
        <Ionicons
          // @ts-expect-error ionicons names are typed as a union; we pass a valid one
          name={props.icon}
          size={18}
          color={colors.onSurface}
          style={{ marginRight: spacing.sm }}
        />
        {props.prefix ? <Text style={styles.ccPrefix}>{props.prefix}</Text> : null}
        <TextInput
          testID={props.testID}
          value={props.value}
          onChangeText={props.onChangeText}
          placeholder={props.placeholder}
          placeholderTextColor={colors.muted}
          keyboardType={props.keyboardType}
          autoCapitalize={props.autoCapitalize}
          maxLength={props.maxLength}
          secureTextEntry={props.secureTextEntry}
          ref={props.inputRef}
          returnKeyType={props.returnKeyType}
          onSubmitEditing={props.onSubmitEditing}
          blurOnSubmit={props.returnKeyType !== "next"}
          autoComplete={props.autoComplete}
          style={styles.input}
        />
        {props.trailingIcon ? (
          <Pressable
            onPress={props.onTrailingPress}
            hitSlop={12}
            style={{ paddingLeft: spacing.sm }}
            testID={`${props.testID}-trailing`}
          >
            <Ionicons
              // @ts-expect-error see above
              name={props.trailingIcon}
              size={18}
              color={colors.muted}
            />
          </Pressable>
        ) : null}
      </View>
      {props.error ? (
        <Text style={styles.errorText}>{props.error}</Text>
      ) : props.hint ? (
        <Text style={styles.hintText}>{props.hint}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // LoadMaster hero image at the top — mirrors the Login screen so both
  // flows share the same branding. Width & height are set inline from
  // `Dimensions.get('window').width` so the truck renders at its native
  // landscape proportions on every phone.
  heroImage: {
    backgroundColor: "#FFFFFF",
  },
  backChip: {
    position: "absolute",
    left: spacing.md,
    zIndex: 10,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  card: {
    // Now the OUTER wrapper — full width, rounded top corners, with a
    // shadow that lifts it off the hero image. Bottom corners stay
    // flush with the safe-area boundary.
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: -6 },
    elevation: 8,
  },
  title: {
    fontWeight: "800",
    color: colors.onSurface,
    textAlign: "center",
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 4,
    color: colors.muted,
    textAlign: "center",
    fontWeight: "500",
  },
  fieldLabel: { ...fieldLabelStyle },
  req: { color: colors.error },
  wordmark: { position: "absolute", left: 0, right: 0, textAlign: "center", fontSize: 20, fontWeight: "900", color: colors.onSurface },
  inputRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: input.radius,
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    height: input.height,
  },
  ccPrefix: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginRight: spacing.sm },
  input: {
    flex: 1,
    minWidth: 0,
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null),
    fontSize: 15,
    color: colors.onSurface,
    paddingVertical: 0,
  },
  errorText: {
    marginTop: 6,
    fontSize: 12,
    color: colors.error,
    fontWeight: "600",
  },
  stepLine: {
    marginTop: 8,
    marginBottom: spacing.lg,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    color: colors.brandPrimary,
  },
  pinRow: { flexDirection: "row", gap: spacing.sm },
  hintText: { marginTop: 6, fontSize: 12, color: colors.muted, fontWeight: "500" },
  changeEmail: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  primaryBtn: {
    backgroundColor: "#FDB913",
    borderRadius: 14,
    paddingVertical: 8,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
    shadowColor: "#F59E0B",
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  primaryBtnText: {
    color: "#111827",
    fontSize: 16,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  footerRow: {
    marginTop: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  footerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  footerLabel: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: "500",
  },
  footerLink: {
    color: colors.brandPrimary,
    fontWeight: "800",
  },
  otpBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  otpIconDisc: {
    alignSelf: "center",
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  otpTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface, textAlign: "center" },
  otpSub: { fontSize: 13, color: colors.muted, textAlign: "center", marginTop: 6 },
  otpEmailRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 2 },
  otpEmail: { flexShrink: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  linkTap: { minHeight: 32, justifyContent: "center", paddingHorizontal: 4 },
  otpBoxes: { flexDirection: "row", justifyContent: "space-between", gap: 8, marginTop: spacing.lg },
  otpBox: {
    flex: 1,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  otpBoxActive: { borderColor: colors.brand, borderWidth: 1.5 },
  otpDigit: { fontSize: 22, fontWeight: "800", color: colors.onSurface },
  otpHiddenInput: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    opacity: 0.01,
    color: "transparent",
    fontSize: 1,
  },
  otpErr: { color: colors.error, fontSize: 12.5, fontWeight: "600", textAlign: "center", marginTop: 10 },
  otpMeta: { color: colors.muted, fontSize: 12.5, fontWeight: "500", textAlign: "center", marginTop: 10 },
  otpVerifyBtn: { marginTop: spacing.lg, alignSelf: "stretch" },
  otpResendRow: { flexDirection: "row", justifyContent: "center", alignItems: "center", marginTop: spacing.md },
  otpResendText: { fontSize: 13, color: colors.muted, fontWeight: "500" },
  otpSpamHint: { fontSize: 12, color: colors.muted, textAlign: "center", marginTop: 6 },
  otpCard: {
    ...(Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null),
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
  },
  // --- Registration success popup (Oct 2026 redesign) ----------------
  pendingCard: {
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 26,
    paddingBottom: 24,
  },
  pendingWordmark: {
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: 0.2,
    marginBottom: spacing.lg,
  },
  pendingIconDisc: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#FFF7E6",
    borderWidth: 2,
    borderColor: "#FDE3B3",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.lg,
  },
  pendingTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: LM_NAVY,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  pendingSub: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.onSurfaceSecondary,
    textAlign: "center",
    marginBottom: spacing.lg,
  },
  pendingBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "stretch",
    backgroundColor: LM_NAVY,
    borderRadius: 14,
    paddingVertical: 8,
    minHeight: 40,
  },
  pendingBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
});
