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
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
import { withAppLockSuppressed } from "../src/AppLock";
import { pickAndCompressLogo } from "../src/logoPicker";

export default function BusinessSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [logo, setLogo] = useState<string | undefined>();
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankHolder, setBankHolder] = useState("");
  const [bankAcc, setBankAcc] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");
  const [bankBranch, setBankBranch] = useState("");
  const [upiId, setUpiId] = useState("");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      setLogo(s.logo || undefined);
      setAddress(s.address || "");
      setGstin(s.gstin || "");
      setPhone(s.phone || "");
      setEmail(s.email || "");
      setBankName(s.bankName || "");
      setBankHolder(s.bankAccountHolder || "");
      setBankAcc(s.bankAccountNumber || "");
      setBankIfsc(s.bankIfsc || "");
      setBankBranch(s.bankBranch || "");
      setUpiId(s.upiId || "");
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
        address: address.trim(),
        gstin: gstin.trim().toUpperCase(),
        phone: phone.trim(),
        email: email.trim(),
        bankName: bankName.trim(),
        bankAccountHolder: bankHolder.trim(),
        bankAccountNumber: bankAcc.trim(),
        bankIfsc: bankIfsc.trim().toUpperCase(),
        bankBranch: bankBranch.trim(),
        upiId: upiId.trim(),
      }, scope);
      toast.success("Business settings saved");
      router.back();
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setSaving(false);
    }
  };

  const pickLogo = async (fromCamera = false) => {
    setBusy(true);
    try {
      // Wrap the native picker in the App Lock trusted-transition
      // guard so the app doesn't slam the PIN keypad in the user's
      // face when they return from the OS gallery/camera. Without
      // this, backgrounding for the picker triggers the usual
      // re-lock and the save flow gets interrupted (the user then
      // sees the PIN prompt and thinks the logo save "kicked them
      // out to Login").
      const b64 = await withAppLockSuppressed(() =>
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
          `Logo too large (${kb} KB). Please pick a smaller image.`,
          "error",
        );
        return;
      }
      setLogo(b64);
    } catch (e: any) {
      toast.show(e?.message || "Failed to pick logo", "error");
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
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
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
                  busy && { opacity: 0.6 },
                ]}
              >
                <Ionicons
                  name="images-outline"
                  size={16}
                  color={colors.brandPrimary}
                />
                <Text style={[styles.logoBtnText, { color: colors.brandPrimary }]}>
                  {busy ? "Working…" : logo ? "Change" : "Upload"}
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
                    busy && { opacity: 0.6 },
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

          <Text style={styles.sectionHead}>
            GST DETAILS (used on Quotes & Invoices)
          </Text>
          <Field
            testID="business-address"
            label="Address"
            placeholder="Full postal address"
            value={address}
            onChangeText={setAddress}
            multiline
          />
          <Field
            testID="business-gstin"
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
          <Field
            testID="business-phone"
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
            label="Bank Name"
            placeholder="Enter Bank Name"
            value={bankName}
            onChangeText={setBankName}
          />
          <Field
            testID="business-bank-holder"
            label="Account Holder Name"
            placeholder="Enter Account Holder Name"
            value={bankHolder}
            onChangeText={setBankHolder}
          />
          <Field
            testID="business-bank-acc"
            label="A/C Number"
            placeholder="Enter A/C Number"
            value={bankAcc}
            onChangeText={(t) => setBankAcc(t.replace(/[^\d]/g, "").slice(0, 20))}
            keyboardType="number-pad"
            mono
          />
          <Field
            testID="business-bank-ifsc"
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
            label="Branch (optional)"
            placeholder="Enter Branch"
            value={bankBranch}
            onChangeText={setBankBranch}
          />

          <Text style={styles.sectionHead}>
            UPI PAYMENTS (used by Pay Now)
          </Text>
          <Field
            testID="business-upi-id"
            label="UPI ID"
            placeholder="Enter UPI ID"
            value={upiId}
            onChangeText={(t) => setUpiId(t.replace(/\s+/g, ""))}
            autoCapitalize="none"
            autoCorrect={false}
            mono
          />

          <Button
            testID="business-save"
            label={saving ? "Saving…" : "Save Changes"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </ScrollView>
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
});
