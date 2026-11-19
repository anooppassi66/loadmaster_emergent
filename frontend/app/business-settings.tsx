import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useState } from "react";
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
  // Saved A/C number is masked (••••1234) until the eye is tapped.
  const [showAcc, setShowAcc] = useState(true);
  // Snapshot of the loaded values → Save is enabled only after an edit.
  const [initial, setInitial] = useState<string | null>(null);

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
      setShowAcc(!s.bankAccountNumber);
      setInitial(
        JSON.stringify([
          s.logo || "", s.signature || "", s.address || "", s.gstin || "", s.gstRegistered !== false,
          s.phone || "", s.email || "", s.bankName || "", s.bankAccountHolder || "", s.bankAccountNumber || "",
          s.bankIfsc || "", s.bankBranch || "", String((s as any).ewbIntraThreshold || 50000),
        ]),
      );
    } catch (e: any) {
      toast.show(e?.message || "Failed to load settings", "error");
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const dirty =
    initial !== null &&
    JSON.stringify([
      logo || "", signature || "", address, gstin, gstRegistered, phone, email, bankName, bankHolder, bankAcc,
      bankIfsc, bankBranch, ewbIntra,
    ]) !== initial;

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
      <ScreenHeader title="Business Settings" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <SectionCard title="BRANDING" note="Printed on PDFs">
            <View style={styles.tileRow}>
              <BrandTile
                title="Logo"
                uri={logo}
                icon="image-outline"
                busy={busy}
                onPick={() => pickLogo(false)}
                onCamera={() => pickLogo(true)}
                onRemove={() => setLogo(undefined)}
                ids={{ pick: "business-pick-gallery", camera: "business-pick-camera", remove: "business-remove-logo" }}
              />
              <BrandTile
                title="Signature / Stamp"
                uri={signature}
                icon="create-outline"
                busy={busy}
                onPick={() => pickLogo(false, "signature")}
                onCamera={() => pickLogo(true, "signature")}
                onRemove={() => setSignature(undefined)}
                ids={{
                  card: "business-signature-card",
                  img: "business-signature-img",
                  pick: "business-signature-gallery",
                  camera: "business-signature-camera",
                  remove: "business-signature-remove",
                }}
              />
            </View>
            <Text style={styles.hint} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
              Square logo 256×256+ · signature on white paper
            </Text>
          </SectionCard>

          <SectionCard title="BUSINESS CONTACT" note="Shown on quotes & invoices">
            <Field
              testID="business-phone"
              icon="call-outline"
              label="Phone"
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
            <Field
              testID="business-address"
              icon="home-outline"
              label="Address"
              placeholder="Full postal address"
              value={address}
              onChangeText={setAddress}
              multiline
            />
          </SectionCard>

          <SectionCard title="GST & TAX" note="Used on invoices">
            <Text style={styles.gstRegLabel}>GST Registered?</Text>
            <View style={styles.segWrap}>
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
                    style={[styles.segBtn, on && styles.segBtnOn]}
                  >
                    <Text style={[styles.segText, on && styles.segTextOn]}>{o.label}</Text>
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
              <>
                <Field
                  testID="business-gstin"
                  icon="document-text-outline"
                  label="GSTIN"
                  placeholder="Enter GSTIN"
                  value={gstin}
                  onChangeText={(t) => setGstin(t.replace(/\s+/g, "").toUpperCase().slice(0, 15))}
                  autoCapitalize="characters"
                  maxLength={15}
                  mono
                />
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
                <Text style={styles.gstRegHint}>Other state ₹50,000 fixed · within state per state rule</Text>
              </>
            ) : null}
          </SectionCard>

          <SectionCard title="BANK DETAILS" note="Printed on invoices">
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
              value={showAcc ? bankAcc : `•••• ${bankAcc.slice(-4)}`}
              editable={showAcc}
              onChangeText={(t) => setBankAcc(t.replace(/[^\d]/g, "").slice(0, 20))}
              keyboardType="number-pad"
              mono
              right={
                bankAcc ? (
                  <Pressable
                    testID="business-bank-acc-eye"
                    onPress={() => setShowAcc((v) => !v)}
                    hitSlop={8}
                    style={styles.eyeBtn}
                    accessibilityLabel={showAcc ? "Hide account number" : "Show account number"}
                  >
                    <Ionicons name={showAcc ? "eye-off-outline" : "eye-outline"} size={20} color={colors.muted} />
                  </Pressable>
                ) : undefined
              }
            />
            <Field
              testID="business-bank-ifsc"
              icon="keypad-outline"
              label="IFSC Code"
              placeholder="Enter IFSC Code"
              value={bankIfsc}
              onChangeText={(t) => setBankIfsc(t.replace(/\s+/g, "").toUpperCase().slice(0, 11))}
              autoCapitalize="characters"
              maxLength={11}
              mono
            />
            <Field
              testID="business-bank-branch"
              icon="git-branch-outline"
              label="Branch (Optional)"
              placeholder="Enter Branch"
              value={bankBranch}
              onChangeText={setBankBranch}
            />
          </SectionCard>
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.lg) + spacing.sm }]}>
          <Button
            testID="business-save"
            label={"Save Changes"}
            onPress={onSave}
            disabled={saving || !dirty}
            fullWidth
            singleLine
          />
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

function SectionCard({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeadRow}>
        <Text style={styles.sectionHead}>{title}</Text>
        {note ? <Text style={styles.sectionNote}>{note}</Text> : null}
      </View>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

function BrandTile({
  title,
  uri,
  icon,
  busy,
  onPick,
  onCamera,
  onRemove,
  ids,
}: {
  title: string;
  uri?: string;
  icon: string;
  busy: boolean;
  onPick: () => void;
  onCamera: () => void;
  onRemove: () => void;
  ids: { card?: string; img?: string; pick: string; camera: string; remove: string };
}) {
  return (
    <View style={styles.tile} testID={ids.card}>
      <Text style={styles.tileTitle} numberOfLines={1}>{title}</Text>
      <Pressable onPress={onPick} disabled={busy} style={styles.tileImgWrap} accessibilityLabel={`Upload ${title}`}>
        {uri ? (
          <Image source={{ uri }} style={styles.logoImg} testID={ids.img} />
        ) : (
          <View style={styles.logoPlaceholder}>
            <Ionicons name={icon as any} size={26} color={colors.muted} />
            <Text style={styles.placeholderText}>Tap to upload</Text>
          </View>
        )}
      </Pressable>
      <View style={styles.tileActions}>
        <Pressable testID={ids.pick} onPress={onPick} disabled={busy} hitSlop={6} style={styles.linkBtn}>
          <Text style={styles.linkText}>{uri ? "Change" : "Upload"}</Text>
        </Pressable>
        {Platform.OS !== "web" ? (
          <Pressable testID={ids.camera} onPress={onCamera} disabled={busy} hitSlop={6} style={styles.linkBtn}>
            <Ionicons name="camera-outline" size={18} color={colors.brandPrimary} />
          </Pressable>
        ) : null}
        {uri ? (
          <Pressable testID={ids.remove} onPress={onRemove} hitSlop={6} style={styles.linkBtn}>
            <Text style={[styles.linkText, { color: colors.muted }]}>Remove</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: spacing.lg },
  sectionHeadRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
    paddingHorizontal: 2,
  },
  sectionHead: { color: colors.onSurfaceSecondary, fontWeight: "800", fontSize: 11.5, letterSpacing: 0.8 },
  sectionNote: { color: colors.muted, fontWeight: "600", fontSize: 11.5 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  tileRow: { flexDirection: "row", gap: spacing.md },
  tile: { flex: 1, minWidth: 0, alignItems: "center" },
  tileTitle: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginBottom: spacing.sm },
  tileImgWrap: {
    width: "100%",
    height: 100,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
    overflow: "hidden",
  },
  tileActions: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.xs, marginTop: 4 },
  linkBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: spacing.sm, alignItems: "center", justifyContent: "center" },
  linkText: { fontSize: 13, fontWeight: "800", color: colors.brandPrimary },
  logoImg: { width: "100%", height: "100%", resizeMode: "contain" },
  logoPlaceholder: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6 },
  placeholderText: { fontSize: 11, color: colors.muted, fontWeight: "700" },
  hint: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  gstRegLabel: { fontSize: 13, fontWeight: "800", color: colors.onSurface, marginBottom: 6 },
  segWrap: {
    flexDirection: "row",
    padding: 3,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceTertiary,
  },
  segBtn: { flex: 1, minHeight: 44, borderRadius: radius.md - 2, alignItems: "center", justifyContent: "center" },
  segBtnOn: {
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segText: { fontSize: 14, fontWeight: "700", color: colors.muted },
  segTextOn: { color: colors.brandPrimary, fontWeight: "800" },
  gstRegHint: { fontSize: 12, color: colors.muted, marginTop: 6, marginBottom: spacing.md },
  eyeBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
});
