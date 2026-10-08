import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../../src/AppText";
import { WebView } from "react-native-webview";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  deleteCustomer,
  deletePayment,
  deleteQuote,
  deleteTrip,
  formatCurrency,
  formatInvNo,
  formatDate,
  getCustomer,
  getMyAdminScope,
  listDrivers,
  listMaterials,
  listPaymentsForCustomer,
  listQuotes,
  listTripsForCustomer,
  listVehicles,
  pushSystemNotification,
  saveQuote,
  settleInvoicesForCustomer,
  getCustomerAllocations,
  updateCustomer,
  updateTrip,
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
import { colors, monoFont, radius, spacing } from "../../src/theme";
import { ActionSheet } from "../../src/ActionSheet";
import { DateField } from "../../src/DateField";
import { useAuth } from "../../src/auth";
import { apiGetBusinessSettings, apiNextInvoiceNumber } from "../../src/api";
import { useToast } from "../../src/Toast";
import { buildGstStatementHTML, buildGstStatementSummary, buildLedgerHTML, buildQuoteHTML, buildQuoteSummary, buildStatementSummary, shareToWhatsApp } from "../../src/pdf";
import { BillPhotoPreview } from "../../src/BillPhotoPreview";
import { useSyncedLoader } from "../../src/sync";

type Row =
  | ({ kind: "trip" } & Trip)
  | ({ kind: "payment" } & Payment)
  | ({ kind: "invoice" } & QuoteRecord);

// AsyncStorage key remembering the last GST rate used in the
// "Convert Trips to GST Invoice" sheet.
const GST_RATE_KEY = "gsm:convert_gst_pct";

export default function CustomerLedgerScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { user: me } = useAuth();
  const toast = useToast();
  const isSupervisor = me?.role === "supervisor";
  const { id, openFollowUp } = useLocalSearchParams<{
    id: string;
    openFollowUp?: string;
  }>();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  // GST invoices raised for this customer (from Create Invoice) — shown as
  // debit rows in the ledger with a View Bill action.
  const [invoices, setInvoices] = useState<QuoteRecord[]>([]);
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
  } | null>(null);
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
  // Editable GST rate (total %, split equally into CGST + SGST). The last
  // used rate is remembered on-device so repeat invoicing needs no retyping.
  const [convertGstPct, setConvertGstPct] = useState("5");
  const convertGstPctNum = useMemo(() => {
    const n = parseFloat(convertGstPct);
    return isNaN(n) || n < 0 ? 0 : Math.min(n, 100);
  }, [convertGstPct]);
  // Half of the total rate goes to CGST, half to SGST (e.g. 5 → 2.5 + 2.5).
  const convertGstHalf = +(convertGstPctNum / 2).toFixed(2);
  // Editable invoice number — pre-filled with the next auto number; the
  // admin can overtype it before creating. The auto counter is only
  // incremented when the preview is used as-is.
  const [convertInvNo, setConvertInvNo] = useState("");
  const [convertInvNoEdited, setConvertInvNoEdited] = useState(false);
  // Inline duplicate-number error shown under the INV No field.
  const [convertInvNoError, setConvertInvNoError] = useState("");
  // Invoice details list modal (GST customers) — opened from the footer's
  // "View Invoices" button.
  const [invListOpen, setInvListOpen] = useState(false);

  const [rowSheet, setRowSheet] = useState<{ open: boolean; row?: Row }>({ open: false });
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelCustomer, setConfirmDelCustomer] = useState(false);
  const [confirmDelRow, setConfirmDelRow] = useState<{ open: boolean; row?: Row }>({ open: false });
  const [billPreview, setBillPreview] = useState<string | undefined>(undefined);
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
  const [brandName, setBrandName] = useState<string>("GSM Suppliers");
  const [brandLogo, setBrandLogo] = useState<string>("");

  // Date range filter for the ledger (also drives the PDF export)
  type FilterMode = "all" | "last_month" | "last_year" | "custom";
  const [filterMode, setFilterMode] = useState<FilterMode>("all");
  const [filterFrom, setFilterFrom] = useState<string>(""); // DD-MM-YYYY
  const [filterTo, setFilterTo] = useState<string>(""); // DD-MM-YYYY
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState<string>("");
  const [draftTo, setDraftTo] = useState<string>("");

  const load = useCallback(async () => {
    if (!id) return;
    const [c, t, p, m, v, dr, q] = await Promise.all([
      getCustomer(id),
      listTripsForCustomer(id),
      listPaymentsForCustomer(id),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listQuotes(),
    ]);
    setCustomer(c ?? null);
    setTrips(t);
    setPayments(p);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
    setInvoices(
      q.filter((x) => x.documentType === "invoice" && x.customerId === id),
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
      if (s?.businessName) setBrandName(s.businessName);
      if (s?.logo) setBrandLogo(s.logo);
      setBiz({
        name: s.businessName || "GSM Suppliers",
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
      });
    } catch {
      /* offline / no settings — keep defaults */
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Multi-device live sync: refetch when any device pushes a change.
  useSyncedLoader(load);

  // --- Date filter helpers ---------------------------------------------------
  // DD-MM-YYYY <-> YYYY-MM-DD conversion
  const ddmmyyyyToIsoDate = (s: string): string | null => {
    const m = (s || "").match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (!m) return null;
    const dd = m[1].padStart(2, "0");
    const mm = m[2].padStart(2, "0");
    return `${m[3]}-${mm}-${dd}`;
  };
  const isoToDdmmyyyy = (iso: string): string => {
    const d = iso.slice(0, 10);
    const [y, mo, da] = d.split("-");
    if (!y || !mo || !da) return "";
    return `${da}-${mo}-${y}`;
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
    if (filterMode === "last_year") {
      const y = now.getFullYear() - 1;
      return { fromIso: `${y}-01-01`, toIso: `${y}-12-31` };
    }
    // custom
    const fromIso = ddmmyyyyToIsoDate(filterFrom);
    const toIso = ddmmyyyyToIsoDate(filterTo);
    if (!fromIso || !toIso) return null;
    return { fromIso, toIso };
  }, [filterMode, filterFrom, filterTo]);

  const inWindow = (isoDate: string): boolean => {
    if (!filterWindow) return true;
    const d = (isoDate || "").slice(0, 10);
    return d >= filterWindow.fromIso && d <= filterWindow.toIso;
  };

  const filteredTrips = useMemo(
    () => trips.filter((t) => inWindow(t.date)),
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

  const filterChipLabel = (m: FilterMode): string => {
    if (m === "all") return "All";
    if (m === "last_month") return "Last Month";
    if (m === "last_year") return "Last Year";
    return "Custom";
  };

  const activeRangeText = useMemo(() => {
    if (!filterWindow) return "All time";
    return `${formatDate(filterWindow.fromIso)} → ${formatDate(filterWindow.toIso)}`;
  }, [filterWindow]);

  const openCustomFilter = () => {
    // Seed the draft with current custom values (or today for both)
    const today = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const todayStr = `${pad(today.getDate())}-${pad(today.getMonth() + 1)}-${today.getFullYear()}`;
    setDraftFrom(filterFrom || todayStr);
    setDraftTo(filterTo || todayStr);
    setFilterModalOpen(true);
  };

  const applyCustomFilter = () => {
    // Basic validation — both dates must parse and from <= to
    const f = ddmmyyyyToIsoDate(draftFrom);
    const t = ddmmyyyyToIsoDate(draftTo);
    if (!f || !t) {
      setFilterModalOpen(false);
      return;
    }
    if (f > t) {
      // Swap silently to avoid confusing empty results
      setFilterFrom(isoToDdmmyyyy(t));
      setFilterTo(isoToDdmmyyyy(f));
    } else {
      setFilterFrom(draftFrom);
      setFilterTo(draftTo);
    }
    setFilterMode("custom");
    setFilterModalOpen(false);
  };

  const clearFilter = () => {
    setFilterMode("all");
    setFilterFrom("");
    setFilterTo("");
  };

  // Stable per-customer payment serials (#001, #002…) — assigned in
  // chronological order over ALL payments, so a serial never shifts when
  // the date filter changes or newer payments arrive.
  const paySerials = useMemo(() => {
    const sorted = [...payments].sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return (a.createdAt || "") < (b.createdAt || "") ? -1 : 1;
    });
    const m = new Map<string, string>();
    sorted.forEach((p, i) => m.set(p.id, `#${String(i + 1).padStart(3, "0")}`));
    return m;
  }, [payments]);

  const rows: Row[] = useMemo(() => {
    const combined: Row[] = [
      // Trips already billed on a GST invoice are hidden — the invoice row
      // supersedes them (shown as "Tax Invoice  N items").
      ...filteredTrips
        .filter((t) => !t.invoicedInInvoiceId)
        .map((t) => ({ kind: "trip" as const, ...t })),
      ...filteredPayments.map((p) => ({ kind: "payment" as const, ...p })),
      ...filteredInvoices.map((q) => ({ kind: "invoice" as const, ...q })),
    ];
    // Newest first — the latest invoice lands at the top of the ledger
    // (client preference). Same-date rows fall back to creation time.
    return combined.sort((a, b) => {
      if (a.date !== b.date) return a.date > b.date ? -1 : 1;
      return (a.createdAt || "") > (b.createdAt || "") ? -1 : 1;
    });
  }, [filteredTrips, filteredPayments, filteredInvoices]);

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
    const totalDebit =
      filteredTrips
        .filter((t) => !t.invoicedInInvoiceId)
        .reduce((s, t) => s + t.amount, 0) + invoiceDebit;
    const totalCredit = filteredPayments.reduce((s, p) => s + p.amount, 0);
    return {
      opening,
      advance,
      totalDebit,
      totalCredit,
      net: opening + totalDebit - advance - totalCredit,
      // Invoiced trips are represented by their invoice's item count, so the
      // trip count only covers trips still waiting to be billed.
      tripCount: filteredTrips.filter((t) => !t.invoicedInInvoiceId).length,
    };
  }, [filteredTrips, filteredPayments, filteredInvoices, customer, filterWindow]);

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

  /**
   * Builds the ledger HTML that both the preview and the WhatsApp share
   * path use. Kept in one place so the customer sees the exact same
   * document you just previewed on screen.
   */
  const buildCurrentLedgerHtml = () => {
    if (!customer) return "";
    // GST customers get the Zoho-style Statement of Accounts (invoices +
    // payments with FIFO allocation detail), others get the trip ledger.
    if ((customer.gstin || "").trim()) {
      const fy = (() => {
        const n = new Date();
        const y = n.getMonth() >= 3 ? n.getFullYear() : n.getFullYear() - 1;
        return `01/04/${y} To 31/03/${y + 1}`;
      })();
      const dmy = (iso: string) => {
        const d = new Date(iso.length === 10 ? iso + "T00:00:00" : iso);
        return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
      };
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
          ? `${dmy(filterWindow.fromIso)} To ${dmy(filterWindow.toIso)}`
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
      trips: filteredTrips,
      payments: filteredPayments,
      invoices: filteredInvoices,
      materials,
      vehicles,
      drivers,
    });
  };

  /** Open the on-screen PDF preview. From there the user can share it. */
  const onOpenPreview = () => {
    if (!customer) return;
    const html = buildCurrentLedgerHtml();
    setPdfPreview({ open: true, html });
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
          trips: filteredTrips,
          payments: filteredPayments,
          invoices: filteredInvoices,
        });
    try {
      await shareToWhatsApp({
        html,
        summary,
        phone: customer.phone,
        filename: `${customer.name}-statement.pdf`,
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
          trips: filteredTrips,
          payments: filteredPayments,
          invoices: filteredInvoices,
        });
    try {
      await shareToWhatsApp({
        html,
        summary,
        phone: customer.phone,
        filename: `${customer.name}-statement.pdf`,
      });
    } catch (e) {
      console.log("Share PDF error", e);
    }
  };
  void onSharePdf;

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
    if (row.kind === "trip") {
      await deleteTrip(row.id);
    } else if (row.kind === "invoice") {
      await deleteQuote(row.id);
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
    await load();
  };

  /** Trips that haven't been billed on a GST invoice yet — the pool for the
   *  "Convert to GST Invoice" flow. Always shown latest → oldest DC so the
   *  highest DC number sits on top every time the popup opens. */
  const uninvoicedTrips = useMemo(
    () =>
      trips
        .filter((t) => !t.invoicedInInvoiceId)
        .sort((a, b) => {
          const na = parseInt(String(a.dcNo || "").replace(/[^\d]/g, ""), 10);
          const nb = parseInt(String(b.dcNo || "").replace(/[^\d]/g, ""), 10);
          const va = isNaN(na) ? -1 : na;
          const vb = isNaN(nb) ? -1 : nb;
          if (va !== vb) return vb - va; // highest DC first
          return (b.date || "").localeCompare(a.date || ""); // newest date tiebreak
        }),
    [trips],
  );

  /** GST customers see the invoice-centric columns; non-GST customers see
   *  the detailed trip columns (site, qty, rate) instead of Status.
   *  Driven by the Customer Type field; legacy customers without it fall
   *  back to GSTIN presence. */
  const isGstCust =
    customer?.customerType != null
      ? customer.customerType === "gst"
      : !!((customer?.gstin || "").trim());

  /** Open the convert modal — preselects every uninvoiced trip. */
  const openConvertModal = () => {
    const preset: Record<string, boolean> = {};
    for (const t of uninvoicedTrips) preset[t.id] = true;
    setConvertSelected(preset);
    setConvertOpen(true);
    // Restore the last-used GST rate (falls back to 5%).
    AsyncStorage.getItem(GST_RATE_KEY)
      .then((v) => {
        if (v && !isNaN(parseFloat(v))) setConvertGstPct(v);
      })
      .catch(() => {});
    // Preview the next invoice number (a PEEK — the counter is only
    // incremented for real when the invoice is actually created).
    setConvertInvNoEdited(false);
    setConvertInvNo("");
    (async () => {
      try {
        const scope = await getMyAdminScope();
        const s = (await apiGetBusinessSettings(scope)) as any;
        const next = (s?.invoiceCounter || 0) + 1;
        setConvertInvNo(`INV-${String(next).padStart(6, "0")}`);
      } catch {
        setConvertInvNo(`INV-${String(Date.now()).slice(-6)}`);
      }
    })();
  };

  /** Create a GST invoice from the selected trips and mark them as invoiced. */
  const onConvertTripsToInvoice = async () => {
    if (!customer || !id || convertSaving) return;
    const picked = uninvoicedTrips.filter((t) => convertSelected[t.id]);
    if (picked.length === 0) return;
    setConvertSaving(true);
    try {
      // Invoice number: if the admin overtyped the preview in the sheet,
      // use their number verbatim and leave the auto counter untouched.
      // Otherwise take the next number from the server-side counter (same
      // source the Create Invoice form uses) — never collides with existing
      // invoices, even if this device's cache is stale. Falls back to a
      // timestamp suffix when offline.
      let number: string;
      if (convertInvNoEdited && convertInvNo.trim()) {
        number = convertInvNo.trim();
        // Duplicate guard: a hand-typed number bypasses the atomic counter,
        // so we must check it against every existing invoice in this scope
        // before saving — duplicate invoice numbers are not allowed.
        const existing = await listQuotes();
        if (
          existing.some(
            (q) => q.documentType === "invoice" && q.number === number,
          )
        ) {
          setConvertInvNoError(
            `${number} already exists — use the next number instead`,
          );
          toast.show(
            `${number} already exists — use the next number instead`,
            "error",
          );
          setConvertSaving(false);
          return;
        }
      } else {
        try {
          const scope = await getMyAdminScope();
          const r = await apiNextInvoiceNumber(scope);
          number = `INV-${String(r.invoiceCounter || 1).padStart(6, "0")}`;
        } catch {
          number = `INV-${String(Date.now()).slice(-6)}`;
        }
      }
      // Turn each trip into an invoice line item. No DC number in the
      // description (per client), and the standard sand/aggregate HSN.
      // GST rate comes from the editable field in the convert sheet —
      // split equally between CGST and SGST.
      const items = picked.map((t) => ({
        id: `${t.id}-item`,
        name: materialName(t.materialId, t.materialName) || "Material",
        description: "",
        hsn: "25051011",
        qty: Number(t.quantity) || 0,
        rate: Number(t.rate) || 0,
        cgstPct: convertGstHalf,
        sgstPct: convertGstHalf,
      }));
      const subTotal = items.reduce((s, it) => s + it.qty * it.rate, 0);
      const cgst = items.reduce(
        (s, it) => s + (it.qty * it.rate * it.cgstPct) / 100,
        0,
      );
      const sgst = items.reduce(
        (s, it) => s + (it.qty * it.rate * it.sgstPct) / 100,
        0,
      );
      const total = +(subTotal + cgst + sgst).toFixed(2);
      const invoiceId = `inv-${Date.now().toString(36)}`;
      const isoDate = new Date().toISOString().slice(0, 10);
      const rec: QuoteRecord = {
        id: invoiceId,
        number,
        documentType: "invoice",
        date: isoDate,
        billToName: customer.name,
        billToGstin: customer.gstin || "",
        placeOfSupply: "Telangana (36)",
        customerId: id,
        items,
        subTotal: +subTotal.toFixed(2),
        cgstAmount: +cgst.toFixed(2),
        sgstAmount: +sgst.toFixed(2),
        total,
        notes: "Converted from delivery trips.",
        status: "sent",
        createdAt: new Date().toISOString(),
      } as any;
      await saveQuote(rec);
      // Mark each trip as invoiced so its debit is no longer double-counted.
      const invoicedAt = new Date().toISOString();
      for (const t of picked) {
        await updateTrip(t.id, {
          invoicedInInvoiceId: invoiceId,
          invoicedInInvoiceNumber: number,
          invoicedAt,
        } as any);
      }
      setConvertOpen(false);
      await load();
      toast.success(`${number}  ${picked.length} trip${picked.length === 1 ? "" : "s"} billed`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to convert trips");
    } finally {
      setConvertSaving(false);
    }
  };

  const buildInvoiceInput = (rec: QuoteRecord) => ({
    documentType: "invoice" as const,
    quoteNumber: rec.number,
    quoteDate: rec.date,
    business: biz || {
      name: brandName,
      address: "",
      gstin: "",
      phone: customer?.phone || "",
      email: "",
    },
    billTo: {
      name: rec.billToName,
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
    })),
    notes: rec.notes,
  });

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
      filename: `${rec.number}.pdf`,
    });
  };

  const onDeleteCustomerConfirmed = async () => {
    if (!id) return;
    await deleteCustomer(id);
    router.back();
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
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={customer?.name || "Customer"}
        subtitle={customer?.phone || "Statement"}
        right={
          <View style={styles.headerActions}>
            {customer?.phone ? (
              <>
                <Pressable
                  testID="ledger-call-btn"
                  onPress={() => Linking.openURL(`tel:${customer.phone}`)}
                  style={styles.menuBtn}
                  hitSlop={8}
                >
                  <Ionicons name="call" size={18} color="#fff" />
                </Pressable>
                <Pressable
                  testID="ledger-whatsapp-btn"
                  onPress={() => {
                    const digits = (customer.phone || "").replace(/\D/g, "");
                    if (!digits) return;
                    const withCc = digits.length === 10 ? `91${digits}` : digits;
                    Linking.openURL(`https://wa.me/${withCc}`);
                  }}
                  style={[styles.menuBtn, styles.waBtn]}
                  hitSlop={8}
                >
                  <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                </Pressable>
              </>
            ) : null}
            <Pressable
              testID="ledger-menu-btn"
              onPress={() => setMenuOpen(true)}
              style={styles.menuBtn}
              hitSlop={8}
            >
              <Text style={styles.menuBtnText}>⋯</Text>
            </Pressable>
          </View>
        }
      />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}>
        {/* Summary Card */}
        <View style={styles.summary}>
          <View style={styles.summaryHeader}>
            <View style={styles.custAvatar}>
              <Text style={styles.custAvatarText}>
                {(customer?.name || "?").charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.summaryTitle}>
                {customer?.name || "Customer"} Statement
              </Text>
              <Text style={styles.summarySub}>{dateRange}</Text>
            </View>
          </View>

          {customer?.address ? (
            <View style={styles.addressRow}>
              <Ionicons name="location" size={14} color={colors.brand} />
              <Text style={styles.addressLine}>{customer.address}</Text>
            </View>
          ) : null}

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

          {/* Date range filter chips */}
          <View style={styles.filterRow}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.filterChipsRow}
            >
              {(["all", "last_month", "last_year", "custom"] as FilterMode[]).map(
                (m) => {
                  const active = filterMode === m;
                  return (
                    <Pressable
                      key={m}
                      testID={`ledger-filter-${m}`}
                      onPress={() => {
                        if (m === "custom") {
                          openCustomFilter();
                        } else {
                          setFilterMode(m);
                          if (m === "all") {
                            setFilterFrom("");
                            setFilterTo("");
                          }
                        }
                      }}
                      style={[
                        styles.filterChip,
                        active && styles.filterChipActive,
                      ]}
                      hitSlop={4}
                    >
                      <Ionicons
                        name={
                          m === "all"
                            ? "infinite"
                            : m === "last_month"
                              ? "calendar-outline"
                              : m === "last_year"
                                ? "calendar"
                                : "options-outline"
                        }
                        size={13}
                        color={active ? "#FFFFFF" : colors.brand}
                      />
                      <Text
                        style={[
                          styles.filterChipText,
                          active && styles.filterChipTextActive,
                        ]}
                      >
                        {filterChipLabel(m)}
                      </Text>
                    </Pressable>
                  );
                },
              )}
            </ScrollView>
          </View>
          {filterWindow ? (
            <View style={styles.filterActiveBar} testID="ledger-filter-active">
              <Ionicons name="funnel" size={12} color={colors.brand} />
              <Text style={styles.filterActiveText} numberOfLines={1}>
                {activeRangeText}
              </Text>
              <Pressable
                onPress={clearFilter}
                hitSlop={6}
                testID="ledger-filter-clear"
              >
                <Text style={styles.filterActiveClear}>Clear</Text>
              </Pressable>
            </View>
          ) : null}

          <View style={styles.netHeroCard}>
            <Text style={styles.metricLabel}>Net Balance</Text>
            <Text
              testID="ledger-net"
              style={[
                styles.netValue,
                { color: totals.net >= 0 ? colors.error : colors.success },
              ]}
            >
              {formatCurrency(Math.abs(totals.net))}
            </Text>
            <Text style={styles.netHint}>
              {customer?.name || "Customer"}{" "}
              {totals.net >= 0 ? "will give" : "gets refund"}
            </Text>
          </View>

          <View style={styles.metricsRow}>
            <Metric
              icon="arrow-down-circle"
              label="Total Debit"
              suffix="(-)"
              value={formatCurrency(totals.totalDebit)}
              tint={colors.error}
              testID="ledger-total-debit"
            />
            <Metric
              icon="arrow-up-circle"
              label="Total Credit"
              suffix="(+)"
              value={formatCurrency(totals.totalCredit)}
              tint={colors.success}
              testID="ledger-total-credit"
            />
            <Metric
              icon="cube"
              label="Total Trips"
              value={String(
                // 1 invoice item = 1 trip in the count.
                totals.tripCount +
                  filteredInvoices.reduce((s, q) => s + (q.items?.length || 0), 0),
              )}
              tint={colors.brand}
              testID="ledger-trip-count"
            />
          </View>

          {totals.opening !== 0 ? (
            <View style={styles.openingBanner} testID="ledger-opening-banner">
              <Text style={styles.openingLabel}>Opening Balance</Text>
              <Text
                testID="ledger-opening-amount"
                style={[
                  styles.openingValue,
                  {
                    color:
                      totals.opening > 0 ? colors.error : colors.success,
                  },
                ]}
              >
                {formatCurrency(Math.abs(totals.opening))}{" "}
                {totals.opening > 0 ? "(Dr)" : "(Cr)"}
              </Text>
            </View>
          ) : null}
          {totals.advance !== 0 ? (
            <View
              style={[
                styles.openingBanner,
                { borderColor: "#86EFAC", backgroundColor: "#F0FDF4" },
              ]}
              testID="ledger-advance-banner"
            >
              <Text style={[styles.openingLabel, { color: colors.success }]}>
                Advance Payment
              </Text>
              <Text
                testID="ledger-advance-amount"
                style={[styles.openingValue, { color: colors.success }]}
              >
                {formatCurrency(totals.advance)} (Cr)
              </Text>
            </View>
          ) : null}

          <Pressable
            testID="ledger-view-pdf-btn"
            onPress={onOpenPreview}
            style={styles.shareCta}
          >
            <Ionicons name="document-text" size={20} color={colors.brand} />
            <Text style={styles.shareCtaText}>View Statements</Text>
          </Pressable>

          {/* Convert Trips → GST Invoice — shown only for GST-typed
              customers with at least one uninvoiced trip. Keeps the
              ledger balances honest. */}
          {!isSupervisor && isGstCust && uninvoicedTrips.length > 0 ? (
            <Pressable
              testID="ledger-convert-gst-btn"
              onPress={openConvertModal}
              style={[
                styles.shareCta,
                { backgroundColor: "#DBEAFE", borderColor: "#93C5FD", marginTop: spacing.sm },
              ]}
            >
              <Ionicons
                name="receipt-outline"
                size={20}
                color={colors.info}
              />
              <Text style={[styles.shareCtaText, { color: colors.info }]}>
                Convert Trips to GST Invoice
              </Text>
            </Pressable>
          ) : null}
        </View>

        {/* Table */}
        <View style={styles.tableWrap}>
          {/* GST customers: compact full-width ledger rows — no
              horizontal scroll, invoice numbers never truncate, signed
              amount + status pill always visible. Non-GST customers keep
              the classic wide table below. */}
          {isGstCust ? (
            rows.length === 0 && !totals.opening && !totals.advance ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyText}>
                  No transactions yet. Add a trip or payment to begin.
                </Text>
              </View>
            ) : (
              <>
                {totals.opening !== 0 ? (
                  <View style={styles.gRow} testID="ledger-opening-row">
                    <View style={styles.gRowLeft}>
                      <Text style={styles.gRowTitle}>Opening</Text>
                      <Text style={styles.gRowMeta}>Opening Balance</Text>
                    </View>
                    <Text
                      style={[
                        styles.gRowAmt,
                        { color: totals.opening > 0 ? colors.error : colors.success },
                      ]}
                    >
                      {totals.opening > 0 ? "−" : "+"}
                      {formatCurrency(Math.abs(totals.opening))}
                    </Text>
                  </View>
                ) : null}
                {totals.advance !== 0 ? (
                  <View
                    style={[styles.gRow, { backgroundColor: "#F0FDF4" }]}
                    testID="ledger-advance-row"
                  >
                    <View style={styles.gRowLeft}>
                      <Text style={[styles.gRowTitle, { color: colors.success }]}>
                        Advance
                      </Text>
                      <Text style={styles.gRowMeta}>Advance Payment</Text>
                    </View>
                    <Text style={[styles.gRowAmt, { color: colors.success }]}>
                      +{formatCurrency(totals.advance)}
                    </Text>
                  </View>
                ) : null}
                {rows.map((row, idx) => {
                  const isInv = row.kind === "invoice";
                  let title = "";
                  let meta = "";
                  let amount = "";
                  let amtColor: string = colors.error;
                  let pill: { label: string; bg: string; border: string; color: string } | null = null;
                  if (row.kind === "invoice") {
                    title = formatInvNo(row.number);
                    const paidAmt = alloc?.invoicePaid[row.id] || 0;
                    const total = Number(row.total) || 0;
                    const due = total - paidAmt;
                    meta = `${formatDate(row.date)}  Tax Invoice  ${row.items.length} item${row.items.length === 1 ? "" : "s"}`;
                    if (paidAmt > 0.005 && due > 0.005)
                      meta += `  due ${formatCurrency(due)}`;
                    amount = `−${formatCurrency(total)}`;
                    const fullyPaid = paidAmt + 0.005 >= total;
                    const state = fullyPaid
                      ? "paid"
                      : row.status === "draft"
                        ? "draft"
                        : "sent";
                    pill = {
                      paid: { label: "Paid", bg: colors.successBg, border: colors.success, color: colors.success },
                      sent: { label: "Sent", bg: "#FEF3C7", border: "#F59E0B", color: "#92400E" },
                      draft: { label: "Draft", bg: colors.surfaceTertiary, border: colors.border, color: colors.onSurfaceSecondary },
                    }[state];
                  } else if (row.kind === "payment") {
                    title = row.receiptNo || paySerials.get(row.id) || "Payment";
                    meta = `${formatDate(row.date)}  ${row.method || row.note || "Payment received"}`;
                    amount = `+${formatCurrency(row.amount)}`;
                    amtColor = colors.success;
                  } else {
                    title = `DC ${row.dcNo || "—"}`;
                    meta = `${formatDate(row.date)}  ${materialName(row.materialId, row.materialName)}`;
                    amount = `−${formatCurrency(row.amount)}`;
                  }
                  return (
                    <Pressable
                      key={`${row.kind}-${row.id}`}
                      testID={`ledger-row-${row.id}`}
                      onPress={() => setRowSheet({ open: true, row })}
                      style={({ pressed }) => [
                        styles.gRow,
                        row.kind === "payment" && { backgroundColor: colors.successBg },
                        idx === rows.length - 1 && { borderBottomWidth: 0 },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <View style={styles.gRowLeft}>
                        <Text
                          style={[styles.gRowTitle, isInv && { color: colors.info }]}
                          numberOfLines={1}
                        >
                          {title}
                        </Text>
                        <Text style={styles.gRowMeta} numberOfLines={1}>
                          {meta}
                        </Text>
                      </View>
                      <View style={styles.gRowRight}>
                        <Text style={[styles.gRowAmt, { color: amtColor }]}>
                          {amount}
                        </Text>
                        {pill ? (
                          <View
                            testID={`ledger-inv-status-${row.id}`}
                            style={[styles.gStatusPill, { backgroundColor: pill.bg, borderColor: pill.border }]}
                          >
                            <Text style={[styles.gStatusPillText, { color: pill.color }]}>
                              {pill.label}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </>
            )
          ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator>
            <View>
              <View style={styles.tHeader}>
                <TH label="Date" w={96} />
                <TH label={isGstCust ? "DC / Inv No" : "DC No"} w={108} />
                <TH label={isGstCust ? "Item" : "Item Name"} w={isGstCust ? 200 : 150} />
                {!isGstCust ? (
                  <>
                    <TH label="Site Location" w={140} />
                    <TH label="QTY" w={60} />
                    <TH label="Rate" w={90} />
                  </>
                ) : null}
                <TH label="Debit(-)" w={104} />
                <TH label="Credit(+)" w={104} />
                {isGstCust ? <TH label="Status" w={84} /> : null}
                <TH label="Bill" w={64} />
              </View>

              {rows.length === 0 && !totals.opening && !totals.advance ? (
                <View style={styles.emptyBox}>
                  <Text style={styles.emptyText}>
                    No transactions yet. Add a trip or payment to begin.
                  </Text>
                </View>
              ) : (
                <>
                  {totals.opening !== 0 ? (
                    <View style={styles.openingRow} testID="ledger-opening-row">
                      <TD w={96} text="Opening" weight="700" />
                      <TD w={108} text="—" />
                      <TD
                        w={isGstCust ? 200 : 150}
                        text="Opening Balance"
                        color={colors.brand}
                        weight="700"
                      />
                      {!isGstCust ? (
                        <>
                          <TD w={140} text="—" />
                          <TD w={60} text="—" />
                          <TD w={90} text="—" />
                        </>
                      ) : null}
                      <TD
                        w={104}
                        mono
                        color={totals.opening > 0 ? colors.error : colors.success}
                        weight="800"
                        text={
                          totals.opening > 0
                            ? formatCurrency(totals.opening)
                            : ""
                        }
                      />
                      <TD
                        w={104}
                        mono
                        color={colors.success}
                        weight="800"
                        text={
                          totals.opening < 0
                            ? formatCurrency(Math.abs(totals.opening))
                            : ""
                        }
                      />
                      {isGstCust ? <TD w={84} text="—" /> : null}
                      <TD w={64} text="" />
                    </View>
                  ) : null}
                  {totals.advance !== 0 ? (
                    <View
                      style={[styles.openingRow, { backgroundColor: "#F0FDF4" }]}
                      testID="ledger-advance-row"
                    >
                      <TD w={96} text="Advance" weight="700" />
                      <TD w={108} text="—" />
                      <TD
                        w={isGstCust ? 200 : 150}
                        text="Advance Payment"
                        color={colors.success}
                        weight="700"
                      />
                      {!isGstCust ? (
                        <>
                          <TD w={140} text="—" />
                          <TD w={60} text="—" />
                          <TD w={90} text="—" />
                        </>
                      ) : null}
                      <TD w={104} text="" />
                      <TD
                        w={104}
                        mono
                        color={colors.success}
                        weight="800"
                        text={formatCurrency(totals.advance)}
                      />
                      {isGstCust ? <TD w={84} text="—" /> : null}
                      <TD w={64} text="" />
                    </View>
                  ) : null}
                  {rows.map((row, idx) => (
                  <Pressable
                    key={`${row.kind}-${row.id}`}
                    testID={`ledger-row-${row.id}`}
                    onPress={() => setRowSheet({ open: true, row })}
                    style={({ pressed }) => [
                      styles.tRow,
                      row.kind === "payment" && { backgroundColor: colors.successBg },
                      idx === rows.length - 1 && { borderBottomWidth: 0 },
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    <TD w={96} text={formatDate(row.date)} mono />
                    {row.kind === "trip" ? (
                      <>
                        <TD w={108} text={row.dcNo || "—"} mono />
                        <TD
                          w={isGstCust ? 200 : 150}
                          text={materialName(row.materialId, row.materialName)}
                        />
                        {!isGstCust ? (
                          <>
                            <TD
                              w={140}
                              text={
                                row.siteLandmark ||
                                row.siteLocation ||
                                row.deliveryAddress ||
                                "—"
                              }
                            />
                            <TD
                              w={60}
                              mono
                              text={
                                row.quantity != null ? String(row.quantity) : "—"
                              }
                            />
                            <TD
                              w={90}
                              mono
                              text={
                                row.rate != null ? formatCurrency(row.rate) : "—"
                              }
                            />
                          </>
                        ) : null}
                        <TD
                          w={104}
                          mono
                          color={colors.error}
                          text={formatCurrency(row.amount)}
                        />
                        <TD w={104} text="" />
                        {isGstCust ? <TD w={84} text="—" /> : null}
                        <View style={[styles.td, { width: 64, alignItems: "center", justifyContent: "center" }]}>
                          {row.billPhoto ? (
                            <Pressable
                              testID={`ledger-view-bill-${row.id}`}
                              onPress={() => setBillPreview(row.billPhoto)}
                              hitSlop={6}
                              style={({ pressed }) => [
                                styles.viewBillPill,
                                pressed && { opacity: 0.85 },
                              ]}
                            >
                              <Text style={styles.viewBillPillText}>View</Text>
                            </Pressable>
                          ) : (
                            <Text style={styles.dashCell}>—</Text>
                          )}
                        </View>
                      </>
                    ) : row.kind === "invoice" ? (
                      <>
                        {/* Only the invoice number cell opens the bill PDF —
                            the rest of the row opens the action sheet. */}
                        <Pressable
                          testID={`ledger-invno-${row.id}`}
                          onPress={() => onViewInvoice(row)}
                          hitSlop={6}
                          style={[styles.td, { width: 108 }]}
                        >
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.tdText,
                              {
                                textAlign: "center",
                                fontFamily: monoFont,
                                color: colors.info,
                                fontWeight: "700",
                                textDecorationLine: "underline",
                              },
                            ]}
                          >
                            {formatInvNo(row.number)}
                          </Text>
                        </Pressable>
                        <TD
                          w={isGstCust ? 200 : 150}
                          text={(() => {
                            const base = `Tax Invoice  ${row.items.length} item${row.items.length === 1 ? "" : "s"}`;
                            const paidAmt = alloc?.invoicePaid[row.id] || 0;
                            const due = (Number(row.total) || 0) - paidAmt;
                            // "due" only for partially-paid invoices — with no
                            // payment at all the debit column already says it.
                            return paidAmt > 0.005 && due > 0.005
                              ? `${base}  due ${formatCurrency(due)}`
                              : base;
                          })()}
                          color={colors.info}
                          weight="700"
                        />
                        {!isGstCust ? (
                          <>
                            <TD w={140} text="—" />
                            <TD w={60} text="—" />
                            <TD w={90} text="—" />
                          </>
                        ) : null}
                        <TD
                          w={104}
                          mono
                          color={colors.error}
                          text={formatCurrency(row.total)}
                        />
                        <TD w={104} text="" />
                        {/* Status column — 3 states driven by the invoice's
                            own status field: Draft (created, not sent yet),
                            Sent (dispatched, awaiting/partially paid),
                            Paid (allocations fully cover the total).
                            Status flips to "paid" automatically inside
                            refreshCustomerBalances when the FIFO allocation
                            covers the invoice total. GST layout only. */}
                        {isGstCust ? (
                        <View style={[styles.td, { width: 84, alignItems: "center", justifyContent: "center" }]}>
                          {(() => {
                            const paidAmt = alloc?.invoicePaid[row.id] || 0;
                            const total = Number(row.total) || 0;
                            const fullyPaid = paidAmt + 0.005 >= total;
                            const state = fullyPaid
                              ? "paid"
                              : (row.status === "draft" ? "draft" : "sent");
                            const conf = {
                              paid: { bg: colors.successBg, border: colors.success, color: colors.success, label: "Paid" },
                              sent: { bg: "#FEF3C7", border: "#F59E0B", color: "#92400E", label: "Sent" },
                              draft: { bg: colors.surfaceTertiary, border: colors.border, color: colors.onSurfaceSecondary, label: "Draft" },
                            }[state];
                            return (
                              <View
                                testID={`ledger-inv-status-${row.id}`}
                                style={[styles.viewBillPill, { backgroundColor: conf.bg, borderColor: conf.border }]}
                              >
                                <Text style={[styles.viewBillPillText, { color: conf.color }]}>
                                  {conf.label}
                                </Text>
                              </View>
                            );
                          })()}
                        </View>
                        ) : null}
                        <View style={[styles.td, { width: 64, alignItems: "center", justifyContent: "center" }]}>
                          <Pressable
                            testID={`ledger-view-invoice-${row.id}`}
                            onPress={() => onViewInvoice(row)}
                            hitSlop={6}
                            style={({ pressed }) => [
                              styles.viewBillPill,
                              pressed && { opacity: 0.85 },
                            ]}
                          >
                            <Text style={styles.viewBillPillText}>View</Text>
                          </Pressable>
                        </View>
                      </>
                    ) : (
                      <>
                        {/* Payment rows carry their own receipt serial
                            (#001, #002…) instead of repeating the allocated
                            invoice number. */}
                        <TD
                          w={108}
                          text={row.receiptNo || paySerials.get(row.id) || "—"}
                          mono
                          weight="700"
                        />
                        <TD
                          w={isGstCust ? 200 : 150}
                          text={row.method || row.note || "Payment received"}
                          color={colors.success}
                          weight="700"
                        />
                        {!isGstCust ? (
                          <>
                            <TD w={140} text="—" />
                            <TD w={60} text="—" />
                            <TD w={90} text="—" />
                          </>
                        ) : null}
                        <TD w={104} text="" />
                        <TD
                          w={104}
                          mono
                          color={colors.success}
                          text={formatCurrency(row.amount)}
                        />
                        {isGstCust ? <TD w={84} text="—" /> : null}
                        <TD w={64} text="" />
                      </>
                    )}
                  </Pressable>
                ))}
                </>
              )}
            </View>
          </ScrollView>
          )}
          {rows.length > 0 ? (
            <Text style={styles.tapHint}>
              {isGstCust
                ? "Tap a row for options"
                : "Tap a row to edit  tap the invoice no or Bill to view it"}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      {/* Sticky footer actions — hidden for supervisors (view-only ledger,
          they can only manage follow-ups via the header menu). */}
      {!isSupervisor ? (
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Pressable
            testID="ledger-add-trip"
            onPress={() => router.push(`/add-trip?customerId=${id}`)}
            style={[styles.footerBtn, { backgroundColor: colors.error }]}
          >
            <Text style={styles.footerBtnText}>+ Trip</Text>
          </Pressable>
          <View style={{ width: spacing.sm }} />
          <Pressable
            testID="ledger-add-payment"
            onPress={() => router.push(`/add-payment?customerId=${id}`)}
            style={[styles.footerBtn, { backgroundColor: colors.success }]}
          >
            <Text style={styles.footerBtnText}>+ Payment</Text>
          </Pressable>
          {isGstCust ? (
            <>
              <View style={{ width: spacing.sm }} />
              <Pressable
                testID="ledger-view-invoices"
                onPress={() => setInvListOpen(true)}
                style={[styles.footerBtn, { backgroundColor: colors.info }]}
              >
                <Ionicons name="receipt-outline" size={13} color="#fff" />
                <Text style={styles.footerBtnText}>Invoices</Text>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}

      {/* Invoice details list — all invoices for this customer with per-invoice
          paid/due + status, and a View action that opens the invoice preview. */}
      <Modal
        visible={invListOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setInvListOpen(false)}
      >
        <Pressable
          testID="invlist-backdrop"
          onPress={() => setInvListOpen(false)}
          style={styles.modalBackdrop}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={[styles.modalCard, { maxHeight: "80%" }]}
          >
            <View style={styles.invListHeader}>
              <Text style={styles.modalTitle}>
                Invoices{customer ? `  ${customer.name}` : ""}
              </Text>
              <Pressable
                testID="invlist-close"
                onPress={() => setInvListOpen(false)}
                hitSlop={8}
              >
                <Ionicons name="close" size={20} color={colors.onSurfaceSecondary} />
              </Pressable>
            </View>
            <ScrollView>
              {invoices.length === 0 ? (
                <Text style={styles.invListEmpty}>
                  No invoices yet — use “Convert Trips to GST Invoice” to create one.
                </Text>
              ) : (
                invoices.map((inv) => {
                  const paidAmt = alloc?.invoicePaid[inv.id] || 0;
                  const total = Number(inv.total) || 0;
                  const due = total - paidAmt;
                  const fullyPaid = paidAmt + 0.005 >= total;
                  const state = fullyPaid
                    ? "paid"
                    : inv.status === "draft"
                      ? "draft"
                      : "sent";
                  const conf = {
                    paid: { bg: colors.successBg, color: colors.success, label: "Paid" },
                    sent: { bg: "#FEF3C7", color: "#92400E", label: "Sent" },
                    draft: { bg: colors.surfaceTertiary, color: colors.onSurfaceSecondary, label: "Draft" },
                  }[state];
                  return (
                    <View
                      key={inv.id}
                      style={styles.invListRow}
                      testID={`invlist-row-${inv.id}`}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={styles.invListNo}>{formatInvNo(inv.number)}</Text>
                        <Text style={styles.invListMeta}>
                          {formatDate(inv.date)}  {inv.items.length} item
                          {inv.items.length === 1 ? "" : "s"}
                        </Text>
                        <Text style={styles.invListMeta}>
                          Total {formatCurrency(total)}
                          {fullyPaid
                            ? "  fully paid"
                            : paidAmt > 0.005
                              ? `  paid ${formatCurrency(paidAmt)}  due ${formatCurrency(due)}`
                              : "  unpaid"}
                        </Text>
                      </View>
                      <View
                        style={[styles.invListStatus, { backgroundColor: conf.bg }]}
                      >
                        <Text style={[styles.invListStatusText, { color: conf.color }]}>
                          {conf.label}
                        </Text>
                      </View>
                      <Pressable
                        testID={`invlist-view-${inv.id}`}
                        onPress={() => {
                          setInvListOpen(false);
                          onViewInvoice(inv);
                        }}
                        style={styles.invListViewBtn}
                      >
                        <Text style={styles.invListViewText}>View</Text>
                      </Pressable>
                    </View>
                  );
                })
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>


      {/* Follow-up modal (custom date + optional note) */}
      <Modal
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
              <Text style={styles.modalLabel}>Note (optional)</Text>
              <TextInput
                testID="followup-note"
                value={followUpModal.note}
                onChangeText={(v) =>
                  setFollowUpModal((prev) => ({ ...prev, note: v }))
                }
                placeholder='e.g. "Promised Friday", "Called Mon"'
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


      {/* Custom date range modal */}
      <Modal
        visible={filterModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setFilterModalOpen(false)}
      >
        <Pressable
          testID="filter-backdrop"
          onPress={() => setFilterModalOpen(false)}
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
                <Ionicons name="funnel" size={20} color={colors.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Filter by Date Range</Text>
                <Text style={styles.modalSub}>
                  Pick a custom From/To to filter the ledger
                </Text>
              </View>
            </View>

            <DateField
              testID="filter-from"
              label="From"
              value={draftFrom}
              onChange={setDraftFrom}
            />
            <View style={{ height: spacing.xs }} />
            <DateField
              testID="filter-to"
              label="To"
              value={draftTo}
              onChange={setDraftTo}
            />

            <View style={[styles.modalActions, { marginTop: spacing.md }]}>
              <Pressable
                testID="filter-cancel"
                onPress={() => setFilterModalOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="filter-apply"
                onPress={applyCustomFilter}
                style={[
                  styles.modalBtn,
                  { backgroundColor: colors.brand },
                ]}
              >
                <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                <Text style={styles.modalBtnPrimaryText}>Apply</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>


      {/* Header menu */}
      <ActionSheet
        testID="ledger-menu-sheet"
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={customer?.name || "Options"}
        subtitle="Customer actions"
        actions={[
          {
            key: "share",
            label: "View Statement PDF",
            icon: "⇪",
            tone: "brand",
            testID: "menu-share-pdf",
            onPress: onOpenPreview,
          },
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

      {/* Row edit/delete sheet */}
      <ActionSheet
        testID="ledger-row-sheet"
        visible={rowSheet.open}
        onClose={() => setRowSheet({ open: false })}
        title={
          rowSheet.row?.kind === "trip"
            ? `Trip  ${formatCurrency(rowSheet.row.amount)}`
            : rowSheet.row?.kind === "invoice"
              ? `Invoice ${formatInvNo(rowSheet.row.number)}  ${formatCurrency(rowSheet.row.total)}`
              : rowSheet.row
                ? `Payment  ${formatCurrency(rowSheet.row.amount)}`
                : "Row"
        }
        subtitle={rowSheet.row ? formatDate(rowSheet.row.date) : undefined}
        actions={[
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
                      setBillPreview(r.billPhoto);
                  },
                },
              ]
            : []),
          ...(rowSheet.row?.kind === "invoice"
            ? [
                {
                  key: "view",
                  label: "View Invoice Bill",
                  icon: "📄",
                  tone: "brand" as const,
                  testID: "row-view-invoice",
                  onPress: () =>
                    rowSheet.row &&
                    onViewInvoice(rowSheet.row as QuoteRecord & { kind: "invoice" }),
                },
                {
                  key: "pay",
                  label: "Record Payment",
                  icon: "💰",
                  tone: "brand" as const,
                  testID: "row-record-payment",
                  onPress: () => {
                    const r = rowSheet.row as (QuoteRecord & { kind: "invoice" }) | null;
                    if (!r) return;
                    router.push(
                      `/add-payment?customerId=${id}&amount=${r.total}&note=${encodeURIComponent(`Invoice ${r.number}`)}&invoiceId=${r.id}`,
                    );
                  },
                },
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
            icon: "✎",
            tone: "brand",
            testID: "row-edit",
            onPress: () => rowSheet.row && onEditRow(rowSheet.row),
          },
          {
            key: "delete",
            label:
              rowSheet.row?.kind === "trip"
                ? "Delete Trip"
                : rowSheet.row?.kind === "invoice"
                  ? "Delete Invoice"
                  : "Delete Payment",
            icon: "🗑",
            tone: "danger",
            testID: "row-delete",
            onPress: () =>
              rowSheet.row && setConfirmDelRow({ open: true, row: rowSheet.row }),
          },
        ]}
      />

      {/* Confirm delete customer */}
      <ActionSheet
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
      <ActionSheet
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
        subtitle="This cannot be undone."
        actions={[
          {
            key: "confirm",
            label: "Delete",
            icon: "🗑",
            tone: "danger",
            testID: "confirm-delete-row-btn",
            onPress: () =>
              confirmDelRow.row && onDeleteRowConfirmed(confirmDelRow.row),
          },
        ]}
      />
      {/* Bill Photo Preview Modal */}
      <BillPhotoPreview
        testID="ledger-bill-preview"
        uri={billPreview}
        visible={!!billPreview}
        onClose={() => setBillPreview(undefined)}
      />

      {/* Full-screen Statement PDF preview */}
      <PdfPreviewModal
        visible={pdfPreview.open}
        html={pdfPreview.html}
        title={`${customer?.name || "Customer"}  Statement`}
        onClose={() => setPdfPreview({ open: false, html: "" })}
        onShare={onShareFromPreview}
      />

      {/* Full-screen Invoice PDF preview (View Bill on an invoice row) */}
      <PdfPreviewModal
        visible={invoicePreview.open}
        html={invoicePreview.html}
        title={`Invoice ${formatInvNo(invoicePreview.rec?.number || "")}`}
        onClose={() => setInvoicePreview({ open: false, html: "" })}
        onShare={onShareInvoiceFromPreview}
        actionLabel={
          invoicePreview.rec && (invoicePreview.rec.status as string) !== "paid"
            ? "Record Payment"
            : undefined
        }
        actionTestID="invoice-preview-record-payment"
        onAction={() => {
          const rec = invoicePreview.rec;
          if (!rec) return;
          setInvoicePreview({ open: false, html: "" });
          router.push(
            `/add-payment?customerId=${id}&amount=${rec.total}&note=${encodeURIComponent(`Invoice ${rec.number}`)}&invoiceId=${rec.id}`,
          );
        }}
      />

      {/* Convert Trips → GST Invoice modal (checkbox list of uninvoiced trips) */}
      <Modal
        visible={convertOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setConvertOpen(false)}
      >
        <Pressable
          testID="convert-backdrop"
          onPress={() => setConvertOpen(false)}
          style={styles.modalBackdrop}
        >
          <Pressable
            onPress={(e) => e.stopPropagation?.()}
            style={[styles.modalCard, { maxHeight: "80%" }]}
          >
            <View style={styles.modalHeader}>
              <View style={[styles.modalIconWrap, { backgroundColor: "#DBEAFE" }]}>
                <Ionicons name="receipt" size={20} color={colors.info} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>Convert to GST Invoice</Text>
                <Text style={styles.modalSub}>
                  Pick trips to bill as one invoice  {convertGstHalf}% CGST +{" "}
                  {convertGstHalf}% SGST
                </Text>
              </View>
            </View>
            <ScrollView style={{ maxHeight: 340 }}>
              {uninvoicedTrips.length === 0 ? (
                <Text style={{ color: colors.muted, padding: spacing.md }}>
                  No uninvoiced trips.
                </Text>
              ) : (
                uninvoicedTrips.map((t) => {
                  const picked = !!convertSelected[t.id];
                  return (
                    <Pressable
                      key={t.id}
                      testID={`convert-trip-${t.id}`}
                      onPress={() =>
                        setConvertSelected((prev) => ({
                          ...prev,
                          [t.id]: !prev[t.id],
                        }))
                      }
                      style={({ pressed }) => [
                        {
                          flexDirection: "row",
                          alignItems: "center",
                          gap: spacing.sm,
                          paddingVertical: 10,
                          paddingHorizontal: 4,
                          borderBottomWidth: 1,
                          borderBottomColor: colors.divider,
                        },
                        pressed && { opacity: 0.7 },
                      ]}
                    >
                      <View
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 4,
                          borderWidth: 2,
                          borderColor: picked ? colors.info : colors.border,
                          backgroundColor: picked ? colors.info : "transparent",
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        {picked ? (
                          <Ionicons name="checkmark" size={14} color="#fff" />
                        ) : null}
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "800",
                            color: colors.onSurface,
                          }}
                          numberOfLines={1}
                        >
                          DC {t.dcNo || "—"} {" "}
                          {materialName(t.materialId, t.materialName)}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.muted, marginTop: 2 }}>
                          {formatDate(t.date)}  Qty {t.quantity} × {formatCurrency(t.rate)}
                        </Text>
                      </View>
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: "900",
                          color: colors.error,
                          fontFamily: monoFont,
                        }}
                      >
                        {formatCurrency(t.amount)}
                      </Text>
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
            {(() => {
              const picked = uninvoicedTrips.filter((t) => convertSelected[t.id]);
              const sub = picked.reduce((s, t) => s + t.amount, 0);
              const gst = +((sub * convertGstPctNum) / 100).toFixed(2);
              const tot = +(sub + gst).toFixed(2);
              return (
                <View
                  style={{
                    marginTop: spacing.md,
                    padding: spacing.md,
                    borderRadius: radius.sm,
                    backgroundColor: colors.surfaceSecondary,
                  }}
                >
                  {/* Editable invoice number — pre-filled with the next
                      auto number; overtype to use a custom one. */}
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingVertical: 3,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 12,
                        color: colors.muted,
                        fontWeight: "600",
                      }}
                    >
                      INV No
                    </Text>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <TextInput
                        testID="convert-inv-no"
                        value={convertInvNo}
                        onChangeText={(v) => {
                          setConvertInvNo(v);
                          setConvertInvNoEdited(true);
                          if (convertInvNoError) setConvertInvNoError("");
                        }}
                        autoCapitalize="characters"
                        placeholder="INV-000001"
                        placeholderTextColor={colors.muted}
                        style={{
                          minWidth: 130,
                          borderWidth: 1,
                          borderColor: convertInvNoError
                            ? colors.error
                            : colors.borderStrong,
                          borderRadius: 6,
                          backgroundColor: colors.surface,
                          paddingVertical: 3,
                          paddingHorizontal: 8,
                          fontSize: 12,
                          fontWeight: "800",
                          fontFamily: monoFont,
                          color: colors.onSurface,
                          textAlign: "right",
                        }}
                      />
                      <Ionicons
                        name="pencil"
                        size={11}
                        color={colors.muted}
                      />
                    </View>
                  </View>
                  {convertInvNoError ? (
                    <Text
                      style={{
                        fontSize: 11,
                        color: colors.error,
                        fontWeight: "700",
                        paddingVertical: 3,
                      }}
                    >
                      {convertInvNoError}
                    </Text>
                  ) : null}
                  <SumRow label={`${picked.length} trip${picked.length === 1 ? "" : "s"} selected`} value="" />
                  <SumRow label="Sub Total" value={formatCurrency(sub)} testID="convert-sub-total" />
                  {/* Editable GST rate — tap the box and type the total %.
                      CGST/SGST each take half on the invoice. */}
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingVertical: 3,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: colors.muted,
                          fontWeight: "600",
                        }}
                      >
                        GST
                      </Text>
                      <TextInput
                        testID="convert-gst-pct"
                        value={convertGstPct}
                        onChangeText={(v) => {
                          const clean = v.replace(/[^\d.]/g, "").slice(0, 5);
                          setConvertGstPct(clean);
                          AsyncStorage.setItem(GST_RATE_KEY, clean).catch(
                            () => {},
                          );
                        }}
                        keyboardType="decimal-pad"
                        selectTextOnFocus
                        style={{
                          width: 56,
                          borderWidth: 1,
                          borderColor: colors.borderStrong,
                          borderRadius: 6,
                          backgroundColor: colors.surface,
                          paddingVertical: 3,
                          paddingHorizontal: 6,
                          fontSize: 12,
                          fontWeight: "800",
                          fontFamily: monoFont,
                          color: colors.onSurface,
                          textAlign: "center",
                        }}
                      />
                      <Text
                        style={{
                          fontSize: 12,
                          color: colors.muted,
                          fontWeight: "600",
                        }}
                      >
                        %
                      </Text>
                      <Ionicons
                        name="pencil"
                        size={11}
                        color={colors.muted}
                      />
                    </View>
                    <Text
                      testID="convert-gst-amount"
                      style={{
                        fontSize: 12,
                        color: colors.onSurface,
                        fontWeight: "700",
                        fontFamily: monoFont,
                      }}
                    >
                      {formatCurrency(gst)}
                    </Text>
                  </View>
                  <SumRow label="Invoice Total" value={formatCurrency(tot)} bold testID="convert-inv-total" />
                </View>
              );
            })()}
            <View style={{ flexDirection: "row", gap: spacing.sm, marginTop: spacing.md }}>
              <Pressable
                testID="convert-cancel"
                onPress={() => setConvertOpen(false)}
                style={[styles.modalBtn, styles.modalBtnGhost]}
              >
                <Text style={styles.modalBtnGhostText}>Cancel</Text>
              </Pressable>
              <Pressable
                testID="convert-confirm"
                onPress={onConvertTripsToInvoice}
                disabled={convertSaving || Object.values(convertSelected).every((v) => !v)}
                style={[
                  styles.modalBtn,
                  {
                    backgroundColor: colors.info,
                    opacity:
                      convertSaving ||
                      Object.values(convertSelected).every((v) => !v)
                        ? 0.5
                        : 1,
                  },
                ]}
              >
                <Text style={[styles.modalBtnText, { color: "#fff" }]}>
                  {convertSaving ? "Creating…" : "Create Invoice"}
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

function SumRow({ label, value, bold, testID }: { label: string; value: string; bold?: boolean; testID?: string }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 }}>
      <Text style={{ fontSize: 12, color: colors.muted, fontWeight: bold ? "800" : "600" }}>
        {label}
      </Text>
      <Text
        testID={testID}
        style={{
          fontSize: 12,
          color: bold ? colors.onSurface : colors.onSurface,
          fontWeight: bold ? "900" : "700",
          fontFamily: monoFont,
        }}
      >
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
  actionLabel,
  actionTestID,
  onAction,
}: {
  visible: boolean;
  html: string;
  title: string;
  onClose: () => void;
  onShare: () => void | Promise<void>;
  /** Optional secondary footer button (e.g. Record Payment on an unpaid invoice). */
  actionLabel?: string;
  actionTestID?: string;
  onAction?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [sharing, setSharing] = useState(false);
  const handleShare = async () => {
    if (sharing) return;
    setSharing(true);
    try {
      await onShare();
    } finally {
      setSharing(false);
    }
  };
  return (
    <Modal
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
          <View style={{ width: 36 }} />
        </View>
        {Platform.OS === "web" ? (
          (<LedgerWebFrame html={html} />) as any
        ) : (
          <WebView
            originWhitelist={["*"]}
            source={{ html }}
            style={{ flex: 1, backgroundColor: "#FFFFFF" }}
          />
        )}
        <View
          style={[
            styles.pdfPreviewFooter,
            { paddingBottom: Math.max(insets.bottom, spacing.md) },
          ]}
        >
          {actionLabel && onAction ? (
            <Pressable
              testID={actionTestID || "pdf-preview-action"}
              onPress={onAction}
              style={({ pressed }) => [
                styles.pdfActionBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="cash-outline" size={16} color={colors.brand} />
              <Text style={styles.pdfActionBtnText}>{actionLabel}</Text>
            </Pressable>
          ) : null}
          <Pressable
            testID="ledger-pdf-share-btn"
            onPress={handleShare}
            disabled={sharing}
            style={({ pressed }) => [
              styles.pdfShareBtn,
              { flex: 1 },
              (pressed || sharing) && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
            <Text style={styles.pdfShareBtnText}>
              {sharing ? "Preparing…" : "Share to Customer"}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/** Web-only fallback: renders the ledger HTML inside a scaled <iframe>
 *  so a phone-sized preview keeps the same page layout as the native
 *  WebView. Mirrors the pattern used on the Create Bill screen. */
function LedgerWebFrame({ html }: { html: string }) {
  const [scale, setScale] = useState(1);
  const containerRef = (node: any) => {
    if (!node) return;
    const applyScale = () => {
      const w = node.clientWidth || 390;
      setScale(Math.min(1, w / 720));
    };
    applyScale();
    const RO: any = (globalThis as any).ResizeObserver;
    if (RO) {
      const ro = new RO(applyScale);
      ro.observe(node);
    }
  };
  return (
    // @ts-ignore -- web div
    <div
      ref={containerRef}
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        overflow: "auto",
        background: "#ffffff",
      }}
    >
      {/* @ts-ignore -- native <iframe> on web */}
      <iframe
        srcDoc={html}
        title="Statement Preview"
        style={{
          border: "none",
          width: 720,
          height: 900,
          background: "#ffffff",
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      />
    </div>
  );
}

function Metric({
  icon,
  label,
  suffix,
  value,
  testID,
  tint,
}: {
  icon: React.ComponentProps<typeof Ionicons>["name"];
  label: string;
  suffix?: string;
  value: string;
  testID?: string;
  tint?: string;
}) {
  const iconBg = tint
    ? `${tint}22` // 13% alpha via hex — works for hex tints
    : colors.surfaceSecondary;
  return (
    <View style={styles.metricCard}>
      <View style={[styles.metricIconWrap, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={16} color={tint || colors.brand} />
      </View>
      <Text style={styles.metricLabel} numberOfLines={2}>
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
    </View>
  );
}

function TH({
  label,
  w,
  align = "center",
}: {
  label: string;
  w: number;
  align?: "left" | "right" | "center";
}) {
  return (
    <View style={[styles.th, { width: w }]}>
      <Text style={[styles.thText, { textAlign: align }]}>{label}</Text>
    </View>
  );
}

function TD({
  text,
  w,
  align = "center",
  mono,
  color,
  weight,
}: {
  text: string;
  w: number;
  align?: "left" | "right" | "center";
  mono?: boolean;
  color?: string;
  weight?: "400" | "500" | "600" | "700" | "800";
}) {
  return (
    <View style={[styles.td, { width: w }]}>
      <Text
        numberOfLines={1}
        style={[
          styles.tdText,
          {
            textAlign: align,
            fontFamily: mono ? monoFont : undefined,
            color: color || colors.onSurface,
            fontWeight: weight || "500",
          },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    backgroundColor: colors.surface,
    margin: spacing.lg,
    borderRadius: radius.md,
    borderColor: colors.border,
    borderWidth: 1,
    padding: spacing.lg,
  },
  summaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  custAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  custAvatarText: { color: "#fff", fontWeight: "800", fontSize: 18 },
  addressRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    marginBottom: spacing.md,
  },
  addressLine: {
    color: colors.onSurfaceSecondary,
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  netHeroCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
    marginBottom: spacing.md,
  },
  openingBanner: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  openingLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  openingValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
  },
  summarySub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  metricsRow: {
    flexDirection: "row",
    alignItems: "stretch",
    borderRadius: radius.md,
    gap: 8,
  },
  vDiv: {
    width: 1,
    height: 46,
    backgroundColor: colors.divider,
    marginHorizontal: spacing.sm,
  },
  metricCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    minHeight: 84,
  },
  metricIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  metricLabel: {
    fontSize: 9.5,
    fontWeight: "800",
    color: colors.muted,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 6,
    lineHeight: 12,
  },
  metricValue: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  netValue: {
    fontFamily: monoFont,
    fontSize: 26,
    fontWeight: "700",
    textAlign: "center",
    marginTop: 4,
  },
  netHint: {
    fontSize: 11,
    color: colors.muted,
    textAlign: "center",
    marginTop: 2,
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
    fontSize: 15,
    fontWeight: "800",
    color: colors.onSurface,
    letterSpacing: 0.2,
    paddingHorizontal: spacing.sm,
  },
  pdfPreviewFooter: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    flexDirection: "row",
    gap: spacing.sm,
  },
  pdfActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.brand,
    backgroundColor: colors.surface,
  },
  pdfActionBtnText: {
    color: colors.brand,
    fontSize: 12.5,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  pdfShareBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#25D366",
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  pdfShareBtnText: {
    color: "#FFFFFF",
    fontSize: 12.5,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  tableWrap: {
    marginHorizontal: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  tHeader: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderBottomColor: colors.border,
    borderBottomWidth: 1,
  },
  th: {
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRightColor: colors.border,
    borderRightWidth: 1,
  },
  thText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  tRow: {
    flexDirection: "row",
    borderBottomColor: colors.divider,
    borderBottomWidth: 1,
  },
  openingRow: {
    flexDirection: "row",
    borderBottomColor: colors.divider,
    borderBottomWidth: 1,
    backgroundColor: colors.brandTertiary,
  },
  td: {
    paddingVertical: 10,
    paddingHorizontal: spacing.sm,
    borderRightColor: colors.divider,
    borderRightWidth: 1,
  },
  tdText: { fontSize: 13 },
  viewBillPill: {
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  viewBillPillText: {
    color: colors.brand,
    fontWeight: "800",
    fontSize: 11,
    letterSpacing: 0.4,
  },
  dashCell: { color: colors.muted, fontSize: 13, fontWeight: "600" },
  // Compact GST ledger rows (Option A) — full-width, no horizontal scroll.
  gRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderBottomColor: colors.divider,
    borderBottomWidth: 1,
  },
  gRowLeft: { flex: 1, minWidth: 0 },
  gRowTitle: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  gRowMeta: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 2,
  },
  gRowRight: { alignItems: "flex-end" },
  gRowAmt: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
  },
  gStatusPill: {
    marginTop: 4,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  gStatusPillText: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  emptyBox: {
    padding: spacing.xl,
    minWidth: 300,
  },
  emptyText: { color: colors.muted, textAlign: "center" },
  tapHint: {
    padding: spacing.sm,
    textAlign: "center",
    fontSize: 11,
    color: colors.muted,
    borderTopColor: colors.divider,
    borderTopWidth: 1,
  },
  footer: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
    padding: spacing.md,
    flexDirection: "row",
  },
  footerBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 4,
  },
  footerBtnText: { color: "#fff", fontWeight: "800", fontSize: 12.5 },
  menuBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  menuBtnText: {
    color: "#fff",
    fontSize: 22,
    fontWeight: "800",
    marginTop: -8,
  },
  waBtn: {
    backgroundColor: "#25D366",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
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
    fontSize: 11,
    fontWeight: "900",
    textDecorationLine: "underline",
    marginLeft: 4,
  },
  filterRow: {
    marginBottom: spacing.sm,
  },
  filterChipsRow: {
    gap: 8,
    paddingRight: 4,
  },
  filterChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    backgroundColor: colors.brandTertiary,
  },
  filterChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  filterChipText: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  filterChipTextActive: {
    color: "#FFFFFF",
  },
  filterActiveBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    paddingHorizontal: 10,
    paddingVertical: 6,
    marginBottom: spacing.md,
  },
  filterActiveText: {
    flex: 1,
    color: colors.brand,
    fontSize: 12,
    fontWeight: "700",
    fontFamily: monoFont,
  },
  filterActiveClear: {
    color: colors.brand,
    fontSize: 11,
    fontWeight: "900",
    textDecorationLine: "underline",
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.lg,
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
  invListHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  invListEmpty: {
    fontSize: 13,
    color: colors.muted,
    textAlign: "center",
    paddingVertical: spacing.lg,
  },
  invListRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  invListNo: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.info,
    fontFamily: monoFont,
    letterSpacing: 0.3,
  },
  invListMeta: {
    fontSize: 11.5,
    color: colors.onSurfaceSecondary,
    fontWeight: "600",
    marginTop: 1,
  },
  invListStatus: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  invListStatusText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  invListViewBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  invListViewText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.brand,
  },
  modalSub: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginBottom: spacing.xs + 2,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    minHeight: 46,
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
