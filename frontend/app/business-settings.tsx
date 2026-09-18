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
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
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

async function pickAndCompress(
  fromCamera = false,
): Promise<string | undefined> {
  const WEB_MAX_KB = 400;
  if (Platform.OS === "web") {
    return await new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*";
      input.onchange = async (e: any) => {
        const file: File | undefined = e.target.files?.[0];
        if (!file) return resolve(undefined);
        // Compress on the web too via a canvas
        const url = URL.createObjectURL(file);
        const img = new (window as any).Image();
        img.onload = () => {
          const size = 256;
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d")!;
          // Fit-contain, letterbox on white
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, size, size);
          const ratio = Math.min(size / img.width, size / img.height);
          const w = img.width * ratio;
          const h = img.height * ratio;
          ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
          let quality = 0.7;
          let dataUri = canvas.toDataURL("image/jpeg", quality);
          // Progressively lower quality until under threshold
          while (
            dataUri.length / 1024 > WEB_MAX_KB &&
            quality > 0.35
          ) {
            quality -= 0.1;
            dataUri = canvas.toDataURL("image/jpeg", quality);
          }
          URL.revokeObjectURL(url);
          resolve(dataUri);
        };
        img.onerror = () => {
          URL.revokeObjectURL(url);
          resolve(undefined);
        };
        img.src = url;
      };
      input.click();
    });
  }
  const perm = fromCamera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return undefined;
  const res = fromCamera
    ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
    : await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.7,
      });
  if (res.canceled) return undefined;
  const asset = res.assets?.[0];
  if (!asset?.uri) return undefined;
  // Resize to 256×256 and compress as JPEG (much smaller than PNG for photos)
  const out = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ resize: { width: 256, height: 256 } }],
    {
      compress: 0.6,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    },
  );
  return out.base64 ? `data:image/jpeg;base64,${out.base64}` : undefined;
}

export default function BusinessSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [businessName, setBusinessName] = useState("");
  const [tagline, setTagline] = useState("");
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
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      setBusinessName(s.businessName || "");
      setTagline(s.tagline || "");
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
      // Preserve the exact strings the admin typed (or blank) — do NOT force
      // a "GSM Suppliers" fallback here, since each Admin must own their
      // branding independently. The parent brand stays only on the shared
      // "PDF generated by GSM Suppliers" footer.
      await apiPatchBusinessSettings({
        businessName: businessName.trim(),
        tagline: tagline.trim(),
        logo,
        address: address.trim(),
        gstin: gstin.trim().toUpperCase(),
        phone: phone.trim(),
        email: email.trim(),
        bankName: bankName.trim(),
        bankAccountHolder: bankHolder.trim(),
        bankAccountNumber: bankAcc.trim(),
        bankIfsc: bankIfsc.trim().toUpperCase(),
        bankBranch: bankBranch.trim(),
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
      const b64 = await withAppLockSuppressed(() => pickAndCompress(fromCamera));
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
        subtitle="Name your business & upload a logo"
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

          <Field
            testID="business-name"
            label="Business Name"
            placeholder="Your Business Name"
            value={businessName}
            onChangeText={setBusinessName}
          />
          <Field
            testID="business-tagline"
            label="Tagline"
            placeholder="e.g. Trusted materials, fair prices"
            value={tagline}
            onChangeText={setTagline}
          />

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
            placeholder="e.g. 36CBWPA2030B1Z6"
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
            placeholder="e.g. HDFC Bank"
            value={bankName}
            onChangeText={setBankName}
          />
          <Field
            testID="business-bank-holder"
            label="Account Holder Name"
            placeholder="e.g. GSM Suppliers"
            value={bankHolder}
            onChangeText={setBankHolder}
          />
          <Field
            testID="business-bank-acc"
            label="A/C Number"
            placeholder="e.g. 50100123456789"
            value={bankAcc}
            onChangeText={(t) => setBankAcc(t.replace(/[^\d]/g, "").slice(0, 20))}
            keyboardType="number-pad"
            mono
          />
          <Field
            testID="business-bank-ifsc"
            label="IFSC Code"
            placeholder="e.g. HDFC0001234"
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
            placeholder="e.g. Kukatpally, Hyderabad"
            value={bankBranch}
            onChangeText={setBankBranch}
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
