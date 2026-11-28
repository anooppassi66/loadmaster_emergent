import { footerBar, footerPadBottom } from "../src/footerBar";
import { useLoadingPopup } from "../src/globalLoading";
import { formatDateTime } from "../src/dateFormat";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import * as Clipboard from "expo-clipboard";
import { getMyAdminScope, signOut, updateUser } from "../src/store";
import { verifyPinLocal } from "../src/pinHash";
import {
  apiGetBusinessSettings,
  apiListTrustedDevices,
  apiPatchBusinessSettings,
  apiRevokeTrustedDevice,
  apiTouchTrustedDevice,
} from "../src/api";
import type { TrustedDeviceInfo } from "../src/api";
import { getDeviceId, getDeviceLabel } from "../src/deviceId";
import { isAppLockEnabled, setAppLockEnabled } from "../src/appLockSetting";
import { authenticateBiometric, biometricLabel, isBiometricEnabled, setBiometricEnabled } from "../src/biometric";
import { useAuth } from "../src/auth";
import { ScreenHeader } from "../src/ScreenHeader";
import { SubscriptionDetailsCard } from "../src/SubscriptionDetailsCard";
import { UpgradeBusinessCard } from "../src/UpgradeBusinessCard";
import { PdfDisplaySettings } from "../src/PdfDisplaySettings";
import { confirmDestructive } from "../src/confirm";
import { colors, radius, spacing } from "../src/theme";
import { LanguageSheet } from "../src/LanguageSheet";
import { LANGS, useLang } from "../src/i18n";
import { Button, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import { pickAndCompressLogo } from "../src/logoPicker";
import { withAppLockSuppressed, withNativePickerSuspension } from "../src/AppLock";

/**
 * Self-service profile editor — every signed-in user can update their own
 * name / phone / PIN. Sensitive edits (phone or PIN)
 * require the account's CURRENT PIN so a friend can't grab an unlocked
 * device and lock the owner out. The "Regenerate PIN" affordance is a
 * one-tap way to get a fresh, memorable 4-digit code without having to
 * think of one yourself.
 *
 * Route: /profile
 */
export default function ProfileScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me, refresh } = useAuth();

  // Editable fields, seeded from the current user on load.
  const [name, setName] = useState("");
  const [langOpen, setLangOpen] = useState(false);
  const lang = useLang();
  // Which section-info popup is open — shown only when the user taps
  // the ⓘ icon next to a card title.
  const [infoSheet, setInfoSheet] = useState<"pin" | null>(null);
  const [phone, setPhone] = useState("");
  const [gmail, setGmail] = useState("");
  const [businessName, setBusinessName] = useState("");
  // Edit Business Profile — tagline + logo come from the tenant's
  // business_settings (not the user record), so keep separate originals
  // for dirty detection. `originalBizName` lets the saved settings value
  // win over the user-record copy when they differ.
  const [tagline, setTagline] = useState("");
  const [logo, setLogo] = useState<string | undefined>(undefined);
  const [originalBizName, setOriginalBizName] = useState<string | null>(null);
  const [originalTagline, setOriginalTagline] = useState("");
  const [originalLogo, setOriginalLogo] = useState("");
  const [logoBusy, setLogoBusy] = useState(false);
  useLoadingPopup(logoBusy, "Uploading logo...");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving...");
  const [showNewPin, setShowNewPin] = useState(false);
  const [showConfirmPin, setShowConfirmPin] = useState(false);
  // Super-Admin only — the list of trusted devices for the "Trusted
  // Devices" section. `currentDeviceId` lets the UI badge the current
  // device and prevent the user from accidentally revoking themselves.
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceInfo[]>([]);
  const [trustedLoading, setTrustedLoading] = useState(false);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  // Per-user App Lock preference. Default `false` (client request, Oct
  // 2026): fresh installs open straight to the dashboard; the PIN gate
  // activates only when the user explicitly opts in. Loaded on mount
  // from AsyncStorage.
  const [appLockEnabled, setAppLockEnabledState] = useState(false);
  const [appLockBusy, setAppLockBusy] = useState(false);
  // Displayed PIN after "Regenerate" so the user can note it down / copy it.
  const [suggestedPinDialog, setSuggestedPinDialog] = useState<string | null>(
    null,
  );
  const [errors, setErrors] = useState<{
    name?: string;
    phone?: string;
    gmail?: string;
    businessName?: string;
    newPin?: string;
    confirmPin?: string;
    currentPin?: string;
  }>({});

  useEffect(() => {
    if (!me) return;
    setName(me.name || "");
    setPhone(me.phone || "");
    setGmail(me.gmail || "");
    setBusinessName(me.businessName || "");
  }, [me]);

  const originalName = me?.name || "";
  const originalPhone = me?.phone || "";
  const originalGmail = me?.gmail || "";
  const originalBusinessName =
    originalBizName ?? me?.businessName ?? "";
  // Detect what the user is actually trying to change so we only require
  // the current PIN when it matters.
  const nameChanged = name.trim() !== originalName;
  const phoneChanged = phone.trim() !== originalPhone;
  const gmailChanged = gmail.trim().toLowerCase() !== originalGmail.toLowerCase();
  const businessNameChanged =
    businessName.trim() !== originalBusinessName.trim();
  const taglineChanged = tagline.trim() !== originalTagline.trim();
  const logoChanged = (logo || "") !== originalLogo;
  const pinChanged = newPin.length > 0;

  const requiresCurrentPin = phoneChanged || pinChanged;

  const dirty = useMemo(
    () =>
      nameChanged ||
      phoneChanged ||
      gmailChanged ||
      businessNameChanged ||
      taglineChanged ||
      logoChanged ||
      pinChanged,
    [
      nameChanged,
      phoneChanged,
      gmailChanged,
      businessNameChanged,
      taglineChanged,
      logoChanged,
      pinChanged,
    ],
  );

  // Load the tenant's branding (tagline + logo + saved business name) so
  // the Edit Business Profile section shows what's actually live on the
  // login screen / home header / PDFs. Admin-scoped — supervisors don't
  // see the section at all.
  useEffect(() => {
    if (!me) return;
    if (me.role !== "admin" && me.role !== "super_admin") return;
    let cancelled = false;
    (async () => {
      try {
        const scope = await getMyAdminScope();
        const s = await apiGetBusinessSettings(scope);
        if (cancelled) return;
        setTagline(s.tagline || "");
        setOriginalTagline(s.tagline || "");
        const lg = s.logo || "";
        setLogo(lg || undefined);
        setOriginalLogo(lg);
        const savedName = (s.businessName || "").trim();
        if (savedName) {
          setOriginalBizName(s.businessName!);
          // Only seed the field from settings when the user hasn't already
          // diverged from the user-record copy (avoids clobbering typing).
          setBusinessName((cur) =>
            cur.trim() === (me.businessName || "").trim()
              ? s.businessName!
              : cur,
          );
        } else {
          setOriginalBizName(me.businessName || "");
        }
      } catch {
        /* offline — fall back to the user-record business name */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, me?.role]);

  const pickLogo = async (fromCamera = false) => {
    setLogoBusy(true);
    try {
      // Suppress the App Lock re-prompt while the OS gallery/camera is open.
      const b64 = await withNativePickerSuspension(() =>
        pickAndCompressLogo(fromCamera),
      );
      if (!b64) return; // user cancelled or permission denied
      const kb = Math.round(b64.length / 1024);
      if (kb > 800) {
        toast.show(
          `Logo too large (${kb} KB). Please pick a smaller image.`,
          "error",
        );
        return;
      }
      setLogo(b64);
    } catch (e: any) {
      toast.show(e?.message || "Failed to pick logo", "error");
    } finally {
      setLogoBusy(false);
    }
  };

  const regeneratePin = () => {
    // Random 4-digit code, padded so 0037 stays 4 chars. We nudge users
    // away from too-obvious sequences (0000, 1234, 1111) by retrying up
    // to a few times — good UX, no crypto claim.
    const BAD = new Set([
      "0000",
      "1111",
      "2222",
      "3333",
      "4444",
      "5555",
      "6666",
      "7777",
      "8888",
      "9999",
      "1234",
      "4321",
      "1212",
      "2121",
    ]);
    let candidate = "";
    for (let i = 0; i < 5; i++) {
      candidate = String(Math.floor(Math.random() * 10000)).padStart(4, "0");
      if (!BAD.has(candidate)) break;
    }
    setNewPin(candidate);
    setConfirmPin(candidate);
    setShowNewPin(true);
    setShowConfirmPin(true);
    setSuggestedPinDialog(candidate);
    setErrors((e) => ({ ...e, newPin: undefined, confirmPin: undefined }));
  };

  const onSave = async () => {
    if (!me) return;
    const errs: typeof errors = {};
    if (!name.trim()) errs.name = "Name can't be empty";
    if (phoneChanged && !/^\d{10}$/.test(phone.replace(/\D/g, ""))) {
      errs.phone = "Enter a 10-digit phone number";
    }
    if (gmailChanged && gmail.trim().length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gmail.trim())) {
      errs.gmail = "Enter a valid email address";
    }
    if (pinChanged) {
      if (!/^\d{4}$/.test(newPin)) errs.newPin = "PIN must be 4 digits";
      if (newPin !== confirmPin) errs.confirmPin = "PINs do not match";
      if (verifyPinLocal(newPin, me)) errs.newPin = "Pick a PIN different from the current one";
    }
    if (requiresCurrentPin) {
      if (!/^\d{4}$/.test(currentPin))
        errs.currentPin = "Enter your current 4-digit PIN";
      else if (!verifyPinLocal(currentPin, me))
        errs.currentPin = "Current PIN is incorrect";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;

    setBusy(true);
    try {
      const patch: Record<string, any> = {};
      if (nameChanged) patch.name = name.trim();
      if (phoneChanged) patch.phone = phone.trim();
      if (gmailChanged) patch.gmail = gmail.trim().toLowerCase() || null;
      if (businessNameChanged) patch.businessName = businessName.trim();
      if (pinChanged) patch.pin = newPin;
      await updateUser(me.id, patch as any);
      // Keep the tenant's business_settings in sync so the badge, Home
      // header, and PDF letterheads all show the same name/tagline/logo.
      // Silent fail (offline) is fine — the local user record already
      // reflects it.
      const isBrandOwner = me.role === "admin" || me.role === "super_admin";
      if (
        isBrandOwner &&
        (businessNameChanged || taglineChanged || logoChanged)
      ) {
        const bsPatch: Record<string, any> = {};
        if (businessNameChanged) bsPatch.businessName = businessName.trim();
        if (taglineChanged) bsPatch.tagline = tagline.trim();
        // "" (not undefined) so Remove actually clears the saved logo —
        // the backend PATCH drops null/undefined values.
        if (logoChanged) bsPatch.logo = logo ?? "";
        try {
          await apiPatchBusinessSettings(
            bsPatch as any,
            await getMyAdminScope(),
          );
          setOriginalTagline(tagline);
          setOriginalLogo(logo || "");
          if (businessNameChanged) setOriginalBizName(businessName.trim());
        } catch {
          /* offline / no settings row yet — non-fatal */
        }
      }
      await refresh();
      toast.show("Profile updated");
      // Wipe transient PIN inputs so they're not visible after save.
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      // If the phone or PIN changed, sign the user out and bounce to
      // login so they can re-authenticate with the new credentials.
      // Without the explicit signOut() the AuthGate would ping-pong them
      // back to the dashboard because their session is still valid.
      if (phoneChanged || pinChanged) {
        await signOut();
        await refresh();
        // Small delay so the toast is visible before nav.
        setTimeout(() => router.replace("/login"), 300);
      } else {
        // Non-sensitive edits: pop back to the previous screen.
        if (router.canGoBack()) router.back();
      }
    } catch (e: any) {
      const msg = e?.message || "Could not save profile";
      toast.show(msg, "error");
      if (/user with this phone/i.test(msg)) {
        setErrors((s) => ({ ...s, phone: "That phone is already in use" }));
      }
      if (/uses this password/i.test(msg)) {
        setErrors((s) => ({
          ...s,
          newPin: "Someone else in your role already uses that PIN",
        }));
      }
    } finally {
      setBusy(false);
    }
  };

  // Load & refresh the Super Admin's trusted device list. Also
  // resolves the current device id so we can badge / lock the entry
  // representing this browser or install. Simultaneously back-fills
  // the label for the CURRENT device so legacy trusted entries stop
  // rendering as "Unknown device" the moment the user visits Profile.
  const loadTrustedDevices = useMemo(
    () => async () => {
      if (!me || me.role !== "super_admin") return;
      setTrustedLoading(true);
      try {
        const deviceId = await getDeviceId();
        const label = getDeviceLabel();
        setCurrentDeviceId(deviceId);
        let resp;
        try {
          // Touch first so the returned list already carries the fresh
          // label + lastSeenAt for this device — one round-trip instead
          // of list + patch.
          resp = await apiTouchTrustedDevice(me.id, deviceId, label);
        } catch {
          // If the device isn't trusted (edge case: someone revoked it
          // from another tab), fall back to a plain list. UI will then
          // show only the OTHER trusted devices.
          resp = await apiListTrustedDevices(me.id);
        }
        setTrustedDevices(resp.devices || []);
      } catch (e: any) {
        // Silent — the section falls back to "no devices" state.
        console.log("[profile] trusted devices load failed", e?.message);
      } finally {
        setTrustedLoading(false);
      }
    },
    [me],
  );

  useEffect(() => {
    loadTrustedDevices();
  }, [loadTrustedDevices]);

  // Load the App Lock preference the moment the profile mounts (or the
  // signed-in user changes). Stored per-user in AsyncStorage.
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    (async () => {
      const enabled = await isAppLockEnabled(me.id);
      if (!cancelled) setAppLockEnabledState(enabled);
    })();
    return () => {
      cancelled = true;
    };
  }, [me?.id, me]);

  // Fingerprint / Face unlock — only offered when the phone supports it.
  const [bioLabel, setBioLabel] = useState<string | null>(null);
  const [bioOn, setBioOn] = useState(false);
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    (async () => {
      const [label, on] = await Promise.all([biometricLabel(), isBiometricEnabled(me.id)]);
      if (cancelled) return;
      setBioLabel(label);
      setBioOn(on);
    })();
    return () => {
      cancelled = true;
    };
  }, [me?.id, me]);
  const onToggleBiometric = async () => {
    if (!me) return;
    const next = !bioOn;
    if (next) {
      // Confirm the finger/face once before switching it on.
      const ok = await withAppLockSuppressed(() => authenticateBiometric());
      if (!ok) {
        toast.show(`${bioLabel} not verified`, "error");
        return;
      }
    }
    await setBiometricEnabled(me.id, next);
    setBioOn(next);
    toast.show(next ? `${bioLabel} unlock turned on` : `${bioLabel} unlock turned off`);
  };

  const onToggleAppLock = () => {
    if (!me || appLockBusy) return;
    const next = !appLockEnabled;
    const apply = async () => {
      setAppLockBusy(true);
      try {
        await setAppLockEnabled(me.id, next);
        setAppLockEnabledState(next);
        toast.show(next ? "App Lock turned on" : "App Lock turned off");
      } catch (e: any) {
        toast.show(e?.message || "Failed to update App Lock", "error");
      } finally {
        setAppLockBusy(false);
      }
    };
    if (!next) {
      // Turning OFF is a security-sensitive downgrade — confirm first.
      confirmDestructive(
        "Turn off App Lock?",
        "The app will open straight to your dashboard without asking for your PIN. Anyone with access to this device will be able to see your data. Continue?",
        apply,
        { confirmLabel: "Turn Off", cancelLabel: "Cancel" },
      );
    } else {
      // Turning ON is safe — no confirmation needed.
      apply();
    }
  };

  const onRevokeDevice = (dev: TrustedDeviceInfo) => {
    if (!me) return;
    const isCurrent = dev.id === currentDeviceId;
    const label = dev.label || "this device";
    confirmDestructive(
      isCurrent ? "Sign out this device?" : "Remove trusted device?",
      isCurrent
        ? `${label} will be signed out and asked for a fresh 2FA email code next time. Continue?`
        : `${label} will need to complete a fresh 2FA email code next time it signs in as Super Admin.`,
      async () => {
        setRevokingId(dev.id);
        try {
          const resp = await apiRevokeTrustedDevice(me.id, dev.id);
          setTrustedDevices(resp.devices || []);
          toast.show(
            isCurrent ? "Device removed — signing out" : `Removed ${label}`,
          );
          if (isCurrent) {
            // Give the toast a beat, then bounce out.
            setTimeout(async () => {
              try {
                await signOut();
              } finally {
                router.replace("/login");
              }
            }, 600);
          }
        } catch (e: any) {
          toast.show(e?.message || "Failed to remove device", "error");
        } finally {
          setRevokingId(null);
        }
      },
      {
        confirmLabel: isCurrent ? "Sign Out & Remove" : "Remove",
        cancelLabel: "Cancel",
      },
    );
  };

  const roleLabel = useMemo(() => {
    if (!me) return "";
    if (me.role === "super_admin") return "Super Admin";
    if (me.role === "admin") return "Admin";
    return "Supervisor";
  }, [me]);

  if (!me) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
        <ScreenHeader title="My Profile" subtitle="Sign in to continue" />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="My Profile"
        subtitle="Update your name, phone & PIN"
        right={
          <Pressable
            testID="profile-logout-btn"
            accessibilityLabel="Sign out"
            onPress={() =>
              confirmDestructive(
                "Sign out?",
                "You will need your phone number and PIN to sign in again.",
                async () => {
                  await signOut();
                  await refresh();
                  router.replace("/login");
                },
                { confirmLabel: "Sign Out" },
              )
            }
            hitSlop={6}
            style={({ pressed }) => [styles.headerLogout, pressed && { opacity: 0.75 }]}
          >
            <Ionicons name="log-out-outline" size={22} color="#FFFFFF" />
          </Pressable>
        }
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          // No Android overscroll "glow" arc at the list end (it looked like
          // a stray grey bubble above the nav bar on Samsung phones).
          overScrollMode="never"
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Identity card */}
          <View style={styles.card} testID="profile-identity-card">
            <View style={styles.identityRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {(me.name || "?").charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.identityName}>{me.name}</Text>
                <View style={styles.rolePill}>
                  <Ionicons
                    name={
                      me.role === "super_admin"
                        ? "shield-checkmark"
                        : me.role === "admin"
                          ? "shield"
                          : "person"
                    }
                    size={11}
                    color={colors.brandPrimary}
                  />
                  <Text style={styles.rolePillText}>{roleLabel}</Text>
                </View>
                {me.gmail ? (
                  <Text style={styles.identityMeta} numberOfLines={1}>
                    {me.gmail}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          <Text style={styles.sectionLabel} testID="profile-section-language">LANGUAGE</Text>
          <Pressable
            testID="profile-language"
            onPress={() => setLangOpen(true)}
            style={({ pressed }) => [styles.card, styles.langRow, pressed && { opacity: 0.85 }]}
            accessibilityRole="button"
          >
            <Ionicons name="language-outline" size={20} color={colors.brand} />
            <Text style={styles.langLabel}>Language</Text>
            <Text style={styles.langValue}>{LANGS.find((l) => l.id === lang)?.label}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
          <LanguageSheet visible={langOpen} onClose={() => setLangOpen(false)} />

          <Text style={styles.sectionLabel} testID="profile-section-account">ACCOUNT</Text>
          {/* Basic details */}
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Basic Details</Text>
            <Field
              testID="profile-name"
              icon="person-outline"
              label="Name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                setErrors((e) => ({ ...e, name: undefined }));
              }}
              autoCapitalize="words"
              error={errors.name}
            />
            <Field
              testID="profile-phone"
              icon="call-outline"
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
              testID="profile-gmail"
              icon="mail-outline"
              label={
                me.role === "super_admin"
                  ? "Gmail (for new-admin alerts)"
                  : "Gmail"
              }
              placeholder="you@gmail.com"
              value={gmail}
              onChangeText={(t) => {
                setGmail(t);
                setErrors((e) => ({ ...e, gmail: undefined }));
              }}
              keyboardType="email-address"
              autoCapitalize="none"
              error={errors.gmail}
            />
          </View>

          <Text style={styles.sectionLabel} testID="profile-section-security">SECURITY</Text>
          {/* PIN section */}
          <View style={styles.card}>
            <View style={styles.pinHeaderRow}>
              <View style={styles.titleWithInfo}>
                <Text style={[styles.cardTitle, { marginBottom: 0 }]}>Login PIN</Text>
                <Pressable
                  testID="profile-pin-info"
                  onPress={() => setInfoSheet("pin")}
                  hitSlop={14}
                >
                  <Ionicons
                    name="information-circle-outline"
                    size={16}
                    color={colors.muted}
                  />
                </Pressable>
              </View>
              <Pressable
                testID="profile-regenerate-pin"
                onPress={regeneratePin}
                style={({ pressed }) => [
                  styles.regenBtn,
                  pressed && { opacity: 0.85 },
                ]}
                hitSlop={8}
              >
                <Ionicons name="sync" size={12} color={colors.brandPrimary} />
                <Text style={styles.regenBtnText}>Regenerate</Text>
              </Pressable>
            </View>
            <Field
              testID="profile-new-pin"
              icon="lock-closed-outline"
              label="New 4-digit PIN"
              value={newPin}
              onChangeText={(t) => {
                setNewPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, newPin: undefined }));
              }}
              keyboardType="number-pad"
              secureTextEntry={!showNewPin}
              maxLength={4}
              mono
              error={errors.newPin}
              right={
                <Pressable
                  testID="profile-toggle-show-pin"
                  onPress={() => setShowNewPin((v) => !v)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={showNewPin ? "Hide PIN" : "Show PIN"}
                  style={styles.eyeBtn}
                >
                  <Ionicons name={showNewPin ? "eye-outline" : "eye-off-outline"} size={20} color={colors.onSurfaceSecondary} />
                </Pressable>
              }
            />
            <Field
              testID="profile-confirm-pin"
              icon="lock-closed-outline"
              label="Confirm PIN"
              value={confirmPin}
              onChangeText={(t) => {
                setConfirmPin(t.replace(/[^\d]/g, "").slice(0, 4));
                setErrors((e) => ({ ...e, confirmPin: undefined }));
              }}
              keyboardType="number-pad"
              secureTextEntry={!showConfirmPin}
              maxLength={4}
              mono
              error={errors.confirmPin}
              right={
                <Pressable
                  testID="profile-toggle-show-confirm-pin"
                  onPress={() => setShowConfirmPin((v) => !v)}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={showConfirmPin ? "Hide PIN" : "Show PIN"}
                  style={styles.eyeBtn}
                >
                  <Ionicons name={showConfirmPin ? "eye-outline" : "eye-off-outline"} size={20} color={colors.onSurfaceSecondary} />
                </Pressable>
              }
            />
          </View>

          {/* Current PIN gate — only visible when the user is trying to change
              phone or PIN. Non-sensitive fields (name, Gmail, business
              profile) don't force a re-auth so the screen stays lightweight
              in the common case. */}
          {requiresCurrentPin ? (
            <View style={[styles.card, styles.gateCard]} testID="profile-gate">
              <View style={styles.gateHeaderRow}>
                <Ionicons
                  name="lock-closed"
                  size={14}
                  color={colors.brandPrimary}
                />
                <Text style={styles.gateTitle}>Confirm with current PIN</Text>
              </View>
              <Text style={styles.cardHint}>
                For your security, enter your current PIN to save changes to
                phone number or PIN.
              </Text>
              <Field
                testID="profile-current-pin"
                icon="key-outline"
                label="Current PIN"
                value={currentPin}
                onChangeText={(t) => {
                  setCurrentPin(t.replace(/[^\d]/g, "").slice(0, 4));
                  setErrors((e) => ({ ...e, currentPin: undefined }));
                }}
                keyboardType="number-pad"
                secureTextEntry
                maxLength={4}
                mono
                error={errors.currentPin}
              />
            </View>
          ) : null}

          {/* App Lock toggle — available to every role. Stored per-user
              in AsyncStorage so the choice doesn't leak between accounts
              sharing a device. */}
          <View style={styles.trustedCard}>
            <View style={styles.trustedHeader}>
              <View style={styles.trustedIconWrap}>
                <Ionicons
                  name={
                    appLockEnabled
                      ? "lock-closed-outline"
                      : "lock-open-outline"
                  }
                  size={16}
                  color={colors.brandPrimary}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.trustedTitle}>App Lock (PIN)</Text>
                <Text style={styles.trustedHint}>
                  {appLockEnabled
                    ? "You'll be asked for your 4-digit PIN each time the app opens."
                    : "PIN prompt is off — the app opens straight to your dashboard."}
                </Text>
              </View>
              <Pressable
                testID="profile-applock-toggle"
                onPress={onToggleAppLock}
                disabled={appLockBusy}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.appLockSwitch,
                  appLockEnabled
                    ? styles.appLockSwitchOn
                    : styles.appLockSwitchOff,
                  appLockBusy && { opacity: 0.5 },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <View
                  style={[
                    styles.appLockKnob,
                    appLockEnabled
                      ? styles.appLockKnobOn
                      : styles.appLockKnobOff,
                  ]}
                />
              </Pressable>
            </View>
            {appLockEnabled && bioLabel ? (
              <View style={[styles.trustedHeader, styles.bioRow]}>
                <View style={styles.trustedIconWrap}>
                  <Ionicons
                    name={bioLabel === "Fingerprint" ? "finger-print-outline" : "scan-outline"}
                    size={16}
                    color={colors.brandPrimary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.trustedTitle}>Unlock with {bioLabel}</Text>
                  <Text style={styles.trustedHint}>
                    {bioOn
                      ? `Use your ${bioLabel.toLowerCase()} instead of typing the PIN. PIN still works.`
                      : "Off — the app asks for your 4-digit PIN."}
                  </Text>
                </View>
                <Pressable
                  testID="profile-biometric-toggle"
                  onPress={onToggleBiometric}
                  hitSlop={8}
                  style={({ pressed }) => [
                    styles.appLockSwitch,
                    bioOn ? styles.appLockSwitchOn : styles.appLockSwitchOff,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={[styles.appLockKnob, bioOn ? styles.appLockKnobOn : styles.appLockKnobOff]} />
                </Pressable>
              </View>
            ) : null}
          </View>

          {me.role === "admin" || me.role === "super_admin" ? (
            <Text style={styles.sectionLabel} testID="profile-section-business">BUSINESS</Text>
          ) : null}
          {/* Edit Business Profile — logo + name + tagline. Only the
              brand owner (Admin / Super Admin) edits these; the values
              surface on the login screen, home header, and PDFs. GST and
              bank details stay on the full Business Settings screen. */}
          {me.role === "admin" || me.role === "super_admin" ? (
            <View style={styles.card} testID="profile-business-profile">
              <Text style={styles.cardTitle}>Edit Business Profile</Text>
              <Text style={styles.cardHint}>
                Your logo, business name and tagline appear on the login
                screen, home header, and printed PDF statements.
              </Text>
              <View style={styles.bizLogoCard}>
                <View style={styles.bizLogoWrap}>
                  {logo ? (
                    <Image source={{ uri: logo }} style={styles.bizLogoImg} />
                  ) : (
                    <View style={styles.bizLogoPlaceholder}>
                      <Ionicons
                        name="image-outline"
                        size={30}
                        color={colors.muted}
                      />
                      <Text style={styles.bizLogoPlaceholderText}>
                        No logo yet
                      </Text>
                    </View>
                  )}
                </View>
                <View style={styles.bizLogoActions}>
                  <Pressable
                    testID="profile-logo-change"
                    onPress={() => pickLogo(false)}
                    disabled={logoBusy}
                    style={({ pressed }) => [
                      styles.bizLogoBtn,
                      { backgroundColor: colors.brandTertiary },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <Ionicons
                      name="images-outline"
                      size={16}
                      color={colors.brandPrimary}
                    />
                    <Text
                      style={[
                        styles.bizLogoBtnText,
                        { color: colors.brandPrimary },
                      ]}
                    >
                      {logo ? "Change" : "Upload"}
                    </Text>
                  </Pressable>
                  {Platform.OS !== "web" ? (
                    <Pressable
                      testID="profile-logo-camera"
                      onPress={() => pickLogo(true)}
                      disabled={logoBusy}
                      style={({ pressed }) => [
                        styles.bizLogoBtn,
                        { backgroundColor: colors.brandTertiary },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Ionicons
                        name="camera-outline"
                        size={16}
                        color={colors.brandPrimary}
                      />
                      <Text
                        style={[
                          styles.bizLogoBtnText,
                          { color: colors.brandPrimary },
                        ]}
                      >
                        Camera
                      </Text>
                    </Pressable>
                  ) : null}
                  {logo ? (
                    <Pressable
                      testID="profile-logo-remove"
                      onPress={() => setLogo(undefined)}
                      disabled={logoBusy}
                      style={({ pressed }) => [
                        styles.bizLogoBtn,
                        { backgroundColor: colors.errorBg },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Ionicons
                        name="trash-outline"
                        size={16}
                        color={colors.error}
                      />
                      <Text
                        style={[styles.bizLogoBtnText, { color: colors.error }]}
                      >
                        Remove
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
                <Text style={styles.bizLogoHint}>
                  Square PNG, 256×256 or larger.
                </Text>
              </View>
              <Field
                testID="profile-business-name"
                icon="business-outline"
                label="Business Name"
                placeholder="Enter Business Name"
                value={businessName}
                onChangeText={(t) => {
                  setBusinessName(t);
                  setErrors((e) => ({ ...e, businessName: undefined }));
                }}
                autoCapitalize="words"
                error={errors.businessName}
              />
              <Field
                testID="profile-business-tagline"
                icon="pricetag-outline"
                label="Tagline"
                placeholder="Enter Tagline"
                value={tagline}
                onChangeText={setTagline}
              />
            </View>
          ) : null}

          {me.role === "admin" || me.role === "super_admin" ? <PdfDisplaySettings /> : null}

          {me.role === "admin" ? (
            <Text style={styles.sectionLabel} testID="profile-section-plan">PLAN</Text>
          ) : null}
          {/* Subscription Details (moved here from Home). Admins only. */}
          {me.role === "admin" ? <SubscriptionDetailsCard user={me} /> : null}
          {me.role === "admin" ? <UpgradeBusinessCard /> : null}

          {me.role === "super_admin" ? (
            <View style={styles.trustedCard}>
              <View style={styles.trustedHeader}>
                <View style={styles.trustedIconWrap}>
                  <Ionicons
                    name="shield-checkmark-outline"
                    size={16}
                    color={colors.brandPrimary}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.trustedTitle}>Trusted Devices</Text>
                  <Text style={styles.trustedHint}>
                    Devices that skip the email 2FA code. Remove any you
                    no longer recognise.
                  </Text>
                </View>
                <Pressable
                  testID="profile-trusted-refresh"
                  onPress={loadTrustedDevices}
                  hitSlop={8}
                  disabled={trustedLoading}
                >
                  <Ionicons
                    name="refresh"
                    size={18}
                    color={trustedLoading ? colors.muted : colors.brandPrimary}
                  />
                </Pressable>
              </View>
              {trustedDevices.length === 0 ? (
                <Text style={styles.trustedEmpty}>
                  {trustedLoading
                    ? "Loading trusted devices…"
                    : "No trusted devices yet. The next device you sign in from will appear here after verifying its 2FA code."}
                </Text>
              ) : (
                <View style={{ marginTop: spacing.sm }}>
                  {trustedDevices.map((d) => {
                    const isCurrent = d.id === currentDeviceId;
                    const seen = d.lastSeenAt || d.firstSeenAt;
                    return (
                      <View
                        key={d.id}
                        testID={`trusted-device-${d.id}`}
                        style={styles.trustedRow}
                      >
                        <View style={styles.trustedRowIcon}>
                          <Ionicons
                            name={
                              /iphone|ios|mac/i.test(d.label)
                                ? "phone-portrait-outline"
                                : /android/i.test(d.label)
                                  ? "logo-android"
                                  : /windows|linux|web/i.test(d.label)
                                    ? "desktop-outline"
                                    : "hardware-chip-outline"
                            }
                            size={18}
                            color={colors.brand}
                          />
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                              flexWrap: "wrap",
                            }}
                          >
                            <Text
                              style={styles.trustedRowTitle}
                              numberOfLines={1}
                            >
                              {d.label || "Unknown device"}
                            </Text>
                            {isCurrent ? (
                              <View style={styles.currentBadge}>
                                <Text style={styles.currentBadgeText}>
                                  This device
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.trustedRowSub} numberOfLines={1}>
                            {seen
                              ? `Last used ${formatDateTime(seen)}`
                              : "First seen unknown"}
                          </Text>
                        </View>
                        <Pressable
                          testID={`revoke-device-${d.id}`}
                          onPress={() => onRevokeDevice(d)}
                          disabled={revokingId === d.id}
                          hitSlop={8}
                          style={({ pressed }) => [
                            styles.revokeBtn,
                            revokingId === d.id && { opacity: 0.5 },
                            pressed && { opacity: 0.85 },
                          ]}
                        >
                          <Ionicons
                            name="trash-outline"
                            size={14}
                            color={colors.error}
                          />
                          <Text style={styles.revokeBtnText}>
                            {revokingId === d.id ? "…" : "Remove"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          ) : null}
        </KeyboardAwareScrollView>
        {/* Sticky Save bar — appears only when something changed, so the
            action is always one thumb-reach away (no scrolling to find it). */}
        {dirty ? (
          <View style={[styles.saveBar, { paddingBottom: footerPadBottom(insets.bottom) }]} testID="profile-save-bar">
            <Button singleLine
              testID="profile-save"
              label={"Save Changes"}
              onPress={onSave}
              disabled={busy}
              fullWidth
            />
          </View>
        ) : null}
      </KeyboardAvoidingView>

      {/* Suggested-PIN dialog — shows the regenerated code once so the user
          can copy it. Auto-fills both PIN fields in the background. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={suggestedPinDialog !== null}
        animationType="fade"
        onRequestClose={() => setSuggestedPinDialog(null)}
      >
        <Pressable
          style={styles.otpBackdrop}
          onPress={() => setSuggestedPinDialog(null)}
        >
          <Pressable style={styles.otpCard} onPress={() => {}}>
            <View style={styles.gateHeaderRow}>
              <Ionicons name="key" size={16} color={colors.brandPrimary} />
              <Text style={styles.gateTitle}>Your new PIN</Text>
            </View>
            <Text style={styles.cardHint}>
              We generated a fresh 4-digit code for you. Note it down or copy
              it now — it&apos;s already filled in the form below.
            </Text>
            <View style={styles.pinBigWrap}>
              <Text style={styles.pinBig}>
                {suggestedPinDialog || ""}
              </Text>
            </View>
            <View style={styles.pinDialogBtnRow}>
              <Pressable
                testID="profile-copy-pin"
                onPress={async () => {
                  if (suggestedPinDialog) {
                    await Clipboard.setStringAsync(suggestedPinDialog);
                    toast.show("PIN copied");
                  }
                }}
                style={({ pressed }) => [
                  styles.ghostBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="copy-outline"
                  size={14}
                  color={colors.brandPrimary}
                />
                <Text style={styles.ghostBtnText}>Copy</Text>
              </Pressable>
              <Pressable
                testID="profile-close-pin-dialog"
                onPress={() => setSuggestedPinDialog(null)}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.primaryBtnText}>Got it</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
      {/* Section-info popup — the descriptive help text for the Login PIN
          card lives here, shown only on demand via the ⓘ icon so the page
          stays clean. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        transparent
        visible={infoSheet !== null}
        animationType="fade"
        onRequestClose={() => setInfoSheet(null)}
      >
        <Pressable
          style={styles.otpBackdrop}
          onPress={() => setInfoSheet(null)}
        >
          <Pressable style={styles.otpCard} onPress={() => {}}>
            <View style={styles.gateHeaderRow}>
              <Ionicons
                name="information-circle"
                size={16}
                color={colors.brandPrimary}
              />
              <Text style={styles.gateTitle}>Login PIN</Text>
            </View>
            <Text style={styles.cardHint}>
              Change your 4-digit login PIN, or tap Regenerate to get a fresh
              random code. Leave blank to keep your current PIN.
            </Text>
            <Pressable
              testID="profile-info-ok"
              onPress={() => setInfoSheet(null)}
              style={({ pressed }) => [
                styles.primaryBtn,
                { marginTop: spacing.sm },
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.primaryBtnText}>OK</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  langRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm },
  langLabel: { flex: 1, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  langValue: { fontSize: 14, fontWeight: "700", color: colors.brand },
  bioRow: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  headerLogout: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.onSurface,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  cardHint: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: spacing.sm,
    lineHeight: 17,
    fontWeight: "400",
  },
  // Grouped-settings label above each block (Account / Security / …).
  sectionLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    marginLeft: 4,
    textTransform: "uppercase",
  },
  saveBar: { ...footerBar, },
  // Edit Business Profile — nested white logo card (matches the Business
  // Settings logo card) plus Change / Camera / Remove pills.
  bizLogoCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    alignItems: "center",
  },
  bizLogoWrap: {
    width: 128,
    height: 128,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  bizLogoImg: { width: "100%", height: "100%", resizeMode: "contain" },
  bizLogoPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  bizLogoPlaceholderText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
  bizLogoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  bizLogoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.pill,
  },
  bizLogoBtnText: {
    fontSize: 12,
    fontWeight: "800",
  },
  bizLogoHint: {
    marginTop: spacing.md,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    textAlign: "center",
    paddingHorizontal: spacing.sm,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: colors.brandPrimary,
  },
  avatarText: {
    fontSize: 19,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  identityName: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
    marginBottom: 4,
  },
  rolePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
  },
  rolePillText: {
    fontSize: 10.5,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  identityMeta: {
    marginTop: 4,
    fontSize: 11.5,
    color: colors.muted,
    fontWeight: "600",
  },
  pinHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  titleWithInfo: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // Eye toggle inside the PIN inputs — same 44×44 target in both fields.
  eyeBtn: {
    width: 44,
    height: 44,
    marginRight: -8,
    alignItems: "center",
    justifyContent: "center",
  },
  regenBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.surface,
  },
  regenBtnText: {
    color: colors.brandPrimary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  toggleLink: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 2,
  },
  gateCard: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  gateHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 4,
  },
  gateTitle: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  purgeCard: {
    marginTop: spacing.xl,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.errorBg,
    backgroundColor: "#FEF2F2",
  },
  // Trusted device manager (Super Admin only) — sits above the Purge
  // card in the profile scroll. Soft brand-tinted card so it's clearly
  // a security section without competing with the destructive Purge.
  trustedCard: {
    marginBottom: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  // Custom pill switch for the App Lock toggle — matches iOS style but
  // works identically on Android/web via a manual Pressable + knob.
  appLockSwitch: {
    width: 44,
    height: 26,
    borderRadius: 13,
    padding: 2,
    justifyContent: "center",
  },
  appLockSwitchOn: {
    backgroundColor: colors.brandPrimary,
  },
  appLockSwitchOff: {
    backgroundColor: "#CBD5E1",
  },
  appLockKnob: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#FFFFFF",
    shadowColor: "#0F172A",
    shadowOpacity: 0.15,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  appLockKnobOn: {
    alignSelf: "flex-end",
  },
  appLockKnobOff: {
    alignSelf: "flex-start",
  },
  trustedHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  trustedIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#EFF6FF",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  trustedTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.onSurface,
    letterSpacing: 0.2,
  },
  trustedHint: {
    marginTop: 3,
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    lineHeight: 15,
  },
  trustedEmpty: {
    marginTop: spacing.sm,
    fontSize: 12,
    color: colors.muted,
    lineHeight: 16,
  },
  trustedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  trustedRowIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  trustedRowTitle: {
    fontSize: 12.5,
    fontWeight: "800",
    color: colors.onSurface,
  },
  trustedRowSub: {
    marginTop: 2,
    fontSize: 10.5,
    color: colors.muted,
    fontWeight: "600",
  },
  currentBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: "#DBEAFE",
  },
  currentBadgeText: {
    fontSize: 9,
    fontWeight: "900",
    color: colors.brandPrimary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  revokeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  revokeBtnText: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.error,
    letterSpacing: 0.3,
  },
  purgeTitle: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.error,
    letterSpacing: 0.2,
  },
  purgeHint: {
    marginTop: 6,
    marginBottom: spacing.sm,
    fontSize: 12,
    color: colors.onSurface,
    fontWeight: "600",
    lineHeight: 17,
  },
  purgeBtn: {
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  purgeBtnText: {
    color: colors.error,
    fontSize: 13,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  // PIN suggestion dialog
  otpBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  otpCard: {
    width: "100%",
    maxWidth: 360,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
  },
  pinBigWrap: {
    marginTop: 12,
    marginBottom: 4,
    paddingVertical: 14,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    alignItems: "center",
  },
  pinBig: {
    fontSize: 34,
    fontWeight: "900",
    letterSpacing: 14,
    color: colors.brandPrimary,
  },
  pinDialogBtnRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  ghostBtn: {
    flex: 1,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
  },
  ghostBtnText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 13,
  },
  primaryBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
});
