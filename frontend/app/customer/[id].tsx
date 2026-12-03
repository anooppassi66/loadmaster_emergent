import { SearchBar } from "../../src/SearchBar";
import { EmptyScene } from "../../src/HomeToday";
import { footerBar, footerPadBottom } from "../../src/footerBar";
import { useLoadingPopup } from "../../src/globalLoading";
import { toDate, fmtTime } from "../../src/dateFormat";
import { paymentMethodNote } from "../../src/paymentMeta";
import { buildChallanHTML, buildReceiptHTML } from "../../src/docReceipts";
import { appAlert, ConfirmPopup } from "../../src/ActionPopup";
import { useTripExpenseDeleteNote } from "../../src/useTripExpenseDeleteNote";
import { cancelDelete, isPendingDelete, scheduleDelete, UNDO_MS } from "../../src/undoDelete";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NewTripHighlight, NEW_TRIP_FLASH_MS, waitCardFadeOut } from "../../src/NewTripHighlight";
import { takeConvertTrip, takeNewTrip } from "../../src/newTripFlash";
import {
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  Switch,
} from "react-native";
import { DocPreviewFrame, fitHtmlToScreen, zoomableWebViewProps } from "../../src/DocPreviewFrame";
import { Modal } from "../../src/AppModal";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "../../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  formatDcNo,
  deleteCustomer,
  deletePayment,
  deleteQuote,
  deleteTrip,
  formatAmt as formatCurrency,
  formatInvNo,
  formatDate,
  getCustomer,
  getMyAdminScope,
  listDrivers,
  listMaterials,
  listPaymentsForCustomer,
  listCreditNotes,
  creditNotesAsPayments,
  listQuotes,
  isDraftInvoice,
  listTripsForCustomer,
  listVehicles,
  pushSystemNotification,
  saveQuote,
  settleInvoicesForCustomer,
  getCustomerAllocations,
  updateCustomer,
  gstLockedMessage,
  voidInvoice,
} from "../../src/store";
import type { AllocationResult } from "../../src/store";
import type {
  Customer,
  Driver,
  Material,
  Payment,
  QuoteRecord,
  Trip,
  Vehicle,
} from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { HeaderActions } from "../../src/HeaderActions";
import { isGstCustomer } from "../../src/CustomerDetailsCard";
import { computeDebitStatus, type DebitStatus } from "../../src/ledgerStatus";
import { colors, monoFont, radius, spacing, input, fieldLabelStyle } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { DateField, DateTextInput } from "../../src/DateField";
import { useAuth } from "../../src/auth";
import { apiGetBusinessSettings, apiNextInvoiceNumber } from "../../src/api";
import { useToast } from "../../src/Toast";
import { buildGstStatementHTML, buildGstStatementSummary, buildLedgerHTML, buildQuoteHTML, buildQuoteSummary, buildStatementSummary, docFileName, downloadPdf, printPdf, sharePdf, sharePodPhotos, shareToWhatsApp } from "../../src/pdf";
import { BillPhotoPreview, openTripPhotos, type PreviewPhoto } from "../../src/BillPhotoPreview";
import { useSyncedLoader } from "../../src/sync";
import { CreditNotesSheet } from "../../src/CreditNotesSheet";
import { PreviewFooterActions } from "../../src/PreviewFooterActions";
import { InvoiceAttachmentsSheet, invoiceLoadPhotos } from "../../src/InvoiceAttachmentsSheet";
import { VoidInvoiceSheet } from "../../src/VoidInvoiceSheet";
import { ewbStatus } from "../../src/ewayBill";
import { InvoiceSummarySheet } from "../../src/InvoiceSummarySheet";
import { ownerBrandName } from "../../src/bizDetails";
import {
  TxnFilterButton,
  TxnFilterMenu,
  txnFilterOptions,
  type TxnFilter,
} from "../../src/TxnFilterSelect";

type Row =
  | ({ kind: "trip" } & Trip)
  | ({ kind: "payment" } & Payment)
  | ({ kind: "invoice" } & QuoteRecord);

const rowDayKey = (iso: string): string => {
  const d = new Date(iso && iso.length === 10 ? iso + "T00:00:00" : iso || "");
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const rowDcNum = (r: Row): number => {
  if (r.kind !== "trip") return -1;
  const n = parseInt(String(r.dcNo || "").replace(/[^\d]/g, ""), 10);
  return isNaN(n) ? -1 : n;
};
/** Ledger order (client spec): latest transaction day first; inside a day
 *  the most recently SAVED entry first; then higher DC number. Shared by
 *  the ledger rows and the display-only draft merge. */
function compareRows(a: Row, b: Row): number {
  const da = rowDayKey(a.date);
  const db = rowDayKey(b.date);
  if (da !== db) return da > db ? -1 : 1;
  const ac = a.createdAt || a.date || "";
  const bc = b.createdAt || b.date || "";
  if (ac !== bc) return ac > bc ? -1 : 1;
  return rowDcNum(b) - rowDcNum(a);
}

const POD_PDF_KEY = "lm.statementPdf.showPod";
// Zoho Books status colours (fixed — same in light & dark).
const STATUS_COLORS = {
  paid: "#22A06B",
  partial: "#D97706",
  due: "#408DFB",
  overdue: "#E5486C",
} as const;
// AsyncStorage key remembering the last GST rate used in the
// "Convert Trips to GST Invoice" sheet.
const GST_RATE_KEY = "gsm:convert_gst_pct";

export default function CustomerLedgerScreen() {
  const insets = useSafeAreaInsets();
  const { height: winH } = useWindowDimensions();
  const router = useRouter();
  const { user: me } = useAuth();
  const toast = useToast();
  const isSupervisor = me?.role === "supervisor";
  const isOwner = me?.role === "admin" || me?.role === "super_admin";
  const { id, openFollowUp, highlight, summary, convert, statement } = useLocalSearchParams<{
    id: string;
    statement?: string;
    convert?: string;
    openFollowUp?: string;
    highlight?: string;
    summary?: string;
  }>();
  // Opened from the Invoices page → show that invoice's summary sheet once.
  const [summaryId, setSummaryId] = useState<string | null>(summary || null);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [cnInvoice, setCnInvoice] = useState<QuoteRecord | null>(null);
  const [attRec, setAttRec] = useState<QuoteRecord | null>(null);
  const [voidRec, setVoidRec] = useState<QuoteRecord | null>(null);
  /** invoiceId → total of its ACTIVE credit notes (drives the CN actions). */
  const [cnByInv, setCnByInv] = useState<Map<string, number>>(new Map());
  // GST invoices raised for this customer (from Create Invoice) — shown as
  // debit rows in the ledger with a View Bill action.
  const [invoices, setInvoices] = useState<QuoteRecord[]>([]);
  const [voidedInvoices, setVoidedInvoices] = useState<QuoteRecord[]>([]);
  // Unsent drafts for this customer — listed (never counted in the balance).
  const [draftInvoices, setDraftInvoices] = useState<QuoteRecord[]>([]);
  // Trips reserved by a DRAFT convert invoice — hidden from the convert
  // picker until the draft is sent (then they're billed) or deleted.
  const [reservedTripIds, setReservedTripIds] = useState<Set<string>>(new Set());
  // FIFO payment→invoice allocation table (computed, always consistent).
  const [alloc, setAlloc] = useState<AllocationResult | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  // Full business settings for regenerating an invoice PDF from the ledger.
  const [biz, setBiz] = useState<{
    name: string;
    address: string;
    gstin: string;
    phone: string;
    email: string;
    logo?: string;
    bankName?: string;
    bankAccountHolder?: string;
    bankAccountNumber?: string;
    bankIfsc?: string;
    bankBranch?: string;
    signature?: string;
  } | null>(null);
  // Payment Receipt / Delivery Challan preview (tap a ledger row, Dec 2026).
  const [docPreview, setDocPreview] = useState<{
    open: boolean;
    html: string;
    title: string;
    kind?: "receipt" | "challan";
    row?: any;
    showRates?: boolean;
  }>({ open: false, html: "", title: "" });
  // On-screen preview of a single invoice PDF (View Bill on an invoice row).
  const [invoicePreview, setInvoicePreview] = useState<{
    open: boolean;
    html: string;
    rec?: QuoteRecord;
  }>({ open: false, html: "" });
  // "Convert Trips to GST Invoice" modal — lets the admin bill a batch of
  // uninvoiced trips as a single GST invoice for this customer.
  const [convertOpen, setConvertOpen] = useState(false);
  const [convertSelected, setConvertSelected] = useState<Record<string, boolean>>({});
  const [convertSaving, setConvertSaving] = useState(false);
  useLoadingPopup(convertSaving, "Creating invoice...");
  // Editable GST rate (total %, split equally into CGST + SGST). The last
  // used rate is remembered on-device so repeat invoicing needs no retyping.
  const [convertGstPct, setConvertGstPct] = useState("5");
  const [convertTaxOpen, setConvertTaxOpen] = useState(false);
  // Non-GST business → the convert sheet creates a Bill of Supply.
  const [convertBos, setConvertBos] = useState(false);
  const convertGstPctNum = useMemo(() => {
    const n = parseFloat(convertGstPct);
    return isNaN(n) || n < 0 ? 0 : Math.min(n, 100);
  }, [convertGstPct]);
  // Half of the total rate goes to CGST, half to SGST (e.g. 5 → 2.5 + 2.5).
  const convertGstHalf = +(convertGstPctNum / 2).toFixed(2);
  // Invoice number preview — the next auto number, shown read-only.
  // The atomic server counter is only incremented when the invoice is
  // actually created, so previews never burn or duplicate numbers.
  const [convertInvNo, setConvertInvNo] = useState("");
  // Invoice date (DD-MM-YYYY) — defaults to today; the admin can pick a
  // different date. Stored on the invoice as `date`, kept separate from
  // the creation timestamp (`createdAt`).
  const [convertInvDate, setConvertInvDate] = useState("");

  const [rowSheet, setRowSheet] = useState<{ open: boolean; row?: Row }>({ open: false });
  // Draft invoice tap → compact sheet: Mark & Send / Edit Draft.
  const [draftSheet, setDraftSheet] = useState<QuoteRecord | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelCustomer, setConfirmDelCustomer] = useState(false);
  const [confirmDelRow, setConfirmDelRow] = useState<{ open: boolean; row?: Row }>({ open: false });
  const rowExpNote = useTripExpenseDeleteNote(
    confirmDelRow.open && confirmDelRow.row?.kind === "trip" ? confirmDelRow.row.id : null,
  );
  const [photoView, setPhotoView] = useState<{ photos: PreviewPhoto[]; index: number } | null>(null);
  // Full-screen preview of the statement HTML. Users tap "View Statements" to
  // open it, review the ledger, then tap "Share to Customer" inside
  // the preview to send the same PDF over WhatsApp.
  const [pdfPreview, setPdfPreview] = useState<{ open: boolean; html: string }>({
    open: false,
    html: "",
  });
  const [followUpModal, setFollowUpModal] = useState<{ open: boolean; date: string; note: string }>(
    { open: false, date: "", note: "" },
  );

  // Business branding (loaded from admin's business_settings)
  const [brandName, setBrandName] = useState<string>("");
  const [brandLogo, setBrandLogo] = useState<string>("");

  // Date range filter for the ledger (also drives the PDF export).
  // Set on the Statement screen from the ALL dropdown (presets) or the
  // START/END date cards (custom From→To range). Client request Oct 2026.
  type FilterMode = "all" | "last_month" | "custom";
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [txnFilter, setTxnFilter] = useState<TxnFilter>("all");
  const [txnMenuOpen, setTxnMenuOpen] = useState(false);
  const [filterFrom, setFilterFrom] = useState<string>(""); // DD-MM-YYYY
  const [filterTo, setFilterTo] = useState<string>(""); // DD-MM-YYYY
  // Active date-range selection shown in the ALL dropdown — "custom"
  // when the user picked From/To dates by hand via the date cards.
  type StmtFilter = "all" | "yesterday" | "today" | "mtd" | "prev_month" | "custom";
  const [stmtFilter, setStmtFilter] = useState<StmtFilter>("all");
  const [stmtFilterSheetOpen, setStmtFilterSheetOpen] = useState(false);
  const [stmtSearchOpen, setStmtSearchOpen] = useState(false);
  // Statement List screen (client-requested flow, Oct 2026): "View
  // Statements" opens THIS full-screen list of the window's transactions
  // — the PDF preview opens only when the user taps Preview there.
  const [stmtListOpen, setStmtListOpen] = useState(false);
  const [newInvOpen, setNewInvOpen] = useState(false);
  const [stmtActBusy, setStmtActBusy] = useState<"" | "share" | "download">("");
  useLoadingPopup(stmtActBusy === "share", "Generating PDF...");
  useLoadingPopup(stmtActBusy === "download", "Generating PDF...");
  // Busy flag for the one-tap "share full statement" icon next to
  // View Statements (client request, Oct 2026).
  const [quickShareBusy, setQuickShareBusy] = useState(false);
  // Statement list screen controls: free-text search + the custom
  // From/To range picker modal opened by the date cards.
  const [stmtSearch, setStmtSearch] = useState("");
  // Thin Net Balance strip pins at the top once the summary card scrolls away.
  const [stmtPinned, setStmtPinned] = useState(false);
  const [stmtSummaryBottom, setStmtSummaryBottom] = useState(0);
  const [stmtRangeOpen, setStmtRangeOpen] = useState(false);
  const [stmtRangeFrom, setStmtRangeFrom] = useState("");
  const [stmtRangeTo, setStmtRangeTo] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    let [c, t, p, m, v, dr, q] = await Promise.all([
      getCustomer(id),
      listTripsForCustomer(id),
      listPaymentsForCustomer(id),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listQuotes({ includeDraft: true, includeVoid: true }),
    ]);
    // Voided invoices stay visible (greyed, VOID) but never count in the ledger.
    const allQ = q;
    q = allQ.filter((x) => !x.voided);
    setVoidedInvoices(allQ.filter((x) => x.voided && x.documentType === "invoice" && x.customerId === id));
    setDraftInvoices(
      allQ.filter((x) => !x.voided && x.documentType === "invoice" && x.customerId === id && isDraftInvoice(x)),
    );
    // Credit notes join the ledger as credits (like a payment against
    // their invoice) — see creditNotesAsPayments in store.ts. Loaded
    // BEFORE trips/payments are set so the empty state never flashes.
    const liveInv = q.filter((x) => x.documentType === "invoice" && x.customerId === id && !isDraftInvoice(x));
    const cns = (await listCreditNotes()).filter((x) => x.customerId === id);
    setCustomer(c ?? null);
    setTrips(t.filter((x) => !isPendingDelete(x.id)));
    const cm = new Map<string, number>();
    for (const c of cns) if (c.invoiceId) cm.set(c.invoiceId, (cm.get(c.invoiceId) || 0) + (Number(c.total) || 0));
    setCnByInv(cm);
    setPayments([...p.filter((x) => !isPendingDelete(x.id)), ...creditNotesAsPayments(cns, liveInv)]);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
    // Trips held by ANY convert invoice (draft, sent or void) are that
    // invoice now — never shown again as separate trip cards.
    setReservedTripIds(
      new Set(
        allQ
          .filter((x) => x.documentType === "invoice" && x.customerId === id)
          .flatMap((x) => x.pendingTripIds || []),
      ),
    );
    setInvoices(
      q.filter((x) => x.documentType === "invoice" && x.customerId === id && !isDraftInvoice(x)),
    );
    try {
      setAlloc(await getCustomerAllocations(id));
    } catch {
      setAlloc(null);
    }
    // Best-effort: fetch admin business branding for PDF header/footer
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      const brand = await ownerBrandName(s?.businessName);
      if (brand) setBrandName(brand);
      if (s?.logo) setBrandLogo(s.logo);
      setBiz({
        name: brand,
        address: s.address || "",
        gstin: s.gstin || "",
        phone: s.phone || "",
        email: s.email || "",
        logo: s.logo || undefined,
        bankName: s.bankName || "",
        bankAccountHolder: s.bankAccountHolder || "",
        bankAccountNumber: s.bankAccountNumber || "",
        bankIfsc: s.bankIfsc || "",
        bankBranch: s.bankBranch || "",
        signature: s.signature || undefined,
      });
    } catch {
      /* offline / no settings — keep defaults */
    }
  }, [id]);

  // Freshly added load from this page → slide-in + green flash once.
  const [flashId, setFlashId] = useState<string | null>(null);
  const [fadingId, setFadingId] = useState<string | null>(null);
  // Highlight a row created right here (e.g. GST convert) — same fade-in.
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingConvertRef = useRef<string | null>(null);
  const flashRow = useCallback((rid: string) => {
    setFlashId(rid);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashId((c) => (c === rid ? null : c)), NEW_TRIP_FLASH_MS + 500);
  }, []);

  // Draft → Sent straight from the ledger (same rules as the Invoices
  // page): incomplete drafts are sent to Edit first; otherwise confirm.
  const onMarkDraftSent = (rec: QuoteRecord) => {
    const issues: string[] = [];
    if (!rec.customerId && !(rec.billToName || "").trim()) issues.push("Customer");
    if (!(rec.number || "").trim()) issues.push("Invoice number");
    if (!rec.date) issues.push("Invoice date");
    const items = rec.items || [];
    const good = items.filter((it) => (Number(it.qty) || 0) > 0 && (Number(it.rate) || 0) > 0);
    if (!good.length || good.length !== items.length) issues.push("Items (quantity & rate above 0)");
    if (!rec.billOfSupply && biz && !(biz.gstin || "").trim()) issues.push("Your business GSTIN");
    if (issues.length) {
      appAlert("Fill these details first", `Before sending ${formatInvNo(rec.number)}:\n• ${issues.join("\n• ")}`, [
        { text: "Cancel", style: "cancel" },
        { text: "Edit Draft", onPress: () => router.push(`/quote?editId=${rec.id}&customerId=${id}` as any) },
      ]);
      return;
    }
    appAlert(
      "Mark & Send?",
      `${formatInvNo(rec.number)} will be added to ${rec.billToName || customer?.name || "the customer"}'s balance and the GST report.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Mark & Send",
          onPress: async () => {
            try {
              await saveQuote({ ...rec, status: "sent" });
              toast.success(`${formatInvNo(rec.number)} marked as Sent — added to balance`);
              flashRow(rec.id);
            } catch (e: any) {
              toast.show(e?.message || "Couldn't mark as Sent", "error");
            }
            load();
          },
        },
      ],
    );
  };
  const scrollRef = useRef<ScrollView>(null);
  const contentRef = useRef<View>(null);
  const highlightUsedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // Opened from the Invoices page → flash that invoice once.
      const fromLink = !highlightUsedRef.current && highlight ? highlight : null;
      if (fromLink) highlightUsedRef.current = true;
      const fresh = takeNewTrip() || fromLink;
      const conv = takeConvertTrip();
      if (conv) pendingConvertRef.current = conv;
      let t: ReturnType<typeof setTimeout> | undefined;
      if (fresh) {
        setFlashId(fresh);
        t = setTimeout(() => setFlashId((c) => (c === fresh ? null : c)), NEW_TRIP_FLASH_MS + 500);
      }
      load();
      return () => {
        if (t) clearTimeout(t);
        setFlashId(null);
      };
    }, [load, highlight]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  // --- Date filter helpers ---------------------------------------------------
  // DD-MM-YYYY -> YYYY-MM-DD conversion
  const ddmmyyyyToIsoDate = (s: string): string | null => {
    const m = (s || "").match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (!m) return null;
    const dd = m[1].padStart(2, "0");
    const mm = m[2].padStart(2, "0");
    return `${m[3]}-${mm}-${dd}`;
  };

  // Compute the effective filter window as [fromIso, toIso] inclusive.
  // Returns null when "all" is selected (no filter applied).
  const filterWindow = useMemo<{ fromIso: string; toIso: string } | null>(() => {
    if (filterMode === "all") return null;
    const now = new Date();
    if (filterMode === "last_month") {
      const y = now.getFullYear();
      const m = now.getMonth(); // 0-based; last month is m-1 (with wrap to prev year)
      const first = new Date(y, m - 1, 1);
      const last = new Date(y, m, 0); // day 0 of current month = last day of prev month
      const pad = (n: number) => String(n).padStart(2, "0");
      return {
        fromIso: `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(first.getDate())}`,
        toIso: `${last.getFullYear()}-${pad(last.getMonth() + 1)}-${pad(last.getDate())}`,
      };
    }
    // custom
    const fromIso = ddmmyyyyToIsoDate(filterFrom);
    const toIso = ddmmyyyyToIsoDate(filterTo);
    if (!fromIso || !toIso) return null;
    return { fromIso, toIso };
  }, [filterMode, filterFrom, filterTo]);

  const inWindow = (isoDate: string): boolean => {
    if (!filterWindow) return true;
    // Full timestamps (e.g. IST midnight stored as 18:30Z) → LOCAL day,
    // so the filter matches the day headers shown in the list.
    const raw = isoDate || "";
    let d = raw.slice(0, 10);
    if (raw.length > 10) {
      const dt = new Date(raw);
      if (!isNaN(dt.getTime())) {
        d = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
      }
    }
    return d >= filterWindow.fromIso && d <= filterWindow.toIso;
  };

  const filteredTrips = useMemo(
    () =>
      trips.filter((t) => {
        // ONLY genuinely finished trips are ledger entries (client spec,
        // Oct 2026): a trip shows on the customer page after Trip End —
        // i.e. status "completed" (or "published", the admin's direct
        // full-form save which lands already complete). Quick-create
        // placeholders ("new"), mid-loading trips, supervisor drafts AND
        // cancelled trips are NOT shown here at all. Legacy records
        // without a status count as published.
        const st = t.status || "published";
        if (st !== "published" && st !== "completed") return false;
        return inWindow(t.date);
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [trips, filterWindow],
  );
  const filteredPayments = useMemo(
    () => payments.filter((p) => inWindow(p.date)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [payments, filterWindow],
  );
  const filteredInvoices = useMemo(
    () => invoices.filter((q) => inWindow(q.date)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [invoices, filterWindow],
  );

  const activeRangeText = useMemo(() => {
    if (!filterWindow) return "All time";
    return `${formatDate(filterWindow.fromIso)} → ${formatDate(filterWindow.toIso)}`;
  }, [filterWindow]);

  /**
   * Apply a date-range preset from the ALL dropdown (client-approved
   * flow, Oct 2026): maps the preset onto the existing
   * filterMode/from/to machinery.
   */
  const applyStmtFilter = (key: StmtFilter) => {
    setStmtFilter(key);
    setStmtFilterSheetOpen(false);
    setStmtRangeOpen(false);
    const pad = (n: number) => String(n).padStart(2, "0");
    const toDmy = (d: Date) =>
      `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
    const now = new Date();
    if (key === "all") {
      setFilterMode("all");
      setFilterFrom("");
      setFilterTo("");
    } else if (key === "prev_month") {
      setFilterMode("last_month");
    } else if (key !== "custom") {
      // yesterday / today / mtd → custom window with computed bounds
      let from = now;
      if (key === "yesterday") {
        from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
      } else if (key === "mtd") {
        from = new Date(now.getFullYear(), now.getMonth(), 1);
      }
      const to = key === "yesterday" ? from : now;
      setFilterMode("custom");
      setFilterFrom(toDmy(from));
      setFilterTo(toDmy(to));
    }
  };

  /** Back from View Statements (client request, Jun 2026): the Search /
   *  Date filter chosen there must NEVER leak into the Customer Details
   *  screen — reset everything so the main ledger shows all data again. */
  const closeStmtList = () => {
    setStmtListOpen(false);
    setStmtFilterSheetOpen(false);
    setStmtRangeOpen(false);
    setStmtSearch("");
    setStmtFilter("all");
    setFilterMode("all");
    setFilterFrom("");
    setFilterTo("");
  };

  /** Apply the custom From/To range picked via the date cards. */
  const applyStmtRange = () => {
    const fromOk = ddmmyyyyToIsoDate(stmtRangeFrom);
    const toOk = ddmmyyyyToIsoDate(stmtRangeTo);
    if (!fromOk || !toOk) {
      toast.show("Pick both From and To dates", "error");
      return;
    }
    setStmtFilter("custom");
    setFilterMode("custom");
    setFilterFrom(stmtRangeFrom);
    setFilterTo(stmtRangeTo);
    setStmtRangeOpen(false);
  };

  // Trips still standing on their own in the ledger: not billed on an
  // invoice and not reserved by a draft/void convert invoice. One source
  // for rows, totals, trip count and the statement PDF — no duplicates.
  const ledgerTrips = useMemo(
    () => filteredTrips.filter((t) => !t.invoicedInInvoiceId && !reservedTripIds.has(t.id)),
    [filteredTrips, reservedTripIds],
  );

  const rows: Row[] = useMemo(() => {
    const combined: Row[] = [
      // Trips already billed on a GST invoice are hidden — the invoice row
      // supersedes them (shown as "Tax Invoice  N items").
      ...ledgerTrips.map((t) => ({ kind: "trip" as const, ...t })),
      ...filteredPayments.map((p) => ({ kind: "payment" as const, ...p })),
      ...filteredInvoices.map((q) => ({ kind: "invoice" as const, ...q })),
    ];
    return combined.sort(compareRows);
  }, [ledgerTrips, filteredPayments, filteredInvoices]);

  const totals = useMemo(() => {
    // When "All time" is active, opening + advance are included as usual.
    // When a date filter is active, opening/advance are excluded so the summary
    // reflects only the selected window's activity.
    const opening = filterWindow ? 0 : Number(customer?.openingBalance || 0);
    const advance = filterWindow ? 0 : Number(customer?.advancePayment || 0);
    const invoiceDebit = filteredInvoices.reduce(
      (s, q) => s + (Number(q.total) || 0),
      0,
    );
    const totalDebit = ledgerTrips.reduce((s, t) => s + t.amount, 0) + invoiceDebit;
    const totalCredit = filteredPayments.reduce((s, p) => s + p.amount, 0);
    return {
      opening,
      advance,
      totalDebit,
      totalCredit,
      net: opening + totalDebit - advance - totalCredit,
      // Invoiced trips are represented by their invoice's item count, so the
      // trip count only covers trips still waiting to be billed.
      tripCount: ledgerTrips.length,
    };
  }, [ledgerTrips, filteredPayments, filteredInvoices, customer, filterWindow]);

  // Local "YYYY-MM-DD" of today — re-checked every minute so trip ages
  // tick up by themselves after midnight without reopening the screen.
  const localDay = () => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  };
  const [todayKey, setTodayKey] = useState(localDay);
  useEffect(() => {
    const t = setInterval(() => setTodayKey((k) => (k === localDay() ? k : localDay())), 60000);
    return () => clearInterval(t);
  }, []);

  // Zoho-Books-style trip payment status (client request, Jun 2026).
  // All payments + advance are applied FIFO — opening balance first, then
  // trips / invoices oldest-first. Unpaid trips past the customer's credit
  // days (default 30) are OVERDUE.
  const tripStatus = useMemo(
    () =>
      customer
        ? computeDebitStatus(customer, trips, payments, invoices, todayKey)
        : new Map<string, DebitStatus>(),
    [customer, trips, payments, invoices, todayKey],
  );

  const dateRange = useMemo(() => {
    if (filterWindow) return activeRangeText;
    if (rows.length === 0) return "—";
    const first = rows[0].date;
    const last = rows[rows.length - 1].date;
    return `${formatDate(first)} → ${formatDate(last)}`;
  }, [rows, filterWindow, activeRangeText]);

  const materialName = (mid: string, denorm?: string) =>
    materials.find((m) => m.id === mid)?.name || denorm || "—";
  const vehicleNum = (vid?: string | null, denorm?: string) =>
    vid
      ? vehicles.find((v) => v.id === vid)?.number || denorm || ""
      : denorm || "";

  /** Statement-list helpers (reference-style screen, Oct 2026). */
  const ddMmmYy = (iso: string) => (toDate(iso) ? formatDate(iso) : "");
  /** DD-MM-YYYY helpers for the convert sheet's invoice-date field. */
  const dateFromDdMmYyyy = (v: string): Date | null => {
    const m = v.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (!m) return null;
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return isNaN(d.getTime()) ? null : d;
  };
  const isoFromDdMmYyyy = (v: string): string => {
    const d = dateFromDdMmYyyy(v);
    return d
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
      : "";
  };

  /** Lowercased haystack for the statement screen's free-text search. */
  const rowSearchText = (r: Row): string => {
    if (r.kind === "payment")
      return [r.receiptNo || "", r.method || "", (r as { note?: string }).note || "", "payment received"]
        .join(" ")
        .toLowerCase();
    if (r.kind === "invoice")
      return [formatInvNo(r.number), ...(r.items || []).map((i) => i.name || ""), "invoice"].join(" ").toLowerCase();
    return [
      materialName(r.materialId, r.materialName),
      (r as { siteLandmark?: string }).siteLandmark || "",
      "trip",
    ]
      .join(" ")
      .toLowerCase();
  };

  /**
   * Running balance after each row, computed in CHRONOLOGICAL order
   * (oldest → newest) so each entry reflects the ledger state right
   * after it. The card timeline renders rows newest-first, so each
   * card picks its balance from this map by (kind, id).
   *
   * Semantics: positive = customer owes (debit); negative = credit on
   * the customer's account. Opening balance seeds the trail; advance
   * payment credits it; filtered views start from 0 because `totals`
   * also excludes opening/advance in that case.
   */
  const balanceByRow = useMemo(() => {
    // Running balance follows the SAME order as the list (saved
    // date-time, client request Jun 2026): `rows` is newest-first, so
    // walk it oldest-first — the top card always shows the Net Balance.
    const chrono = [...rows].reverse();
    let bal = (totals.opening || 0) - (totals.advance || 0);
    const map = new Map<string, number>();
    for (const r of chrono) {
      if (r.kind === "trip") bal += Number(r.amount) || 0;
      else if (r.kind === "payment") bal -= Number(r.amount) || 0;
      else if (r.kind === "invoice") bal += Number(r.total) || 0;
      map.set(`${r.kind}:${r.id}`, bal);
    }
    return map;
  }, [rows, totals.opening, totals.advance]);

  /** Human-friendly "02 Oct 26" day label used for date dividers. */
  const dayLabel = (iso: string): string => {
    // Route through formatDate so full ISO timestamps (e.g.
    // 2026-10-09T18:30:00Z = 10 Oct in IST) get the SAME local day as
    // the date printed inside each card — slicing the raw ISO string
    // shifted the divider a day back (client report, Oct 2026).
    return formatDate(iso);
  };

  /** Compact INR formatter for the balance pill under each card. */
  const fmtBalPill = (n: number): string => {
    const sign = n > 0 ? "" : n < 0 ? "" : "";
    return `${sign}${formatCurrency(Math.abs(n))}`;
  };

  /**
   * Builds the ledger HTML that both the preview and the WhatsApp share
   * path use. Kept in one place so the customer sees the exact same
   * document you just previewed on screen.
   */
  // Statement PDF "POD photos" On/Off (Jun 2026) — remembered per device.
  const [showPodInPdf, setShowPodInPdf] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(POD_PDF_KEY)
      .then((v) => {
        if (v === "0") setShowPodInPdf(false);
      })
      .catch(() => {});
  }, []);
  const toggleShowPod = (v: boolean) => {
    setShowPodInPdf(v);
    AsyncStorage.setItem(POD_PDF_KEY, v ? "1" : "0").catch(() => {});
  };

  const buildCurrentLedgerHtml = () => {
    if (!customer) return "";
    // GST customers get the Zoho-style Statement of Accounts (invoices +
    // payments with FIFO allocation detail), others get the trip ledger.
    if ((customer.gstin || "").trim()) {
      const fy = (() => {
        const n = new Date();
        const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1;
        return `01 Apr ${y} – 31 Mar ${y + 1}`;
      })();
      const dmy = (iso: string) => formatDate(iso);
      const custForPdf: Customer = filterWindow
        ? { ...customer, openingBalance: 0, advancePayment: 0 }
        : customer;
      return buildGstStatementHTML({
        business: biz || {
          name: brandName,
          address: "",
          gstin: "",
          phone: "",
          email: "",
          logo: brandLogo || undefined,
        },
        customer: custForPdf,
        invoices: filteredInvoices,
        payments: filteredPayments,
        allocations: alloc?.paymentAllocations || {},
        rangeLabel: filterWindow
          ? `${dmy(filterWindow.fromIso)} – ${dmy(filterWindow.toIso)}`
          : fy,
      });
    }
    // If a filter is active, hide the customer's opening/advance from
    // the PDF so it matches what's on screen.
    const custForPdf: Customer = filterWindow
      ? { ...customer, openingBalance: 0, advancePayment: 0 }
      : customer;
    return buildLedgerHTML({
      brandName,
      brandLogo,
      customer: custForPdf,
      trips: ledgerTrips,
      payments: filteredPayments,
      invoices: filteredInvoices,
      materials,
      vehicles,
      drivers,
      showPod: showPodInPdf,
    });
  };

  /** Share the currently-previewed statement to the customer over WhatsApp. */
  const onShareFromPreview = async () => {
    if (!customer) return;
    const custForPdf: Customer = filterWindow
      ? { ...customer, openingBalance: 0, advancePayment: 0 }
      : customer;
    const html = pdfPreview.html || buildCurrentLedgerHtml();
    const summary = (customer.gstin || "").trim()
      ? buildGstStatementSummary({
          brandName,
          customer: custForPdf,
          invoices: filteredInvoices,
          payments: filteredPayments,
          rangeLabel: dateRange,
        })
      : buildStatementSummary({
          brandName,
          customer: custForPdf,
          trips: ledgerTrips,
          payments: filteredPayments,
          invoices: filteredInvoices,
        });
    try {
      await shareToWhatsApp({
        html,
        summary,
        phone: customer.phone,
        filename: docFileName(brandName, customer.name, "Statement", dateRange),
      });
    } catch (e) {
      console.log("Share PDF error", e);
    }
  };

  const onSharePdf = async () => {
    // Legacy direct-share path — retained for reference. The customer
    // ledger now opens the on-screen preview via `onOpenPreview` first
    // and shares from within the preview via `onShareFromPreview`.
    if (!customer) return;
    const custForPdf: Customer = filterWindow
      ? { ...customer, openingBalance: 0, advancePayment: 0 }
      : customer;
    const html = buildCurrentLedgerHtml();
    const summary = (customer.gstin || "").trim()
      ? buildGstStatementSummary({
          brandName,
          customer: custForPdf,
          invoices: filteredInvoices,
          payments: filteredPayments,
          rangeLabel: dateRange,
        })
      : buildStatementSummary({
          brandName,
          customer: custForPdf,
          trips: ledgerTrips,
          payments: filteredPayments,
          invoices: filteredInvoices,
        });
    try {
      await shareToWhatsApp({
        html,
        summary,
        phone: customer.phone,
        filename: docFileName(brandName, customer.name, "Statement", dateRange),
      });
    } catch (e) {
      console.log("Share PDF error", e);
    }
  };
  void onSharePdf;

  /** Statement List screen actions (client flow, Oct 2026):
      View Statements → pick range → statement list → Preview / Download / Share. */
  const onStmtShare = async () => {
    if (!customer || stmtActBusy) return;
    setStmtActBusy("share");
    try {
      await onShareFromPreview();
    } finally {
      setStmtActBusy("");
    }
  };
  const onStmtDownload = async () => {
    if (!customer || stmtActBusy) return;
    setStmtActBusy("download");
    try {
      // Android: saves the PDF file into the folder picked once (e.g.
      // Download). iOS: share sheet → Save to Files. Web: document tab.
      const res = await downloadPdf(
        buildCurrentLedgerHtml(),
        docFileName(brandName, customer.name, "Statement", dateRange),
      );
      if (res === "saved") toast.show("Statement PDF saved", "success");
    } catch (e: any) {
      console.log("Download PDF error", e);
      toast.show(e?.message ? `Download failed: ${e.message}` : "Download failed. Please try Share.", "error");
    } finally {
      setStmtActBusy("");
    }
  };

  const onEditRow = (row: Row) => {
    if (row.kind === "trip") {
      router.push(`/add-trip?editId=${row.id}`);
    } else if (row.kind === "invoice") {
      router.push(`/quote?editId=${row.id}`);
    } else {
      router.push(`/add-payment?editId=${row.id}`);
    }
  };

  const onDeleteRowConfirmed = async (row: Row) => {
    // Smooth fade-out first (same on every page), then remove.
    setFadingId(row.id);
    await waitCardFadeOut();
    if (row.kind === "invoice") {
      try {
        await deleteQuote(row.id);
      } catch (e: any) {
        setFadingId(null);
        appAlert("Credit notes exist", e?.message || "Cancel the credit notes first, then delete the invoice.", [{ text: "OK" }]);
        return;
      }
      await load();
      setFadingId(null);
      toast.success(`${formatInvNo(row.number)} deleted`);
      return;
    }
    // Trips & payments: hide now, really delete after the Undo window.
    const isTrip = row.kind === "trip";
    scheduleDelete(row.id, async () => {
      if (isTrip) {
        await deleteTrip(row.id);
      } else {
        await deletePayment(row.id);
        // Removing a payment may uncover an invoice it had settled — re-run
        // the FIFO settlement so its status flips back to Pending.
        try {
          await settleInvoicesForCustomer(row.customerId);
        } catch {
          /* best-effort */
        }
      }
    });
    if (isTrip) setTrips((l) => l.filter((x) => x.id !== row.id));
    else setPayments((l) => l.filter((x) => x.id !== row.id));
    setFadingId(null);
    toast.show(isTrip ? "Trip deleted" : "Payment deleted", "info", {
      durationMs: UNDO_MS,
      action: {
        label: "Undo",
        onPress: () => {
          if (cancelDelete(row.id)) {
            toast.success(isTrip ? "Trip restored" : "Payment restored");
            load();
          }
        },
      },
    });
  };

  /** Trips that haven't been billed on a GST invoice yet — the pool for the
   *  "Convert to GST Invoice" flow. Billing sequence: oldest → latest trip
   *  date, earlier time first within a day (createdAt as tiebreak). */
  const uninvoicedTrips = useMemo(
    () =>
      trips
        .filter((t) => {
          if (t.invoicedInInvoiceId) return false;
          if (reservedTripIds.has(t.id)) return false;
          // Same Trip-End rule as the ledger: only finished trips can be
          // billed — never drafts/loading placeholders or cancelled ones.
          const st = t.status || "published";
          return st === "published" || st === "completed";
        })
        .sort(
          (a, b) =>
            (a.date || "").localeCompare(b.date || "") ||
            (a.createdAt || "").localeCompare(b.createdAt || ""),
        ),
    [trips, reservedTripIds],
  );

  /** GST customers see the invoice-centric columns; non-GST customers see
   *  the detailed trip columns (site, qty, rate) instead of Status.
   *  Driven by the Customer Type field; legacy customers without it fall
   *  back to GSTIN presence. */
  const isGstCust = isGstCustomer(customer);
  // Rows for the on-screen ledger after the transaction-type select.
  // Running balances still come from the full `rows` list. GST customers
  // split Invoices / BOS; a non-GST customer's BOS option lists every
  // billed document. "Void" shows only the voided-invoices box below.
  const showDocs = txnFilter === "all" || txnFilter === "invoices" || txnFilter === "bos" || txnFilter === "drafts";
  const baseRows: Row[] =
    txnFilter === "all"
      ? rows
      : txnFilter === "void" || txnFilter === "drafts"
        ? []
        : rows.filter((r) =>
            txnFilter === "trips"
              ? r.kind === "trip"
              : txnFilter === "payments"
                ? r.kind === "payment"
                : r.kind === "invoice" &&
                  (!isGstCust || !!r.billOfSupply === (txnFilter === "bos")),
          );
  // Drafts sit in the SAME list (display only): never part of `rows`,
  // so running balances and totals are untouched.
  const draftSet = new Set(draftInvoices.map((d) => d.id));
  const visibleDrafts: Row[] = !showDocs
    ? []
    : draftInvoices
        .filter((d) =>
          inWindow(d.date) &&
          (txnFilter === "all" || txnFilter === "drafts" || !isGstCust || !!d.billOfSupply === (txnFilter === "bos")),
        )
        .map((d) => ({ kind: "invoice" as const, ...d }));
  const tsOf = (r: Row) => {
    const t = new Date((r as { createdAt?: string }).createdAt || (r.date ? r.date + "T00:00:00" : "")).getTime();
    return isNaN(t) ? 0 : t;
  };
  // Same order rule as `rows` (stable sort keeps the ledger order intact).
  const displayRows: Row[] = visibleDrafts.length
    ? [...baseRows, ...visibleDrafts].sort(compareRows)
    : baseRows;

  /** Open the convert modal — preselects every uninvoiced trip (or just `onlyId`). */
  const openConvertModal = (onlyId?: string) => {
    const preset: Record<string, boolean> = {};
    for (const t of uninvoicedTrips) if (!onlyId || t.id === onlyId) preset[t.id] = true;
    setConvertSelected(preset);
    // Always open collapsed, unless the saved rate is invalid.
    setConvertTaxOpen(!(convertGstPctNum > 0 && convertGstPctNum <= 28));
    setConvertOpen(true);
    // Restore the last-used GST rate (falls back to 5%).
    AsyncStorage.getItem(GST_RATE_KEY)
      .then((v) => {
        if (v && !isNaN(parseFloat(v))) {
          setConvertGstPct(v);
          // Saved rate invalid → open the panel so the user sees why.
          const n = parseFloat(v);
          if (!(n > 0 && n <= 28)) setConvertTaxOpen(true);
        }
      })
      .catch(() => {});
    // Default the invoice date to today (DD-MM-YYYY).
    const now = new Date();
    setConvertInvDate(
      `${String(now.getDate()).padStart(2, "0")}-${String(now.getMonth() + 1).padStart(2, "0")}-${now.getFullYear()}`,
    );
    // Preview the next invoice number (a PEEK — the counter is only
    // incremented for real when the invoice is actually created).
    setConvertInvNo("");
    (async () => {
      // Non-GST customer (or non-GST business) → Bill of Supply, no GST.
      // The invoice type follows the customer — it can't be picked wrong.
      const nonGstCust = !isGstCust;
      let bos = false;
      try {
        const scope = await getMyAdminScope();
        const s = (await apiGetBusinessSettings(scope)) as any;
        bos = s?.gstRegistered === false;
        AsyncStorage.setItem("gsm:gstRegistered", bos ? "0" : "1").catch(() => {});
        bos = bos || nonGstCust;
        setConvertBos(bos);
        const next = ((bos ? s?.bosCounter : s?.invoiceCounter) || 0) + 1;
        setConvertInvNo(`${bos ? "BOS" : "INV"}-${String(next).padStart(3, "0")}`);
      } catch {
        bos = nonGstCust || (await AsyncStorage.getItem("gsm:gstRegistered").catch(() => null)) === "0";
        setConvertBos(bos);
        setConvertInvNo(`${bos ? "BOS" : "INV"}-${String(Date.now()).slice(-6)}`);
      }
    })();
  };
  // Opened from Create Invoice "Bill trips" → open the trip picker once.
  const convertDoneRef = useRef(false);
  useEffect(() => {
    if (convert === "1" && !convertDoneRef.current && !isSupervisor && uninvoicedTrips.length > 0) {
      convertDoneRef.current = true;
      router.setParams({ convert: undefined } as any);
      openConvertModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convert, uninvoicedTrips.length]);

  // Add Trip → "Create Invoice": open the convert sheet for that trip once
  // it shows up in this customer's uninvoiced list.
  useEffect(() => {
    const tid = pendingConvertRef.current;
    if (!tid || !customer || isSupervisor) return;
    if (!uninvoicedTrips.some((t) => t.id === tid)) return;
    pendingConvertRef.current = null;
    openConvertModal(tid);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uninvoicedTrips, customer]);

  /** Create a GST invoice from the selected trips and mark them as invoiced. */
  const onConvertTripsToInvoice = async (mode: "draft" | "sent" = "sent") => {
    if (!customer || !id || convertSaving) return;
    const picked = uninvoicedTrips.filter((t) => convertSelected[t.id]);
    if (picked.length === 0) return;
    setConvertSaving(true);
    try {
      // Invoice number always comes from the server-side atomic counter
      // (same source the Create Invoice form uses) — it never collides
      // with existing invoices, even if this device's cache is stale.
      // Falls back to a timestamp suffix when offline.
      let number: string;
      // Non-GST business → this becomes a Bill of Supply (BOS series, no GST).
      const bos = convertBos;
      try {
        const scope = await getMyAdminScope();
        const r = await apiNextInvoiceNumber(scope, bos ? "bos" : undefined);
        number = `${bos ? "BOS" : "INV"}-${String(r.invoiceCounter || 1).padStart(3, "0")}`;
      } catch {
        number = `${bos ? "BOS" : "INV"}-${String(Date.now()).slice(-6)}`;
      }
      const gstHalf = bos ? 0 : convertGstHalf;
      // Turn each trip into an invoice line item. No DC number in the
      // description (per client), and the standard sand/aggregate HSN.
      // GST rate comes from the editable field in the convert sheet —
      // split equally between CGST and SGST.
      const items = picked.map((t) => ({
        id: `${t.id}-item`,
        name: materialName(t.materialId, t.materialName) || "Material",
        description: materials.find((m) => m.id === t.materialId)?.description || "",
        hsn: (materials.find((m) => m.id === t.materialId)?.hsn || "").trim() || "25051011",
        qty: Number(t.quantity) || 0,
        rate: Number(t.rate) || 0,
        cgstPct: gstHalf,
        sgstPct: gstHalf,
      }));
      const subTotal = items.reduce((s, it) => s + it.qty * it.rate, 0);
      const r2 = (n: number) => Math.round(n * 100) / 100;
      const cgst = r2(items.reduce((s, it) => s + (it.qty * it.rate * it.cgstPct) / 100, 0));
      const sgst = r2(items.reduce((s, it) => s + (it.qty * it.rate * it.sgstPct) / 100, 0));
      const total = r2(subTotal + cgst + sgst);
      const invoiceId = `inv-${Date.now().toString(36)}`;
      // Invoice date picked in the sheet (DD-MM-YYYY → ISO); falls back
      // to today. Kept separate from `createdAt` (the transaction time),
      // and it is what prints on the invoice PDF.
      const isoDate = isoFromDdMmYyyy(convertInvDate) || new Date().toISOString().slice(0, 10);
      const rec: QuoteRecord = {
        id: invoiceId,
        number,
        documentType: "invoice",
        billOfSupply: bos,
        date: isoDate,
        // Due = invoice date + customer's credit days (matches list status).
        dueDate: (() => {
          const d = new Date(`${isoDate}T00:00:00`);
          d.setDate(d.getDate() + Math.max(0, Number(customer.creditDays) || 0));
          return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
        })(),
        billToName: customer.name,
        billToLegalName: (customer.ledgerName || "").trim(),
        billToGstin: customer.gstin || "",
        billToAddress: (customer.address || "").trim(),
        placeOfSupply: "Telangana (36)",
        customerId: id,
        items,
        subTotal: +subTotal.toFixed(2),
        cgstAmount: +cgst.toFixed(2),
        sgstAmount: +sgst.toFixed(2),
        total,
        notes: "Converted from delivery trips.",
        // Draft: trips stay as loads (reserved) until Mark as Sent; Sent:
        // saveQuote bills them right away. Either way the link happens in
        // one place (store.saveQuote → pendingTripIds).
        status: mode,
        pendingTripIds: picked.map((t) => t.id),
        createdAt: new Date().toISOString(),
      } as any;
      await saveQuote(rec);
      setConvertOpen(false);
      // Mark BEFORE the reload so the new card mounts already fading in.
      if (mode === "sent") flashRow(invoiceId);
      await load();
      toast.success(
        mode === "draft"
          ? `Draft ${number} saved — loads stay in the balance until you Mark as Sent`
          : `${number}  ${picked.length} trip${picked.length === 1 ? "" : "s"} billed`,
      );
    } catch (e: any) {
      toast.error(e?.message || "Failed to convert trips");
    } finally {
      setConvertSaving(false);
    }
  };

  const buildInvoiceInput = (rec: QuoteRecord) => ({
    documentType: "invoice" as const,
    billOfSupply: !!rec.billOfSupply,
    quoteNumber: rec.number,
    quoteDate: rec.date,
    poNumber: rec.poNumber || undefined,
    dueDate: rec.dueDate || undefined,
    amountPaid: tripStatus.get(rec.id)?.paid,
    credits: (() => {
      let left = tripStatus.get(rec.id)?.paid || 0;
      return payments
        .filter((p) => (p as any).isCreditNote && p.invoiceId === rec.id)
        .map((p) => {
          const a = Math.min(Number(p.amount) || 0, left);
          left -= a;
          return { number: p.receiptNo || "CN", amount: +a.toFixed(2) };
        });
    })(),
    business: biz || {
      name: brandName,
      address: "",
      gstin: "",
      phone: customer?.phone || "",
      email: "",
    },
    billTo: {
      name: rec.billToLegalName || rec.billToName,
      gstin: rec.billToGstin || undefined,
      address: rec.billToAddress || undefined,
    },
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

  const docBiz = () => ({
    name: biz?.name || brandName,
    address: biz?.address,
    phone: biz?.phone,
    email: biz?.email,
    gstin: biz?.gstin,
    logo: biz?.logo,
  });
  const rowTime = (row: any) => {
    const d = row?.createdAt ? new Date(row.createdAt) : null;
    return d && !isNaN(d.getTime()) ? fmtTime(d) : "";
  };
  const openReceipt = (row: any) => {
    const html = buildReceiptHTML({
      business: docBiz(),
      customerName: customer?.name || "",
      customerPhone: customer?.phone,
      receiptNo: row.receiptNo,
      date: formatDate(row.date),
      amount: Number(row.amount) || 0,
      method: paymentMethodNote(row.method, row.note) || undefined,
      balanceAfter: balanceByRow.get(`payment:${row.id}`) ?? null,
    });
    setDocPreview({ open: true, html, title: `Payment Receipt ${row.receiptNo || ""}`.trim(), kind: "receipt", row });
  };
  const openChallan = (row: any, showRates = true) => {
    const veh = row.vehicleNumber || vehicles.find((v) => v.id === row.vehicleId)?.number;
    const drv = row.driverName || drivers.find((d) => d.id === row.driverId)?.name;
    const html = buildChallanHTML({
      business: docBiz(),
      customerName: customer?.name || "",
      customerPhone: customer?.phone,
      dcNo: row.dcNo ? formatDcNo(row.dcNo) : null,
      date: formatDate(row.date),
      time: rowTime(row),
      site: [row.siteLandmark, row.siteLocation].filter(Boolean).join(" · ") || row.deliveryAddress || null,
      vehicleNo: veh || null,
      driverName: drv || null,
      material: materialName(row.materialId, row.materialName),
      qty: Number(row.quantity) || 0,
      rate: Number(row.rate) || 0,
      amount: Number(row.amount) || undefined,
      showRates,
    });
    setDocPreview({
      open: true,
      html,
      title: `Delivery Challan${row.dcNo ? ` DC ${formatDcNo(row.dcNo)}` : ""}`,
      kind: "challan",
      row,
      showRates,
    });
  };
  const onShareDoc = async () => {
    if (!customer || !docPreview.row) return;
    const r = docPreview.row;
    const isRc = docPreview.kind === "receipt";
    await shareToWhatsApp({
      html: docPreview.html,
      summary: isRc
        ? `Payment Receipt${r.receiptNo ? ` ${r.receiptNo}` : ""}: ${formatCurrency(Number(r.amount) || 0)} received on ${formatDate(r.date)}. Thank you!`
        : `Delivery Challan${r.dcNo ? ` DC ${formatDcNo(r.dcNo)}` : ""} · ${materialName(r.materialId, r.materialName)} · Qty ${Number(r.quantity) || 0} · ${formatDate(r.date)}`,
      phone: customer.phone,
      filename: docFileName(brandName, customer.name, isRc ? "Receipt" : "Delivery-Challan", isRc ? r.receiptNo : r.dcNo),
    });
  };

  const onViewInvoice = (rec: QuoteRecord) => {
    const html = buildQuoteHTML(buildInvoiceInput(rec));
    setInvoicePreview({ open: true, html, rec });
  };

  /** Share the previewed invoice PDF to the customer over WhatsApp. */
  const onShareInvoiceFromPreview = async () => {
    const rec = invoicePreview.rec;
    if (!rec || !customer) return;
    const inp = buildInvoiceInput(rec);
    await shareToWhatsApp({
      html: invoicePreview.html || buildQuoteHTML(inp),
      summary: buildQuoteSummary(inp),
      phone: customer.phone,
      filename: docFileName(brandName, customer.name, "GST-Invoice", rec.number),
    });
  };

  /** Amount still due on an invoice (payments + credit notes applied). */
  const invDue = (r: QuoteRecord) => tripStatus.get(r.id)?.due ?? (Number(r.total) || 0);
  const goRecordPayment = (r: QuoteRecord) => {
    const note = `${r.billOfSupply ? "Bill" : "Invoice"} ${r.number}`;
    router.push(`/add-payment?customerId=${id}&amount=${invDue(r)}&note=${encodeURIComponent(note)}&invoiceId=${r.id}` as any);
  };

  /** Bill of Supply rows get their own, smaller menu — no Credit Note,
   *  WhatsApp or Void (those are GST-invoice features). */
  const bosActions = <A extends { key: string; label: string }>(row: Row | undefined, list: A[]): A[] => {
    if (!row || row.kind !== "invoice") return list;
    const inv = invoices.find((q) => q.id === row.id);
    if (!(inv?.billOfSupply ?? (row as any).billOfSupply)) return list;
    const order = ["view", "print", "pay", "attach", "edit", "delete"];
    const rename: Record<string, string> = { edit: "Edit Bill", delete: "Delete Bill" };
    return order
      .map((k) => list.find((a) => a.key === k))
      .filter((a): a is A => !!a)
      .map((a) => (rename[a.key] ? { ...a, label: rename[a.key] } : a));
  };

  /** Print one invoice — read-only (same as Invoices page ⋮ → Print). */
  const onPrintInvoice = async (rec: QuoteRecord) => {
    try {
      await printPdf(buildQuoteHTML(buildInvoiceInput(rec)), docFileName(brandName, customer?.name || rec.billToName, "GST-Invoice", rec.number));
    } catch (e: any) {
      toast.show(e?.message || "Print failed", "error");
    }
  };

  /** Same guards as the Invoices page: GST lock, active credit notes, live E-Way Bill. */
  const onVoidPressed = async (r: QuoteRecord) => {
    const lockMsg = await gstLockedMessage(r.date);
    if (lockMsg) return appAlert("GST month locked", lockMsg, [{ text: "OK" }]);
    const cns = await listCreditNotes();
    if (cns.some((c) => c.invoiceId === r.id))
      return appAlert("Credit notes exist", `${formatInvNo(r.number)} has active credit notes. Cancel them first, then void the invoice.`, [{ text: "OK" }]);
    if (r.ewb?.status === "generated" && ["active", "expiring"].includes(ewbStatus(r)?.key || ""))
      return appAlert("E-Way Bill is active", `${formatInvNo(r.number)} has an active E-Way Bill. Cancel the E-Way Bill first (within 24 hours of generation), then void the invoice.`, [{ text: "OK" }]);
    setVoidRec(r);
  };

  const saveAttachments = async (rec: QuoteRecord, next: string[]) => {
    const updated = { ...rec, attachments: next };
    setAttRec(updated);
    setInvoices((list) => list.map((q) => (q.id === rec.id ? updated : q)));
    try {
      await saveQuote(updated);
    } catch (e: any) {
      toast.show(e?.message || "Couldn't save the photo", "error");
    }
  };

  const onDeleteCustomerConfirmed = async () => {
    if (!id) return;
    await deleteCustomer(id);
    toast.success("Customer deleted.");
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/customers");
  };

  const onToggleFollowUp = async () => {
    if (!id || !customer) return;
    if (customer.followUp) {
      // Remember who flagged the customer BEFORE we clear the fields.
      const flaggedBy = customer.followUpByUserId || null;
      // Already flagged → clear it
      await updateCustomer(id, {
        followUp: false,
        followUpAt: null,
        followUpNote: "",
        followUpByUserId: null,
      });
      // Ping the supervisor who originally set the flag — falls back to
      // the entire supervisor role if we don't have a specific user id
      // (e.g. legacy follow-ups created before this feature shipped).
      if (me && me.role !== "supervisor") {
        try {
          await pushSystemNotification({
            kind: "followup_cleared",
            title: "Follow-up cleared",
            body: `${me?.name || "Admin"} cleared the follow-up flag on ${customer.name}`,
            href: `/customer/${customer.id}`,
            targetRole: flaggedBy ? null : "supervisor",
            targetUserId: flaggedBy || null,
            excludeUserIds: [me.id],
          });
        } catch {
          /* best-effort */
        }
      }
      await load();
    } else {
      // Not flagged → open modal to pick date + note
      const today = new Date();
      const dd = String(today.getDate()).padStart(2, "0");
      const mm = String(today.getMonth() + 1).padStart(2, "0");
      const yyyy = today.getFullYear();
      setFollowUpModal({
        open: true,
        date: `${dd}-${mm}-${yyyy}`,
        note: "",
      });
    }
  };

  // Customer Profile → "Statement" opens the statements list once.
  const stmtOpenedRef = useRef(false);
  useEffect(() => {
    if (statement !== "1" || !customer || stmtOpenedRef.current) return;
    stmtOpenedRef.current = true;
    setStmtListOpen(true);
  }, [statement, customer]);

  // Auto-open the follow-up modal when the caller passed `?openFollowUp=1`
  // (e.g. from the Customers-tab 3-dot menu). Fires once per navigation.
  useEffect(() => {
    if (openFollowUp !== "1") return;
    if (!customer) return;
    if (customer.followUp) return; // already flagged, nothing to do
    if (followUpModal.open) return; // already open
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, "0");
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const yyyy = today.getFullYear();
    setFollowUpModal({
      open: true,
      date: `${dd}-${mm}-${yyyy}`,
      note: "",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openFollowUp, customer?.id]);

  const onSaveFollowUp = async () => {
    if (!id || !customer) return;
    // Parse DD-MM-YYYY → ISO
    const m = followUpModal.date.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    let iso = new Date().toISOString();
    if (m) {
      const d = new Date(
        parseInt(m[3], 10),
        parseInt(m[2], 10) - 1,
        parseInt(m[1], 10),
      );
      if (!isNaN(d.getTime())) iso = d.toISOString();
    }
    await updateCustomer(id, {
      followUp: true,
      followUpAt: iso,
      followUpNote: followUpModal.note.trim() || undefined,
      followUpByUserId: me?.id || null,
    });
    setFollowUpModal({ open: false, date: "", note: "" });
    await load();
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceHome }}>
      <InvoiceSummarySheet
        inv={summaryId ? [...invoices, ...draftInvoices, ...voidedInvoices].find((q) => q.id === summaryId && q.customerId === id) || null : null}
        status={summaryId ? tripStatus.get(summaryId) : undefined}
        payments={summaryId ? payments.filter((p) => p.invoiceId === summaryId) : []}
        onClose={() => setSummaryId(null)}
        onRecordPayment={() => {
          const sid = summaryId;
          setSummaryId(null);
          router.push(`/add-payment?customerId=${id}&invoiceId=${sid}` as any);
        }}
        onEdit={() => {
          const sid = summaryId;
          setSummaryId(null);
          router.push(`/quote?editId=${sid}`);
        }}
      />
      <ScreenHeader
        title={customer?.name || "Customer"}
        subtitle={customer ? [customer.phone, isGstCust ? "GST" : "Non-GST"].filter(Boolean).join(" · ") : "Ledger & statement"}
        onTitlePress={customer && !isSupervisor ? () => router.push(`/customer-profile?id=${customer.id}` as any) : undefined}
        right={
          <HeaderActions
            phone={customer?.phone}
            name={customer?.name}
            onMore={() => setMenuOpen(true)}
            callTestID="ledger-call-btn"
            moreTestID="ledger-menu-btn"
          />
        }
      />

      <ScrollView ref={scrollRef} contentContainerStyle={{ paddingBottom: insets.bottom + 200 }}>
        <View ref={contentRef} collapsable={false}>
        {/* Summary Card — identity header (avatar / name / date range /
            address) removed per client request, Oct 2026: the screen
            header above already shows the customer name + phone, so the
            card now starts directly with the follow-up pill / filters. */}
        <View style={[styles.summary, { borderLeftColor: totals.net > 0.5 ? colors.error : totals.net < -0.5 ? colors.success : colors.border }]}>
          {customer?.followUp ? (
            <Pressable
              testID="ledger-followup-pill"
              onPress={onToggleFollowUp}
              style={styles.followUpPill}
              hitSlop={6}
            >
              <Ionicons name="notifications" size={13} color="#B45309" />
              <Text style={styles.followUpText}>
                Follow-up on{customer.followUpAt
                  ? ` ${formatDate(customer.followUpAt.slice(0, 10))}`
                  : ""}
                {customer.followUpNote ? `  ${customer.followUpNote}` : ""}
              </Text>
              <Text style={styles.followUpClear}>Clear</Text>
            </Pressable>
          ) : null}

          {/* Date filters moved into the "View Statements" bottom sheet
              (client request, Oct 2026) — no on-page filter UI here. */}

          <Text style={styles.sumLbl}>{totals.net < -0.5 ? "Advance · Refund due" : "You'll Get"}</Text>
          <Text
            testID="ledger-net"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.sumAmt,
              { color: totals.net > 0.5 ? colors.error : totals.net < -0.5 ? colors.success : colors.onSurface },
            ]}
          >
            {formatCurrency(Math.abs(totals.net))}
          </Text>
          <View style={styles.sumRow}>
            {(
              [
                [`Opening${totals.opening > 0 ? " Dr" : totals.opening < 0 ? " Cr" : ""}`, Math.abs(totals.opening), "ledger-opening", colors.onSurface],
                ["Sales", totals.totalDebit, "ledger-total-debit", colors.onSurface],
                ["Received", totals.totalCredit + totals.advance, "ledger-total-credit", colors.success],
              ] as const
            ).map(([l, v, tid, tint]) => (
              <View key={tid} style={styles.sumCell} testID={`${tid}-cell`}>
                <Text style={styles.cellLbl} numberOfLines={1}>{l}</Text>
                <Text
                  style={[
                    styles.cellVal,
                    // Size by length so the full amount always fits — never "…".
                    { color: v > 0.5 ? tint : colors.onSurface, fontSize: formatCurrency(v).length > 11 ? 11 : formatCurrency(v).length > 10 ? 12 : formatCurrency(v).length > 8 ? 13 : 14 },
                  ]}
                  numberOfLines={1}
                  ellipsizeMode="clip"
                  adjustsFontSizeToFit
                  testID={tid}
                >
                  {formatCurrency(v)}
                </Text>
              </View>
            ))}
          </View>
          {(() => {
            const last = [...payments]
              .filter((p) => !(p as any).isCreditNote && (Number(p.amount) || 0) > 0)
              .sort((x, y) => (new Date(y.date).getTime() - new Date(x.date).getTime()) || String((y as any).createdAt || "").localeCompare(String((x as any).createdAt || "")))[0];
            return (
              <View style={styles.lastPaid}>
                <Ionicons name="time-outline" size={14} color={colors.muted} />
                <Text style={styles.lastPaidText} testID="ledger-last-received" numberOfLines={1}>
                  {last ? `Last received ${formatCurrency(last.amount)} on ${formatDate(last.date)}` : "No payments yet"}
                </Text>
              </View>
            );
          })()}

          {/* GST customer — Zoho-style split of the balance: billed dues,
              how much of it is overdue, and trips not yet invoiced. */}
          {isGstCust ? (() => {
            const invIds = new Set(invoices.map((q) => q.id));
            let billed = 0;
            let overdue = 0;
            tripStatus.forEach((st, id) => {
              // Overdue = every overdue row (invoices AND trips not yet invoiced).
              if (st.tone === "overdue") overdue += st.due;
              if (invIds.has(id)) billed += st.due;
            });
            const unbilled = uninvoicedTrips.reduce((a, t) => a + (Number(t.amount) || 0), 0);
            return (
              <View style={styles.gstSplitRow} testID="ledger-gst-split">
                <View style={styles.gstSplitItem}>
                  <Text style={styles.gstSplitLbl}>Invoiced due</Text>
                  <Text style={styles.gstSplitVal} numberOfLines={1} testID="ledger-gst-billed-due">{formatCurrency(billed)}</Text>
                </View>
                <View style={styles.vDiv} />
                <View style={styles.gstSplitItem}>
                  <Text style={styles.gstSplitLbl}>Overdue</Text>
                  <Text style={[styles.gstSplitVal, overdue > 0.5 && { color: colors.error }]} numberOfLines={1} testID="ledger-gst-overdue">{formatCurrency(overdue)}</Text>
                </View>
                <View style={styles.vDiv} />
                <View style={styles.gstSplitItem}>
                  <Text style={styles.gstSplitLbl}>Not invoiced</Text>
                  <Text style={[styles.gstSplitVal, unbilled > 0.5 && { color: "#B45309" }]} numberOfLines={1} testID="ledger-gst-unbilled">{formatCurrency(unbilled)}</Text>
                </View>
              </View>
            );
          })() : null}

          {/* Advance shows in one slim line; Opening lives only in the list. */}
          {totals.advance !== 0 ? (
            <View style={styles.openingBanner}>
              <View style={styles.openingItem} testID="ledger-advance-banner">
                <Text style={[styles.openingLabel, { color: colors.success }]}>Advance</Text>
                <Text
                  testID="ledger-advance-amount"
                  numberOfLines={1}
                  style={[styles.openingValue, { color: colors.success }]}
                >
                  {formatCurrency(totals.advance)} (Cr)
                </Text>
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.ctaWrap}>
          {/* View Statements → opens the full Statement List screen
              directly. Date-range presets are inline chips on that
              screen (client request Oct 2026). */}
          {/* Transaction-type select (50/50 beside View Statements);
              options follow the customer's GST status. */}
          <View style={styles.shareCtaRow}>
            <TxnFilterButton
              value={txnFilter}
              open={txnMenuOpen}
              onToggle={() => setTxnMenuOpen((o) => !o)}
            />
            <Pressable
              testID="ledger-view-pdf-btn"
              onPress={() => setStmtListOpen(true)}
              style={[styles.shareCta, styles.shareCtaFlex, styles.stmtHalf]}
            >
              <Ionicons name="document-text" size={16} color={colors.brand} />
              <Text style={[styles.shareCtaText, { fontSize: 12.5 }]} numberOfLines={1}>View Statements</Text>
            </Pressable>
          </View>
          {txnMenuOpen ? (
            <TxnFilterMenu
              options={txnFilterOptions(isGstCust)}
              value={txnFilter}
              onSelect={(v) => {
                setTxnFilter(v);
                setTxnMenuOpen(false);
              }}
            />
          ) : null}

          {/* One entry for GST billing (Zoho-style "New Invoice"): the sheet
              offers From pending trips or a blank invoice. */}
          {!isSupervisor && isGstCust ? (
            <Pressable
              testID="ledger-convert-gst-btn"
              onPress={() => (uninvoicedTrips.length > 0 ? setNewInvOpen(true) : customer && router.push(`/quote?type=invoice&customerId=${customer.id}` as any))}
              style={[
                styles.shareCta,
                { backgroundColor: "#DBEAFE", borderColor: "#93C5FD", marginTop: spacing.sm, paddingVertical: 10 },
              ]}
            >
              <Ionicons
                name="add-circle-outline"
                size={17}
                color={colors.info}
              />
              <Text style={[styles.shareCtaText, { color: colors.info, fontSize: 13 }]} numberOfLines={1}>
                New GST Invoice{uninvoicedTrips.length > 0 ? ` · ${uninvoicedTrips.length} trip${uninvoicedTrips.length === 1 ? "" : "s"} pending` : ""}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Card timeline — client redesign (Oct 2026): the old wide table
            is replaced with a mobile-first list where every entry is its
            own card. Trips, Payments and (for GST customers) Invoices
            are visually distinct — never mixed into a single card.
            Running balance under each amount; day dividers between
            different dates; opening + advance stay as top summary pills. */}
        <View style={styles.timelineWrap}>
          {rows.length === 0 && !visibleDrafts.length && !totals.opening && !totals.advance ? (
            <View style={{ marginTop: spacing.sm }}>
              <EmptyScene testID="ledger-empty-scene" title="No transactions yet" hint="Add a trip or payment to begin" />
            </View>
          ) : (
            <>
              {txnFilter !== "all" && displayRows.length === 0 && !(txnFilter === "void" && voidedInvoices.length) ? (
                <View style={styles.emptyBox} testID="ledger-txn-filter-empty">
                  <Text style={styles.emptyText}>No entries of this type.</Text>
                </View>
              ) : null}
              {displayRows.map((row, idx) => {
                const prev = displayRows[idx - 1];
                // Group by the LOCAL day of the REAL creation time —
                // the same key the list is sorted by (client request,
                // Oct 2026) — so a backdated trip added today still sits
                // under today's heading and headings never fragment.
                const rowDay = (r: Row) => formatDate(r.date);
                const showDayHdr = !prev || rowDay(prev) !== rowDay(row);
                const next = displayRows[idx + 1];
                const isLastOfDay = !next || rowDay(next) !== rowDay(row);
                const bal = balanceByRow.get(`${row.kind}:${row.id}`) ?? 0;
                const isDraft = row.kind === "invoice" && draftSet.has(row.id);
                // eslint-disable-next-line react-hooks/purity
                const draftAgeDays = isDraft ? Math.floor((Date.now() - tsOf(row)) / 86400000) : 0;
                const createdAt = (row as { createdAt?: string }).createdAt || "";
                // 12-hour clock from the REAL saved time, e.g. "03:27 PM"
                // (client request, Jun 2026). Built by hand so Android /
                // Hermes never falls back to a 24-hour "15:27".
                const time = (() => {
                  const d = createdAt ? new Date(createdAt) : null;
                  if (!d || isNaN(d.getTime())) return "";
                  return fmtTime(d);
                })();

                let typeTone: string = colors.warningStrong;
                let typeIcon: keyof typeof Ionicons.glyphMap = "cube-outline";
                let amount = `+ ${formatCurrency(row.kind === "trip" ? row.amount : row.kind === "invoice" ? row.total : 0)}`;
                let amtColor: string = colors.onSurface;

                if (row.kind === "payment" && (row as any).isCreditNote) {
                  typeTone = colors.success;
                  typeIcon = "remove-circle-outline";
                  amount = `− ${formatCurrency(row.amount)}`;
                  amtColor = colors.success;
                } else if (row.kind === "payment") {
                  typeTone = colors.success;
                  typeIcon = "arrow-down-circle";
                  amount = `− ${formatCurrency(row.amount)}`;
                  amtColor = colors.success;
                } else if (row.kind === "invoice") {
                  typeTone = colors.info;
                  typeIcon = (row.number || "").toUpperCase().startsWith("BOS")
                    ? "document-text-outline"
                    : "receipt-outline";
                  if (isDraft) {
                    // Not sent → not in balance: no "+", muted amount.
                    typeTone = colors.muted;
                    amount = formatCurrency(row.total);
                    amtColor = colors.onSurfaceSecondary;
                  }
                }

                return (
                  <View key={`${row.kind}-${row.id}`}>
                    {showDayHdr ? (
                      // Day divider fades + collapses with the day's LAST row.
                      <NewTripHighlight
                        active={false} quiet
                        removing={row.id === fadingId && (!displayRows[idx + 1] || rowDay(displayRows[idx + 1]) !== rowDay(row))}
                      >
                      <View style={styles.dayDivider}>
                        <View style={styles.dayDividerLine} />
                        <Text style={styles.dayDividerLabel}>
                          {dayLabel(row.date)}
                        </Text>
                        <View style={styles.dayDividerLine} />
                      </View>
                      </NewTripHighlight>
                    ) : null}
                    <NewTripHighlight
                      active={row.id === flashId}
                      removing={row.id === fadingId}
                      showBadge={row.id !== highlight}
                      bottomInset={0}
                      // Tint matches this row's exact shape (no gap / soft edge).
                      tintShape={[styles.tintFlush, showDayHdr && styles.rowFirst, isLastOfDay && styles.rowLast]}
                      scrollRef={scrollRef}
                      contentRef={contentRef}
                    >
                    <Pressable
                      testID={isDraft ? `ledger-draft-${row.id}` : `ledger-row-${row.id}`}
                      onPress={() =>
                        isDraft
                          ? setDraftSheet(row as QuoteRecord)
                          : row.kind === "payment" && (row as any).isCreditNote
                          ? setCnInvoice(invoices.find((q) => q.id === (row as Payment).invoiceId) || null)
                          : setRowSheet({ open: true, row })
                      }
                      style={({ pressed }) => [
                        styles.timelineCard,
                        showDayHdr && styles.rowFirst,
                        isLastOfDay && styles.rowLast,
                        !showDayHdr && styles.rowDivider,
                        pressed && { backgroundColor: colors.surfaceSecondary },
                      ]}
                    >
                      <View style={styles.cardBody}>
                        <View style={[styles.rowDot, { backgroundColor: typeTone + "1A" }]}>
                          <Ionicons name={typeIcon} size={16} color={typeTone} />
                        </View>
                        <View style={styles.cardBodyLeft}>
                          {row.kind === "trip" ? (
                            <>
                              <View style={styles.titleRow}>
                                <Text style={[styles.cardTitle, { flexShrink: 1 }]} numberOfLines={1}>
                                  {materialName(row.materialId, row.materialName)}
                                </Text>
                              </View>
                              {(() => {
                                // Vehicle lives in trip details only; site moves to the 3rd line.
                                const q = Number(row.quantity) || 0;
                                // Qty × Rate alone on line 2 — always shown in full.
                                return q ? (
                                  <Text style={styles.cardSub} testID={`trip-qty-${row.id}`}>
                                    {`Qty: ${parseFloat(q.toFixed(3))} × ${formatCurrency(row.rate)}`}
                                  </Text>
                                ) : null;
                              })()}
                            </>
                          ) : row.kind === "payment" ? (
                            <>
                              <Text style={styles.cardTitle} numberOfLines={1}>
                                {(row as any).isCreditNote ? "Credit Note" : "Received"}
                              </Text>
                              {(() => {
                                // Method + note, never printed twice ("Google Pay • INV-107").
                                // Cheque / method details on line 2, time alone on line 3.
                                const det = paymentMethodNote(row.method, row.note) || "";
                                return (
                                  <>
                                    {/* Line 2: method / note in full (up to 2 lines). */}
                                    {det ? (
                                      <Text style={styles.cardSub} numberOfLines={2} maxFontSizeMultiplier={1.1} testID={`payment-detail-${row.id}`}>{det}</Text>
                                    ) : null}
                                    {/* Line 3: [#052] pill · time. */}
                                    {row.receiptNo || time ? (
                                      <View style={styles.metaLine}>
                                        {row.receiptNo ? (
                                          <View style={styles.refPill}>
                                            <Text style={styles.refPillText} numberOfLines={1} maxFontSizeMultiplier={1.1}>{row.receiptNo}</Text>
                                          </View>
                                        ) : null}
                                        {time ? (
                                          <Text style={[styles.cardMetaText, { flexShrink: 0 }]} numberOfLines={1} maxFontSizeMultiplier={1.1} testID={`payment-time-${row.id}`}>{time}</Text>
                                        ) : null}
                                      </View>
                                    ) : null}
                                  </>
                                );
                              })()}
                            </>
                          ) : (
                            <>
                              <View style={styles.titleRow}>
                              <Text style={[styles.cardTitle, { flexShrink: 1 }]} numberOfLines={1}>
                                {(() => {
                                  // Zoho-style "INV-111" — stored value is "INV-000111".
                                  const num = row.number || "";
                                  const m = num.match(/^(INV|BOS)[-\s]?0*(\d+)$/i);
                                  if (m) return `${m[1].toUpperCase()}-${m[2].padStart(3, "0")}`;
                                  return num || "Tax Invoice";
                                })()}
                              </Text>
                              {isDraft ? <Ionicons name="create-outline" size={14} color={colors.muted} /> : null}
                              </View>
                              {(() => {
                                // Invoice No → "Total 3 Items" → time (client layout, Nov 2026).
                                const n = (row.items || []).filter((i) => (i.name || "").trim() || Number(i.qty) || Number(i.rate)).length;
                                const summary = n ? `Total ${n} ${n === 1 ? "Item" : "Items"}` : "";
                                return (
                                  <>
                                    {summary ? (
                                      <Text style={styles.cardSub} numberOfLines={1} testID={`invoice-items-summary-${row.id}`}>{summary}</Text>
                                    ) : null}
                                    {time ? (
                                      <Text style={[styles.cardMetaText, { marginTop: 2 }]} numberOfLines={1} testID={`invoice-time-${row.id}`}>{time}</Text>
                                    ) : null}
                                  </>
                                );
                              })()}
                            </>
                          )}
                          {(() => {
                            const site =
                              row.kind === "trip"
                                ? [row.siteLandmark, row.siteLocation].filter(Boolean).join(" · ") || row.deliveryAddress || ""
                                : "";
                            // Trips: line 3 = site (wraps, never cut) · time.
                            if (row.kind !== "trip" || (!site && !row.dcNo && !time)) return null;
                            // Line 3: 📍 site (full width). Line 4: [DC 089] · time.
                            return (
                              <View testID={`trip-site-${row.id}`}>
                                {site ? (
                                  <View style={[styles.siteWrap, { marginTop: 3 }]}>
                                    <Ionicons name="location-outline" size={12} color={colors.muted} />
                                    <Text style={[styles.cardMetaText, { flexShrink: 1 }]} numberOfLines={2} maxFontSizeMultiplier={1.1}>{site}</Text>
                                  </View>
                                ) : null}
                                {row.dcNo || time ? (
                                  <View style={styles.metaLine}>
                                    {row.dcNo ? (
                                      <View style={styles.refPill} testID={`dc-chip-${row.id}`}>
                                        <Text style={styles.refPillText} numberOfLines={1} maxFontSizeMultiplier={1.1}>{`DC ${formatDcNo(row.dcNo)}`}</Text>
                                      </View>
                                    ) : null}
                                    {time ? (
                                      <Text style={[styles.cardMetaText, { flexShrink: 0 }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>{row.dcNo ? `· ${time}` : time}</Text>
                                    ) : null}
                                  </View>
                                ) : null}
                              </View>
                            );
                          })()}
                        </View>
                        <View style={styles.cardBodyRight}>
                          <Text style={[styles.cardAmount, { color: amtColor }]} numberOfLines={1}>
                            {amount}
                          </Text>
                          {isDraft ? (
                            <View style={[styles.statusPill, { backgroundColor: colors.surfaceTertiary, marginTop: 4, flexShrink: 0 }]} testID={`invoice-status-${row.id}`}>
                              <Text style={[styles.statusText, { color: colors.onSurfaceSecondary }]} numberOfLines={1}>
                                {draftAgeDays > 7 ? ["Draft", ` · ${draftAgeDays}d`] : "Draft"}
                              </Text>
                            </View>
                          ) : (
                          <Text style={styles.balPillText} numberOfLines={1}>
                            Bal {fmtBalPill(bal)}
                          </Text>
                          )}
                          {(() => {
                            // Status pill sits under Bal, right-aligned on every row.
                            const st = row.kind !== "payment" && !isDraft ? tripStatus.get(row.id) : undefined;
                            if (!st) return null;
                            const c = STATUS_COLORS[st.tone];
                            return (
                              <View style={[styles.statusPill, { backgroundColor: c + "1A", marginTop: 4, flexShrink: 0 }]} testID={`${row.kind === "trip" ? "trip" : "invoice"}-status-${row.id}`}>
                                <Text style={[styles.statusText, { color: c }]} numberOfLines={1}>
                                  {st.label
                                    .replace(/^OVERDUE BY 1 DAYS?$/, "Overdue 1 day")
                                    .replace(/^OVERDUE BY (\d+) DAYS?$/, "Overdue $1 days")
                                    .replace(/^DUE IN 1 DAYS?$/, "Due in 1 day")
                                    .replace(/^DUE IN (\d+) DAYS?$/, "Due in $1 days")
                                    .replace(/^DUE TODAY$/, "Due today")
                                    .replace(/^PARTIALLY PAID$/, "Part paid")
                                    .replace(/^PAID$/, "Paid")}
                                </Text>
                              </View>
                            );
                          })()}
                        </View>
                      </View>
                    </Pressable>
                    </NewTripHighlight>
                  </View>
                );
              })}
              {/* Opening Balance — the oldest ledger entry, so it sits at
                  the END of the newest-first list (shown once; the summary
                  only hints it under Net Balance). */}
              {txnFilter === "all" && totals.opening !== 0 ? (
                <View style={styles.ledgerBanner} testID="ledger-opening-row">
                  <View
                    style={[
                      styles.ledgerBannerDot,
                      totals.opening < 0 && { backgroundColor: colors.success },
                    ]}
                  />
                  <Text style={styles.ledgerBannerLabel}>Opening Balance</Text>
                  <Text
                    testID="ledger-opening-amount"
                    style={[
                      styles.ledgerBannerAmt,
                      { color: totals.opening > 0 ? colors.error : colors.success },
                    ]}
                  >
                    {formatCurrency(Math.abs(totals.opening))}{" "}
                    {totals.opening > 0 ? "(Dr)" : "(Cr)"}
                  </Text>
                </View>
              ) : null}
            </>
          )}
          {rows.length > 0 ? (
            <Text style={styles.tapHint}>Tap an entry to edit or view details</Text>
          ) : null}
          {(txnFilter === "all" || txnFilter === "void") && voidedInvoices.length ? (
            <View style={styles.voidBox} testID="ledger-voided">
              <Text style={styles.voidTitle}>VOIDED INVOICES · not in balance</Text>
              {voidedInvoices.map((v) => (
                <Pressable
                  key={v.id}
                  testID={`ledger-voided-${v.id}`}
                  onPress={() => router.push("/invoices" as any)}
                  style={styles.voidRow}
                >
                  <View style={styles.voidBadge}>
                    <Text style={styles.voidBadgeText}>VOID</Text>
                  </View>
                  <Text style={styles.voidNo} numberOfLines={1}>
                    {formatInvNo(v.number)} · {formatDate(v.date + "T00:00:00")}
                  </Text>
                  <Text style={styles.voidAmt}>{formatCurrency(v.total)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>
        </View>
      </ScrollView>

      {/* Sticky footer actions — hidden for supervisors (view-only ledger,
          they can only manage follow-ups via the header menu). */}
      {!isSupervisor ? (
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <Pressable
            testID="ledger-add-trip"
            onPress={() => router.push(`/add-trip?customerId=${id}`)}
            style={({ pressed }) => [styles.footerBtn, { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.brand }, pressed && { opacity: 0.88 }]}
            accessibilityRole="button"
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.brand} />
            <Text style={[styles.footerBtnText, { color: colors.brand }]} numberOfLines={1}>Add Trip</Text>
          </Pressable>
          <View style={{ width: spacing.md }} />
          <Pressable
            testID="ledger-add-payment"
            onPress={() => router.push(`/add-payment?customerId=${id}`)}
            style={({ pressed }) => [styles.footerBtn, { backgroundColor: colors.brand }, pressed && { opacity: 0.88 }]}
            accessibilityRole="button"
          >
            <Ionicons name="cash-outline" size={18} color="#fff" />
            <Text style={styles.footerBtnText} numberOfLines={1}>Add Payment</Text>
          </Pressable>
          {/* Footer "Invoices" button removed per client request (Oct
              2026) — invoice cards stay tappable in the timeline, and
              the full list lives under Manage → Invoice. */}
        </View>
      ) : null}

      {/* Follow-up modal (custom date + optional note) */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={followUpModal.open}
        transparent
        animationType="fade"
        onRequestClose={() =>
          setFollowUpModal({ open: false, date: "", note: "" })
        }
      >
        <Pressable
          testID="followup-backdrop"
          onPress={() =>
            setFollowUpModal({ open: false, date: "", note: "" })
          }
          style={styles.modalBackdrop}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={styles.modalCard}
          >
            <View style={styles.modalHeader}>
              <View style={styles.modalIconWrap}>
                <Ionicons name="notifications" size={20} color="#B45309" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Set Follow-up</Text>
                <Text style={styles.modalSub}>
                  {customer?.name || "Customer"}  pick a reminder date
                </Text>
              </View>
            </View>

            <DateField
              testID="followup-date"
              label="Follow-up on"
              value={followUpModal.date}
              onChange={(v) =>
                setFollowUpModal((prev) => ({ ...prev, date: v }))
              }
            />

            <View style={{ marginBottom: spacing.md }}>
              <Text style={styles.modalLabel}>Note</Text>
              <TextInput
                testID="followup-note"
                value={followUpModal.note}
                onChangeText={(v) =>
                  setFollowUpModal((prev) => ({ ...prev, note: v }))
                }
                placeholder="Note"
                placeholderTextColor={colors.muted}
                style={styles.modalInput}
              />
            </View>

            <View style={styles.modalActions}>
              <Pressable
                testID="followup-cancel"
                onPress={() =>
                  setFollowUpModal({ open: false, date: "", note: "" })
                }
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="followup-mark"
                onPress={onSaveFollowUp}
                style={[styles.modalBtn, styles.modalBtnPrimary]}
              >
                <Ionicons name="notifications" size={14} color="#FFFFFF" />
                <Text style={styles.modalBtnPrimaryText}>Mark</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>


      {/* Statement List screen — the middle step of the client-approved
          flow (Oct 2026): View Statements → pick range → THIS screen
          (read-only transactions + window summary) → Preview / Share /
          Download. The PDF preview opens only from the Preview button. */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={stmtListOpen}
        animationType="slide"
        onRequestClose={closeStmtList}
        presentationStyle="fullScreen"
      >
        <View
          style={{
            flex: 1,
            backgroundColor: colors.surfaceSecondary,
            paddingTop: insets.top,
          }}
        >
          <View style={styles.pdfPreviewHead}>
            <Pressable
              testID="stmt-list-close"
              onPress={closeStmtList}
              hitSlop={8}
              style={styles.pdfPreviewClose}
            >
              <Ionicons name="arrow-back" size={22} color={colors.onSurface} />
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, alignItems: "center" }}>
              <Text style={styles.pdfPreviewTitle} numberOfLines={1}>Statement</Text>
              {customer ? <Text style={styles.stmtHeadSub} numberOfLines={1}>{customer.name}</Text> : null}
            </View>
            <View style={{ width: 36 }} />
          </View>

          <View style={{ flex: 1 }}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: spacing.lg }}
            scrollEventThrottle={32}
            onScroll={(e) => {
              const pin = e.nativeEvent.contentOffset.y > stmtSummaryBottom && stmtSummaryBottom > 0;
              if (pin !== stmtPinned) setStmtPinned(pin);
            }}
          >
            {/* Filters — these scroll away with the transactions; only
                Net Balance + the summary strip stay pinned (reference
                design, client request Oct 2026). */}
            <View>
              {/* One period bar: tap → presets / custom range; 🔍 toggles search. */}
              <View style={styles.stmtSearchRow}>
                <Pressable
                  testID="stmt-range-dropdown"
                  onPress={() => setStmtFilterSheetOpen(true)}
                  style={({ pressed }) => [styles.stmtPeriodBar, pressed && { opacity: 0.85 }]}
                >
                  <Ionicons name="calendar-outline" size={17} color={colors.brand} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.stmtPeriodLabel} numberOfLines={1}>
                      {stmtFilter === "all"
                        ? "All time"
                        : stmtFilter === "yesterday"
                          ? "Yesterday"
                          : stmtFilter === "today"
                            ? "Today"
                            : stmtFilter === "mtd"
                              ? "Month to Date"
                              : stmtFilter === "prev_month"
                                ? "Previous Month"
                                : "Custom range"}
                    </Text>
                    <Text style={styles.stmtPeriodValue} numberOfLines={1} testID="stmt-period-value">
                      {filterWindow
                        ? `${formatDate(filterWindow.fromIso)} – ${formatDate(filterWindow.toIso)}`
                        : "Beginning – Today"}
                    </Text>
                  </View>
                  <Ionicons name="chevron-down" size={16} color={colors.muted} />
                </Pressable>
                <Pressable
                  testID="stmt-search-toggle"
                  onPress={() => {
                    if (stmtSearchOpen) setStmtSearch("");
                    setStmtSearchOpen((v) => !v);
                  }}
                  style={({ pressed }) => [styles.stmtIconBtn, stmtSearchOpen && styles.stmtIconBtnOn, pressed && { opacity: 0.85 }]}
                  accessibilityLabel="Search entries"
                >
                  <Ionicons name={stmtSearchOpen ? "close" : "search"} size={18} color={colors.brand} />
                </Pressable>
              </View>
              {stmtSearchOpen ? (
                <View style={[styles.stmtSearchRow, { paddingTop: spacing.sm }]}>
                  <SearchBar
                    testID="stmt-search"
                    placeholder="Search entries"
                    value={stmtSearch}
                    onChangeText={setStmtSearch}
                    autoCapitalize="none"
                    autoFocus
                    style={{ flex: 1, minWidth: 0 }}
                  />
                </View>
              ) : null}
            </View>

            {/* Summary card — Net Balance + totals shown ONCE (the old
                sticky header duplicated itself mid-list on phones). */}
            <View
              style={styles.stmtSticky}
              onLayout={(e) => setStmtSummaryBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
            >

          <View style={styles.stmtSumCard} testID="stmt-summary">
            <Text style={styles.stmtHeroLabel}>
              {totals.net < -0.5 ? "Advance · Refund due" : "You'll Get"}
            </Text>
            <Text
              style={[
                styles.stmtHeroValue,
                { color: totals.net > 0.5 ? colors.error : totals.net < -0.5 ? colors.success : colors.onSurface },
              ]}
              numberOfLines={1}
            >
              {formatCurrency(Math.abs(totals.net))}
            </Text>
            <View style={styles.stmtTileRow}>
              {Math.abs(totals.opening) > 0.5 ? (
                <View style={styles.stmtTile}>
                  <Text style={styles.stmtTileLabel}>{`Opening ${totals.opening > 0 ? "Dr" : "Cr"}`}</Text>
                  <Text style={[styles.stmtTileValue, { color: colors.onSurface }]} numberOfLines={1} adjustsFontSizeToFit testID="stmt-total-opening">
                    {formatCurrency(Math.abs(totals.opening))}
                  </Text>
                </View>
              ) : null}
              <View style={styles.stmtTile}>
                <Text style={styles.stmtTileLabel}>You Gave</Text>
                <Text style={[styles.stmtTileValue, { color: colors.error }]} numberOfLines={1} adjustsFontSizeToFit testID="stmt-total-gave">
                  {formatCurrency(totals.totalDebit)}
                </Text>
              </View>
              <View style={styles.stmtTile}>
                <Text style={styles.stmtTileLabel}>You Got</Text>
                <Text style={[styles.stmtTileValue, { color: colors.success }]} numberOfLines={1} adjustsFontSizeToFit testID="stmt-total-got">
                  {formatCurrency(totals.totalCredit + totals.advance)}
                </Text>
              </View>
            </View>
          </View>
            </View>

            {/* Column header — sits over the 96px amount columns below. */}
            <View style={styles.stmtColHead}>
              <Text style={[styles.stmtColText, { flex: 1, paddingLeft: spacing.lg }]} testID="stmt-entry-count">
                {(() => {
                  const q = stmtSearch.trim().toLowerCase();
                  const n = rows.filter((r) => !q || rowSearchText(r).includes(q)).length;
                  return `${n} ${n === 1 ? "Entry" : "Entries"}`;
                })()}
              </Text>
              <Text style={[styles.stmtColText, styles.stmtColAmt]}>You Gave</Text>
              <Text style={[styles.stmtColText, styles.stmtColAmt]}>You Got</Text>
            </View>

            {/* Entries — one chronological list; amounts align in two
                columns: pink YOU GAVE column (red, debit rows only) and
                YOU GOT column (green, payment rows only), so a debit
                never shows under YOU GOT and vice versa (reference
                design, client request Oct 2026). Search narrows it. */}
            {(() => {
              const q = stmtSearch.trim().toLowerCase();
              const shown = rows.filter(
                (r) => !q || rowSearchText(r).includes(q),
              );
              if (shown.length === 0) {
                return (
                  <Text style={styles.stmtListEmpty}>
                    {rows.length === 0
                      ? "No transactions in this period"
                      : "No entries match your search"}
                  </Text>
                );
              }
              return shown.map((row, idx) => {
                const day = ddMmmYy(row.date);
                const newDay = idx === 0 || ddMmmYy(shown[idx - 1].date) !== day;
                const isPay = row.kind === "payment";
                const isInv = row.kind === "invoice";
                const amt = isPay
                  ? Number(row.amount) || 0
                  : Number(isInv ? row.total : row.amount) || 0;
                const bal = balanceByRow.get(`${row.kind}:${row.id}`);
                const line1 = isPay
                  ? row.receiptNo ? `Received · ${row.receiptNo}` : "Received"
                  : isInv
                    ? `${formatInvNo(row.number)}`
                    : materialName(row.materialId, row.materialName);
                const line2 = isPay
                  ? (() => {
                      // Method + auto-note often carry the SAME text
                      // (e.g. method "PhonePe" + note "PhonePe") —
                      // never print it twice (client report, Oct 2026).
                      const method = (row.method || "").trim();
                      const note = ((row as { note?: string }).note || "").trim();
                      const mL = method.toLowerCase();
                      const nL = note.toLowerCase();
                      let line = method || note;
                      if (method && note && mL !== nL) {
                        line = nL.includes(mL)
                          ? note
                          : mL.includes(nL)
                            ? method
                            : `${method} · ${note}`;
                      }
                      return line;
                    })()
                  : isInv
                    ? (row.items[0]?.name || "") + (row.items.length > 1 ? ` + ${row.items.length - 1} more` : "")
                    : [
                        // Vehicle number intentionally not shown (client request).
                        Number(row.quantity)
                          ? `Qty: ${parseFloat((Number(row.quantity) || 0).toFixed(3))} × ${formatCurrency(Number(row.rate) || 0)}`
                          : "",
                        (row as { siteLandmark?: string }).siteLandmark,
                      ]
                        .filter(Boolean)
                        .join(" · ");
                const isCn = isPay && /credit note/i.test(`${row.method || ""} ${line2}`);
                return (
                  <React.Fragment key={`${row.kind}-${row.id}`}>
                  {newDay ? (
                    <View style={styles.stmtDayHead}>
                      <Text style={styles.stmtDayText}>{day}</Text>
                    </View>
                  ) : null}
                  <View
                    style={styles.stmtEntry}
                    testID={`stmt-row-${row.kind}-${row.id}`}
                  >
                    <View style={styles.stmtEntryLeft}>
                      <View style={styles.stmtDescRow}>
                        <Text style={styles.stmtEntryDesc} numberOfLines={2}>
                          {line1}
                        </Text>
                        {!isPay && !isInv && row.dcNo ? (
                          <View style={styles.dcChip}>
                            <Text style={styles.dcChipText}>{`DC ${formatDcNo(row.dcNo)}`}</Text>
                          </View>
                        ) : null}
                        {isCn ? (
                          <View style={styles.stmtCnBadge}>
                            <Text style={styles.stmtCnText}>Credit Note</Text>
                          </View>
                        ) : null}
                      </View>
                      {line2 ? (
                        <Text style={styles.stmtEntrySub} numberOfLines={2}>
                          {isCn ? line2.replace(/^credit note\s*·\s*/i, "") : line2}
                        </Text>
                      ) : null}
                      {bal !== undefined ? (
                        <Text style={styles.stmtBalText}>Bal {formatCurrency(Math.abs(bal))}</Text>
                      ) : null}
                    </View>
                    {/* YOU GAVE column — pink band, red debit amounts */}
                    <View style={styles.stmtGaveCell}>
                      {!isPay ? (
                        <Text
                          style={styles.stmtGaveAmt}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {formatCurrency(amt)}
                        </Text>
                      ) : null}
                    </View>
                    {/* YOU GOT column — green credit amounts */}
                    <View style={styles.stmtGotCell}>
                      {isPay ? (
                        <Text
                          style={styles.stmtGotAmt}
                          numberOfLines={1}
                          adjustsFontSizeToFit
                        >
                          {formatCurrency(amt)}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  </React.Fragment>
                );
              });
            })()}
          </ScrollView>
          {stmtPinned ? (
            <View style={styles.stmtPinStrip} testID="stmt-pinned-strip" pointerEvents="none">
              <Text style={styles.stmtHeroLabel}>{totals.net < -0.5 ? "Advance" : "You'll Get"}</Text>
              <Text
                style={[styles.stmtPinValue, { color: totals.net > 0.5 ? colors.error : totals.net < -0.5 ? colors.success : colors.onSurface }]}
              >
                {formatCurrency(Math.abs(totals.net))}
              </Text>
            </View>
          ) : null}
          </View>

          <View style={styles.podToggleRow}>
            <Ionicons name="images-outline" size={16} color={colors.muted} />
            <Text style={styles.podToggleText}>Include POD photos in PDF</Text>
            <Switch
              testID="stmt-pod-toggle"
              value={showPodInPdf}
              onValueChange={toggleShowPod}
              trackColor={{ true: colors.brand, false: colors.border }}
              thumbColor="#FFFFFF"
            />
          </View>

          {/* Actions — Preview opens the PDF preview; Share → WhatsApp;
              Download → Android saves the PDF into the chosen folder; iOS
              share sheet (Save to Files); web Save-as-PDF tab. */}
          <View
            style={[
              styles.stmtActBar,
              { paddingBottom: Math.max(insets.bottom, spacing.md) },
            ]}
          >
            <Pressable
              testID="stmt-act-preview"
              onPress={() => customer && setPdfPreview({ open: true, html: buildCurrentLedgerHtml() })}
              disabled={stmtActBusy !== ""}
              style={({ pressed }) => [
                styles.stmtActBtn,
                styles.stmtActOutline,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="eye-outline" size={17} color={colors.brand} />
              <Text style={styles.stmtActOutlineText}>{"Preview"}</Text>
            </Pressable>
            <Pressable
              testID="stmt-act-download"
              onPress={onStmtDownload}
              disabled={stmtActBusy !== ""}
              style={({ pressed }) => [
                styles.stmtActBtn,
                styles.stmtActOutline,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name="document-text-outline"
                size={17}
                color={colors.brand}
              />
              <Text style={styles.stmtActOutlineText}>
                {"Download"}
              </Text>
            </Pressable>
            <Pressable
              testID="stmt-act-share"
              onPress={onStmtShare}
              disabled={stmtActBusy !== ""}
              style={({ pressed }) => [
                styles.stmtActBtn,
                styles.stmtActShare,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="share-social-outline" size={17} color="#FFFFFF" />
              <Text style={styles.stmtActShareText}>
                {"Share"}
              </Text>
            </Pressable>
          </View>

          {/* Date-range preset dropdown (Yesterday / Today / Month to
              Date / Previous Month / All) — opened by the ALL chip next
              to search (reference design, Oct 2026). */}
          <ActionSheet
            testID="stmt-range-sheet"
            visible={stmtFilterSheetOpen}
            onClose={() => setStmtFilterSheetOpen(false)}
            title="Statement Date Range"
            actions={(
              [
                ["yesterday", "Yesterday", "↩️"],
                ["today", "Today", "📅"],
                ["mtd", "Month to Date", "🗓"],
                ["prev_month", "Previous Month", "📆"],
                ["all", "All", "♾️"],
                ["custom", "Custom range…", "✏️"],
              ] as const
            ).map(([key, label, icon]) => ({
              key,
              label,
              icon,
              tone: stmtFilter === key ? ("brand" as const) : ("default" as const),
              testID: `stmt-filter-${key}`,
              onPress: () => {
                if (key === "custom") {
                  setStmtFilterSheetOpen(false);
                  setStmtRangeFrom(filterFrom);
                  setStmtRangeTo(filterTo);
                  setTimeout(() => setStmtRangeOpen(true), 250);
                  return;
                }
                applyStmtFilter(key);
              },
            }))}
          />
        </View>
      </Modal>

      {/* Statement date-range picker — opened by the START/END date
          cards (reference design, Oct 2026). Apply sets a custom
          From→To window; "Show All" clears back to every transaction. */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={stmtRangeOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setStmtRangeOpen(false)}
      >
        <Pressable
          testID="stmt-range-backdrop"
          onPress={() => setStmtRangeOpen(false)}
          style={styles.modalBackdrop}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={styles.modalCard}
          >
            <View style={styles.modalHeader}>
              <View
                style={[
                  styles.modalIconWrap,
                  { backgroundColor: colors.brandTertiary },
                ]}
              >
                <Ionicons name="calendar" size={20} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Statement Date Range</Text>
                <Text style={styles.modalSub}>
                  {customer?.name || "Customer"} · pick From and To dates
                </Text>
              </View>
            </View>

            <DateField
              testID="stmt-range-from"
              label="From date"
              value={stmtRangeFrom}
              onChange={setStmtRangeFrom}
            />
            <DateField
              testID="stmt-range-to"
              label="To date"
              value={stmtRangeTo}
              onChange={setStmtRangeTo}
            />

            <View style={styles.modalActions}>
              <Pressable
                testID="stmt-range-all"
                onPress={() => applyStmtFilter("all")}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Show All</Text>
              </Pressable>
              <Pressable
                testID="stmt-range-apply"
                onPress={applyStmtRange}
                style={[styles.modalBtn, styles.modalBtnPrimary]}
              >
                <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                <Text style={styles.modalBtnPrimaryText}>Apply</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <ActionSheet
        testID="ledger-new-invoice-sheet"
        visible={newInvOpen}
        onClose={() => setNewInvOpen(false)}
        title={`New GST Invoice for ${customer?.name || ""}`}
        actions={[
          {
            key: "trips",
            label: `From pending trips (${uninvoicedTrips.length} trip${uninvoicedTrips.length === 1 ? "" : "s"} · ${formatCurrency(uninvoicedTrips.reduce((s, t) => s + (Number(t.amount) || 0), 0))})`,
            ionicon: "swap-horizontal-outline",
            tone: "brand" as const,
            testID: "ledger-new-invoice-from-trips",
            onPress: () => {
              setNewInvOpen(false);
              openConvertModal();
            },
          },
          {
            key: "blank",
            label: "New blank invoice",
            ionicon: "document-outline",
            tone: "default" as const,
            testID: "ledger-new-invoice-blank",
            onPress: () => {
              setNewInvOpen(false);
              if (customer) router.push(`/quote?type=invoice&customerId=${customer.id}` as any);
            },
          },
        ]}
      />

      {/* Header menu */}
      <ActionSheet
        testID="ledger-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={customer?.name || "Options"}
        subtitle="Customer actions"
        actions={[
          ...(customer && !isSupervisor
            ? [
                {
                  key: "profile",
                  label: "View Profile",
                  ionicon: "person-circle-outline",
                  tone: "brand" as const,
                  testID: "menu-view-profile",
                  onPress: () => {
                    setMenuOpen(false);
                    router.push(`/customer-profile?id=${customer.id}` as any);
                  },
                },
              ]
            : []),
          ...(customer?.phone
            ? [
                {
                  key: "whatsapp",
                  label: "WhatsApp Chat",
                  ionicon: "logo-whatsapp",
                  tone: "success" as const,
                  testID: "menu-whatsapp-chat",
                  onPress: () => {
                    const digits = (customer.phone || "").replace(/\D/g, "");
                    if (!digits) return;
                    const withCc = digits.length === 10 ? `91${digits}` : digits;
                    Linking.openURL(`https://wa.me/${withCc}`);
                  },
                },
              ]
            : []),
          {
            key: "followup",
            label: customer?.followUp
              ? "Clear Follow-up Flag"
              : "Mark for Follow-up",
            icon: customer?.followUp ? "☆" : "★",
            tone: customer?.followUp ? "default" : "brand",
            testID: "menu-toggle-followup",
            onPress: onToggleFollowUp,
          },
          ...(!isSupervisor
            ? [
                {
                  key: "edit",
                  label: "Edit Customer",
                  icon: "✎",
                  tone: "brand" as const,
                  testID: "menu-edit-customer",
                  onPress: () =>
                    id && router.push(`/add-customer?editId=${id}`),
                },
                {
                  key: "delete",
                  label: "Delete Customer",
                  icon: "🗑",
                  tone: "danger" as const,
                  testID: "menu-delete-customer",
                  onPress: () => setConfirmDelCustomer(true),
                },
              ]
            : []),
        ]}
      />

      {/* Credit notes of the tapped invoice (ledger CN row). */}
      <CreditNotesSheet
        invoice={cnInvoice}
        onClose={() => setCnInvoice(null)}
        onChanged={load}
        canManage={me?.role === "admin" || me?.role === "super_admin"}
      />

      <InvoiceAttachmentsSheet
        visible={!!attRec}
        onClose={() => setAttRec(null)}
        title={attRec ? `${formatInvNo(attRec.number)} · ${attRec.billToName}` : ""}
        loadPhotos={attRec ? invoiceLoadPhotos(attRec, trips) : []}
        manual={attRec?.attachments || []}
        canEdit={isOwner}
        onChange={(next) => attRec && saveAttachments(attRec, next)}
        onShare={(photos) => {
          if (!attRec) return;
          sharePodPhotos({
            heading: `${formatInvNo(attRec.number)} · ${attRec.billToName}`,
            photos,
            filename: docFileName(brandName, attRec.billToName, "POD", formatInvNo(attRec.number)),
          }).catch((e: any) => toast.show(e?.message || "Failed to share", "error"));
        }}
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

      {/* Draft invoice sheet — same compact popup as live invoices. */}
      <ActionSheet
        testID="draft-invoice-sheet"
        visible={!!draftSheet}
        onClose={() => setDraftSheet(null)}
        title={draftSheet ? `Draft ${formatInvNo(draftSheet.number)}  ${formatCurrency(draftSheet.total)}` : "Draft"}
        subtitle={draftSheet ? formatDate(draftSheet.date) : undefined}
        actions={[
          {
            key: "send",
            label: "Mark & Send",
            ionicon: "send-outline",
            tone: "brand" as const,
            testID: "draft-mark-send",
            onPress: () => draftSheet && onMarkDraftSent(draftSheet),
          },
          {
            key: "edit",
            label: "Edit Draft",
            ionicon: "create-outline",
            tone: "brand" as const,
            testID: "draft-edit",
            onPress: () => draftSheet && router.push(`/quote?editId=${draftSheet.id}&customerId=${id}` as any),
          },
        ]}
      />
      {/* Row edit/delete sheet */}
      <ActionSheet
        testID="ledger-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={
          rowSheet.row?.kind === "trip"
            ? `Trip  ${formatCurrency(rowSheet.row.amount)}`
            : rowSheet.row?.kind === "invoice"
              ? `${(rowSheet.row as QuoteRecord).billOfSupply ? "Bill" : "Invoice"} ${formatInvNo(rowSheet.row.number)}  ${formatCurrency(rowSheet.row.total)}`
              : rowSheet.row
                ? `Payment  ${formatCurrency(rowSheet.row.amount)}`
                : "Row"
        }
        subtitle={rowSheet.row ? formatDate(rowSheet.row.date) : undefined}
        actions={bosActions(rowSheet.row, [
          // Shareable documents first (Dec 2026).
          ...(rowSheet.row && rowSheet.row.kind === "payment" && !(rowSheet.row as any).isCreditNote
            ? [{
                key: "viewReceipt",
                label: "View Receipt",
                ionicon: "receipt-outline",
                tone: "brand" as const,
                testID: "row-view-receipt",
                onPress: () => {
                  const r = rowSheet.row;
                  setRowSheet({ open: false });
                  if (r) openReceipt(r);
                },
              }]
            : []),
          ...(rowSheet.row && rowSheet.row.kind === "trip"
            ? [{
                key: "viewChallan",
                label: "View Delivery Challan",
                ionicon: "document-text-outline",
                tone: "brand" as const,
                testID: "row-view-challan",
                onPress: () => {
                  const r = rowSheet.row;
                  setRowSheet({ open: false });
                  if (r) openChallan(r);
                },
              }]
            : []),
          ...(rowSheet.row && rowSheet.row.kind === "trip" && rowSheet.row.billPhoto
            ? [
                {
                  key: "viewBill",
                  label: "View Bill Photo",
                  icon: "🧾",
                  tone: "brand" as const,
                  testID: "row-view-bill-photo",
                  onPress: () => {
                    const r = rowSheet.row;
                    if (r && r.kind === "trip" && r.billPhoto)
                      setPhotoView(openTripPhotos(r, "billPhoto"))
                  },
                },
              ]
            : []),
          // Royalty / E-Way Bill + POD photos on trip rows (client
          // request, Oct 2026) — shown only when the photo exists.
          ...(rowSheet.row && rowSheet.row.kind === "trip" && (rowSheet.row as Trip).royaltyPhoto
            ? [
                {
                  key: "viewRoyalty",
                  label: "View Royalty Bill",
                  icon: "📜",
                  tone: "brand" as const,
                  testID: "row-view-royalty-photo",
                  onPress: () => {
                    const r = rowSheet.row as Trip | null;
                    if (r && r.kind === "trip" && r.royaltyPhoto)
                      setPhotoView(openTripPhotos(r, "royaltyPhoto"))
                  },
                },
              ]
            : []),
          ...(rowSheet.row && rowSheet.row.kind === "trip" && (rowSheet.row as Trip).podPhoto
            ? [
                {
                  key: "viewPod",
                  label: "View POD Bill",
                  icon: "📸",
                  tone: "brand" as const,
                  testID: "row-view-pod-photo",
                  onPress: () => {
                    const r = rowSheet.row as Trip | null;
                    if (r && r.kind === "trip" && r.podPhoto)
                      setPhotoView(openTripPhotos(r, "podPhoto"))
                  },
                },
              ]
            : []),
          ...(rowSheet.row?.kind === "invoice"
            ? [
                {
                  key: "view",
                  label: "Preview",
                  ionicon: "eye-outline",
                  tone: "brand" as const,
                  testID: "row-view-invoice",
                  onPress: () =>
                    rowSheet.row &&
                    onViewInvoice(rowSheet.row as QuoteRecord & { kind: "invoice" }),
                },
                ...(isOwner
                  ? [
                      {
                        key: "cn-new",
                        label: "Create Credit Note",
                        ionicon: "remove-circle-outline",
                        tone: "brand" as const,
                        testID: "row-cn-new",
                        onPress: () => rowSheet.row && router.push(`/credit-note?invoiceId=${rowSheet.row.id}` as any),
                      },
                      ...(cnByInv.has(rowSheet.row?.id || "")
                        ? [
                            {
                              key: "cn-list",
                              label: "View Credit Notes",
                              ionicon: "documents-outline",
                              tone: "brand" as const,
                              testID: "row-cn-list",
                              onPress: () => rowSheet.row && setCnInvoice(invoices.find((q) => q.id === rowSheet.row?.id) || null),
                            },
                          ]
                        : []),
                    ]
                  : []),
                {
                  key: "print",
                  label: "Print",
                  ionicon: "print-outline",
                  tone: "brand" as const,
                  testID: "row-print-invoice",
                  onPress: () => rowSheet.row && onPrintInvoice(rowSheet.row as QuoteRecord),
                },
                {
                  key: "attach",
                  label: "POD / Bill Attachments",
                  ionicon: "attach-outline",
                  tone: "brand" as const,
                  testID: "row-attach-invoice",
                  onPress: () => rowSheet.row && setAttRec(invoices.find((q) => q.id === rowSheet.row?.id) || null),
                },
                ...(invDue(rowSheet.row as QuoteRecord) > 0.5
                  ? [
                      {
                        key: "pay",
                        label: "Record Payment",
                        ionicon: "cash-outline",
                        tone: "brand" as const,
                        testID: "row-record-payment",
                        onPress: () => {
                          const r = rowSheet.row as (QuoteRecord & { kind: "invoice" }) | null;
                          if (r) goRecordPayment(r);
                        },
                      },
                    ]
                  : []),
              ]
            : []),
          {
            key: "edit",
            label:
              rowSheet.row?.kind === "trip"
                ? "Edit Trip"
                : rowSheet.row?.kind === "invoice"
                  ? "Edit Invoice"
                  : "Edit Payment",
            ...(rowSheet.row?.kind === "invoice" ? { ionicon: "create-outline" } : { icon: "✎" }),
            tone: "brand",
            testID: "row-edit",
            onPress: () => rowSheet.row && onEditRow(rowSheet.row),
          },
          ...(rowSheet.row?.kind === "invoice" && !isSupervisor
            ? [
                {
                  key: "void",
                  label: "Void Invoice",
                  ionicon: "ban-outline",
                  tone: "danger" as const,
                  testID: "row-void-invoice",
                  onPress: () => {
                    const inv = invoices.find((q) => q.id === rowSheet.row?.id);
                    if (inv) onVoidPressed(inv);
                  },
                },
              ]
            : []),
          {
            key: "delete",
            label:
              rowSheet.row?.kind === "trip"
                ? "Delete Trip"
                : rowSheet.row?.kind === "invoice"
                  ? "Delete Invoice"
                  : "Delete Payment",
            ...(rowSheet.row?.kind === "invoice" ? { ionicon: "trash-outline" } : { icon: "🗑" }),
            tone: "danger",
            testID: "row-delete",
            onPress: async () => {
              const r = rowSheet.row;
              if (!r) return;
              if (r.kind === "invoice") {
                const cns = await listCreditNotes();
                if (cns.some((c) => c.invoiceId === r.id)) {
                  appAlert("Credit notes exist", `${formatInvNo(r.number)} has active credit notes. Cancel them first, then delete the invoice.`, [{ text: "OK" }]);
                  return;
                }
              }
              setConfirmDelRow({ open: true, row: r });
            },
          },
        ])}
      />

      {/* Confirm delete customer */}
      <ConfirmPopup
        testID="confirm-delete-customer"
        visible={confirmDelCustomer}
        onClose={() => setConfirmDelCustomer(false)}
        title={`Delete ${customer?.name || "customer"}?`}
        subtitle="This removes the customer along with every trip and payment. This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Delete Customer",
            icon: "🗑",
            tone: "danger",
            testID: "confirm-delete-customer-btn",
            onPress: onDeleteCustomerConfirmed,
          },
        ]}
      />

      {/* Confirm delete row */}
      <ConfirmPopup
        testID="confirm-delete-row"
        visible={confirmDelRow.open}
        onClose={() => setConfirmDelRow({ open: false })}
        title={
          confirmDelRow.row?.kind === "trip"
            ? "Delete this trip?"
            : confirmDelRow.row?.kind === "invoice"
              ? "Delete this invoice?"
              : "Delete this payment?"
        }
        subtitle={
          confirmDelRow.row?.kind === "invoice"
            ? (() => {
                const n = trips.filter((t) => t.invoicedInInvoiceId === confirmDelRow.row?.id).length;
                return n
                  ? `The ${n} trip${n > 1 ? "s" : ""} converted into this invoice (and their trip expenses) will also be deleted (on the Invoices page too). This cannot be undone.`
                  : "This cannot be undone.";
              })()
            : `You can tap Undo within 5 seconds to bring it back.${confirmDelRow.row?.kind === "trip" && rowExpNote ? `\n${rowExpNote}` : ""}`
        }
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "confirm-delete-row-btn",
            instant: true,
            onPress: () =>
              confirmDelRow.row && onDeleteRowConfirmed(confirmDelRow.row),
          },
        ]}
      />
      {/* Bill Photo Preview Modal */}
      <BillPhotoPreview
        testID="ledger-bill-preview"
        photos={photoView?.photos}
        initialIndex={photoView?.index}
        visible={!!photoView}
        onClose={() => setPhotoView(null)}
      />

      {/* Full-screen Statement PDF preview */}
      <PdfPreviewModal
        visible={pdfPreview.open}
        html={pdfPreview.html}
        title={`${customer?.name || "Customer"} · Statement`}
        onClose={() => setPdfPreview({ open: false, html: "" })}
        onShare={onShareFromPreview}
      />

      {/* Payment Receipt / Delivery Challan preview */}
      <PdfPreviewModal
        visible={docPreview.open}
        html={docPreview.html}
        title={docPreview.title}
        onClose={() => setDocPreview({ open: false, html: "", title: "" })}
        onShare={onShareDoc}
        toggle={
          docPreview.kind === "challan"
            ? {
                label: "Rates",
                value: !!docPreview.showRates,
                onChange: (v: boolean) => docPreview.row && openChallan(docPreview.row, v),
              }
            : undefined
        }
      />

      {/* Full-screen Invoice PDF preview (View Bill on an invoice row) */}
      <PdfPreviewModal
        visible={invoicePreview.open}
        html={invoicePreview.html}
        title={`${invoicePreview.rec?.billOfSupply ? "Bill" : "Invoice"} ${formatInvNo(invoicePreview.rec?.number || "")}`}
        onClose={() => setInvoicePreview({ open: false, html: "" })}
        onShare={onShareInvoiceFromPreview}
        onRecordPayment={
          invoicePreview.rec && invDue(invoicePreview.rec) > 0.5
            ? () => {
                const rec = invoicePreview.rec;
                if (!rec) return;
                setInvoicePreview({ open: false, html: "" });
                goRecordPayment(rec);
              }
            : undefined
        }
      />

      {/* Convert Trips → GST Invoice bottom sheet (checkbox list of uninvoiced trips) */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={convertOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setConvertOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <Pressable
            testID="convert-backdrop"
            onPress={() => setConvertOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View
            style={[
              styles.sheetCard,
              { paddingBottom: insets.bottom + spacing.md },
            ]}
          >
            <View style={styles.sheetGrabber} />
            <View style={styles.cvHeader}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.cvTitle}>
                  {convertBos ? "Convert to Bill of Supply" : "Convert to GST Invoice"}
                </Text>
                <Text style={styles.cvSub} numberOfLines={1}>
                  Select trips to bill in one invoice
                </Text>
              </View>
              <Pressable
                testID="convert-close"
                onPress={() => setConvertOpen(false)}
                hitSlop={8}
                style={({ pressed }) => [styles.cvClose, pressed && { opacity: 0.7 }]}
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={20} color={colors.onSurfaceSecondary} />
              </Pressable>
            </View>
            {(() => {
              const picked = uninvoicedTrips.filter((t) => convertSelected[t.id]);
              const allOn = uninvoicedTrips.length > 0 && picked.length === uninvoicedTrips.length;
              const sub = picked.reduce((s, t) => s + t.amount, 0);
              // Same rounding as the saved invoice: each half rounded, GST = CGST + SGST.
              const gstHalf = convertBos ? 0 : Math.round(((sub * convertGstPctNum) / 200) * 100) / 100;
              const gst = +(gstHalf * 2).toFixed(2);
              const tot = +(sub + gst).toFixed(2);
              const badRate = !convertBos && !(convertGstPctNum > 0 && convertGstPctNum <= 28);
              const none = picked.length === 0 || badRate;
              const Check = ({ on }: { on: boolean }) => (
                <View style={[styles.cvCheck, on && styles.cvCheckOn]}>
                  {on ? <Ionicons name="checkmark" size={14} color={colors.onBrandPrimary} /> : null}
                </View>
              );
              return (
                <>
                  {uninvoicedTrips.length > 0 ? (
                    <Pressable
                      testID="convert-select-all"
                      onPress={() =>
                        setConvertSelected(
                          allOn ? {} : Object.fromEntries(uninvoicedTrips.map((t) => [t.id, true])),
                        )
                      }
                      style={styles.cvSelAll}
                    >
                      <Check on={allOn} />
                      <Text style={styles.cvSelAllText}>Select all</Text>
                      <Text style={styles.cvSelCount} testID="convert-selected-count">
                        {picked.length} of {uninvoicedTrips.length} selected
                      </Text>
                    </Pressable>
                  ) : null}
                  <ScrollView style={{ maxHeight: Math.max(150, winH * (convertTaxOpen ? 0.28 : 0.4)) }}>
                    {uninvoicedTrips.length === 0 ? (
                      <Text style={styles.cvEmpty}>No uninvoiced trips.</Text>
                    ) : (
                      uninvoicedTrips.map((t) => {
                        const on = !!convertSelected[t.id];
                        return (
                          <Pressable
                            key={t.id}
                            testID={`convert-trip-${t.id}`}
                            onPress={() => setConvertSelected((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                            style={({ pressed }) => [styles.cvTripRow, pressed && { opacity: 0.7 }]}
                          >
                            <Check on={on} />
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text style={styles.cvTripName} numberOfLines={1}>
                                {materialName(t.materialId, t.materialName)}
                              </Text>
                              <Text style={styles.cvTripMeta} numberOfLines={1}>
                                {formatDate(t.date)} • {t.quantity} × {formatCurrency(t.rate)}
                              </Text>
                            </View>
                            <Text style={styles.cvTripAmt}>{formatCurrency(t.amount)}</Text>
                          </Pressable>
                        );
                      })
                    )}
                  </ScrollView>
                  <View style={styles.cvMetaRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cvFieldLabel}>{convertBos ? "Bill No" : "Invoice No"}</Text>
                      <View style={[styles.cvFieldBox, styles.cvFieldBoxRead]}>
                        <Text testID="convert-inv-no" style={styles.cvFieldValue} numberOfLines={1}>
                          {convertInvNo || "—"}
                        </Text>
                      </View>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.cvFieldLabel}>{convertBos ? "Bill Date" : "Invoice Date"}</Text>
                      <DateTextInput
                        testID="convert-inv-date"
                        value={convertInvDate}
                        onChange={setConvertInvDate}
                        fontSize={15}
                        style={styles.cvDateBox}
                      />
                    </View>
                  </View>
                  {(() => {
                    // Compact total; tap to open GST rate / CGST / SGST.
                    const open = convertTaxOpen;
                    const offRate = !convertBos && convertGstPctNum !== 5;
                    return (
                      <View style={styles.cvSummary}>
                        <Pressable
                          testID="convert-total-toggle"
                          onPress={() => !convertBos && setConvertTaxOpen((v) => (badRate ? true : !v))}
                          disabled={convertBos}
                          style={styles.cvTotalRow}
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                        >
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                              <Text style={styles.cvTotalLabel}>{convertBos ? "Total" : "Invoice Total"}</Text>
                              {convertBos ? null : (
                                <View style={[styles.cvRateChip, offRate && styles.cvRateChipWarn]} testID="convert-rate-chip">
                                  <Text style={[styles.cvRateChipText, offRate && { color: colors.warningStrong }]}>
                                    {`GST ${convertGstPct || 0}%`}
                                  </Text>
                                </View>
                              )}
                            </View>
                            <Text style={styles.cvSumLabel} numberOfLines={1} testID="convert-sub-total">
                              {convertBos ? `${picked.length} trip${picked.length === 1 ? "" : "s"}` : `${formatCurrency(sub)} + GST ${formatCurrency(gst)}`}
                            </Text>
                          </View>
                          <Text testID="convert-inv-total" style={styles.cvTotalValue}>
                            {formatCurrency(tot)}
                          </Text>
                          {convertBos ? null : (
                            <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
                          )}
                        </Pressable>
                        {!convertBos && open ? (
                          <View style={styles.cvTaxBox}>
                            <View style={styles.cvSumRow}>
                              <View style={styles.cvGstLeft}>
                                <Text style={styles.cvSumLabel}>GST Rate</Text>
                                <TextInput
                                  testID="convert-gst-pct"
                                  value={convertGstPct}
                                  onChangeText={(v) => {
                                    const clean = v.replace(/[^\d.]/g, "").slice(0, 5);
                                    setConvertGstPct(clean);
                                    // Keep the panel open while typing so digits aren't lost.
                                    setConvertTaxOpen(true);
                                    AsyncStorage.setItem(GST_RATE_KEY, clean).catch(() => {});
                                  }}
                                  keyboardType="decimal-pad"
                                  selectTextOnFocus
                                  style={[styles.cvGstInput, Platform.OS === "web" ? ({ outlineWidth: 0 } as any) : null]}
                                />
                                <Text style={styles.cvSumLabel}>%</Text>
                              </View>
                              <Text testID="convert-gst-amount" style={styles.cvSumValue}>
                                {formatCurrency(gst)}
                              </Text>
                            </View>
                            <SumRow label={`CGST @ ${convertGstHalf}%`} value={formatCurrency(gstHalf)} />
                            <SumRow label={`SGST @ ${convertGstHalf}%`} value={formatCurrency(gstHalf)} />
                          </View>
                        ) : null}
                      </View>
                    );
                  })()}
                  <View style={styles.cvBtnRow}>
                    <Pressable
                      testID="convert-save-draft"
                      onPress={() => onConvertTripsToInvoice("draft")}
                      disabled={convertSaving || none}
                      style={[styles.cvBtn, styles.cvBtnOutline, (convertSaving || none) && styles.cvBtnOff]}
                    >
                      <Text style={styles.cvBtnOutlineText} numberOfLines={1}>Save Draft</Text>
                    </Pressable>
                    <Pressable
                      testID="convert-confirm"
                      onPress={() => onConvertTripsToInvoice("sent")}
                      disabled={convertSaving || none}
                      style={[styles.cvBtn, styles.cvBtnFill, (convertSaving || none) && styles.cvBtnFillOff]}
                    >
                      <Text style={styles.cvBtnFillText} numberOfLines={1}>Create & Send</Text>
                    </Pressable>
                  </View>
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function SumRow({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View style={styles.cvSumRow}>
      <Text style={styles.cvSumLabel}>{label}</Text>
      <Text testID={testID} style={styles.cvSumValue}>
        {value}
      </Text>
    </View>
  );
}

/**
 * PdfPreviewModal — full-screen HTML preview of the customer's
 * statement. Uses a native WebView on iOS/Android and a scaled
 * <iframe> on web so the same document renders identically on every
 * platform. The footer holds a single primary action —
 * "Share to Customer" — that hands the same HTML to `shareToWhatsApp`
 * so the customer receives EXACTLY the document that was on screen.
 */
function PdfPreviewModal({
  visible,
  html,
  title,
  onClose,
  onShare,
  onRecordPayment,
  toggle,
}: {
  visible: boolean;
  html: string;
  title: string;
  onClose: () => void;
  onShare: () => void | Promise<void>;
  /** Optional header switch (Delivery Challan: show/hide Rate & Amount). */
  toggle?: { label: string; value: boolean; onChange: (v: boolean) => void };
  /** Optional Record Payment footer button (unpaid invoice). */
  onRecordPayment?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const winW = useWindowDimensions().width;
  return (
    <Modal
        statusBarTranslucent
        navigationBarTranslucent
      animationType="slide"
      visible={visible}
      onRequestClose={onClose}
      presentationStyle="fullScreen"
    >
      <View
        style={{
          flex: 1,
          backgroundColor: colors.surfaceSecondary,
          paddingTop: insets.top,
        }}
      >
        <View style={styles.pdfPreviewHead}>
          <Pressable
            testID="ledger-pdf-preview-close"
            onPress={onClose}
            hitSlop={8}
            style={styles.pdfPreviewClose}
          >
            <Ionicons name="close" size={22} color={colors.onSurface} />
          </Pressable>
          <Text style={styles.pdfPreviewTitle} numberOfLines={1}>
            {title}
          </Text>
          {toggle ? (
            <Pressable
              style={styles.pdfToggle}
              onPress={() => toggle.onChange(!toggle.value)}
              hitSlop={8}
              accessibilityRole="switch"
              accessibilityState={{ checked: toggle.value }}
            >
              <Text style={styles.pdfToggleText}>{toggle.label}</Text>
              <Switch
                testID="pdf-preview-toggle"
                value={toggle.value}
                onValueChange={toggle.onChange}
                trackColor={{ true: colors.brand, false: colors.border }}
              />
            </Pressable>
          ) : (
            <View style={{ width: 36 }} />
          )}
        </View>
        {Platform.OS === "web" ? (
          (<DocPreviewFrame html={html} title="Statement Preview" />) as any
        ) : (
          <WebView
            originWhitelist={["*"]}
            source={{ html: fitHtmlToScreen(html, winW) }}
            // Full-page fit view on open (viewport rewritten to the phone
            // width); two-finger pinch zooms up to 5× (DocPreviewFrame.tsx).
            {...zoomableWebViewProps}
            style={{ flex: 1, backgroundColor: "#FFFFFF" }}
          />
        )}
        <PreviewFooterActions
          bottomInset={insets.bottom}
          onShare={onShare}
          onRecordPayment={onRecordPayment}
        />
      </View>
    </Modal>
  );
}

function Metric({
  label,
  suffix,
  value,
  full,
  testID,
  tint,
}: {
  label: string;
  suffix?: string;
  value: string;
  /** Full value shown on tap when `value` is abbreviated. */
  full?: string;
  testID?: string;
  tint?: string;
}) {
  const toast = useToast();
  return (
    <Pressable
      testID={testID ? `${testID}-cell` : undefined}
      style={styles.metricCard}
      hitSlop={{ top: 8, bottom: 8 }}
      disabled={!full}
      onPress={() => full && toast.show(`${label}: ${full}`, "info")}
      accessibilityLabel={`${label} ${full || value}`}
    >
      <Text style={styles.metricLabel} numberOfLines={1}>
        {label}
        {suffix ? (
          <Text style={[styles.metricLabel, tint ? { color: tint } : null]}>
            {" "}{suffix}
          </Text>
        ) : null}
      </Text>
      <Text
        testID={testID}
        style={[styles.metricValue, tint ? { color: tint } : null]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Compact summary (client request, Jun 2026) — Net Balance in one row,
  // 4 metrics in one row, so transactions show sooner.
  // Same card as Supplier Details: label → big amount → 3 tiles → last row.
  summary: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderRadius: 16,
    borderColor: colors.border,
    borderWidth: 1,
    borderLeftWidth: 4,
    borderLeftColor: colors.error,
    padding: spacing.lg,
  },
  sumLbl: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  sumAmt: { fontFamily: monoFont, fontSize: 26, fontWeight: "800", marginTop: 4 },
  sumRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  sumCell: { flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 8, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  cellLbl: { fontSize: 12, color: colors.muted },
  cellVal: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", marginTop: 2 },
  lastPaid: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: spacing.md },
  lastPaidText: { flex: 1, fontSize: 12, color: colors.muted },
  ctaWrap: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  dcChip: { flexShrink: 0, paddingHorizontal: 7, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.brandTertiary },
  dcChipText: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary },
  // Ledger card DC — secondary info, same subtle style as "Received · #052".
  dcSubtle: { flexShrink: 0, fontSize: 12, fontWeight: "500", color: colors.muted },
  gstSplitRow: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 8,
    marginBottom: spacing.sm,
  },
  gstSplitItem: { flex: 1, alignItems: "center", minWidth: 0, paddingHorizontal: 4 },
  gstSplitLbl: { fontSize: 12, color: colors.onSurfaceSecondary, fontWeight: "500" },
  gstSplitVal: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: 2 },
  netHeroCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  openingBanner: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    gap: spacing.sm,
  },
  openingItem: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, minWidth: 0 },
  openingLabel: {
    fontSize: 10.5,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  openingValue: {
    fontFamily: monoFont,
    fontSize: 12.5,
    fontWeight: "800",
    flexShrink: 1,
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
  },
  vDiv: {
    width: 1,
    alignSelf: "stretch",
    backgroundColor: colors.divider,
  },
  metricCard: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
  },
  metricLabel: {
    fontSize: 9.5,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 3,
    lineHeight: 12,
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 13,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  netValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "700",
    flexShrink: 0,
  },
  netHint: {
    fontSize: 12,
    color: colors.muted,
  },
  tripCount: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "700",
    color: colors.onSurface,
    textAlign: "center",
    marginTop: 4,
  },
  shareCta: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
    borderWidth: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  shareCtaRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  shareCtaFlex: {
    flex: 1,
    marginTop: 0,
  },
  // Half-width View Statements beside the transaction select — same
  // padding as the select so the two boxes are exactly 50/50.
  stmtHalf: { flexBasis: 0, paddingHorizontal: 6, gap: 4 },
  shareQuickBtn: {
    width: 48,
    borderRadius: radius.md,
    backgroundColor: colors.success,
    alignItems: "center",
    justifyContent: "center",
  },
  shareCtaIcon: { color: colors.brand, fontSize: 16, fontWeight: "800" },
  shareCtaText: { color: colors.brand, fontWeight: "800" },
  pdfPreviewHead: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  pdfPreviewClose: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceSecondary,
    alignItems: "center",
    justifyContent: "center",
  },
  pdfPreviewTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "700",
    color: colors.onSurface,
    letterSpacing: 0.2,
    paddingHorizontal: spacing.sm,
  },
  // --- Card timeline (Oct 2026) -------------------------------------------
  // Replaces the old wide table. Trips/Payments/Invoices each get their
  // own card with a left accent stripe that reads at a glance.
  timelineWrap: {
    marginHorizontal: spacing.lg,
  },
  dayDivider: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.md,
    marginBottom: 6,
  },
  dayDividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.divider,
  },
  dayDividerLabel: {
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: colors.muted,
    textTransform: "uppercase",
  },
  // Opening / Advance pill banner — stays above the timeline cards.
  ledgerBanner: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
  },
  ledgerBannerDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
  },
  ledgerBannerLabel: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
  },
  ledgerBannerAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
  },
  // Supplier-style grouped rows: one white card per day, divider rows.
  // Home soft-card language: white rows, no outer border, 16 radius per day.
  timelineCard: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 52,
  },
  tintFlush: { bottom: 0, borderRadius: 0 },
  pdfToggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  pdfToggleText: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  rowFirst: { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  rowLast: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
  metaLine: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, minWidth: 0 },
  siteWrap: { flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 1, minWidth: 0 },
  // Small light-grey reference pill: "DC 089" / "#052".
  refPill: { flexShrink: 0, paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.surfaceSecondary, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  refPillText: { fontSize: 11, fontWeight: "600", color: colors.muted, letterSpacing: 0.2 },
  rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  rowDot: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  dcInline: { fontSize: 12, fontWeight: "600", color: colors.muted },
  statusPill: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: radius.pill, alignSelf: "flex-end" },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  cardHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexShrink: 1,
  },
  typePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  typePillText: {
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  cardMetaRight: {
    fontFamily: monoFont,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "700",
  },
  cardBody: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  cardBodyLeft: { flex: 1, minWidth: 0 },
  cardBodyRight: { alignItems: "flex-end", flexShrink: 0 },
  cardTitle: {
    fontSize: 15,
    fontWeight: "600",
    color: colors.onSurface,
  },
  cardSub: {
    fontSize: 13,
    color: colors.muted,
    fontWeight: "500",
    marginTop: 2,
  },
  itemsRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  itemsToggle: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 2, paddingVertical: 4 },
  itemsToggleText: { fontSize: 12, fontWeight: "700", color: colors.brand },
  itemsList: {
    ...(Platform.OS === "web" ? ({ cursor: "default" } as object) : null),
    marginTop: spacing.sm,
    paddingTop: spacing.xs,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  itemLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: 6 },
  itemLineSep: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemName: { fontSize: 12, fontWeight: "700", color: colors.onSurface },
  itemQty: { fontSize: 12, color: colors.onSurfaceSecondary, marginTop: 1 },
  itemAmt: { fontSize: 12, fontWeight: "700", color: colors.onSurface },
  itemsSummary: {
    marginTop: 2,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    gap: 2,
  },
  itemsSumLine: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  itemsSumLabel: { flex: 1, fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  itemsSumValue: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  cardMeta: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  cardMetaRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    rowGap: 2,
    marginTop: 2,
  },
  cardMetaText: { fontSize: 12, color: colors.muted },
  cardMetaSite: { flexDirection: "row", alignItems: "center", gap: 3, maxWidth: "100%" },
  cardAmount: {
    fontFamily: monoFont,
    fontSize: 15,
    fontWeight: "800",
  },
  balPill: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceTertiary,
  },
  balPillText: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "500",
    marginTop: 2,
    color: colors.muted,
    letterSpacing: 0.3,
  },
  emptyBox: {
    padding: spacing.xl,
    minWidth: 300,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyText: { color: colors.muted, textAlign: "center" },
  voidBox: { marginTop: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: spacing.md, gap: 6, backgroundColor: colors.surfaceSecondary },
  voidTitle: { fontSize: 11.5, fontWeight: "800", color: colors.muted, letterSpacing: 0.5 },
  voidRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  voidBadge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, backgroundColor: colors.errorBg },
  voidBadgeText: { fontSize: 10, fontWeight: "900", color: colors.error },
  voidNo: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.muted },
  voidAmt: { fontSize: 13, fontWeight: "800", color: colors.muted, textDecorationLine: "line-through" },
  tapHint: {
    paddingTop: spacing.sm,
    textAlign: "center",
    fontSize: 12,
    color: colors.muted,
  },
  footer: { ...footerBar, position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", },
  footerBtn: {
    flex: 1,
    height: 44,
    paddingHorizontal: spacing.sm,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: spacing.sm,
  },
  footerBtnText: { color: "#fff", fontWeight: "500", fontSize: 14, letterSpacing: 0.2 },
  followUpPill: {
    marginBottom: spacing.md,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radius.pill,
  },
  followUpText: {
    color: "#92400E",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  followUpClear: {
    color: "#92400E",
    fontSize: 12,
    fontWeight: "900",
    textDecorationLine: "underline",
    marginLeft: 4,
  },
  // Sticky statement header — pins Net Balance + totals strip while
  // filters and rows scroll underneath (reference design, Oct 2026).
  stmtSticky: {},
  stmtHeroHint: { fontSize: 12, fontWeight: "500", color: colors.muted },
  stmtPinStrip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  stmtPinValue: { fontSize: 16, fontWeight: "800" },
  stmtDayHead: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
    backgroundColor: colors.surfaceSecondary,
  },
  stmtDayText: { fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  stmtDescRow: { flexDirection: "row", alignItems: "center", gap: spacing.xs + 2, flexWrap: "wrap" },
  stmtCnBadge: {
    backgroundColor: colors.successBg,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  stmtCnText: { fontSize: 9.5, fontWeight: "700", color: colors.successStrong },
  // Statement row amount columns (reference design): the pink YOU GAVE
  // band keeps its background on every row so it reads as one
  // continuous column; red = you gave, green = you got.
  stmtGaveCell: {
    width: 96,
    backgroundColor: colors.errorTint,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  stmtGaveAmt: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.error,
  },
  stmtGotCell: {
    width: 96,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  stmtGotAmt: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.success,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
  },
  // Bottom-sheet variant (Convert to GST Invoice, Oct 2026): slides up
  // from the bottom, rounded top corners, statement page stays visible
  // behind the dimmed backdrop. The real bottom inset is padded
  // unconditionally (navigationBarTranslucent ⇒ always edge-to-edge).
  cvHeader: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginBottom: spacing.sm },
  cvTitle: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  cvSub: { fontSize: 13, color: colors.muted, marginTop: 2 },
  cvClose: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceSecondary, alignItems: "center", justifyContent: "center" },
  cvCheck: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: colors.borderStrong, alignItems: "center", justifyContent: "center" },
  cvCheckOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  cvSelAll: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 44, borderBottomWidth: 1, borderBottomColor: colors.divider },
  cvSelAllText: { flex: 1, fontSize: 14, fontWeight: "600", color: colors.onSurface },
  cvSelCount: { fontSize: 12, color: colors.muted },
  cvEmpty: { color: colors.muted, paddingVertical: spacing.md },
  cvTripRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 52, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.divider },
  cvTripName: { fontSize: 14, fontWeight: "600", color: colors.onSurface },
  cvTripMeta: { fontSize: 12, color: colors.muted, marginTop: 2 },
  cvTripAmt: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  cvMetaRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.md },
  cvFieldLabel: { ...fieldLabelStyle },
  cvFieldBox: { minHeight: input.height, borderWidth: input.borderWidth, borderColor: input.borderColor, borderRadius: input.radius, paddingHorizontal: spacing.md, justifyContent: "center" },
  cvFieldBoxRead: { backgroundColor: colors.surfaceSecondary, borderColor: colors.border },
  cvFieldValue: { fontSize: 15, fontWeight: "500", color: colors.onSurface },
  cvDateBox: { minHeight: input.height, borderRadius: input.radius },
  cvSummary: { marginTop: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: 12, backgroundColor: colors.surfaceSecondary },
  cvSumRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 32 },
  cvSumLabel: { fontSize: 13, color: colors.muted },
  cvSumValue: { fontSize: 13, fontWeight: "500", color: colors.onSurface },
  cvGstLeft: { flexDirection: "row", alignItems: "center", gap: 6 },
  cvGstInput: { width: 48, height: 28, borderWidth: 1, borderColor: colors.inputBorder, borderRadius: 6, backgroundColor: colors.surface, paddingVertical: 0, paddingHorizontal: 4, fontSize: 13, fontWeight: "600", color: colors.onSurface, textAlign: "center" },
  cvTotalRow: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48, paddingVertical: 4 },
  cvTaxBox: { marginTop: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: colors.border },
  cvRateChip: { paddingHorizontal: 7, paddingVertical: 1, borderRadius: 6, backgroundColor: colors.brandTertiary },
  cvRateChipWarn: { backgroundColor: colors.warningBg },
  cvRateChipText: { fontSize: 12, fontWeight: "700", color: colors.brandPrimary },
  cvTotalLabel: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  cvTotalValue: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  cvBtnRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.lg },
  cvBtn: { flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.sm },
  cvBtnOutline: { borderWidth: 1.5, borderColor: colors.brandPrimary, backgroundColor: colors.surface },
  cvBtnOutlineText: { fontSize: 15, fontWeight: "600", color: colors.brandPrimary },
  cvBtnFill: { backgroundColor: colors.brandPrimary },
  cvBtnFillText: { fontSize: 15, fontWeight: "600", color: colors.onBrandPrimary },
  cvBtnOff: { opacity: 0.45 },
  cvBtnFillOff: { backgroundColor: colors.borderStrong },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.5)",
    justifyContent: "flex-end",
  },
  sheetCard: {
    width: "100%",
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: -4 },
    elevation: 12,
  },
  sheetGrabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  sheetDatePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 6,
    backgroundColor: colors.surface,
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  sheetDatePillText: {
    fontSize: 12,
    fontWeight: "800",
    fontFamily: monoFont,
    color: colors.onSurface,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    shadowColor: "#000",
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  modalIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#FEF3C7",
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  // Statement List screen (Oct 2026, reference-style redesign):
  // date cards → search+filter → net-balance hero → 3-col totals →
  // bank-statement rows → Preview/Share/Download bar.
  stmtDateRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  stmtDateCard: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  stmtDateLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  stmtDateValue: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.brand,
    marginTop: 1,
  },
  stmtSearchRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  stmtSearchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 46,
  },
  stmtSearchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.onSurface,
    paddingVertical: 0,
  },
  // Date-range dropdown chip next to search (reference design, Oct 2026).
  stmtHeadSub: { fontSize: 12, color: colors.muted, marginTop: 1 },
  stmtPeriodBar: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 48,
  },
  stmtPeriodLabel: { fontSize: 12, color: colors.muted },
  stmtPeriodValue: { fontSize: 13, fontWeight: "700", color: colors.onSurface, marginTop: 1 },
  stmtIconBtn: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  stmtIconBtnOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brandTertiary },
  stmtSumCard: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stmtTileRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  stmtTile: { flex: 1, minWidth: 0, padding: 10, borderRadius: radius.md, backgroundColor: colors.surfaceSecondary },
  stmtTileLabel: { fontSize: 12, color: colors.muted },
  stmtTileValue: { fontFamily: monoFont, fontSize: 14, fontWeight: "700", marginTop: 2 },
  stmtColHead: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.md,
    paddingVertical: 8,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  stmtColText: { fontSize: 12, fontWeight: "600", color: colors.muted },
  stmtColAmt: { width: 96, textAlign: "center" },
  stmtKindChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    minHeight: 46,
  },
  stmtKindText: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.brand,
  },
  stmtHero: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  stmtHeroLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.onSurfaceSecondary,
  },
  stmtHeroValue: {
    fontFamily: monoFont,
    fontSize: 24,
    fontWeight: "800",
    marginTop: 2,
  },
  stmtTotals: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
    // No horizontal padding here — the cells carry their own so the
    // YOU GAVE / YOU GOT values land exactly over the 96px amount
    // columns of every transaction row below.
  },
  stmtTotalsLeft: {
    flex: 1,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
    justifyContent: "center",
  },
  stmtTotalsAmtCell: {
    width: 96,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xs,
  },
  stmtTotalsLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    letterSpacing: 0.4,
  },
  stmtTotalsCount: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
    marginTop: 2,
  },
  stmtTotalsValue: {
    fontSize: 13,
    fontWeight: "800",
    marginTop: 2,
  },
  stmtListEmpty: {
    fontSize: 12,
    color: colors.muted,
    textAlign: "center",
    paddingVertical: spacing.xl,
    fontWeight: "600",
  },
  stmtEntry: {
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  stmtEntryLeft: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    paddingLeft: spacing.lg,
    paddingRight: spacing.sm,
  },
  stmtBalChip: {
    alignSelf: "flex-start",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 5,
    paddingHorizontal: 6,
    paddingVertical: 1,
    marginTop: 4,
  },
  stmtBalText: {
    fontSize: 12,
    fontWeight: "500",
    color: colors.muted,
    marginTop: 3,
  },
  stmtEntryDesc: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
    flexShrink: 1,
  },
  stmtEntrySub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  statusText: { fontSize: 11, fontWeight: "700" },
  podToggleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: 2,
    minHeight: 44,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  podToggleText: { flex: 1, fontSize: 12, fontWeight: "500", color: colors.onSurfaceSecondary },
  stmtActBar: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  stmtActBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  // Share — solid blue, white text/icon (reference design, Oct 2026).
  stmtActShare: {
    backgroundColor: colors.brand,
  },
  stmtActShareText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "700",
  },
  // Download — white surface, blue border + blue text/icon.
  stmtActOutline: {
    borderWidth: 1.5,
    borderColor: colors.brand,
    backgroundColor: colors.surface,
  },
  stmtActOutlineText: {
    color: colors.brand,
    fontSize: 14,
    fontWeight: "700",
  },
  modalSub: {    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  modalLabel: { ...fieldLabelStyle, textTransform: "none" },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: input.radius,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    minHeight: input.height,
    fontSize: 15,
    color: colors.onSurface,
  },
  modalActions: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  modalBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  modalBtnGhost: {
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalBtnGhostText: {
    color: colors.onSurfaceSecondary,
    fontSize: 14,
    fontWeight: "800",
  },
  modalBtnPrimary: {
    backgroundColor: "#B45309",
  },
  modalBtnPrimaryText: {
    color: "#FFFFFF",
    fontSize: 14,
    fontWeight: "800",
  },
});
