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
  cacheGstLock,
  cancelCnRefund,
  cancelCreditNote,
  getCustomerAllocations,
  getCustomerBalance,
  gstLockedMessage,
  listCnRefunds,
  saveCnRefund,
  formatCurrency,
  formatDate,
  formatInvNo,
  getMyAdminScope,
  listCreditNotes,
} from "./store";
import { colors, radius, spacing } from "./theme";
import { useToast } from "./Toast";
import type { CreditNote, CreditNoteRefund, QuoteRecord } from "./types";
import { useAuth } from "./auth";
import { ownerBrandName } from "./bizDetails";

type Biz = QuoteInput["business"];

/** Business details for document PDFs (falls back to the owner's registered
 *  business name offline — never the parent "LoadMaster" brand). */
export function useBizForPdf(): Biz {
  const [biz, setBiz] = useState<Biz>({ name: "", address: "", gstin: "", phone: "", email: "" });
  useEffect(() => {
    (async () => {
      try {
        const s = await apiGetBusinessSettings(await getMyAdminScope());
        cacheGstLock((s as any).gstLockedUntil);
        setBiz({
          name: await ownerBrandName(s.businessName),
          address: s.address || "",
          gstin: s.gstin || "",
          phone: s.phone || "",
          email: s.email || "",
          logo: s.pdfLogo || s.logo || undefined,
          signature: s.signature || undefined,
        });
      } catch {
        // offline — owner's registered business name from the cached session
        const n = await ownerBrandName();
        if (n) setBiz((b) => ({ ...b, name: n }));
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
    items: cn.items.map((it) => ({ name: it.name, description: it.description, hsn: it.hsn, qty: it.qty, rate: it.rate, cgstPct: it.cgstPct, sgstPct: it.sgstPct, igstPct: it.igstPct })),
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

  const { user: me } = useAuth();
  const [refunds, setRefunds] = useState<CreditNoteRefund[]>([]);
  // CN id → invoices its credit settled (advance adjustment, FIFO).
  const [adjusted, setAdjusted] = useState<Record<string, { number: string; amount: number }[]>>({});
  const [custCredit, setCustCredit] = useState(0);
  const [refundFor, setRefundFor] = useState<CreditNote | null>(null);
  const [refundAmt, setRefundAmt] = useState("");
  const [refundMethod, setRefundMethod] = useState("Cash");
  const [refundNote, setRefundNote] = useState("");
  const [refundCancel, setRefundCancel] = useState<CreditNoteRefund | null>(null);

  const load = useCallback(async () => {
    if (!invoice) return;
    const all = await listCreditNotes({ includeCancelled: true });
    const mine = all.filter((c) => c.invoiceId === invoice.id);
    setList(mine);
    const ids = new Set(mine.map((c) => c.id));
    setRefunds((await listCnRefunds()).filter((r) => ids.has(r.creditNoteId)));
    if (invoice.customerId) {
      const [alloc, bal] = await Promise.all([getCustomerAllocations(invoice.customerId), getCustomerBalance(invoice.customerId)]);
      const adj: Record<string, { number: string; amount: number }[]> = {};
      for (const c of mine) adj[c.id] = (alloc.paymentAllocations[c.id] || []).map((a) => ({ number: a.number, amount: a.amount }));
      setAdjusted(adj);
      setCustCredit(Math.max(0, +(-bal.net).toFixed(2)));
    }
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
    const lockMsg = await gstLockedMessage(cn.date);
    if (lockMsg) {
      toast.show(lockMsg, "error");
      setCancelFor(null);
      return;
    }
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

  const refundLeft = (cn: CreditNote) => Math.max(0, +((Number(cn.total) || 0) - (Number(cn.refunded) || 0)).toFixed(2));
  // Only money the customer is actually owed (credit balance) can go back.
  const maxRefund = (cn: CreditNote) => Math.min(refundLeft(cn), custCredit);
  const openRefund = (cn: CreditNote) => {
    setRefundAmt(String(maxRefund(cn)));
    setRefundMethod("Cash");
    setRefundNote("");
    setRefundFor(cn);
  };
  const doRefund = async () => {
    const cn = refundFor;
    if (!cn) return;
    const amt = parseFloat(refundAmt) || 0;
    const reopen = () => setTimeout(() => setRefundFor(cn), 80);
    if (amt <= 0) {
      toast.show("Enter the refund amount", "error");
      return reopen();
    }
    if (amt > maxRefund(cn) + 0.01) {
      toast.show(`You can refund at most ${formatCurrency(maxRefund(cn))} (customer's credit balance)`, "error");
      return reopen();
    }
    try {
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      await saveCnRefund({
        creditNoteId: cn.id,
        customerId: cn.customerId || null,
        amount: +amt.toFixed(2),
        date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
        method: refundMethod,
        note: refundNote.trim(),
        createdBy: me?.id || null,
      });
      toast.success(`Refund ${formatCurrency(amt)} recorded`);
      setRefundFor(null);
      await load();
      onChanged?.();
    } catch (e: any) {
      toast.show(e?.message || "Couldn't record the refund", "error");
    }
  };
  const doCancelRefund = async () => {
    const r = refundCancel;
    if (!r) return;
    await cancelCnRefund(r.id, "Cancelled by owner");
    toast.success("Refund cancelled");
    setRefundCancel(null);
    await load();
    onChanged?.();
  };

  return (
    <>
      <ActionSheet
        testID="cn-sheet"
        visible={!!invoice && !preview && !cancelFor && !refundFor && !refundCancel}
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
                {!off ? (
                  <View style={styles.adjBox} testID={`cn-adjust-${cn.id}`}>
                    {(adjusted[cn.id] || []).map((a) => (
                      <Text key={a.number} style={styles.adjText}>Adjusted to {formatInvNo(a.number)} · {formatCurrency(a.amount)}</Text>
                    ))}
                    {(() => {
                      const used = (adjusted[cn.id] || []).reduce((s, a) => s + a.amount, 0);
                      const adv = +((Number(cn.total) || 0) - (Number(cn.refunded) || 0) - used).toFixed(2);
                      return adv > 0.004 ? <Text style={[styles.adjText, { color: colors.success }]}>Customer advance · {formatCurrency(adv)}</Text> : null;
                    })()}
                    {refunds.filter((r) => r.creditNoteId === cn.id).map((r) => (
                      <View key={r.id} style={styles.refundRow} testID={`cn-refund-row-${r.id}`}>
                        <Text style={[styles.adjText, { flex: 1 }]}>
                          Refunded {formatCurrency(r.amount)} · {r.method} · {formatDate(r.date + "T00:00:00")}
                        </Text>
                        {canManage ? (
                          <Pressable testID={`cn-refund-cancel-${r.id}`} onPress={() => setRefundCancel(r)} hitSlop={10} style={styles.refundX} accessibilityLabel="Cancel refund">
                            <Ionicons name="close-circle-outline" size={18} color={colors.error} />
                          </Pressable>
                        ) : null}
                      </View>
                    ))}
                  </View>
                ) : null}
                <View style={styles.actions}>
                  <ActBtn testID={`cn-preview-${cn.id}`} icon="eye-outline" label="Preview" onPress={() => setPreview(cn)} />
                  <ActBtn testID={`cn-share-${cn.id}`} icon="logo-whatsapp" label="Share" tone={colors.success} onPress={() => share(cn)} />
                  <ActBtn testID={`cn-print-${cn.id}`} icon="print-outline" label="Print" onPress={() => print(cn)} />
                  <ActBtn testID={`cn-history-${cn.id}`} icon="time-outline" label="History" onPress={() => toggleHistory(cn)} />
                  {canManage && !off && maxRefund(cn) > 0.004 ? (
                    <ActBtn testID={`cn-refund-${cn.id}`} icon="cash-outline" label="Refund" tone={colors.success} onPress={() => openRefund(cn)} />
                  ) : null}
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
                          <View style={[styles.histDot, { backgroundColor: h.action.includes("cancel") ? colors.error : colors.success }]} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={styles.histTitle}>
                              {({ cancelled: "Cancelled", created: "Created", refunded: "Refunded", refund_cancelled: "Refund cancelled" } as Record<string, string>)[h.action] || h.action}
                              {h.byName ? ` by ${h.byName}` : ""}
                            </Text>
                            <Text style={styles.sub}>
                              {h.at ? new Date(h.at).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—"}
                              {h.action === "cancelled" && h.details?.cancelReason ? ` · ${h.details.cancelReason}` : ""}
                              {h.action === "created" && h.details?.total != null ? ` · ${formatCurrency(Number(h.details.total))}` : ""}
                              {h.action.startsWith("refund") && h.details?.amount != null ? ` · ${formatCurrency(Number(h.details.amount))}` : ""}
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

      <ActionSheet
        testID="cn-refund-sheet"
        visible={!!refundFor}
        onClose={() => setRefundFor(null)}
        title={refundFor ? `Refund from ${refundFor.number}` : ""}
        subtitle={refundFor ? `Customer credit ${formatCurrency(custCredit)} · Max ${formatCurrency(maxRefund(refundFor))}` : undefined}
        actions={[{ key: "ok", label: "Record Refund", ionicon: "cash-outline", tone: "brand", testID: "cn-refund-confirm", onPress: doRefund }]}
      >
        <TextInput
          testID="cn-refund-amount"
          value={refundAmt}
          onChangeText={(t) => setRefundAmt(t.replace(/[^0-9.]/g, ""))}
          keyboardType="decimal-pad"
          placeholder="Refund amount"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
        <View style={styles.methodRow}>
          {["Cash", "UPI", "Bank"].map((m) => (
            <Pressable key={m} testID={`cn-refund-method-${m}`} onPress={() => setRefundMethod(m)} style={[styles.methodChip, refundMethod === m && styles.methodOn]}>
              <Text style={[styles.methodText, refundMethod === m && { color: "#FFFFFF" }]}>{m}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          testID="cn-refund-note"
          value={refundNote}
          onChangeText={setRefundNote}
          placeholder="Note (optional)"
          placeholderTextColor={colors.muted}
          style={styles.input}
        />
      </ActionSheet>

      <ActionSheet
        testID="cn-refund-cancel-sheet"
        visible={!!refundCancel}
        onClose={() => setRefundCancel(null)}
        title="Cancel this refund?"
        subtitle={refundCancel ? `${formatCurrency(refundCancel.amount)} goes back to the customer's credit.` : undefined}
        actions={[{ key: "ok", label: "Cancel Refund", ionicon: "close-circle-outline", tone: "danger", testID: "cn-refund-cancel-confirm", onPress: doCancelRefund }]}
      />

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
  adjBox: { gap: 4 },
  adjText: { fontSize: 11.5, fontWeight: "700", color: colors.muted },
  refundRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  refundX: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  methodRow: { flexDirection: "row", gap: 8, marginBottom: spacing.sm },
  methodChip: { flex: 1, minHeight: 44, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  methodOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  methodText: { fontSize: 13, fontWeight: "800", color: colors.onSurface },
  hist: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: 8, gap: 8 },
  histRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  histDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  histTitle: { fontSize: 12.5, fontWeight: "800", color: colors.onSurface },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingHorizontal: 12, minHeight: 48, color: colors.onSurface, fontSize: 14, marginBottom: spacing.sm },
  previewHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: spacing.sm, height: 52, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
  previewClose: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  previewTitle: { flex: 1, textAlign: "center", fontSize: 15, fontWeight: "800", color: colors.onSurface },
});
