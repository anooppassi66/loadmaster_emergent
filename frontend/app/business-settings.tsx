import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { Button, Field } from "../src/ui";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import {
  apiGetBusinessSettings,
  apiPatchBusinessSettings,
} from "../src/api";
import { getMyAdminScope } from "../src/store";
import { withNativePickerSuspension } from "../src/AppLock";
import { pickAndCompressLogo } from "../src/logoPicker";

export default function BusinessSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [logo, setLogo] = useState<string | undefined>();
  const [signature, setSignature] = useState<string | undefined>();
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankHolder, setBankHolder] = useState("");
  const [bankAcc, setBankAcc] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [bankBranch, setBankBranch] = useState("");
  // Intra-state E-Way Bill limit (state rule; inter-state is fixed ₹50,000).
  const [ewbIntra, setEwbIntra] = useState("50000");
  const [gstRegistered, setGstRegistered] = useState(true);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Uploading image...");
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");

  const load = useCallback(async () => {
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      setLogo(s.logo || undefined);
      setSignature(s.signature || undefined);
      setAddress(s.address || "");
      setGstin(s.gstin || "");
      setGstRegistered(s.gstRegistered !== false);
      setPhone(s.phone || "");
      setEmail(s.email || "");
      setBankName(s.bankName || "");
      setBankHolder(s.bankAccountHolder || "");
      setBankAcc(s.bankAccountNumber || "");
      setBankIfsc(s.bankIfsc || "");
      setBankBranch(s.bankBranch || "");
      setEwbIntra(String((s as any).ewbIntraThreshold || 50000));
    } catch (e: any) {
      toast.show(e?.message || "Failed to load settings", "error");
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const onSave = async () => {
    setSaving(true);
    try {
      const scope = await getMyAdminScope();
      // Business name / tagline are edited from the Profile page's "Edit
      // Business Profile" section — this screen only owns the logo card
      // plus GST & bank details.
      await apiPatchBusinessSettings({
        logo: logo ?? "",
        signature: signature ?? "",
        address: address.trim(),
        gstin: gstin.trim().toUpperCase(),
        gstRegistered,
        phone: phone.trim(),
        email: email.trim(),
        bankName: bankName.trim(),
        bankAccountHolder: bankHolder.trim(),
        bankAccountNumber: bankAcc.trim(),
        bankIfsc: bankIfsc.trim().toUpperCase(),
        bankBranch: bankBranch.trim(),
        ewbIntraThreshold: Number(ewbIntra) > 0 ? Number(ewbIntra) : 50000,
      }, scope);
      toast.success("Business settings saved");
      if (router.canGoBack()) router.back();
      else router.replace("/profile");
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  };

  const pickLogo = async (fromCamera = false, target: "logo" | "signature" = "logo") => {
    setBusy(true);
    try {
      // Wrap the native picker in the App Lock trusted-transition
      // guard so the app doesn't slam the PIN keypad in the user's
      // face when they return from the OS gallery/camera. Without
      // this, backgrounding for the picker triggers the usual
      // re-lock and the save flow gets interrupted (the user then
      // sees the PIN prompt and thinks the logo save "kicked them
      // out to Login").
      const b64 = await withNativePickerSuspension(() =>
        pickAndCompressLogo(fromCamera),
      );
      if (!b64) {
        // user cancelled or permission denied — stay silent
        return;
      }
      // Guard against extremely large images that would break the save
      const kb = Math.round(b64.length / 1024);
      if (kb > 800) {
        toast.show(
          `Image too large (${kb} KB). Please pick a smaller image.`,
          "error",
        );
        return;
      }
      if (target === "signature") setSignature(b64);
      else setLogo(b64);
    } catch (e: any) {
      toast.show(e?.message || "Failed to pick image", "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Business Settings"
        subtitle="Logo, GST & bank details"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
          }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Logo preview */}
          <View style={styles.logoCard}>
            <View style={styles.logoWrap}>
              {logo ? (
                <Image source={{ uri: logo }} style={styles.logoImg} />
              ) : (
                <View style={styles.logoPlaceholder}>
                  <Ionicons
                    name="image-outline"
                    size={32}
                    color={colors.muted}
                  />
                  <Text style={styles.placeholderText}>No logo yet</Text>
                </View>
              )}
            </View>
            <View style={styles.logoActions}>
              <Pressable
                testID="business-pick-gallery"
                onPress={() => pickLogo(false)}
                disabled={busy}
                style={({ pressed }) => [
                  styles.logoBtn,
                  { backgroundColor: colors.brandTertiary },
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons
                  name="images-outline"
                  size={16}
                  color={colors.brandPrimary}
                />
                <Text style={[styles.logoBtnText, { color: colors.brandPrimary }]}>
                  {logo ? "Change" : "Upload"}
                </Text>
              </Pressable>
              {Platform.OS !== "web" ? (
                <Pressable
                  testID="business-pick-camera"
                  onPress={() => pickLogo(true)}
                  disabled={busy}
                  style={({ pressed }) => [
                    styles.logoBtn,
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
                    style={[styles.logoBtnText, { color: colors.brandPrimary }]}
                  >
                    Camera
                  </Text>
                </Pressable>
              ) : null}
              {logo ? (
                <Pressable
                  testID="business-remove-logo"
                  onPress={() => setLogo(undefined)}
                  style={[
                    styles.logoBtn,
                    { backgroundColor: colors.errorBg },
                  ]}
                >
                  <Ionicons
                    name="trash-outline"
                    size={16}
                    color={colors.error}
                  />
                  <Text style={[styles.logoBtnText, { color: colors.error }]}>
                    Remove
                  </Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.hint}>
              Recommended: square PNG at least 256×256. Displayed on the login
              screen, home header, and printed PDF statements.
            </Text>
          </View>

          {/* Signature / stamp — printed above "Authorized Signature" on PDFs */}
          <View style={styles.logoCard} testID="business-signature-card">
            <Text style={styles.sigTitle}>Signature / Stamp</Text>
            <View style={styles.sigWrap}>
              {signature ? (
                <Image source={{ uri: signature }} style={styles.logoImg} testID="business-signature-img" />
              ) : (
                <View style={styles.logoPlaceholder}>
                  <Ionicons name="create-outline" size={28} color={colors.muted} />
                  <Text style={styles.placeholderText}>No signature yet</Text>
                </View>
              )}
            </View>
            <View style={styles.logoActions}>
              <Pressable
                testID="business-signature-gallery"
                onPress={() => pickLogo(false, "signature")}
                disabled={busy}
                style={({ pressed }) => [styles.logoBtn, { backgroundColor: colors.brandTertiary }, pressed && { opacity: 0.85 }]}
              >
                <Ionicons name="images-outline" size={16} color={colors.brandPrimary} />
                <Text style={[styles.logoBtnText, { color: colors.brandPrimary }]}>{signature ? "Change" : "Upload"}</Text>
              </Pressable>
              {Platform.OS !== "web" ? (
                <Pressable
                  testID="business-signature-camera"
                  onPress={() => pickLogo(true, "signature")}
                  disabled={busy}
                  style={({ pressed }) => [styles.logoBtn, { backgroundColor: colors.brandTertiary }, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="camera-outline" size={16} color={colors.brandPrimary} />
                  <Text style={[styles.logoBtnText, { color: colors.brandPrimary }]}>Camera</Text>
                </Pressable>
              ) : null}
              {signature ? (
                <Pressable
                  testID="business-signature-remove"
                  onPress={() => setSignature(undefined)}
                  style={[styles.logoBtn, { backgroundColor: colors.errorBg }]}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.error} />
                  <Text style={[styles.logoBtnText, { color: colors.error }]}>Remove</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.hint}>
              Sign on white paper or use your stamp, then take a clear photo. Shown above “Authorized Signature” on Invoice PDFs.
            </Text>
          </View>

          <Text style={styles.sectionHead}>
            GST DETAILS (used on Quotes & Invoices)
          </Text>
          <Field
            testID="business-address"
            icon="home-outline"
            label="Address"
            placeholder="Full postal address"
            value={address}
            onChangeText={setAddress}
            multiline
          />
          <Text style={styles.gstRegLabel}>GST Registered?</Text>
          <View style={styles.gstRegRow}>
            {[
              { v: true, label: "Yes" },
              { v: false, label: "No" },
            ].map((o) => {
              const on = gstRegistered === o.v;
              return (
                <Pressable
                  key={o.label}
                  testID={`business-gst-registered-${o.v ? "yes" : "no"}`}
                  onPress={() => setGstRegistered(o.v)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  style={[styles.gstRegOpt, on && styles.gstRegOptOn]}
                >
                  <Text style={[styles.gstRegText, on && { color: colors.brandPrimary }]}>{o.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.gstRegHint}>
            {gstRegistered
              ? "Invoices are issued as GST Tax Invoices."
              : "Invoices are issued as Bill of Supply (no GST charged)."}
          </Text>
          {gstRegistered ? (
          <Field
            testID="business-gstin"
            icon="document-text-outline"
            label="GSTIN"
            placeholder="Enter GSTIN"
            value={gstin}
            onChangeText={(t) =>
              setGstin(t.replace(/\s+/g, "").toUpperCase().slice(0, 15))
            }
            autoCapitalize="characters"
            maxLength={15}
            mono
          />
          ) : null}
          {gstRegistered ? (
          <Field
            testID="business-ewb-intra"
            icon="car-outline"
            label="E-Way Bill limit – within state (₹)"
            placeholder="50000"
            value={ewbIntra}
            onChangeText={(t) => setEwbIntra(t.replace(/[^\d]/g, "").slice(0, 8))}
            keyboardType="number-pad"
            mono
          />
          ) : null}
          {gstRegistered ? (
            <Text style={styles.gstRegHint}>Other state: fixed ₹50,000. Within state: as per your state rule.</Text>
          ) : null}
          <Field
            testID="business-phone"
            icon="call-outline"
            label="Phone (shown on quotes)"
            placeholder="10-digit mobile number"
            value={phone}
            onChangeText={(t) => setPhone(t.replace(/[^\d]/g, "").slice(0, 15))}
            keyboardType="phone-pad"
            maxLength={15}
            mono
          />
          <Field
            testID="business-email"
            icon="mail-outline"
            label="Email"
            placeholder="business@example.com"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Text style={styles.sectionHead}>
            BANK DETAILS (shown on invoices)
          </Text>
          <Field
            testID="business-bank-name"
            icon="business-outline"
            label="Bank Name"
            placeholder="Enter Bank Name"
            value={bankName}
            onChangeText={setBankName}
          />
          <Field
            testID="business-bank-holder"
            icon="person-outline"
            label="Account Holder Name"
            placeholder="Enter Account Holder Name"
            value={bankHolder}
            onChangeText={setBankHolder}
          />
          <Field
            testID="business-bank-acc"
            icon="card-outline"
            label="A/C Number"
            placeholder="Enter A/C Number"
            value={bankAcc}
            onChangeText={(t) => setBankAcc(t.replace(/[^\d]/g, "").slice(0, 20))}
            keyboardType="number-pad"
            mono
          />
          <Field
            testID="business-bank-ifsc"
            icon="keypad-outline"
            label="IFSC Code"
            placeholder="Enter IFSC Code"
            value={bankIfsc}
            onChangeText={(t) =>
              setBankIfsc(t.replace(/\s+/g, "").toUpperCase().slice(0, 11))
            }
            autoCapitalize="characters"
            maxLength={11}
            mono
          />
          <Field
            testID="business-bank-branch"
            icon="git-branch-outline"
            label="Branch (optional)"
            placeholder="Enter Branch"
            value={bankBranch}
            onChangeText={setBankBranch}
          />

          <Button
            testID="business-save"
            label={"Save Changes"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  logoCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    alignItems: "center",
  },
  logoWrap: {
    width: 128,
    height: 128,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  logoImg: { width: "100%", height: "100%", resizeMode: "contain" },
  sigTitle: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.sm },
  sigWrap: {
    width: 220,
    height: 96,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
    marginBottom: spacing.md,
  },
  logoPlaceholder: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  placeholderText: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
  logoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "center",
  },
  logoBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    borderRadius: radius.pill,
  },
  logoBtnText: {
    fontSize: 12,
    fontWeight: "800",
  },
  hint: {
    marginTop: spacing.md,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    textAlign: "center",
    paddingHorizontal: spacing.sm,
  },
  sectionHead: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  gstRegLabel: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginBottom: 6 },
  gstRegRow: { flexDirection: "row", gap: spacing.sm },
  gstRegOpt: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  gstRegOptOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  gstRegText: { fontSize: 15, fontWeight: "700", color: colors.muted },
  gstRegHint: { fontSize: 12, color: colors.muted, marginTop: 6, marginBottom: spacing.md },
});
