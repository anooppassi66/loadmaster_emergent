import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { Alert, Platform, Pressable, StyleSheet, Switch, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { footerBar, footerPadBottom } from "../src/footerBar";
import { apiPatchBusinessSettings } from "../src/api";
import { deleteBankAccount, getMyAdminScope, listBankAccounts, saveBankAccount } from "../src/store";
import { colors, radius, spacing } from "../src/theme";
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
  const [chequePhoto, setChequePhoto] = useState("");
  const [primary, setPrimary] = useState(false);
  const [wasPrimary, setWasPrimary] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setErrs((e) => ({ ...e, [k]: "" }));
  };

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
        <Field testID="bank-name" label="Bank Name *" placeholder="Bank name" value={f.bankName} onChangeText={set("bankName")} error={errs.bankName} />
        <Field testID="bank-holder" label="Account Holder Name" placeholder="Account holder name" value={f.holderName} onChangeText={set("holderName")} />
        <Field testID="bank-number" label="Account Number *" placeholder="Account number" keyboardType="number-pad" value={f.accountNumber} onChangeText={set("accountNumber")} error={errs.accountNumber} />
        <Field testID="bank-ifsc" label="IFSC" placeholder="IFSC code" autoCapitalize="characters" value={f.ifsc} onChangeText={set("ifsc")} error={errs.ifsc} />
        <Field testID="bank-branch" label="Branch" placeholder="Branch" value={f.branch} onChangeText={set("branch")} />
        <Text style={styles.label}>Account Type</Text>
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
        <Field testID="bank-upi" label="UPI ID" placeholder="UPI ID" autoCapitalize="none" value={f.upiId} onChangeText={set("upiId")} />
        <BillPhotoField
          testID="bank-cheque-photo"
          label="Cheque Photo"
          emptyText="Add cheque photo"
          compact
          value={chequePhoto}
          onChange={(u) => setChequePhoto(u || "")}
        />
        <Field testID="bank-cheque-note" label="Cheque Details" placeholder="Cheque details" value={f.chequeNote} onChangeText={set("chequeNote")} />
        <View style={styles.primaryRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.primaryTitle}>Primary account</Text>
            <Text style={styles.primarySub}>
              {wasPrimary ? "Printed on invoices · set another account as Primary to change" : "Printed on your invoices"}
            </Text>
          </View>
          <Switch testID="bank-primary" value={primary} onValueChange={(v) => setPrimary(wasPrimary ? true : v)} disabled={wasPrimary} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
      </KeyboardAwareScrollView>
      <View style={[footerBar, { paddingBottom: footerPadBottom(insets.bottom) }]}>
        <Button testID="bank-save" label={busy ? "Saving…" : id ? "Save Changes" : "Save Bank Account"} onPress={onSave} disabled={busy} fullWidth />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surface },
  // Same rhythm as Add Trip: Field owns its bottom margin, no extra gap.
  body: { padding: spacing.lg, paddingBottom: spacing.xl },
  label: { fontSize: 14, fontWeight: "600", color: colors.onSurface, marginBottom: 8 },
  chipRow: { flexDirection: "row", gap: 8, marginBottom: spacing.lg },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: "center" },
  chipOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurface },
  chipTextOn: { color: colors.onBrand },
  primaryRow: { flexDirection: "row", alignItems: "center", minHeight: 56, gap: spacing.md },
  primaryTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  primarySub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  delBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
});
