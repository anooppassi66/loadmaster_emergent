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
import { PDF_MODE_OPTIONS, PdfDisplaySettings } from "../src/PdfDisplaySettings";
import type { PdfBrandMode } from "../src/pdfBrand";
import { SettingsSection } from "../src/SettingsSection";
import Constants from "expo-constants";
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
  // Compact layout: Basic Details edit in the header, one settings
  // section expanded at a time, PIN fields only after "Change PIN".
  const [editBasic, setEditBasic] = useState(false);
  const [open, setOpen] = useState<"security" | "business" | "pdf" | "devices" | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [pdfMode, setPdfMode] = useState<PdfBrandMode>("name");
  const toggle = (k: "security" | "business" | "pdf" | "devices") =>
    setOpen((cur) => (cur === k ? null : k));
  const appVersion = Constants.expoConfig?.version;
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
        const pm = (s as any).pdfBrandMode;
        setPdfMode(pm === "logo" || pm === "both" ? pm : "name");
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
    if (Object.keys(errs).length) {
      // Re-open whichever collapsed section holds the error.
      if (errs.name || errs.phone || errs.gmail || (errs.currentPin && phoneChanged)) setEditBasic(true);
      if (errs.newPin || errs.confirmPin || (errs.currentPin && !phoneChanged)) {
        setOpen("security");
        setPinOpen(true);
      }
      if (errs.businessName) setOpen("business");
      return;
    }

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
      const isOwner = me.role === "admin" || me.role === "super_admin";
      if (
        isOwner &&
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
      toast.success("Profile updated");
      setEditBasic(false);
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

  const cancelBasic = () => {
    setName(originalName);
    setPhone(originalPhone);
    setGmail(originalGmail);
    setCurrentPin("");
    setErrors((e) => ({ ...e, name: undefined, phone: undefined, gmail: undefined, currentPin: undefined }));
    setEditBasic(false);
  };
  const cancelPin = () => {
    setNewPin("");
    setConfirmPin("");
    setCurrentPin("");
    setErrors((e) => ({ ...e, newPin: undefined, confirmPin: undefined, currentPin: undefined }));
    setPinOpen(false);
  };
  const isBrandOwner = me?.role === "admin" || me?.role === "super_admin";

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

  // Current-PIN gate — only rendered next to the phone or PIN field the
  // user is changing.
  const gateCard = (
    <View style={styles.gateCard} testID="profile-gate">
      <View style={styles.gateHeaderRow}>
        <Ionicons name="lock-closed" size={14} color={colors.brandPrimary} />
        <Text style={styles.gateTitle}>Confirm with current PIN</Text>
      </View>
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
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title="My Profile" />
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
          {/* Profile header — identity + contact, with one Edit that
              expands the Basic Details fields in place. */}
          <View style={styles.card} testID="profile-identity-card">
            <View style={styles.identityRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  {(me.name || "?").charAt(0).toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.identityName} numberOfLines={1}>{me.name}</Text>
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
                {me.businessName ? (
                  <Text style={styles.identityBiz} numberOfLines={1}>
                    {originalBusinessName || me.businessName}
                  </Text>
                ) : null}
              </View>
              <Pressable
                testID="profile-edit-basic"
                accessibilityRole="button"
                accessibilityLabel="Edit Basic Details"
                onPress={() => (editBasic ? cancelBasic() : setEditBasic(true))}
                style={({ pressed }) => [styles.editBtn, editBasic && styles.editBtnOn, pressed && { opacity: 0.8 }]}
              >
                <Ionicons name={editBasic ? "close" : "create-outline"} size={18} color={colors.brandPrimary} />
              </Pressable>
            </View>

            {editBasic ? (
              <View style={styles.editBody} testID="profile-basic-form">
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
                  label={me.role === "super_admin" ? "Gmail (for new-admin alerts)" : "Gmail"}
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
                {phoneChanged ? gateCard : null}
              </View>
            ) : (
              <View style={styles.contactList}>
                <View style={styles.contactRow}>
                  <Ionicons name="call-outline" size={15} color={colors.muted} />
                  <Text style={styles.contactText} testID="profile-phone-view">{me.phone || "—"}</Text>
                </View>
                <View style={styles.contactRow}>
                  <Ionicons name="mail-outline" size={15} color={colors.muted} />
                  {me.gmail ? (
                    <Text style={styles.contactText} numberOfLines={1}>{me.gmail}</Text>
                  ) : (
                    <Text style={[styles.contactText, { color: colors.muted }]}>No Gmail added</Text>
                  )}
                </View>
              </View>
            )}
          </View>

          {/* Plan — Plan, Validity, Days Left; the rest expands. */}
          {me.role === "admin" ? (
            <SubscriptionDetailsCard user={me}>
              <UpgradeBusinessCard bare />
            </SubscriptionDetailsCard>
          ) : null}

          <Text style={styles.sectionLabel} testID="profile-section-settings">SETTINGS</Text>
          <View style={styles.groupCard}>
            <SettingsSection
              first
              testID="profile-sec-security"
              icon="lock-closed-outline"
              title="Security"
              summary={[
                "App Lock",
                " · ",
                appLockEnabled ? "On" : "Off",
                ...(appLockEnabled && bioOn && bioLabel ? [" · ", bioLabel] : []),
              ]}
              open={open === "security"}
              onToggle={() => toggle("security")}
            >
              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>App Lock (PIN)</Text>
                  <Text style={styles.switchHint}>Asks PIN when app opens</Text>
                </View>
                <Pressable
                  testID="profile-applock-toggle"
                  onPress={onToggleAppLock}
                  disabled={appLockBusy}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: appLockEnabled }}
                  hitSlop={10}
                  style={({ pressed }) => [
                    styles.appLockSwitch,
                    appLockEnabled ? styles.appLockSwitchOn : styles.appLockSwitchOff,
                    appLockBusy && { opacity: 0.5 },
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <View style={[styles.appLockKnob, appLockEnabled ? styles.appLockKnobOn : styles.appLockKnobOff]} />
                </Pressable>
              </View>
              {appLockEnabled && bioLabel ? (
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.switchTitle}>Unlock with {bioLabel}</Text>
                    <Text style={styles.switchHint}>PIN still works</Text>
                  </View>
                  <Pressable
                    testID="profile-biometric-toggle"
                    onPress={onToggleBiometric}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: bioOn }}
                    hitSlop={10}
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

              {pinOpen ? (
                <View style={styles.pinBox} testID="profile-pin-form">
                  <View style={styles.pinHeaderRow}>
                    <Text style={styles.switchTitle}>Change Login PIN</Text>
                    <Pressable
                      testID="profile-regenerate-pin"
                      onPress={regeneratePin}
                      style={({ pressed }) => [styles.regenBtn, pressed && { opacity: 0.85 }]}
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
                  {pinChanged && !phoneChanged ? gateCard : null}
                  <Pressable
                    testID="profile-pin-cancel"
                    onPress={cancelPin}
                    style={({ pressed }) => [styles.linkBtn, pressed && { opacity: 0.8 }]}
                  >
                    <Text style={styles.linkBtnText}>Cancel</Text>
                  </Pressable>
                </View>
              ) : (
                <Pressable
                  testID="profile-change-pin"
                  onPress={() => setPinOpen(true)}
                  style={({ pressed }) => [styles.outlineBtn, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="key-outline" size={16} color={colors.brandPrimary} />
                  <Text style={styles.outlineBtnText}>Change PIN</Text>
                </Pressable>
              )}
            </SettingsSection>

            {isBrandOwner ? (
              <SettingsSection
                testID="profile-sec-business"
                icon="business-outline"
                leading={
                  originalLogo ? (
                    <Image source={{ uri: originalLogo }} style={styles.rowLogo} />
                  ) : undefined
                }
                title="Business Profile"
                summary={originalTagline || originalBusinessName || "Logo, Name, Tagline"}
                open={open === "business"}
                onToggle={() => toggle("business")}
              >
                <Text style={styles.cardHint}>Shown on Login, Home and PDFs</Text>
                <View style={styles.bizLogoCard} testID="profile-business-profile">
                  <View style={styles.bizLogoWrap}>
                    {logo ? (
                      <Image source={{ uri: logo }} style={styles.bizLogoImg} />
                    ) : (
                      <View style={styles.bizLogoPlaceholder}>
                        <Ionicons name="image-outline" size={24} color={colors.muted} />
                      </View>
                    )}
                  </View>
                  <View style={{ flex: 1, gap: 8 }}>
                    <View style={styles.bizLogoActions}>
                      <Pressable
                        testID="profile-logo-change"
                        onPress={() => pickLogo(false)}
                        disabled={logoBusy}
                        style={({ pressed }) => [styles.bizLogoBtn, { backgroundColor: colors.brandTertiary }, pressed && { opacity: 0.85 }]}
                      >
                        <Ionicons name="images-outline" size={16} color={colors.brandPrimary} />
                        <Text style={[styles.bizLogoBtnText, { color: colors.brandPrimary }]}>{logo ? "Change" : "Upload"}</Text>
                      </Pressable>
                      {Platform.OS !== "web" ? (
                        <Pressable
                          testID="profile-logo-camera"
                          onPress={() => pickLogo(true)}
                          disabled={logoBusy}
                          accessibilityLabel="Camera"
                          style={({ pressed }) => [styles.bizLogoBtn, { backgroundColor: colors.brandTertiary }, pressed && { opacity: 0.85 }]}
                        >
                          <Ionicons name="camera-outline" size={16} color={colors.brandPrimary} />
                        </Pressable>
                      ) : null}
                      {logo ? (
                        <Pressable
                          testID="profile-logo-remove"
                          onPress={() => setLogo(undefined)}
                          disabled={logoBusy}
                          accessibilityLabel="Remove"
                          style={({ pressed }) => [styles.bizLogoBtn, { backgroundColor: colors.errorBg }, pressed && { opacity: 0.85 }]}
                        >
                          <Ionicons name="trash-outline" size={16} color={colors.error} />
                        </Pressable>
                      ) : null}
                    </View>
                    <Text style={styles.bizLogoHint}>Square PNG, 256×256+</Text>
                  </View>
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
              </SettingsSection>
            ) : null}

            {isBrandOwner ? (
              <SettingsSection
                testID="profile-sec-pdf"
                icon="document-text-outline"
                title="PDF Display"
                summary={PDF_MODE_OPTIONS.find((o) => o.key === pdfMode)?.label}
                open={open === "pdf"}
                onToggle={() => toggle("pdf")}
              >
                <PdfDisplaySettings onModeChange={setPdfMode} />
              </SettingsSection>
            ) : null}

            <SettingsSection
              testID="profile-language"
              icon="language-outline"
              title="Language"
              summary={LANGS.find((l) => l.id === lang)?.label}
              onPress={() => setLangOpen(true)}
            />

            {me.role === "super_admin" ? (
              <SettingsSection
                testID="profile-sec-devices"
                icon="shield-checkmark-outline"
                title="Trusted Devices"
                summary={trustedLoading ? "Loading…" : [String(trustedDevices.length), " ", "devices"]}
                open={open === "devices"}
                onToggle={() => toggle("devices")}
              >
                <View style={styles.pinHeaderRow}>
                  <Text style={styles.switchHint}>Skip email 2FA code on these</Text>
                  <Pressable
                    testID="profile-trusted-refresh"
                    onPress={loadTrustedDevices}
                    disabled={trustedLoading}
                    accessibilityLabel="Refresh"
                    style={styles.eyeBtn}
                  >
                    <Ionicons name="refresh" size={18} color={trustedLoading ? colors.muted : colors.brandPrimary} />
                  </Pressable>
                </View>
                {trustedDevices.length === 0 ? (
                  <Text style={styles.trustedEmpty}>
                    {trustedLoading ? "Loading trusted devices…" : "No trusted devices yet."}
                  </Text>
                ) : (
                  trustedDevices.map((d) => {
                    const isCurrent = d.id === currentDeviceId;
                    const seen = d.lastSeenAt || d.firstSeenAt;
                    return (
                      <View key={d.id} testID={`trusted-device-${d.id}`} style={styles.trustedRow}>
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
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <Text style={styles.trustedRowTitle} numberOfLines={1}>
                              {d.label || "Unknown device"}
                            </Text>
                            {isCurrent ? (
                              <View style={styles.currentBadge}>
                                <Text style={styles.currentBadgeText}>This device</Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={styles.trustedRowSub} numberOfLines={1}>
                            {seen ? `Last used ${formatDateTime(seen)}` : "First seen unknown"}
                          </Text>
                        </View>
                        <Pressable
                          testID={`revoke-device-${d.id}`}
                          onPress={() => onRevokeDevice(d)}
                          disabled={revokingId === d.id}
                          style={({ pressed }) => [styles.revokeBtn, revokingId === d.id && { opacity: 0.5 }, pressed && { opacity: 0.85 }]}
                        >
                          <Ionicons name="trash-outline" size={14} color={colors.error} />
                          <Text style={styles.revokeBtnText}>{revokingId === d.id ? "…" : "Remove"}</Text>
                        </Pressable>
                      </View>
                    );
                  })
                )}
              </SettingsSection>
            ) : null}
          </View>
          <LanguageSheet visible={langOpen} onClose={() => setLangOpen(false)} />

          <Pressable
            testID="profile-logout-btn"
            accessibilityRole="button"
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
            style={({ pressed }) => [styles.logoutRow, pressed && { opacity: 0.8 }]}
          >
            <Ionicons name="log-out-outline" size={20} color={colors.error} />
            <Text style={styles.logoutText}>Sign Out</Text>
          </Pressable>
          {appVersion ? <Text style={styles.versionText}>LoadMaster v{appVersion}</Text> : null}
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
              Note it down or copy it. Already filled in below.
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
    </View>
  );
}

const styles = StyleSheet.create({
  groupCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  editBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  editBtnOn: { borderWidth: 1, borderColor: colors.brandPrimary },
  editBody: {
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  identityBiz: { marginTop: 4, fontSize: 12.5, color: colors.onSurfaceSecondary, fontWeight: "600" },
  contactList: {
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    gap: 6,
  },
  contactRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 24 },
  contactText: { flex: 1, fontSize: 13.5, color: colors.onSurface, fontWeight: "500" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52 },
  switchTitle: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  switchHint: { marginTop: 2, fontSize: 12, color: colors.muted },
  pinBox: {
    marginTop: spacing.sm,
    paddingTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  outlineBtn: {
    marginTop: spacing.sm,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  outlineBtnText: { color: colors.brandPrimary, fontSize: 13.5, fontWeight: "700" },
  linkBtn: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  linkBtnText: { color: colors.muted, fontSize: 13, fontWeight: "700" },
  rowLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    resizeMode: "contain",
    backgroundColor: colors.surface,
  },
  logoutRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 52,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    marginTop: spacing.sm,
  },
  logoutText: { color: colors.error, fontSize: 14.5, fontWeight: "700" },
  versionText: { textAlign: "center", marginTop: spacing.md, fontSize: 11.5, color: colors.muted },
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
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  bizLogoWrap: {
    width: 72,
    height: 72,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
  },
  bizLogoImg: { width: "100%", height: "100%", resizeMode: "contain" },
  bizLogoPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  bizLogoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  bizLogoBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
  },
  bizLogoBtnText: {
    fontSize: 12,
    fontWeight: "800",
  },
  bizLogoHint: {
    fontSize: 11.5,
    color: colors.muted,
    fontWeight: "500",
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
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
  pinHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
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
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    borderWidth: 1.5,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.surface,
  },
  regenBtnText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  gateCard: {
    marginTop: spacing.xs,
    marginBottom: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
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
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.surface,
  },
  revokeBtnText: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.error,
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
