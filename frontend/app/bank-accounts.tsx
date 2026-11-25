import { useFocusEffect, useRouter } from "expo-router";
import React, { useCallback, useState } from "react";
import { FlatList, Image, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import * as Sharing from "expo-sharing";
import { ActionSheet } from "../src/ActionSheet";
import { toLocalFile } from "../src/BillPhotoPreview";
import * as Clipboard from "expo-clipboard";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../src/AppText";
import { ScreenHeader } from "../src/ScreenHeader";
import { useSafeAreaInsets } from "../src/safeArea";
import { api, apiGetBusinessSettings } from "../src/api";
import { listBankAccounts, saveBankAccount, getMyAdminScope } from "../src/store";
import { useSyncedLoader } from "../src/sync";
import { colors, radius, spacing } from "../src/theme";
import { useToast } from "../src/Toast";
import { useAuth } from "../src/auth";
import type { BankAccount } from "../src/types";

export const SEEDED_KEY = "gsm:bank_accounts_seeded";
// Focus + sync both call load() on open — one import at a time.
let importing: Promise<void> | null = null;

export function bankShareText(b: BankAccount, business?: string): string {
  return [
    business ? business.toUpperCase() : "",
    "Bank Details",
    `Bank: ${b.bankName}${b.accountType ? ` · ${b.accountType}` : ""}`,
    b.holderName ? `A/c Name: ${b.holderName}` : "",
    `A/c No: ${b.accountNumber}`,
    b.ifsc ? `IFSC: ${b.ifsc}` : "",
    b.branch ? `Branch: ${b.branch}` : "",
    b.upiId ? `UPI: ${b.upiId}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Notes → Bank Accounts (Admin only): save once, share in one tap. */
export default function BankAccountsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const [rows, setRows] = useState<BankAccount[]>([]);
  const business = me?.businessName || "";

  const isOwner = me?.role === "admin" || me?.role === "super_admin";
  const load = useCallback(async () => {
    if (!isOwner) return;
    let list = await listBankAccounts();
    // One-time import (per business) of the invoice bank account from
    // Business Settings — only when the SERVER has no accounts yet.
    const scope = await getMyAdminScope();
    const flagKey = `${SEEDED_KEY}:${scope || "me"}`;
    // Accounts already exist → never import again on this device.
    if (list.length) await AsyncStorage.setItem(flagKey, "1");
    let serverRows: BankAccount[] = [];
    if (!list.length && importing) await importing;
    if (!list.length && !(await AsyncStorage.getItem(flagKey)) && !importing) {
      importing = (async () => {
      try {
        const server = await api.get<BankAccount[]>("/bank_accounts");
        serverRows = server || [];
        // Any server row (incl. deleted ones) means the user already
        // managed accounts — never resurrect the invoice bank.
        // A failed check throws → no import this time (retry next open).
        const s = serverRows.length || (await api.get<BankAccount[]>("/bank_accounts?includeDeleted=1")).length
          ? null
          : await apiGetBusinessSettings(scope);
        // Mark BEFORE the POST so a parallel run can never import twice.
        await AsyncStorage.setItem(flagKey, "1");
        if (s?.bankAccountNumber && s?.bankName) {
          await saveBankAccount({
            bankName: s.bankName,
            holderName: s.bankAccountHolder || "",
            accountNumber: s.bankAccountNumber,
            ifsc: s.bankIfsc || "",
            branch: s.bankBranch || "",
            isPrimary: true,
          });
        }
      } catch {
        /* offline — try again next time */
      }
      })();
      try {
        await importing;
      } finally {
        importing = null;
      }
      list = await listBankAccounts();
    }
    // Sync not finished yet → show what the server already has.
    if (!list.length) {
      if (!serverRows.length) {
        try {
          serverRows = (await api.get<BankAccount[]>("/bank_accounts")) || [];
        } catch {
          /* offline */
        }
      }
      list = serverRows.filter((b: any) => !b.deleted);
    }
    setRows([...list].sort((a, b) => Number(!!b.isPrimary) - Number(!!a.isPrimary)));
  }, [isOwner]);
  useFocusEffect(useCallback(() => void load(), [load]));
  useSyncedLoader(load);

  const [shareFor, setShareFor] = useState<BankAccount | null>(null);
  const share = (b: BankAccount) => (b.chequePhoto ? setShareFor(b) : shareText(b));
  /** Cheque photo + bank details. Details are copied too, because some
   *  Android WhatsApp builds drop the text that comes with an image. */
  const shareWithPhoto = async (b: BankAccount) => {
    const text = bankShareText(b, business);
    const name = `Cheque_${b.bankName.replace(/[^A-Za-z0-9]+/g, "_")}.jpg`;
    try {
      await Clipboard.setStringAsync(text).catch(() => {});
      if (Platform.OS === "web") {
        const nav: any = (globalThis as any).navigator;
        const file = new File([await (await fetch(b.chequePhoto!)).blob()], name, { type: "image/jpeg" });
        if (nav?.canShare?.({ files: [file] })) await nav.share({ files: [file], text });
        else {
          toast.error("Photo sharing isn't supported here — sending details only");
          return shareText(b);
        }
      } else {
        const local = await toLocalFile(b.chequePhoto!, name);
        await Sharing.shareAsync(local, { mimeType: "image/jpeg", dialogTitle: "Share cheque", UTI: "public.jpeg" });
      }
      toast.success("Bank details copied — paste as caption");
    } catch (e: any) {
      if (e?.name !== "AbortError") toast.error("Could not share the photo. Please try again.");
    }
  };
  const shareText = (b: BankAccount) => {
    const text = encodeURIComponent(bankShareText(b, business));
    Linking.openURL(Platform.OS === "web" ? `https://wa.me/?text=${text}` : `whatsapp://send?text=${text}`).catch(() =>
      Linking.openURL(`https://wa.me/?text=${text}`),
    );
  };
  const copy = async (b: BankAccount) => {
    await Clipboard.setStringAsync(bankShareText(b, business));
    toast.success("Bank details copied");
  };
  const mask = (n: string) => (n.length > 4 ? `•••• ${n.slice(-4)}` : n);

  if (me && !isOwner) {
    return (
      <View style={styles.root}>
        <ScreenHeader title="Bank Accounts" fallbackHref="/(tabs)" />
        <View style={styles.empty}>
          <Ionicons name="lock-closed-outline" size={32} color={colors.muted} />
          <Text style={styles.emptyTitle}>Only the business owner can see bank accounts</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root} testID="bank-accounts-screen">
      <ScreenHeader title="Bank Accounts" subtitle="Save once · share on WhatsApp" fallbackHref="/(tabs)" />
      <FlatList
        data={rows}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ padding: spacing.lg, paddingBottom: insets.bottom + 96, gap: spacing.md }}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="card-outline" size={36} color={colors.muted} />
            <Text style={styles.emptyTitle}>No bank accounts yet</Text>
            <Text style={styles.emptySub}>Add your accounts once and share any of them on WhatsApp in one tap</Text>
          </View>
        }
        renderItem={({ item: b }) => (
          <View style={[styles.card, b.isPrimary && styles.cardPrimary]} testID={`bank-card-${b.id}`}>
            <Pressable onPress={() => router.push(`/bank-account-form?id=${b.id}`)} testID={`bank-edit-${b.id}`}>
              <View style={styles.titleRow}>
                <Text style={styles.bank} numberOfLines={1}>{[b.bankName, b.accountType].filter(Boolean).join(" · ")}</Text>
                {b.isPrimary ? (
                  <View style={styles.primary}>
                    <Text style={styles.primaryText}>Primary</Text>
                  </View>
                ) : null}
                <Ionicons name="create-outline" size={18} color={colors.muted} style={{ marginLeft: "auto" }} />
              </View>
              <Text style={styles.acc}>{mask(b.accountNumber)}</Text>
              <Text style={styles.sub}>{[b.holderName, b.ifsc && `IFSC ${b.ifsc}`].filter(Boolean).join(" · ")}</Text>
              {b.chequePhoto ? (
                <View style={styles.chequeRow} testID={`bank-cheque-${b.id}`}>
                  <Image source={{ uri: b.chequePhoto }} style={styles.chequeThumb} />
                  <Text style={styles.sub}>{b.chequeNote || "Cheque photo saved"}</Text>
                </View>
              ) : null}
            </Pressable>
            <View style={styles.btnRow}>
              <Pressable testID={`bank-copy-${b.id}`} onPress={() => copy(b)} style={({ pressed }) => [styles.btn, styles.btnOutline, pressed && { opacity: 0.85 }]}>
                <Ionicons name="copy-outline" size={16} color={colors.brand} />
                <Text style={styles.btnOutlineText}>Copy</Text>
              </Pressable>
              <Pressable testID={`bank-share-${b.id}`} onPress={() => share(b)} style={({ pressed }) => [styles.btn, styles.btnWa, pressed && { opacity: 0.85 }]}>
                <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
                <Text style={styles.btnWaText}>Share</Text>
              </Pressable>
            </View>
          </View>
        )}
      />
      <ActionSheet
        testID="bank-share-sheet"
        visible={!!shareFor}
        onClose={() => setShareFor(null)}
        title="Share on WhatsApp"
        actions={[
          {
            key: "text",
            label: "Details only",
            ionicon: "document-text-outline",
            tone: "brand" as const,
            testID: "bank-share-text",
            hint: "Bank name, A/c number, IFSC",
            onPress: () => {
              const b = shareFor!;
              setShareFor(null);
              shareText(b);
            },
          },
          {
            key: "photo",
            label: "Details + Cheque Photo",
            ionicon: "image-outline",
            tone: "brand" as const,
            testID: "bank-share-photo",
            hint: "Sends the cheque photo with the details",
            onPress: () => {
              const b = shareFor!;
              setShareFor(null);
              shareWithPhoto(b);
            },
          },
        ]}
      />
      <Pressable
        testID="bank-add"
        onPress={() => router.push("/bank-account-form")}
        style={({ pressed }) => [styles.fab, { bottom: insets.bottom + spacing.lg }, pressed && { opacity: 0.9 }]}
      >
        <Ionicons name="add" size={20} color={colors.onBrand} />
        <Text style={styles.fabText}>Add Bank Account</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  card: { padding: spacing.md, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border },
  cardPrimary: { borderColor: colors.brand },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  bank: { fontSize: 15, fontWeight: "700", color: colors.onSurface, flexShrink: 1 },
  primary: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill, backgroundColor: colors.brandTertiary },
  primaryText: { fontSize: 11, fontWeight: "700", color: colors.brand },
  acc: { fontSize: 16, fontWeight: "700", color: colors.onSurface, marginTop: 6, letterSpacing: 0.5 },
  sub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  chequeRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  chequeThumb: { width: 56, height: 36, borderRadius: 6, backgroundColor: colors.surfaceSecondary },
  btnRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  btn: { flex: 1, minHeight: 44, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 },
  btnOutline: { borderWidth: 1, borderColor: colors.border },
  btnOutlineText: { fontSize: 14, fontWeight: "700", color: colors.brand },
  btnWa: { backgroundColor: "#25D366" },
  btnWaText: { fontSize: 14, fontWeight: "700", color: "#FFFFFF" },
  empty: { alignItems: "center", paddingVertical: 48, gap: 6, paddingHorizontal: spacing.lg },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, textAlign: "center" },
  emptySub: { fontSize: 13, color: colors.muted, textAlign: "center", maxWidth: 260 },
  fab: {
    position: "absolute",
    right: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: colors.brand,
    elevation: 4,
    shadowColor: "#000",
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { color: colors.onBrand, fontWeight: "700", fontSize: 14 },
});
