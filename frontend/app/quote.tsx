import { footerBar, footerPadBottom } from "../src/footerBar";
import { fullAddress, primaryShipTo, stateLabelFromGstin } from "../src/address";
import { isGstCustomer } from "../src/CustomerDetailsCard";
import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { consumeLastAdded } from "../src/pickerHints";
import { appAlert } from "../src/ActionPopup";
import { bizFixRoute, missingBizFields, ownerBrandName } from "../src/bizDetails";
import { ReorderItem, useReorder } from "../src/ReorderItem";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { formatCurrency, formatInvNo, getQuote, getMyAdminScope, gstLockedMessage, cacheGstLock, listCustomers, listMaterials, listQuotes, listTripsForCustomer, reservedTripIdSet, releaseTripsFromInvoice, saveQuote } from "../src/store";
import { PickDateField, fmtDayMonYear } from "../src/PickDateField";
import { DateField } from "../src/DateField";
import type { Customer, Material, QuoteRecord, QuoteStatus, Trip } from "../src/types";
import { InvoiceAttachmentsSheet, invoiceLoadPhotos } from "../src/InvoiceAttachmentsSheet";
import { hasRoleAtLeast, useAuth } from "../src/auth";
import { ScreenHeader } from "../src/ScreenHeader";
import { InvoicePdfSettingsSheet } from "../src/InvoicePdfSettingsSheet";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { GST_STATES, gstStateLabel, isInterState } from "../src/gstStates";
import { ewbLimit, ewbStatus } from "../src/ewayBill";

import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import { markNewTrip } from "../src/newTripFlash";
import {
  apiGetBusinessSettings,
  apiNextInvoiceNumber,
  apiNextQuoteNumber,
  apiPeekDocNumbers,
  apiEnsureDocCounter,
} from "../src/api";
import type { QuoteItem } from "../src/pdf";
import { buildQuoteHTML, buildQuoteSummary, docFileName, sharePodPhotos, shareToWhatsApp } from "../src/pdf";
import { QuotePreviewModal } from "../src/QuotePreviewModal";
import { InvoiceItemSheet, type ItemDraft } from "../src/InvoiceItemSheet";
import { CustomerPickerSheet } from "../src/CustomerPickerSheet";
import { useSyncedLoader } from "../src/sync";

const POS_OPTIONS = GST_STATES.map((s) => ({ id: gstStateLabel(s), label: gstStateLabel(s) }));

type LineDraft = ItemDraft;

const DEFAULT_HSN = "25051011"; // Sand HSN — matches the reference

function newLine(): LineDraft {
  return {
    name: "",
    custom: false,
    description: "",
    hsn: DEFAULT_HSN,
    qty: "1",
    rate: "",
    gstPct: "5",
  };
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
/** "YYYY-MM-DD" ⇄ local Date (PickDateField). */
const isoToDate = (iso: string): Date | null => {
  const m = (iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
const dateToIso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function QuoteScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ editId?: string; copyId?: string; type?: string; customerId?: string; bos?: string }>();
  const startAsInvoice = params.type === "invoice";
  const toast = useToast();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [customerId, setCustomerId] = useState<string | null>(null);
  // Count of the selected customer's trips not yet on any GST invoice.
  const [unbilledTrips, setUnbilledTrips] = useState(0);
  const [unbilledAmt, setUnbilledAmt] = useState(0);
  const [custTrips, setCustTrips] = useState<Trip[]>([]);
  const [attachments, setAttachments] = useState<string[]>([]);
  const [editPending, setEditPending] = useState<string[]>([]);
  const [editLinked, setEditLinked] = useState<string[]>([]);
  const [attOpen, setAttOpen] = useState(false);
  const { user: me } = useAuth();
  useEffect(() => {
    let live = true;
    if (!customerId) {
      setUnbilledTrips(0);
      setCustTrips([]);
      return;
    }
    listTripsForCustomer(customerId)
      .then(async (ts) => {
        if (live) setCustTrips(ts);
        // Trips held by a draft convert invoice aren't "unbilled" either.
        const reserved = await reservedTripIdSet();
        const open = ts.filter((t) => !t.invoicedInInvoiceId && !reserved.has(t.id) && t.status !== "draft" && t.status !== "cancelled");
        if (live) {
          setUnbilledTrips(open.length);
          setUnbilledAmt(open.reduce((sum, t) => sum + (Number(t.amount) || 0), 0));
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [customerId]);
  // Document number — pre-filled with the NEXT number (peeked from the
  // server without incrementing; the counter only moves at save time).
  // The user can tap and type a custom number — numberTouchedRef marks
  // that manual override so the prefill / auto logic never overwrites it.
  const [docNumber, setDocNumber] = useState("");
  const numberTouchedRef = useRef(false);
  const [billToName, setBillToName] = useState("");
  const [billToGstin, setBillToGstin] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("Telangana (36)");
  const [showPos, setShowPos] = useState(false);
  // Invoice header: customer PO (optional), invoice date, due date.
  const [poNumber, setPoNumber] = useState("");
  const [invDate, setInvDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState(todayIso());
  // Once the user picks a due date by hand we stop auto-suggesting it.
  const dueTouchedRef = useRef(false);
  // Quote Expiry Date — follows Quote Date + 15 days until hand-picked.
  const [expiryDate, setExpiryDate] = useState(addDaysIso(todayIso(), 15));
  const expiryTouchedRef = useRef(false);
  useEffect(() => {
    if (!expiryTouchedRef.current) setExpiryDate(addDaysIso(invDate, 15));
  }, [invDate]);
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([]);
  // Add / Edit Item bottom sheet (idx null = new item).
  const [itemSheet, setItemSheet] = useState<{ idx: number | null; draft: LineDraft; check?: boolean } | null>(null);
  // "+ More details" (PO No, Due / Expiry Date) — opens itself when a PO is set.
  const [moreOpen, setMoreOpen] = useState(false);
  const [gstOpen, setGstOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  // A saved/restored note keeps the Notes field open even if cleared.
  useEffect(() => {
    if (notes) setNotesOpen(true);
  }, [notes]);
  const [showCust, setShowCust] = useState(false);
  // If editing, keep the existing record id + number so we can persist updates
  const [editingId, setEditingId] = useState<string | null>(null);
  const [existingNumber, setExistingNumber] = useState<string | null>(null);
  const [existingDocType, setExistingDocType] = useState<
    "quote" | "invoice" | null
  >(null);
  const [existingDate, setExistingDate] = useState<string | null>(null);
  const [existingStatus, setExistingStatus] = useState<QuoteStatus | null>(null);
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
    gstRegistered: true,
  });
  // Saved record's own flag wins when editing (null = new document).
  // "+ New → Bill of Supply" opens with BOS already on.
  const [bosRecord, setBosRecord] = useState<boolean | null>(
    params.type === "invoice" && params.bos === "1" ? true : null,
  );
  // Non-GST-registered business → invoices become a Bill of Supply
  // (own BOS-### series, no GST on lines/PDF, any customer allowed).
  const isBos =
    (startAsInvoice || existingDocType === "invoice") &&
    (bosRecord ?? !biz.gstRegistered);
  const isInvoiceDoc = startAsInvoice || existingDocType === "invoice";
  // No GST on the lines/totals: Bill of Supply, or a quote for a
  // customer without a GSTIN (normal non-GST quotation).
  const noGst = isBos || (!isInvoiceDoc && !!customerId && !billToGstin.trim());
  // View PDF preview of the current form (no save needed).
  const [previewDoc, setPreviewDoc] = useState<{ html: string; summary: string; number: string } | null>(null);
  // Quotes accept any customer; a NEW invoice too (GST customer → Tax
  // Invoice, non-GST customer → Bill of Supply, picked automatically).
  const newInvoice = startAsInvoice && !params.editId;
  const allCust = isBos || !isInvoiceDoc || (newInvoice && biz.gstRegistered);
  const routeInvoiceType = useCallback(
    (c: Customer) => {
      if (!newInvoice || !biz.gstRegistered) return;
      if (!(c.gstin || "").trim()) setBosRecord(true);
      else if (params.bos !== "1") setBosRecord(null);
    },
    [newInvoice, biz.gstRegistered, params.bos],
  );
  // Saved sale rate for a material: this customer's own rate first, then the
  // material's default. Fills a line's Rate only when it is still empty.
  // Refs so the focus-effect callback (stable deps) reads current values.
  const rateCtxRef = useRef({ customers, customerId });
  rateCtxRef.current = { customers, customerId };
  const savedRateFor = (m: Material): string => {
    const { customers: cs, customerId: cid } = rateCtxRef.current;
    const c = cs.find((x) => x.id === cid);
    const r = c?.materialRates?.[m.id] ?? m.saleRate;
    return r != null && r > 0 ? String(r) : "";
  };
  const creditDays = Math.max(0, Number(customers.find((c) => c.id === customerId)?.creditDays) || 0);
  // Suggest Due Date = Invoice Date + customer's credit days (editable).
  useEffect(() => {
    if (!dueTouchedRef.current) setDueDate(addDaysIso(invDate, creditDays));
    else setDueDate((d) => (d < invDate ? invDate : d));
  }, [invDate, creditDays]);
  useEffect(() => {
    setExpiryDate((d) => (d && d < invDate ? invDate : d));
  }, [invDate]);
  // Once a PO exists (typed, loaded or restored), keep More details open
  // so clearing the PO field never hides the row mid-edit.
  useEffect(() => {
    if (poNumber.trim()) setMoreOpen(true);
  }, [poNumber]);
  // Preserve the in-progress quote/invoice across App Lock / process
  // death (client request, Oct 2026). Create mode only — edit/copy paths
  // reload from the saved document.
  const quoteDraftEnabled = !params.editId && !params.copyId && !params.customerId;
  const quoteDraft = useFormDraft(
    `quote:${params.type || "quote"}`,
    { customerId, billToName, billToGstin, placeOfSupply, notes, lines, poNumber, invDate, dueDate, dueTouched: dueTouchedRef.current, expiryDate, expiryTouched: expiryTouchedRef.current },
    (d) => {
      if (d.customerId !== undefined) setCustomerId(d.customerId as any);
      if (d.billToName !== undefined) setBillToName(String(d.billToName));
      if (d.billToGstin !== undefined) setBillToGstin(String(d.billToGstin));
      if (d.poNumber !== undefined) setPoNumber(String(d.poNumber));
      if (d.invDate) setInvDate(String(d.invDate));
      if (d.dueDate) {
        // Restore a hand-picked due date as fixed; a suggested one keeps
        // following the invoice date / customer.
        dueTouchedRef.current = !!d.dueTouched;
        setDueDate(String(d.dueDate));
      }
      if (d.expiryDate) {
        expiryTouchedRef.current = !!d.expiryTouched;
        setExpiryDate(String(d.expiryDate));
      }
      if (d.placeOfSupply !== undefined)
        setPlaceOfSupply(String(d.placeOfSupply));
      if (d.notes !== undefined) setNotes(String(d.notes));
      if (
        d.lines !== undefined &&
        Array.isArray(d.lines) &&
        (d.lines as LineDraft[]).length > 0
      )
        setLines(d.lines as LineDraft[]);
    },
    // Once saved (editingId set) the form IS a saved document — stop
    // drafting so exiting never resurrects it into the next new form.
    { enabled: quoteDraftEnabled && !editingId },
  );
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving...");
  const [bizMissing, setBizMissing] = useState<string[]>([]);
  const [pdfSettingsOpen, setPdfSettingsOpen] = useState(false);
  // Right after login the local customer list may still be downloading —
  // refresh customers / materials when the background sync lands.
  useSyncedLoader(
    useCallback(async () => {
      const [cs, ms] = await Promise.all([listCustomers(), listMaterials()]);
      setCustomers(cs);
      setMaterials(ms);
    }, []),
  );

  const load = useCallback(async () => {
    const [cs, ms] = await Promise.all([listCustomers(), listMaterials()]);
    setCustomers(cs);
    setMaterials(ms);
    try {
      const scope = await getMyAdminScope();
      const s = await apiGetBusinessSettings(scope);
      cacheGstLock((s as any).gstLockedUntil);
      const missing = missingBizFields(s);
      setBizMissing(missing);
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
        gstRegistered: s.gstRegistered !== false,
      }));
      AsyncStorage.setItem("gsm:gstRegistered", s.gstRegistered === false ? "0" : "1").catch(() => {});
      return missing;
    } catch {
      /* offline — use the last known GST setting so a non-GST business
         never silently issues a Tax Invoice */
      const v = await AsyncStorage.getItem("gsm:gstRegistered").catch(() => null);
      if (v === "0") setBiz((b) => ({ ...b, gstRegistered: false }));
      return null;
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Coming back from Business Settings / Profile → pick up the new details
  // (banner reminder + invoice header) without reopening the screen.
  const focusedOnceRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (focusedOnceRef.current) load();
      focusedOnceRef.current = true;
    }, [load]),
  );

  // Opened from a Customer page → pre-fill Bill To, GSTIN and the Place of
  // Supply from the GSTIN's state code (drives IGST vs CGST+SGST).
  const prefilledRef = useRef(false);
  useEffect(() => {
    if (prefilledRef.current || !params.customerId || params.editId || params.copyId) return;
    const c = customers.find((x) => x.id === params.customerId);
    if (!c) return;
    prefilledRef.current = true;
    setCustomerId(c.id);
    setBillToName(c.name);
    setBillToGstin(c.gstin || "");
    // Customer without a GSTIN → this invoice must be a Bill of Supply.
    if (params.type === "invoice" && !(c.gstin || "").trim()) setBosRecord(true);
    // Place of Supply: GSTIN state, else the customer's billing State.
    const pos = stateLabelFromGstin(c.gstin) || c.state || "";
    if (pos) setPlaceOfSupply(pos);
  }, [customers, params.customerId, params.editId, params.copyId, params.type]);

  // Back from Bill To → Add New: refresh customers and auto-pick the new
  // one (only if it has a GSTIN — GST invoices need one).
  useFocusEffect(
    useCallback(() => {
      const newId = consumeLastAdded("customer");
      if (!newId) return;
      listCustomers().then((cs) => {
        setCustomers(cs);
        const c = cs.find((x) => x.id === newId);
        if (c && (isBos || allCust || (c.gstin || "").trim())) {
          setCustomerId(c.id);
          setBillToName(c.name);
          setBillToGstin(c.gstin || "");
          routeInvoiceType(c);
        } else if (c) {
          toast.show(
            `${c.name} has no GSTIN, so it can't be billed on a GST invoice. Edit the customer to add one.`,
            "error",
          );
        }
      });
    }, [toast, isBos, allCust, routeInvoiceType]),
  );

  // Item sheet → "+ Add New Material": remember the sheet draft, then on
  // return refresh materials and reopen the sheet with the new material.
  const addMatLineRef = useRef<{ idx: number | null; draft: LineDraft } | null>(null);
  const materialPatch = (m: Material, cur: LineDraft): Partial<LineDraft> => ({
    name: m.name,
    custom: false,
    description: m.description || "",
    // Per-material HSN; falls back to the sand default.
    hsn: (m.hsn || "").trim() || DEFAULT_HSN,
    ...(cur.rate.trim() ? {} : { rate: savedRateFor(m) }),
  });
  useFocusEffect(
    useCallback(() => {
      const pending = addMatLineRef.current;
      addMatLineRef.current = null;
      const newId = consumeLastAdded("material");
      if (!pending) return;
      listMaterials().then((ms) => {
        setMaterials(ms);
        const m = newId ? ms.find((x) => x.id === newId) : undefined;
        setItemSheet({ idx: pending.idx, draft: m ? { ...pending.draft, ...materialPatch(m, pending.draft) } : pending.draft });
      });
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // Pre-fill the document number with the NEXT number for a brand-new
  // doc (peeked — never increments the counter; the authoritative
  // number is still assigned atomically at save time).
  useEffect(() => {
    if (params.editId || params.copyId) return;
    (async () => {
      try {
        const scope = await getMyAdminScope();
        const r = await apiPeekDocNumbers(scope);
        const isInv = params.type === "invoice";
        const bos = isInv && (bosRecord ?? !biz.gstRegistered);
        const next = (bos ? r.bosCounter || 0 : isInv ? r.invoiceCounter : r.quoteCounter) + 1;
        const label = `${bos ? "BOS" : isInv ? "INV" : "QT"}-${String(next).padStart(3, "0")}`;
        setDocNumber((prev) =>
          numberTouchedRef.current ? prev : label,
        );
      } catch {
        /* offline — derive the next number from the locally cached docs
           so the field is never blank (client request, Oct 2026: the
           "Auto-generated on save" placeholder must not be what the
           user sees). */
        try {
          const isInv = params.type === "invoice";
          const prefix = isInv ? ((bosRecord ?? !biz.gstRegistered) ? "BOS" : "INV") : "QT";
          const qs = await listQuotes({ includeVoid: true, includeDraft: true });
          const re = new RegExp(`^${prefix}-?0*(\\d+)$`, "i");
          const max = qs.reduce((m, q) => {
            const mt = (q.number || "").match(re);
            return mt ? Math.max(m, parseInt(mt[1], 10)) : m;
          }, 0);
          const label = `${prefix}-${String(max + 1).padStart(3, "0")}`;
          setDocNumber((prev) =>
            numberTouchedRef.current ? prev : label,
          );
        } catch {
          /* leave blank — assigned on save */
        }
      }
    })();
  }, [params.editId, params.copyId, params.type, biz.gstRegistered, bosRecord]);

  // Load an existing quote for edit or copy
  useEffect(() => {
    const id = params.editId || params.copyId;
    if (!id) return;
    (async () => {
      const q = await getQuote(id);
      if (!q) return;
      const isEdit = !!params.editId;
      if (isEdit && q.voided) {
        // A VOID invoice is a frozen record — never editable.
        toast.show("This invoice is VOID and can't be edited", "error");
        if (router.canGoBack()) router.back();
        else router.replace("/invoices" as any);
        return;
      }
      if (isEdit) {
        setEditingId(q.id);
        setExistingNumber(q.number);
        setExistingDocType(q.documentType);
        setExistingDate(q.date);
        setExistingStatus((q.status as QuoteStatus) || null);
        if (q.documentType === "invoice") setBosRecord(!!q.billOfSupply);
        setAttachments(q.attachments || []);
        setEditPending(q.pendingTripIds || []);
        // Trips already billed on this (sent) invoice — so removing a line
        // on edit can release that trip. Only for invoices whose lines carry
        // trip ids (legacy lines can't be matched safely).
        if (q.documentType === "invoice" && (q.items || []).some((it: any) => String(it.id || "").endsWith("-item"))) {
          const ts = await listTripsForCustomer(q.customerId || "").catch(() => []);
          setEditLinked(ts.filter((t) => t.invoicedInInvoiceId === q.id).map((t) => t.id));
        }
      }
      setCustomerId(q.customerId || null);
      setDocNumber(q.number || "");
      setBillToName(q.billToName || "");
      setBillToGstin(q.billToGstin || "");
      setPlaceOfSupply(q.placeOfSupply || "Telangana (36)");
      setPoNumber(q.poNumber || "");
      if (q.date) setInvDate(q.date.slice(0, 10));
      if (q.dueDate) {
        setDueDate(q.dueDate);
        dueTouchedRef.current = true;
      }
      if (q.expiryDate) {
        setExpiryDate(q.expiryDate);
        expiryTouchedRef.current = true;
      }
      setNotes(q.notes || "");
      setLines(
        (q.items || []).map((it) => ({
          name: it.name || "",
          custom: false,
          description: it.description || "",
          hsn: it.hsn || "",
          qty: String(it.qty ?? ""),
          rate: String(it.rate ?? ""),
          gstPct: String((it.cgstPct ?? 2.5) + (it.sgstPct ?? 2.5) + (it.igstPct || 0)),
          // Copies start fresh — only an edited record keeps trip links.
          tripId: isEdit && typeof (it as any).id === "string" && (it as any).id.endsWith("-item")
            ? (it as any).id.slice(0, -5)
            : undefined,
        })),
      );
    })();
  }, [params.editId, params.copyId]);

  // Place of Supply outside the business's state → IGST (full rate).
  const interState = !noGst && isInterState(biz.gstin, placeOfSupply);
  const totals = useMemo(() => {
    let sub = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    for (const l of lines) {
      const amt = (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0);
      const rate = noGst ? 0 : parseFloat(l.gstPct) || 0;
      sub += amt;
      if (interState) igst += (amt * rate) / 100;
      else {
        cgst += (amt * rate) / 200;
        sgst += (amt * rate) / 200;
      }
    }
    return { sub, cgst, sgst, igst, total: sub + cgst + sgst + igst };
  }, [lines, noGst, interState]);


  const removeLine = (idx: number) => {
    setLines((prev) => prev.filter((_, i) => i !== idx));
  };

  const addLine = () => setItemSheet({ idx: null, draft: newLine() });
  const saveItem = (d: LineDraft, addNew: boolean) => {
    const idx = itemSheet?.idx ?? null;
    setLines((prev) => (idx === null ? [...prev, d] : prev.map((l, i) => (i === idx ? d : l))));
    if (addNew) {
      // Fresh form for the next item (sheet stays open).
      setItemSheet({ idx: null, draft: { ...newLine(), gstPct: d.gstPct } });
      toast.show(`Item added · ${d.name}`, "success");
    } else setItemSheet(null);
  };

  // Drag-to-reorder state; other rows slide live while one is dragged.
  const lineDrag = useReorder(lines);
  // Mixed GST rates → totals show plain CGST/SGST (order-independent label).
  const mixedGst = lines.some(
    (l) => (parseFloat(l.gstPct) || 0) !== (parseFloat(lines[0]?.gstPct) || 0),
  );
  const moveLine = (from: number, to: number) => {
    if (to < 0 || to >= lines.length || from === to) return;
    setLines((prev) => {
      const a = [...prev];
      const [x] = a.splice(from, 1);
      a.splice(to, 0, x);
      return a;
    });
  };

  const validate = (): string | null => {
    if (!billToName.trim()) {
      return "Please add a Bill To (customer)";
    }
    if (lines.length === 0) return "Add at least one line item";
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const err = !l.name.trim()
        ? "name is required"
        : (parseFloat(l.qty) || 0) <= 0
          ? "quantity must be > 0"
          : (parseFloat(l.rate) || 0) <= 0
            ? "rate must be > 0"
            : !noGst && !l.hsn.trim()
              ? "HSN is required on a GST invoice"
              : null;
      if (err) {
        setItemSheet({ idx: i, draft: l, check: true }); // open + mark the field to fix
        return `Item #${i + 1}: ${err}`;
      }
    }
    return null;
  };

  const buildPayload = async (
    docType: "quote" | "invoice" = "quote",
    statusOverride?: QuoteStatus,
    /** Build the PDF only — no number allocation, no save. */
    previewOnly = false,
  ): Promise<
    | { number: string; html: string; summary: string; record: QuoteRecord }
    | null
  > => {
    const err = validate();
    if (err) {
      toast.show(err, "error");
      return null;
    }
    // Converting a quote also follows the business GST setting.
    const bosDoc = docType === "invoice" && (bosRecord ?? !biz.gstRegistered);
    // Quote for a non-GST customer → normal quotation without GST.
    const noTaxQuote = docType === "quote" && !billToGstin.trim();
    const igstDoc = !bosDoc && !noTaxQuote && isInterState(biz.gstin, placeOfSupply);
    const items: QuoteItem[] = lines.map((l) => {
      const gst = bosDoc || noTaxQuote ? 0 : parseFloat(l.gstPct) || 0;
      return {
        ...(l.tripId ? { id: `${l.tripId}-item` } : {}),
        name: l.name.trim(),
        description: l.description.trim() || undefined,
        // GST lines are validated to carry an HSN; BOS / non-GST may be blank.
        hsn: l.hsn.trim(),
        qty: parseFloat(l.qty),
        rate: parseFloat(l.rate),
        cgstPct: igstDoc ? 0 : gst / 2,
        sgstPct: igstDoc ? 0 : gst / 2,
        ...(igstDoc ? { igstPct: gst } : {}),
      };
    });

    const typedNumber = docNumber.trim();
    let number: string;
    let date: string;
    const isReissuingSameDoc =
      editingId && existingDocType === docType && existingNumber;
    if (previewOnly) {
      number = typedNumber || existingNumber || "QT";
      date = existingDate || todayIso();
    } else if (isReissuingSameDoc) {
      // Keep same number when re-saving an existing quote/invoice as the same doc type
      number = typedNumber || existingNumber!;
      date = existingDate || todayIso();
    } else if (numberTouchedRef.current && typedNumber) {
      // Manual override — the user typed their own document number.
      // Duplicate guard (client rule, Oct 2026): never reuse an existing
      // invoice/quote number — checked against the local cache (offline-
      // first) before saving.
      const clash = (await listQuotes({ includeVoid: true, includeDraft: true })).find(
        (q) =>
          q.id !== params.editId &&
          (q.number || "").trim().toUpperCase() === typedNumber.toUpperCase(),
      );
      if (clash) {
        toast.show(
          `${typedNumber} already exists — use another number`,
          "error",
        );
        return null;
      }
      // If the typed number follows the counter pattern (INV-057), push
      // the server counter past it (fire-and-forget) so the NEXT auto
      // number can never collide with this manual one.
      const mNum = typedNumber.match(/^(INV|QT|BOS)-?0*(\d+)$/i);
      if (mNum) {
        const kindOf = mNum[1].toUpperCase() === "BOS" ? "bos" : docType === "invoice" ? "invoice" : "quote";
        getMyAdminScope()
          .then((scope2) =>
            apiEnsureDocCounter(
              kindOf,
              parseInt(mNum[2], 10),
              scope2 ?? undefined,
            ),
          )
          .catch(() => {});
      }
      number = typedNumber;
      date = todayIso();
    } else {
      // New number required (fresh doc OR converting quote → invoice)
      try {
        const scope = await getMyAdminScope();
        if (bosDoc) {
          const r = await apiNextInvoiceNumber(scope, "bos");
          number = `BOS-${String(r.invoiceCounter || 1).padStart(3, "0")}`;
        } else if (docType === "invoice") {
          const r = await apiNextInvoiceNumber(scope);
          number = `INV-${String(r.invoiceCounter || 1).padStart(3, "0")}`;
        } else {
          const r = await apiNextQuoteNumber(scope);
          number = `QT-${String(r.quoteCounter || 1).padStart(3, "0")}`;
        }
      } catch {
        const prefix = bosDoc ? "BOS" : docType === "invoice" ? "INV" : "QT";
        number = `${prefix}-${String(Date.now()).slice(-6)}`;
      }
      date = todayIso();
    }

    // Sums
    let subTotal = 0;
    let cgstAmount = 0;
    let sgstAmount = 0;
    let igstAmount = 0;
    for (const it of items) {
      const amt = it.qty * it.rate;
      subTotal += amt;
      cgstAmount += (amt * it.cgstPct) / 100;
      sgstAmount += (amt * it.sgstPct) / 100;
      igstAmount += (amt * (it.igstPct || 0)) / 100;
    }
    const total = +(subTotal + cgstAmount + sgstAmount + igstAmount).toFixed(2);
    // PDF Bill To prints the GST Legal Name; the app keeps the Display Name.
    const legalName = (customers.find((c) => c.id === customerId)?.ledgerName || "").trim();
    // Invoices always carry the Invoice Date picked on the form; quotes
    // their Quote Date.
    if (invDate) date = invDate;
    const quoteExpiry = expiryDate < date ? date : expiryDate;
    // GST filing lock: a filed month's invoices can't be created / edited.
    if (docType === "invoice" && !previewOnly) {
      const orig = editingId ? (await getQuote(editingId))?.date : undefined;
      const lockMsg = await gstLockedMessage(date, orig);
      if (lockMsg) {
        toast.show(lockMsg, "error");
        return null;
      }
    }

    // Persist to store
    const record = previewOnly ? (null as unknown as QuoteRecord) : await saveQuote({
      id: isReissuingSameDoc ? editingId! : undefined,
      number,
      documentType: docType,
      billOfSupply: bosDoc,
      ...(docType === "invoice"
        ? { poNumber: poNumber.trim(), dueDate: dueDate < date ? date : dueDate }
        : { expiryDate: quoteExpiry }),
      // Explicit choice (Save Draft / Mark as Sent) wins; re-saving keeps the
      // record's status; generating & sharing a new doc = sent.
      status: statusOverride ?? (isReissuingSameDoc && existingStatus ? existingStatus : "sent"),
      date,
      customerId,
      billToName: billToName.trim(),
      billToLegalName: legalName,
      billToGstin: billToGstin.trim() || "",
      billToAddress: (
        fullAddress(customers.find((c) => c.id === customerId))
      ).trim(),
      shipToAddress: primaryShipTo(customers.find((c) => c.id === customerId)),
      placeOfSupply,
      // A trip whose line was removed is released (back to a normal trip
      // card) — only trips that still have a line stay reserved/billed.
      ...(editPending.length
        ? { pendingTripIds: editPending.filter((tid) => lines.some((l) => l.tripId === tid)) }
        : {}),
      items: items.map((it) => ({
        ...((it as any).id ? { id: (it as any).id } : {}),
        name: it.name,
        description: it.description,
        hsn: it.hsn,
        qty: it.qty,
        rate: it.rate,
        cgstPct: it.cgstPct,
        sgstPct: it.sgstPct,
        ...(it.igstPct ? { igstPct: it.igstPct } : {}),
      })),
      subTotal: +subTotal.toFixed(2),
      cgstAmount: +cgstAmount.toFixed(2),
      sgstAmount: +sgstAmount.toFixed(2),
      igstAmount: +igstAmount.toFixed(2),
      total,
      notes: notes.trim() || undefined,
      ...(docType === "invoice" ? { attachments } : {}),
    });

    // Sent invoice edited: a trip whose line was removed goes back to
    // being a normal trip card (otherwise its amount vanishes).
    if (!previewOnly && editLinked.length) {
      const keep = new Set(lines.map((l) => l.tripId).filter(Boolean) as string[]);
      const removed = editLinked.filter((tid) => !keep.has(tid));
      if (removed.length) {
        await releaseTripsFromInvoice(removed);
        setEditLinked(editLinked.filter((tid) => keep.has(tid)));
      }
    }
    // Sync in-memory edit state with newly saved record
    if (!previewOnly && !isReissuingSameDoc) {
      setEditingId(record.id);
      setExistingNumber(number);
      setExistingDocType(docType);
      setExistingDate(date);
      if (docType === "invoice") setBosRecord(bosDoc);
      // Keep the number field in sync so a later "Save & Update" can't
      // overwrite the new number with the old (e.g. QT-) one.
      setDocNumber(number);
      numberTouchedRef.current = false;
    }

    const input = {
      documentType: docType,
      billOfSupply: bosDoc,
      noTax: noTaxQuote,
      quoteNumber: number,
      quoteDate: date,
      ...(docType === "invoice"
        ? { poNumber: poNumber.trim() || undefined, dueDate: dueDate < date ? date : dueDate }
        : { expiryDate: quoteExpiry }),
      business: biz,
      billTo: {
        name: legalName || billToName.trim(),
        gstin: billToGstin.trim() || undefined,
        address:
          (fullAddress(customers.find((c) => c.id === customerId))).trim() ||
          undefined,
        shipTo: primaryShipTo(customers.find((c) => c.id === customerId)) || undefined,
      },
      placeOfSupply,
      items,
      notes: notes.trim() || undefined,
    };
    return {
      number,
      html: buildQuoteHTML(input),
      summary: buildQuoteSummary(input),
      record,
    };
  };

  // Save Quote PDF — saves the quotation (shows in the Quotations list)
  // and opens the Quotations page; error only if saving fails.
  const onSaveQuotePdf = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const p = await buildPayload("quote");
      if (!p) return;
      quoteDraft.clear();
      markNewTrip(p.record.id);
      toast.show(`Quote ${p.number} saved`, "success");
      router.dismissTo("/quotes" as any);
    } catch (e: any) {
      toast.show(e?.message || "Failed to save quote", "error");
    } finally {
      setBusy(false);
    }
  };

  // View PDF — preview of the current form; works without saving.
  const onViewPdf = async () => {
    try {
      const p = await buildPayload("quote", undefined, true);
      if (p) setPreviewDoc({ html: p.html, summary: p.summary, number: p.number });
    } catch (e: any) {
      toast.show(e?.message || "Failed to open PDF", "error");
    }
  };

  const onShareWa = async () => {
    if (!previewDoc) return;
    const cust = customers.find((c) => c.id === customerId);
    try {
      await shareToWhatsApp({
        html: previewDoc.html,
        summary: previewDoc.summary,
        phone: cust?.phone,
        filename: docFileName(biz.name, cust?.name, "Quote", previewDoc.number),
      });
    } catch (e: any) {
      toast.show(e?.message || "Failed to share quote", "error");
    }
  };

  const onSaveOnly = async () => {
    setBusy(true);
    try {
      // Save updates against whichever doc type this record already is
      // (defaults to quote for brand-new drafts, but existing invoices stay as invoices).
      const p = await buildPayload(existingDocType || "quote");
      if (!p) return;
      toast.show("Saved", "success");
      quoteDraft.clear();
      if (router.canGoBack()) router.back();
      else router.replace("/invoices" as any);
    } catch (e: any) {
      toast.show(e?.message || "Failed to save", "error");
    } finally {
      setBusy(false);
    }
  };

  const onSaveInvoice = (status: "draft" | "sent") => {
    const doSave = async () => {
      setBusy(true);
      try {
        // Save only — no PDF preview; return to the Invoices list.
        const p = await buildPayload("invoice", status);
        if (!p) return;
        quoteDraft.clear();
        // Big GST invoice → nudge for the E-Way Bill right away.
        const nudgeEwb = () => {
          if (status === "sent" && ewbStatus(p.record)?.key === "pending") {
            appAlert(
              "E-Way Bill required",
              `${p.number} is above ${formatCurrency(ewbLimit(p.record))}. Create the E-Way Bill now?`,
              [
                { text: "Later", style: "cancel" },
                { text: "Create Now", onPress: () => router.push(`/eway-bill?invoiceId=${p.record.id}` as any) },
              ],
            );
          }
        };
        toast.show(
          status === "draft"
            ? `Draft ${p.number} saved — not added to balance yet`
            : `${p.number} saved & marked as Sent`,
          "success",
        );
        nudgeEwb();
        // Same fade-in + "✓ New" the Trip cards get — on whichever list
        // (Customer page / Invoices page) the user lands on next.
        markNewTrip(p.record.id);
        // Started from a Customer page → go back there; else the Invoices list.
        if (params.customerId) {
          if (router.canGoBack()) router.back();
          else router.replace(`/customer/${params.customerId}` as any);
        } else router.dismissTo("/invoices" as any);
      } catch (e: any) {
        toast.show(e?.message || "Failed to save invoice", "error");
      } finally {
        setBusy(false);
      }
    };
    const lineErr = validate();
    if (lineErr) {
      toast.show(lineErr, "error"); // fix items before the business-details reminder
      return;
    }
    if (bizMissing.length === 0) return doSave();
    // Soft reminder — the invoice draft is kept, so the user
    // can fill the details and come back, or save anyway.
    appAlert(
      "Business details missing",
      `${bizMissing.join(", ")} will be blank on this invoice header. Add them first?`,
      [
        { text: "Save Anyway", onPress: doSave },
        { text: "Add Details", onPress: () => router.push(bizFixRoute(bizMissing)) },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceHome }}>
      <ScreenHeader
        title={
          editingId
            ? existingDocType === "invoice"
              ? `Edit Invoice ${existingNumber || ""}`
              : `Edit Quote ${existingNumber || ""}`
            : startAsInvoice
              ? isBos
                ? "Create Bill of Supply"
                : "Create Invoice"
              : "Get Quote"
        }
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={160}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          {/* Document number — pre-filled with the next number, editable.
              Left untouched → the server assigns it atomically on save. */}
          <Text style={[styles.secTitle, { marginTop: 0 }]} testID="quote-sec-customer">CUSTOMER</Text>
          <View style={styles.secCard}>
          <SelectRow
            testID="quote-cust-picker"
            label="Bill To *"
            value={billToName || undefined}
            placeholder="Select customer"
            onPress={() => setShowCust(true)}
          />
          {billToGstin ? (
            <Text style={styles.custMeta} testID="quote-cust-gstin">
              GSTIN {billToGstin}
            </Text>
          ) : null}
          {customerId ? <AddressDetails key={customerId} cust={customers.find((c) => c.id === customerId)} /> : null}
          {/* Place of Supply follows the customer's GSTIN → lives here. */}
          <Pressable
            testID="quote-place"
            onPress={() => setShowPos(true)}
            style={({ pressed }) => [styles.inlineLine, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
            accessibilityLabel="Change place of supply"
          >
            <Text style={styles.inlineText} numberOfLines={1}>
              {placeOfSupply || "Select place of supply"}
            </Text>
            <Text style={styles.linkText}>Change</Text>
          </Pressable>
          {/* Document type is automatic (customer GSTIN) — shown as a badge. */}
          <View style={styles.typeBadge} testID="quote-type-badge">
            <Ionicons name={noGst ? "document-text-outline" : "receipt-outline"} size={13} color={colors.brandPrimary} />
            <Text style={styles.typeBadgeText} numberOfLines={1}>
              {isInvoiceDoc ? (isBos ? "Bill of Supply" : "Tax Invoice") : "Quote"}
              {noGst ? " · No GST" : <Text testID="quote-tax-type">{interState ? " · IGST" : " · CGST + SGST"}</Text>}
            </Text>
          </View>
          </View>
          {/* Pending trips for the picked customer — wording follows the
              CUSTOMER type: GST trips must be billed via the trip picker;
              Non-GST trips are already in the ledger (don't re-enter them). */}
          {startAsInvoice && !params.editId && customerId && unbilledTrips > 0 ? (() => {
            const cust = customers.find((c) => c.id === customerId);
            const gstCust = cust ? isGstCustomer(cust) : !!(billToGstin || "").trim();
            const one = unbilledTrips === 1;
            const tripWord = `${unbilledTrips} ${gstCust ? "unbilled " : ""}trip${one ? "" : "s"}`;
            const amt = formatCurrency(unbilledAmt);
            return (
              <View
                style={[styles.unbilledNote, !gstCust && styles.unbilledNoteInfo]}
                testID={gstCust ? "quote-unbilled-note" : "quote-unbilled-info"}
              >
                <Ionicons
                  name={gstCust ? "alert-circle-outline" : "information-circle-outline"}
                  size={18}
                  color={gstCust ? colors.warningStrong : colors.brandPrimary}
                  style={{ marginTop: 1 }}
                />
                <Text style={[styles.unbilledText, !gstCust && styles.unbilledTextInfo]} numberOfLines={gstCust ? undefined : 1}>
                  {gstCust
                    ? `${billToName} has ${tripWord} (${amt}). Bill ${one ? "it" : "them"} from trips to avoid double billing.`
                    : `${tripWord} (${amt.replace(/\.00$/, "")}) in ledger · extras only`}
                </Text>
                <Pressable
                  testID="quote-unbilled-open"
                  onPress={() => router.push(`/customer/${customerId}${gstCust ? "?convert=1" : ""}` as any)}
                  hitSlop={6}
                  style={[styles.unbilledBtn, !gstCust && styles.unbilledBtnInfo]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.unbilledBtnText, !gstCust && { color: colors.brandPrimary }]} numberOfLines={1}>
                    {gstCust ? "Bill trips" : "View trips"}
                  </Text>
                </Pressable>
              </View>
            );
          })() : null}

          <Text style={styles.secTitle} testID="quote-sec-details">{isInvoiceDoc ? "INVOICE DETAILS" : "QUOTE DETAILS"}</Text>
          <View style={[styles.secCard, { paddingBottom: spacing.xs }]}>
          <View style={styles.dateRow}>
            <View style={{ flex: 1 }}>
              <Field
                testID="quote-doc-number"
                label={isInvoiceDoc ? "Invoice No" : "Quote No"}
                placeholder="Auto on save"
                value={docNumber}
                onChangeText={(t) => {
                  numberTouchedRef.current = true;
                  setDocNumber(t);
                }}
                autoCapitalize="characters"
                mono
              />
            </View>
            <View style={{ flex: 1 }}>
              {isInvoiceDoc ? (
                <DateField
                  testID="quote-inv-date"
                  label="Invoice Date"
                  value={invDate ? invDate.split("-").reverse().join("-") : ""}
                  onChange={(v) => {
                    const m = (v || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
                    if (m) setInvDate(`${m[3]}-${m[2]}-${m[1]}`);
                  }}
                />
              ) : (
                <PickDateField
                  testID="quote-date"
                  label="Quote Date"
                  value={isoToDate(invDate)}
                  onChange={(d) => setInvDate(dateToIso(d))}
                />
              )}
            </View>
          </View>
          {moreOpen ? (
            <View testID="quote-more-details">
              <View style={styles.dateRow}>
                {isInvoiceDoc ? (
                  <View style={{ flex: 1 }}>
                    <Field
                      testID="quote-po-number"
                      label="PO No"
                      placeholder="Customer PO"
                      value={poNumber}
                      onChangeText={(t) => setPoNumber(t.toUpperCase())}
                      autoCapitalize="characters"
                    />
                  </View>
                ) : null}
                <View style={{ flex: 1 }}>
                  {isInvoiceDoc ? (
                    <DateField
                      testID="quote-due-date"
                      label="Due Date"
                      value={dueDate ? dueDate.split("-").reverse().join("-") : ""}
                      onChange={(v) => {
                        const m = (v || "").match(/^(\d{2})-(\d{2})-(\d{4})$/);
                        if (m) {
                          const iso = `${m[3]}-${m[2]}-${m[1]}`;
                          dueTouchedRef.current = true;
                          if (invDate && iso < invDate) {
                            toast.error("Due date can't be before the invoice date");
                            setDueDate(invDate);
                            return;
                          }
                          setDueDate(iso);
                        }
                      }}
                    />
                  ) : (
                    <PickDateField
                      testID="quote-expiry-date"
                      label="Expiry Date"
                      value={isoToDate(expiryDate)}
                      minDate={isoToDate(invDate) || undefined}
                      onChange={(d) => {
                        expiryTouchedRef.current = true;
                        setExpiryDate(dateToIso(d));
                      }}
                    />
                  )}
                </View>
              </View>
              {/* Rare case: GST customer, but this bill carries no GST. */}
              {isInvoiceDoc && biz.gstRegistered && !editingId && !!(billToGstin || "").trim() ? (
                <View style={styles.bosRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bosRowTitle}>Bill of Supply</Text>
                    <Text style={styles.bosRowSub}>No GST on this bill (exempt goods)</Text>
                  </View>
                  <Switch
                    testID="quote-bos-toggle"
                    value={isBos}
                    onValueChange={(v) => setBosRecord(v ? true : null)}
                    trackColor={{ true: colors.brandPrimary, false: colors.border }}
                  />
                </View>
              ) : null}
            </View>
          ) : (
            <Pressable
              testID="quote-more-toggle"
              onPress={() => setMoreOpen(true)}
              style={({ pressed }) => [styles.inlineLine, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
            >
              <Text style={styles.linkText}>+ More details</Text>
              <Text style={styles.inlineHint} numberOfLines={1} testID="quote-due-hint">
                {isInvoiceDoc
                  ? `Due ${dueDate && dueDate !== invDate ? fmtDayMonYear(isoToDate(dueDate) || new Date()) : "on receipt"}`
                  : `Expires ${fmtDayMonYear(isoToDate(expiryDate) || new Date())}`}
              </Text>
            </Pressable>
          )}
          </View>

          <View style={styles.secHead}>
            <Text style={[styles.secTitle, styles.secTitleRow]} testID="quote-items-title">{lines.length ? `ITEMS · ${lines.length}` : "ITEMS"}</Text>
            {lines.length ? (
              <Text style={styles.secHeadAmt} testID="quote-items-sum">
                ₹{totals.sub.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            ) : null}
          </View>

          {lines.length === 0 ? (
            <Pressable
              testID="quote-add-first"
              onPress={addLine}
              style={({ pressed }) => [styles.emptyItems, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="cube-outline" size={26} color={colors.brandPrimary} />
              <Text style={styles.emptyItemsTitle}>Add your first item</Text>
              <Text style={styles.emptyItemsSub}>Material, quantity, rate{noGst ? "" : " & GST"}</Text>
            </Pressable>
          ) : null}
          {lines.map((l, idx) => {
            const amt = (parseFloat(l.qty) || 0) * (parseFloat(l.rate) || 0);
            const gstVal = parseFloat(l.gstPct);
            const taxBad = (!noGst && !l.hsn.trim()) || (!noGst && (isNaN(gstVal) || gstVal < 0 || gstVal > 40));
            const meta = `Qty ${parseFloat((parseFloat(l.qty) || 0).toFixed(3))}\u00A0×\u00A0₹${(parseFloat(l.rate) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            const taxMeta = [l.hsn.trim() ? `HSN ${l.hsn.trim()}` : "", noGst ? "" : `GST ${l.gstPct.trim() || "—"}%`].filter(Boolean).join(" · ");
            return (
              <ReorderItem
                key={idx}
                index={idx}
                count={lines.length}
                drag={lineDrag}
                onMove={moveLine}
                handleTestID={`quote-line-${idx}-drag`}
              >
                {(handle) => (
                  <View style={styles.lineCard}>
                    <View style={styles.lineHeader}>
                      {lines.length > 1 ? handle : null}
                      <Pressable
                        testID={`quote-line-${idx}-header`}
                        onPress={() => setItemSheet({ idx, draft: l })}
                        style={({ pressed }) => [styles.lineHeadMain, pressed && { opacity: 0.85 }]}
                        accessibilityRole="button"
                        accessibilityLabel={`Edit item ${idx + 1}`}
                      >
                        <View style={styles.lineIconWrap}>
                          <Text style={styles.lineIdx}>{idx + 1}</Text>
                        </View>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <View style={styles.lineTopRow}>
                            <Text style={[styles.lineName, { flex: 1 }]} numberOfLines={1}>
                              {l.name.trim() || `Item ${idx + 1}`}
                            </Text>
                            <Text style={styles.lineHeadAmt} numberOfLines={1} testID={`quote-line-${idx}-amount`}>
                              ₹{amt.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </Text>
                          </View>
                          {l.description ? (
                            <Text style={styles.lineDesc} numberOfLines={1}>{l.description}</Text>
                          ) : null}
                          <View style={styles.lineSubRow}>
                            <Text style={styles.lineSub} numberOfLines={1} testID={`quote-line-${idx}-qtyline`}>
                              {meta}
                            </Text>
                            {taxBad ? <Ionicons name="alert-circle" size={16} color={colors.error} /> : null}
                          </View>
                          {taxMeta ? (
                            <Text style={styles.lineSub} numberOfLines={1} testID={`quote-line-${idx}-taxline`}>
                              {taxMeta}
                            </Text>
                          ) : null}
                        </View>
                        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                      </Pressable>
                    </View>
                  </View>
                )}
              </ReorderItem>
            );
          })}

          {lines.length > 0 ? (
            <Pressable
              testID="quote-add-line"
              onPress={addLine}
              style={({ pressed }) => [styles.addLineBtn, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name="add" size={18} color={colors.brandPrimary} />
              <Text style={styles.addLineText}>Add Item</Text>
            </Pressable>
          ) : null}

          {/* Totals preview */}
          <Text style={styles.secTitle} testID="quote-sec-summary">SUMMARY</Text>
          <View style={styles.totalsCard}>
            <Row label="Sub Total" value={totals.sub} />
            {noGst || !lines.length ? null : (
              <>
                <Pressable
                  testID="quote-gst-toggle"
                  onPress={() => setGstOpen((o) => !o)}
                  style={[styles.totalRow, { minHeight: 44, alignItems: "center", marginVertical: -10 }]}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: gstOpen }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <Text style={styles.totalLabel}>{mixedGst ? "GST" : `GST ${parseFloat(lines[0]?.gstPct) || 0}%`}</Text>
                    <Ionicons name={gstOpen ? "chevron-up" : "chevron-down"} size={14} color={colors.muted} />
                  </View>
                  <Text style={styles.totalVal}>
                    ₹{(totals.cgst + totals.sgst + totals.igst).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                </Pressable>
                {gstOpen ? (
                  interState ? (
                    <Row label={mixedGst ? "  IGST" : `  IGST (${parseFloat(lines[0]?.gstPct) || 0}%)`} value={totals.igst} />
                  ) : (
                    <>
                      <Row label={mixedGst ? "  CGST" : `  CGST (${(parseFloat(lines[0]?.gstPct) || 0) / 2}%)`} value={totals.cgst} />
                      <Row label={mixedGst ? "  SGST" : `  SGST (${(parseFloat(lines[0]?.gstPct) || 0) / 2}%)`} value={totals.sgst} />
                    </>
                  )
                ) : null}
              </>
            )}
            <View style={styles.grandRow}>
              <Text style={styles.grandLabel}>Total</Text>
              <Text style={styles.grandVal} testID="quote-total">
                ₹{totals.total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Text>
            </View>
          </View>

          <Text style={styles.moreTitle}>MORE OPTIONS</Text>
          <View style={styles.moreCard}>
          {notesOpen || notes ? (
            <View style={[styles.moreDivider, { paddingTop: spacing.sm }]}>
              <Field
                testID="quote-notes"
                label="Notes"
                placeholder="Note for customer (optional)"
                value={notes}
                onChangeText={setNotes}
                autoFocus={notesOpen && !notes}
              />
            </View>
          ) : (
            <Pressable
              testID="quote-notes-row"
              onPress={() => setNotesOpen(true)}
              style={({ pressed }) => [styles.pdfSettingsRow, styles.moreDivider, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="create-outline" size={18} color={colors.onSurfaceSecondary} />
              <Text style={styles.pdfSettingsText}>Notes for customer</Text>
              <Ionicons name="add" size={18} color={colors.muted} />
            </Pressable>
          )}
          {isInvoiceDoc ? (
            <Pressable
              testID="quote-attachments"
              onPress={() => setAttOpen(true)}
              style={({ pressed }) => [styles.pdfSettingsRow, styles.moreDivider, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="attach-outline" size={18} color={colors.onSurfaceSecondary} />
              <Text style={styles.pdfSettingsText}>
                POD / Bill Attachments
                {(() => {
                  const n = invoiceLoadPhotos({ id: editingId || "", pendingTripIds: editPending }, custTrips).length + attachments.length;
                  return n ? ` (${n})` : "";
                })()}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
          <Pressable
            testID="quote-pdf-settings"
            onPress={() => setPdfSettingsOpen(true)}
            style={({ pressed }) => [styles.pdfSettingsRow, pressed && { opacity: 0.8 }]}
          >
            <Ionicons name="settings-outline" size={18} color={colors.onSurfaceSecondary} />
            <Text style={styles.pdfSettingsText}>{isInvoiceDoc ? "Invoice PDF Settings" : "Quote PDF Settings"}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
          </View>
        </KeyboardAwareScrollView>
        <InvoiceAttachmentsSheet
          visible={attOpen}
          onClose={() => setAttOpen(false)}
          title={[docNumber ? formatInvNo(docNumber) : "", billToName.trim()].filter(Boolean).join(" · ") || "New invoice"}
          loadPhotos={invoiceLoadPhotos({ id: editingId || "", pendingTripIds: editPending }, custTrips)}
          manual={attachments}
          canEdit={hasRoleAtLeast(me?.role, "admin")}
          onChange={setAttachments}
          onShare={(photos) =>
            sharePodPhotos({
              heading: [docNumber ? formatInvNo(docNumber) : "", billToName.trim()].filter(Boolean).join(" · ") || "Invoice",
              photos,
              filename: docFileName(biz.name, billToName.trim(), "POD", docNumber ? formatInvNo(docNumber) : ""),
            }).catch((e: any) => toast.show(e?.message || "Failed to share", "error"))
          }
        />
        <InvoicePdfSettingsSheet
          visible={pdfSettingsOpen}
          onClose={() => setPdfSettingsOpen(false)}
          biz={biz}
          isQuote={!isInvoiceDoc}
        />

        <View
          style={[
            styles.footer,
            { paddingBottom: footerPadBottom(insets.bottom) },
          ]}
        >
          <View style={styles.footTotalRow} testID="quote-footer-total-row">
            <Text style={styles.footTotalLabel}>
              Total · {lines.length} item{lines.length === 1 ? "" : "s"}
            </Text>
            <Text style={styles.footTotalVal} testID="quote-footer-total">
              ₹{totals.total.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </Text>
          </View>
          {editingId && !(existingDocType === "invoice" && existingStatus === "draft") ? (
            // Editing an existing quote / sent invoice — a single Save & Update button.
            <Button
              testID="quote-save-update"
                  singleLine
              label={"Save & Update"}
              onPress={onSaveOnly}
              fullWidth
            />
          ) : startAsInvoice || editingId ? (
            // New invoice, or editing a DRAFT invoice: save as Draft (not yet
            // counted in the ledger / GST) or Save & Mark as Sent.
            <View style={styles.twoBtnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  testID="quote-save-draft"
                  singleLine
                  label={"Save Draft"}
                  variant="secondary"
                  onPress={() => onSaveInvoice("draft")}
                  fullWidth
                />
              </View>
              <View style={{ width: spacing.md }} />
              <View style={{ flex: 1 }}>
                <Button
                  testID="quote-save-invoice-pdf"
                  singleLine
                  label={isBos ? "Save Bill" : "Save Invoice"}
                  onPress={() => onSaveInvoice("sent")}
                  fullWidth
                />
              </View>
            </View>
          ) : (
            <View style={styles.twoBtnRow}>
              <View style={{ flex: 1 }}>
                <Button
                  testID="quote-view-pdf"
                  singleLine
                  label={"View PDF"}
                  variant="secondary"
                  onPress={onViewPdf}
                  disabled={busy}
                  fullWidth
                />
              </View>
              <View style={{ width: spacing.md }} />
              <View style={{ flex: 1 }}>
                <Button
                  testID="quote-share-pdf"
                  singleLine
                  label={"Save Quote PDF"}
                  onPress={onSaveQuotePdf}
                  fullWidth
                />
              </View>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>

      <QuotePreviewModal
        html={previewDoc?.html || null}
        title={`Quote ${previewDoc?.number || ""}`}
        onClose={() => setPreviewDoc(null)}
        onShare={onShareWa}
      />

      <PickerModal
        testID="quote-pos-modal"
        visible={showPos}
        onClose={() => setShowPos(false)}
        title="Place of Supply"
        options={POS_OPTIONS}
        selectedId={placeOfSupply}
        onSelect={(id) => {
          setPlaceOfSupply(id);
          setShowPos(false);
        }}
      />
      <CustomerPickerSheet
        visible={showCust}
        onClose={() => setShowCust(false)}
        selectedId={customerId}
        // Quotes / new invoices: any customer. Editing a GST invoice: only
        // GST-registered customers (their GSTIN auto-fills once picked).
        customers={customers.filter((c) => allCust || (c.gstin || "").trim().length > 0)}
        onAddNew={() => {
          setShowCust(false);
          router.push(allCust ? "/add-customer?pickerReturn=1" : "/add-customer?type=gst&pickerReturn=1");
        }}
        onSelect={(id) => {
          const c = customers.find((cx) => cx.id === id);
          if (c) {
            setCustomerId(c.id);
            setBillToName(c.name);
            // Auto-fill the customer's saved GSTIN onto the invoice —
            // the field stays editable if this bill needs a different one.
            setBillToGstin(c.gstin || "");
            routeInvoiceType(c);
            // Place of Supply follows the GSTIN's state code.
            // …or the customer's billing State when there is no GSTIN.
            // Neither → back to the business's own state (never the
            // previous customer's).
            setPlaceOfSupply(
              stateLabelFromGstin(c.gstin) || c.state || stateLabelFromGstin(biz.gstin) || "Telangana (36)",
            );
          }
          setShowCust(false);
        }}
      />

      <InvoiceItemSheet
        visible={!!itemSheet}
        initial={itemSheet?.draft ?? null}
        isEdit={itemSheet?.idx != null}
        showErrors={!!itemSheet?.check}
        itemNo={(itemSheet?.idx ?? lines.length) + 1}
        noGst={noGst}
        materials={materials}
        materialPatch={materialPatch}
        onClose={() => setItemSheet(null)}
        onSave={saveItem}
        onDelete={() => {
          const idx = itemSheet?.idx;
          if (idx == null) return;
          // Close the sheet first so the confirm popup is never hidden under it.
          setItemSheet(null);
          setTimeout(
            () =>
              appAlert("Delete this item?", `Item #${idx + 1}: ${lines[idx]?.name || "Item"} will be removed from the invoice.`, [
                { text: "Cancel", style: "cancel" },
                { text: "Delete", style: "destructive", onPress: () => removeLine(idx) },
              ]),
            250,
          );
        }}
        onAddMaterial={(d) => {
          addMatLineRef.current = { idx: itemSheet?.idx ?? null, draft: d };
          setItemSheet(null);
          router.push("/add-material?pickerReturn=1");
        }}
      />
    </View>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <View style={styles.totalRow}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={styles.totalVal}>
        ₹{value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
      </Text>
    </View>
  );
}

/** Collapsed customer address under GSTIN — tap to see what prints as Bill To. */
function AddressDetails({ cust }: { cust?: Customer }) {
  const [open, setOpen] = useState(false);
  if (!cust) return null;
  return (
    <View style={styles.addrWrap}>
      <Pressable
        testID="quote-addr-toggle"
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.addrHead, pressed && { opacity: 0.8 }]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="location-outline" size={16} color={colors.onSurfaceSecondary} />
        <Text style={styles.addrHeadText}>Address Details</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={colors.muted} />
      </Pressable>
      {open ? (
        <View style={styles.addrBody} testID="quote-addr-body">
          <Text style={styles.addrName}>{cust.ledgerName || cust.name}</Text>
          {fullAddress(cust) ? <Text style={styles.addrLine}>{fullAddress(cust)}</Text> : <Text style={styles.addrMuted}>No address added</Text>}
          {cust.phone ? <Text style={styles.addrLine}>Phone {cust.phone}</Text> : null}
          {primaryShipTo(cust) ? (
            <>
              <Text style={[styles.addrName, { marginTop: spacing.sm }]}>Ship To</Text>
              <Text style={styles.addrLine}>{primaryShipTo(cust)}</Text>
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  typeBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
    marginBottom: spacing.sm,
  },
  typeBadgeText: { fontSize: 12, fontWeight: "800", color: colors.brandPrimary },
  bosRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 56, marginBottom: spacing.sm },
  bosRowTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  bosRowSub: { fontSize: 12, color: colors.muted, marginTop: 1 },
  emptyItems: { alignItems: "center", gap: 4, paddingVertical: spacing.lg, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.brandPrimary, backgroundColor: colors.surface, marginBottom: spacing.md },
  emptyItemsTitle: { fontSize: 15, fontWeight: "800", color: colors.brandPrimary, marginTop: 4 },
  emptyItemsSub: { fontSize: 12, color: colors.muted },
  lineDesc: { fontSize: 12, color: colors.muted, marginTop: 1 },
  moreTitle: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.8, marginBottom: spacing.sm },
  secCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 20,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  secHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: spacing.sm },
  secTitleRow: { marginTop: 0, marginBottom: 0 },
  secHeadAmt: { fontFamily: monoFont, fontSize: 13, fontWeight: "800", color: colors.onSurfaceSecondary },
  moreCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
  },
  moreDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  footTotalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  footTotalLabel: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  footTotalVal: { fontFamily: monoFont, fontSize: 17, fontWeight: "900", color: colors.onSurface },
  lineCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    marginBottom: 12,
    shadowColor: "#1E3A8A",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  lineCardOpen: { borderColor: colors.border },
  secTitle: { fontSize: 12, fontWeight: "800", color: colors.muted, letterSpacing: 0.8, marginBottom: spacing.sm, marginTop: spacing.sm },
  custMeta: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary, marginTop: -8, marginBottom: spacing.lg, fontFamily: monoFont },
  inlineLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44, marginTop: -8, marginBottom: spacing.sm },
  inlineText: { flex: 1, fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  inlineHint: { flex: 1, textAlign: "right", fontSize: 12.5, fontWeight: "600", color: colors.onSurfaceSecondary },
  linkText: { fontSize: 13, fontWeight: "700", color: colors.brandPrimary },
  amtRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: -4, marginBottom: spacing.sm },
  amtLabel: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  amtVal: { fontFamily: monoFont, fontSize: 15, fontWeight: "800", color: colors.onSurface },
  addDesc: { alignSelf: "flex-start", minHeight: 36, justifyContent: "center", marginBottom: spacing.xs },
  lineHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  lineHeadMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 52,
  },
  lineIconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  lineIconWrapOpen: { backgroundColor: colors.brandPrimary },
  lineName: { fontSize: 15, lineHeight: 20, fontWeight: "800", color: colors.onSurface },
  lineTopRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  lineSubRow: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 4, marginBottom: 3 },
  lineSub: { flexShrink: 1, fontSize: 12.5, lineHeight: 18, fontWeight: "600", color: colors.onSurfaceSecondary, fontFamily: monoFont },
  addrWrap: { marginTop: -8, marginBottom: spacing.sm },
  addrHead: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  addrHeadText: { flex: 1, fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary },
  addrBody: { backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.divider, padding: spacing.md, gap: 3, marginBottom: spacing.sm },
  addrName: { fontSize: 14, fontWeight: "700", color: colors.onSurface },
  addrLine: { fontSize: 13, lineHeight: 19, color: colors.onSurfaceSecondary },
  addrMuted: { fontSize: 13, color: colors.muted },
  lineBody: {
    marginTop: 4,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  lineFooter: { flexDirection: "row", justifyContent: "flex-end" },
  lineIdx: {
    fontSize: 13,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  unbilledNote: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    gap: spacing.sm,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warning,
    borderRadius: radius.md,
    padding: spacing.sm,
    marginBottom: spacing.md,
  },
  unbilledText: { flex: 1, minWidth: 220, fontSize: 12.5, color: colors.onSurface, fontWeight: "600", lineHeight: 17 },
  unbilledTextInfo: { minWidth: 0, fontSize: 12, fontWeight: "500", color: colors.onSurfaceSecondary, lineHeight: 16 },
  // Info (Non-GST) variant: one compact line + inline "View trips" link.
  unbilledNoteInfo: { backgroundColor: colors.brandTertiary, borderColor: colors.brandSecondary, flexWrap: "nowrap", alignItems: "center", paddingVertical: 6 },
  unbilledBtnInfo: { backgroundColor: "transparent", paddingHorizontal: 4, minHeight: 36 },
  unbilledBtn: {
    marginLeft: "auto",
    backgroundColor: colors.brand,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    minHeight: 44,
    justifyContent: "center",
  },
  unbilledBtnText: { color: colors.onBrand, fontWeight: "900", fontSize: 12 },
  dateRow: { flexDirection: "row", gap: spacing.sm },
  row2: { flexDirection: "row" },
  lineHeadAmt: {
    flexShrink: 0,
    textAlign: "right",
    fontFamily: monoFont,
    fontSize: 14.5,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  lineHeadActions: { flexDirection: "row", alignItems: "center", gap: 4 },
  lineQuickDel: { width: 32, height: 44, alignItems: "center", justifyContent: "center" },
  lineIconBtn: { width: 44, height: 40, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: colors.surfaceSecondary },
  taxToggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceTertiary,
    marginBottom: spacing.sm,
  },
  taxToggleBad: { borderWidth: 1, borderColor: colors.error },
  taxToggleText: { flex: 1, fontSize: 12, fontWeight: "700", color: colors.onSurfaceSecondary },
  addLineBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
    marginBottom: 20,
  },
  addLineText: {
    color: colors.brandPrimary,
    fontWeight: "800",
    fontSize: 14,
  },
  totalsCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: 20,
  },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 5,
  },
  totalLabel: {
    fontSize: 14,
    color: colors.onSurfaceSecondary,
    fontWeight: "600",
  },
  totalVal: {
    fontFamily: monoFont,
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  grandRow: {
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  grandLabel: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
  },
  grandVal: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "900",
    color: colors.brand,
  },
  pdfSettingsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 50,
  },
  pdfSettingsText: { flex: 1, fontSize: 14, fontWeight: "700", color: colors.onSurface },
  footer: { ...footerBar, },
  twoBtnRow: {
    flexDirection: "row",
    alignItems: "stretch",
  },
});
