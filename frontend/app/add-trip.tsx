import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addBhatta,
  addDriverAdvance,
  addDriverAdvanceUsage,
  addLoadingPoint,
  addTrip,
  clearAllBillPhotos,
  formatCurrency,
  getSupervisorBalance,
  getTrip,
  listCustomers,
  listDriverAdvanceCards,
  listDrivers,
  listBhattas,
  listLoadingPoints,
  listMaterials,
  listTrips,
  listVehicles,
  pushSystemNotification,
  StorageQuotaError,
  updateTrip,
} from "../src/store";
import type { Customer, Driver, LoadingPoint, Material, Trip, Vehicle } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";

import { BillPhotoField } from "../src/BillPhotoField";
import { RouteMapModal } from "../src/RouteMapModal";
import { useToast } from "../src/Toast";
import { hasAccess, useAuth } from "../src/auth";
import { consumeLastAdded } from "../src/pickerHints";
import { getCurrentCoords, haversineKm } from "../src/geo";
import { LocationPickerModal } from "../src/LocationPickerModal";
import Ionicons from "@react-native-vector-icons/ionicons";


function nextDcFromTrips(trips: { dcNo?: string | null }[]): string {
  let max = 0;
  for (const t of trips) {
    const n = parseInt(String(t.dcNo || "").replace(/[^\d]/g, ""), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  return String(max + 1);
}

// Payment methods for the inline "Give Advance for Trip" chip row.
// Same list the standalone Advances popup uses so the categories tie
// back cleanly in the driver's advance history.
const ADVANCE_METHODS = [
  "Cash",
  "PhonePe",
  "Google Pay",
  "Paytm",
  "UPI Scan",
  "Bank Transfer",
  "Other",
] as const;

type Errors = Partial<Record<
  | "customer"
  | "material"
  | "quantity"
  | "rate"
  | "purchaseQuantity"
  | "purchaseRate"
  | "date"
  | "vehicle"
  | "driver",
  string
>>;

export default function AddTripScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();
  const isSupervisor = me?.role === "supervisor";
  const isDriver = me?.role === "driver";
  // When the Super Admin turns OFF the Drivers module for this user, the
  // Driver picker and the driver bhatta box are hidden entirely and the
  // driver is no longer required to save a trip.
  const canDrivers = hasAccess(me, "canAccessDrivers");
  // Drivers completing their assigned load (Loading step) also see the
  // driver section — bhatta + Driver Advance box with Payment Type chips
  // — so they can record the advance the admin handed them at the
  // loading point. `hasAccess` returns false for the driver role, so we
  // explicitly OR it in here.
  const showDriverSection = canDrivers || isDriver;
  const params = useLocalSearchParams<{ customerId?: string; editId?: string }>();
  const editing = !!params.editId;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  // Track existing status for edit mode (used for approve flow)
  const [existingStatus, setExistingStatus] = useState<"new" | "loading" | "draft" | "published" | undefined>(undefined);
  // "approve mode" = admin opens a draft to approve it
  const isApproveMode = editing && existingStatus === "draft" && !isSupervisor;
  // Hide Sale inputs whenever the trip is still in the Loading step
  // (status "new" from the Create-New-Trip flow, or "loading" once the
  // admin starts the loading step). Sale details only surface after the
  // load is captured (draft → publish). Supervisors never see sale at all.
  const isLoadingStep =
    editing &&
    (existingStatus === "new" || existingStatus === "loading");
  const hideSale = isSupervisor || isLoadingStep;

  const [customerId, setCustomerId] = useState<string | null>(
    params.customerId || null,
  );
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);
  // Optional daily bhatta (allowance) for the selected driver — written
  // as a separate driver_bhattas record on save, keyed to the trip date.
  const [driverAllowance, setDriverAllowance] = useState("");
  const [allowanceLocked, setAllowanceLocked] = useState(false);
  // Optional "deduct from driver advance" amount captured during trip
  // creation. When > 0 we create a "Driver Advance Used" expense row
  // linked to this trip on save, so the driver's advance wallet drops
  // immediately on both the Advances page and the Driver Dashboard.
  const [advanceUse, setAdvanceUse] = useState("");
  // Optional "give new advance for this trip". Mirrors the supervisor
  // workflow where the admin hands cash at trip time — writes a new
  // "Driver Advance" expense linked to this trip so the driver's
  // wallet goes UP and the Advances page shows a per-trip row.
  const [advanceGive, setAdvanceGive] = useState("");
  // Payment method for the "Give Advance" row — Cash by default, same
  // chip set the Advances popup uses.
  const [advanceGiveMethod, setAdvanceGiveMethod] = useState<string>("Cash");
  // Payment SOURCE for the "Give Advance" row:
  //   • "advance"    — adds to the driver's wallet (tracked in balance)
  //   • "admin_paid" — admin hands cash directly, logged in history
  //                    only (not counted in wallet)
  // Mirrors the supervisor Advance Payment vs Company Payment toggle.
  const [advanceGiveSource, setAdvanceGiveSource] = useState<
    "advance" | "admin_paid"
  >("advance");
  // Live cached balance for the currently-selected driver. Updated
  // whenever the driver picker changes OR the screen regains focus
  // (so if the admin opens the Advances page and tops up in parallel,
  // the number here refreshes automatically).
  const [driverAdvanceBalance, setDriverAdvanceBalance] = useState(0);
  const [dcNo, setDcNo] = useState("");
  const [billPhoto, setBillPhoto] = useState<string | undefined>(undefined);
  const [royaltyPhoto, setRoyaltyPhoto] = useState<string | undefined>(
    undefined,
  );
  // Site location text — auto-filled from the GPS Site Location pin's
  // address (first segment) or restored when editing a trip.
  const [siteLandmark, setSiteLandmark] = useState("");
  // Loading Point + delivery coords (offline Haversine distance calc)
  const [loadingPoints, setLoadingPoints] = useState<LoadingPoint[]>([]);
  const [allTrips, setAllTrips] = useState<Trip[]>([]);
  const [loadingPointId, setLoadingPointId] = useState<string | null>(null);
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [showLoadingPointPicker, setShowLoadingPointPicker] = useState(false);
  const [showLoadingMap, setShowLoadingMap] = useState(false);
  const [showDeliveryMap, setShowDeliveryMap] = useState(false);
  const [showRouteMap, setShowRouteMap] = useState(false);
  const [capturingLoading, setCapturingLoading] = useState(false);
  // Sale
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  // Purchase
  const [purchaseQty, setPurchaseQty] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");
  // Weight unit toggle — affects how the user TYPES quantity + rate.
  // Storage always stays metric-ton based (quantity in tons, rate in
  // ₹/ton) so ledgers, P&L and PDFs remain comparable across trips.
  const [weightUnit, setWeightUnit] = useState<"ton" | "kg">("ton");
  // Switch the display unit and convert the in-flight numbers in place
  // so the user doesn't lose what they just typed.
  const switchUnit = useCallback(
    (next: "ton" | "kg") => {
      if (next === weightUnit) return;
      const qtyFactor = next === "kg" ? 1000 : 1 / 1000;
      // Rate scales INVERSELY (₹/ton → ₹/kg divides by 1000) so the
      // total amount (qty × rate) stays unchanged.
      const rateFactor = next === "kg" ? 1 / 1000 : 1000;
      const conv = (v: string, f: number) => {
        const n = parseFloat(v);
        if (isNaN(n) || n === 0) return v;
        const r = n * f;
        // Avoid float artefacts like 25.900000000000002
        return String(Math.round(r * 10000) / 10000);
      };
      setPurchaseQty((v) => conv(v, qtyFactor));
      setPurchaseRate((v) => conv(v, rateFactor));
      setQty((v) => conv(v, qtyFactor));
      setRate((v) => conv(v, rateFactor));
      setWeightUnit(next);
    },
    [weightUnit],
  );
  // Convert a user-typed qty + rate pair to the stored ton-based pair.
  const toTonPair = useCallback(
    (q: string, r: string) => {
      if (weightUnit === "ton") return { qty: q, rate: r };
      const qn = parseFloat(q);
      const rn = parseFloat(r);
      return {
        qty: isNaN(qn) ? "" : String(+(qn / 1000).toFixed(4)),
        rate: isNaN(rn) ? "" : String(+(rn * 1000).toFixed(4)),
      };
    },
    [weightUnit],
  );
  // Payment source: whose cash paid the seller for this trip's purchase.
  // Only surfaced to supervisors — admins & super admins treat all trips
  // as "admin_paid" implicitly (no advance ledger to deduct from).
  const [paymentSource, setPaymentSource] = useState<"advance" | "admin_paid">(
    "advance",
  );
  // Supervisor's current cash-advance balance — read once on mount so we
  // can display a "Insufficient balance" warning when they pick Advance
  // Payment for a purchase larger than what they hold.
  const [advanceBalance, setAdvanceBalance] = useState<number | null>(null);
  // Auto-link: sale qty mirrors purchase qty unless user manually changes it
  const [saleQtyManual, setSaleQtyManual] = useState(false);

  const [dateText, setDateText] = useState(defaultDate());
  const [showCust, setShowCust] = useState(false);
  const [showMat, setShowMat] = useState(false);
  const [showVeh, setShowVeh] = useState(false);
  const [showDriver, setShowDriver] = useState(false);

  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  // PURCHASE QUANTITY info tooltip — the helper copy moved off-screen
  // behind an ⓘ icon; tapping the icon toggles this bubble.
  const [showPurchaseInfo, setShowPurchaseInfo] = useState(false);
  // The trip's original creator when editing — preserved on save so the
  // "Created by" line never disappears (null when the trip never had one,
  // e.g. quick-created via Create New Trip before attribution existed).
  const [existingCreatedBy, setExistingCreatedBy] = useState<string | null>(
    null,
  );
  const scrollRef = useRef<ScrollView>(null);

  const load = useCallback(async () => {
    const [c, m, v, dr, lps, trips] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listLoadingPoints(),
      listTrips(),
    ]);
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
    setLoadingPoints(lps);
    setAllTrips(trips);
    // Auto-suggest the next DC number for a brand-new trip. Never overwrite
    // something the user already typed (functional update keeps `cur`).
    if (!params.editId) {
      const nextDc = nextDcFromTrips(trips);
      setDcNo((cur) => cur || nextDc);
    }
    // If we just returned from an inline "+ Add New" picker flow, auto-select
    // the newly-created record so the user doesn't have to re-open the picker
    // and hunt for it. Clears the hints so a subsequent visit is clean.
    const newCust = consumeLastAdded("customer");
    if (newCust && c.some((x) => x.id === newCust)) {
      setCustomerId(newCust);
      setErrors((e) => ({ ...e, customer: undefined }));
    }
    const newMat = consumeLastAdded("material");
    if (newMat && m.some((x) => x.id === newMat)) {
      setMaterialId(newMat);
      setErrors((e) => ({ ...e, material: undefined }));
    }
    const newVeh = consumeLastAdded("vehicle");
    if (newVeh && v.some((x) => x.id === newVeh)) {
      setVehicleId(newVeh);
      setErrors((e) => ({ ...e, vehicle: undefined }));
    }
    const newDrv = consumeLastAdded("driver");
    if (newDrv && dr.some((x) => x.id === newDrv)) {
      setDriverId(newDrv);
      setErrors((e) => ({ ...e, driver: undefined }));
    }
    const newLp = consumeLastAdded("loadingPoint");
    if (newLp && lps.some((x) => x.id === newLp)) {
      setLoadingPointId(newLp);
    }
  }, [params.editId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const resolveAutoBhatta = useCallback(
    async (
      drvId?: string | null,
      tripId?: string,
      dmy?: string,
    ): Promise<{ amount: string; locked: boolean }> => {
      if (!editing || !drvId) return { amount: "", locked: false };
      const list = await listBhattas();
      // 1) This trip already has a linked bhatta → show it, locked.
      const linked = tripId ? list.find((b) => b.tripId === tripId) : undefined;
      if (linked) return { amount: String(linked.amount), locked: true };
      // 2) Same driver + same date already has a load bhatta → reuse that rate.
      const m = (dmy || "").trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
      const dayKey = m
        ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
        : "";
      const sameDay = dayKey
        ? list.find((b) => b.driverId === drvId && b.date === dayKey)
        : undefined;
      const latest = list.find((b) => b.driverId === drvId);
      const pick = sameDay || latest;
      return pick
        ? { amount: String(pick.amount), locked: true }
        : { amount: "", locked: false };
    },
    [editing],
  );


  useEffect(() => {
    // Fetch supervisor's remaining advance balance so we can show a
    // real-time warning if they pick Advance Payment while short on cash.
    if (!isSupervisor || !me?.id) return;
    (async () => {
      const snap = await getSupervisorBalance(me.id);
      setAdvanceBalance(snap.remaining);
      // When the wallet is empty we hide the picker entirely, so lock
      // the payment source to "admin_paid" — otherwise a stale local
      // default of "advance" would ping the (empty) ledger.
      if ((snap.remaining || 0) <= 0) {
        setPaymentSource("admin_paid");
      }
    })();
  }, [isSupervisor, me?.id]);

  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const t = await getTrip(params.editId!);
      if (!t) return;
      const isDraft = t.status === "draft";
      setExistingCreatedBy(t.createdByUserId ?? null);
      // Admin is approving a draft when they are NOT the supervisor and trip is draft.
      const approvingNow = isDraft && !isSupervisor;
      setExistingStatus((t.status as any) || "published");
      setCustomerId(t.customerId);
      setMaterialId(t.materialId);
      setVehicleId(t.vehicleId ?? null);
      setDriverId(t.driverId ?? null);
      setDcNo(t.dcNo || nextDcFromTrips(await listTrips()));
      setBillPhoto(t.billPhoto);
      setRoyaltyPhoto(t.royaltyPhoto);
      setSiteLandmark(t.siteLandmark || t.siteLocation || "");
      setLoadingPointId(t.loadingPointId ?? null);
      setDeliveryLat(t.deliveryLat ?? null);
      setDeliveryLng(t.deliveryLng ?? null);
      setDeliveryAddress(t.deliveryAddress || "");
      // Backfill purchase from legacy costPerUnit if present
      const pQty =
        t.purchaseQuantity != null
          ? String(t.purchaseQuantity)
          : t.costPerUnit != null && t.quantity
            ? String(t.quantity)
            : "";
      const pRate =
        t.purchaseRate != null
          ? String(t.purchaseRate)
          : t.costPerUnit != null
            ? String(t.costPerUnit)
            : "";
      setPurchaseQty(pQty);
      setPurchaseRate(pRate);
      // Preserve the original payment source on edit; default to "advance"
      // when the record predates this feature.
      setPaymentSource(
        t.paymentSource === "admin_paid" ? "admin_paid" : "advance",
      );
      if (approvingNow) {
        // Draft trips are saved with sale qty/rate = 0 by the supervisor.
        // Pre-fill sale QTY from purchase QTY so admin only enters the RATE.
        setQty(pQty);
        setRate(""); // admin will fill this
        setSaleQtyManual(false); // keep the mirror live
      } else {
        setQty(String(t.quantity));
        setRate(String(t.rate));
        // If existing trip has different purchase & sale qty, keep them independent
        if (
          t.purchaseQuantity != null &&
          Number(t.purchaseQuantity) !== Number(t.quantity)
        ) {
          setSaleQtyManual(true);
        }
      }
      setDateText(isoToDateText(t.date));
      const autoBhatta = await resolveAutoBhatta(
        t.driverId ?? null,
        t.id,
        isoToDateText(t.date),
      );
      setDriverAllowance(autoBhatta.amount);
      setAllowanceLocked(autoBhatta.locked);
    })();
  }, [params.editId, isSupervisor, resolveAutoBhatta]);

  // Approve/edit only: if the locked bhatta is showing and the approver
  // switches driver, follow the newly selected driver's usual bhatta amount.
  useEffect(() => {
    if (!editing || !allowanceLocked) return;
    (async () => {
      const auto = await resolveAutoBhatta(driverId, params.editId, dateText);
      if (auto.amount) {
        setDriverAllowance(auto.amount);
      } else {
        setDriverAllowance("");
        setAllowanceLocked(false);
      }
    })();
  }, [editing, allowanceLocked, driverId, dateText, params.editId, resolveAutoBhatta]);

  // Live driver advance balance for the "Use from Advance" field. Pulls
  // the per-driver card data (same aggregator the Advances page uses) so
  // the number here always matches what the Advances screen shows. If
  // the admin tops up the driver's advance from the Advances page then
  // comes back to this trip, re-focusing refreshes the number too.
  useEffect(() => {
    (async () => {
      if (!driverId) {
        setDriverAdvanceBalance(0);
        return;
      }
      try {
        const cards = await listDriverAdvanceCards();
        const mine = cards.find((c) => c.driverId === driverId);
        setDriverAdvanceBalance(mine?.remaining || 0);
        // Same empty-wallet rule as the supervisor flow: when the driver
        // has no advance balance, lock Payment Type to Company Payment
        // so a stale "advance" default can't ping an empty wallet.
        if (isDriver && (mine?.remaining || 0) <= 0) {
          setPaymentSource("admin_paid");
        }
      } catch {
        setDriverAdvanceBalance(0);
      }
    })();
  }, [driverId, isDriver]);

  const saleAmount = useMemo(() => {
    const q = parseFloat(qty);
    const r = parseFloat(rate);
    if (isNaN(q) || isNaN(r)) return 0;
    return +(q * r).toFixed(2);
  }, [qty, rate]);

  const purchaseAmount = useMemo(() => {
    const q = parseFloat(purchaseQty);
    const r = parseFloat(purchaseRate);
    if (isNaN(q) || isNaN(r)) return 0;
    return +(q * r).toFixed(2);
  }, [purchaseQty, purchaseRate]);

  // PAYMENT TYPE (Advance Payment vs Company Payment) — supervisors see
  // their own advance wallet; drivers on the Loading page see the SAME
  // section backed by the driver advance wallet (driverAdvanceBalance
  // comes from listDriverAdvanceCards, the same aggregator the Advances
  // page uses). Hidden when the wallet is empty — identical rule to the
  // supervisor flow.
  const paymentTypeBalance = isSupervisor
    ? advanceBalance
    : isDriver
      ? driverAdvanceBalance
      : null;
  const showPaymentType =
    (isSupervisor || isDriver) &&
    paymentTypeBalance !== null &&
    paymentTypeBalance > 0;

  const custName = customers.find((c) => c.id === customerId)?.name;
  const matName = materials.find((m) => m.id === materialId)?.name;
  const vehNum = vehicles.find((v) => v.id === vehicleId)?.number;
  const driverName = drivers.find((d) => d.id === driverId)?.name;

  // Selected loading point + its saved GPS pin
  const selectedLp = useMemo(
    () => loadingPoints.find((lp) => lp.id === loadingPointId) || null,
    [loadingPoints, loadingPointId],
  );

  // Auto-fill Delivery coords from the customer's saved default site
  // whenever the customer changes and delivery hasn't been captured yet.
  useEffect(() => {
    if (!customerId) return;
    if (deliveryLat != null || deliveryLng != null) return;
    const c = customers.find((x) => x.id === customerId);
    if (c?.siteLat != null && c?.siteLng != null) {
      setDeliveryLat(c.siteLat);
      setDeliveryLng(c.siteLng);
    }
  }, [customerId, customers, deliveryLat, deliveryLng]);

  // Live Haversine distance between the two pins (null when either missing)
  const distanceKm = useMemo(
    () =>
      haversineKm(
        selectedLp ? { lat: selectedLp.lat, lng: selectedLp.lng } : null,
        deliveryLat != null && deliveryLng != null
          ? { lat: deliveryLat, lng: deliveryLng }
          : null,
      ),
    [selectedLp, deliveryLat, deliveryLng],
  );

  // Route history — the last 5 unique (Loading Point → Delivery) pairs the
  // currently-selected driver has ever done. Tapping a chip re-picks BOTH
  // points at once so operators don't have to hunt through pickers when a
  // driver does the same route day after day. We dedupe by a lat/lng key
  // (rounded to 4dp ≈ 11 m) so tiny GPS jitter doesn't fragment the list.
  const driverRouteHistory = useMemo(() => {
    if (!driverId) return [] as {
      key: string;
      loadingPointId: string | null;
      loadingPointName: string;
      loadingLat: number | null;
      loadingLng: number | null;
      deliveryLat: number | null;
      deliveryLng: number | null;
      deliveryAddress: string;
      distanceKm: number | null;
    }[];
    const rnd = (n: number | null | undefined) =>
      n == null ? "" : (Math.round(n * 10000) / 10000).toFixed(4);
    const seen = new Set<string>();
    const out: {
      key: string;
      loadingPointId: string | null;
      loadingPointName: string;
      loadingLat: number | null;
      loadingLng: number | null;
      deliveryLat: number | null;
      deliveryLng: number | null;
      deliveryAddress: string;
      distanceKm: number | null;
    }[] = [];
    // Skip the trip we're currently editing so we don't recommend the
    // very row the user is looking at.
    const excludeId = params.editId as string | undefined;
    const sorted = [...allTrips]
      .filter(
        (t) =>
          t.driverId === driverId &&
          t.id !== excludeId &&
          // Must have at least a loading side (either a saved LP id, a name,
          // or GPS coords) so we can render a meaningful "from" label.
          (t.loadingPointId ||
            t.loadingPointName ||
            (t.loadingLat != null && t.loadingLng != null)) &&
          // Must have at least a delivery side (coords OR a typed address).
          ((t.deliveryLat != null && t.deliveryLng != null) ||
            (t.deliveryAddress && t.deliveryAddress.trim().length > 0)),
      )
      .sort((a, b) =>
        (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""),
      );
    for (const t of sorted) {
      const lpName =
        (t.loadingPointId
          ? loadingPoints.find((lp) => lp.id === t.loadingPointId)?.name
          : "") ||
        t.loadingPointName ||
        "";
      const lpLat = t.loadingLat ?? null;
      const lpLng = t.loadingLng ?? null;
      const key =
        (t.loadingPointId || `${rnd(lpLat)},${rnd(lpLng)}|${lpName.toLowerCase()}`) +
        "→" +
        (rnd(t.deliveryLat) +
          "," +
          rnd(t.deliveryLng) +
          "|" +
          (t.deliveryAddress || "").trim().toLowerCase());
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        loadingPointId: t.loadingPointId ?? null,
        loadingPointName: lpName,
        loadingLat: lpLat,
        loadingLng: lpLng,
        deliveryLat: t.deliveryLat ?? null,
        deliveryLng: t.deliveryLng ?? null,
        deliveryAddress: (t.deliveryAddress || "").trim(),
        distanceKm: t.distanceKm ?? null,
      });
      if (out.length >= 5) break;
    }
    return out;
  }, [allTrips, driverId, loadingPoints, params.editId]);

  // Apply a saved route in one tap: sets both the loading-point (creating
  // a fresh in-memory record if the previous LP was deleted but we still
  // have its coords) and the delivery pin/address at the same time.
  const applyRouteFromHistory = useCallback(
    (r: (typeof driverRouteHistory)[number]) => {
      // Loading side — prefer the still-existing LP record; otherwise fall
      // back to matching by coords; otherwise leave the current selection.
      let nextLpId: string | null = null;
      if (r.loadingPointId && loadingPoints.some((lp) => lp.id === r.loadingPointId)) {
        nextLpId = r.loadingPointId;
      } else if (r.loadingLat != null && r.loadingLng != null) {
        const match = loadingPoints.find(
          (lp) =>
            lp.lat != null &&
            lp.lng != null &&
            Math.abs((lp.lat as number) - (r.loadingLat as number)) < 0.0002 &&
            Math.abs((lp.lng as number) - (r.loadingLng as number)) < 0.0002,
        );
        if (match) nextLpId = match.id;
      }
      setLoadingPointId(nextLpId);
      setDeliveryLat(r.deliveryLat);
      setDeliveryLng(r.deliveryLng);
      setDeliveryAddress(r.deliveryAddress || "");
      toast.success(
        `Route applied${r.loadingPointName ? ` · ${r.loadingPointName}` : ""}`,
      );
    },
    [loadingPoints, toast],
  );

  // Clear the current site (delivery) pin so the user can re-pick.
  const onClearDelivery = () => {
    setDeliveryLat(null);
    setDeliveryLng(null);
    setDeliveryAddress("");
  };

  // Called when the user hits **Save Location** in the map popup for
  // the Loading Point. Persists the pin as a saved LoadingPoint record
  // (auto-named when the user didn't supply one) so the same origin is
  // reusable across trips.
  const onLoadingMapSave = async (r: {
    address: string;
    lat: number;
    lng: number;
  }) => {
    const nextIdx = loadingPoints.length + 1;
    const autoName =
      r.address && r.address.trim().length > 0
        ? r.address.split(",")[0].trim().slice(0, 60)
        : `Loading Point ${nextIdx}`;
    const created = await addLoadingPoint({
      name: autoName,
      lat: r.lat,
      lng: r.lng,
    });
    setLoadingPoints((prev) => [...prev, created]);
    setLoadingPointId(created.id);
    toast.success(`Loading point saved${autoName ? ` · ${autoName}` : ""}`);
  };

  // Header action inside the Loading Point picker: capture the driver's
  // current GPS and instantly save it as a fresh Loading Point. The
  // auto-name uses a rolling "Loading Point N" counter so the record is
  // discoverable in the manager screen; users can rename it later.
  const onUseCurrentLocationForLoadingPoint = async () => {
    setCapturingLoading(true);
    try {
      const c = await getCurrentCoords();
      if (!c) {
        toast.error("Couldn't read GPS. Enable Location and try again.");
        return;
      }
      // Pick a friendly auto-name based on existing count.
      const nextIdx = loadingPoints.length + 1;
      const autoName = `Loading Point ${nextIdx}`;
      const created = await addLoadingPoint({
        name: autoName,
        lat: c.lat,
        lng: c.lng,
      });
      // Refresh local list and select the new record.
      setLoadingPoints((prev) => [...prev, created]);
      setLoadingPointId(created.id);
      setShowLoadingPointPicker(false);
      toast.success(`Saved as ${autoName}`);
    } finally {
      setCapturingLoading(false);
    }
  };

  // Site Location (GPS) map save → store the pin on the trip and, when
  // no site text exists yet, use the first part of the address as the
  // site landmark so ledger/PDF rows have a readable location name.
  const onDeliveryMapSave = (r: {
    address: string;
    lat: number;
    lng: number;
  }) => {
    setDeliveryLat(r.lat);
    setDeliveryLng(r.lng);
    setDeliveryAddress(r.address || "");
    setSiteLandmark((cur) => {
      if (cur.trim()) return cur;
      const fromAddr = (r.address || "").split(",")[0].trim().slice(0, 60);
      return fromAddr || cur;
    });
    toast.success("Site location saved");
  };

  // Swap the loading-point and site pins. Only meaningful when both
  // sides have coords — we swap the coords and clear the loading-point
  // *id* since the pin no longer matches a saved LoadingPoint record.
  // Users can then save the new origin from the Loading Points screen.
  const onSwapLocations = () => {
    if (!selectedLp || deliveryLat == null || deliveryLng == null) {
      toast.error("Set both locations before swapping");
      return;
    }
    const prevLpLat = selectedLp.lat ?? null;
    const prevLpLng = selectedLp.lng ?? null;
    if (prevLpLat == null || prevLpLng == null) return;
    setDeliveryLat(prevLpLat);
    setDeliveryLng(prevLpLng);
    // Try to find a saved loading point at the previous delivery coords
    const match = loadingPoints.find(
      (lp) =>
        lp.lat != null &&
        lp.lng != null &&
        Math.abs((lp.lat as number) - (deliveryLat as number)) < 0.0002 &&
        Math.abs((lp.lng as number) - (deliveryLng as number)) < 0.0002,
    );
    setLoadingPointId(match ? match.id : null);
    if (!match) {
      toast.success(
        "Swapped. Save the new origin from Loading Points to name it.",
      );
    }
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!customerId) e.customer = "Please select a customer";
    if (!materialId) e.material = "Please select a material";
    // Weigh slip, royalty/e-way bill, loading point and site location are
    // all OPTIONAL — a missing weigh slip is flagged on the Trip Card
    // ("Slip Missing") instead of blocking the save.
    // Sale side only required when NOT hiding sale (i.e., admin/super_admin, or admin approving)
    if (!hideSale) {
      const q = parseFloat(qty);
      const r = parseFloat(rate);
      if (isNaN(q) || q <= 0) e.quantity = "Enter a valid quantity";
      if (isNaN(r) || r <= 0) e.rate = "Enter a valid rate";
    }
    // Purchase qty + rate are REQUIRED for every role — profit per trip
    // is the core metric, and an empty purchase side breaks it.
    {
      const pq = parseFloat(purchaseQty);
      const pr = parseFloat(purchaseRate);
      if (!purchaseQty || isNaN(pq) || pq <= 0)
        e.purchaseQuantity = "Enter purchase quantity";
      if (!purchaseRate || isNaN(pr) || pr <= 0)
        e.purchaseRate = "Enter purchase rate";
    }
    const iso = parseDate(dateText);
    if (!iso) e.date = "Enter a valid date";
    if (!vehicleId) e.vehicle = "Please select a vehicle";
    if (canDrivers && !driverId) e.driver = "Please select a driver";
    return e;
  };

  const onSave = async () => {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) {
      // Surface the first validation error as a toast so users on small
      // screens don't tap "Save" and think nothing happened when the
      // offending field is scrolled off-screen. Also scroll the ScrollView
      // to the top so the earliest error is immediately visible.
      const order: (keyof Errors)[] = [
        "customer",
        "date",
        "material",
        "vehicle",
        "driver",
        "quantity",
        "rate",
        "purchaseQuantity",
        "purchaseRate",
      ];
      const firstKey = order.find((k) => e[k]);
      const firstMsg = firstKey ? e[firstKey] : "Please fix highlighted fields";
      toast.error(firstMsg || "Please fix highlighted fields");
      try {
        scrollRef.current?.scrollTo({ y: 0, animated: true });
      } catch {
        /* noop */
      }
      return;
    }

    const iso = parseDate(dateText)!;
    // For supervisors: sale side is 0; status draft. For admin approving: status becomes published.
    // Special case: a trip that was in "new" (from the quick create
    // form) and is now completing the Loading step must land in
    // "draft" — that's the "Main Draft" the user's spec calls out.
    const status = isSupervisor
      ? "draft"
      : isApproveMode
        ? "published"
        : editing
          ? existingStatus === "new"
            ? "draft"
            : existingStatus || "published"
          : "published";
    const amount = hideSale ? 0 : saleAmount;
    // Weight unit toggle: convert the user-typed kg values into the
    // canonical tons + ₹/ton pair before persisting. Storage always
    // speaks tons so downstream ledgers/PDFs stay consistent.
    const saleTons = toTonPair(qty, rate);
    const purchaseTons = toTonPair(purchaseQty, purchaseRate);
    const payload: any = {
      customerId: customerId!,
      materialId: materialId!,
      vehicleId: vehicleId || null,
      driverId: driverId || null,
      dcNo,
      billPhoto,
      royaltyPhoto,
      siteLandmark,
      loadingPointId: loadingPointId || null,
      loadingPointName: selectedLp?.name || undefined,
      loadingLat: selectedLp?.lat ?? null,
      loadingLng: selectedLp?.lng ?? null,
      deliveryLat: deliveryLat ?? null,
      deliveryLng: deliveryLng ?? null,
      deliveryAddress: deliveryAddress || null,
      distanceKm: distanceKm ?? null,
      quantity: hideSale ? 0 : parseFloat(saleTons.qty),
      rate: hideSale ? 0 : parseFloat(saleTons.rate),
      amount,
      purchaseQuantity: purchaseTons.qty
        ? parseFloat(purchaseTons.qty)
        : undefined,
      purchaseRate: purchaseTons.rate
        ? parseFloat(purchaseTons.rate)
        : undefined,
      costPerUnit: undefined,
      date: iso,
      status,
      // Persist payment source so the advance ledger knows whether to
      // deduct this trip's purchase. Supervisors & drivers (Loading
      // page) see the Payment Type picker; for admin/super_admin
      // authored trips we default to "admin_paid" (they don't have an
      // advance ledger).
      paymentSource: isSupervisor || isDriver ? paymentSource : "admin_paid",
    };
    // Attribute the trip to whoever completes & saves this form. For
    // brand-new trips that's the creator; for quick-created "new" trips
    // (which never recorded a creator) the person capturing the loading
    // details becomes the creator. Never overwrite an existing value, and
    // never attribute in approve mode — the approving admin is not the
    // creator, so a missing value stays missing there.
    if (!isApproveMode) {
      payload.createdByUserId = existingCreatedBy ?? (me?.id || null);
    } else if (existingCreatedBy) {
      payload.createdByUserId = existingCreatedBy;
    }
    if (isApproveMode) {
      payload.approvedByUserId = me?.id || null;
      payload.approvedAt = new Date().toISOString();
    }
    setSaving(true);
    // Optional driver bhatta → write as its own LOAD-wise record linked to
    // this trip. Multiple trips for the same driver on the same date create
    // separate rows; re-saving this trip updates its own row via tripId.
    // Best-effort: a failure here must not block the trip save.
    const saveAllowance = async (
      tripId: string | null,
    ): Promise<{ amount: number; name: string } | null> => {
      const amt = parseFloat(driverAllowance);
      if (!driverId || !driverAllowance || isNaN(amt) || amt <= 0) return null;
      try {
        // Build YYYY-MM-DD from the visible DD-MM-YYYY field (not from the
        // ISO string) so IST users never land on the previous UTC day.
        const m = dateText.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        const dayKey = m
          ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
          : iso.slice(0, 10);
        const loadLabel = `${dcNo ? `DC ${dcNo}` : "Load"}${custName ? ` · ${custName}` : ""}`;
        await addBhatta({
          driverId,
          date: dayKey,
          amount: amt,
          tripId,
          tripLabel: loadLabel,
        });
        return { amount: amt, name: driverName || "Driver" };
      } catch {
        /* bhatta is supplementary — trip save must not fail on this */
        return null;
      }
    };
    const bhattaToast = (saved: { amount: number; name: string } | null) =>
      saved ? ` · Bhatta ${formatCurrency(saved.amount)} added for ${saved.name}` : "";
    // Driver advance usage → records a "Driver Advance Used" expense
    // tied to this trip so the driver's wallet drops. Capped at the
    // live balance so the admin can't accidentally overdraw.
    const saveAdvanceUse = async (
      tripId: string | null,
    ): Promise<number | null> => {
      const req = parseFloat(advanceUse);
      if (!driverId || !advanceUse || isNaN(req) || req <= 0) return null;
      const amt = Math.min(req, driverAdvanceBalance);
      if (amt <= 0) return null;
      try {
        const m = dateText.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        const dayKey = m
          ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
          : iso.slice(0, 10);
        const dcLabel = dcNo ? `DC ${dcNo}` : "trip";
        await addDriverAdvanceUsage(driverId, amt, {
          tripId: tripId || undefined,
          date: dayKey,
          note: `Used on ${dcLabel}`,
        });
        return amt;
      } catch {
        /* best-effort — trip save must not fail on this */
        return null;
      }
    };
    const advanceToast = (saved: number | null) =>
      saved ? ` · ${formatCurrency(saved)} used from advance` : "";
    // "Give Advance for Trip" → writes a NEW "Driver Advance" expense
    // tagged to the trip so it shows up as a per-trip advance row in
    // the driver's advance history (parallel to the supervisor flow
    // where the admin hands cash at the moment the trip is created).
    const saveAdvanceGive = async (
      tripId: string | null,
    ): Promise<number | null> => {
      const amt = parseFloat(advanceGive);
      if (!driverId || !advanceGive || isNaN(amt) || amt <= 0) return null;
      try {
        const m = dateText.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
        const dayKey = m
          ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
          : iso.slice(0, 10);
        const dcLabel = dcNo ? `DC ${dcNo}` : "trip";
        // Write via addDriverAdvance which forwards to addExpense but
        // sets paymentMethod + a clear note. We also stamp the tripId
        // directly so the driver's advance history can "View Trip".
        const row = await addDriverAdvance(driverId, amt, {
          date: dayKey,
          paymentMethod: advanceGiveMethod,
          paymentSource: advanceGiveSource,
          note:
            advanceGiveSource === "admin_paid"
              ? `${advanceGiveMethod} direct pay for ${dcLabel}`
              : `${advanceGiveMethod} advance for ${dcLabel}`,
        });
        // addDriverAdvance doesn't take tripId yet — patch the row so
        // the "View Trip" button on the advance history has a target.
        if (tripId) {
          try {
            // Dynamic import keeps the import graph tidy; updateExpense
            // is the authoritative patcher that also pushes to backend.
            const { updateExpense } = await import("../src/store");
            await updateExpense(row.id, { tripId });
          } catch {
            /* non-blocking */
          }
        }
        return amt;
      } catch {
        return null;
      }
    };
    const advanceGiveToast = (saved: number | null) =>
      saved
        ? ` · ${formatCurrency(saved)} ${advanceGiveSource === "admin_paid" ? "direct pay" : "advance given"}`
        : "";
    const doSave = async () => {
      if (editing && params.editId) {
        await updateTrip(params.editId, payload);
        // Driver completing their assigned load → stamp their name so
        // the Trips card footer reads "Created by: {driver}" instead
        // of the admin who created the (empty) New trip.
        if (me?.role === "driver") {
          await updateTrip(params.editId, {
            loadingByUserId: me.id,
            loadingByName: me.name,
          });
        }
        const bhatta = await saveAllowance(params.editId);
        const given = await saveAdvanceGive(params.editId);
        const used = await saveAdvanceUse(params.editId);
        toast.success(
          `${isApproveMode ? "Trip approved & published ✅" : "Trip updated successfully"}${bhattaToast(bhatta)}${advanceGiveToast(given)}${advanceToast(used)}`,
        );
        if (router.canGoBack()) router.back();
        else router.replace("/(tabs)/trips");
      } else {
        const created = await addTrip(payload);
        const bhatta = await saveAllowance(created.id);
        const given = await saveAdvanceGive(created.id);
        const used = await saveAdvanceUse(created.id);
        // Notify admins in the tenant when a supervisor saves a draft
        // trip so the admin can jump to Trips → Drafts and approve it.
        if (isSupervisor) {
          const custName = customers.find((c) => c.id === customerId)?.name || "a customer";
          try {
            await pushSystemNotification({
              kind: "draft_trip_created",
              title: "New draft trip pending approval",
              body: `${me?.name || "Supervisor"} added a trip for ${custName} — tap to review`,
              href: "/(tabs)/trips",
              targetRole: "admin",
              excludeUserIds: me?.id ? [me.id] : undefined,
            });
          } catch {
            /* swallow — notification is best-effort */
          }
        }
        void created;
        toast.success(
          `${isSupervisor ? "Trip saved as DRAFT — pending admin approval" : "Trip added successfully"}${bhattaToast(bhatta)}${advanceGiveToast(given)}${advanceToast(used)}`,
        );
        // Land on the Trips tab so the user immediately sees the fresh trip
        // at the top (Trips list is sorted newest-created first). Falling back
        // to router.back() would return them to Home Quick Actions instead.
        try {
          if (router.canDismiss?.()) router.dismissAll();
        } catch {
          /* noop */
        }
        router.replace("/(tabs)/trips");
      }
    };
    try {
      await doSave();
    } catch (err: any) {
      if (err instanceof StorageQuotaError || err?.name === "StorageQuotaError") {
        // Offer one-tap recovery: remove all old bill photos and retry.
        Alert.alert(
          "Storage is full",
          "Bill photos have filled up your device storage. Remove all saved bill photos to free space and save this trip?",
          [
            { text: "Cancel", style: "cancel" },
            {
              text: "Free space & Save",
              style: "destructive",
              onPress: async () => {
                setSaving(true);
                try {
                  const removed = await clearAllBillPhotos();
                  toast.success(
                    `Freed space by removing ${removed} old bill photo${removed === 1 ? "" : "s"}`,
                  );
                  await doSave();
                } catch (e: any) {
                  toast.error(
                    e?.message || "Still couldn't save. Try deleting older trips.",
                  );
                } finally {
                  setSaving(false);
                }
              },
            },
          ],
        );
      } else {
        toast.error(err?.message || "Couldn't save trip. Please try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={
          isApproveMode
            ? "Approve Trip"
            : isLoadingStep
              ? "Loading"
              : editing
                ? "Edit Trip"
                : isSupervisor
                  ? "Add Trip (Draft)"
                  : "Add Trip"
        }
        subtitle={
          isApproveMode
            ? "Enter Sale Qty & Rate to publish"
            : isLoadingStep
              ? "Capture load details — sale added later"
              : isSupervisor
                ? "Sale details will be added by Admin"
                : editing
                  ? "Update delivery details"
                  : "Log a new delivery"
        }
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 160 }}
          keyboardShouldPersistTaps="handled"
        >
          <SelectRow
            testID="add-trip-customer"
            label="Customer *"
            value={custName}
            placeholder="Select customer"
            onPress={() => setShowCust(true)}
            error={errors.customer}
            locked={isLoadingStep}
          />
          {/* DC Date + DC No side-by-side (50/50) — same inputs, just
              sharing one row so the form stays shorter on phones. */}
          <View style={styles.dcRow}>
            <View style={styles.dcCol}>
              <DateField
                testID="add-trip-date"
                label="DC Date *"
                value={dateText}
                onChange={setDateText}
              />
            </View>
            <View style={styles.dcCol}>
              {/* DC No is AUTO-GENERATED as a running serial (DC 68, 69,
                  70…) and locked — manual edits would break the
                  sequence and invite duplicates. */}
              <Field
                testID="add-trip-dcno"
                label="DC / No"
                placeholder="Auto"
                value={dcNo ? `DC ${dcNo}` : "Auto"}
                locked
                mono
              />
            </View>
          </View>
          <SelectRow
            testID="add-trip-material"
            label="Material *"
            value={matName}
            placeholder="Select material"
            onPress={() => setShowMat(true)}
            error={errors.material}
            locked={isLoadingStep}
          />
          {/* --- Route & distance section — Loading Point, Site Location
              and Distance inside one bordered container (like the Purchase
              Quantity card). Delivery coords auto-fill from the customer's
              saved site pin, so there's no separate Delivery Location
              input. ------------------------------------------- */}
          {driverRouteHistory.length > 0 && !isLoadingStep ? (
            <View style={styles.routeHistoryWrap}>
              <View style={styles.routeHistoryHeader}>
                <Ionicons name="repeat" size={12} color={colors.brand} />
                <Text style={styles.routeHistoryLabel}>
                  Recent routes for {driverName || "this driver"}
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.routeHistoryScroll}
              >
                {driverRouteHistory.map((r) => {
                  const fromLabel =
                    r.loadingPointName ||
                    (r.loadingLat != null && r.loadingLng != null
                      ? `${r.loadingLat.toFixed(3)}, ${r.loadingLng.toFixed(3)}`
                      : "Loading");
                  const toLabel = r.deliveryAddress
                    ? r.deliveryAddress.split(",")[0]
                    : r.deliveryLat != null && r.deliveryLng != null
                      ? `${r.deliveryLat.toFixed(3)}, ${r.deliveryLng.toFixed(3)}`
                      : "Delivery";
                  const active =
                    (loadingPointId
                      ? loadingPointId === r.loadingPointId
                      : selectedLp == null && r.loadingPointId == null) &&
                    deliveryLat != null &&
                    deliveryLng != null &&
                    r.deliveryLat != null &&
                    r.deliveryLng != null &&
                    Math.abs(deliveryLat - r.deliveryLat) < 0.0002 &&
                    Math.abs(deliveryLng - r.deliveryLng) < 0.0002;
                  return (
                    <Pressable
                      key={r.key}
                      testID={`add-trip-route-history-${r.key}`}
                      onPress={() => applyRouteFromHistory(r)}
                      style={({ pressed }) => [
                        styles.routeChip,
                        active && styles.routeChipActive,
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Text
                        style={[
                          styles.routeChipText,
                          active && styles.routeChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {fromLabel}
                      </Text>
                      <Ionicons
                        name="arrow-forward"
                        size={11}
                        color={active ? colors.onBrand : colors.muted}
                      />
                      <Text
                        style={[
                          styles.routeChipText,
                          active && styles.routeChipTextActive,
                        ]}
                        numberOfLines={1}
                      >
                        {toLabel}
                      </Text>
                      {r.distanceKm != null ? (
                        <View
                          style={[
                            styles.routeChipKm,
                            active && styles.routeChipKmActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.routeChipKmText,
                              active && styles.routeChipKmTextActive,
                            ]}
                          >
                            {r.distanceKm} km
                          </Text>
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}
          <View style={styles.groupCard}>
            <View style={[styles.gpsRow, { marginBottom: 0 }]}>
              <View style={styles.gpsCol}>
                <Text style={styles.gpsLabel}>
                  Loading Point
                </Text>
                <Pressable
                  testID="add-trip-loading-point"
                  onPress={() => setShowLoadingMap(true)}
                  style={({ pressed }) => [
                    styles.gpsPicker,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons name="map" size={16} color={colors.brand} />
                  <Text
                    style={[
                      styles.gpsPickerText,
                      !selectedLp && styles.gpsPickerPlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {selectedLp?.name || "Tap to pick on map"}
                  </Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.muted} />
                </Pressable>
              </View>

              <Pressable
                testID="add-trip-swap-locations"
                onPress={onSwapLocations}
                style={({ pressed }) => [
                  styles.swapBtn,
                  pressed && { opacity: 0.8 },
                ]}
                hitSlop={6}
              >
                <Ionicons name="swap-horizontal" size={18} color="#B45309" />
              </Pressable>

              <View style={styles.gpsCol}>
                <Text style={styles.gpsLabel}>
                  Site Location
                </Text>
                <Pressable
                  testID="add-trip-sitelocation"
                  onPress={() => setShowDeliveryMap(true)}
                  style={({ pressed }) => [
                    styles.gpsPicker,
                    pressed && { opacity: 0.85 },
                  ]}
                >
                  <Ionicons
                    name={
                      deliveryLat != null && deliveryLng != null
                        ? "location"
                        : "map"
                    }
                    size={16}
                    color={
                      deliveryLat != null && deliveryLng != null
                        ? colors.success
                        : colors.brand
                    }
                  />
                  <Text
                    style={[
                      styles.gpsPickerText,
                      deliveryLat == null && styles.gpsPickerPlaceholder,
                    ]}
                    numberOfLines={1}
                  >
                    {deliveryAddress
                      ? deliveryAddress.split(",").slice(0, 2).join(",")
                      : deliveryLat != null && deliveryLng != null
                        ? `${deliveryLat.toFixed(4)}, ${deliveryLng.toFixed(4)}`
                        : "Tap to pick on map"}
                  </Text>
                  {deliveryLat != null && deliveryLng != null ? (
                    <Pressable
                      onPress={onClearDelivery}
                      hitSlop={8}
                      testID="add-trip-clear-sitelocation"
                    >
                      <Ionicons
                        name="close-circle"
                        size={14}
                        color={colors.muted}
                      />
                    </Pressable>
                  ) : (
                    <Ionicons name="chevron-forward" size={14} color={colors.muted} />
                  )}
                </Pressable>
              </View>
            </View>

            <View
              style={[
                styles.distanceBar,
                { marginBottom: 0, marginTop: spacing.sm },
              ]}
            >
            <View style={styles.distanceIconWrap}>
              <Ionicons name="analytics" size={16} color={colors.brand} />
            </View>
            <Text style={styles.distanceLabel}>Distance</Text>
            <Text style={styles.distanceValue} numberOfLines={1}>
              {distanceKm != null ? `${distanceKm} KM` : "—"}
            </Text>
            {distanceKm != null ? (
              <Pressable
                testID="add-trip-direction"
                onPress={() => setShowRouteMap(true)}
                hitSlop={6}
                style={({ pressed }) => [
                  styles.directionBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="navigate" size={13} color="#FFFFFF" />
                <Text style={styles.directionBtnText}>Direction</Text>
              </Pressable>
            ) : (
              <View style={styles.pendingBadge}>
                <Text style={styles.pendingBadgeText}>
                  Pick Loading Point + Site
                </Text>
              </View>
            )}
            </View>
          </View>
          {/* Purchase section (entered first) */}
          <View style={styles.groupCard}>
            <View style={styles.unitRow}>
              <View style={[styles.groupBadge, { backgroundColor: colors.warning, marginBottom: 0, flexDirection: "row", alignItems: "center", gap: 6 }]}>
                <Text style={styles.groupBadgeText}>PURCHASE QUANTITY</Text>
                {/* ⓘ — helper copy lives behind this icon; tap to show
                    the explanation, tap again to hide it. */}
                <Pressable
                  testID="purchase-info-icon"
                  onPress={() => setShowPurchaseInfo((v) => !v)}
                  hitSlop={8}
                >
                  <Ionicons
                    name="information-circle"
                    size={16}
                    color="#FFFFFF"
                  />
                </Pressable>
              </View>
              {/* Weight unit toggle — applied to BOTH purchase & sale so
                  a supervisor thinking in KG doesn't have to switch twice. */}
              <View style={styles.unitToggle} testID="weight-unit-toggle">
                <Pressable
                  testID="unit-ton"
                  onPress={() => switchUnit("ton")}
                  style={[
                    styles.unitToggleBtn,
                    weightUnit === "ton" && styles.unitToggleBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.unitToggleText,
                      weightUnit === "ton" && styles.unitToggleTextActive,
                    ]}
                  >
                    M.Ton
                  </Text>
                </Pressable>
                <Pressable
                  testID="unit-kg"
                  onPress={() => switchUnit("kg")}
                  style={[
                    styles.unitToggleBtn,
                    weightUnit === "kg" && styles.unitToggleBtnActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.unitToggleText,
                      weightUnit === "kg" && styles.unitToggleTextActive,
                    ]}
                  >
                    KG
                  </Text>
                </Pressable>
              </View>
            </View>
            {/* Helper copy — hidden by default, shown only while the
                ⓘ icon on the PURCHASE QUANTITY badge is toggled on. */}
            {showPurchaseInfo ? (
              <Text style={styles.groupHint} testID="purchase-info-text">
                Required — what you paid the seller. Used to track profit per trip.
              </Text>
            ) : null}
            {/* Two OPTIONAL photos, side by side: the weigh slip and the
                royalty / e-way bill. A missing weigh slip is flagged on the
                Trip Card instead of blocking the save. */}
            <View style={styles.photoRow}>
              <View style={{ flex: 1 }}>
                <BillPhotoField
                  testID="add-trip-bill-photo"
                  label="Weigh Slip"
                  value={billPhoto}
                  compact
                  onChange={(uri) => setBillPhoto(uri)}
                />
              </View>
              <View style={{ width: spacing.md }} />
              <View style={{ flex: 1 }}>
                <BillPhotoField
                  testID="add-trip-royalty-photo"
                  label="Royalty / E-Way Bill"
                  value={royaltyPhoto}
                  compact
                  onChange={(uri) => setRoyaltyPhoto(uri)}
                />
              </View>
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Field
                  testID="add-trip-purchase-qty"
                  label={weightUnit === "kg" ? "Quantity (KG) *" : "Quantity (Ton) *"}
                  placeholder="0.00"
                  value={purchaseQty}
                  onChangeText={(v) => {
                    setPurchaseQty(v);
                    // Auto-mirror to sale unless user has manually changed sale
                    if (!saleQtyManual) setQty(v);
                    if (errors.purchaseQuantity)
                      setErrors((e) => ({ ...e, purchaseQuantity: undefined }));
                  }}
                  keyboardType="decimal-pad"
                  mono
                  error={errors.purchaseQuantity}
                />
              </View>
              <View style={{ width: spacing.md }} />
              <View style={{ flex: 1 }}>
                <Field
                  testID="add-trip-purchase-rate"
                  label={weightUnit === "kg" ? "Rate (₹/KG) *" : "Rate (₹/Ton) *"}
                  placeholder="0.00"
                  value={purchaseRate}
                  onChangeText={(v) => {
                    setPurchaseRate(v);
                    if (errors.purchaseRate)
                      setErrors((e) => ({ ...e, purchaseRate: undefined }));
                  }}
                  keyboardType="decimal-pad"
                  mono
                  error={errors.purchaseRate}
                />
              </View>
            </View>
            <View style={[styles.totalPill, { backgroundColor: "#FEF3C7", borderColor: "#FDE68A" }]}>
              <Text style={[styles.totalPillLabel, { color: "#92400E" }]}>
                Total Cost
              </Text>
              <Text testID="add-trip-purchase-amount" style={[styles.totalPillValue, { color: "#92400E" }]}>
                {formatCurrency(purchaseAmount)}
              </Text>
            </View>
            {showPaymentType ? (
              <View style={styles.paymentSourceWrap} testID="payment-source">
                <View style={styles.paymentHeaderRow}>
                  <Text style={styles.paymentSourceLabel}>Payment Type</Text>
                  <Text style={styles.advanceBalPill}>
                    Balance: {formatCurrency(paymentTypeBalance ?? 0)}
                  </Text>
                </View>
                <View style={styles.paymentSourceRow}>
                  <Pressable
                    testID="payment-source-advance"
                    onPress={() => setPaymentSource("advance")}
                    style={[
                      styles.paymentSourceBtn,
                      paymentSource === "advance" &&
                        styles.paymentSourceBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.paymentSourceText,
                        paymentSource === "advance" &&
                          styles.paymentSourceTextActive,
                      ]}
                    >
                      Advance Payment
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="payment-source-admin"
                    onPress={() => setPaymentSource("admin_paid")}
                    style={[
                      styles.paymentSourceBtn,
                      paymentSource === "admin_paid" &&
                        styles.paymentSourceBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.paymentSourceText,
                        paymentSource === "admin_paid" &&
                          styles.paymentSourceTextActive,
                      ]}
                    >
                      Company Payment
                    </Text>
                  </Pressable>
                </View>
                {paymentSource === "advance" &&
                paymentTypeBalance !== null &&
                purchaseAmount > paymentTypeBalance ? (
                  <Text style={styles.paymentSourceWarn}>
                    ⚠️ Insufficient Advance Balance — you only have{" "}
                    {formatCurrency(paymentTypeBalance)}. Ask your admin for a
                    fresh advance or switch to Company Payment.
                  </Text>
                ) : (
                  <Text style={styles.paymentSourceHint}>
                    {paymentSource === "advance"
                      ? `${formatCurrency(purchaseAmount)} will be deducted from your advance balance.`
                      : "This trip won't touch your advance balance — company paid the seller directly."}
                  </Text>
                )}
              </View>
            ) : null}
          </View>

          {/* Sale section — hidden for supervisors */}
          {hideSale ? null : (
          <View style={styles.groupCard}>
            <View style={[styles.groupBadge, { backgroundColor: colors.success }]}>
              <Text style={styles.groupBadgeText}>SALE QUANTITY</Text>
            </View>
            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Field
                  testID="add-trip-qty"
                  label={weightUnit === "kg" ? "Quantity (KG) *" : "Quantity (Ton) *"}
                  placeholder="0.00"
                  value={qty}
                  onChangeText={(v) => {
                    setQty(v);
                    // User is manually editing sale qty — break the auto-link
                    setSaleQtyManual(true);
                    if (errors.quantity)
                      setErrors((e) => ({ ...e, quantity: undefined }));
                  }}
                  keyboardType="decimal-pad"
                  mono
                  error={errors.quantity}
                />
              </View>
              <View style={{ width: spacing.md }} />
              <View style={{ flex: 1 }}>
                <Field
                  testID="add-trip-rate"
                  label={weightUnit === "kg" ? "Rate (₹/KG) *" : "Rate (₹/Ton) *"}
                  placeholder="0.00"
                  value={rate}
                  onChangeText={(v) => {
                    setRate(v);
                    if (errors.rate)
                      setErrors((e) => ({ ...e, rate: undefined }));
                  }}
                  keyboardType="decimal-pad"
                  mono
                  error={errors.rate}
                />
              </View>
            </View>
            <View style={[styles.totalPill, { backgroundColor: "#DCFCE7", borderColor: "#86EFAC" }]}>
              <Text style={[styles.totalPillLabel, { color: colors.success }]}>
                Total Amount
              </Text>
              <Text testID="add-trip-amount" style={[styles.totalPillValue, { color: colors.success }]}>
                {formatCurrency(saleAmount)}
              </Text>
            </View>
          </View>
          )}

          <SelectRow
            testID="add-trip-vehicle"
            label="Vehicle *"
            value={vehNum}
            placeholder="Select vehicle"
            onPress={() => setShowVeh(true)}
            error={errors.vehicle}
          />
          {/* Driver + bhatta — hidden when the Drivers module is toggled
              off for this user. On edit, the trip's existing driverId is
              kept as-is in state, so saving never wipes it. Drivers see
              this section too (Loading step); their own driver row is
              locked so they can't reassign the load. */}
          {showDriverSection ? (
            <>
          <SelectRow
            testID="add-trip-driver"
            label="Driver *"
            value={driverName}
            placeholder="Select driver"
            onPress={() => setShowDriver(true)}
            error={errors.driver}
            locked={isDriver}
          />
          {/* Driver bhatta — shown with the Driver section. It stays
              disabled until a driver is picked; on Save the amount is written
              automatically as that driver's daily bhatta record. */}
          <View
            style={[
              styles.allowanceBox,
              (!driverId || allowanceLocked) && styles.allowanceBoxDisabled,
            ]}
          >
            <Field
              testID="add-trip-allowance"
              label={
                driverName
                  ? `Bhatta for ${driverName} (optional)`
                  : "Bhatta (optional)"
              }
              placeholder={driverId ? "Enter amount" : "Select driver first"}
              value={driverAllowance}
              editable={!!driverId && !allowanceLocked}
              onChangeText={(v) =>
                setDriverAllowance(v.replace(/[^\d.]/g, ""))
              }
              keyboardType="decimal-pad"
              mono
            />
            <Text style={styles.allowanceHint}>
              {allowanceLocked
                ? `Auto-filled from ${driverName || "driver"} bhatta — locked on Approve.`
                : driverId
                  ? `Auto-added on Save under ${driverName || "this driver"} for ${dateText}. Track it in Driver → Bhatta.`
                  : "Select a driver to add a bhatta amount. It is auto-added on Save under that driver."}
            </Text>
          </View>

          {/* Driver Advance — two companion fields:
              1) "Give Advance for Trip"  → ADDS a new advance (wallet ↑).
              2) "Use from Advance"       → DEDUCTS from existing wallet (wallet ↓).
              Both are optional and both tag the resulting expense row
              with this trip's id so the driver's advance history shows
              a "View Trip" link. The design mirrors the supervisor-advance
              workflow where the admin can give AND use money in one go
              from the trip creation screen.
              Hidden for drivers on the Loading page (per client request)
              — drivers only get the Payment Type section; advances are
              given from the Advances page by the admin. */}
          {driverId && !isDriver ? (
            <View
              style={styles.allowanceBox}
              testID="add-trip-driver-advance-box"
            >
              <View style={styles.advanceBalanceRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.advanceBalanceLbl}>
                    Driver Advance Wallet
                  </Text>
                  <Text
                    style={[
                      styles.advanceBalanceAmt,
                      driverAdvanceBalance <= 0 && { color: colors.muted },
                    ]}
                    testID="add-trip-driver-advance-balance"
                  >
                    {formatCurrency(driverAdvanceBalance)}
                  </Text>
                </View>
              </View>

              {/* ---- Give Advance for Trip ---- */}
              <Field
                testID="add-trip-advance-give"
                label="Give Advance for Trip (optional)"
                placeholder="Enter amount to give"
                value={advanceGive}
                onChangeText={(v) => setAdvanceGive(v.replace(/[^\d.]/g, ""))}
                keyboardType="decimal-pad"
                mono
              />
              {advanceGive && parseFloat(advanceGive) > 0 ? (
                <>
                  <View style={styles.advanceMethodRow}>
                    {ADVANCE_METHODS.map((m) => (
                      <Pressable
                        key={m}
                        onPress={() => setAdvanceGiveMethod(m)}
                        style={[
                          styles.advanceMethodBtn,
                          advanceGiveMethod === m &&
                            styles.advanceMethodBtnActive,
                        ]}
                        testID={`add-trip-advance-method-${m}`}
                      >
                        <Text
                          style={[
                            styles.advanceMethodText,
                            advanceGiveMethod === m &&
                              styles.advanceMethodTextActive,
                          ]}
                        >
                          {m}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                  {/* Payment source toggle — mirrors the supervisor
                      Advance Payment vs Company Payment toggle so the
                      admin can decide whether this advance should flow
                      through the driver's wallet or be a one-off cash
                      hand-off that doesn't affect the balance. */}
                  <View style={styles.advanceSourceRow}>
                    <Pressable
                      onPress={() => setAdvanceGiveSource("advance")}
                      style={[
                        styles.advanceSourceBtn,
                        advanceGiveSource === "advance" &&
                          styles.advanceSourceBtnActive,
                      ]}
                      testID="add-trip-advance-source-wallet"
                    >
                      <Text
                        style={[
                          styles.advanceSourceText,
                          advanceGiveSource === "advance" &&
                            styles.advanceSourceTextActive,
                        ]}
                      >
                        Driver Wallet
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setAdvanceGiveSource("admin_paid")}
                      style={[
                        styles.advanceSourceBtn,
                        advanceGiveSource === "admin_paid" &&
                          styles.advanceSourceBtnActive,
                      ]}
                      testID="add-trip-advance-source-admin"
                    >
                      <Text
                        style={[
                          styles.advanceSourceText,
                          advanceGiveSource === "admin_paid" &&
                            styles.advanceSourceTextActive,
                        ]}
                      >
                        Admin Direct Pay
                      </Text>
                    </Pressable>
                  </View>
                  <Text style={styles.allowanceHint}>
                    {advanceGiveSource === "advance"
                      ? "Credited to the driver's wallet — reduces when they use advance on trips."
                      : "Cash handed over directly — logged for audit but does not touch the wallet balance."}
                  </Text>
                </>
              ) : null}

              {/* ---- Use from Advance ---- */}
              <View style={{ height: spacing.sm }} />
              <Field
                testID="add-trip-advance-use"
                label="Use from Advance (optional)"
                placeholder={
                  driverAdvanceBalance > 0
                    ? `Max ${formatCurrency(driverAdvanceBalance)}`
                    : "No advance available"
                }
                value={advanceUse}
                editable={driverAdvanceBalance > 0}
                onChangeText={(v) => setAdvanceUse(v.replace(/[^\d.]/g, ""))}
                keyboardType="decimal-pad"
                mono
                right={
                  driverAdvanceBalance > 0 ? (
                    <Pressable
                      onPress={() =>
                        setAdvanceUse(
                          String(Math.round(driverAdvanceBalance)),
                        )
                      }
                      style={styles.advanceAllBtn}
                      testID="add-trip-use-all-advance"
                    >
                      <Text style={styles.advanceAllBtnText}>Use All</Text>
                    </Pressable>
                  ) : null
                }
              />
              <Text style={styles.allowanceHint}>
                Give & Use are both optional. On Save, each creates its
                own row in the driver&apos;s advance history, tagged to
                this trip.
              </Text>
            </View>
          ) : null}
            </>
          ) : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-trip-save"
            label={
              saving
                ? "Saving..."
                : isApproveMode
                  ? "Approve & Publish"
                  : editing
                    ? existingStatus === "new"
                      ? "Save & Move to Draft"
                      : "Update Trip"
                    : isSupervisor
                      ? "Save as Draft"
                      : "Save Trip"
            }
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      <PickerModal
        visible={showCust}
        onClose={() => setShowCust(false)}
        title="Select Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, hint: c.phone }))}
        onSelect={(id) => {
          setCustomerId(id);
          setErrors((e) => ({ ...e, customer: undefined }));
        }}
        emptyText="No customers yet"
        onAddNew={
          !isSupervisor || me?.permissions?.canAddCustomer !== false
            ? () =>
                router.push({
                  pathname: "/add-customer",
                  params: { pickerReturn: "1" },
                })
            : undefined
        }
      />
      <PickerModal
        visible={showMat}
        onClose={() => setShowMat(false)}
        title="Select Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          setMaterialId(id);
          setErrors((e) => ({ ...e, material: undefined }));
        }}
        emptyText="No materials yet"
        onAddNew={
          !isSupervisor || me?.permissions?.canAccessMaterials !== false
            ? () =>
                router.push({
                  pathname: "/add-material",
                  params: { pickerReturn: "1" },
                })
            : undefined
        }
      />
      <PickerModal
        visible={showVeh}
        onClose={() => setShowVeh(false)}
        title="Select Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => {
          setVehicleId(id);
          setErrors((e) => ({ ...e, vehicle: undefined }));
        }}
        emptyText="No vehicles yet"
        onAddNew={
          !isSupervisor || me?.permissions?.canAddVehicle !== false
            ? () =>
                router.push({
                  pathname: "/add-vehicle",
                  params: { pickerReturn: "1" },
                })
            : undefined
        }
      />
      <PickerModal
        visible={showDriver}
        onClose={() => setShowDriver(false)}
        title="Select Driver"
        options={drivers.map((d) => ({
          id: d.id,
          label: d.name,
          hint: d.phone,
        }))}
        onSelect={(id) => {
          setDriverId(id);
          setErrors((e) => ({ ...e, driver: undefined }));
        }}
        emptyText="No drivers yet"
        onAddNew={
          !isSupervisor || me?.permissions?.canAddDriver !== false
            ? () =>
                router.push({
                  pathname: "/add-driver",
                  params: { pickerReturn: "1" },
                })
            : undefined
        }
      />
      <PickerModal
        visible={showLoadingPointPicker}
        onClose={() => setShowLoadingPointPicker(false)}
        title="Select Loading Point"
        options={loadingPoints.map((lp) => ({
          id: lp.id,
          label: lp.name,
          hint:
            lp.lat != null && lp.lng != null
              ? `${lp.lat.toFixed(4)}, ${lp.lng.toFixed(4)}`
              : "No GPS pin",
        }))}
        onSelect={(id) => setLoadingPointId(id)}
        emptyText="No loading points yet — tap 'Use current location' above"
        headerAction={{
          label: "Use current location",
          hint: "Auto-save this spot as a new loading point",
          icon: <Ionicons name="locate" size={16} color={colors.success} />,
          loading: capturingLoading,
          onPress: onUseCurrentLocationForLoadingPoint,
          testID: "picker-lp-use-location",
        }}
        onAddNew={() =>
          router.push({
            pathname: "/add-loading-point",
            params: { pickerReturn: "1" },
          })
        }
      />

      {/* Map picker for Loading Point — search / pan / current location */}
      <LocationPickerModal
        visible={showLoadingMap}
        onClose={() => setShowLoadingMap(false)}
        onConfirm={onLoadingMapSave}
        title="Loading Point"
        initial={
          selectedLp && selectedLp.lat != null && selectedLp.lng != null
            ? {
                address: selectedLp.name,
                lat: selectedLp.lat,
                lng: selectedLp.lng,
              }
            : null
        }
      />
      {/* Map picker for Site Location (delivery point) */}
      <LocationPickerModal
        visible={showDeliveryMap}
        onClose={() => setShowDeliveryMap(false)}
        onConfirm={onDeliveryMapSave}
        title="Site Location"
        initial={
          deliveryLat != null && deliveryLng != null
            ? {
                address: deliveryAddress,
                lat: deliveryLat,
                lng: deliveryLng,
              }
            : null
        }
      />
      {/* Driving-route preview (Direction button on the distance bar) */}
      <RouteMapModal
        visible={showRouteMap}
        origin={
          selectedLp
            ? { lat: selectedLp.lat, lng: selectedLp.lng, label: selectedLp.name }
            : null
        }
        destination={
          deliveryLat != null && deliveryLng != null
            ? { lat: deliveryLat, lng: deliveryLng, label: siteLandmark }
            : null
        }
        onClose={() => setShowRouteMap(false)}
      />
    </View>
  );
}

function defaultDate() {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}

function parseDate(t: string): string | null {
  const m = t.trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const day = parseInt(m[1], 10);
  const mon = parseInt(m[2], 10) - 1;
  const year = parseInt(m[3], 10);
  const d = new Date(year, mon, day);
  if (isNaN(d.getTime())) return null;
  return d.toISOString();
}

function isoToDateText(iso: string): string {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}-${mm}-${d.getFullYear()}`;
}

const styles = StyleSheet.create({
  allowanceBox: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  allowanceBoxDisabled: {
    opacity: 0.65,
  },
  allowanceHint: {
    fontSize: 11,
    color: colors.muted,
    marginTop: 4,
    marginHorizontal: spacing.sm,
  },
  // Driver advance wallet row — big balance on the left and a quick
  // "Use All" button on the right so the admin can one-tap drain the
  // wallet. Appears above the "Use from Advance" input.
  advanceBalanceRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: spacing.xs,
    gap: spacing.sm,
  },
  advanceBalanceLbl: {
    fontSize: 11,
    color: colors.muted,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    fontWeight: "700",
  },
  advanceBalanceAmt: {
    fontSize: 18,
    color: colors.brandPrimary,
    fontWeight: "900",
    marginTop: 2,
  },
  advanceAllBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.sm,
  },
  advanceAllBtnText: {
    color: colors.brandPrimary,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  // Payment-method chip row shown below the "Give Advance for Trip"
  // input once the admin types an amount. Mirrors the chip style on
  // the Advances popup so the UX stays consistent.
  advanceMethodRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginTop: spacing.xs,
    marginHorizontal: spacing.sm,
    gap: 6,
  },
  advanceMethodBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  advanceMethodBtnActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  advanceMethodText: {
    fontSize: 12,
    color: colors.onSurface,
    fontWeight: "600",
  },
  advanceMethodTextActive: {
    color: colors.onBrand,
  },
  // Payment-source toggle (Driver Wallet / Admin Direct Pay) rendered
  // below the method chips. Reuses the paymentSource visual style
  // from the supervisor flow for consistency.
  advanceSourceRow: {
    flexDirection: "row",
    marginTop: spacing.sm,
    marginHorizontal: spacing.sm,
    gap: 6,
  },
  advanceSourceBtn: {
    flex: 1,
    paddingVertical: 8,
    alignItems: "center",
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  advanceSourceBtnActive: {
    backgroundColor: colors.brandPrimary,
    borderColor: colors.brandPrimary,
  },
  advanceSourceText: {
    fontSize: 13,
    color: colors.onSurface,
    fontWeight: "700",
  },
  advanceSourceTextActive: {
    color: colors.onBrand,
  },
  errorText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
    marginHorizontal: spacing.sm,
  },
  gpsRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    marginBottom: spacing.sm,
  },
  dcRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  dcCol: {
    flex: 1,
    minWidth: 0,
  },
  routeHistoryWrap: {
    marginBottom: spacing.sm,
    padding: 10,
    backgroundColor: colors.brandTertiary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
  },
  routeHistoryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
  },
  routeHistoryLabel: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.brand,
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  routeHistoryScroll: {
    gap: 8,
    paddingRight: 4,
  },
  routeChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    maxWidth: 260,
  },
  routeChipActive: {
    backgroundColor: colors.brand,
    borderColor: colors.brand,
  },
  routeChipText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurface,
    maxWidth: 90,
  },
  routeChipTextActive: {
    color: colors.onBrand,
  },
  routeChipKm: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.sm,
    backgroundColor: colors.brandSecondary,
    marginLeft: 2,
  },
  routeChipKmActive: {
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  routeChipKmText: {
    fontSize: 10,
    fontWeight: "900",
    color: colors.onBrandSecondary,
    fontFamily: monoFont,
  },
  routeChipKmTextActive: {
    color: colors.onBrand,
  },
  gpsCol: {
    flex: 1,
    minWidth: 0,
  },
  gpsLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
  req: { color: colors.onSurface, fontWeight: "900" },
  gpsPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 44,
    paddingHorizontal: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  gpsPickerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "700",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  gpsPickerPlaceholder: {
    color: colors.muted,
    fontWeight: "500",
    fontFamily: undefined as any,
  },
  swapBtn: {
    width: 34,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: "#FEF3C7",
    borderWidth: 1,
    borderColor: "#FDE68A",
    alignItems: "center",
    justifyContent: "center",
  },
  distanceBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
    borderWidth: 1,
    borderColor: colors.brandSecondary,
    marginBottom: spacing.sm,
  },
  distanceIconWrap: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  distanceLabel: {
    flex: 1, // pushes the value + badge to the right edge of the bar
    color: colors.brand,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  // No flex here — the value must never wrap ("116.6 KM" stays one line
  // and vertically centered with the label, icon and badge).
  distanceValue: {
    flexShrink: 0,
    color: colors.brand,
    fontSize: 15,
    fontWeight: "900",
    fontFamily: monoFont,
  },
  directionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brand,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  directionBtnText: {
    color: "#FFFFFF",
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.3,
  },
  pendingBadge: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  pendingBadgeText: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.2,
  },

  row: { flexDirection: "row" },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  loadingCta: {
    marginTop: spacing.md,
    backgroundColor: "#7C3AED",
    paddingVertical: 14,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  loadingCtaText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    letterSpacing: 0.3,
  },
  groupCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  // Side-by-side weigh slip + royalty/e-way bill photo inputs inside the
  // Purchase Quantity card.
  photoRow: {
    flexDirection: "row",
    alignItems: "flex-start",
  },
  groupBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.pill,
    marginBottom: spacing.md,
  },
  groupBadgeText: {
    color: "#fff",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  unitRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  unitToggle: {
    flexDirection: "row",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: 999,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.border,
  },
  unitToggleBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  unitToggleBtnActive: {
    backgroundColor: colors.brandPrimary,
  },
  unitToggleText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.3,
  },
  unitToggleTextActive: {
    color: "#FFFFFF",
  },
  groupHint: {
    color: colors.muted,
    fontSize: 12,
    marginBottom: spacing.md,
    marginTop: -spacing.sm,
  },
  totalPill: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  totalPillLabel: { fontWeight: "800", fontSize: 13 },
  totalPillValue: {
    fontFamily: monoFont,
    fontWeight: "800",
    fontSize: 18,
  },
  paymentSourceWrap: {
    marginTop: spacing.md,
    gap: 8,
  },
  paymentSourceLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  paymentSourceRow: {
    flexDirection: "row",
    gap: 8,
  },
  paymentSourceBtn: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  paymentSourceBtnActive: {
    borderColor: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
  },
  paymentSourceText: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.muted,
  },
  paymentSourceTextActive: {
    color: colors.brandPrimary,
  },
  paymentSourceHint: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
    lineHeight: 15,
  },
  paymentSourceWarn: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.danger,
    lineHeight: 17,
    backgroundColor: "#FEE2E2",
    padding: 8,
    borderRadius: 8,
  },
  paymentHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  advanceBalPill: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.brandPrimary,
    backgroundColor: colors.brandTertiary,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  advanceBalPillEmpty: {
    color: colors.muted,
    backgroundColor: colors.border,
  },
});
