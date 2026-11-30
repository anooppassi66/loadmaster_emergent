import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { footerBar, footerPadBottom } from "../src/footerBar";
import { apiPatchBusinessSettings, apiScanCheque } from "../src/api";
import { deleteBankAccount, getMyAdminScope, listBankAccounts, saveBankAccount } from "../src/store";
import { colors, spacing } from "../src/theme";
import { FormSection } from "../src/FormSection";
import { useToast } from "../src/Toast";
import { Button, Field } from "../src/ui";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SEEDED_KEY } from "./bank-accounts";
import { BillPhotoField } from "../src/BillPhotoField";

/** Add / edit one bank account. Primary = the one printed on invoices. */
export default function BankAccountForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const [f, setF] = useState({ nickname: "", bankName: "", holderName: "", accountNumber: "", ifsc: "", branch: "", accountType: "", upiId: "", chequeNote: "" });
  const fRef = useRef(f);
  fRef.current = f;
  const [chequePhoto, setChequePhoto] = useState("");
  const [primary, setPrimary] = useState(false);
  const [wasPrimary, setWasPrimary] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrs((e) => ({ ...e, [k]: "" }));
    setAuto((a) => (a.has(k) ? new Set([...a].filter((x) => x !== k)) : a));
  };
  // Cheque scan → fills only EMPTY fields; each filled field shows "Auto".
  const [auto, setAuto] = useState<Set<string>>(new Set());
  const [scanBusy, setScanBusy] = useState(false);
  const [scanMsg, setScanMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const onChequePhoto = async (u?: string) => {
    setChequePhoto(u || "");
    setScanMsg(null);
    if (!u) return;
    setScanBusy(true);
    try {
      const r = await apiScanCheque(u);
      const note = [r.chequeNumber && `Cheque No. ${r.chequeNumber}`, r.micr && `MICR ${r.micr}`].filter(Boolean).join(" · ");
      const found: Partial<typeof f> = {
        bankName: r.bankName,
        holderName: r.holderName,
        accountNumber: r.accountNumber,
        ifsc: r.ifsc,
        branch: r.branch,
        accountType: r.accountType,
        chequeNote: note,
      };
      const cur = fRef.current;
      const n = { ...cur };
      const filled: string[] = [];
      (Object.keys(found) as (keyof typeof f)[]).forEach((k) => {
        const v = (found[k] || "").trim();
        if (v && !cur[k].trim()) {
          n[k] = v;
          filled.push(k);
        }
      });
      setF(n);
      setAuto((prev) => new Set([...prev, ...filled]));
      const anyRead = Object.values(found).some((v) => (v || "").trim());
      setScanMsg(
        filled.length
          ? { ok: true, text: `Filled ${filled.length} detail${filled.length === 1 ? "" : "s"} from the cheque${r.ifscVerified ? " · IFSC verified" : ""}. Please check before saving.` }
          : anyRead
            ? { ok: true, text: "Cheque read. Your existing details were kept — clear a field to refill it." }
            : { ok: false, text: "Couldn't read details from this photo. Type them below or try a clearer photo." },
      );
    } catch {
      setScanMsg({ ok: false, text: "Couldn't read the cheque (check internet). Photo is kept — type the details below." });
    } finally {
      setScanBusy(false);
    }
  };
  const autoTag = (k: string) =>
    auto.has(k) ? (
      <View style={styles.autoTag} testID={`bank-auto-${k}`}>
        <Ionicons name="sparkles" size={11} color={colors.brandPrimary} />
        <Text style={styles.autoTagText}>Auto</Text>
      </View>
    ) : undefined;

  useEffect(() => {
    listBankAccounts().then((all) => {
      if (!id) {
        setPrimary(all.length === 0);
        return;
      }
      const b = all.find((x) => x.id === id);
      if (!b) return;
      setF({
        nickname: b.nickname || "",
        bankName: b.bankName,
        holderName: b.holderName || "",
        accountNumber: b.accountNumber,
        ifsc: b.ifsc || "",
        branch: b.branch || "",
        accountType: b.accountType || "",
        upiId: b.upiId || "",
        chequeNote: b.chequeNote || "",
      });
      setChequePhoto(b.chequePhoto || "");
      setPrimary(!!b.isPrimary);
      setWasPrimary(!!b.isPrimary);
    });
  }, [id]);

  const onSave = async () => {
    const e: Record<string, string> = {};
    if (!f.bankName.trim()) e.bankName = "Enter the bank name";
    const acc = f.accountNumber.replace(/\s/g, "");
    if (!/^\d{6,18}$/.test(acc)) e.accountNumber = "Enter a valid account number";
    const ifsc = f.ifsc.trim().toUpperCase();
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) e.ifsc = "IFSC looks wrong (e.g. SBIN0001234)";
    setErrs(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const saved = await saveBankAccount({
        id: id || undefined,
        nickname: f.nickname.trim(),
        bankName: f.bankName.trim(),
        holderName: f.holderName.trim(),
        accountNumber: acc,
        ifsc,
        branch: f.branch.trim(),
        accountType: f.accountType.trim(),
        upiId: f.upiId.trim(),
        chequeNote: f.chequeNote.trim(),
        chequePhoto: chequePhoto || null,
        isPrimary: primary,
      });
      if (primary) {
        // Only one Primary; it is also the account printed on invoices.
        for (const o of await listBankAccounts()) {
          if (o.id !== saved.id && o.isPrimary) await saveBankAccount({ id: o.id, isPrimary: false });
        }
        try {
          await apiPatchBusinessSettings(
            { bankName: saved.bankName, bankAccountHolder: saved.holderName, bankAccountNumber: saved.accountNumber, bankIfsc: saved.ifsc, bankBranch: saved.branch },
            await getMyAdminScope(),
          );
        } catch {
          toast.error("Saved. Invoice bank details will update when you're online.");
        }
      }
      toast.success(id ? "Bank account updated" : "Bank account saved");
      router.back();
    } catch (err: any) {
      toast.error(err?.message || "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const onDelete = () => {
    if (!id) return;
    const go = async () => {
      await deleteBankAccount(id);
      // User has managed accounts → never auto-import the invoice bank again.
      await AsyncStorage.setItem(`${SEEDED_KEY}:${(await getMyAdminScope()) || "me"}`, "1");
      // Deleting the Primary → promote the next account (invoice bank follows).
      if (wasPrimary) {
        const next = (await listBankAccounts())[0];
        if (next) {
          await saveBankAccount({ id: next.id, isPrimary: true });
          apiPatchBusinessSettings(
            { bankName: next.bankName, bankAccountHolder: next.holderName, bankAccountNumber: next.accountNumber, bankIfsc: next.ifsc, bankBranch: next.branch },
            await getMyAdminScope(),
          ).catch(() => {});
        }
      }
      toast.success("Bank account deleted");
      router.back();
    };
    if (Platform.OS === "web") {
      if (window.confirm("Delete this bank account?")) go();
    } else {
      Alert.alert("Delete bank account?", "It will be removed from your saved accounts.", [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: go },
      ]);
    }
  };

  return (
    <View style={styles.root} testID="bank-form">
      <ScreenHeader
        title={id ? "Edit Bank Account" : "Add Bank Account"}
        fallbackHref="/bank-accounts"
        right={
          id ? (
            <Pressable testID="bank-delete" onPress={onDelete} hitSlop={8} style={styles.delBtn} accessibilityLabel="Delete bank account">
              <Ionicons name="trash-outline" size={20} color={colors.error} />
            </Pressable>
          ) : undefined
        }
      />
      <KeyboardAwareScrollView bottomOffset={24} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <FormSection title="Scan Cheque" testID="bank-sec-cheque">
          <Text style={styles.scanHint}>Add a cheque photo — bank details fill in automatically.</Text>
          <BillPhotoField
            testID="bank-cheque-photo"
            label="Cheque Photo"
            emptyText="Scan or upload cheque"
            compact
            value={chequePhoto}
            onChange={onChequePhoto}
          />
          {scanBusy ? (
            <View style={[styles.scanBox, styles.scanBoxInfo]} testID="bank-scan-busy">
              <ActivityIndicator size="small" color={colors.brandPrimary} />
              <Text style={styles.scanText}>Reading cheque…</Text>
            </View>
          ) : scanMsg ? (
            <View style={[styles.scanBox, scanMsg.ok ? styles.scanBoxOk : styles.scanBoxWarn]} testID="bank-scan-msg">
              <Ionicons name={scanMsg.ok ? "checkmark-circle" : "alert-circle"} size={18} color={scanMsg.ok ? colors.success : colors.warning} />
              <Text style={styles.scanText}>{scanMsg.text}</Text>
            </View>
          ) : null}
          <Field testID="bank-cheque-note" label="Cheque Details" icon="document-text-outline" placeholder="e.g. Cheque book no., signatory" value={f.chequeNote} onChangeText={set("chequeNote")} right={autoTag("chequeNote")} />
        </FormSection>
        <FormSection title="Bank Details" testID="bank-sec-details">
          <Field testID="bank-name" label="Bank Name *" icon="business-outline" placeholder="e.g. State Bank of India" value={f.bankName} onChangeText={set("bankName")} error={errs.bankName} right={autoTag("bankName")} />
          <Field testID="bank-holder" label="Account Holder Name" icon="person-outline" placeholder="Name as per bank" value={f.holderName} onChangeText={set("holderName")} right={autoTag("holderName")} />
          <Field testID="bank-number" label="Account Number *" icon="card-outline" placeholder="Account number" keyboardType="number-pad" mono value={f.accountNumber} onChangeText={set("accountNumber")} error={errs.accountNumber} right={autoTag("accountNumber")} />
          <View style={styles.row2}>
            <View style={{ flex: 1 }}>
              <Field testID="bank-ifsc" label={auto.has("ifsc") ? "IFSC · Auto" : "IFSC"} placeholder="SBIN0001234" autoCapitalize="characters" mono value={f.ifsc} onChangeText={set("ifsc")} error={errs.ifsc} />
            </View>
            <View style={{ flex: 1 }}>
              <Field testID="bank-branch" label={auto.has("branch") ? "Branch · Auto" : "Branch"} placeholder="Branch" value={f.branch} onChangeText={set("branch")} />
            </View>
          </View>
        </FormSection>
        <FormSection title="Account Type & UPI" testID="bank-sec-type">
        <View style={styles.chipRow}>
          {["Current", "Savings"].map((t) => (
            <Pressable
              key={t}
              testID={`bank-type-${t.toLowerCase()}`}
              onPress={() => set("accountType")(f.accountType === t ? "" : t)}
              style={[styles.chip, f.accountType === t && styles.chipOn]}
            >
              <Text style={[styles.chipText, f.accountType === t && styles.chipTextOn]}>{t}</Text>
            </Pressable>
          ))}
        </View>
        <Field testID="bank-upi" label="UPI ID" icon="qr-code-outline" placeholder="name@bank" autoCapitalize="none" value={f.upiId} onChangeText={set("upiId")} />
        </FormSection>
        <FormSection title="Invoice Settings" testID="bank-sec-primary" style={styles.primaryCard}>
        <View style={styles.primaryRow}>
          <View style={styles.primaryIcon}>
            <Ionicons name="star" size={18} color={primary ? colors.brand : colors.muted} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.primaryTitle}>Primary account</Text>
            <Text style={styles.primarySub}>
              {wasPrimary ? "Printed on invoices · set another account as Primary to change" : "Printed on your invoices"}
            </Text>
          </View>
          <Switch testID="bank-primary" value={primary} onValueChange={(v) => setPrimary(wasPrimary ? true : v)} disabled={wasPrimary} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
        </FormSection>
      </KeyboardAwareScrollView>
      <View style={[footerBar, { paddingBottom: footerPadBottom(insets.bottom) }]}>
        <Button testID="bank-save" label={busy ? "Saving…" : id ? "Save Changes" : "Save Bank Account"} onPress={onSave} disabled={busy} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  body: { padding: spacing.lg, paddingBottom: spacing.xl },
  row2: { flexDirection: "row", gap: spacing.sm },
  scanHint: { fontSize: 12.5, color: colors.muted, marginBottom: spacing.sm },
  scanBox: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 12, borderWidth: 1, padding: spacing.sm, marginBottom: spacing.md },
  scanBoxInfo: { backgroundColor: colors.brandTertiary, borderColor: colors.brandSecondary },
  scanBoxOk: { backgroundColor: colors.successBg, borderColor: colors.success },
  scanBoxWarn: { backgroundColor: colors.warningBg, borderColor: colors.warning },
  scanText: { flex: 1, fontSize: 12.5, lineHeight: 17, fontWeight: "600", color: colors.onSurface },
  autoTag: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, height: 22, borderRadius: 11, backgroundColor: colors.brandTertiary, marginLeft: 4 },
  autoTagText: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  chipRow: { flexDirection: "row", gap: 8, marginBottom: spacing.md },
  chip: { flex: 1, minHeight: 44, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center" },
  chipOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 15, fontWeight: "700", color: colors.muted },
  chipTextOn: { color: colors.brandPrimary },
  primaryCard: { paddingBottom: spacing.md },
  primaryRow: { flexDirection: "row", alignItems: "center", minHeight: 48, gap: spacing.md },
  primaryIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.brandTertiary, alignItems: "center", justifyContent: "center" },
  primaryTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  primarySub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  delBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
