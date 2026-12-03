import { useLoadingPopup } from "../../src/globalLoading";
import { fmtDate } from "../../src/dateFormat";
import { customerBadge } from "../../src/gstin";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../../src/AppText";
import { useSafeAreaInsets } from "../../src/safeArea";
import { LinearGradient } from "expo-linear-gradient";
import Ionicons from "@react-native-vector-icons/ionicons";
import {
  directInvoices,
  formatCurrency,
  getDailyPnL,
  invoiceAsPnlRow,
  invoiceRevenue,
  listCustomers,
  listDrivers,
  listBhattas,
  listExpenses,
  listMaterials,
  listPayments,
  listPublishedTrips,
  listQuotes,
  listVehicles,
  listCreditNotes,
  creditNotesForPnL,
  getMyAdminScope,
} from "../../src/store";
import { apiGetBusinessSettings } from "../../src/api";
import { ownerBrandName } from "../../src/bizDetails";
import type { DayPnL } from "../../src/store";
import type {
  CreditNote,
  Customer,
  Driver,
  DriverBhatta,
  Expense,
  Material,
  QuoteRecord,
  Trip,
  Vehicle,
} from "../../src/types";
import { ScreenHeader } from "../../src/ScreenHeader";
import { DateField } from "../../src/DateField";
import { colors, monoFont, radius, spacing } from "../../src/theme";
import {
  buildBusinessReportHTML,
  buildFilteredPnLHTML,
  docFileName,
  reportPeriod,
  sharePdf,
} from "../../src/pdf";
import { useToast } from "../../src/Toast";
import { useAuth } from "../../src/auth";
import { useSyncedLoader } from "../../src/sync";
import { ListSkeleton } from "../../src/ListSkeleton";
import { ActionSheet } from "../../src/ActionSheet";
import { PickerModal } from "../../src/Picker";

/** Business Profile → PDF header (best-effort; offline falls back to the
 *  signed-in user's business name). */
async function loadReportBiz(): Promise<{ name: string; address?: string; phone?: string; gstin?: string }> {
  try {
    const s: any = await apiGetBusinessSettings(await getMyAdminScope());
    return {
      name: await ownerBrandName(s?.businessName),
      address: s?.address || "",
      phone: s?.phone || "",
      gstin: s?.gstin || "",
    };
  } catch {
    return { name: await ownerBrandName() };
  }
}

/** Last 24 months, newest first, as month-picker options. */
function pastMonthOptions(): { id: string; label: string }[] {
  const now = new Date();
  return Array.from({ length: 24 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return {
      id: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) + (i === 0 ? " (this month)" : ""),
    };
  });
}

type Range = "today" | "yesterday" | "mtd" | "prevMonth" | "all" | "custom";
type Custom = { from: Date; to: Date } | null;

/** Inclusive [start, end) local-time window for a range chip. */
function rangeWindow(
  r: Range,
  custom: Custom = null,
  now = new Date(),
): { start: Date | null; end: Date | null } {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  switch (r) {
    case "today":
      return { start: new Date(y, m, d), end: new Date(y, m, d + 1) };
    case "yesterday":
      return { start: new Date(y, m, d - 1), end: new Date(y, m, d) };
    case "mtd":
      return { start: new Date(y, m, 1), end: new Date(y, m, d + 1) };
    case "prevMonth":
      return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
    case "all":
      return { start: null, end: null };
    case "custom":
      return custom
        ? { start: custom.from, end: new Date(custom.to.getFullYear(), custom.to.getMonth(), custom.to.getDate() + 1) }
        : { start: null, end: null };
  }
}

function formatDayLabel(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return d ? fmtDate(dt) : key;
}

export default function PnLScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { user: me } = useAuth();
  // Business name for automatic PDF file naming (client request, Oct 2026).
  const bizName = (me?.businessName || me?.name || "").trim() || undefined;
  const [days, setDays] = useState<DayPnL[]>([]);
  const [range, setRange] = useState<Range>("mtd");
  const [busyReport, setBusyReport] = useState(false);
  const [monthPickerOpen, setMonthPickerOpen] = useState(false);
  // Custom date range (DD-MM-YYYY strings while editing in the sheet).
  const [custom, setCustom] = useState<Custom>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const segRef = useRef<ScrollView>(null);
  const [draftFrom, setDraftFrom] = useState("");
  const [draftTo, setDraftTo] = useState("");
  const openCustom = () => {
    const now = new Date();
    const f = custom?.from || new Date(now.getFullYear(), now.getMonth(), 1);
    const t = custom?.to || now;
    setDraftFrom(ddmmyyyy(f));
    setDraftTo(ddmmyyyy(t));
    setCustomOpen(true);
  };
  const applyCustom = () => {
    const f = parseDdmmyyyy(draftFrom);
    const t = parseDdmmyyyy(draftTo);
    if (!f || !t) return toast.show("Pick both From and To dates", "error");
    if (f > t) return toast.show("From date must be before To date", "error");
    setCustom({ from: f, to: t });
    setRange("custom");
    setCustomOpen(false);
    setTimeout(() => segRef.current?.scrollToEnd({ animated: true }), 80);
  };
  const labelFor = (r: Range) =>
    r === "custom" && custom ? `${fmtDate(custom.from)} – ${fmtDate(custom.to)}` : rangeChipLabel(r);
  const monthOptions = useMemo(() => pastMonthOptions(), []);
  useLoadingPopup(busyReport, "Generating PDF...");
  // Raw source data for on-the-fly Filter By re-aggregation.
  const [rawTrips, setRawTrips] = useState<Trip[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [rawBhattas, setRawBhattas] = useState<DriverBhatta[]>([]);
  // Filter By state — single-select per dimension, `null` = off.
  const [filterCustomerId, setFilterCustomerId] = useState<string | null>(null);
  const [filterMaterialId, setFilterMaterialId] = useState<string | null>(null);
  const [filterVehicleId, setFilterVehicleId] = useState<string | null>(null);
  const [filterDriverId, setFilterDriverId] = useState<string | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  // Direct GST invoices (Create Bill) — counted as revenue in P&L.
  const [directInv, setDirectInv] = useState<QuoteRecord[]>([]);
  const [pnlCns, setPnlCns] = useState<CreditNote[]>([]);
  const [filterPicker, setFilterPicker] = useState<
    "customer" | "material" | "vehicle" | "driver" | null
  >(null);

  // True only after the FIRST data fetch completes — keeps skeletons
  // up and empty states hidden while the backend/local load runs.
  const [firstLoadDone, setFirstLoadDone] = useState(false);

  const load = useCallback(async () => {
    const [d, t, _e, cs, ms, vs, ds, bs, qs] = await Promise.all([
      getDailyPnL(),
      listPublishedTrips(),
      listExpenses(),
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listBhattas(),
      listQuotes(),
    ]);
    setDays(d);
    setRawTrips(t);
    setDirectInv(directInvoices(qs, t));
    setPnlCns(creditNotesForPnL(await listCreditNotes(), qs));
    setCustomers(cs);
    setMaterials(ms);
    setVehicles(vs);
    setDrivers(ds);
    setRawBhattas(bs);
    // _e is fetched to keep the data warm for future features but
    // currently P&L uses the pre-aggregated `days` for expenses.
    void _e;
    setFirstLoadDone(true);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  // Live multi-device sync: P&L totals rebuild on every server change
  // (a payment on Device 2 must immediately update P&L on Device 1).
  useSyncedLoader(load);

  const buildReportInputs = useCallback(async (monthKey: string) => {
    const [trips, payments, expenses, customers, materials, vehicles, drivers, bhattas, quotes] =
      await Promise.all([
        listPublishedTrips(),
        listPayments(),
        listExpenses(),
        listCustomers(),
        listMaterials(),
        listVehicles(),
        listDrivers(),
        listBhattas(),
        listQuotes(),
      ]);
    // Fold bhatta into the report's expense table as pseudo expense rows so
    // the PDF total matches the on-screen P&L (which counts driver_bhattas).
    const bhattaExpenses: Expense[] = bhattas.map((b) => {
      const dName = drivers.find((d) => d.id === b.driverId)?.name || "Driver";
      const bits = [
        dName,
        b.tripLabel,
        b.note,
        b.status === "paid" ? "Paid" : "Pending",
      ].filter(Boolean);
      return {
        id: `bhatta:${b.id}`,
        adminId: b.adminId ?? null,
        date: b.date,
        category: "Driver Bhatta",
        amount: Number(b.amount) || 0,
        note: bits.join(" · "),
        driverId: b.driverId,
        paymentSource: "admin_paid",
        createdAt: b.createdAt || new Date().toISOString(),
      };
    });
    const creditNotes = creditNotesForPnL(await listCreditNotes(), quotes)
      .filter((c) => (c.date || "").startsWith(monthKey))
      .reduce((sum, c) => sum + (Number(c.subTotal) || 0), 0);
    return {
      business: await loadReportBiz(),
      creditNotes,
      monthKey,
      // Direct GST invoices ride along as rows so the PDF matches the screen.
      trips: [...trips, ...directInvoices(quotes, trips).map(invoiceAsPnlRow)],
      payments,
      expenses: [...expenses, ...bhattaExpenses],
      customers,
      materials,
      vehicles,
      drivers,
    };
  }, []);

  const openReportPdf = useCallback(async (monthKey: string) => {
    setBusyReport(true);
    try {
      const inputs = await buildReportInputs(monthKey);
      const html = buildBusinessReportHTML(inputs);
      await sharePdf(html, docFileName(bizName, "Business-Report", monthKey));
    } catch (e: any) {
      toast.show(e?.message || "Failed to open report", "error");
    } finally {
      setBusyReport(false);
    }
  }, [buildReportInputs, toast, bizName]);

  /**
   * Build a PDF that mirrors the on-screen P&L filters — same trip
   * scope + same date range. Trips that pass the current filter (and
   * fall inside the selected Today / Yesterday / MTD / Previous month /
   * All window) are listed
   * with per-trip revenue, cost and profit. Called from the "PDF"
   * button that appears in the applied-filters row.
   */
  const openFilteredPdf = useCallback(async () => {
    setBusyReport(true);
    try {
      // Reuse the same date-window logic used for on-screen filtered
      // days so the PDF matches exactly what the user is looking at.
      const { start, end } = rangeWindow(range, custom);
      const scoped = rawTrips.filter((t) => {
        if (filterCustomerId && t.customerId !== filterCustomerId) return false;
        if (filterMaterialId && t.materialId !== filterMaterialId) return false;
        if (filterVehicleId && t.vehicleId !== filterVehicleId) return false;
        if (filterDriverId && t.driverId !== filterDriverId) return false;
        if (start && end) {
          const td = new Date(t.date);
          if (isNaN(td.getTime()) || td < start || td >= end) return false;
        }
        return true;
      });
      // Direct GST invoices: customer-only filter, same as the screen.
      if (!filterMaterialId && !filterVehicleId && !filterDriverId) {
        for (const q of directInv) {
          if (filterCustomerId && q.customerId !== filterCustomerId) continue;
          const row = invoiceAsPnlRow(q);
          const td = new Date(row.date);
          if (start && end && (td < start || td >= end)) continue;
          scoped.push(row);
        }
      }
      const inWin = (iso: string) => {
        const td = new Date(iso);
        return !start || !end || (td >= start && td < end);
      };
      const tripOnly = !filterMaterialId && !filterVehicleId && !filterDriverId;
      const creditNotes = tripOnly
        ? pnlCns
            .filter((c) => (!filterCustomerId || c.customerId === filterCustomerId) && inWin(`${c.date.slice(0, 10)}T00:00:00`))
            .reduce((sum, c) => sum + (Number(c.subTotal) || 0), 0)
        : 0;
      const onlyDriver = !!filterDriverId && !filterCustomerId && !filterMaterialId && !filterVehicleId;
      const expenses = onlyDriver
        ? rawBhattas
            .filter((b) => b.driverId === filterDriverId && inWin(`${b.date}T00:00:00`))
            .map((b) => ({
              date: `${b.date}T00:00:00`,
              category: "Driver Bhatta",
              note: [b.tripLabel, b.note, b.status === "paid" ? "Paid" : "Pending"].filter(Boolean).join(" · "),
              amount: Number(b.amount) || 0,
            }))
        : [];
      const html = buildFilteredPnLHTML({
        business: await loadReportBiz(),
        period: start && end ? reportPeriod(start, new Date(end.getTime() - 86400000)) : undefined,
        creditNotes,
        expenses,
        rangeLabel: range === "custom" ? "Custom range" : rangeLabel(range),
        filters: {
          customer:
            (filterCustomerId &&
              customers.find((c) => c.id === filterCustomerId)?.name) ||
            undefined,
          material:
            (filterMaterialId &&
              materials.find((m) => m.id === filterMaterialId)?.name) ||
            undefined,
          vehicle:
            (filterVehicleId &&
              vehicles.find((v) => v.id === filterVehicleId)?.number) ||
            undefined,
          driver:
            (filterDriverId &&
              drivers.find((d) => d.id === filterDriverId)?.name) ||
            undefined,
        },
        trips: scoped,
        customers,
        materials,
        vehicles,
        drivers,
      });
      const bits: string[] = [];
      if (filterCustomerId)
        bits.push(
          customers.find((c) => c.id === filterCustomerId)?.name || "customer",
        );
      if (filterVehicleId)
        bits.push(
          vehicles.find((v) => v.id === filterVehicleId)?.number || "vehicle",
        );
      const name = bits.length ? bits.join("-") : "filtered";
      await sharePdf(html, docFileName(bizName, "PnL", name));
    } catch (e: any) {
      toast.show(e?.message || "Failed to open filtered PDF", "error");
    } finally {
      setBusyReport(false);
    }
  }, [
    range,
    custom,
    rawTrips,
    directInv,
    pnlCns,
    rawBhattas,
    filterCustomerId,
    filterMaterialId,
    filterVehicleId,
    filterDriverId,
    customers,
    materials,
    vehicles,
    drivers,
    toast,
    bizName,
  ]);

  // Rebuild daily P&L from raw trips + expenses when any filter is on;
  // otherwise use the pre-aggregated `days` from getDailyPnL (fast path).
  const anyFilterActive = !!(
    filterCustomerId ||
    filterMaterialId ||
    filterVehicleId ||
    filterDriverId
  );
  const daysScoped = useMemo(() => {
    if (!anyFilterActive) return days;
    // Filter trips first
    const trips = rawTrips.filter((t) => {
      if (filterCustomerId && t.customerId !== filterCustomerId) return false;
      if (filterMaterialId && t.materialId !== filterMaterialId) return false;
      if (filterVehicleId && t.vehicleId !== filterVehicleId) return false;
      if (filterDriverId && t.driverId !== filterDriverId) return false;
      return true;
    });
    // Aggregate mimicking store.getDailyPnL logic. Generic expenses aren't
    // tied to trip filters so they stay suppressed; driver bhatta is the
    // exception and is included only when the driver filter alone is active.
    const map = new Map<string, DayPnL>();
    const ensure = (key: string) => {
      if (!map.has(key)) {
        map.set(key, {
          date: key,
          revenue: 0,
          cogs: 0,
          grossProfit: 0,
          expenses: 0,
          netProfit: 0,
          tripCount: 0,
        });
      }
      return map.get(key)!;
    };
    const toKey = (iso: string) => {
      const d = new Date(iso);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${y}-${m}-${day}`;
    };
    for (const t of trips) {
      const day = ensure(toKey(t.date));
      day.revenue += Number(t.amount) || 0;
      if (t.purchaseQuantity != null && t.purchaseRate != null) {
        day.cogs += Number(t.purchaseQuantity) * Number(t.purchaseRate);
      } else if (t.costPerUnit && t.quantity) {
        day.cogs += Number(t.costPerUnit) * Number(t.quantity);
      }
      day.tripCount += 1;
    }
    // Direct GST invoices carry a customer but no material/vehicle/driver
    // ids — they follow a customer-only filter, and drop out otherwise.
    if (!filterMaterialId && !filterVehicleId && !filterDriverId) {
      for (const q of directInv) {
        if (filterCustomerId && q.customerId !== filterCustomerId) continue;
        const day = ensure(q.date.slice(0, 10));
        day.revenue += invoiceRevenue(q);
        day.tripCount += q.items?.length || 0;
      }
      // Credit notes reduce revenue on their own date.
      for (const c of pnlCns) {
        if (filterCustomerId && c.customerId !== filterCustomerId) continue;
        ensure(c.date.slice(0, 10)).revenue -= Number(c.subTotal) || 0;
      }
    }
    // Bhatta is driver-linked: when the ONLY active filter is a driver, keep
    // that driver's bhatta in the expense column. With customer/material/
    // vehicle filters it stays suppressed (it is not attributable to those).
    const onlyDriverFilter =
      !!filterDriverId && !filterCustomerId && !filterMaterialId && !filterVehicleId;
    if (onlyDriverFilter) {
      for (const b of rawBhattas) {
        if (b.driverId !== filterDriverId) continue;
        const day = ensure(toKey(b.date + "T00:00:00"));
        day.expenses += Number(b.amount) || 0;
      }
    }
    for (const day of map.values()) {
      day.grossProfit = day.revenue - day.cogs;
      day.netProfit = day.grossProfit - day.expenses;
    }
    return [...map.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
  }, [
    anyFilterActive,
    days,
    rawTrips,
    rawBhattas,
    directInv,
    pnlCns,
    filterCustomerId,
    filterMaterialId,
    filterVehicleId,
    filterDriverId,
  ]);

  const filtered = useMemo(() => {
    const { start, end } = rangeWindow(range, custom);
    if (!start || !end) return daysScoped;
    return daysScoped.filter((d) => {
      const t = new Date(d.date + "T00:00:00");
      return t >= start && t < end;
    });
  }, [daysScoped, range, custom]);

  /** Credit notes inside the range (scoped like direct invoices). */
  const rangeCredit = useMemo(() => {
    if (filterMaterialId || filterVehicleId || filterDriverId) return 0;
    const { start, end } = rangeWindow(range, custom);
    return pnlCns
      .filter((c) => !filterCustomerId || c.customerId === filterCustomerId)
      .filter((c) => {
        if (!start || !end) return true;
        const t = new Date(c.date.slice(0, 10) + "T00:00:00");
        return t >= start && t < end;
      })
      .reduce((s, c) => s + (Number(c.subTotal) || 0), 0);
  }, [pnlCns, range, custom, filterCustomerId, filterMaterialId, filterVehicleId, filterDriverId]);

  const rangeTotals = useMemo(() => {
    return filtered.reduce(
      (acc, d) => ({
        revenue: acc.revenue + d.revenue,
        cogs: acc.cogs + d.cogs,
        grossProfit: acc.grossProfit + d.grossProfit,
        expenses: acc.expenses + d.expenses,
        netProfit: acc.netProfit + d.netProfit,
      }),
      { revenue: 0, cogs: 0, grossProfit: 0, expenses: 0, netProfit: 0 },
    );
  }, [filtered]);

  const maxAbs = useMemo(() => {
    if (filtered.length === 0) return 1;
    return Math.max(
      ...filtered.map((d) => Math.max(Math.abs(d.netProfit), d.revenue, d.expenses)),
      1,
    );
  }, [filtered]);

  const isPositive = rangeTotals.netProfit >= 0;

  const activeFilterCount =
    (filterCustomerId ? 1 : 0) +
    (filterMaterialId ? 1 : 0) +
    (filterVehicleId ? 1 : 0) +
    (filterDriverId ? 1 : 0);
  const resetFilters = useCallback(() => {
    setFilterCustomerId(null);
    setFilterMaterialId(null);
    setFilterVehicleId(null);
    setFilterDriverId(null);
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title="Profit & Loss"
        subtitle={range === "custom" ? "Custom range" : range === "all" ? "All time" : rangeChipLabel(range)}
        noBack
        variant="main"
        right={
          <Pressable
            testID="pnl-add-expense-btn"
            onPress={() => router.push("/add-expense")}
            style={styles.headerCta}
            hitSlop={8}
          >
            <Text style={styles.headerCtaText}>+ Expense</Text>
          </Pressable>
        }
      />

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xl }}>
        {/* Period selector — top of page so changing it updates the
            numbers right below (no scroll back up). */}
        <ScrollView
          ref={segRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.segScroll}
          contentContainerStyle={styles.segWrap}
        >
          {(["today", "yesterday", "mtd", "prevMonth", "all", "custom"] as Range[]).map((r) => (
            <Pressable
              key={r}
              testID={`pnl-range-${r}`}
              onPress={() => (r === "custom" ? openCustom() : setRange(r))}
              style={[styles.seg, range === r && styles.segOn]}
            >
              {r === "custom" ? (
                <Ionicons
                  name="calendar-outline"
                  size={13}
                  color={range === r ? colors.onBrandPrimary : colors.onSurfaceSecondary}
                  style={{ marginRight: 4 }}
                />
              ) : null}
              <Text style={[styles.segText, range === r && styles.segTextOn]} numberOfLines={1}>
                {r === "custom" && range !== "custom" ? "Custom" : labelFor(r)}
              </Text>
            </Pressable>
          ))}
        </ScrollView>

        {/* Hero net profit card */}
        <LinearGradient
          colors={
            isPositive
              ? ["#166534", "#16A34A"]
              : ["#7F1D1D", "#DC2626"]
          }
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          {/* Brand accent: short Tipper-Yellow bar on the one summary card. */}
          <View style={styles.heroAccent} />
          <Text style={styles.heroLabel}>
            Net {isPositive ? "Profit" : "Loss"} · {labelFor(range)}
          </Text>
          <View style={styles.heroValueRow}>
            <Text testID="pnl-net-profit" style={styles.heroValue}>
              {formatCurrency(Math.abs(rangeTotals.netProfit))}
            </Text>
            {rangeTotals.revenue > 0 ? (
              <View style={styles.marginChip} testID="pnl-margin">
                <Text style={styles.marginChipText}>
                  {Math.round((rangeTotals.netProfit / rangeTotals.revenue) * 100)}% margin
                </Text>
              </View>
            ) : null}
          </View>
          {rangeCredit > 0 ? (
            <Text testID="pnl-cn-note" style={styles.cnNote}>
              ⓘ Includes −{formatCurrency(rangeCredit)} credit notes
            </Text>
          ) : null}
          <View style={styles.heroRow}>
            <HeroCell
              label="Revenue"
              value={formatCurrency(rangeTotals.revenue)}
              testID="pnl-revenue"
            />
            <View style={styles.vDiv} />
            <HeroCell
              label="Material Cost"
              value={formatCurrency(rangeTotals.cogs)}
              testID="pnl-cogs"
            />
            <View style={styles.vDiv} />
            <HeroCell
              label="Expenses"
              value={formatCurrency(rangeTotals.expenses)}
              testID="pnl-expenses"
            />
          </View>
        </LinearGradient>

        {/* Monthly Business Report card */}
        <View style={styles.reportCard}>
          <View style={styles.reportIcon}>
            <Ionicons name="document-text-outline" size={18} color={colors.brand} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.reportTitle} numberOfLines={1}>Monthly P&L Report</Text>
            <Text style={styles.reportHint} numberOfLines={1}>Pick any month · trips, payments & profit</Text>
          </View>
          <View style={styles.reportBtnCol}>
            <Pressable
              testID="pnl-report-pdf"
              onPress={() => setMonthPickerOpen(true)}
              disabled={busyReport}
              style={({ pressed }) => [
                styles.reportBtn,
                {
                  backgroundColor: colors.surface,
                  borderWidth: 1,
                  borderColor: colors.border,
                },
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="download-outline" size={15} color={colors.brand} />
              <Text style={[styles.reportBtnText, { color: colors.brand }]}>
                PDF
              </Text>
            </Pressable>
          </View>
        </View>

        {/* Vehicle ROI shortcut moved to Manage → Vehicle ROI. Kept
            here as a comment so future contributors know where it
            lives now. */}


        {activeFilterCount > 0 ? (
          <View style={styles.appliedRow}>
            {filterCustomerId ? (
              <AppliedChip
                label={`Customer: ${customers.find((c) => c.id === filterCustomerId)?.name || "—"}`}
                onClear={() => setFilterCustomerId(null)}
                testID="chip-customer"
              />
            ) : null}
            {filterMaterialId ? (
              <AppliedChip
                label={`Material: ${materials.find((m) => m.id === filterMaterialId)?.name || "—"}`}
                onClear={() => setFilterMaterialId(null)}
                testID="chip-material"
              />
            ) : null}
            {filterVehicleId ? (
              <AppliedChip
                label={`Vehicle: ${vehicles.find((v) => v.id === filterVehicleId)?.number || "—"}`}
                onClear={() => setFilterVehicleId(null)}
                testID="chip-vehicle"
              />
            ) : null}
            {filterDriverId ? (
              <AppliedChip
                label={`Driver: ${drivers.find((d) => d.id === filterDriverId)?.name || "—"}`}
                onClear={() => setFilterDriverId(null)}
                testID="chip-driver"
              />
            ) : null}
            <Pressable
              testID="pnl-reset-filters"
              onPress={resetFilters}
              hitSlop={12}
              style={({ pressed }) => [
                styles.resetAllBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={styles.resetAllText}>Reset filters</Text>
            </Pressable>
            <Pressable
              testID="pnl-filtered-pdf"
              onPress={openFilteredPdf}
              hitSlop={12}
              disabled={busyReport}
              style={({ pressed }) => [
                styles.filteredPdfBtn,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="document-text" size={12} color="#FFFFFF" />
              <Text style={styles.filteredPdfText}>
                {"Filtered PDF"}
              </Text>
            </Pressable>
            <Text style={styles.appliedNote}>
              {filterDriverId && !filterCustomerId && !filterMaterialId && !filterVehicleId
                ? "Only this driver's bhatta counted as expense"
                : "Expenses excluded while filtering"}
            </Text>
          </View>
        ) : null}

        {/* Breakdown card */}
        <View style={styles.section}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Daily Breakdown</Text>
            {/* Filter button lives here (not next to the range chips) so
                all five range chips fit on one phone-width row. */}
            <Pressable
              testID="pnl-filter-btn"
              onPress={() => setFilterOpen(true)}
              hitSlop={6}
              style={({ pressed }) => [
                styles.filterBtn,
                activeFilterCount > 0 && styles.filterBtnActive,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons
                name="options-outline"
                size={18}
                color={
                  activeFilterCount > 0
                    ? colors.brand
                    : colors.onSurfaceSecondary
                }
              />
              {activeFilterCount > 0 ? (
                <View style={styles.filterBadge}>
                  <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
                </View>
              ) : null}
            </Pressable>
          </View>
          {!firstLoadDone && filtered.length === 0 ? (
            <ListSkeleton rows={3} />
          ) : filtered.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={styles.emptyTitle}>{range === "all" ? "No activity yet" : "No activity in this range"}</Text>
              <Text style={styles.emptyText}>
                Log a trip with a cost, or record an expense to see your daily P&L.
              </Text>
              <View style={styles.emptyCtaRow}>
                <Pressable
                  testID="pnl-empty-add-trip"
                  onPress={() => router.push("/add-trip")}
                  style={[styles.emptyCta, { backgroundColor: colors.brand }]}
                >
                  <Text style={styles.emptyCtaText}>+ Trip</Text>
                </Pressable>
                <View style={{ width: spacing.sm }} />
                <Pressable
                  testID="pnl-empty-add-expense"
                  onPress={() => router.push("/add-expense")}
                  style={[styles.emptyCta, { backgroundColor: colors.error }]}
                >
                  <Text style={styles.emptyCtaText}>+ Expense</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            filtered.map((d) => (
              <DayCard key={d.date} day={d} maxAbs={maxAbs} />
            ))
          )}
        </View>

        {/* Driver Performance lives on the Drivers tab */}
      </ScrollView>

      {/* Filter By — bottom sheet with category shortcuts. */}
      <ActionSheet
        testID="pnl-filter-sheet"
        visible={filterOpen}
        onClose={() => setFilterOpen(false)}
        title="Filter by"
        subtitle={
          activeFilterCount > 0
            ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} applied`
            : "Slice P&L by trip attribute"
        }
        actions={[
          {
            key: "customer",
            label: filterCustomerId
              ? `Customer: ${customers.find((c) => c.id === filterCustomerId)?.name || "—"}`
              : "Customer",
            icon: "👤",
            testID: "filter-open-customer",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("customer"), 150);
            },
          },
          {
            key: "material",
            label: filterMaterialId
              ? `Material: ${materials.find((m) => m.id === filterMaterialId)?.name || "—"}`
              : "Material",
            icon: "📦",
            testID: "filter-open-material",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("material"), 150);
            },
          },
          {
            key: "vehicle",
            label: filterVehicleId
              ? `Vehicle: ${vehicles.find((v) => v.id === filterVehicleId)?.number || "—"}`
              : "Vehicle",
            icon: "🚚",
            testID: "filter-open-vehicle",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("vehicle"), 150);
            },
          },
          {
            key: "driver",
            label: filterDriverId
              ? `Driver: ${drivers.find((d) => d.id === filterDriverId)?.name || "—"}`
              : "Driver",
            icon: "🧑‍✈️",
            testID: "filter-open-driver",
            onPress: () => {
              setFilterOpen(false);
              setTimeout(() => setFilterPicker("driver"), 150);
            },
          },
          ...(activeFilterCount > 0
            ? [
                {
                  key: "reset",
                  label: "Reset all filters",
                  icon: "♻️",
                  tone: "danger" as const,
                  testID: "filter-reset-all",
                  onPress: resetFilters,
                },
              ]
            : []),
        ]}
      />

      <ActionSheet
        visible={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Custom date range"
        subtitle="P&L and the Filtered PDF will use these dates"
        testID="pnl-custom-sheet"
        closeIcon
        horizontal
        actions={[]}
      >
        <View style={styles.customRow}>
          <View style={{ flex: 1 }}>
            <DateField label="From" value={draftFrom} onChange={setDraftFrom} testID="pnl-custom-from" compact />
          </View>
          <View style={{ flex: 1 }}>
            <DateField label="To" value={draftTo} onChange={setDraftTo} testID="pnl-custom-to" compact />
          </View>
        </View>
        <Pressable
          testID="pnl-custom-apply"
          onPress={applyCustom}
          style={({ pressed }) => [styles.customApply, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.customApplyText}>Apply</Text>
        </Pressable>
      </ActionSheet>
      <PickerModal
        visible={monthPickerOpen}
        onClose={() => setMonthPickerOpen(false)}
        title="Select month for P&L PDF"
        options={monthOptions}
        onSelect={(id) => {
          setMonthPickerOpen(false);
          openReportPdf(id);
        }}
        testID="picker-pnl-month"
      />
      <PickerModal
        visible={filterPicker === "customer"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, badge: customerBadge(c) }))}
        onSelect={(id) => {
          setFilterCustomerId(id);
          setFilterPicker(null);
        }}
        testID="picker-pnl-customer"
      />
      <PickerModal
        visible={filterPicker === "material"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          setFilterMaterialId(id);
          setFilterPicker(null);
        }}
        testID="picker-pnl-material"
      />
      <PickerModal
        visible={filterPicker === "vehicle"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => {
          setFilterVehicleId(id);
          setFilterPicker(null);
        }}
        testID="picker-pnl-vehicle"
      />
      <PickerModal
        visible={filterPicker === "driver"}
        onClose={() => setFilterPicker(null)}
        title="Filter by Driver"
        options={drivers.map((d) => ({ id: d.id, label: d.name }))}
        onSelect={(id) => {
          setFilterDriverId(id);
          setFilterPicker(null);
        }}
        testID="picker-pnl-driver"
      />
    </View>
  );
}

/** Removable chip used in the applied-filters row. */
function AppliedChip({
  label,
  onClear,
  testID,
}: {
  label: string;
  onClear: () => void;
  testID?: string;
}) {
  return (
    <View style={styles.appliedChip}>
      <Text style={styles.appliedChipText} numberOfLines={1}>
        {label}
      </Text>
      <Pressable testID={testID} onPress={onClear} hitSlop={14}>
        <Ionicons name="close" size={11} color={colors.brand} />
      </Pressable>
    </View>
  );
}

function HeroCell({
  label,
  value,
  testID,
}: {
  label: string;
  value: string;
  testID?: string;
}) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={styles.heroCellLabel} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
      <Text testID={testID} style={styles.heroCellValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function DayCard({ day, maxAbs }: { day: DayPnL; maxAbs: number }) {
  const positive = day.netProfit >= 0;
  const revenuePct = Math.min(100, (day.revenue / maxAbs) * 100);
  const cogsPct = Math.min(100, (day.cogs / maxAbs) * 100);
  const expensesPct = Math.min(100, (day.expenses / maxAbs) * 100);
  return (
    <View style={styles.dayCard} testID={`pnl-day-${day.date}`}>
      <View style={styles.dayHead}>
        <View>
          <Text style={styles.dayDate}>{formatDayLabel(day.date)}</Text>
          <Text style={styles.dayHint}>
            {day.tripCount} {day.tripCount === 1 ? "load" : "loads"}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end" }}>
          <Text
            style={[
              styles.dayNet,
              { color: positive ? colors.success : colors.error },
            ]}
          >
            {positive ? "+" : "−"}
            {formatCurrency(Math.abs(day.netProfit))}
          </Text>
          <Text style={styles.dayHint}>Net {positive ? "Profit" : "Loss"}</Text>
        </View>
      </View>
      <View style={{ marginTop: spacing.sm }}>
        <BarRow
          label="Revenue"
          value={formatCurrency(day.revenue)}
          pct={revenuePct}
          color={colors.success}
        />
        <BarRow
          label="Material"
          value={formatCurrency(day.cogs)}
          pct={cogsPct}
          color={colors.warning}
        />
        <BarRow
          label="Expenses"
          value={formatCurrency(day.expenses)}
          pct={expensesPct}
          color={colors.error}
        />
      </View>
    </View>
  );
}

function BarRow({
  label,
  value,
  pct,
  color,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
}) {
  return (
    <View style={styles.barRow}>
      <Text style={styles.barLabel}>{label}</Text>
      <View style={styles.barTrack}>
        <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: color }]} />
      </View>
      <Text style={styles.barValue}>{value}</Text>
    </View>
  );
}

function ddmmyyyy(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
}
function parseDdmmyyyy(v: string): Date | null {
  const m = v.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

function rangeLabel(r: Range): string {
  if (r === "today") return "Today";
  if (r === "yesterday") return "Yesterday";
  if (r === "mtd") return "Month till date";
  if (r === "prevMonth") return "Previous month";
  return "All";
}

/** Shorter chip labels so all five ranges fit a phone-width row
 *  (hero card still uses the full `rangeLabel`). */
function rangeChipLabel(r: Range): string {
  if (r === "mtd") return "This Month";
  if (r === "prevMonth") return "Last Month";
  return rangeLabel(r);
}

const styles = StyleSheet.create({
  heroAccent: { width: 24, height: 3, borderRadius: 2, backgroundColor: colors.accent, marginBottom: 8 },
  customRow: { flexDirection: "row", gap: spacing.sm, paddingHorizontal: spacing.lg, marginTop: spacing.sm },
  customApply: {
    marginHorizontal: spacing.lg,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  customApplyText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  // Same 40px light-navy header action as the other main pages.
  headerCta: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    justifyContent: "center",
    backgroundColor: colors.brandTertiary,
  },
  headerCtaText: { color: colors.brand, fontWeight: "700", fontSize: 13 },
  hero: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    borderRadius: radius.md,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
  },
  heroLabel: {
    color: "#DCFCE7",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  cnNote: { color: "rgba(255,255,255,0.75)", fontSize: 12, fontWeight: "500", marginTop: 2 },
  heroValueRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  marginChip: {
    marginTop: spacing.xs,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  marginChipText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  segScroll: { flexGrow: 0, marginTop: spacing.md },
  segWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  seg: {
    flexDirection: "row",
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  segOn: { backgroundColor: colors.brandTertiary, borderColor: colors.brand },
  segText: { fontSize: 13, fontWeight: "500", color: colors.onSurfaceSecondary },
  segTextOn: { color: colors.brand, fontWeight: "600" },
  heroValue: {
    fontFamily: monoFont,
    color: "#fff",
    fontSize: 26,
    fontWeight: "700",
    marginTop: spacing.xs,
  },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.lg,
  },
  vDiv: {
    width: 1,
    height: 34,
    backgroundColor: "rgba(255,255,255,0.2)",
    marginHorizontal: spacing.xs,
  },
  heroCellLabel: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 10.5,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    fontWeight: "800",
    marginBottom: 4,
  },
  heroCellValue: {
    fontFamily: monoFont,
    color: "#fff",
    fontSize: 12,
    fontWeight: "800",
  },
  filterBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBtnActive: {
    borderColor: colors.brand,
    backgroundColor: colors.brandTertiary,
  },
  filterBadge: {
    position: "absolute",
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.brand,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  filterBadgeText: {
    color: "#FFFFFF",
    fontSize: 10,
    fontWeight: "800",
  },
  appliedRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
  },
  appliedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brand,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
    maxWidth: 260,
  },
  appliedChipText: {
    color: colors.brand,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.2,
  },
  resetAllBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    minHeight: 36,
    justifyContent: "center",
  },
  resetAllText: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.error,
    textDecorationLine: "underline",
  },
  filteredPdfBtn: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brand,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  filteredPdfText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  linkCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  linkIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  linkTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: colors.onSurface,
  },
  linkHint: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 2,
  },
  appliedNote: {
    fontSize: 11,
    color: colors.muted,
    fontStyle: "italic",
    marginLeft: 4,
    flexBasis: "100%",
  },
  section: { paddingHorizontal: spacing.lg, marginTop: spacing.md },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  link: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "700",
  },
  sectionTitle: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: "700",
    marginBottom: spacing.md,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  emptyCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: "center",
  },
  emptyTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface },
  emptyText: {
    color: colors.muted,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    textAlign: "center",
  },
  emptyCtaRow: { flexDirection: "row" },
  emptyCta: {
    paddingVertical: 10,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
  },
  emptyCtaText: { color: "#fff", fontWeight: "800" },
  dayCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.sm,
  },
  dayHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dayDate: { fontSize: 14, fontWeight: "800", color: colors.onSurface },
  dayHint: { fontSize: 12, color: colors.muted, marginTop: 2 },
  dayNet: {
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "800",
  },
  barRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.xs,
  },
  barLabel: {
    width: 68,
    fontSize: 12,
    color: colors.muted,
    fontWeight: "700",
  },
  barTrack: {
    flex: 1,
    height: 8,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 4,
    overflow: "hidden",
    marginHorizontal: spacing.sm,
  },
  barFill: { height: "100%", borderRadius: 4 },
  barValue: {
    fontFamily: monoFont,
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurface,
    width: 92,
    textAlign: "right",
  },
  driverCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  driverHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  driverAvatarText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 18,
  },
  driverNameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs + 2,
  },
  driverName: { fontSize: 16, fontWeight: "800", color: colors.onSurface },
  driverSub: { fontSize: 12, color: colors.muted, marginTop: 2 },
  topBadge: {
    backgroundColor: "#FEF3C7",
    borderColor: "#FDE68A",
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  topBadgeText: {
    color: "#92400E",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.5,
  },
  tripCountBadge: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
    borderWidth: 1,
  },
  tripCountValue: {
    fontFamily: monoFont,
    fontSize: 20,
    fontWeight: "800",
    color: colors.brand,
    lineHeight: 22,
  },
  tripCountLabel: {
    fontSize: 9,
    color: colors.muted,
    fontWeight: "700",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: 2,
  },
  barFillBig: { height: "100%", borderRadius: 6 },
  driverBarTrack: {
    height: 10,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 6,
    overflow: "hidden",
    marginTop: spacing.md,
  },
  driverStatsGrid: {
    marginTop: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
  },
  hDiv: {
    width: 1,
    height: 30,
    backgroundColor: colors.divider,
  },
  statLabel: {
    fontSize: 11,
    color: colors.muted,
    fontWeight: "800",
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  statValue: {
    fontFamily: monoFont,
    fontWeight: "800",
  },
  reportCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: "#0F172A",
    shadowOpacity: 0.05,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
    gap: spacing.md,
  },
  reportTitle: {
    fontSize: 14,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  reportHint: {
    fontSize: 10.5,
    color: colors.muted,
    marginTop: 3,
    fontWeight: "600",
  },
  reportBtnCol: {},
  reportIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  reportBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
  },
  reportBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 12,
    letterSpacing: 0.2,
  },

});
