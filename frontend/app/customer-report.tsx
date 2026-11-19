// Customer Reports screen.
import { customerBadge } from "../src/gstin";
//
// A read-only aggregate view of trip/load data for a single customer,
// filterable by Monthly / Weekly / Custom date range. The data comes
// directly from the existing trips store — this screen never writes
// anything, so multi-device sync just works via the existing polling
// engine. Cancelled trips are excluded (we only include `published`
// or legacy trips with no `status` set; drafts stay out until an
// admin approves them).
//
// The columns match the client's spreadsheet reference:
//   S.No | DC/Gate Pass No | DC/Invoice Date | Name of Customer |
//   Description of Item | UOM | DC/Invoice Qty | Received Qty |
//   Vehicle No
//
// Below the table we also render a material-wise summary (No. of
// Loads + Total Qty in MT) plus a grand total. The whole thing can
// be sent to the OS print dialog, saved as PDF, or shared to the
// customer over WhatsApp with a one-line summary.

import { useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Modal } from "../src/AppModal";
import { AppText as Text } from "../src/AppText";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { SelectRow, Field } from "../src/ui";
import { useToast } from "../src/Toast";
import {
  formatCurrency,
  formatDate,
  getMyAdminScope,
  listCustomers,
  listMaterials,
  listTrips,
  listQuotes,
  listUsers,
  listVehicles,
} from "../src/store";
import { apiGetBusinessSettings } from "../src/api";
import type { Customer, Material, Trip, User, Vehicle } from "../src/types";
import {
  buildCustomerReportHTML,
  docFileName,
  sharePdf,
} from "../src/pdf";

type ReportKind = "monthly" | "weekly" | "custom";

/** Custom labels/names shown under the signature lines on the PDF. */
type Signatures = {
  leftLabel: string;
  leftName: string;
  rightLabel: string;
  rightName: string;
};
const DEFAULT_SIGNATURES: Signatures = {
  leftLabel: "Prepared by",
  leftName: "",
  rightLabel: "Received by",
  rightName: "",
};

/** Which optional data columns are visible on-screen AND in the PDF.
 *  Non-toggleable columns (S.No, Invoice Date, Customer, Item, UOM)
 *  are always shown so the report stays readable. */
type ColVisibility = {
  dcNo: boolean;
  invoiceQty: boolean;
  receivedQty: boolean;
  rate: boolean;
  total: boolean;
  vehicleNo: boolean;
};
const DEFAULT_COL_VIS: ColVisibility = {
  dcNo: true,
  invoiceQty: true,
  receivedQty: true,
  rate: true,
  total: true,
  vehicleNo: true,
};
const COL_VIS_KEY = "gsm:customer-report:visible-cols";
const SIG_KEY = "gsm:customer-report:signatures";
const TOGGLEABLE_COLS: { key: keyof ColVisibility; label: string }[] = [
  { key: "dcNo", label: "DC No" },
  { key: "invoiceQty", label: "DC / Invoice Qty" },
  { key: "receivedQty", label: "Received Qty" },
  { key: "rate", label: "Rate" },
  { key: "total", label: "Total" },
  { key: "vehicleNo", label: "Vehicle No" },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** DD-MM-YYYY → Date (matching DateField's on-wire format). */
function parseDmy(s: string): Date | null {
  const m = (s || "").trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const d = new Date(parseInt(m[3], 10), parseInt(m[2], 10) - 1, parseInt(m[1], 10));
  return isNaN(d.getTime()) ? null : d;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}
function fmtDmy(d: Date): string {
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}
function fmtDotted(d: Date): string {
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}
/** "01 Nov" — compact on-screen date (PDF keeps its own format). */
function fmtShort(d: Date): string {
  return `${pad(d.getDate())} ${d.toLocaleString("en-US", { month: "short" })}`;
}
/** Return the Monday of the ISO week that contains `d`. */
function startOfWeek(d: Date): Date {
  const c = new Date(d);
  const day = c.getDay();
  const diff = (day + 6) % 7; // Monday = 0
  c.setDate(c.getDate() - diff);
  c.setHours(0, 0, 0, 0);
  return c;
}
function endOfWeek(d: Date): Date {
  const s = startOfWeek(d);
  const e = new Date(s);
  e.setDate(s.getDate() + 6);
  e.setHours(23, 59, 59, 999);
  return e;
}

function fmtQty(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}

export default function CustomerReportScreen() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const router = useRouter();

  // Master data
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  // Admin (tenant owner) whose `businessName` becomes the report brand.
  const [brandName, setBrandName] = useState<string>("");
  // Company logo (base64 data URI or remote URL) — shown on the PDF
  // above the brand name and also on the on-screen report banner.
  const [brandLogo, setBrandLogo] = useState<string | undefined>(undefined);

  // Filters
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [kind, setKind] = useState<ReportKind>("monthly");
  // `today` is captured ONCE on mount so filter defaults don't drift
  // between renders. useMemo below can then safely list it in deps.
  const today = useMemo(() => new Date(), []);
  const [month, setMonth] = useState(today.getMonth()); // 0-11
  const [year, setYear] = useState(today.getFullYear());
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [showYearPicker, setShowYearPicker] = useState(false);
  // Weekly range anchor: DateField DD-MM-YYYY of any day in the week
  const [weekAnchor, setWeekAnchor] = useState(fmtDmy(today));
  const [fromDate, setFromDate] = useState(fmtDmy(new Date(today.getFullYear(), today.getMonth(), 1)));
  const [toDate, setToDate] = useState(fmtDmy(today));

  // Column visibility (persisted per install so the user's last
  // preference is remembered across sessions).
  const [colVis, setColVis] = useState<ColVisibility>(DEFAULT_COL_VIS);
  const [showColsModal, setShowColsModal] = useState(false);
  // Custom signature labels/names shown at the bottom of the PDF.
  const [sigs, setSigs] = useState<Signatures>(DEFAULT_SIGNATURES);
  const [showSigModal, setShowSigModal] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const [rawCols, rawSig] = await Promise.all([
          AsyncStorage.getItem(COL_VIS_KEY),
          AsyncStorage.getItem(SIG_KEY),
        ]);
        if (rawCols) {
          const parsed = JSON.parse(rawCols);
          setColVis({ ...DEFAULT_COL_VIS, ...(parsed || {}) });
        }
        if (rawSig) {
          const parsed = JSON.parse(rawSig);
          setSigs({ ...DEFAULT_SIGNATURES, ...(parsed || {}) });
        }
      } catch {
        // fall back to defaults silently
      }
    })();
  }, []);
  const setColVisAndSave = useCallback((next: ColVisibility) => {
    setColVis(next);
    AsyncStorage.setItem(COL_VIS_KEY, JSON.stringify(next)).catch(() => {});
  }, []);
  const toggleCol = useCallback(
    (key: keyof ColVisibility) => {
      // Guard: don't let the user hide every optional column.
      // Keep at least one toggle-able column visible so the table is meaningful.
      const nextVal = !colVis[key];
      const next = { ...colVis, [key]: nextVal };
      const anyVisible = TOGGLEABLE_COLS.some((c) => next[c.key]);
      if (!anyVisible) {
        toast.show("At least one optional column must remain visible.", "info");
        return;
      }
      setColVisAndSave(next);
    },
    [colVis, setColVisAndSave, toast],
  );

  /** Update a single signature field and persist. */
  const setSigField = useCallback(
    (key: keyof Signatures, value: string) => {
      setSigs((prev) => {
        const next = { ...prev, [key]: value };
        AsyncStorage.setItem(SIG_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    },
    [],
  );
  const resetSigs = useCallback(() => {
    setSigs(DEFAULT_SIGNATURES);
    AsyncStorage.setItem(SIG_KEY, JSON.stringify(DEFAULT_SIGNATURES)).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    const [c, m, v, t, users, adminId, allQ] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listTrips(),
      listUsers(),
      getMyAdminScope(),
      listQuotes({ includeVoid: true, includeDraft: true }),
    ]);
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    // Trips still linked to a VOIDED invoice (voided before trips were
    // released on void) stay hidden; released trips show normally.
    const voidIds = new Set(allQ.filter((q) => q.documentType === "invoice" && q.voided).map((q) => q.id));
    setTrips(t.filter((x) => !(x.invoicedInInvoiceId && voidIds.has(x.invoicedInInvoiceId))));
    // Resolve the tenant admin's businessName so the report banner reads
    // "<Business Name> Aggregate Details Received – <Customer>" instead
    // of a canned "LoadMaster" fallback. Super admin viewing without
    // an active tenant falls back to the app name.
    let admin: User | undefined;
    if (adminId) admin = users.find((u: User) => u.id === adminId);
    if (!admin) admin = users.find((u: User) => u.role === "super_admin");
    const raw = (admin?.businessName || admin?.name || "").trim();
    if (raw) setBrandName(raw);
    // Pull the logo (and any richer business info) from the same
    // business-settings API so it stays in sync with what the Admin
    // saves in the Business Settings screen. Failure is silent — the
    // report still renders without a logo.
    try {
      const s = await apiGetBusinessSettings(adminId || undefined);
      if (s?.logo) setBrandLogo(s.logo);
      if (s?.businessName && (s.businessName || "").trim()) {
        setBrandName(s.businessName.trim());
      }
    } catch {
      // Offline or scope not yet available — just skip
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId],
  );

  // Compute the active [from, to] window from the current filter state.
  const window = useMemo((): { from: Date; to: Date; label: string } => {
    if (kind === "monthly") {
      const from = new Date(year, month, 1, 0, 0, 0, 0);
      const to = new Date(year, month + 1, 0, 23, 59, 59, 999);
      return {
        from,
        to,
        label: `${MONTHS[month]} ${year}`,
      };
    }
    if (kind === "weekly") {
      const anchor = parseDmy(weekAnchor) || today;
      const from = startOfWeek(anchor);
      const to = endOfWeek(anchor);
      return { from, to, label: `${fmtDotted(from)} – ${fmtDotted(to)}` };
    }
    const from = parseDmy(fromDate) || new Date(0);
    const toParsed = parseDmy(toDate) || new Date();
    const to = new Date(
      toParsed.getFullYear(),
      toParsed.getMonth(),
      toParsed.getDate(),
      23,
      59,
      59,
      999,
    );
    return { from, to, label: `${fmtDotted(from)} – ${fmtDotted(to)}` };
  }, [kind, month, year, weekAnchor, fromDate, toDate, today]);

  // Filter trips to the selected customer + date window.
  // Exclude drafts (only include published trips).
  const filteredTrips = useMemo(() => {
    if (!customerId) return [];
    const fromMs = window.from.getTime();
    const toMs = window.to.getTime();
    return trips
      .filter((t) => t.customerId === customerId)
      .filter((t) => (t.status || "published") === "published")
      .filter((t) => {
        const ts = new Date(t.date).getTime();
        return ts >= fromMs && ts <= toMs;
      })
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }, [trips, customerId, window]);

  const rows = useMemo(
    () =>
      filteredTrips.map((t) => {
        const mat = materials.find((m) => m.id === t.materialId);
        const veh = t.vehicleId ? vehicles.find((v) => v.id === t.vehicleId) : null;
        return {
          id: t.id,
          dcNo: t.dcNo || "",
          invoiceDate: formatDate(t.date),
          customerName: selectedCustomer?.name || t.customerName || "",
          itemName: mat?.name || t.materialName || "—",
          uom: "MT",
          // DC Qty comes strictly from Purchase Qty (falls back to
          // 0 when the trip has no purchase side recorded).
          invoiceQty: Number(t.purchaseQuantity ?? 0),
          // Received Qty is the Sale Qty (delivered to customer).
          receivedQty: Number(t.quantity || 0),
          // Rate (₹/MT, sale side) and line Total (₹) per trip.
          rate: Number(t.rate || 0),
          total: Number(t.amount || 0),
          vehicleNo: veh?.number || t.vehicleNumber || "",
        };
      }),
    [filteredTrips, materials, vehicles, selectedCustomer],
  );

  const totals = useMemo(() => {
    return rows.reduce(
      (a, r) => {
        a.invoiceQty += r.invoiceQty;
        a.receivedQty += r.receivedQty;
        a.total += r.total;
        return a;
      },
      { invoiceQty: 0, receivedQty: 0, total: 0 },
    );
  }, [rows]);

  // Material-wise summary: iterate materials in the master list so
  // material order is stable (10MM before 20MM, etc.), plus append any
  // materials that only exist as denormalized names on trips.
  const materialSummary = useMemo(() => {
    const byId = new Map<string, { label: string; loads: number; totalQty: number }>();
    // Seed with every material in the master list so zero-load rows
    // still show up if the user wants a complete matrix. Empty rows
    // are pruned right after.
    materials.forEach((m) =>
      byId.set(m.id, { label: m.name, loads: 0, totalQty: 0 }),
    );
    // A separate map keyed by name for legacy trips whose materialId
    // no longer resolves to a master row.
    const byName = new Map<string, { label: string; loads: number; totalQty: number }>();
    filteredTrips.forEach((t) => {
      const mat = materials.find((m) => m.id === t.materialId);
      if (mat) {
        const cell = byId.get(mat.id)!;
        cell.loads += 1;
        cell.totalQty += Number(t.quantity || 0);
      } else {
        const key = (t.materialName || "Other").trim() || "Other";
        const cell = byName.get(key) || { label: key, loads: 0, totalQty: 0 };
        cell.loads += 1;
        cell.totalQty += Number(t.quantity || 0);
        byName.set(key, cell);
      }
    });
    const out = [...byId.values(), ...byName.values()].filter(
      (r) => r.loads > 0,
    );
    return out;
  }, [materials, filteredTrips]);

  const grandTotals = useMemo(() => {
    return materialSummary.reduce(
      (a, m) => {
        a.loads += m.loads;
        a.totalQty += m.totalQty;
        return a;
      },
      { loads: 0, totalQty: 0 },
    );
  }, [materialSummary]);

  const projectTitle = useMemo(() => {
    // Middle header text (previously included the business name in
    // blue). Simplified per user request to only show "Materials
    // Details Received – <Customer>" so the header doesn't repeat
    // the brand which already sits on the left.
    const base = `Materials Details Received`;
    return selectedCustomer ? `${base} – ${selectedCustomer.name}` : base;
  }, [selectedCustomer]);

  const dateRangeLabel = useMemo(
    () => `${fmtShort(window.from)} – ${fmtShort(window.to)} ${window.to.getFullYear()}`,
    [window],
  );

  const reportInput = useCallback(
    () => ({
      brandName,
      brandLogo,
      projectTitle,
      // PDF keeps its approved "DATE : dd.mm.yyyy to dd.mm.yyyy" line.
      dateRangeLabel: `DATE : ${fmtDotted(window.from)} to ${fmtDotted(window.to)}`,
      rows: rows.map((r) => ({
        dcNo: r.dcNo,
        invoiceDate: r.invoiceDate,
        customerName: r.customerName,
        itemName: r.itemName,
        uom: r.uom,
        invoiceQty: r.invoiceQty,
        receivedQty: r.receivedQty,
        rate: r.rate,
        total: r.total,
        vehicleNo: r.vehicleNo,
      })),
      totals,
      materialSummary,
      grandTotals,
      visibleColumns: colVis,
      // Signature labels/names shown at the bottom of the PDF.
      // Empty strings fall back to the built-in defaults inside the
      // PDF builder so we don't force blanks onto the page.
      signatures: {
        left: {
          label: sigs.leftLabel,
          name: sigs.leftName,
        },
        right: {
          label: sigs.rightLabel,
          name: sigs.rightName,
        },
      },
    }),
    [brandName, brandLogo, projectTitle, window, rows, totals, materialSummary, grandTotals, colVis, sigs],
  );

  const guardEmpty = (): boolean => {
    if (!selectedCustomer) {
      toast.show("Pick a customer first.", "info");
      return true;
    }
    if (rows.length === 0) {
      toast.show("No trips in this period — nothing to export.", "info");
      return true;
    }
    return false;
  };

  const onPrint = async () => {
    if (guardEmpty()) return;
    const html = buildCustomerReportHTML(reportInput());
    await sharePdf(
      html,
      docFileName(brandName, selectedCustomer!.name, "Trip-Report", window.label),
    );
  };
  const onDownloadPdf = onPrint; // same flow on both platforms

  // Build year options for the year picker (5 back + this year).
  const yearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    const out: number[] = [];
    for (let y = cur - 4; y <= cur + 1; y++) out.push(y);
    return out;
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Customer Report"
        subtitle={selectedCustomer ? `${selectedCustomer.name} · ${window.label}` : "Pick a customer"}
      />
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + 96 }}
      >
        {/* Filter card */}
        <View style={styles.filterCard}>
          <SelectRow
            testID="report-pick-customer"
            label="Customer"
            value={selectedCustomer?.name}
            placeholder="Pick a customer"
            onPress={() => setShowCustomerPicker(true)}
          />

          <Text style={styles.filterLabel}>Report Type</Text>
          <View style={styles.segment}>
            {(
              [
                { key: "monthly", label: "Monthly" },
                { key: "weekly", label: "Weekly" },
                { key: "custom", label: "Custom" },
              ] as { key: ReportKind; label: string }[]
            ).map((s) => (
              <Pressable
                key={s.key}
                testID={`report-kind-${s.key}`}
                onPress={() => setKind(s.key)}
                style={[
                  styles.segmentBtn,
                  kind === s.key && styles.segmentBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.segmentText,
                    kind === s.key && styles.segmentTextActive,
                  ]}
                >
                  {s.label}
                </Text>
              </Pressable>
            ))}
          </View>

          {kind === "monthly" ? (
            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <SelectRow
                  testID="report-month"
                  label="Month"
                  value={MONTHS[month]}
                  onPress={() => setShowMonthPicker(true)}
                />
              </View>
              <View style={{ width: spacing.sm }} />
              <View style={{ flex: 1 }}>
                <SelectRow
                  testID="report-year"
                  label="Year"
                  value={String(year)}
                  onPress={() => setShowYearPicker(true)}
                />
              </View>
            </View>
          ) : null}

          {kind === "weekly" ? (
            <>
              <DateField
                testID="report-week-anchor"
                label="Any day in the week"
                value={weekAnchor}
                onChange={setWeekAnchor}
              />
              <Text style={styles.hint}>Showing {window.label}</Text>
            </>
          ) : null}

          {kind === "custom" ? (
            <View style={styles.row2}>
              <View style={{ flex: 1 }}>
                <DateField
                  testID="report-from"
                  label="From"
                  value={fromDate}
                  onChange={setFromDate}
                />
              </View>
              <View style={{ width: spacing.sm }} />
              <View style={{ flex: 1 }}>
                <DateField
                  testID="report-to"
                  label="To"
                  value={toDate}
                  onChange={setToDate}
                />
              </View>
            </View>
          ) : null}
        </View>

        {/* Report header banner — brand name, subtitle with customer,
            and date pill. Logo lives only on the PDF export. */}
        {!selectedCustomer ? (
          <View style={styles.pickEmpty} testID="report-pick-empty">
            <Ionicons name="people-outline" size={40} color={colors.muted} />
            <Text style={styles.pickEmptyTitle}>Select a customer</Text>
            <Text style={styles.pickEmptyHint}>
              Pick a customer above to see their trip report.
            </Text>
          </View>
        ) : null}
        <View style={[styles.reportHeader, !selectedCustomer && styles.hidden]}>
          <Text style={styles.reportBrand} numberOfLines={2}>
            {brandName}
          </Text>
          <Text style={styles.reportSub} numberOfLines={2}>
            Materials Details Received{selectedCustomer ? ` – ${selectedCustomer.name}` : ""}
          </Text>
          <Text style={styles.reportDate}>{dateRangeLabel}</Text>
        </View>

        {/* Table header row with Columns + Signature toggle buttons */}
        <View style={[styles.tableTopBar, !selectedCustomer && styles.hidden]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.tableTopBarTitle}>Trip Details</Text>
            {rows.length > 0 ? (
              <Text style={styles.quickSummary} numberOfLines={1} testID="report-quick-summary">
                {grandTotals.loads} load{grandTotals.loads === 1 ? "" : "s"} · {fmtQty(totals.receivedQty)} MT
              </Text>
            ) : null}
          </View>
          <View style={styles.tableTopBarActions}>
            <Pressable
              testID="report-sig-toggle"
              onPress={() => setShowSigModal(true)}
              style={({ pressed }) => [
                styles.colsBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="create-outline" size={16} color={colors.brand} />
              <Text style={styles.colsBtnText}>Signatures</Text>
            </Pressable>
            <Pressable
              testID="report-cols-toggle"
              onPress={() => setShowColsModal(true)}
              style={({ pressed }) => [
                styles.colsBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="options-outline" size={16} color={colors.brand} />
              <Text style={styles.colsBtnText}>Columns</Text>
            </Pressable>
          </View>
        </View>

        {/* Table — horizontal scroll on phones so each column is wide
            enough to render its data without cell-wrap. Same styled
            header (blue) + yellow totals row you approved. */}
        <View style={[styles.tableWrap, !selectedCustomer && styles.hidden]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={true}>
            <View>
              <View style={styles.tHeader}>
                <THead label="S.No" w={44} align="center" />
                {colVis.dcNo ? <THead label="DC No" w={90} align="center" /> : null}
                <THead label="Invoice Date" w={110} align="center" />
                <THead label="Item" w={130} align="center" />
                <THead label="UOM" w={54} align="center" />
                {colVis.invoiceQty ? (
                  <THead label="DC Qty" w={90} align="center" />
                ) : null}
                {colVis.receivedQty ? (
                  <THead label="Rec. Qty" w={90} align="center" />
                ) : null}
                {colVis.rate ? <THead label="Rate" w={90} align="center" /> : null}
                {colVis.total ? <THead label="Total" w={100} align="center" /> : null}
                {colVis.vehicleNo ? <THead label="Vehicle No" w={120} align="center" /> : null}
              </View>
              {rows.length === 0 ? null : (
                rows.map((r, idx) => (
                  <View
                    key={r.id}
                    style={[styles.tRow, idx % 2 === 1 && styles.tRowAlt]}
                  >
                    <TCell w={44} align="center" text={String(idx + 1)} />
                    {colVis.dcNo ? (
                      <TCell w={90} align="center" text={r.dcNo || "—"} mono />
                    ) : null}
                    <TCell w={110} align="center" text={r.invoiceDate} mono />
                    <TCell w={130} align="center" text={r.itemName} />
                    <TCell w={54} align="center" text={r.uom} />
                    {colVis.invoiceQty ? (
                      <TCell
                        w={90}
                        align="center"
                        mono
                        text={fmtQty(r.invoiceQty)}
                      />
                    ) : null}
                    {colVis.receivedQty ? (
                      <TCell
                        w={90}
                        align="center"
                        mono
                        text={fmtQty(r.receivedQty)}
                      />
                    ) : null}
                    {colVis.rate ? (
                      <TCell
                        w={90}
                        align="center"
                        mono
                        text={formatCurrency(r.rate)}
                      />
                    ) : null}
                    {colVis.total ? (
                      <TCell
                        w={100}
                        align="center"
                        mono
                        text={formatCurrency(r.total)}
                      />
                    ) : null}
                    {colVis.vehicleNo ? (
                      <TCell w={120} align="center" text={r.vehicleNo || "—"} mono />
                    ) : null}
                  </View>
                ))
              )}
              {rows.length > 0 && (colVis.invoiceQty || colVis.receivedQty || colVis.total) ? (
                <View style={[styles.tRow, styles.tRowTotal]}>
                  {/* Empty leading cells so the TOTAL word sits right
                      before the quantity columns and each border
                      aligns with the header cells above. */}
                  <TCell w={44} align="center" text="" />
                  {colVis.dcNo ? <TCell w={90} align="center" text="" /> : null}
                  <TCell w={110} align="center" text="" />
                  <TCell w={130} align="center" text="" />
                  <TCell w={54} align="center" text="TOTAL" weight="800" />
                  {colVis.invoiceQty ? (
                    <TCell
                      w={90}
                      align="center"
                      mono
                      weight="800"
                      text={fmtQty(totals.invoiceQty)}
                    />
                  ) : null}
                  {colVis.receivedQty ? (
                    <TCell
                      w={90}
                      align="center"
                      mono
                      weight="800"
                      text={fmtQty(totals.receivedQty)}
                    />
                  ) : null}
                  {colVis.rate ? <TCell w={90} align="center" text="" /> : null}
                  {colVis.total ? (
                    <TCell
                      w={100}
                      align="center"
                      mono
                      weight="800"
                      text={formatCurrency(totals.total)}
                    />
                  ) : null}
                  {colVis.vehicleNo ? <TCell w={120} align="center" text="" /> : null}
                </View>
              ) : null}
            </View>
          </ScrollView>
          {rows.length === 0 ? (
            <View style={styles.emptyRow} testID="report-empty">
              <Text style={styles.emptyText}>No trips for this customer in the selected period.</Text>
            </View>
          ) : null}
          {rows.length > 0 ? (
            <Text style={styles.scrollHint}>
              ← Swipe left/right to see all columns →
            </Text>
          ) : null}
        </View>

        {/* Material summary */}
        {rows.length > 0 ? (
          <View style={styles.summaryWrap}>
            <Text style={styles.summaryHeading}>Material-wise Summary</Text>
            <View style={styles.summaryHeader}>
              <SumCell text="Material" flex={1.5} align="center" bold />
              <SumCell text="No. of Loads" flex={1} align="center" bold />
              <SumCell text="Received Qty" flex={1.2} align="center" bold />
            </View>
            {materialSummary.map((m, idx) => (
              <View
                key={m.label + idx}
                style={[styles.summaryRow, idx % 2 === 1 && styles.tRowAlt]}
              >
                <SumCell text={m.label} flex={1.5} align="center" />
                <SumCell text={String(m.loads)} flex={1} align="center" mono />
                <SumCell text={fmtQty(m.totalQty)} flex={1.2} align="center" mono />
              </View>
            ))}
            <View style={[styles.summaryRow, styles.tRowTotal]}>
              <SumCell text="GRAND TOTAL" flex={1.5} align="center" bold />
              <SumCell text={String(grandTotals.loads)} flex={1} align="center" mono bold />
              <SumCell text={fmtQty(grandTotals.totalQty)} flex={1.2} align="center" mono bold />
            </View>
          </View>
        ) : null}
      </ScrollView>

      {/* Action bar */}
      <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
        <Pressable
          testID="report-print"
          onPress={onPrint}
          style={({ pressed }) => [styles.footerBtn, styles.footerBtnOutline, pressed && { opacity: 0.9 }]}
        >
          <Ionicons name="print-outline" size={18} color={colors.brand} />
          <Text style={[styles.footerBtnText, { color: colors.brand }]}>Print</Text>
        </Pressable>
        <View style={{ width: spacing.sm }} />
        <Pressable
          testID="report-download-pdf"
          onPress={onDownloadPdf}
          style={({ pressed }) => [
            styles.footerBtn,
            pressed && { opacity: 0.9 },
          ]}
        >
          <Ionicons name="download-outline" size={18} color="#FFFFFF" />
          <Text style={styles.footerBtnText}>PDF</Text>
        </Pressable>
      </View>

      {/* Modals */}
      <PickerModal
        visible={showCustomerPicker}
        onClose={() => setShowCustomerPicker(false)}
        title="Pick Customer"
        emptyText="No customers yet"
        options={customers.map((c) => ({
          id: c.id,
          label: c.name,
          badge: customerBadge(c) || undefined,
        }))}
        onSelect={(id) => {
          setCustomerId(id);
          setShowCustomerPicker(false);
        }}
        onAddNew={() => {
          setShowCustomerPicker(false);
          router.push("/add-customer");
        }}
        testID="picker-customer"
      />
      <PickerModal
        visible={showMonthPicker}
        onClose={() => setShowMonthPicker(false)}
        title="Pick Month"
        options={MONTHS.map((m, i) => ({ id: String(i), label: m }))}
        onSelect={(id) => {
          setMonth(parseInt(id, 10));
          setShowMonthPicker(false);
        }}
        testID="picker-month"
      />
      <PickerModal
        visible={showYearPicker}
        onClose={() => setShowYearPicker(false)}
        title="Pick Year"
        options={yearOptions.map((y) => ({ id: String(y), label: String(y) }))}
        onSelect={(id) => {
          setYear(parseInt(id, 10));
          setShowYearPicker(false);
        }}
        testID="picker-year"
      />

      {/* Columns visibility modal */}
      <Modal
        statusBarTranslucent
        navigationBarTranslucent
        visible={showColsModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowColsModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowColsModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Ionicons name="options" size={18} color={colors.brandPrimary} />
              <Text style={styles.modalTitle}>Column Visibility</Text>
            </View>
            <Text style={styles.modalHint}>
              Toggle which columns appear on-screen and in the PDF export.
            </Text>
            {TOGGLEABLE_COLS.map((c) => (
              <View key={c.key} style={styles.toggleRow}>
                <Text style={styles.toggleLabel}>{c.label}</Text>
                <Switch
                  testID={`col-toggle-${c.key}`}
                  value={colVis[c.key]}
                  onValueChange={() => toggleCol(c.key)}
                  trackColor={{ false: "#CBD5E1", true: colors.brandPrimary }}
                  thumbColor={"#FFFFFF"}
                />
              </View>
            ))}
            <Pressable
              testID="col-modal-close"
              onPress={() => setShowColsModal(false)}
              style={({ pressed }) => [
                styles.modalDoneBtn,
                pressed && { opacity: 0.9 },
              ]}
            >
              <Text style={styles.modalDoneText}>Done</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      {/* Signature Names modal — lets the admin customise the two
          labels/names printed under the signature lines at the
          bottom of the PDF (e.g. "Driver / John", "Accountant / MS"). */}
      <Modal
        avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
        visible={showSigModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSigModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowSigModal(false)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Ionicons name="create" size={18} color={colors.brandPrimary} />
              <Text style={styles.modalTitle}>Signature Names</Text>
            </View>
            <Text style={styles.modalHint}>
              These show under the signature lines on the PDF. Leave the name
              blank to only show the role label.
            </Text>
            <Text style={styles.sigSection}>Left Signature</Text>
            <Field
              testID="sig-left-label"
              label="Role / Label"
              value={sigs.leftLabel}
              onChangeText={(v) => setSigField("leftLabel", v)}
              placeholder="Prepared by"
              maxLength={40}
            />
            <Field
              testID="sig-left-name"
              label="Name (optional)"
              value={sigs.leftName}
              onChangeText={(v) => setSigField("leftName", v)}
              placeholder="Enter Name"
              maxLength={60}
            />
            <Text style={styles.sigSection}>Right Signature</Text>
            <Field
              testID="sig-right-label"
              label="Role / Label"
              value={sigs.rightLabel}
              onChangeText={(v) => setSigField("rightLabel", v)}
              placeholder="Received by"
              maxLength={40}
            />
            <Field
              testID="sig-right-name"
              label="Name (optional)"
              value={sigs.rightName}
              onChangeText={(v) => setSigField("rightName", v)}
              placeholder="Enter Name"
              maxLength={60}
            />
            <View style={styles.sigActionsRow}>
              <Pressable
                testID="sig-modal-reset"
                onPress={resetSigs}
                style={({ pressed }) => [
                  styles.sigResetBtn,
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.sigResetText}>Reset</Text>
              </Pressable>
              <View style={{ width: spacing.sm }} />
              <Pressable
                testID="sig-modal-close"
                onPress={() => setShowSigModal(false)}
                style={({ pressed }) => [
                  styles.modalDoneBtn,
                  { flex: 1 },
                  pressed && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.modalDoneText}>Done</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

// --- Small in-file components ---
function THead({
  label,
  w,
  align,
}: {
  label: string;
  w: number;
  align?: "left" | "right" | "center";
}) {
  return (
    <View style={[styles.thCell, { width: w }]}>
      <Text
        style={[
          styles.thText,
          align === "right" && { textAlign: "right" },
          align === "center" && { textAlign: "center" },
        ]}
        numberOfLines={2}
      >
        {label}
      </Text>
    </View>
  );
}

function TCell({
  w,
  text,
  align,
  mono,
  weight,
}: {
  w: number;
  text: string;
  align?: "left" | "right" | "center";
  mono?: boolean;
  weight?: "400" | "600" | "700" | "800";
}) {
  return (
    <View style={[styles.tdCell, { width: w }]}>
      <Text
        style={[
          styles.tdText,
          mono && { fontFamily: monoFont },
          align === "right" && { textAlign: "right" },
          align === "center" && { textAlign: "center" },
          weight && { fontWeight: weight },
        ]}
        numberOfLines={2}
      >
        {text}
      </Text>
    </View>
  );
}

function SumCell({
  flex,
  text,
  align,
  bold,
  mono,
}: {
  flex: number;
  text: string;
  align?: "left" | "right" | "center";
  bold?: boolean;
  mono?: boolean;
}) {
  return (
    <View style={[styles.tdCell, { flex }]}>
      <Text
        style={[
          styles.tdText,
          mono && { fontFamily: monoFont },
          align === "right" && { textAlign: "right" },
          align === "center" && { textAlign: "center" },
          bold && { fontWeight: "800" },
        ]}
      >
        {text}
      </Text>
    </View>
  );
}

// Suppress unused-import warning for Linking (kept for future WhatsApp
// direct-open path).
void Linking;

const styles = StyleSheet.create({
  filterCard: {
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  filterLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.onSurfaceSecondary,
    marginBottom: 6,
    marginTop: spacing.sm,
  },
  hint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: -6,
    marginBottom: spacing.sm,
  },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 10,
    padding: 4,
    marginBottom: spacing.md,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: colors.brand,
  },
  segmentText: {
    fontWeight: "700",
    fontSize: 13,
    color: colors.muted,
  },
  segmentTextActive: {
    color: "#FFFFFF",
  },
  row2: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  hidden: { display: "none" },
  pickEmpty: {
    alignItems: "center",
    padding: spacing.xl,
    marginTop: spacing.md,
    marginHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    gap: 4,
  },
  pickEmptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  pickEmptyHint: { fontSize: 12, color: colors.muted, textAlign: "center" },
  reportHeader: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingVertical: spacing.md + 4,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 14,
    alignItems: "center",
  },
  reportBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    flexWrap: "wrap",
  },
  reportLogo: {
    width: 56,
    height: 56,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
  },
  reportBrand: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.brand,
    textAlign: "center",
    letterSpacing: 0.3,
  },
  reportSub: {
    marginTop: 4,
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
    textAlign: "center",
  },
  reportDate: {
    marginTop: 4,
    fontSize: 12,
    fontWeight: "500",
    color: colors.muted,
    textAlign: "center",
  },
  tableWrap: {
    marginTop: spacing.sm,
    marginHorizontal: spacing.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#94A3B8",
    borderRadius: 12,
    overflow: "hidden",
  },
  tableTopBar: {
    marginTop: spacing.md,
    marginHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  tableTopBarActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  tableTopBarTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  colsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 36,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  colsBtnText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.brand,
  },
  quickSummary: { fontSize: 12, fontWeight: "600", color: colors.onSurface, marginTop: 2 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: spacing.md,
  },
  modalCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.onSurface,
  },
  modalHint: {
    fontSize: 12,
    color: colors.muted,
    marginBottom: spacing.sm,
  },
  toggleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  toggleLabel: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.onSurface,
    flex: 1,
    paddingRight: spacing.sm,
  },
  modalDoneBtn: {
    marginTop: spacing.md,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
  },
  modalDoneText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
    letterSpacing: 0.3,
  },
  sigSection: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.sm,
    marginBottom: 6,
  },
  sigActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.md,
  },
  sigResetBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  sigResetText: {
    color: colors.onSurface,
    fontWeight: "700",
    fontSize: 14,
  },
  cardsWrap: {
    marginTop: spacing.md,
    marginHorizontal: spacing.md,
    gap: spacing.sm,
  },
  tripCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: "#D1D5DB",
    borderRadius: 12,
    overflow: "hidden",
  },
  emptyCard: {
    padding: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  tripCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: "#DBEAFE",
    borderBottomWidth: 1,
    borderBottomColor: "#D1D5DB",
  },
  snoBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#1E3A8A",
    alignItems: "center",
    justifyContent: "center",
  },
  snoText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 13,
  },
  tripDcNo: {
    fontSize: 15,
    fontWeight: "800",
    color: "#0F172A",
    fontVariant: ["tabular-nums"],
  },
  tripDate: {
    fontSize: 13,
    fontWeight: "700",
    color: "#0F172A",
    fontVariant: ["tabular-nums"],
  },
  tripCardBody: {
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: 6,
  },
  tripFieldRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  tripFieldLabel: {
    width: 72,
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  tripFieldValue: {
    flex: 1,
    fontSize: 13,
    color: "#0F172A",
    fontWeight: "600",
  },
  qtyRow: {
    flexDirection: "row",
    gap: spacing.sm,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
    paddingTop: 8,
  },
  qtyCell: {
    flex: 1,
  },
  qtyLabel: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  qtyValue: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
    fontFamily: monoFont,
    marginTop: 2,
  },
  qtyUom: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  tripCardTotal: {
    backgroundColor: "#FEF08A",
    borderColor: "#F5D74A",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: "900",
    color: "#0F172A",
    letterSpacing: 0.6,
  },
  tHeader: {
    flexDirection: "row",
    backgroundColor: "#DBEAFE",
    borderTopWidth: 1,
    borderTopColor: "#94A3B8",
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
  },
  thCell: {
    borderRightWidth: 1,
    borderRightColor: "#94A3B8",
    borderLeftWidth: 1,
    borderLeftColor: "#94A3B8",
    marginRight: -1,
    paddingVertical: 6,
    paddingHorizontal: 4,
    minWidth: 0,
    justifyContent: "center",
    alignItems: "center",
  },
  thText: {
    fontSize: 10,
    fontWeight: "800",
    color: "#1E293B",
    textTransform: "uppercase",
    letterSpacing: 0.4,
    textAlign: "center",
  },
  tRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
    minHeight: 30,
    alignItems: "stretch",
  },
  tRowAlt: {
    backgroundColor: "#FFFFFF",
  },
  tRowTotal: {
    backgroundColor: colors.surfaceTertiary,
  },
  tdCell: {
    borderRightWidth: 1,
    borderRightColor: "#94A3B8",
    borderLeftWidth: 1,
    borderLeftColor: "#94A3B8",
    marginRight: -1,
    paddingVertical: 4,
    paddingHorizontal: 4,
    justifyContent: "center",
    alignItems: "center",
    minWidth: 0,
  },
  tdText: {
    fontSize: 12,
    color: "#111",
    textAlign: "center",
  },
  scrollHint: {
    fontSize: 11,
    color: colors.muted,
    textAlign: "center",
    paddingVertical: 6,
    backgroundColor: "#F8FAFC",
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB",
  },
  emptyRow: {
    padding: spacing.lg,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: {
    color: colors.muted,
    fontSize: 13,
    textAlign: "center",
  },
  summaryWrap: {
    marginTop: spacing.md,
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
    backgroundColor: colors.surface,
    borderColor: "#94A3B8",
    borderWidth: 1,
    borderRadius: 12,
    overflow: "hidden",
  },
  summaryHeading: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.brand,
    padding: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
    backgroundColor: colors.brandTertiary,
  },
  summaryHeader: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
  },
  summaryRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#94A3B8",
    minHeight: 32,
    alignItems: "stretch",
  },
  footer: {
    flexDirection: "row",
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  footerBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brand,
    height: 48,
    borderRadius: 10,
  },
  footerBtnOutline: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.brand,
  },
  footerBtnText: {
    color: "#FFFFFF",
    fontWeight: "700",
    fontSize: 14,
  },
});
