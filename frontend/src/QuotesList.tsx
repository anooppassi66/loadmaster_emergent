import { SegmentTabs } from "./SegmentTabs";
import { FabPressable } from "./FabPressable";
import { SearchBar } from "./SearchBar";
import { appAlert } from "./ActionPopup";
import { formatDateTime } from "./dateFormat";
import { PrimaryFab, useFabCollapse } from "./PrimaryFab";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NewTripHighlight, NEW_TRIP_FLASH_MS, waitCardFadeOut } from "./NewTripHighlight";
import { takeNewTrip } from "./newTripFlash";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { DocPreviewFrame, fitHtmlToScreen, zoomableWebViewProps } from "./DocPreviewFrame";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import { useSafeAreaInsets } from "./safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { WebView } from "react-native-webview";
import { cacheGstLock, countInvoicedTrips, creditNotesAsPayments, deleteQuote, formatCurrency, formatDate, formatInvNo, getAllCustomerBalances, getMyAdminScope, gstLockedMessage, isDraftInvoice, listCreditNotes, listCustomers, listPayments, listQuotes, listTrips, saveQuote, voidInvoice } from "./store";
import { CreditNotesSheet } from "./CreditNotesSheet";
import { CreditNoteListRow } from "./CreditNoteListRow";
import { PreviewFooterActions } from "./PreviewFooterActions";
import { computeDebitStatus, type DebitStatus } from "./ledgerStatus";
import { ActionSheet } from "./ActionSheet";
import { FabSpeedDial } from "./FabSpeedDial";
import { VoidInvoiceSheet } from "./VoidInvoiceSheet";
import { InvoiceMetaTiles } from "./InvoiceMetaTiles";
import { hasRoleAtLeast, useAuth } from "./auth";
import type { CreditNote, QuoteRecord, QuoteStatus, Trip } from "./types";
import { InvoiceAttachmentsSheet, invoiceAttachmentCount, invoiceLoadPhotos } from "./InvoiceAttachmentsSheet";
import { ewbRequired, ewbStatus, setEwbRules } from "./ewayBill";
import { InvoiceListRow } from "./InvoiceListRow";
import { ScreenHeader } from "./ScreenHeader";
import { apiGetBusinessSettings } from "./api";
import { bizFixRoute, missingBizFields, ownerBrandName } from "./bizDetails";
import {
  buildQuoteHTML,
  buildQuoteSummary,
  docFileName,
  printPdf,
  sharePdf,
  sharePodPhotos,
  shareToWhatsApp,
} from "./pdf";
import { colors, listCard, monoFont, radius, spacing } from "./theme";
import { useToast } from "./Toast";
import { useSyncedLoader } from "./sync";

const CARD_VIEW_KEY = "lm.invoiceCardView";

type Tab = "all" | "quote" | "invoice";
/** Invoices page filter — payment status computed from the ledger. */
type PayFilter = "all" | "draft" | "unpaid" | "overdue" | "partial" | "paid" | "void" | "ewb" | "cn";
type SortKey = "created_desc" | "date_desc" | "date_asc" | "amt_desc" | "amt_asc" | "due" | "cust";
const SORTS: { key: SortKey; label: string }[] = [
  { key: "created_desc", label: "Recently Created (default)" },
  { key: "date_desc", label: "Date — Newest first" },
  { key: "date_asc", label: "Date — Oldest first" },
  { key: "amt_desc", label: "Amount — High to Low" },
  { key: "amt_asc", label: "Amount — Low to High" },
  { key: "due", label: "Due Date" },
  { key: "cust", label: "Customer Name (A–Z)" },
];

const todayKey = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
};

/**
 * Shared Quotes/Invoices list screen.
 * - `fixedType` undefined → combined "Quotes & Invoices" view with tabs.
 * - `fixedType: "quote"`   → Quotes-only page with a Create Quote button.
 * - `fixedType: "invoice"` → Invoices-only page with a Create Invoice button.
 */
export function QuotesList({
  fixedType,
  initialKind = "all",
}: {
  fixedType?: "quote" | "invoice";
  /** Opens pre-filtered to Tax Invoices or Bills of Supply (Home summary boxes). */
  initialKind?: "all" | "tax" | "bos";
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Narrow phones: Preview button collapses to an icon so amounts never squeeze.
  const winW = useWindowDimensions().width;
  const amtSize = { fontSize: winW < 360 ? 14 : winW < 400 ? 15 : 16 };
  const toast = useToast();
  const [items, setItems] = useState<QuoteRecord[]>([]);
  const [tab, setTab] = useState<Tab>("all");
  const [statusFilter, setStatusFilter] = useState<QuoteStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [biz, setBiz] = useState({
    name: "",
    address:
      "",
    gstin: "",
    phone: "",
    email: "",
    logo: undefined as string | undefined,
    bankName: "",
    bankAccountHolder: "",
    bankAccountNumber: "",
    bankIfsc: "",
    bankBranch: "",
    signature: undefined as string | undefined,
  });
  const [bizMissing, setBizMissing] = useState<string[]>([]);
  const [bizLoaded, setBizLoaded] = useState(false);
  // Invoice id → payment status, computed with the same FIFO allocation as
  // the Customer Ledger so both pages always agree.
  const [payStatus, setPayStatus] = useState<Map<string, DebitStatus>>(new Map());
  const [payFilter, setPayFilter] = useState<PayFilter>("all");
  // Invoices page: Tax Invoice vs Bill of Supply filter + "+ New" chooser.
  const [kindFilter, setKindFilter] = useState<"all" | "tax" | "bos">(initialKind);
  const [newOpen, setNewOpen] = useState(false);
  const fab = useFabCollapse();
  const [moreOpen, setMoreOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("created_desc");
  const [bizGst, setBizGst] = useState(true);
  const [menuRec, setMenuRec] = useState<QuoteRecord | null>(null);
  // Draft invoice tap → compact sheet: Mark & Send / Edit / Preview / Delete.
  const [draftRec, setDraftRec] = useState<QuoteRecord | null>(null);
  const [voidRec, setVoidRec] = useState<QuoteRecord | null>(null);
  const [allTrips, setAllTrips] = useState<Trip[]>([]);
  const [attRec, setAttRec] = useState<QuoteRecord | null>(null);
  // Invoice id → active credit-note total (Credit Note Phase 1).
  const [credited, setCredited] = useState<Map<string, number>>(new Map());
  const [creditedNet, setCreditedNet] = useState<Map<string, number>>(new Map());
  // Compact cards by default; one card expands on tap. "Detailed" opens all.
  const [detailed, setDetailed] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Shared card animation: fade-in on add/convert/Draft→Sent, fade-out on delete.
  const [flashId, setFlashId] = useState<string | null>(null);
  const [fadingId, setFadingId] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const flashRow = useCallback((rid: string) => {
    setFlashId(rid);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId((c) => (c === rid ? null : c)), NEW_TRIP_FLASH_MS + 500);
  }, []);
  useEffect(() => {
    AsyncStorage.getItem(CARD_VIEW_KEY).then((v) => setDetailed(v === "detailed"));
  }, []);
  const setDetailedMode = (on: boolean) => {
    setDetailed(on);
    setExpandedId(null);
    AsyncStorage.setItem(CARD_VIEW_KEY, on ? "detailed" : "compact");
  };
  const [cnRec, setCnRec] = useState<QuoteRecord | null>(null);
  // Every credit note (incl. cancelled) for the "Credit Notes" filter.
  const [allCns, setAllCns] = useState<CreditNote[]>([]);
  // For the invoice PDF: CNs per invoice + customer advance balance.
  const [creditList, setCreditList] = useState<Map<string, { number: string; amount: number }[]>>(new Map());
  const [custCredit, setCustCredit] = useState<Map<string, number>>(new Map());
  const { user: me } = useAuth();
  const canAttach = hasRoleAtLeast(me?.role, "admin");

  const saveAttachments = async (rec: QuoteRecord, next: string[]) => {
    const updated = { ...rec, attachments: next };
    setAttRec(updated);
    setItems((list) => list.map((q) => (q.id === rec.id ? updated : q)));
    try {
      await saveQuote(updated);
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save the photo", "error");
    }
  };

  const load = useCallback(async () => {
    const list = await listQuotes({ includeVoid: true, includeDraft: true });
    setItems(list);
    try {
      const [custs, trips, rawPays, cns, bals, cnsAll] = await Promise.all([
        listCustomers(),
        listTrips(),
        listPayments(),
        listCreditNotes(),
        getAllCustomerBalances(),
        listCreditNotes({ includeCancelled: true }),
      ]);
      setAllCns([...cnsAll].sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.number || "").localeCompare(a.number || "", undefined, { numeric: true })));
      const cMap = new Map<string, number>();
      const nMap = new Map<string, number>();
      const cList = new Map<string, { number: string; amount: number }[]>();
      for (const c of cns) {
        cMap.set(c.invoiceId, +((cMap.get(c.invoiceId) || 0) + (Number(c.total) || 0)).toFixed(2));
        const net = +((Number(c.total) || 0) - (Number(c.refunded) || 0)).toFixed(2);
        // Card ledger uses the same net credit as the balance (refunds excluded).
        if (c.status !== "cancelled") nMap.set(c.invoiceId, +((nMap.get(c.invoiceId) || 0) + net).toFixed(2));
        cList.set(c.invoiceId, [...(cList.get(c.invoiceId) || []), { number: c.number, amount: net }]);
      }
      setCredited(cMap);
      setCreditedNet(nMap);
      setCreditList(cList);
      setCustCredit(new Map(bals.filter((b) => b.net < 0).map((b) => [b.customer.id, +(-b.net).toFixed(2)])));
      // Credit notes settle their invoice like a linked payment.
      const pays = [...rawPays, ...creditNotesAsPayments(cns, list.filter((q) => !q.voided && !isDraftInvoice(q)))];
      setAllTrips(trips);
      const day = todayKey();
      const all = new Map<string, DebitStatus>();
      for (const c of custs) {
        const inv = list.filter((q) => q.documentType === "invoice" && !q.voided && !isDraftInvoice(q) && q.customerId === c.id);
        if (!inv.length) continue;
        computeDebitStatus(
          c,
          trips.filter((t) => t.customerId === c.id),
          pays.filter((p) => p.customerId === c.id),
          inv,
          day,
        ).forEach((v, k) => all.set(k, v));
      }
      setPayStatus(all);
    } catch {
      /* keep last known statuses */
    }
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      cacheGstLock((s as any).gstLockedUntil);
      // Super Admin "All Tenants" view has no single business → no banner.
      setBizMissing(scope ? missingBizFields(s) : []);
      setBizLoaded(true);
      setBizGst(s.gstRegistered !== false);
      setEwbRules(s as any);
      const brand = await ownerBrandName(s.businessName);
      setBiz((b) => ({
        name: brand || b.name,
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
      }));
    } catch {
      /* offline */
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      // Freshly created / converted invoice → same fade-in as Trip cards.
      const fresh = takeNewTrip();
      if (fresh) flashRow(fresh);
      load();
    }, [load, flashRow]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  // Effective type filter: the dedicated pages pin the type, the combined
  // page follows whichever tab the user tapped.
  const effectiveType: Tab = fixedType ?? tab;
  const typeCount = useMemo(
    () =>
      fixedType
        ? items.filter((it) => it.documentType === fixedType).length
        : items.length,
    [items, fixedType],
  );

  // Zoho-style summary strip: balance due on all live invoices + overdue part.
  const invSummary = useMemo(() => {
    let out = 0;
    let over = 0;
    let overN = 0;
    for (const it of items) {
      if (it.documentType !== "invoice" || it.voided || isDraftInvoice(it)) continue;
      const ps = payStatus.get(it.id);
      const due = ps ? ps.due : it.status === "paid" ? 0 : Number(it.total) || 0;
      if (due <= 0.5) continue;
      out += due;
      if (ps?.tone === "overdue") {
        over += due;
        overN++;
      }
    }
    return { out, over, overN };
  }, [items, payStatus]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = items.filter((it) => {
      if (effectiveType !== "all" && it.documentType !== effectiveType)
        return false;
      if (fixedType === "invoice") {
        if (kindFilter === "bos" && !it.billOfSupply) return false;
        if (kindFilter === "tax" && it.billOfSupply) return false;
        if (payFilter === "void") return !!it.voided;
        if (payFilter === "draft") return !it.voided && isDraftInvoice(it);
        if (payFilter === "ewb") {
          const k = ewbStatus(it)?.key;
          const redo = k === "cancelled" && ewbRequired(it);
          if (k !== "pending" && k !== "expiring" && k !== "expired" && !redo) return false;
        } else if (payFilter !== "all") {
          if (it.voided || isDraftInvoice(it)) return false;
          const ps = payStatus.get(it.id);
          if (payFilter === "overdue") {
            if (ps?.tone !== "overdue") return false;
          } else {
            const tone = ps
              ? ps.tone === "paid" ? "paid" : ps.tone === "partial" ? "partial" : "unpaid"
              : it.status === "paid" ? "paid" : "unpaid";
            // Unpaid (Zoho-style) = anything with a balance due, incl. partially paid.
            if (payFilter === "unpaid" ? tone === "paid" : tone !== payFilter) return false;
          }
        }
      } else {
        const st = (it.status as QuoteStatus) || "draft";
        if (statusFilter !== "all" && st !== statusFilter) return false;
      }
      if (!q) return true;
      return (
        it.number.toLowerCase().includes(q) ||
        formatInvNo(it.number).toLowerCase().includes(q) ||
        it.billToName.toLowerCase().includes(q) ||
        (it.billToGstin || "").toLowerCase().includes(q)
      );
    });
    // Invoices page: unsent drafts are pinned to the top so they're never lost.
    if (fixedType !== "invoice") return out;
    {
      const amt = (r: QuoteRecord) => Number(r.total) || 0;
      const cmp: Record<SortKey, (a: QuoteRecord, b: QuoteRecord) => number> = {
        // Latest created entry first (any bill type: Tax Invoice, BOS, …).
        created_desc: (a, b) =>
          (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || "") ||
          (b.number || "").localeCompare(a.number || "", undefined, { numeric: true }),
        date_desc: (a, b) => (b.date || "").localeCompare(a.date || "") || (b.number || "").localeCompare(a.number || "", undefined, { numeric: true }),
        date_asc: (a, b) => (a.date || "").localeCompare(b.date || "") || (a.number || "").localeCompare(b.number || "", undefined, { numeric: true }),
        amt_desc: (a, b) => amt(b) - amt(a),
        amt_asc: (a, b) => amt(a) - amt(b),
        due: (a, b) => (a.dueDate || a.date || "").localeCompare(b.dueDate || b.date || ""),
        cust: (a, b) => (a.billToName || "").localeCompare(b.billToName || ""),
      };
      out.sort(cmp[sortKey]);
    }
    return [...out.filter(isDraftInvoice), ...out.filter((x) => !isDraftInvoice(x))];
  }, [items, effectiveType, statusFilter, query, fixedType, payFilter, payStatus, kindFilter, sortKey]);

  const cnFiltered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allCns;
    return allCns.filter(
      (c) =>
        (c.number || "").toLowerCase().includes(q) ||
        (c.billToName || "").toLowerCase().includes(q) ||
        (c.invoiceNumber || "").toLowerCase().includes(q) ||
        formatInvNo(c.invoiceNumber || "").toLowerCase().includes(q),
    );
  }, [allCns, query]);

  /** Details required before a draft can be sent to the customer. */
  const draftIssues = (rec: QuoteRecord): string[] => {
    const out: string[] = [];
    if (!rec.customerId && !(rec.billToName || "").trim()) out.push("Customer");
    if (!(rec.number || "").trim()) out.push("Invoice number");
    if (!rec.date) out.push("Invoice date");
    const goodItems = (rec.items || []).filter((it) => (Number(it.qty) || 0) > 0 && (Number(it.rate) || 0) > 0);
    if (!goodItems.length || goodItems.length !== (rec.items || []).length) out.push("Items (quantity & rate above 0)");
    if (!rec.billOfSupply && bizLoaded && !biz.gstin.trim()) out.push("Your business GSTIN");
    return out;
  };
  /** Runs `then` only if the draft is complete; otherwise asks to fix it. */
  const ensureReady = (rec: QuoteRecord, then: () => void) => {
    const issues = draftIssues(rec);
    if (!issues.length) return then();
    const bizOnly = issues.length === 1 && issues[0] === "Your business GSTIN";
    appAlert("Fill these details first", `Before sending ${formatInvNo(rec.number)}:\n• ${issues.join("\n• ")}`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Edit now",
        onPress: () => router.push(bizOnly ? bizFixRoute(["GSTIN"]) : (`/quote?editId=${rec.id}` as any)),
      },
    ]);
  };

  // All-time due across live invoices (header subtitle).
  const totalDue = useMemo(() => {
    let d = 0;
    for (const it of items) {
      if (it.documentType !== "invoice" || it.voided || isDraftInvoice(it)) continue;
      const ps = payStatus.get(it.id);
      d += ps ? ps.due : it.status === "paid" ? 0 : Number(it.total) || 0;
    }
    return d;
  }, [items, payStatus]);

  const buildInput = (rec: QuoteRecord) => ({
    documentType: rec.documentType,
    billOfSupply: !!rec.billOfSupply,
    quoteNumber: rec.number,
    quoteDate: rec.date,
    poNumber: rec.poNumber || undefined,
    dueDate: rec.dueDate || undefined,
    expiryDate: rec.documentType !== "invoice" ? rec.expiryDate || undefined : undefined,
    // Quote for a non-GST customer → no tax lines (same as the form PDF).
    noTax: rec.documentType !== "invoice" && !(rec.billToGstin || "").trim(),
    amountPaid: rec.documentType === "invoice" ? payStatus.get(rec.id)?.paid : undefined,
    // Credits applied to this invoice never exceed what's been settled on it.
    credits: rec.documentType === "invoice"
      ? (() => {
          let left = payStatus.get(rec.id)?.paid || 0;
          return (creditList.get(rec.id) || []).map((c) => {
            const a = Math.min(c.amount, left);
            left -= a;
            return { number: c.number, amount: +a.toFixed(2) };
          });
        })()
      : undefined,
    creditBalance: rec.documentType === "invoice" && rec.customerId ? custCredit.get(rec.customerId) : undefined,
    voided: !!rec.voided,
    business: biz,
    billTo: { name: rec.billToLegalName || rec.billToName, gstin: rec.billToGstin || undefined },
    placeOfSupply: rec.placeOfSupply,
    items: rec.items.map((it) => ({
      name: it.name,
      description: it.description,
      hsn: it.hsn,
      qty: it.qty,
      rate: it.rate,
      cgstPct: it.cgstPct,
      sgstPct: it.sgstPct,
      igstPct: it.igstPct,
    })),
    notes: rec.notes,
  });

  const openPdf = async (rec: QuoteRecord) => {
    try {
      const html = buildQuoteHTML(buildInput(rec));
      await sharePdf(
        html,
        docFileName(biz.name, rec.billToName, "GST-Invoice", rec.number),
      );
    } catch (e: any) {
      toast.show(e?.message || "Failed to open PDF", "error");
    }
  };
  // Kept for future re-use; currently not shown in the row actions
  void openPdf;

  /** In-app preview modal — opens the exact invoice/quote document without
      leaving the list. */
  const [preview, setPreview] = useState<{ open: boolean; html: string; rec?: QuoteRecord }>({
    open: false,
    html: "",
  });
  const showVoidInfo = (rec: QuoteRecord) => {
    const when = rec.voidedAt
      ? formatDateTime(rec.voidedAt)
      : "—";
    appAlert(
      `${formatInvNo(rec.number)} is VOID`,
      [
        `Void Date: ${when}`,
        `Reason: ${rec.voidReason || "—"}`,
        `Customer: ${rec.billToName || "—"}`,
        `Invoice Date: ${formatDate(rec.date + "T00:00:00")}`,
        `Original Amount: ${formatCurrency(Number(rec.total) || 0)}`,
        "This invoice is kept for the record and excluded from all totals.",
      ].join("\n"),
      [{ text: "OK" }],
    );
  };

  const openPreview = (rec: QuoteRecord) => {
    setPreview({ open: true, html: buildQuoteHTML(buildInput(rec)), rec });
  };

  /** Print one invoice — read-only: never touches status, payments or GST. */
  const printDoc = async (rec: QuoteRecord) => {
    try {
      await printPdf(
        buildQuoteHTML(buildInput(rec)),
        docFileName(biz.name, rec.billToName, rec.documentType === "invoice" ? "GST-Invoice" : "Quote", rec.number),
      );
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };

  const shareWa = async (rec: QuoteRecord) => {
    if (isDraftInvoice(rec) && draftIssues(rec).length) return ensureReady(rec, () => {});
    try {
      const inp = buildInput(rec);
      const html = buildQuoteHTML(inp);
      const summary = buildQuoteSummary(inp);
      await shareToWhatsApp({
        html,
        summary,
        filename: docFileName(biz.name, rec.billToName, "GST-Invoice", rec.number),
      });
      // Sharing a draft invoice with the customer = it has been sent.
      if (isDraftInvoice(rec)) await markSent(rec);
    } catch (e: any) {
      toast.show(e?.message || "Failed to share", "error");
    }
  };

  const markSent = async (rec: QuoteRecord) => {
    try {
      await saveQuote({ ...rec, status: "sent" });
      toast.success(`${formatInvNo(rec.number)} marked as Sent — added to customer balance`);
      flashRow(rec.id);
    } catch (e: any) {
      toast.show(e?.message || "Couldn't mark as Sent", "error");
    }
    load();
  };

  /** Invoices without a customer have no ledger payments — paid is set by hand. */
  const setManualPaid = async (rec: QuoteRecord, paid: boolean) => {
    try {
      await saveQuote({ ...rec, status: paid ? "paid" : "sent" });
      toast.success(`${formatInvNo(rec.number)} marked as ${paid ? "Paid" : "Unpaid"}`);
    } catch (e: any) {
      toast.show(e?.message || "Couldn't update status", "error");
    }
    load();
  };

  const cycleStatus = async (rec: QuoteRecord) => {
    // Cycle: draft → sent → paid → draft
    const order: QuoteStatus[] = ["draft", "sent", "paid"];
    const cur = (rec.status as QuoteStatus) || "draft";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    await saveQuote({ ...rec, status: next });
    // update in-place without full reload
    setItems((prev) =>
      prev.map((r) => (r.id === rec.id ? { ...r, status: next } : r)),
    );
    const label =
      rec.documentType === "invoice" && next === "paid" ? "Paid" :
      rec.documentType === "quote" && next === "paid" ? "Accepted" :
      next === "sent" ? "Sent" : "Draft";
    toast.show(`${rec.number} → ${label}`, "success");
  };

  const confirmDelete = async (rec: QuoteRecord) => {
    if (credited.get(rec.id)) {
      appAlert("Credit notes exist", `${formatInvNo(rec.number)} has active credit notes. Cancel them first, then delete the invoice.`, [{ text: "OK" }]);
      return;
    }
    const doAction = async () => {
      setFadingId(rec.id);
      await waitCardFadeOut();
      try {
        await deleteQuote(rec.id);
      } catch (e: any) {
        setFadingId(null);
        appAlert("Credit notes exist", e?.message || "Cancel the credit notes first, then delete the invoice.", [{ text: "OK" }]);
        return;
      }
      toast.success(`${rec.number} deleted`);
      await load();
      setFadingId(null);
    };
    const n = rec.documentType === "invoice" ? await countInvoicedTrips(rec.id) : 0;
    appAlert(
      "Delete this record?",
      `${rec.number}  ${rec.billToName}\n${n ? `The ${n} trip${n > 1 ? "s" : ""} converted into this invoice (and their trip expenses) will also be deleted (on the Customer page too).\n` : ""}This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", instant: true, onPress: doAction },
      ],
    );
  };

  /** ⋮ menu — one consistent rule set per status (invoice WhatsApp sharing
   *  lives in the Preview footer, not here):
   *  Draft: Mark as Sent, Preview, Print, Attachments, Edit, Delete
   *  Sent/Unpaid/Partial: Preview, Ledger, Credit Notes, Print, Attachments, Edit, Void, Delete
   *  Paid: same without Edit (totals locked)
   *  Bill of Supply: Preview, Print, Record Payment, Attachments, Edit Bill, Delete Bill
   *  Void: Ledger, Preview, Print, Attachments, Delete.  Quotes: Print, WhatsApp, Edit, Delete. */
  const menuActions = (rec: QuoteRecord) => {
    const run = (fn: (r: QuoteRecord) => void) => () => {
      setMenuRec(null);
      fn(rec);
    };
    const isInv = rec.documentType === "invoice";
    const draft = isInv && !rec.voided && isDraftInvoice(rec);
    const ps = payStatus.get(rec.id);
    const paid = isInv && !rec.voided && !draft && (ps ? ps.tone === "paid" : rec.status === "paid");
    const ledger = rec.customerId && !draft
      ? [{ key: "ledger", label: "View Customer Ledger", ionicon: "book-outline", tone: "brand" as const, testID: `qh-ledger-${rec.id}`,
          onPress: run((r) => router.push(`/customer/${r.customerId}?highlight=${r.id}`)) }]
      : [];
    const preview = { key: "preview", label: "Preview", ionicon: "eye-outline", tone: "brand" as const, testID: `qh-menu-preview-${rec.id}`, onPress: run(openPreview) };
    const print = { key: "print", label: "Print", ionicon: "print-outline", tone: "brand" as const, testID: `qh-print-${rec.id}`, onPress: run(printDoc) };
    // WhatsApp sharing for invoices lives in the Preview footer ("Share to Customer").
    const wa = { key: "wa", label: "Share on WhatsApp", ionicon: "logo-whatsapp", tone: "success" as const, testID: `qh-wa-${rec.id}`, onPress: run(shareWa) };
    const edit = { key: "edit", label: isInv ? "Edit Invoice" : "Edit Quote", ionicon: "create-outline", tone: "brand" as const, testID: `qh-edit-${rec.id}`,
      onPress: run((r) => router.push(`/quote?editId=${r.id}`)) };
    const del = { key: "delete", label: "Delete", ionicon: "trash-outline", tone: "danger" as const, testID: `qh-delete-${rec.id}`, onPress: run(confirmDelete) };
    const att = { key: "attach", label: "POD / Bill Attachments", ionicon: "attach-outline", tone: "brand" as const, testID: `qh-attach-${rec.id}`, onPress: run(setAttRec) };
    const voidA = me?.role !== "supervisor"
      ? [{ key: "void", label: "Void Invoice", ionicon: "ban-outline", tone: "danger" as const, testID: `qh-void-${rec.id}`,
          onPress: run(async (r) => {
            const lockMsg = await gstLockedMessage(r.date);
            if (lockMsg) return appAlert("GST month locked", lockMsg, [{ text: "OK" }]);
            if (credited.get(r.id))
              appAlert("Credit notes exist", `${formatInvNo(r.number)} has active credit notes. Cancel them first, then void the invoice.`, [{ text: "OK" }]);
            else if (r.ewb?.status === "generated" && ["active", "expiring"].includes(ewbStatus(r)?.key || ""))
              appAlert("E-Way Bill is active", `${formatInvNo(r.number)} has an active E-Way Bill. Cancel the E-Way Bill first (within 24 hours of generation), then void the invoice.`, [{ text: "OK" }]);
            else setVoidRec(r);
          }) }]
      : [];
    // Credit Notes (Admin only) — never on drafts / void invoices.
    const isOwner = me?.role === "admin" || me?.role === "super_admin";
    const cnA = isInv && !rec.voided && !draft && isOwner
      ? [
          { key: "cn-new", label: "Create Credit Note", ionicon: "remove-circle-outline", tone: "brand" as const, testID: `qh-cn-new-${rec.id}`,
            onPress: run((r) => router.push(`/credit-note?invoiceId=${r.id}`)) },
          ...(credited.has(rec.id)
            ? [{ key: "cn-list", label: "View Credit Notes", ionicon: "documents-outline", tone: "brand" as const, testID: `qh-cn-list-${rec.id}`, onPress: run(setCnRec) }]
            : []),
        ]
      : [];
    if (!isInv) return [preview, print, wa, edit, del];
    if (rec.voided) return [...ledger, preview, print, att, del];
    // Bill of Supply — its own menu: no Credit Note, WhatsApp or Void.
    if (rec.billOfSupply && !draft) {
      const due = ps ? ps.due : Number(rec.total) || 0;
      const payA = rec.customerId && due > 0.5
        ? [{ key: "pay", label: "Record Payment", ionicon: "cash-outline", tone: "brand" as const, testID: `qh-pay-${rec.id}`,
            onPress: run((r) => router.push(`/add-payment?customerId=${r.customerId}&amount=${due}&note=${encodeURIComponent(`Bill ${r.number}`)}&invoiceId=${r.id}` as any)) }]
        : [];
      return [preview, print, ...payA, att, { ...edit, label: "Edit Bill" }, { ...del, label: "Delete Bill" }];
    }
    if (draft) {
      const markSentA = { key: "sent", label: "Mark as Sent", ionicon: "send-outline", tone: "brand" as const, testID: `qh-mark-sent-${rec.id}`,
        onPress: run((r) =>
          ensureReady(r, () =>
            appAlert(
              "Mark as Sent?",
              `${formatInvNo(r.number)} will be added to ${r.billToName}'s balance and the GST report.`,
              [
                { text: "Cancel", style: "cancel" },
                { text: "Mark as Sent", onPress: () => markSent(r) },
              ],
            ),
          ),
        ) };
      return [markSentA, preview, print, att, edit, del];
    }
    // No customer → no ledger payments; allow marking paid/unpaid by hand.
    const manual = !rec.customerId && !ps
      ? [{
          key: "manual-paid",
          label: paid ? "Mark as Unpaid" : "Mark as Paid",
          ionicon: paid ? "close-circle-outline" : "checkmark-circle-outline",
          tone: "success" as const,
          testID: `qh-mark-paid-${rec.id}`,
          onPress: run((r) =>
            appAlert(paid ? "Mark as Unpaid?" : "Mark as Paid?", `${formatInvNo(r.number)}  ${r.billToName}`, [
              { text: "Cancel", style: "cancel" },
              { text: paid ? "Mark as Unpaid" : "Mark as Paid", onPress: () => setManualPaid(r, !paid) },
            ]),
          ),
        }]
      : [];
    const ewbA = ewbStatus(rec)
      ? [{ key: "ewb", label: rec.ewb?.number ? "View E-Way Bill" : "Create E-Way Bill", ionicon: "car-outline", tone: "brand" as const, testID: `qh-ewb-${rec.id}`,
          onPress: run((r) => router.push(`/eway-bill?invoiceId=${r.id}` as any)) }]
      : [];
    if (paid) return [preview, ...ledger, ...manual, ...ewbA, ...cnA, print, att, ...voidA, del];
    // Sent / Unpaid / Partially Paid / Overdue → pay this invoice directly.
    const invDue = ps ? ps.due : Number(rec.total) || 0;
    const payInvA = rec.customerId && invDue > 0.5
      ? [{ key: "pay", label: "Record Payment", ionicon: "cash-outline", tone: "success" as const, testID: `qh-pay-${rec.id}`,
          onPress: run((r) => router.push(`/add-payment?customerId=${r.customerId}&amount=${Math.round(invDue * 100) / 100}&note=${encodeURIComponent(`Invoice ${r.number}`)}&invoiceId=${r.id}` as any)) }]
      : [];
    return [...payInvA, preview, ...ledger, ...manual, ...ewbA, ...cnA, print, att, edit, ...voidA, del];
  };

  const title =
    fixedType === "quote"
      ? "Quotes"
      : fixedType === "invoice"
        ? "Invoices"
        : "Quotes & Invoices";
  // Create route for this page: dedicated pages jump straight to their
  // own type; the combined page keeps both header buttons.
  const createRoute =
    fixedType === "invoice" ? "/quote?type=invoice" : "/quote";

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceHome }}>
      <ScreenHeader
        title={title}
        subtitle={
          fixedType === "invoice" && payFilter === "cn"
            ? `${allCns.length} credit notes`
            : fixedType === "invoice" && (payFilter !== "all" || kindFilter !== "all" || query.trim())
              ? `${filtered.length} of ${typeCount} records`
              : fixedType === "invoice"
                ? typeCount > 0
                  ? totalDue > 0.5
                    ? `₹${Math.round(totalDue).toLocaleString("en-IN")} due`
                    : `${typeCount} invoice${typeCount === 1 ? "" : "s"}`
                  : undefined
                : `${typeCount} saved records`
        }
        right={
          <View style={styles.headerBtnRow}>
            {fixedType === "invoice" ? (
              <Pressable
                testID="qh-search-toggle"
                onPress={() => {
                  if (searchOpen) setQuery("");
                  setSearchOpen(!searchOpen);
                }}
                hitSlop={8}
                style={styles.headerIconBtn}
                accessibilityLabel={searchOpen ? "Close search" : "Search invoices"}
              >
                <Ionicons name={searchOpen ? "close" : "search"} size={20} color="#fff" />
              </Pressable>
            ) : null}
            {fixedType !== "quote" && fixedType !== "invoice" ? (
              <Pressable
                testID="qh-new-invoice"
                onPress={() => router.push("/quote?type=invoice")}
                hitSlop={8}
                style={styles.headerInvBtn}
              >
                <Ionicons name="receipt-outline" size={16} color="#fff" />
                <Text style={styles.headerNewBtnText}>Invoice</Text>
              </Pressable>
            ) : null}
          </View>
        }
      />
      <View style={[styles.filters, fixedType === "invoice" && styles.filtersInv]}>
        {fixedType === "invoice" && !searchOpen ? null : (
        <SearchBar
          testID="qh-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search number, customer, GSTIN"
          autoCapitalize="none"
          autoFocus={fixedType === "invoice"}
          style={[{ marginBottom: 4 }, fixedType === "invoice" && { marginTop: spacing.sm }]}
        />
        )}
        {fixedType ? null : (
          <SegmentTabs<Tab>
            testIDPrefix="qh-tab"
            value={tab}
            onChange={setTab}
            style={{ marginHorizontal: -spacing.lg, marginBottom: -spacing.sm, marginTop: spacing.xs, borderBottomWidth: 0 }}
            tabs={[
              { key: "all", label: "All" },
              { key: "quote", label: "Quotes" },
              { key: "invoice", label: "Invoices" },
            ]}
          />
        )}
        {fixedType === "invoice" ? (
          <>
          <View style={styles.invSumStrip} testID="qh-inv-summary">
            <Pressable
              testID="qh-sum-outstanding"
              onPress={() => {
                setKindFilter("all");
                setPayFilter(payFilter === "unpaid" ? "all" : "unpaid");
              }}
              style={({ pressed }) => [styles.invSumCell, payFilter === "unpaid" && styles.invSumCellOn, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.invSumLbl}>Outstanding</Text>
              <Text style={styles.invSumVal} numberOfLines={1} adjustsFontSizeToFit>{formatCurrency(Math.round(invSummary.out)).replace(/\.00$/, "")}</Text>
            </Pressable>
            <Pressable
              testID="qh-sum-overdue"
              onPress={() => {
                setKindFilter("all");
                setPayFilter(payFilter === "overdue" ? "all" : "overdue");
              }}
              style={({ pressed }) => [styles.invSumCell, payFilter === "overdue" && styles.invSumCellOn, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.invSumLbl}>Overdue{invSummary.overN ? ` · ${invSummary.overN}` : ""}</Text>
              <Text style={[styles.invSumVal, invSummary.over > 0 && { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit>
                {formatCurrency(Math.round(invSummary.over)).replace(/\.00$/, "")}
              </Text>
            </Pressable>
          </View>
          <View style={styles.invTabsBar}>
            <Pressable
              testID="qh-inv-more"
              onPress={() => setMoreOpen(true)}
              hitSlop={6}
              style={styles.invDropdown}
              accessibilityLabel="Choose which invoices to show"
            >
              <Text style={styles.invDropdownText} numberOfLines={1}>
                {kindFilter === "bos"
                  ? "Bills of Supply"
                  : kindFilter === "tax"
                    ? "Tax Invoices"
                    : (
                        {
                          all: "All Invoices",
                          unpaid: "Unpaid",
                          overdue: "Overdue",
                          partial: "Partially Paid",
                          paid: "Paid",
                          draft: "Drafts",
                          void: "Void",
                          ewb: "E-Way Bill Pending",
                          cn: "Credit Notes",
                        } as Record<PayFilter, string>
                      )[payFilter]}
              </Text>
              <Ionicons name="chevron-down" size={16} color={colors.onSurface} />
            </Pressable>
            <View style={{ flex: 1 }} />
            <Pressable testID="qh-inv-sort" onPress={() => setSortOpen(true)} hitSlop={6} style={styles.invIconBtn} accessibilityLabel="Sort">
              <Ionicons name="swap-vertical" size={18} color={colors.onSurface} />
              {sortKey !== "created_desc" ? <View style={styles.invDot} /> : null}
            </Pressable>
          </View>
          </>
        ) : (
        <View style={styles.statusFilterRow}>
          {(["all", "draft", "sent", "paid"] as const).map((s) => (
            <Pressable
              key={s}
              testID={`qh-status-filter-${s}`}
              onPress={() => setStatusFilter(s)}
              style={[
                styles.statusChip,
                statusFilter === s && styles.statusChipActive,
              ]}
            >
              <Text
                style={[
                  styles.statusChipText,
                  statusFilter === s && styles.statusChipTextActive,
                ]}
              >
                {s === "all"
                  ? "All"
                  : s === "paid"
                    ? effectiveType === "quote"
                      ? "Accepted"
                      : "Paid"
                    : s.charAt(0).toUpperCase() + s.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>
        )}
      </View>

      <ScrollView
        onScroll={fab.onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: spacing.lg,
          paddingBottom: insets.bottom + 100,
        }}
      >
        {bizMissing.length > 0 && fixedType !== "quote" ? (
          <View style={styles.bizBanner} testID="qh-biz-banner">
            <Ionicons name="business-outline" size={22} color={colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={styles.bizBannerTitle}>Complete your business details</Text>
              <Text style={styles.bizBannerText}>
                Missing: {bizMissing.join(", ")}. These appear on every invoice header.
              </Text>
            </View>
            <Pressable
              testID="qh-biz-banner-fix"
              onPress={() => router.push(bizFixRoute(bizMissing))}
              hitSlop={6}
              style={styles.bizBannerBtn}
            >
              <Text style={styles.bizBannerBtnText}>Add Now</Text>
            </Pressable>
          </View>
        ) : null}
        {fixedType === "invoice" && payFilter === "cn" ? (
          cnFiltered.length === 0 ? (
            <View style={styles.emptyCard} testID="qh-cn-empty">
              <Ionicons name="return-down-back-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTitle}>{allCns.length === 0 ? "No credit notes yet" : "No credit notes match your search"}</Text>
            </View>
          ) : (
            <View style={styles.invList} testID="qh-cn-list">
              {cnFiltered.map((cn) => (
                <CreditNoteListRow
                  key={cn.id}
                  cn={cn}
                  onPress={() => {
                    const inv = items.find((q) => q.id === cn.invoiceId);
                    if (inv) setCnRec(inv);
                    else toast.show("Original invoice not found for this credit note", "error");
                  }}
                />
              ))}
            </View>
          )
        ) : filtered.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons
              name="receipt-outline"
              size={40}
              color={colors.muted}
            />
            <Text style={styles.emptyTitle}>
              {typeCount === 0
                ? fixedType === "invoice"
                  ? "No invoices yet"
                  : fixedType === "quote"
                    ? "No quotes yet"
                    : "No quotes yet"
                : "No records match your filters"}
            </Text>
            <Text style={styles.emptyText}>
              {typeCount === 0
                ? fixedType === "invoice"
                  ? "Create your first invoice and it will show up here."
                  : fixedType === "quote"
                    ? "Create your first quote and it will show up here."
                    : "Generate your first quote or invoice from Home → Get Quote."
                : "Try adjusting the search or tabs above."}
            </Text>
            {typeCount === 0 ? (
              <Pressable
                testID="qh-create-first"
                onPress={() => router.push(createRoute)}
                style={styles.emptyCta}
              >
                <Ionicons name="add" size={16} color="#fff" />
                <Text style={styles.emptyCtaText}>
                  {fixedType === "invoice" ? "Create Invoice" : "Create Quote"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : (
          <>
          {fixedType === "invoice" ? (
            <View style={styles.invList}>
              {filtered.map((rec) => {
                return (
                  <NewTripHighlight
                    key={rec.id}
                    active={rec.id === flashId}
                    removing={rec.id === fadingId}
                    // Full-width rows: the default top:-8 badge got cut by the
                    // row above / filter bar → sit it inside, bottom-right
                    // (free space beside the status line).
                    badgeStyle={styles.newBadgeInside}
                  >
                    <InvoiceListRow
                      rec={rec}
                      ps={!rec.voided ? payStatus.get(rec.id) : undefined}
                      // No ⋮ — every action lives on Invoice Details; a
                      // draft opens the compact Draft sheet (same as the
                      // Customer page).
                      onPress={() => (isDraftInvoice(rec) && !rec.voided ? setDraftRec(rec) : router.push(`/invoice/${rec.id}` as any))}
                    />
                  </NewTripHighlight>
                );
              })}
            </View>
          ) : null}
          {fixedType === "invoice" ? null : (
          <>
          <View style={styles.viewToggleRow}>
            {(["compact", "detailed"] as const).map((m) => {
              const on = (m === "detailed") === detailed;
              return (
                <Pressable
                  key={m}
                  testID={`qh-view-${m}`}
                  onPress={() => setDetailedMode(m === "detailed")}
                  style={[styles.viewToggleBtn, on && styles.viewToggleOn]}
                  accessibilityState={{ selected: on }}
                >
                  <Ionicons name={m === "compact" ? "reorder-two-outline" : "list-outline"} size={14} color={on ? colors.onSurfaceInverse : colors.onSurfaceSecondary} />
                  <Text style={[styles.viewToggleText, on && styles.viewToggleTextOn]}>{m === "compact" ? "Compact" : "Detailed"}</Text>
                </Pressable>
              );
            })}
          </View>
          {filtered.map((rec) => {
            const isInvoice = rec.documentType === "invoice";
            const status = (rec.status as QuoteStatus) || "draft";
            // Label & colors per status (label differs for quote vs invoice on "paid")
            const statusLabel =
              status === "paid"
                ? isInvoice
                  ? "PAID"
                  : "ACCEPTED"
                : status === "sent"
                  ? "SENT"
                  : "DRAFT";
            const manualColors =
              status === "paid"
                ? { bg: "#DCFCE7", fg: "#166534" }
                : status === "sent"
                  ? { bg: "#FEF3C7", fg: "#92400E" }
                  : { bg: "#E2E8F0", fg: "#475569" };
            // Invoices linked to a customer show the ledger-computed payment
            // status (read-only); others keep the manual Draft/Sent/Paid tag.
            const ps = isInvoice && !rec.voided ? payStatus.get(rec.id) : undefined;
            const isDraft = !rec.voided && isDraftInvoice(rec);
            const statusColors = rec.voided
              ? { bg: "#FEE2E2", fg: "#991B1B" }
              : ps
              ? ps.tone === "paid"
                ? { bg: "#DCFCE7", fg: "#166534" }
                : ps.tone === "partial"
                  ? { bg: "#FEF3C7", fg: "#92400E" }
                  : ps.tone === "overdue"
                    ? { bg: "#FEE2E2", fg: "#991B1B" }
                    : { bg: "#E2E8F0", fg: "#475569" }
              : manualColors;
            // Left accent stripe — status at a glance.
            const stripeColor = rec.voided
              ? colors.borderStrong
              : isDraftInvoice(rec)
                ? colors.muted
              : ps
                ? ps.tone === "paid"
                  ? colors.success
                  : ps.tone === "partial"
                    ? colors.warning
                    : ps.tone === "overdue"
                      ? colors.error
                      : colors.brandPrimary
                : status === "paid"
                  ? colors.success
                  : status === "sent"
                    ? colors.warning
                    : colors.border;
            const open = detailed || expandedId === rec.id;
            return (
              <NewTripHighlight key={rec.id} active={rec.id === flashId} removing={rec.id === fadingId} showBadge={false}>
              <View
                style={[
                  styles.card,
                  !open && styles.cardCompact,
                  isInvoice ? { borderLeftColor: stripeColor } : styles.cardNoStripe,
                ]}
                testID={`qh-row-${rec.id}`}
              >
                {/* Header: avatar · name (link) over number + status · ⋮ */}
                <View style={styles.cardTop}>
                  {open ? (
                  <View style={[styles.avatar, { backgroundColor: statusColors.bg }]}>
                    <Text style={[styles.avatarText, { color: statusColors.fg }]}>
                      {(rec.billToName || "?").trim().charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  ) : null}
                  <View style={styles.headMain}>
                    {rec.customerId ? (
                      <Pressable
                        testID={`qh-cust-link-${rec.id}`}
                        onPress={() => router.push(`/customer/${rec.customerId}?highlight=${rec.id}`)}
                        hitSlop={{ top: 8, bottom: 4, left: 4, right: 8 }}
                        style={[styles.custLink, styles.custTop]}
                        accessibilityRole="link"
                      >
                        <Text style={[styles.rowCust, styles.custLinkText, styles.custTopText]} numberOfLines={1}>
                          {rec.billToName}
                        </Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.brandPrimary} style={styles.custLinkIcon} />
                      </Pressable>
                    ) : (
                      <Text style={[styles.rowCust, styles.custTopText]} numberOfLines={1}>
                        {rec.billToName}
                      </Text>
                    )}
                    <View style={styles.custRow}>
                      <Text style={[styles.rowNumber, styles.rowNumberFull]} testID={`qh-number-${rec.id}`}>
                        {formatInvNo(rec.number)}
                      </Text>
                      {rec.id === flashId ? (
                        <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(300)} style={styles.newPill} testID={`qh-new-pill-${rec.id}`}>
                          <Text style={styles.newPillText}>New</Text>
                        </Animated.View>
                      ) : null}
                      {!open ? (
                        <Text style={styles.compactDate} numberOfLines={1} testID={`qh-compact-date-${rec.id}`}>
                          {formatDate(rec.date + "T00:00:00")}
                        </Text>
                      ) : null}
                      {!fixedType || (isInvoice && rec.billOfSupply) ? (
                        <View style={[styles.badge, { backgroundColor: "#DBEAFE" }]}>
                          <Text style={[styles.badgeText, { color: "#1E40AF" }]}>
                            {isInvoice ? (rec.billOfSupply ? "BOS" : "INVOICE") : "QUOTE"}
                          </Text>
                        </View>
                      ) : null}
                      <Pressable
                        testID={`qh-status-${rec.id}`}
                        // Only quotes cycle by tap. Invoice status changes go
                        // through the ⋮ menu (Mark as Sent / Void) or payments.
                        onPress={rec.voided ? () => showVoidInfo(rec) : isInvoice ? undefined : () => cycleStatus(rec)}
                        disabled={isInvoice && !rec.voided}
                        hitSlop={8}
                        accessibilityLabel={rec.voided ? "Void details" : undefined}
                        style={[
                          styles.statusPill,
                          { backgroundColor: statusColors.bg },
                          isDraft && styles.draftPill,
                        ]}
                      >
                        {(winW < 360 || !open) && !rec.voided ? null : (
                        <Ionicons
                          name={
                            rec.voided
                              ? "ban-outline"
                              : isDraft
                                ? "create-outline"
                                : ps?.tone === "paid"
                                  ? "checkmark-circle-outline"
                                  : "time-outline"
                          }
                          size={13}
                          color={statusColors.fg}
                        />
                        )}
                        <Text style={[styles.statusText, { color: statusColors.fg }]} numberOfLines={1}>
                          {rec.voided ? "VOID" : isDraft ? "DRAFT" : ps ? (!open && ps.tone === "partial" && winW < 400 ? "PARTIAL" : ps.label) : statusLabel}
                        </Text>
                        {rec.voided ? (
                          <Ionicons name="information-circle-outline" size={13} color={statusColors.fg} testID={`qh-void-info-${rec.id}`} />
                        ) : null}
                      </Pressable>
                    </View>
                  </View>
                  <Pressable
                    testID={`qh-more-${rec.id}`}
                    onPress={() => setMenuRec(rec)}
                    style={styles.moreBtn}
                    hitSlop={6}
                    accessibilityLabel="More actions"
                  >
                    <Ionicons name="ellipsis-vertical" size={18} color={colors.onSurface} />
                  </Pressable>
                </View>
                {open ? (
                <>
                {/* Row 2: thin divider, then number (+ doc type when useful) */}
                <View style={styles.custDivider} />
                    <InvoiceMetaTiles
                      testID={`qh-meta-${rec.id}`}
                      dateLabel={isInvoice ? "Invoice Date" : "Quote Date"}
                      date={formatDate(rec.date + "T00:00:00")}
                      gstin={rec.billToGstin || undefined}
                    />

                {/* Line items — same layout as the customer "View Items" list:
                    name / description / qty × rate on the left, amount on the
                    right, a divider under each item, then Items Total + GST. */}
                {rec.items.length > 0 ? (
                  <View
                    style={styles.itemsBlock}
                    testID={`qh-items-${rec.id}`}
                  >
                    {rec.items.map((it, i) => {
                      const gross =
                        (Number(it.qty) || 0) * (Number(it.rate) || 0);
                      return (
                        <View style={styles.itemRow} key={i}>
                          <Text style={styles.itemIdx} testID={`qh-item-${rec.id}-${i}-idx`}>#{i + 1}</Text>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text
                              style={styles.itemName}
                              testID={`qh-item-${rec.id}-${i}-name`}
                            >
                              {it.name || it.description || "Item"}
                            </Text>
                            {it.name && it.description ? (
                              <Text style={styles.itemDesc} testID={`qh-item-${rec.id}-${i}-desc`}>
                                {it.description}
                              </Text>
                            ) : null}
                            <Text style={styles.itemQty}>
                              QTY: {Number(it.qty) || 0} × {formatCurrency(Number(it.rate) || 0)}
                            </Text>
                          </View>
                          <Text
                            style={styles.itemAmt}
                            testID={`qh-item-${rec.id}-${i}-amt`}
                          >
                            {formatCurrency(gross)}
                          </Text>
                        </View>
                      );
                    })}
                    {(() => {
                      const sub = Number(rec.subTotal) || rec.items.reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);
                      const gst = Math.max(0, (Number(rec.total) || 0) - sub);
                      return (
                        <View style={styles.itemsSum} testID={`qh-items-sum-${rec.id}`}>
                          <View style={styles.sumRow}>
                            <Text style={styles.sumLabel} numberOfLines={1}>
                              Items Total
                            </Text>
                            <Text style={styles.sumVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{formatCurrency(sub)}</Text>
                          </View>
                          {rec.billOfSupply ? null : (() => {
                            // Old records may lack the split → halve the GST.
                            const igst = Number(rec.igstAmount) || 0;
                            const cg = Number(rec.cgstAmount) || 0;
                            const sg = Number(rec.sgstAmount) || 0;
                            const split = igst || cg || sg ? null : gst / 2;
                            const rows: [string, number][] = igst
                              ? [["IGST", igst]]
                              : [["CGST", split ?? cg], ["SGST", split ?? sg]];
                            return rows.map(([lbl, v]) => (
                              <View key={lbl} style={styles.sumRow} testID={`qh-${lbl.toLowerCase()}-${rec.id}`}>
                                <Text style={styles.sumLabel} numberOfLines={1}>{lbl}</Text>
                                <Text style={styles.sumVal} numberOfLines={1}>{formatCurrency(v)}</Text>
                              </View>
                            ));
                          })()}
                        </View>
                      );
                    })()}
                  </View>
                ) : null}

                {/* Footer: one right-aligned ledger (Total → CN → Received →
                    Due), then a slim wrapping action row. */}
                <View style={styles.cardFoot}>
                  <View style={styles.amtPanel} testID={`qh-amt-panel-${rec.id}`}>
                    <View style={styles.ledRow}>
                      <Text style={styles.ledLabelStrong} numberOfLines={1}>Grand Total</Text>
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.7}
                        style={[styles.ledValStrong, amtSize, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
                      >
                        {formatCurrency(rec.total)}
                      </Text>
                    </View>
                    {rec.documentType === "invoice" && credited.get(rec.id) ? (
                      <Pressable testID={`qh-cn-chip-${rec.id}`} onPress={() => setCnRec(rec)} hitSlop={{ top: 12, bottom: 12, left: 6, right: 6 }} style={[styles.ledRow, styles.ledTapRow]} accessibilityLabel="Credit notes">
                        <Text style={styles.ledLabelLink} numberOfLines={2}>{winW < 360 ? "Less: CN ›" : "Less: Credit Note ›"}</Text>
                        <Text style={styles.ledValCn} numberOfLines={1}>
                          − {formatCurrency(creditedNet.get(rec.id) || 0)}
                        </Text>
                      </Pressable>
                    ) : null}
                    {(() => {
                      if (isDraft || !ps) return null;
                      // Received = Total − CN − Due (display only; ledger untouched).
                      const received = Math.max(0, (Number(rec.total) || 0) - (creditedNet.get(rec.id) || 0) - (ps.due || 0));
                      return received > 0.005 ? (
                        <View style={styles.ledRow} testID={`qh-received-${rec.id}`}>
                          <Text style={styles.ledLabel} numberOfLines={1}>Received</Text>
                          <Text style={styles.ledValPaid} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                            − {formatCurrency(received)}
                          </Text>
                        </View>
                      ) : null;
                    })()}
                    {isDraft ? (
                      <Text style={styles.notAddedText} numberOfLines={2} testID={`qh-not-added-${rec.id}`}>
                        Not added to balance
                      </Text>
                    ) : ps && ps.tone !== "paid" ? (
                      <View style={[styles.ledRow, styles.ledDueRow]}>
                        <Text style={styles.ledDueLabel} numberOfLines={1}>Balance Due</Text>
                        <Text style={[styles.dueText, amtSize]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} testID={`qh-due-${rec.id}`}>
                          {formatCurrency(ps.due)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <View style={styles.actRow}>
                  {(() => {
                    const es = ewbStatus(rec);
                    return es && es.key !== "not_required" ? (
                      <Pressable
                        testID={`qh-ewb-chip-${rec.id}`}
                        onPress={() => router.push(`/eway-bill?invoiceId=${rec.id}` as any)}
                        hitSlop={6}
                        style={[styles.ewbChip, { backgroundColor: es.bg }]}
                        accessibilityLabel={es.label}
                      >
                        <Ionicons name={es.icon as any} size={14} color={es.color} />
                        <Text style={[styles.ewbChipText, { color: es.color }]}>EWB</Text>
                      </Pressable>
                    ) : null;
                  })()}
                  {(() => {
                    const n = rec.documentType === "invoice" ? invoiceAttachmentCount(rec, allTrips) : 0;
                    return rec.documentType === "invoice" ? (
                      <Pressable
                        testID={`qh-attach-chip-${rec.id}`}
                        onPress={() => setAttRec(rec)}
                        hitSlop={6}
                        style={styles.attChip}
                        accessibilityLabel={`${n} attachments`}
                      >
                        <Ionicons name="attach" size={15} color={colors.brand} />
                        <Text style={styles.attChipText}>{n}</Text>
                      </Pressable>
                    ) : null;
                  })()}
                  <Pressable
                    testID={`qh-preview-${rec.id}`}
                    onPress={() => openPreview(rec)}
                    style={styles.previewBtn}
                    hitSlop={4}
                    accessibilityLabel="Preview"
                  >
                    <Ionicons name="eye-outline" size={17} color={colors.brand} />
                    <Text style={styles.previewBtnText}>Preview</Text>
                  </Pressable>
                  {!detailed ? (
                    <Pressable testID={`qh-collapse-${rec.id}`} onPress={() => setExpandedId(null)} style={styles.collapseBtn} hitSlop={6} accessibilityLabel="Collapse">
                      <Ionicons name="chevron-up" size={18} color={colors.onSurfaceSecondary} />
                    </Pressable>
                  ) : null}
                  </View>
                </View>
                </>
                ) : (
                  <Pressable testID={`qh-compact-${rec.id}`} onPress={() => setExpandedId(rec.id)} style={[styles.compactRow, !isInvoice && styles.compactRowQuote]} accessibilityLabel="Show details">
                    <View style={[styles.compactColMain, !isInvoice && styles.compactInline]}>
                      <Text style={styles.compactLbl}>TOTAL</Text>
                      <Text
                        numberOfLines={1}
                        style={[styles.compactTotal, amtSize, rec.voided && { textDecorationLine: "line-through", color: colors.muted }]}
                      >
                        {formatCurrency(rec.total)}
                      </Text>
                    </View>
                    {isDraft ? (
                      <Text style={styles.notAddedText} numberOfLines={2} testID={`qh-not-added-${rec.id}`}>Not added to balance</Text>
                    ) : ps && ps.tone !== "paid" ? (
                      <View style={[styles.compactCol, { alignItems: "flex-end" }]}>
                        <Text style={styles.compactLbl}>DUE</Text>
                        <Text style={[styles.dueText, amtSize]} numberOfLines={1} testID={`qh-due-${rec.id}`}>
                          {formatCurrency(ps.due)}
                        </Text>
                      </View>
                    ) : null}
                    <View style={styles.compactBadges}>
                      {rec.documentType === "invoice" && credited.get(rec.id) ? (
                        <View style={styles.miniBadgeCn}><Text style={styles.miniBadgeCnText}>CN</Text></View>
                      ) : null}
                      {(() => {
                        const es = ewbStatus(rec);
                        return es && es.key !== "not_required" ? <Ionicons name="car-outline" size={16} color={es.color} accessibilityLabel={es.label} /> : null;
                      })()}
                      {rec.documentType === "invoice" && invoiceAttachmentCount(rec, allTrips) > 0 ? (
                        <Ionicons name="attach" size={16} color={colors.brand} />
                      ) : null}
                      <Ionicons name="chevron-down" size={18} color={colors.onSurfaceSecondary} />
                    </View>
                  </Pressable>
                )}
              </View>
              </NewTripHighlight>
            );
          })}
          </>
          )}
          </>
        )}
      </ScrollView>

      {/* Floating create button — dedicated pages show only their own type;
          the combined page keeps both. */}
      <View
        style={[
          styles.fabRow,
          { bottom: insets.bottom + spacing.lg },
        ]}
      >
        {fixedType === "invoice" ? (
          <PrimaryFab testID="qh-fab-invoice" label="New Invoice" inline collapsed={fab.collapsed} onPress={() => setNewOpen(true)} />
        ) : fixedType !== "quote" ? (
          <FabPressable
            testID="qh-fab-invoice"
            onPress={() => router.push("/quote?type=invoice")}
            style={styles.fabInv}
          >
            <Ionicons name="receipt-outline" size={18} color="#fff" />
            <Text style={styles.fabText}>Create Invoice</Text>
          </FabPressable>
        ) : null}
        {fixedType !== "invoice" ? (
          <FabPressable
            testID="qh-fab-new"
            onPress={() => router.push("/quote")}
            style={[styles.fab, styles.fabInline]}
          >
            <Ionicons name="add" size={18} color="#fff" />
            <Text style={styles.fabText}>Create Quote</Text>
          </FabPressable>
        ) : null}
      </View>

      <ActionSheet
        testID="qh-more-sheet"
        visible={moreOpen}
        onClose={() => setMoreOpen(false)}
        title="Show invoices"
        actions={([
          { k: "all", label: "All Invoices" },
          { k: "unpaid", label: "Unpaid" },
          { k: "overdue", label: "Overdue" },
          { k: "partial", label: "Partially Paid" },
          { k: "paid", label: "Paid" },
          { k: "tax", label: "Tax Invoices" },
          { k: "bos", label: "Bills of Supply" },
          { k: "ewb", label: "E-Way Bill Pending" },
          { k: "draft", label: "Drafts" },
          { k: "void", label: "Void" },
          { k: "cn", label: "Credit Notes" },
        ] as const).map((o) => {
          const on = o.k === "tax" || o.k === "bos" ? kindFilter === o.k : kindFilter === "all" && payFilter === o.k;
          return {
            key: o.k,
            label: o.label,
            ionicon: on ? "checkmark-circle" : "ellipse-outline",
            tone: on ? ("brand" as const) : undefined,
            testID: `qh-more-${o.k}`,
            onPress: () => {
              setMoreOpen(false);
              if (o.k === "tax" || o.k === "bos") {
                setKindFilter(on ? "all" : o.k);
                setPayFilter("all");
              } else {
                setKindFilter("all");
                setPayFilter(o.k);
              }
            },
          };
        })}
      />

      <ActionSheet
        testID="qh-sort-sheet"
        visible={sortOpen}
        onClose={() => setSortOpen(false)}
        title="Sort by"
        actions={SORTS.map((o) => ({
          key: o.key,
          label: o.label,
          ionicon: sortKey === o.key ? "checkmark-circle" : "ellipse-outline",
          tone: sortKey === o.key ? ("brand" as const) : undefined,
          testID: `qh-sort-${o.key}`,
          onPress: () => {
            setSortOpen(false);
            setSortKey(o.key);
          },
        }))}
      />

      <FabSpeedDial
        testID="qh-new-sheet"
        visible={newOpen}
        onClose={() => setNewOpen(false)}
        actions={[
          ...(bizGst
            ? [{
                key: "tax",
                label: "Invoice",
                icon: "receipt-outline",
                color: "#F5A524",
                testID: "qh-new-tax",
                onPress: () => router.push("/quote?type=invoice"),
              }]
            : []),
          {
            key: "bos",
            label: "Bill of Supply",
            icon: "document-text-outline",
            color: "#3B82F6",
            testID: "qh-new-bos",
            onPress: () => router.push("/quote?type=invoice&bos=1" as any),
          },
          {
            key: "quote",
            label: "Create Quotation",
            icon: "chatbox-ellipses-outline",
            color: "#22C55E",
            testID: "qh-new-quote-opt",
            onPress: () => router.push("/quote"),
          },
          {
            key: "cn",
            label: "Create Credit Note",
            icon: "return-down-back-outline",
            color: "#F2603F",
            testID: "qh-new-cn",
            onPress: () => router.push("/credit-note" as any),
          },
          // E-Way Bills moved here from the header (cleaner header).
          {
            key: "ewb",
            label: "E-Way Bill",
            icon: "car-outline",
            color: "#8B5CF6",
            testID: "qh-eway-bills",
            onPress: () => router.push("/eway-bills" as any),
          },
        ]}
      />

      <ActionSheet
        testID="draft-invoice-sheet"
        visible={!!draftRec}
        onClose={() => setDraftRec(null)}
        title={draftRec ? `Draft ${formatInvNo(draftRec.number)}  ${formatCurrency(draftRec.total)}` : "Draft"}
        subtitle={draftRec ? formatDate(draftRec.date + "T00:00:00") : undefined}
        actions={
          draftRec
            ? [
                {
                  key: "send", label: "Mark & Send", ionicon: "send-outline", tone: "brand" as const, testID: "draft-mark-send",
                  onPress: () => {
                    const r = draftRec;
                    ensureReady(r, () =>
                      appAlert(
                        "Mark & Send?",
                        `${formatInvNo(r.number)} will be added to ${r.billToName}'s balance and the GST report.`,
                        [
                          { text: "Cancel", style: "cancel" },
                          { text: "Mark & Send", onPress: () => markSent(r) },
                        ],
                      ),
                    );
                  },
                },
                { key: "edit", label: "Edit Draft", ionicon: "create-outline", tone: "brand" as const, testID: "draft-edit",
                  onPress: () => router.push(`/quote?editId=${draftRec.id}` as any) },
                { key: "preview", label: "Preview", ionicon: "eye-outline", tone: "brand" as const, testID: "draft-preview",
                  onPress: () => openPreview(draftRec) },
                { key: "delete", label: "Delete Draft", ionicon: "trash-outline", tone: "danger" as const, testID: "draft-delete",
                  onPress: () => confirmDelete(draftRec) },
              ]
            : []
        }
      />

      <ActionSheet
        testID="qh-menu-sheet"
        visible={!!menuRec}
        onClose={() => setMenuRec(null)}
        title={menuRec ? formatInvNo(menuRec.number) : ""}
        subtitle={menuRec?.billToName}
        actions={
          menuRec
            ? menuActions(menuRec)
            : []
        }
      />

      <InvoiceAttachmentsSheet
        visible={!!attRec}
        onClose={() => setAttRec(null)}
        title={attRec ? `${formatInvNo(attRec.number)} · ${attRec.billToName}` : ""}
        loadPhotos={attRec ? invoiceLoadPhotos(attRec, allTrips) : []}
        manual={attRec?.attachments || []}
        canEdit={canAttach}
        onChange={(next) => attRec && saveAttachments(attRec, next)}
        onShare={(photos) => {
          if (!attRec) return;
          sharePodPhotos({
            heading: `${formatInvNo(attRec.number)} · ${attRec.billToName}`,
            photos,
            filename: docFileName(biz.name, attRec.billToName, "POD", formatInvNo(attRec.number)),
          }).catch((e: any) => toast.show(e?.message || "Failed to share", "error"));
        }}
      />

      <CreditNotesSheet
        invoice={cnRec}
        onClose={() => setCnRec(null)}
        onChanged={load}
        canManage={me?.role === "admin" || me?.role === "super_admin"}
      />

      <VoidInvoiceSheet
        rec={voidRec}
        onClose={() => setVoidRec(null)}
        onConfirm={async (r, reason) => {
          setVoidRec(null);
          try {
            await voidInvoice(r.id, reason, me?.id);
            toast.success(`${formatInvNo(r.number)} voided`);
          } catch (e: any) {
            toast.show(e?.message || "Couldn't void the invoice", "error");
          }
          load();
        }}
      />

      {/* In-app document preview — opened from the eye "Preview" action.
          Native uses a WebView; web uses a scaled iframe (same pattern as
          the customer ledger preview). */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        animationType="slide"
        visible={preview.open}
        onRequestClose={() => setPreview({ open: false, html: "" })}
        presentationStyle="fullScreen"
      >
        <View
          style={{
            flex: 1,
            backgroundColor: colors.surfaceSecondary,
            paddingTop: insets.top,
          }}
        >
          <View style={styles.previewHead}>
            <Pressable
              testID="qh-preview-close"
              onPress={() => setPreview({ open: false, html: "" })}
              hitSlop={12}
              style={styles.previewClose}
              accessibilityRole="button"
              accessibilityLabel="Close preview"
            >
              <Ionicons name="close" size={22} color={colors.onSurface} />
            </Pressable>
            <Text style={styles.previewTitle} numberOfLines={1}>
              {preview.rec
                ? `${preview.rec.documentType === "invoice" ? "Invoice" : "Quote"} ${formatInvNo(preview.rec.number)}`
                : "Preview"}
            </Text>
            <View style={{ width: 44 }} />
          </View>
          {Platform.OS === "web" ? (
            (<DocPreviewFrame html={preview.html} />) as any
          ) : (
            <WebView
              originWhitelist={["*"]}
              source={{ html: fitHtmlToScreen(preview.html, winW) }}
              // Opens fit-to-page; two-finger pinch zooms (DocPreviewFrame.tsx).
              {...zoomableWebViewProps}
              style={{ flex: 1, backgroundColor: "#FFFFFF" }}
            />
          )}
          {preview.rec && preview.rec.documentType === "invoice" ? (
            <PreviewFooterActions
              bottomInset={insets.bottom}
              onShare={() => preview.rec && shareWa(preview.rec)}
              onRecordPayment={
                preview.rec.customerId && !preview.rec.voided && !isDraftInvoice(preview.rec) && (payStatus.get(preview.rec.id)?.due ?? Number(preview.rec.total)) > 0.5
                  ? () => {
                      const rec = preview.rec!;
                      const due = payStatus.get(rec.id)?.due ?? Number(rec.total);
                      setPreview({ open: false, html: "" });
                      router.push(
                        `/add-payment?customerId=${rec.customerId}&amount=${due}&note=${encodeURIComponent(`Invoice ${rec.number}`)}&invoiceId=${rec.id}` as any,
                      );
                    }
                  : undefined
              }
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}


const styles = StyleSheet.create({
  attChip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 12, minHeight: 40, borderRadius: radius.pill ?? 999, backgroundColor: colors.brandTertiary },
  attChipText: { color: colors.brand, fontWeight: "800", fontSize: 13 },
  ewbChip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 10, minHeight: 40, borderRadius: radius.pill ?? 999 },
  ewbChipText: { fontWeight: "900", fontSize: 11.5, letterSpacing: 0.3 },
  invTabsBar: { flexDirection: "row", alignItems: "center", minHeight: 44 },
  invSumStrip: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  invSumCell: { flex: 1, padding: spacing.md, borderRadius: 12, borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.surface },
  invSumCellOn: { borderColor: colors.brandPrimary, backgroundColor: colors.brandTertiary },
  invSumLbl: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.3 },
  invSumVal: { fontFamily: monoFont, fontSize: 17, fontWeight: "800", color: colors.onSurface, marginTop: 2 },
  invDropdown: { flexDirection: "row", alignItems: "center", gap: 4, height: 44, paddingRight: spacing.sm },
  invDropdownText: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  filtersInv: { paddingTop: 0, paddingBottom: 0 },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  invIconBtn: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  invDot: { position: "absolute", top: 9, right: 9, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.brandPrimary },
  newBadgeInside: { top: "auto", left: "auto", bottom: 14, right: spacing.lg },
  invList: { marginHorizontal: -spacing.lg, backgroundColor: colors.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  filters: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    height: 44,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 4,
  },
  searchInput: {
    flex: 1,
    height: 44,
    fontSize: 14,
    color: colors.onSurface,
    // Search-as-you-type text reads best at regular weight.
    fontWeight: "400",
  },
  tabsRow: {
    flexDirection: "row",
    gap: 8,
  },
  tab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: "center",
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  tabActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  tabText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.4,
  },
  tabTextActive: { color: colors.onBrand },
  statusFilterRow: {
    flexDirection: "row",
    gap: 6,
    marginTop: 8,
  },
  statusChip: {
    flex: 1,
    height: 36,
    justifyContent: "center",
    alignItems: "center",
    borderRadius: 999,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusChipActive: {
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brand,
  },
  statusChipText: {
    fontSize: 13,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
  },
  statusChipTextActive: {
    color: colors.brand,
    fontWeight: "600",
  },

  card: {
    ...listCard,
    borderLeftWidth: 4,
    marginTop: spacing.md,
    marginBottom: 0,
  },
  cardCompact: { marginTop: spacing.sm },
  cardNoStripe: { borderLeftWidth: 0 },
  compactRowQuote: { marginTop: 6, paddingTop: 6, minHeight: 36 },
  compactInline: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  viewToggleRow: { flexDirection: "row", alignSelf: "flex-end", gap: 4, marginTop: spacing.sm, padding: 3, borderRadius: radius.pill, backgroundColor: colors.surfaceTertiary },
  viewToggleBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 12, minHeight: 32, borderRadius: radius.pill },
  viewToggleOn: { backgroundColor: colors.brandPrimary },
  viewToggleText: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  viewToggleTextOn: { color: colors.onSurfaceInverse },
  // Date never truncates; the status pill gives way instead.
  compactDate: { fontSize: 12, fontWeight: "600", color: colors.muted, flexShrink: 0 },
  compactRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.divider, minHeight: 44 },
  compactCol: { flexShrink: 1, minWidth: 0 },
  compactColMain: { flex: 1, minWidth: 0 },
  compactLbl: { fontSize: 9.5, fontWeight: "800", color: colors.muted, letterSpacing: 0.5 },
  compactTotal: { fontWeight: "900", color: colors.brandPrimary, fontFamily: monoFont },
  compactBadges: { flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 },
  miniBadgeCn: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.errorBg },
  miniBadgeCnText: { fontSize: 10, fontWeight: "900", color: colors.error },
  collapseBtn: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceTertiary },
  cardTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { fontSize: 16, fontWeight: "800" },
  headMain: { flex: 1, minWidth: 0, gap: 4 },
  rowNumber: {
    fontSize: 13.5,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    fontFamily: monoFont,
    letterSpacing: 0.4,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 0,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  draftPill: { borderWidth: 1, borderStyle: "dashed", borderColor: colors.borderStrong },
  notAddedText: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: colors.muted, fontStyle: "italic" },
  statusText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  rowCust: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 8,
  },
  amtPanel: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    gap: 2,
  },
  ledRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, minHeight: 20 },
  // Compact row; hitSlop on the Pressable keeps the tap target large.
  ledTapRow: { minHeight: 20 },
  ledLabel: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  ledLabelStrong: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "800", color: colors.onSurface },
  ledLabelLink: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: "700", color: colors.error },
  ledValStrong: { flexShrink: 0, fontWeight: "900", color: colors.brandPrimary, fontFamily: monoFont, textAlign: "right" },
  ledValCn: { flexShrink: 0, fontSize: 13, fontWeight: "800", color: colors.error, fontFamily: monoFont, textAlign: "right" },
  ledValPaid: { flexShrink: 0, fontSize: 13, fontWeight: "800", color: colors.successStrong, fontFamily: monoFont, textAlign: "right" },
  ledDueRow: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 6, marginTop: 4 },
  ledDueLabel: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "800", color: colors.error },
  actRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm, marginTop: 10 },
  cardFoot: {
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: 8,
    marginTop: 8,
  },
  dueText: { flexShrink: 0, fontSize: 15, fontWeight: "900", color: colors.error, fontFamily: monoFont, textAlign: "right" },
  previewBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    marginLeft: "auto",
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  previewBtnText: { fontSize: 13, fontWeight: "800", color: colors.brand },
  moreBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  itemsBlock: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  itemRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  // Same panel style as the Grand Total / Balance Due ledger below.
  itemsSum: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 10,
    gap: 2,
  },
  itemIdx: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
    minWidth: 24,
    alignSelf: "flex-start",
  },
  sumRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 10, minHeight: 20 },
  sumLabel: { flex: 1, minWidth: 0, fontSize: 12.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  sumVal: { flexShrink: 0, fontSize: 13, fontWeight: "800", color: colors.onSurface, fontFamily: monoFont, textAlign: "right" },
  itemName: {
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "800",
  },
  itemQty: {
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    fontFamily: monoFont,
    fontWeight: "500",
    marginTop: 1,
  },
  itemAmt: {
    fontSize: 13,
    color: colors.onSurface,
    fontFamily: monoFont,
    fontWeight: "900",
    textAlign: "right",
    flexShrink: 0,
  },
  itemDesc: { fontSize: 12.5, color: colors.onSurfaceSecondary, fontWeight: "500", marginTop: 1 },
  previewHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 56,
    zIndex: 2,
    elevation: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
    backgroundColor: colors.surface,
  },
  previewClose: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  custLink: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", maxWidth: "100%", marginTop: 8 },
  custTop: { marginTop: 0, flexShrink: 1 },
  rowNumberFull: { flexShrink: 0, fontSize: 12 },
  custTopText: { fontSize: 14.5, fontWeight: "800", lineHeight: 18 },
  // Wraps so the status pill drops to its own line instead of being cut.
  custRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 4, minWidth: 0 },
  custDivider: { height: 1, backgroundColor: colors.divider, marginTop: 12 },
  custLinkText: { color: colors.brandPrimary, flexShrink: 1, marginTop: 0, lineHeight: 18 },
  custLinkIcon: { alignSelf: "center" },
  bizBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.warningBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
    padding: spacing.md,
    marginTop: spacing.md,
  },
  bizBannerTitle: { fontSize: 13, fontWeight: "900", color: colors.onSurface },
  bizBannerText: { fontSize: 12, color: colors.onSurfaceSecondary, marginTop: 2, fontWeight: "600" },
  bizBannerBtn: {
    backgroundColor: colors.brand,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.pill,
    minHeight: 44,
    justifyContent: "center",
  },
  bizBannerBtnText: { color: colors.onBrand, fontWeight: "900", fontSize: 12 },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.xl,
    padding: spacing.xl,
    alignItems: "center",
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: "900",
    color: colors.onSurface,
    marginTop: spacing.md,
  },
  emptyText: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 6,
    textAlign: "center",
  },
  emptyCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brand,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.pill,
    marginTop: spacing.md,
  },
  emptyCtaText: {
    color: colors.onBrand,
    fontWeight: "900",
    fontSize: 13,
  },
  headerBtnRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  newPill: { backgroundColor: colors.successBg, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1, marginLeft: 6 },
  newPillText: { color: colors.success, fontSize: 12, fontWeight: "700" },
  headerNewBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  // so it reads clearly on the blue header.
  headerNewBtnText: {
    color: "#fff",
    fontWeight: "900",
    fontSize: 12,
    letterSpacing: 0.3,
  },
  fabRow: {
    position: "absolute",
    right: spacing.lg,
    left: spacing.lg,
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
  },
  fab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brand,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    shadowColor: "#0F172A",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  fabInline: {
    position: "relative",
    right: 0,
  },
  // Invoices page "New Bill" — same blue as Customer Details "New Invoice".
  fabInv: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#16A34A",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 999,
    shadowColor: "#0F172A",
    shadowOpacity: 0.28,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  fabText: {
    color: colors.onBrand,
    fontWeight: "900",
    fontSize: 14,
    letterSpacing: 0.3,
  },
});
