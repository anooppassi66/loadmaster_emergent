import React, { useCallback, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import Ionicons from "@react-native-vector-icons/ionicons";
import { AppText as Text } from "../../src/AppText";
import { ScreenHeader } from "../../src/ScreenHeader";
import { useSafeAreaInsets } from "../../src/safeArea";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { useToast } from "../../src/Toast";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { apiGetBusinessSettings } from "../../src/api";
import { ownerBrandName } from "../../src/bizDetails";
import { buildQuoteHTML, buildQuoteSummary, docFileName, printPdf, sharePodPhotos, shareToWhatsApp } from "../../src/pdf";
import { QuotePreviewModal } from "../../src/QuotePreviewModal";
import { CreditNotesSheet } from "../../src/CreditNotesSheet";
import { ActionSheet } from "../../src/ActionSheet";
import { appAlert } from "../../src/ActionPopup";
import { VoidInvoiceSheet } from "../../src/VoidInvoiceSheet";
import { InvoiceAttachmentsSheet, invoiceLoadPhotos } from "../../src/InvoiceAttachmentsSheet";
import { computeDebitStatus, type DebitStatus } from "../../src/ledgerStatus";
import { ewbStatus, setEwbRules } from "../../src/ewayBill";
import {
  CREDIT_REASONS,
  countInvoicedTrips,
  creditNotesAsPayments,
  deleteQuote,
  formatCurrency,
  formatDate,
  formatInvNo,
  getCustomer,
  getMyAdminScope,
  getQuote,
  gstLockedMessage,
  isDraftInvoice,
  listCreditNotes,
  listPayments,
  listQuotes,
  listTripsForCustomer,
  saveQuote,
  voidInvoice,
} from "../../src/store";
import type { CreditNote, Customer, Payment, QuoteRecord, Trip } from "../../src/types";

const d8 = (s?: string) => (s ? formatDate(s.length === 10 ? `${s}T00:00:00` : s) : "—");
const dayKey = () => new Date().toISOString().slice(0, 10);

/** Invoice Details (Zoho style): status + amount hero → customer link →
 *  quick actions → details → items → totals → payments → credit notes →
 *  E-Way Bill → sticky Record Payment. Read-only; all edits use the
 *  existing pages. */
export default function InvoiceDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { user: me } = useAuth();
  const canManage = me?.role === "admin" || me?.role === "super_admin";
  const [rec, setRec] = useState<QuoteRecord | null>(null);
  const [cust, setCust] = useState<Customer | null>(null);
  const [st, setSt] = useState<DebitStatus | undefined>();
  const [pays, setPays] = useState<Payment[]>([]);
  const [cns, setCns] = useState<CreditNote[]>([]);
  const [biz, setBiz] = useState<any>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [cnOpen, setCnOpen] = useState(false);
  const [missing, setMissing] = useState(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attOpen, setAttOpen] = useState(false);
  const [voidOpen, setVoidOpen] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const q = await getQuote(id);
    setRec(q);
    setMissing(!q);
    if (!q) return;
    const [allPays, allCns, c] = await Promise.all([
      listPayments(),
      listCreditNotes({ includeCancelled: true }),
      q.customerId ? getCustomer(q.customerId) : Promise.resolve(undefined),
    ]);
    setCust(c || null);
    setPays(allPays.filter((p) => p.invoiceId === q.id).sort((a, b) => (b.date || "").localeCompare(a.date || "")));
    setCns(allCns.filter((x) => x.invoiceId === q.id));
    if (c) listTripsForCustomer(c.id).then(setTrips).catch(() => {});
    // Same ledger rule as the Invoices page (FIFO + linked payments + CN).
    if (c && !q.voided && !isDraftInvoice(q)) {
      try {
        const [trips, quotes] = await Promise.all([listTripsForCustomer(c.id), listQuotes()]);
        const inv = quotes.filter((x) => x.documentType === "invoice" && !x.voided && !isDraftInvoice(x) && x.customerId === c.id);
        const active = allCns.filter((x) => x.status !== "cancelled" && x.customerId === c.id);
        const p = [...allPays.filter((x) => x.customerId === c.id), ...creditNotesAsPayments(active, inv)];
        setSt(computeDebitStatus(c, trips, p, inv, dayKey()).get(q.id));
      } catch {
        /* keep last */
      }
    }
    try {
      const scope = await getMyAdminScope();
      const s: any = await apiGetBusinessSettings(scope);
      setEwbRules(s);
      setBiz({
        name: (await ownerBrandName(s.businessName)) || s.businessName || "",
        address: s.address || "",
        gstin: s.gstin || "",
        phone: s.phone || "",
        email: s.email || "",
        logo: s.pdfLogo || s.logo || undefined,
        bankName: s.bankName || "",
        bankAccountHolder: s.bankAccountHolder || "",
        bankAccountNumber: s.bankAccountNumber || "",
        bankIfsc: s.bankIfsc || "",
        bankBranch: s.bankBranch || "",
        signature: s.signature || undefined,
      });
    } catch {
      /* offline */
    }
  }, [id]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useSyncedLoader(load);

  const input = useMemo(() => {
    if (!rec) return null;
    let left = st?.paid || 0;
    return {
      documentType: "invoice" as const,
      billOfSupply: !!rec.billOfSupply,
      quoteNumber: rec.number,
      quoteDate: rec.date,
      poNumber: rec.poNumber || undefined,
      dueDate: rec.dueDate || undefined,
      amountPaid: st?.paid,
      credits: cns
        .filter((c) => c.status !== "cancelled")
        .map((c) => {
          const a = Math.min((Number(c.total) || 0) - (Number(c.refunded) || 0), left);
          left -= a;
          return { number: c.number, amount: +a.toFixed(2) };
        }),
      voided: !!rec.voided,
      business: biz || { name: "", address: "", gstin: "", phone: "", email: "" },
      billTo: { name: rec.billToLegalName || rec.billToName, gstin: rec.billToGstin || undefined, address: rec.billToAddress || undefined, shipTo: rec.shipToAddress || undefined },
      placeOfSupply: rec.placeOfSupply,
      items: rec.items.map((it) => ({ name: it.name, description: it.description, hsn: it.hsn, qty: it.qty, rate: it.rate, cgstPct: it.cgstPct, sgstPct: it.sgstPct, igstPct: it.igstPct })),
      notes: rec.notes,
    };
  }, [rec, st, cns, biz]);

  if (!rec) {
    return (
      <View style={[s.screen, { paddingTop: insets.top }]}>
        <ScreenHeader title="Invoice" fallbackHref="/invoices" />
        <Text style={s.loading} testID={missing ? "inv-not-found" : undefined}>
          {missing ? "This invoice was not found. It may have been deleted." : "Loading…"}
        </Text>
      </View>
    );
  }

  const bos = !!rec.billOfSupply;
  const draft = isDraftInvoice(rec);
  const total = Number(rec.total) || 0;
  const due = rec.voided ? 0 : st ? st.due : draft ? 0 : total;
  const paid = st?.paid ?? 0;
  const overdueDays =
    st?.tone === "overdue" && rec.dueDate ? Math.max(1, Math.floor((Date.now() - new Date(`${rec.dueDate}T00:00:00`).getTime()) / 86400000)) : 0;
  const chip = rec.voided
    ? { t: "Void", bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary }
    : draft
      ? { t: "Draft", bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary }
      : st?.tone === "paid"
        ? { t: "Paid", bg: colors.successBg, fg: colors.success }
        : st?.tone === "overdue"
          ? { t: st.label ? st.label.charAt(0) + st.label.slice(1).toLowerCase() : `Overdue · ${overdueDays} days`, bg: colors.errorBg, fg: colors.error }
          : st?.tone === "partial"
            ? { t: "Partially paid", bg: colors.warningBg, fg: colors.warningStrong }
            : { t: st?.label ? st.label.charAt(0) + st.label.slice(1).toLowerCase() : "Unpaid", bg: colors.warningBg, fg: colors.warningStrong };
  const sums = rec.items.reduce(
    (a, it) => {
      const amt = (Number(it.qty) || 0) * (Number(it.rate) || 0);
      a.sub += amt;
      a.cg += (amt * (Number(it.cgstPct) || 0)) / 100;
      a.sg += (amt * (Number(it.sgstPct) || 0)) / 100;
      a.ig += (amt * (Number(it.igstPct) || 0)) / 100;
      return a;
    },
    { sub: 0, cg: 0, sg: 0, ig: 0 },
  );
  const round = +(total - (sums.sub + sums.cg + sums.sg + sums.ig)).toFixed(2);
  const dueDate =
    rec.dueDate ||
    (cust?.creditDays != null ? new Date(new Date(`${rec.date}T00:00:00`).getTime() + cust.creditDays * 86400000).toISOString().slice(0, 10) : undefined);
  const termDays = dueDate ? Math.max(0, Math.round((new Date(`${dueDate}T00:00:00`).getTime() - new Date(`${rec.date}T00:00:00`).getTime()) / 86400000)) : null;
  const ewb = ewbStatus(rec);
  const showBalance = !rec.voided && !draft && due > 0.5;
  const isOwner = me?.role === "admin" || me?.role === "super_admin";
  const confirmDelete = async () => {
    if (cns.some((c) => c.status !== "cancelled")) {
      appAlert("Credit notes exist", `${formatInvNo(rec.number)} has active credit notes. Cancel them first, then delete the invoice.`, [{ text: "OK" }]);
      return;
    }
    const n = await countInvoicedTrips(rec.id);
    appAlert(
      "Delete this record?",
      `${rec.number}  ${rec.billToName}\n${n ? `The ${n} trip${n > 1 ? "s" : ""} converted into this invoice (and their trip expenses) will also be deleted.\n` : ""}This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await deleteQuote(rec.id);
              toast.success(`${rec.number} deleted`);
              router.back();
            } catch (e: any) {
              toast.show(e?.message || "Couldn't delete", "error");
            }
          },
        },
      ],
    );
  };
  const askVoid = async () => {
    const lockMsg = await gstLockedMessage(rec.date);
    if (lockMsg) return appAlert("GST month locked", lockMsg, [{ text: "OK" }]);
    if (cns.some((c) => c.status !== "cancelled"))
      appAlert("Credit notes exist", `${formatInvNo(rec.number)} has active credit notes. Cancel them first, then void the invoice.`, [{ text: "OK" }]);
    else if (rec.ewb?.status === "generated" && ["active", "expiring"].includes(ewb?.key || ""))
      appAlert("E-Way Bill is active", "Cancel the E-Way Bill first (within 24 hours of generation), then void the invoice.", [{ text: "OK" }]);
    else setVoidOpen(true);
  };
  const menu = [
    ...(!rec.voided && !draft && isOwner
      ? [{ key: "cn", label: "Create Credit Note", ionicon: "remove-circle-outline", tone: "brand" as const, testID: "inv-menu-cn", onPress: () => router.push(`/credit-note?invoiceId=${rec.id}` as any) }]
      : []),
    ...(ewb && ewb.key !== "not_required"
      ? [{ key: "ewb", label: rec.ewb?.number ? "View E-Way Bill" : "Create E-Way Bill", ionicon: "car-outline", tone: "brand" as const, testID: "inv-menu-ewb", onPress: () => router.push(`/eway-bill?invoiceId=${rec.id}` as any) }]
      : []),
    { key: "att", label: "POD / Bill Attachments", ionicon: "attach-outline", tone: "brand" as const, testID: "inv-menu-att", onPress: () => setAttOpen(true) },
    ...(rec.customerId
      ? [{ key: "ledger", label: "View Customer Ledger", ionicon: "book-outline", tone: "brand" as const, testID: "inv-menu-ledger", onPress: () => router.push(`/customer/${rec.customerId}?highlight=${rec.id}` as any) }]
      : []),
    ...(!rec.voided && !draft && me?.role !== "supervisor"
      ? [{ key: "void", label: "Void Invoice", ionicon: "ban-outline", tone: "danger" as const, testID: "inv-menu-void", onPress: askVoid }]
      : []),
    ...(isOwner ? [{ key: "del", label: "Delete", ionicon: "trash-outline", tone: "danger" as const, testID: "inv-menu-delete", onPress: confirmDelete }] : []),
  ];
  // Part of "Received" can come from earlier receipts auto-applied (oldest
  // invoice first) — not linked rows, so explain the gap.
  const linked = pays.reduce((a, p) => a + (Number(p.amount) || 0), 0) +
    cns.filter((c) => c.status !== "cancelled").reduce((a, c) => a + (Number(c.total) || 0) - (Number(c.refunded) || 0), 0);
  const autoApplied = +(paid - linked).toFixed(2);
  const fileName = docFileName(biz?.name || "", rec.billToName, bos ? "Bill-of-Supply" : "GST-Invoice", rec.number);

  const share = async () => {
    if (!input) return;
    try {
      const h = buildQuoteHTML(input);
      await shareToWhatsApp({ html: h, summary: buildQuoteSummary(input), phone: cust?.phone, filename: fileName });
    } catch (e: any) {
      toast.show(e?.message || "Failed to share", "error");
    }
  };
  const print = async () => {
    if (!input) return;
    try {
      await printPdf(buildQuoteHTML(input), fileName);
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };
  const actions = [
    { k: "wa", label: "WhatsApp", icon: "logo-whatsapp", on: share },
    { k: "pdf", label: "PDF", icon: "document-text-outline", on: () => input && setHtml(buildQuoteHTML(input)) },
    { k: "print", label: "Print", icon: "print-outline", on: print },
    ...(rec.voided ? [] : [{ k: "edit", label: "Edit", icon: "create-outline", on: () => router.push(`/quote?editId=${rec.id}` as any) }]),
  ];
  const recordPay = () =>
    router.push(`/add-payment?customerId=${rec.customerId}&amount=${Math.round(due * 100) / 100}&note=${encodeURIComponent(`${bos ? "Bill" : "Invoice"} ${rec.number}`)}&invoiceId=${rec.id}` as any);

  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <ScreenHeader
        title={formatInvNo(rec.number)}
        subtitle={`${bos ? "Bill of Supply" : "Tax Invoice"} · ${d8(rec.date)}`}
        fallbackHref="/invoices"
        right={
          <Pressable testID="inv-menu-btn" onPress={() => setMenuOpen(true)} hitSlop={8} style={s.hdrBtn} accessibilityLabel="More actions">
            <Ionicons name="ellipsis-vertical" size={20} color={colors.onBrand} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={[s.body, { paddingBottom: 120 + insets.bottom }]}>
        {/* Hero — customer first, then status, then the number that matters
            (Balance Due while unpaid, Total once settled). */}
        <View style={[s.card, s.hero]} testID="inv-hero">
          <View style={s.heroTop}>
            {rec.customerId ? (
              <Pressable
                testID="inv-customer-link"
                onPress={() => router.push(`/customer/${rec.customerId}?highlight=${rec.id}` as any)}
                style={({ pressed }) => [s.custLink, pressed && { opacity: 0.8 }]}
                accessibilityRole="link"
              >
                <Text style={s.custText} numberOfLines={1}>{rec.billToName}</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.brand} />
              </Pressable>
            ) : (
              <Text style={[s.custText, { flex: 1 }]} numberOfLines={1}>{rec.billToName}</Text>
            )}
            <View style={[s.chip, { alignSelf: "center", backgroundColor: chip.bg }]} testID="inv-status">
              <Text style={[s.chipText, { color: chip.fg }]}>{st?.tone === "overdue" && !rec.voided && !draft ? "OVERDUE" : chip.t.toUpperCase()}</Text>
            </View>
          </View>
          <View style={s.heroLblRow}>
            <Text style={s.heroLbl}>{showBalance ? "Balance Due" : "Total"}</Text>
            <Pressable testID="inv-hero-att" onPress={() => setAttOpen(true)} hitSlop={6} style={s.attBtn} accessibilityLabel="POD / Bill attachments">
              <Ionicons name="attach-outline" size={20} color={colors.brand} />
              {rec.attachments?.length ? <Text style={s.attCount}>{rec.attachments.length}</Text> : null}
            </Pressable>
          </View>
          {showBalance ? (
            <>
              <Text style={[s.heroAmt, st?.tone === "overdue" && { color: colors.error }]} testID="inv-balance">{formatCurrency(due)}</Text>
              <Text style={s.heroSub} testID="inv-due-line">
                Total {formatCurrency(total)}{paid > 0 ? ` · Received / Credited ${formatCurrency(paid)}` : ""}
              </Text>
            </>
          ) : (
            <>
              <Text style={[s.heroAmt, rec.voided && s.strike]} testID="inv-total">{formatCurrency(total)}</Text>
              <Text style={s.heroSub} testID="inv-due-line">
                {rec.voided ? "Voided" : draft ? "Not added to balance yet" : "Paid in full ✓"}
              </Text>
            </>
          )}
        </View>

        {/* Quick actions */}
        <View style={s.actions}>
          {actions.map((a) => (
            <Pressable key={a.k} testID={`inv-act-${a.k}`} onPress={a.on} style={({ pressed }) => [s.act, pressed && { opacity: 0.8 }]}>
              <Ionicons name={a.icon as any} size={20} color={a.k === "wa" ? "#16A34A" : colors.brandPrimary} />
              <Text style={s.actText}>{a.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Details */}
        <Text style={s.sec}>DETAILS</Text>
        <View style={s.card}>
          <Row l="Invoice Date" v={d8(rec.date)} />
          <Row l="Terms" v={termDays == null ? "—" : termDays === 0 ? "Due on receipt" : `Net ${termDays}`} />
          <Row l="Due Date" v={dueDate ? `${d8(dueDate)}${st?.tone === "overdue" && chip.t.length > 7 ? ` · ${chip.t.replace(/^Overdue\s*·?\s*/i, "")}` : ""}` : "—"} tone={st?.tone === "overdue" ? colors.error : undefined} />
        </View>

        <Accordion testID="inv-acc-address" title="Billing Address" style={{ marginTop: spacing.md }}>
          <Text style={s.addrName}>{rec.billToLegalName || rec.billToName}</Text>
          {rec.billToAddress ? <Text style={s.addrText}>{rec.billToAddress}</Text> : <Text style={s.addrMuted}>No address added</Text>}
          {rec.billToGstin ? <Row l="GSTIN" v={rec.billToGstin} mono /> : null}
          {rec.shipToAddress && rec.shipToAddress !== rec.billToAddress ? (
            <>
              <Text style={[s.addrName, { marginTop: spacing.sm }]}>Ship To</Text>
              <Text style={s.addrText}>{rec.shipToAddress}</Text>
            </>
          ) : null}
        </Accordion>
        <Accordion testID="inv-acc-more" title="More Information" style={{ marginTop: spacing.sm }}>
          <Row l="Invoice Type" v={bos ? "Bill of Supply · No GST" : `Tax Invoice · ${sums.ig > 0 ? "IGST" : "CGST + SGST"}`} />
          {rec.poNumber ? <Row l="PO No" v={rec.poNumber} /> : null}
          {rec.placeOfSupply ? <Row l="Place of Supply" v={rec.placeOfSupply} /> : null}
          {rec.notes ? (
            <>
              <Text style={[s.rowL, { marginTop: 5 }]}>Notes</Text>
              <Text style={s.addrText}>{rec.notes}</Text>
            </>
          ) : null}
        </Accordion>

        {/* Items */}
        <Text style={s.sec}>ITEMS · {rec.items.length}</Text>
        <View style={s.card}>
          <View style={s.itemHdr}>
            <Text style={s.itemHdrText}>Items</Text>
            <Text style={s.itemHdrText}>Amount</Text>
          </View>
          {rec.items.map((it, i) => (
            <View key={i} style={[s.item, s.itemTop, i > 0 && s.divTop]} testID={`inv-item-${i}`}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.itemName} numberOfLines={2}>{it.name}</Text>
                <Text style={s.itemQty}>{`${it.qty} × ₹${Number(it.rate).toLocaleString("en-IN")}`}</Text>
                {it.hsn || !bos ? (
                  <Text style={s.itemMeta} numberOfLines={1}>
                    {[it.hsn ? `HSN ${it.hsn}` : "", bos ? "" : `GST ${(Number(it.cgstPct) || 0) + (Number(it.sgstPct) || 0) + (Number(it.igstPct) || 0)}%`].filter(Boolean).join(" · ")}
                  </Text>
                ) : null}
              </View>
              <Text style={s.itemAmt}>{formatCurrency((Number(it.qty) || 0) * (Number(it.rate) || 0))}</Text>
            </View>
          ))}
        </View>

        {/* Totals */}
        <View style={[s.card, { marginTop: spacing.md }]} testID="inv-totals">
          <Row l="Sub Total" v={formatCurrency(sums.sub)} mono />
          {sums.cg ? <Row l="CGST" v={formatCurrency(sums.cg)} mono /> : null}
          {sums.sg ? <Row l="SGST" v={formatCurrency(sums.sg)} mono /> : null}
          {sums.ig ? <Row l="IGST" v={formatCurrency(sums.ig)} mono /> : null}
          {Math.abs(round) >= 0.01 ? <Row l="Round Off" v={formatCurrency(round)} mono /> : null}
          <View style={[s.row, s.divTop, { paddingTop: spacing.sm }]}>
            <Text style={s.totLbl}>Total</Text>
            <Text style={s.totVal}>{formatCurrency(total)}</Text>
          </View>
          {paid > 0 ? <Row l="Received / Credited" v={`− ${formatCurrency(paid)}`} mono tone={colors.success} /> : null}
          {!rec.voided && !draft && paid > 0 ? <Row l="Balance Due" v={formatCurrency(due)} mono bold tone={due > 0.5 ? colors.error : colors.onSurface} /> : null}
        </View>

        {/* Payments */}
        <Text style={s.sec}>PAYMENTS · {pays.length || (autoApplied >= 1 ? "Auto-applied" : "None yet")}</Text>
        {pays.length || autoApplied >= 1 ? (
        <View style={s.card}>
          {pays.length === 0 ? null : (
            pays.map((p, i) => (
              <View key={p.id} style={[s.item, i > 0 && s.divTop]} testID={`inv-pay-${p.id}`}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.itemName}>{d8(p.date)}</Text>
                  <Text style={s.itemMeta} numberOfLines={1}>{[p.method, p.receiptNo ? `#${String(p.receiptNo).replace(/^#+/, "")}` : ""].filter(Boolean).join(" · ") || "Payment"}</Text>
                </View>
                <Text style={[s.itemAmt, { color: colors.success }]}>{formatCurrency(Number(p.amount) || 0)}</Text>
              </View>
            ))
          )}
          {autoApplied >= 1 ? (
            <Text style={[s.itemMeta, s.divTop, { paddingTop: spacing.sm }]} testID="inv-auto-applied">
              {formatCurrency(autoApplied)} auto-applied from other receipts of this customer (oldest invoice first).
            </Text>
          ) : null}
        </View>
        ) : null}

        {/* Credit notes */}
        {!bos && !draft ? (
          <>
            <Text style={s.sec}>CREDIT NOTES · {cns.length}</Text>
            <View style={s.card} testID="inv-cn-card">
              {cns.map((c, i) => {
                const t = c.status === "cancelled"
                  ? { t: "Void", bg: colors.surfaceTertiary, fg: colors.onSurfaceTertiary }
                  : c.refunded
                    ? { t: "Refunded", bg: colors.brandTertiary, fg: colors.brandPrimary }
                    : { t: "Applied", bg: colors.successBg, fg: colors.success };
                return (
                  <Pressable key={c.id} onPress={() => setCnOpen(true)} style={[s.item, i > 0 && s.divTop]} testID={`inv-cn-${c.id}`}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={s.inline}>
                        <Text style={s.itemName}>{c.number}</Text>
                        <View style={[s.chipSm, { backgroundColor: t.bg }]}>
                          <Text style={[s.chipSmText, { color: t.fg }]}>{t.t}</Text>
                        </View>
                      </View>
                      <Text style={s.itemMeta} numberOfLines={1}>{d8(c.date)} · {CREDIT_REASONS[c.reason] || "Credit"}</Text>
                    </View>
                    <Text style={[s.itemAmt, c.status === "cancelled" && s.strike]}>{formatCurrency(Number(c.total) || 0)}</Text>
                  </Pressable>
                );
              })}
              {!rec.voided && canManage ? (
                <Pressable testID="inv-cn-new" onPress={() => router.push(`/credit-note?invoiceId=${rec.id}` as any)} style={[s.link, cns.length > 0 && s.divTop]}>
                  <Ionicons name="add" size={18} color={colors.brandPrimary} />
                  <Text style={s.linkText}>Create Credit Note</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        ) : null}

        {/* E-Way Bill */}
        {ewb && ewb.key !== "not_required" ? (
          <>
            <Text style={s.sec}>E-WAY BILL</Text>
            <Pressable testID="inv-ewb-card" onPress={() => router.push(`/eway-bill?invoiceId=${rec.id}` as any)} style={({ pressed }) => [s.card, s.item, pressed && { opacity: 0.85 }]}>
              <Ionicons name="car-outline" size={22} color={ewb.color} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[s.itemName, { color: ewb.color }]}>{ewb.label}</Text>
                <Text style={s.itemMeta} numberOfLines={1}>
                  {rec.ewb?.number ? `EWB ${rec.ewb.number}${rec.ewb.validUntil ? ` · valid till ${d8(rec.ewb.validUntil)}` : ""}` : "Tap to create the E-Way Bill"}
                </Text>
              </View>
              <Text style={s.linkText}>{rec.ewb?.number ? "View" : "Create"}</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>

      {/* Sticky footer */}
      {!rec.voided && !draft ? (
        <View style={[s.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          {due > 0.5 && rec.customerId ? (
            <Pressable testID="inv-record-payment" onPress={recordPay} style={({ pressed }) => [s.primary, pressed && { opacity: 0.85 }]}>
              <Ionicons name="cash-outline" size={18} color={colors.onBrand} />
              <Text style={s.primaryText}>Record Payment · {formatCurrency(due)}</Text>
            </Pressable>
          ) : (
            <View style={s.paidBar} testID="inv-paid-full">
              <Ionicons name="checkmark-circle" size={18} color={colors.success} />
              <Text style={[s.primaryText, { color: colors.success }]}>Paid in full</Text>
            </View>
          )}
        </View>
      ) : null}

      <QuotePreviewModal html={html} title={formatInvNo(rec.number)} onClose={() => setHtml(null)} onShare={share} />
      <CreditNotesSheet invoice={cnOpen ? rec : null} onClose={() => setCnOpen(false)} onChanged={load} canManage={canManage} />
      <ActionSheet testID="inv-menu" visible={menuOpen} onClose={() => setMenuOpen(false)} title={formatInvNo(rec.number)} subtitle={rec.billToName}
        actions={menu.map((a) => ({ ...a, onPress: () => { setMenuOpen(false); setTimeout(a.onPress, 250); } }))} />
      <InvoiceAttachmentsSheet
        visible={attOpen}
        onClose={() => setAttOpen(false)}
        title={`${formatInvNo(rec.number)} · ${rec.billToName}`}
        loadPhotos={invoiceLoadPhotos(rec, trips)}
        manual={rec.attachments || []}
        canEdit={isOwner}
        onChange={async (next) => {
          const updated = { ...rec, attachments: next };
          setRec(updated);
          try {
            await saveQuote(updated);
          } catch (e: any) {
            toast.show(e?.message || "Couldn't save the photo", "error");
          }
        }}
        onShare={(photos) =>
          sharePodPhotos({ heading: `${formatInvNo(rec.number)} · ${rec.billToName}`, photos, filename: docFileName(biz?.name || "", rec.billToName, "POD", formatInvNo(rec.number)) }).catch((e: any) =>
            toast.show(e?.message || "Failed to share", "error"),
          )
        }
      />
      <VoidInvoiceSheet
        rec={voidOpen ? rec : null}
        onClose={() => setVoidOpen(false)}
        onConfirm={async (r, reason) => {
          setVoidOpen(false);
          try {
            await voidInvoice(r.id, reason, me?.id);
            toast.success(`${formatInvNo(r.number)} voided`);
          } catch (e: any) {
            toast.show(e?.message || "Couldn't void the invoice", "error");
          }
          load();
        }}
      />
    </View>
  );
}

function Accordion({ title, children, style, testID }: { title: string; children: React.ReactNode; style?: any; testID?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={[s.card, s.accCard, style]}>
      <Pressable testID={testID} onPress={() => setOpen((o) => !o)} style={s.accHead} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Text style={s.accTitle}>{title}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? <View style={s.accBody}>{children}</View> : null}
    </View>
  );
}

function Row({ l, v, mono, bold, tone }: { l: string; v: string; mono?: boolean; bold?: boolean; tone?: string }) {
  return (
    <View style={s.row}>
      <Text style={s.rowL}>{l}</Text>
      <Text style={[s.rowV, mono && { fontFamily: monoFont }, bold && { fontWeight: "800" }, tone ? { color: tone } : null]} numberOfLines={1}>
        {v}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.surfaceSecondary },
  loading: { textAlign: "center", color: colors.muted, marginTop: spacing.xl },
  body: { padding: spacing.lg },
  card: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.divider, padding: spacing.md },
  chip: { alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 3, borderRadius: radius.pill },
  chipText: { fontSize: 12, fontWeight: "800" },
  heroAmt: { fontFamily: monoFont, fontSize: 30, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  hero: { backgroundColor: colors.brandTertiary, borderColor: colors.brandSecondary, padding: spacing.lg },
  heroTop: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  heroLblRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: spacing.md },
  attBtn: { minWidth: 44, height: 36, paddingHorizontal: 10, borderRadius: radius.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.brandSecondary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2 },
  attCount: { fontSize: 12, fontWeight: "800", color: colors.brand },
  accCard: { paddingVertical: 0 },
  accHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 48 },
  accTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  accBody: { paddingBottom: spacing.md, borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.sm },
  addrName: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  addrText: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2, lineHeight: 19 },
  addrMuted: { fontSize: 13, color: colors.muted, marginTop: 2 },
  itemHdr: { flexDirection: "row", justifyContent: "space-between", paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.divider },
  itemHdrText: { fontSize: 12, fontWeight: "700", color: colors.muted },
  itemTop: { alignItems: "flex-start", paddingVertical: 10 },
  strike: { textDecorationLine: "line-through", color: colors.muted },
  heroSub: { fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  custLink: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 4, minHeight: 32 },
  custText: { flexShrink: 1, fontSize: 16, fontWeight: "800", color: colors.brand },
  heroLbl: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  hdrBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  itemQty: { fontFamily: monoFont, fontSize: 13, color: colors.onSurfaceSecondary, marginTop: 2 },
  actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  act: { flex: 1, height: 56, borderRadius: 12, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.surface, alignItems: "center", justifyContent: "center", gap: 3 },
  actText: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  sec: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.6, marginTop: 20, marginBottom: spacing.sm },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.md, paddingVertical: 5 },
  rowL: { fontSize: 13, color: colors.onSurfaceSecondary },
  rowV: { fontSize: 14, fontWeight: "600", color: colors.onSurface, flexShrink: 1, textAlign: "right" },
  item: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 8 },
  divTop: { borderTopWidth: 1, borderTopColor: colors.divider },
  inline: { flexDirection: "row", alignItems: "center", gap: 6 },
  itemName: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  itemMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  itemAmt: { fontFamily: monoFont, fontSize: 15, fontWeight: "700", color: colors.onSurface },
  totLbl: { fontSize: 15, fontWeight: "800", color: colors.onSurface },
  totVal: { fontFamily: monoFont, fontSize: 17, fontWeight: "800", color: colors.brandPrimary },
  chipSm: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill },
  chipSmText: { fontSize: 11, fontWeight: "800" },
  link: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4, minHeight: 44, marginTop: 2 },
  linkText: { fontSize: 14, fontWeight: "700", color: colors.brandPrimary },
  footer: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider },
  primary: { height: 44, borderRadius: 12, backgroundColor: colors.brand, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  paidBar: { height: 44, borderRadius: 12, backgroundColor: colors.successBg, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  primaryText: { fontSize: 15, fontWeight: "800", color: colors.onBrand },
});
