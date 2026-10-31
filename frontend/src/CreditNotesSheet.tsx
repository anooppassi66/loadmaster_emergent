// Credit Notes of one invoice: list + Preview / WhatsApp / Print / Cancel.
// Self-contained (loads its own business details for the PDF).
import Ionicons from "@react-native-vector-icons/ionicons";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { WebView } from "react-native-webview";
import { ActionSheet } from "./ActionSheet";
import { Modal } from "./AppModal";
import { AppText as Text, AppTextInput as TextInput } from "./AppText";
import { apiCreditNoteAudit, apiGetBusinessSettings, type CreditNoteAuditRow } from "./api";
import { DocPreviewFrame, fitHtmlToScreen, zoomableWebViewProps } from "./DocPreviewFrame";
import { buildQuoteHTML, docFileName, printPdf, shareToWhatsApp, type QuoteInput } from "./pdf";
import { useSafeAreaInsets } from "./safeArea";
import {
  CREDIT_REASONS,
  cancelCreditNote,
  formatCurrency,
  formatDate,
  formatInvNo,
  getMyAdminScope,
  listCreditNotes,
} from "./store";
import { colors, radius, spacing } from "./theme";
import { useToast } from "./Toast";
import type { CreditNote, QuoteRecord } from "./types";

type Biz = QuoteInput["business"];

/** Business details for document PDFs (falls back to the app name offline). */
export function useBizForPdf(): Biz {
  const [biz, setBiz] = useState<Biz>({ name: "LoadMaster", address: "", gstin: "", phone: "", email: "" });
  useEffect(() => {
    (async () => {
      try {
        const s = await apiGetBusinessSettings(await getMyAdminScope());
        setBiz({
          name: s.businessName || "LoadMaster",
          address: s.address || "",
          gstin: s.gstin || "",
          phone: s.phone || "",
          email: s.email || "",
          logo: s.pdfLogo || s.logo || undefined,
        });
      } catch {
        /* offline — keep defaults */
      }
    })();
  }, []);
  return biz;
}

export function creditNoteInput(cn: CreditNote, business: Biz): QuoteInput {
  return {
    documentType: "invoice",
    billOfSupply: !!cn.billOfSupply,
    quoteNumber: cn.number,
    quoteDate: cn.date,
    business,
    billTo: { name: cn.billToLegalName || cn.billToName, gstin: cn.billToGstin || undefined, address: cn.billToAddress || undefined },
    placeOfSupply: cn.placeOfSupply,
    items: cn.items.map((it) => ({ name: it.name, description: it.description, hsn: it.hsn, qty: it.qty, rate: it.rate, cgstPct: it.cgstPct, sgstPct: it.sgstPct })),
    notes: cn.reasonNote || "",
    creditNote: {
      againstNumber: cn.invoiceNumber,
      againstDate: cn.invoiceDate,
      reason: CREDIT_REASONS[cn.reason] || "Credit",
      cancelled: cn.status === "cancelled",
    },
  };
}

function creditNoteSummary(cn: CreditNote, bizName: string): string {
  return [
    `*${bizName} — Credit Note*`,
    cn.status === "cancelled" ? "*** CANCELLED ***" : "",
    `Credit Note #: ${cn.number}`,
    `Date: ${formatDate(cn.date + "T00:00:00")}`,
    `Against Invoice: ${formatInvNo(cn.invoiceNumber)}`,
    `Reason: ${CREDIT_REASONS[cn.reason]}`,
    `Customer: ${cn.billToName}`,
    `*Credit Amount: ${formatCurrency(cn.total)}*`,
    "",
    `— Sent from ${bizName}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export function CreditNotesSheet({
  invoice,
  onClose,
  onChanged,
  canManage,
}: {
  invoice: QuoteRecord | null;
  onClose: () => void;
  onChanged?: () => void;
  canManage: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  const biz = useBizForPdf();
  const [list, setList] = useState<CreditNote[]>([]);
  const [preview, setPreview] = useState<CreditNote | null>(null);
  const [cancelFor, setCancelFor] = useState<CreditNote | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  // Audit History: CN id → rows (server trail; local fields when offline).
  const [history, setHistory] = useState<Record<string, CreditNoteAuditRow[] | "loading">>({});

  const toggleHistory = async (cn: CreditNote) => {
    if (history[cn.id]) {
      setHistory((h) => {
        const n = { ...h };
        delete n[cn.id];
        return n;
      });
      return;
    }
    setHistory((h) => ({ ...h, [cn.id]: "loading" }));
    let rows: CreditNoteAuditRow[];
    try {
      rows = await apiCreditNoteAudit(cn.id);
    } catch {
      rows = [];
    }
    if (!rows.length) {
      rows = [{ id: "c", action: "created", at: cn.createdAt, details: { total: cn.total } }];
      if (cn.status === "cancelled")
        rows.push({ id: "x", action: "cancelled", at: cn.cancelledAt || cn.updatedAt || "", details: { cancelReason: cn.cancelReason } });
    }
    setHistory((h) => ({ ...h, [cn.id]: rows }));
  };

  const load = useCallback(async () => {
    if (!invoice) return;
    const all = await listCreditNotes({ includeCancelled: true });
    setList(all.filter((c) => c.invoiceId === invoice.id));
  }, [invoice]);
  useEffect(() => {
    load();
  }, [load]);

  const credited = list.filter((c) => c.status !== "cancelled").reduce((s, c) => s + (Number(c.total) || 0), 0);
  const remaining = Math.max(0, +((Number(invoice?.total) || 0) - credited).toFixed(2));
  const fileName = (cn: CreditNote) => docFileName(biz.name, cn.billToName, "Credit-Note", cn.number);

  const share = async (cn: CreditNote) => {
    try {
      await shareToWhatsApp({ html: buildQuoteHTML(creditNoteInput(cn, biz)), summary: creditNoteSummary(cn, biz.name), filename: fileName(cn) });
    } catch (e: any) {
      toast.show(e?.message || "Failed to share", "error");
    }
  };
  const print = async (cn: CreditNote) => {
    try {
      await printPdf(buildQuoteHTML(creditNoteInput(cn, biz)), fileName(cn));
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };
  const doCancel = async () => {
    const cn = cancelFor;
    if (!cn) return;
    if (!cancelReason.trim()) {
      toast.show("Enter a reason to cancel", "error");
      // The sheet closes on tap — reopen it so the reason can be typed.
      setTimeout(() => setCancelFor(cn), 80);
      return;
    }
    await cancelCreditNote(cn.id, cancelReason.trim());
    toast.success(`${cn.number} cancelled`);
    setCancelFor(null);
    setCancelReason("");
    await load();
    onChanged?.();
  };

  return (
    <>
      <ActionSheet
        testID="cn-sheet"
        visible={!!invoice && !preview && !cancelFor}
        onClose={onClose}
        closeIcon
        title={invoice ? `Credit Notes · ${formatInvNo(invoice.number)}` : ""}
        subtitle={invoice ? `Credited ${formatCurrency(credited)}  ·  Left ${formatCurrency(remaining)}` : undefined}
        actions={
          canManage && invoice && remaining > 0.004
            ? [
                {
                  key: "new",
                  label: "Create Credit Note",
                  ionicon: "add-circle-outline",
                  tone: "brand" as const,
                  testID: "cn-sheet-create",
                  onPress: () => {
                    onClose();
                    router.push(`/credit-note?invoiceId=${invoice.id}`);
                  },
                },
              ]
            : []
        }
      >
        <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ gap: spacing.sm }}>
          {list.length === 0 ? <Text style={styles.empty}>No credit notes yet</Text> : null}
          {list.map((cn) => {
            const off = cn.status === "cancelled";
            return (
              <View key={cn.id} style={[styles.card, off && { opacity: 0.6 }]} testID={`cn-card-${cn.id}`}>
                <View style={styles.cardTop}>
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>CN</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.num}>{cn.number}</Text>
                    <Text style={styles.sub} numberOfLines={1}>
                      {formatDate(cn.date + "T00:00:00")} · {CREDIT_REASONS[cn.reason]}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={[styles.amt, off && styles.strike]}>{formatCurrency(cn.total)}</Text>
                    {off ? <Text style={styles.cancelled}>CANCELLED</Text> : null}
                  </View>
                </View>
                {off && cn.cancelReason ? <Text style={styles.sub}>Reason: {cn.cancelReason}</Text> : null}
                <View style={styles.actions}>
                  <ActBtn testID={`cn-preview-${cn.id}`} icon="eye-outline" label="Preview" onPress={() => setPreview(cn)} />
                  <ActBtn testID={`cn-share-${cn.id}`} icon="logo-whatsapp" label="Share" tone={colors.success} onPress={() => share(cn)} />
                  <ActBtn testID={`cn-print-${cn.id}`} icon="print-outline" label="Print" onPress={() => print(cn)} />
                  <ActBtn testID={`cn-history-${cn.id}`} icon="time-outline" label="History" onPress={() => toggleHistory(cn)} />
                  {canManage && !off ? (
                    <ActBtn testID={`cn-cancel-${cn.id}`} icon="close-circle-outline" label="Cancel" tone={colors.error} onPress={() => setCancelFor(cn)} />
                  ) : null}
                </View>
                {history[cn.id] ? (
                  <View style={styles.hist} testID={`cn-history-list-${cn.id}`}>
                    {history[cn.id] === "loading" ? (
                      <Text style={styles.sub}>Loading…</Text>
                    ) : (
                      (history[cn.id] as CreditNoteAuditRow[]).map((h) => (
                        <View key={h.id} style={styles.histRow}>
                          <View style={[styles.histDot, { backgroundColor: h.action === "cancelled" ? colors.error : colors.success }]} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.histTitle}>
                              {h.action === "cancelled" ? "Cancelled" : "Created"}
                              {h.byName ? ` by ${h.byName}` : ""}
                            </Text>
                            <Text style={styles.sub}>
                              {h.at ? new Date(h.at).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                              {h.action === "cancelled" && h.details?.cancelReason ? ` · ${h.details.cancelReason}` : ""}
                              {h.action === "created" && h.details?.total != null ? ` · ${formatCurrency(Number(h.details.total))}` : ""}
                            </Text>
                          </View>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      </ActionSheet>

      <ActionSheet
        testID="cn-cancel-sheet"
        visible={!!cancelFor}
        onClose={() => setCancelFor(null)}
        title={cancelFor ? `Cancel ${cancelFor.number}?` : ""}
        subtitle="The credit is removed from the customer's balance. The number is never reused."
        actions={[{ key: "ok", label: "Cancel Credit Note", ionicon: "close-circle-outline", tone: "danger", testID: "cn-cancel-confirm", onPress: doCancel }]}
      >
        <TextInput
          testID="cn-cancel-reason"
          value={cancelReason}
          onChangeText={setCancelReason}
          placeholder="Reason for cancelling"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
      </ActionSheet>

      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        animationType="slide"
        visible={!!preview}
        onRequestClose={() => setPreview(null)}
        presentationStyle="fullScreen"
      >
        <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary, paddingTop: insets.top }}>
          <View style={styles.previewHead}>
            <Pressable testID="cn-preview-close" onPress={() => setPreview(null)} hitSlop={12} style={styles.previewClose} accessibilityLabel="Close preview">
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {preview ? `Credit Note ${preview.number}` : ""}
            </Text>
            <Pressable testID="cn-preview-share" onPress={() => preview && share(preview)} hitSlop={12} style={styles.previewClose} accessibilityLabel="Share">
              <Ionicons name="logo-whatsapp" size={22} color={colors.success} />
            </Pressable>
          </View>
          {preview ? (
            Platform.OS === "web" ? (
              ((<DocPreviewFrame html={buildQuoteHTML(creditNoteInput(preview, biz))} />) as any)
            ) : (
              <WebView
                originWhitelist={["*"]}
                source={{ html: fitHtmlToScreen(buildQuoteHTML(creditNoteInput(preview, biz)), winW) }}
                {...zoomableWebViewProps}
                style={{ flex: 1, backgroundColor: "#FFFFFF" }}
              />
            )
          ) : null}
        </View>
      </Modal>
    </>
  );
}

function ActBtn({ icon, label, onPress, tone, testID }: { icon: string; label: string; onPress: () => void; tone?: string; testID: string }) {
  return (
    <Pressable testID={testID} onPress={onPress} style={styles.act} hitSlop={4}>
      <Ionicons name={icon as any} size={16} color={tone || colors.brand} />
      <Text style={[styles.actText, { color: tone || colors.brand }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  empty: { textAlign: "center", color: colors.muted, fontWeight: "600", paddingVertical: spacing.md },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: spacing.md, gap: 8, backgroundColor: colors.surface },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: colors.errorBg },
  badgeText: { color: colors.error, fontWeight: "900", fontSize: 12 },
  num: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  sub: { fontSize: 11.5, color: colors.muted, fontWeight: "600", marginTop: 1 },
  amt: { fontSize: 14, fontWeight: "800", color: colors.error },
  strike: { textDecorationLine: "line-through", color: colors.muted },
  cancelled: { fontSize: 10, fontWeight: "900", color: colors.error, marginTop: 2 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  act: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, minHeight: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceSecondary },
  actText: { fontSize: 12, fontWeight: "800" },
  hist: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8, gap: 8 },
  histRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  histDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  histTitle: { fontSize: 12.5, fontWeight: "800", color: colors.onSurface },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: colors.onSurface, fontSize: 14, marginBottom: spacing.sm },
  previewHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, height: 52, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  previewClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  previewTitle: { flex: 1, textAlign: "center", fontSize: 15, fontWeight: "800", color: colors.onSurface },
});
