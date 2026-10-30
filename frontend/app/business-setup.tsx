import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import { Field } from "../src/ui";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import { useLoadingPopup } from "../src/globalLoading";
import { apiPatchBusinessSettings } from "../src/api";
import { getMyAdminScope, updateUser } from "../src/store";
import { withNativePickerSuspension } from "../src/AppLock";
import { pickAndCompressLogo } from "../src/logoPicker";

const LM_NAVY = "#1A365D";
const LM_AMBER = "#F59E0B";
type BizType = "vehicle_owner" | "material_supplier" | "both";
const BIZ_TYPES: { key: BizType; label: string; icon: string }[] = [
  { key: "vehicle_owner", label: "Vehicle Owner", icon: "🚛" },
  { key: "material_supplier", label: "Material Supplier", icon: "🏗️" },
  { key: "both", label: "Vehicle Owner + Material Supplier", icon: "🚚" },
];
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/**
 * First-time Business Setup — shown once to a newly self-registered
 * Admin (user.needsBusinessSetup). Save & Continue stores the business
 * profile, clears the flag on the server and opens the Dashboard.
 * Route: /business-setup
 */
export default function BusinessSetupScreen() {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user, refresh } = useAuth();

  const [bizName, setBizName] = useState(user?.businessName || "");
  const [bizType, setBizType] = useState<BizType | "">((user?.businessType as BizType) || "");
  const [owner, setOwner] = useState(user?.name || "");
  const [phone, setPhone] = useState((user?.phone || "").replace(/\D/g, "").slice(-10));
  const [email, setEmail] = useState(user?.gmail || "");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [logo, setLogo] = useState<string | undefined>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");

  // Already done (e.g. another device) → straight to the Dashboard.
  useEffect(() => {
    if (user && !user.needsBusinessSetup) router.replace("/(tabs)");
  }, [user, router]);

  const pickLogo = async () => {
    try {
      const b64 = await withNativePickerSuspension(() => pickAndCompressLogo(false));
      if (!b64) return;
      if (b64.length / 1024 > 800) {
        toast.show("Logo too large. Please pick a smaller image.", "error");
        return;
      }
      setLogo(b64);
    } catch (e: any) {
      toast.show(e?.message || "Failed to pick logo", "error");
    }
  };

  const onSave = async () => {
    if (!user) return;
    const errs: Record<string, string> = {};
    if (!bizName.trim()) errs.bizName = "Enter your business name";
    if (!bizType) errs.bizType = "Select your business type";
    if (!owner.trim()) errs.owner = "Enter the owner name";
    if (!/^\d{10}$/.test(phone)) errs.phone = "Enter a 10-digit mobile number";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = "Enter a valid email ID";
    if (!address.trim()) errs.address = "Enter the business address";
    if (gstin.trim() && !GSTIN_RE.test(gstin.trim().toUpperCase())) errs.gstin = "Enter a valid 15-character GSTIN";
    setErrors(errs);
    if (Object.keys(errs).length) {
      toast.show(Object.values(errs)[0], "error");
      return;
    }
    setSaving(true);
    try {
      const scope = await getMyAdminScope();
      await apiPatchBusinessSettings(
        {
          businessName: bizName.trim(),
          address: address.trim(),
          gstin: gstin.trim().toUpperCase(),
          gstRegistered: !!gstin.trim(),
          phone,
          email: email.trim(),
          ...(logo ? { logo, pdfBrandMode: "both" as const } : {}),
        },
        scope,
      );
      await updateUser(user.id, {
        name: owner.trim(),
        businessName: bizName.trim(),
        businessType: bizType,
        needsBusinessSetup: false,
      } as any);
      await refresh();
      toast.success("Business details saved");
      router.replace("/(tabs)");
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save. Check your internet and try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const clear = (k: string) => setErrors((e) => ({ ...e, [k]: "" }));

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <KeyboardAwareScrollView
        bottomOffset={16}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: spacing.md, paddingBottom: insets.bottom + 120 }}
      >
        <View style={s.wrap}>
          <Text style={s.wordmark} maxFontSizeMultiplier={1.2}>
            <Text style={{ color: LM_NAVY }}>Load</Text>
            <Text style={{ color: LM_AMBER }}>Master</Text>
          </Text>
          <Text style={s.title} testID="bs-title">Set up your business</Text>
          <Text style={s.sub}>These details appear on your invoices and statements. You can edit them later in Profile.</Text>

          <View style={s.card}>
            <View style={s.logoRow}>
              <Pressable testID="bs-logo" onPress={pickLogo} style={s.logoBox}>
                {logo ? (
                  <Image source={{ uri: logo }} style={s.logoImg} resizeMode="contain" />
                ) : (
                  <Ionicons name="image-outline" size={26} color={colors.muted} />
                )}
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>Business Logo (Optional)</Text>
                <Pressable onPress={pickLogo} hitSlop={8} style={{ minHeight: 32, justifyContent: "center" }}>
                  <Text style={s.link}>{logo ? "Change logo" : "Upload logo"}</Text>
                </Pressable>
              </View>
            </View>

            <Field testID="bs-name" label="Business Name *" value={bizName} onChangeText={(t) => { setBizName(t); clear("bizName"); }} placeholder="Enter business name" autoCapitalize="words" error={errors.bizName} />

            <Text style={s.label}>Business Type *</Text>
            {BIZ_TYPES.map((b) => {
              const on = bizType === b.key;
              return (
                <Pressable key={b.key} testID={`bs-type-${b.key}`} onPress={() => { setBizType(b.key); clear("bizType"); }} style={[s.typeRow, on && s.typeOn]}>
                  <Text style={{ fontSize: 18 }}>{b.icon}</Text>
                  <Text style={s.typeText}>{b.label}</Text>
                  <Ionicons name={on ? "radio-button-on" : "radio-button-off"} size={20} color={on ? colors.brandPrimary : colors.muted} />
                </Pressable>
              );
            })}
            {errors.bizType ? <Text style={s.err}>{errors.bizType}</Text> : null}

            <Field testID="bs-owner" label="Owner Name *" value={owner} onChangeText={(t) => { setOwner(t); clear("owner"); }} placeholder="Enter owner name" autoCapitalize="words" error={errors.owner} />
            <Field testID="bs-phone" label="Mobile Number *" value={phone} onChangeText={(t) => { setPhone(t.replace(/\D/g, "").slice(0, 10)); clear("phone"); }} placeholder="10-digit mobile number" keyboardType="number-pad" maxLength={10} error={errors.phone} />
            <Field testID="bs-email" label="Email ID *" value={email} onChangeText={(t) => { setEmail(t); clear("email"); }} placeholder="name@gmail.com" keyboardType="email-address" autoCapitalize="none" error={errors.email} />
            <Field testID="bs-address" label="Address *" value={address} onChangeText={(t) => { setAddress(t); clear("address"); }} placeholder="Door no, street, city, PIN code" multiline error={errors.address} />
            <Field testID="bs-gstin" label="GSTIN (Optional)" value={gstin} onChangeText={(t) => { setGstin(t.toUpperCase().slice(0, 15)); clear("gstin"); }} placeholder="15-character GSTIN" autoCapitalize="characters" maxLength={15} error={errors.gstin} />
          </View>
        </View>
      </KeyboardAwareScrollView>

      <View style={[s.bar, { paddingBottom: insets.bottom + spacing.md }]}>
        <View style={s.wrap}>
          <Pressable testID="bs-save" onPress={onSave} disabled={saving} style={({ pressed }) => [s.btn, (pressed || saving) && { opacity: 0.85 }]}>
            <Text style={s.btnText}>Save & Continue</Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  wrap: { width: "100%", maxWidth: 640, alignSelf: "center" },
  wordmark: { fontSize: 26, fontWeight: "900", textAlign: "center", marginTop: spacing.md },
  title: { fontSize: 22, fontWeight: "900", color: colors.onSurface, textAlign: "center", marginTop: spacing.md },
  sub: { fontSize: 13.5, color: colors.onSurfaceSecondary, textAlign: "center", marginTop: 4, lineHeight: 19 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, marginTop: spacing.lg, gap: spacing.xs },
  logoRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.sm },
  logoBox: { width: 72, height: 72, borderRadius: radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: colors.surfaceSecondary },
  logoImg: { width: "100%", height: "100%" },
  label: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginTop: spacing.sm, marginBottom: 6 },
  link: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  typeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, borderWidth: 1.5, borderColor: colors.border, borderRadius: radius.md, padding: spacing.sm, minHeight: 48, marginBottom: spacing.sm },
  typeOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  typeText: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  err: { color: colors.error, fontSize: 12, fontWeight: "600" },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: spacing.md, paddingTop: spacing.md },
  btn: { minHeight: 54, borderRadius: radius.md, backgroundColor: LM_NAVY, flexDirection: "row", gap: spacing.sm, alignItems: "center", justifyContent: "center" },
  btnText: { color: "#FFFFFF", fontWeight: "900", fontSize: 16 },
});
