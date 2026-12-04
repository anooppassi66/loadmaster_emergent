import { footerBar, footerPadBottom } from "../src/footerBar";
import { useLoadingPopup } from "../src/globalLoading";
import { customerBadge } from "../src/gstin";
import { KeyboardAvoidingView, KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { ActionPopup, appAlert } from "../src/ActionPopup";
import { markConvertTrip, markNewTrip } from "../src/newTripFlash";
import { SaleSection } from "../src/SaleSection";
import { podItemsPatch, purchasePhotosPatch, tripPodItems, tripPurchasePhotos, type PodItem } from "../src/BillPhotoPreview";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import {
  formatDcNo,
  addBhatta,
  addLoadingPoint,
  addTrip,
  addVehicle,
  clearAllBillPhotos,
  formatCurrency,
  getSupervisorBalance,
  getTrip,
  listCustomers,
  listDriverAdvanceCards,
  listDrivers,
  listBhattas,
  listExpenses,
  listLoadingPoints,
  listSuppliers,
  listMaterials,
  listTrips,
  listVehicles,
  pushSystemNotification,
  StorageQuotaError,
  updateTrip,
  updateCustomer,
  isWalletOnlyExpense,
} from "../src/store";
import type { Customer, Driver, LoadingPoint, Material, Trip, Vehicle } from "../src/types";
import { fullAddress, shippingList } from "../src/address";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, formCard, monoFont, radius, spacing, input, fieldLabelStyle } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { PendingDraftBanner } from "../src/PendingDraftBanner";
import { DateField } from "../src/DateField";

import { PurchaseQuantityCard } from "../src/PurchaseQuantityCard";
import { useBusinessType, useIsSupplier } from "../src/useIsSupplier";
import { BillPhotoField } from "../src/BillPhotoField";
import { apiAssignTripDc, apiPeekNextDc } from "../src/api";
import { isEntityPending } from "../src/sync";
import type { SupplierPaymentInfo } from "../src/SupplierPayFlow";
import { PaidNowField, paidNowAmount, paidNowError, type PaidMode } from "../src/PaidNowField";
import { RouteMapModal } from "../src/RouteMapModal";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import { hasAccess, useAuth } from "../src/auth";
import { consumeLastAdded } from "../src/pickerHints";
import { getCurrentCoordsDetailed, reverseGeocodeCoords, coordsLabel, haversineKm } from "../src/geo";
import { LocationPickerModal, type LocationPickerResult } from "../src/LocationPickerModal";
import Ionicons from "@react-native-vector-icons/ionicons";


type Errors = Partial<Record<
  | "customer"
  | "site"
  | "material"
  | "quantity"
  | "rate"
  | "purchaseQuantity"
  | "purchaseRate"
  | "date"
  | "dcNo"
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
  // Material Suppliers get the supplier-only form: no Driver, Trip
  // Bhatta, Vehicle or Loading Point / route fields.
  const isSupplier = useIsSupplier();
  const vehicleRequired = useBusinessType() === "vehicle_owner";
  // When the Super Admin turns OFF the Drivers module for this user, the
  // Driver picker and the driver bhatta box are hidden entirely and the
  // driver is no longer required to save a trip.
  const canDrivers = hasAccess(me, "canAccessDrivers") && !isSupplier;
  // Material Suppliers (vehicles module off) don't pick a vehicle.
  const canVehicles = hasAccess(me, "canAccessVehicles") && !isSupplier;
  // Drivers completing their assigned load (Loading step) also see the
  // driver section — bhatta + Driver Advance box with Payment Type chips
  // — so they can record the advance the admin handed them at the
  // loading point. `hasAccess` returns false for the driver role, so we
  // explicitly OR it in here.
  const showDriverSection = canDrivers || (isDriver && !isSupplier);
  const params = useLocalSearchParams<{ customerId?: string; editId?: string; mode?: string }>();
  const editing = !!params.editId;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  // Track existing status for edit mode (used for approve flow)
  const [existingStatus, setExistingStatus] = useState<"new" | "loading" | "draft" | "published" | undefined>(undefined);
  // Material Supply: purchase is mandatory only on the Assign Trip flow
  // (Mark Delivered from a New/Loading trip). Manual entry = optional.
  const purchaseRequired = isSupplier && (existingStatus === "new" || existingStatus === "loading");
  // "approve mode" = admin opens a draft to approve it. "Edit Draft"
  // passes mode=edit → plain edit; the trip stays a draft.
  const isApproveMode = editing && existingStatus === "draft" && !isSupervisor && params.mode !== "edit";
  // Hide Sale inputs whenever the trip is still in the Loading step
  // (status "new" from the Create-New-Trip flow, or "loading" once the
  // admin starts the loading step). Sale details only surface after the
  // load is captured (draft → publish). Supervisors never see sale at all.
  const isLoadingStep =
    editing &&
    (existingStatus === "new" || existingStatus === "loading");
  const hideSale = isSupervisor || isLoadingStep;
  // Edit Draft (admin, not approving): purchase side ONLY. Sale qty/rate,
  // total and POD are entered on the Approve & Publish page. Their saved
  // values stay untouched (state still carries them into the payload).
  const isDraftEdit = editing && existingStatus === "draft" && !isApproveMode && !isSupervisor;

  const [customerId, setCustomerId] = useState<string | null>(
    params.customerId || null,
  );
  // True while the user is away on THIS form's "+ Add New" customer flow.
  const pickedFromHereRef = useRef(false);
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);
  // Optional daily bhatta (allowance) for the selected driver — written
  // as a separate driver_bhattas record on save, keyed to the trip date.
  const [driverAllowance, setDriverAllowance] = useState("");
  const [allowanceLocked, setAllowanceLocked] = useState(false);
  // Live cached balance for the currently-selected driver. Powers the
  // Payment Type "Balance: ₹X" pill on the driver's Loading page.
  // Updated whenever the driver picker changes so the number here
  // always matches what the Advances screen shows.
  const [driverAdvanceBalance, setDriverAdvanceBalance] = useState(0);
  const [dcNo, setDcNo] = useState("");
  const [existingGstTrip, setExistingGstTrip] = useState(false);
  // Set once the admin types/clears the DC field by hand — stops the
  // next-serial prefill from overwriting their choice (or their blank).
  const dcTouchedRef = useRef(false);
  // Purchase photos (any number) — weigh slip, royalty, e-way bill …
  const [purchasePhotos, setPurchasePhotos] = useState<string[]>([]);
  // Optional proof-of-delivery photo on the SALE card (client request,
  // Oct 2026) — same podPhoto field the End Trip sheet writes.
  // Multiple POD photos (Jun 2026) — front, back and any others.
  const [podItems, setPodItems] = useState<PodItem[]>([]);
  // Site location text — auto-filled from the GPS Site Location pin's
  // address (first segment) or restored when editing a trip.
  const [siteLandmark, setSiteLandmark] = useState("");
  // Material Supply: optional typed lorry number (no Vehicles module).
  const [supVehicleNo, setSupVehicleNo] = useState("");
  // "Tap to pick a recent location" — the same picker the Create New
  // Trip page uses, brought here per client request (Oct 2026): recent
  // site texts newest-first, ✕ removes stale ones, "Type new location…"
  // switches to free text. Writes into siteLandmark so the ledger/PDF
  // keep working unchanged. Shares the hidden-list storage key with the
  // Create New Trip page so a removal applies on both forms.
  const [pastSites, setPastSites] = useState<string[]>([]);
  const [hiddenSites, setHiddenSites] = useState<Set<string>>(new Set());
  const [showSitePicker, setShowSitePicker] = useState(false);
  const [siteTyped, setSiteTyped] = useState(false);
  // Optional sections start collapsed (Dec 2026 UX review).
  const [routeOpen, setRouteOpen] = useState(false);
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  // The picked customer's own Shipping Addresses → one-tap chips.
  const custShips = useMemo(
    () => shippingList(customers.find((c) => c.id === customerId)),
    [customers, customerId],
  );
  // Loading Point + delivery coords (offline Haversine distance calc)
  const [loadingPoints, setLoadingPoints] = useState<LoadingPoint[]>([]);
  // Supplier the purchase is booked to (Supplier Ledger). Auto-filled from
  // the loading point's supplier until the user picks one themselves.
  const [suppliers, setSuppliers] = useState<Customer[]>([]);
  const [purchaseSupplierId, setPurchaseSupplierId] = useState<string | null>(null);
  const supplierPickedRef = useRef(false);
  const [showSupplierPicker, setShowSupplierPicker] = useState(false);
  // Paid-now to the supplier (admin): saved on the trip, so the purchase
  // and its payment are one entry — never a second ledger row to forget.
  const [paidMode, setPaidMode] = useState<PaidMode>("none");
  const [paidPart, setPaidPart] = useState("");
  const [paidMethod, setPaidMethod] = useState("Cash");
  const [paidErr, setPaidErr] = useState<string | undefined>();
  const [paidViaUpi, setPaidViaUpi] = useState<number>(0);
  const [loadingPointId, setLoadingPointId] = useState<string | null>(null);
  const [deliveryLat, setDeliveryLat] = useState<number | null>(null);
  const [deliveryLng, setDeliveryLng] = useState<number | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState<string>("");
  const [deliveryPlaceId, setDeliveryPlaceId] = useState<string | null>(null);
  const [deliveryPlaceName, setDeliveryPlaceName] = useState<string | null>(null);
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
  // Saved-rate auto-fill: customer rate > material sale rate; material buy
  // rate for purchase. Only fills an EMPTY box (or one we filled ourselves),
  // so restored drafts / edited trips / typed values are never overwritten.
  const [rateSrc, setRateSrc] = useState<"customer" | "material" | null>(null);
  const saleAutoRef = useRef(false);
  const buyAutoRef = useRef(false);
  const rateRef = useRef("");
  const buyRateRef = useRef("");
  // Load-linked expenses (Jun 2026): "+ Add Expenses" opens the existing
  // Expenses page with this id; every expense saved there carries
  // tripId = this id. A new trip gets its id up-front so the link holds
  // once the trip is saved with the same id.
  const [newTripId, setNewTripId] = useState(
    () => `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
  );
  const [tripExpenses, setTripExpenses] = useState<{ total: number; count: number }>({
    total: 0,
    count: 0,
  });
  // Payment source: whose cash paid the seller for this trip's purchase.
  // Only surfaced to supervisors — admins & super admins treat all trips
  // as "admin_paid" implicitly (no advance ledger to deduct from).
  const [paymentSource, setPaymentSource] = useState<"advance" | "admin_paid">(
    "advance",
  );
  // Set when the purchase is paid via Pay Now (UPI QR scan) while this
  // form is open — merged into the save payload so a brand-new trip
  // carries its payment record from the start.
  const [purchasePaidInfo, setPurchasePaidInfo] =
    useState<SupplierPaymentInfo | null>(null);
  // The paymentSource saved on the trip record being edited (may be
  // undefined for legacy trips). Admins don't see the Payment Type
  // picker, so on edit/approve we write THIS back verbatim — publishing
  // must never wipe a supervisor/driver's "advance" choice off the
  // advance ledger.
  const [originalPaymentSource, setOriginalPaymentSource] = useState<
    "advance" | "admin_paid" | undefined
  >(undefined);
  // The driver whose advance wallet the purchase was charged to (set by
  // the Loading sheet for every role, Oct 2026). Admins don't see the
  // picker, so on edit/approve this is written back verbatim — exactly
  // like originalPaymentSource above.
  const [originalAdvanceWalletDriverId, setOriginalAdvanceWalletDriverId] =
    useState<string | null | undefined>(undefined);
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
  // Every trip in this business — used to reject duplicate DC numbers
  // when the admin types one manually (client request, Oct 2026).
  const [allTripsList, setAllTripsList] = useState<Trip[]>([]);
  const [saving, setSaving] = useState(false);
  // Save popup state machine (client request, Oct 2026): a clean centered
  // modal replaces the old inline "Saving..." button label.
  // hidden → saving → success | error (error → Retry re-runs the save).
  const [saveModal, setSaveModal] = useState<
    "hidden" | "saving" | "error"
  >("hidden");
  useLoadingPopup(saveModal === "saving", "Saving trip...");
  // null = not applicable, true = backend confirmed, false = still in the
  // offline outbox (honestly reported as "will sync when online").
  // Hard re-entrancy guard: rapid double-taps must never create
  // duplicate trips, even before the first render disables the button.
  const saveBusyRef = useRef(false);
  // Preserve the in-progress trip across App Lock / process death
  // (client request, Oct 2026). Create mode only — editing reloads the
  // saved trip. Photos are NOT drafted (data URIs would be too heavy).
  const tripDraft = useFormDraft(
    "add-trip-new",
    {
      customerId,
      materialId,
      vehicleId,
      driverId,
      driverAllowance,
      dcNo,
      siteLandmark,
      loadingPointId,
      deliveryLat,
      deliveryLng,
      deliveryAddress,
      deliveryPlaceId,
      deliveryPlaceName,
      qty,
      rate,
      purchaseQty,
      purchaseRate,
      dateText,
      saleQtyManual,
      // Keeps "+ Add Expenses" links valid after a draft restore.
      newTripId,
    },
    (d) => {
      // Opened from a customer's page (+ Trip) → that customer always wins
      // over whatever customer an older draft had. The old draft's site and
      // DC belong to the other customer, so they are not carried over.
      const otherCustomer =
        !!params.customerId && !!d.customerId && d.customerId !== params.customerId;
      if (params.customerId) setCustomerId(params.customerId);
      else if (d.customerId !== undefined) setCustomerId(d.customerId as any);
      if (otherCustomer) {
        delete d.dcNo;
        delete d.siteLandmark;
        delete d.deliveryLat;
        delete d.deliveryLng;
        delete d.deliveryAddress;
        delete d.deliveryPlaceId;
        delete d.deliveryPlaceName;
      }
      if (d.materialId !== undefined) setMaterialId(d.materialId as any);
      if (d.vehicleId !== undefined) setVehicleId(d.vehicleId as any);
      if (d.driverId !== undefined) setDriverId(d.driverId as any);
      if (d.driverAllowance !== undefined)
        setDriverAllowance(String(d.driverAllowance));
      if (d.dcNo !== undefined) setDcNo(String(d.dcNo));
      if (d.siteLandmark !== undefined) setSiteLandmark(String(d.siteLandmark));
      if (d.loadingPointId !== undefined)
        setLoadingPointId(d.loadingPointId as any);
      if (d.deliveryLat !== undefined) setDeliveryLat(d.deliveryLat as any);
      if (d.deliveryLng !== undefined) setDeliveryLng(d.deliveryLng as any);
      if (d.deliveryAddress !== undefined)
        setDeliveryAddress(String(d.deliveryAddress));
      if (d.deliveryPlaceId !== undefined) setDeliveryPlaceId(d.deliveryPlaceId as any);
      if (d.deliveryPlaceName !== undefined) setDeliveryPlaceName(d.deliveryPlaceName as any);
      if (d.qty !== undefined) setQty(String(d.qty));
      if (d.rate !== undefined) setRate(String(d.rate));
      if (d.purchaseQty !== undefined) setPurchaseQty(String(d.purchaseQty));
      if (d.purchaseRate !== undefined)
        setPurchaseRate(String(d.purchaseRate));
      if (d.dateText !== undefined) setDateText(String(d.dateText));
      if (d.saleQtyManual !== undefined) setSaleQtyManual(!!d.saleQtyManual);
      if (typeof d.newTripId === "string" && d.newTripId) setNewTripId(d.newTripId);
    },
    { enabled: !editing },
  );
  // Leaving the form (Back / navigating away) = the entry was abandoned →
  // drop the draft so the next Manual Entry opens fresh. App Lock and
  // backgrounding don't unmount the screen, so that restore still works.
  const tripDraftRef = useRef(tripDraft);
  tripDraftRef.current = tripDraft;
  useEffect(() => () => tripDraftRef.current.clear(), []);
  // The trip's original creator when editing — preserved on save so the
  // "Created by" line never disappears (null when the trip never had one,
  // e.g. quick-created via Create New Trip before attribution existed).
  const [existingCreatedBy, setExistingCreatedBy] = useState<string | null>(
    null,
  );
  const scrollRef = useRef<KeyboardAwareScrollViewRef>(null);
  // Save validation → scroll the FIRST invalid field into view (stops there).
  const anchors = useRef<Record<string, View | null>>({});
  const anchorRef = (k: string) => (el: View | null) => {
    anchors.current[k] = el;
  };
  const scrollY = useRef(0);
  const scrollToField = (k: string) => {
    const key = k === "dcNo" ? "date" : k === "rate" ? "quantity" : k === "purchaseRate" ? "purchaseQuantity" : k;
    const el = anchors.current[key];
    const sv: any = scrollRef.current;
    if (!el || !sv?.measureInWindow) return sv?.scrollTo?.({ y: 0, animated: true });
    sv.measureInWindow((_x: number, svTop: number) => {
      el.measureInWindow((_x2: number, y: number) => {
        sv.scrollTo({ y: Math.max(0, scrollY.current + (y - svTop) - 16), animated: true });
      });
    });
  };

  // Remove a stale site from the recent-locations picker (shared with
  // the Create New Trip page via the "hidden_site_locations" key).
  const hideSite = useCallback(
    async (site: string) => {
      const next = new Set(hiddenSites);
      next.add(site.toLowerCase());
      setHiddenSites(next);
      setPastSites((p) =>
        p.filter((s) => s.toLowerCase() !== site.toLowerCase()),
      );
      try {
        await AsyncStorage.setItem(
          "hidden_site_locations",
          JSON.stringify([...next]),
        );
      } catch {
        /* non-fatal */
      }
    },
    [hiddenSites],
  );

  const load = useCallback(async () => {
    const [c, m, v, dr, lps, allTrips, sups] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
      listLoadingPoints(),
      listTrips(),
      listSuppliers(),
    ]);
    setSuppliers(sups);
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
    setLoadingPoints(lps);
    setAllTripsList(allTrips);
    // DC / No prefill (client request, Oct 2026): a NEW trip form shows
    // the next running serial (highest existing DC + 1) instead of the
    // old "Auto" text. Editing keeps the trip's own DC; a manually
    // typed/cleared value is never overwritten.
    if (!params.editId && !dcTouchedRef.current) {
      // Only the server's exact next serial is shown (no local "max + 1"
      // guess that could jump). Offline / Super Admin → blank "Auto":
      // the server assigns the serial when the trip is saved.
      apiPeekNextDc().then((dc) => {
        if (dc && !dcTouchedRef.current) setDcNo(dc);
      });
    }
    // Distinct previously-used site locations, most recent first, minus
    // the ones the user removed via the picker's ✕.
    const seen = new Set<string>();
    const sites: string[] = [];
    const sortedTrips = [...allTrips].sort((a, b) =>
      (b.createdAt || b.date || "").localeCompare(a.createdAt || a.date || ""),
    );
    for (const t of sortedTrips) {
      const s = (t.siteLandmark || t.siteLocation || "").trim();
      if (!s) continue;
      const key = s.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      sites.push(s);
      if (sites.length >= 50) break;
    }
    let hidden = new Set<string>();
    try {
      const raw = await AsyncStorage.getItem("hidden_site_locations");
      if (raw) hidden = new Set(JSON.parse(raw));
    } catch {
      /* ignore corrupt cache */
    }
    setHiddenSites(hidden);
    setPastSites(sites.filter((s) => !hidden.has(s.toLowerCase())));
    // DC numbers are NOT suggested or assigned here anymore (client
    // spec, Oct 2026) — the backend generates one only at Trip End.
    // If we just returned from an inline "+ Add New" picker flow, auto-select
    // the newly-created record so the user doesn't have to re-open the picker
    // and hunt for it. Clears the hints so a subsequent visit is clean.
    const newCust = consumeLastAdded("customer");
    // Opened for a specific customer (+ Trip) → only a customer created
    // from THIS form's picker (it replaces the preselect via the param-less
    // picker flow) may win; a hint from elsewhere is just discarded.
    if (newCust && c.some((x) => x.id === newCust) && !(params.customerId && !pickedFromHereRef.current)) {
      setCustomerId(newCust);
      setErrors((e) => ({ ...e, customer: undefined }));
    }
    pickedFromHereRef.current = false;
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
  }, [params.editId, params.customerId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Linked expenses — refreshed every time we come back from the
  // Expenses page so Total Expenses and Net Profit update instantly.
  const expLinkId = params.editId ? String(params.editId) : newTripId;
  useFocusEffect(
    useCallback(() => {
      (async () => {
        const all = await listExpenses();
        const mine = all.filter((e) => e.tripId === expLinkId && !isWalletOnlyExpense(e));
        setTripExpenses({
          total: +mine.reduce((s2, e) => s2 + (Number(e.amount) || 0), 0).toFixed(2),
          count: mine.length,
        });
      })();
    }, [expLinkId]),
  );

  const resolveAutoBhatta = useCallback(
    async (
      drvId?: string | null,
      tripId?: string,
    ): Promise<{ amount: string; locked: boolean }> => {
      if (!editing || !drvId) return { amount: "", locked: false };
      const list = await listBhattas();
      // ONLY the trip-specific bhatta entered on the Loading page carries
      // over to Approve & Publish — matched by trip AND driver. Never
      // fall back to the driver's usual/default bhatta and never auto-
      // fill 0: when Loading had no bhatta, this field stays EMPTY.
      const linked = tripId
        ? list.find((b) => b.tripId === tripId && b.driverId === drvId)
        : undefined;
      return linked
        ? { amount: String(linked.amount), locked: true }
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
      // Draft with no sale yet (supervisor drafts save sale = 0): prefill
      // sale QTY from purchase so the admin only enters the RATE. A draft
      // that already carries sale qty/rate keeps them (Edit & Approve).
      const hasSale = Number(t.quantity) > 0 && Number(t.rate) > 0;
      const approvingNow = isDraft && !isSupervisor && !hasSale;
      setExistingStatus((t.status as any) || "published");
      setCustomerId(t.customerId);
      setMaterialId(t.materialId);
      setVehicleId(t.vehicleId ?? null);
      setSupVehicleNo(t.vehicleNumber || "");
      setDriverId(t.driverId ?? null);
      setDcNo(t.dcNo || "");
      setExistingGstTrip(!!t.gstTrip);
      setPurchasePhotos(tripPurchasePhotos(t));
      setPodItems(tripPodItems(t));
      setSiteLandmark(t.siteLandmark || t.siteLocation || "");
      setLoadingPointId(t.loadingPointId ?? null);
      setDeliveryLat(t.deliveryLat ?? null);
      setDeliveryLng(t.deliveryLng ?? null);
      setDeliveryAddress(t.deliveryAddress || "");
      setDeliveryPlaceId(t.deliveryPlaceId ?? null);
      setDeliveryPlaceName(t.deliveryPlaceName ?? null);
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
      setPurchaseSupplierId(t.purchaseSupplierId ?? null);
      supplierPickedRef.current = !!t.purchaseSupplierId;
      const paidAmt = Number(t.purchasePaidAmount) || 0;
      const pTotal = (parseFloat(pQty) || 0) * (parseFloat(pRate) || 0);
      if (t.purchasePaidVia === "upi") {
        setPaidViaUpi(paidAmt);
      } else if (paidAmt > 0) {
        const full = paidAmt >= Math.round(pTotal * 100) / 100;
        setPaidMode(full ? "full" : "partial");
        setPaidPart(full ? "" : String(paidAmt));
        setPaidMethod(t.purchasePaidMode || "Cash");
      }
      // Preserve the original payment source on edit; default to "advance"
      // when the record predates this feature. The raw value is kept in
      // originalPaymentSource so admin edits re-save it verbatim.
      setPaymentSource(
        t.paymentSource === "admin_paid" ? "admin_paid" : "advance",
      );
      setOriginalPaymentSource(t.paymentSource);
      setOriginalAdvanceWalletDriverId(t.advanceWalletDriverId ?? null);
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
      const autoBhatta = await resolveAutoBhatta(t.driverId ?? null, t.id);
      setDriverAllowance(autoBhatta.amount);
      setAllowanceLocked(autoBhatta.locked);
    })();
  }, [params.editId, isSupervisor, resolveAutoBhatta]);

  // Approve/edit only: if the locked bhatta is showing and the approver
  // switches driver, re-resolve — only a Loading-entered bhatta linked to
  // this trip AND the new driver carries over; otherwise the field
  // empties (never the new driver's default).
  useEffect(() => {
    if (!editing || !allowanceLocked) return;
    (async () => {
      const auto = await resolveAutoBhatta(driverId, params.editId);
      if (auto.amount) {
        setDriverAllowance(auto.amount);
      } else {
        setDriverAllowance("");
        setAllowanceLocked(false);
      }
    })();
  }, [editing, allowanceLocked, driverId, params.editId, resolveAutoBhatta]);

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

  // Sum of Expenses-page entries linked to this load (counted once).
  const totalExpenses = tripExpenses.total;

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
  // Purchase is optional on manual entry → one-line row until opened. It
  // stays open whenever it's required, already has data, or has an error.
  const purchaseCollapsed =
    !purchaseRequired &&
    !showPaymentType &&
    !purchaseOpen &&
    !purchaseQty &&
    !purchaseRate &&
    purchasePhotos.length === 0 &&
    !errors.purchaseQuantity &&
    !errors.purchaseRate;

  const custName = customers.find((c) => c.id === customerId)?.name;
  // Pending Draft / Drop entries of the picked customer (newest first) —
  // shown as a non-blocking banner on a NEW trip form.
  const pendingForCustomer = useMemo(
    () =>
      customerId
        ? allTripsList
            .filter(
              (t) =>
                t.customerId === customerId &&
                (t.status === "draft" || t.status === "new" || t.status === "loading"),
            )
            .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))
        : [],
    [allTripsList, customerId],
  );
  // Bill Type is inherited from the customer's Customer Type (set on the
  // New Customer page) — there is no per-trip toggle anymore. Trips saved
  // before this change keep their stored billType.
  const derivedBillType: "gst" | "non_gst" =
    customers.find((c) => c.id === customerId)?.customerType === "gst"
      ? "gst"
      : "non_gst";
  // GST customer → no DC number (billed through the GST invoice). Same
  // rule as Bill Type. New trips follow the selected customer live; saved
  // trips keep the flag they were created with, so old records never change.
  const gstTrip = editing ? existingGstTrip : derivedBillType === "gst";
  const matName = materials.find((m) => m.id === materialId)?.name;
  const vehNum = vehicles.find((v) => v.id === vehicleId)?.number;
  const driverName = drivers.find((d) => d.id === driverId)?.name;

  // Selected loading point + its saved GPS pin
  const selectedLp = useMemo(
    () => loadingPoints.find((lp) => lp.id === loadingPointId) || null,
    [loadingPoints, loadingPointId],
  );
  useEffect(() => {
    if (!supplierPickedRef.current && selectedLp) setPurchaseSupplierId(selectedLp.supplierId ?? null);
  }, [selectedLp]);
  const purchaseSupplier = suppliers.find((s) => s.id === purchaseSupplierId) || null;
  // Admin records the paid-now part here; worker (Advance Payment) trips
  // already settle the supplier from the advance, and a UPI Pay Now
  // payment is shown as-is.
  const isAdminUser = !isSupervisor && !isDriver;
  const upiPaid = paidViaUpi > 0 || !!purchasePaidInfo;
  const tripAdvancePaid = editing && originalPaymentSource === "advance";
  const showPaidNow = isAdminUser && !!purchaseSupplierId && purchaseAmount > 0 && !upiPaid && !tripAdvancePaid;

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

  // Clear the current site (delivery) pin so the user can re-pick.
  const onClearDelivery = () => {
    setDeliveryLat(null);
    setDeliveryLng(null);
    setDeliveryAddress("");
    setDeliveryPlaceId(null);
    setDeliveryPlaceName(null);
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
    // Named from the resolved address; when no address could be
    // resolved (offline) the pin is named by its coordinates — never
    // a fake "Loading Point N".
    const hasAddr = !!(r.address && r.address.trim().length > 0);
    const autoName = hasAddr
      ? r.address.split(",")[0].trim().slice(0, 60)
      : coordsLabel(r.lat, r.lng);
    const created = await addLoadingPoint({
      name: autoName,
      lat: r.lat,
      lng: r.lng,
    });
    setLoadingPoints((prev) => [...prev, created]);
    setLoadingPointId(created.id);
    if (hasAddr) {
      toast.success(`Loading point saved  ${autoName}`);
    } else {
      toast.show("Pin saved — area name unavailable. Check internet.");
    }
  };

  // Header action inside the Loading Point picker: capture the driver's
  // current GPS and instantly save it as a fresh Loading Point, named
  // after the real area (reverse-geocoded). When the name can't be
  // resolved the pin is saved under its coordinates — never a fake
  // "Loading Point N".
  const onUseCurrentLocationForLoadingPoint = async () => {
    setCapturingLoading(true);
    try {
      const res = await getCurrentCoordsDetailed();
      if (!res.coords) {
        // Specific, actionable message per failure reason.
        toast.error(
          res.error === "denied"
            ? "Location permission blocked — allow Location for this app/browser and try again."
            : res.error === "unsupported"
              ? "This device/browser doesn't support GPS — pick the point on the map instead."
              : "Couldn't read GPS — turn on device Location and try again.",
        );
        return;
      }
      const c = res.coords;
      // Reverse-geocode so the input shows the PLACE NAME (e.g.
      // "Kukatpally, Hyderabad") — not a generic "Loading Point N".
      const addr = await reverseGeocodeCoords(c.lat, c.lng);
      const autoName = addr
        ? addr.split(",").slice(0, 2).join(",").trim().slice(0, 60)
        : coordsLabel(c.lat, c.lng);
      const created = await addLoadingPoint({
        name: autoName,
        lat: c.lat,
        lng: c.lng,
      });
      // Refresh local list and select the new record.
      setLoadingPoints((prev) => [...prev, created]);
      setLoadingPointId(created.id);
      setShowLoadingPointPicker(false);
      if (addr) {
        toast.success(`Saved as ${autoName}`);
      } else {
        toast.show("Pin saved — area name unavailable. Check internet.");
      }
    } finally {
      setCapturingLoading(false);
    }
  };

  // Site Location (GPS) map save → store the pin on the trip and, when
  // no site text exists yet, use the first part of the address as the
  // site landmark so ledger/PDF rows have a readable location name.
  const onDeliveryMapSave = (r: LocationPickerResult) => {
    setDeliveryLat(r.lat);
    setDeliveryLng(r.lng);
    setDeliveryAddress(r.address || "");
    setDeliveryPlaceId(r.placeId || null);
    setDeliveryPlaceName(r.name || null);
    setSiteLandmark((cur) => {
      if (cur.trim()) return cur;
      const fromAddr = (r.name || (r.address || "").split(",")[0]).trim().slice(0, 60);
      return fromAddr || cur;
    });
    // GPS pin satisfies the required Site Location field too.
    setErrors((e) => ({ ...e, site: undefined }));
    toast.success("Site location saved");
  };


  // Saved sale rate for the current customer + material (for the
  // "Saved rate ₹780" warning when a different rate is typed).
  const savedSale = useMemo(() => {
    const mat = materials.find((m) => m.id === materialId);
    if (!mat) return null;
    const cust = customers.find((c) => c.id === customerId);
    const r = cust?.materialRates?.[mat.id] ?? mat.saleRate;
    return r != null && r > 0 ? r : null;
  }, [materials, customers, materialId, customerId]);
  // One-tap "save this rate for this customer" (admins only).
  const typedRate = parseFloat(rate);
  const custForRate = customers.find((c) => c.id === customerId);
  const canSaveRate =
    !hideSale &&
    !!custForRate &&
    !!materialId &&
    !rateSrc &&
    typedRate > 0 &&
    (savedSale == null || Math.abs(typedRate - savedSale) > 0.004);
  const [savingRate, setSavingRate] = useState(false);
  const onSaveRateForCustomer = async () => {
    if (savingRate || !custForRate || !materialId || !(typedRate > 0)) return;
    setSavingRate(true);
    try {
      // Merge into the customer's latest rates (not the copy loaded on open).
      const fresh = (await listCustomers()).find((c) => c.id === custForRate.id);
      const materialRates = { ...((fresh || custForRate).materialRates || {}), [materialId]: typedRate };
      await updateCustomer(custForRate.id, { materialRates });
      setCustomers((prev) => prev.map((c) => (c.id === custForRate.id ? { ...c, materialRates } : c)));
      toast.success(`Saved ₹${typedRate.toLocaleString("en-IN")} for ${custForRate.name}`);
    } catch {
      toast.show("Couldn't save the rate. Please try again.", "error");
    } finally {
      setSavingRate(false);
    }
  };
  rateRef.current = rate;
  buyRateRef.current = purchaseRate;
  useEffect(() => {
    const mat = materials.find((m) => m.id === materialId);
    if (!mat) return;
    const cust = customers.find((c) => c.id === customerId);
    const custRate = cust?.materialRates?.[mat.id];
    const sale = custRate != null ? custRate : mat.saleRate;
    if (!hideSale && !isDraftEdit && (rateRef.current === "" || saleAutoRef.current)) {
      if (sale != null && sale > 0) {
        setRate(String(sale));
        saleAutoRef.current = true;
        setRateSrc(custRate != null ? "customer" : "material");
      } else if (saleAutoRef.current) {
        // New selection has no saved rate — drop the previous auto value.
        setRate("");
        saleAutoRef.current = false;
        setRateSrc(null);
      }
    }
    const buy = mat.purchaseRate;
    if (buyRateRef.current === "" || buyAutoRef.current) {
      if (buy != null && buy > 0) {
        setPurchaseRate(String(buy));
        buyAutoRef.current = true;
      } else if (buyAutoRef.current) {
        setPurchaseRate("");
        buyAutoRef.current = false;
      }
    }
  }, [materialId, customerId, materials, customers, hideSale, isDraftEdit]);

  const validate = (): Errors => {
    const e: Errors = {};
    if (!customerId) e.customer = "Please select a customer";
    // Site Location is REQUIRED (client request, Oct 2026) — either pick
    // a recent location / type one, or drop the GPS pin (which fills the
    // same siteLandmark text).
    if (!siteLandmark.trim())
      e.site = "Please select or enter a site location";
    if (!materialId) e.material = "Please select a material";
    // Weigh slip, royalty/e-way bill and loading point are OPTIONAL — a
    // missing weigh slip is flagged on the Trip Card ("Slip Missing")
    // instead of blocking the save.
    // Sale side only required when NOT hiding sale (i.e., admin/super_admin, or admin approving)
    // Edit Draft has no sale fields — sale qty/rate are required only when
    // the draft is approved.
    if (!hideSale && !isDraftEdit) {
      const q = parseFloat(qty);
      const r = parseFloat(rate);
      if (isNaN(q) || q <= 0) e.quantity = "Enter a valid quantity";
      if (isNaN(r) || r <= 0) e.rate = "Enter a valid rate";
    }
    // Purchase qty + rate are OPTIONAL (client request, Nov 2026) — a
    // trip can be saved with the purchase side blank. Material Supply
    // (Dec 2026): REQUIRED only when completing an Assigned trip (Mark
    // Delivered from a New/Loading trip). Manual entry stays optional.
    if (purchaseRequired) {
      const pq = parseFloat(purchaseQty);
      const pr = parseFloat(purchaseRate);
      if (isNaN(pq) || pq <= 0) e.purchaseQuantity = "Enter purchase quantity";
      if (isNaN(pr) || pr <= 0) e.purchaseRate = "Enter purchase rate";
    }
    const iso = parseDate(dateText);
    if (!iso) e.date = "Enter a valid date";
    // Manual DC number (client request, Oct 2026): optional — blank means
    // the backend auto-assigns the next serial at Trip End. When typed it
    // must be numeric and unique across this business's trips.
    // Vehicle: required for "Vehicle Owner" businesses (Dec 2026 — every
    // trip runs on their own vehicle); optional for "both".
    if (canVehicles && vehicleRequired && !vehicleId) e.vehicle = "Please select a vehicle";
    if (canDrivers && !driverId) e.driver = "Please select a driver";
    return e;
  };

  const onSave = async () => {
    if (showPaidNow) {
      const pe = paidNowError(paidMode, paidPart, Math.round(purchaseAmount * 100) / 100);
      setPaidErr(pe);
      if (pe) {
        toast.error(pe);
        return;
      }
    }
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) {
      // Surface the first validation error as a toast so users on small
      // screens don't tap "Save" and think nothing happened when the
      // offending field is scrolled off-screen. Also scroll the ScrollView
      // to the top so the earliest error is immediately visible.
      const order: (keyof Errors)[] = [
        // Same top-to-bottom order as the fields appear on screen.
        "customer",
        "date",
        "dcNo",
        "material",
        "site",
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
      if (firstKey) scrollToField(firstKey);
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
          ? existingStatus === "new" || (isSupplier && existingStatus === "loading")
            ? "draft"
            : existingStatus || "published"
          : "published";
    const amount = hideSale ? 0 : saleAmount;
    const saleTons = { qty, rate };
    const purchaseTons = { qty: purchaseQty, rate: purchaseRate };
    // DC persistence rule (client spec, Oct 2026): the typed/previewed
    // serial is saved ONLY when this save lands the trip in a DC-worthy
    // state (admin's direct "published" save / "completed"). Draft,
    // loading and quick-create saves stay DC-less — the backend assigns
    // the final serial atomically at Trip End, so a draft can never hold
    // a number another trip later collides with. Editing a not-yet-
    // complete trip keeps whatever it already had.
    const payload: any = {
      customerId: customerId!,
      materialId: materialId!,
      vehicleId: vehicleId || null,
      driverId: driverId || null,
      ...(isSupplier ? { vehicleNumber: supVehicleNo.trim().toUpperCase() || null } : {}),
      // Central DC sequence: the server issues every DC; edits never send it.
      ...(editing ? {} : { dcNo: "" }),
      ...(editing ? {} : { gstTrip }),
      ...purchasePhotosPatch(purchasePhotos),
      ...podItemsPatch(podItems),
      siteLandmark,
      loadingPointId: loadingPointId || null,
      loadingPointName: selectedLp?.name || undefined,
      purchaseSupplierId: purchaseSupplierId || null,
      // Paid-now (admin): written only where the admin controls it, so a
      // UPI Pay Now record or a worker's advance payment is never wiped.
      ...(showPaidNow || (isAdminUser && !upiPaid && !purchaseSupplierId && editing)
        ? (() => {
            const paid = showPaidNow ? paidNowAmount(paidMode, paidPart, Math.round(purchaseAmount * 100) / 100) : 0;
            return paid > 0
              ? { purchasePaidAmount: paid, purchasePaidMode: paidMethod, purchasePaidAt: iso }
              : { purchasePaidAmount: null, purchasePaidMode: null };
          })()
        : {}),
      loadingLat: selectedLp?.lat ?? null,
      loadingLng: selectedLp?.lng ?? null,
      deliveryLat: deliveryLat ?? null,
      deliveryLng: deliveryLng ?? null,
      deliveryAddress: deliveryAddress || null,
      deliveryPlaceId: deliveryPlaceId || null,
      deliveryPlaceName: deliveryPlaceName || null,
      distanceKm: distanceKm ?? null,
      quantity: hideSale ? 0 : parseFloat(saleTons.qty) || 0,
      rate: hideSale ? 0 : parseFloat(saleTons.rate) || 0,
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
      // page) see the Payment Type picker and save their choice. When an
      // ADMIN edits or PUBLISHES the trip, the original payment source
      // is preserved verbatim — publishing must never hide/reset an
      // advance-paid trip expense from the Advance Payment record.
      // Only brand-new admin-authored trips default to "admin_paid".
      paymentSource:
        isSupervisor || isDriver
          ? paymentSource
          : editing
            ? originalPaymentSource
            : "admin_paid",
      // Whose advance wallet the purchase draws from — pinned to the
      // selected driver when a worker pays via Advance Payment;
      // preserved verbatim on admin edits exactly like paymentSource.
      advanceWalletDriverId:
        isSupervisor || isDriver
          ? paymentSource === "advance"
            ? driverId
            : null
          : editing
            ? originalAdvanceWalletDriverId
            : null,
      // Bill Type — inherited from the selected customer's Customer Type.
      // Only written when the Sale section is on screen (admin
      // saving/publishing sale details). Supervisor/driver Loading-step
      // saves never touch it, so a saved value can't be wiped by a
      // later partial save.
      ...(!hideSale ? { billType: derivedBillType } : {}),
      // If the purchase was paid via Pay Now (UPI QR scan) during this
      // form session, carry the payment record with the save. On edit
      // the flow already persisted it directly, so this rewrite is
      // idempotent there.
      ...(purchasePaidInfo ?? {}),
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
    // Hard re-entrancy guard + saving popup (client request, Oct 2026):
    // rapid double-taps must never create duplicate trips, and the user
    // watches a clean centered popup while the backend write is in
    // flight. New-trip saves only — edits/approvals keep the toast flow.
    if (saveBusyRef.current) return;
    saveBusyRef.current = true;
    setSaving(true);
    if (!editing) {
      setSaveModal("saving");
    }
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
        const dcLabel = editing ? dcNo : "";
        const loadLabel = `${dcLabel ? `DC ${formatDcNo(dcLabel)}` : "Load"}${custName ? `  ${custName}` : ""}`;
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
      saved ? `  Bhatta ${formatCurrency(saved.amount)} added for ${saved.name}` : "";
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
        toast.success(
          `${isApproveMode ? "Trip approved & published ✅" : "Trip updated successfully"}${bhattaToast(bhatta)}`,
        );
        // Approved → straight to that customer's Ledger, where the trip
        // appears with the same fade-in + "✓ New" as a freshly added one.
        if (isApproveMode && customerId) {
          markNewTrip(params.editId);
          if (params.customerId === customerId && router.canGoBack()) router.back();
          else router.replace(`/customer/${customerId}` as any);
          return;
        }
        if (router.canGoBack()) router.back();
        else router.replace("/(tabs)/trips");
      } else {
        // Same id the "+ Add Expenses" entries were linked to.
        const created = await addTrip({ ...payload, id: newTripId });
        tripDraft.clear();
        // Rule A (client, Oct 2026): a direct full-form save is a
        // complete trip, so the backend assigned its DC inside the
        // create. The push is fire-and-forget, so retry briefly until
        // the number lands, then write it locally for instant display.
        // Offline → retries fail fast and the DC arrives with the next
        // sync pull instead.
        if (!gstTrip) {
          for (let i = 0; i < 3; i++) {
            try {
              const dc = await apiAssignTripDc(created.id);
              if (dc) {
                await updateTrip(created.id, { dcNo: dc } as any);
                break;
              }
            } catch {
              await new Promise((r) => setTimeout(r, 1000));
            }
          }
        }
        const bhatta = await saveAllowance(created.id);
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
        void bhatta;
        // Sync status (client request, Oct 2026): claim "synced" ONLY
        // when the create actually reached the backend — a trip sitting
        // in the offline outbox is honestly reported as pending.
        markNewTrip(created.id);
        savedTripIdRef.current = created.id;
        const pending = await isEntityPending("trips", created.id);
        // No success popup (Dec 2026): go straight to the list where the
        // new card fades in with its green "New" highlight.
        setSaveModal("hidden");
        if (pending) toast.show("Saved on this device — will sync when online", "info");
        onSavePopupOk();
      }
    };
    try {
      await doSave();
    } catch (err: any) {
      if (err instanceof StorageQuotaError || err?.name === "StorageQuotaError") {
        // Offer one-tap recovery: remove all old bill photos and retry.
        appAlert(
          "Storage is full",
          "Bill photos have filled up your device storage. Remove all saved bill photos to free space and save this trip?",
          [
            {
              text: "Cancel",
              style: "cancel",
              onPress: () => {
                if (!editing) setSaveModal("error");
              },
            },
            {
              text: "Free space & Save",
              style: "destructive",
              onPress: async () => {
                setSaving(true);
                if (!editing) setSaveModal("saving");
                try {
                  const removed = await clearAllBillPhotos();
                  toast.success(
                    `Freed space by removing ${removed} old bill photo${removed === 1 ? "" : "s"}`,
                  );
                  await doSave();
                } catch (e: any) {
                  if (!editing) {
                    setSaveModal("error");
                  } else {
                    toast.error(
                      e?.message || "Still couldn't save. Try deleting older trips.",
                    );
                  }
                } finally {
                  setSaving(false);
                }
              },
            },
          ],
        );
      } else if (!editing) {
        // Never show the green success popup for a failed save — the red
        // error card offers a guarded Retry that re-runs THIS save (the
        // busy-ref blocks parallel duplicates).
        setSaveModal("error");
      } else {
        toast.error(err?.message || "Couldn't save trip. Please try again.");
      }
    } finally {
      setSaving(false);
      saveBusyRef.current = false;
    }
  };

  // Post-save navigation for the new-trip popup's OK button (client
  // request, Oct 2026): land back where the trip was started — trips
  // added from a customer page return to THAT customer so the fresh
  // trip shows in their list immediately; trips started elsewhere go
  // to the Trips tab (overview).
  // After save → the selected customer's Ledger (new trip fades in there).
  // `convert` also opens that ledger's Convert-to-Invoice sheet for this
  // trip; GST vs Bill of Supply follows the customer automatically.
  const savedTripIdRef = useRef<string | null>(null);
  const onSavePopupOk = (convert = false) => {
    setSaveModal("hidden");
    const cid = customerId;
    if (convert && savedTripIdRef.current) markConvertTrip(savedTripIdRef.current);
    if (cid && !editing && !isSupervisor) {
      if (params.customerId === cid && router.canGoBack()) router.back();
      else router.replace(`/customer/${cid}` as any);
      return;
    }
    if (params.customerId) {
      if (router.canGoBack()) router.back();
      else router.replace(`/customer/${params.customerId}`);
    } else {
      try {
        if (router.canDismiss?.()) router.dismissAll();
      } catch {
        /* noop */
      }
      router.replace("/(tabs)/trips");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceHome }}>
      <ScreenHeader
        title={
          isApproveMode
            ? "Approve Trip"
            : isLoadingStep
              ? isSupplier
                ? "Mark Delivered"
                : "Loading"
              : isSupplier && editing && (existingStatus === "new" || existingStatus === "loading")
                ? "Mark Delivered"
              : editing
                ? existingStatus === "draft"
                  ? "Edit Draft"
                  : "Edit Trip"
                : isSupervisor
                  ? "Add Trip (Draft)"
                  : "Add Trip"
        }
        subtitle={
          isApproveMode
            ? "Enter Sale Qty & Rate to publish"
            : isLoadingStep
              ? isSupplier
                ? "Enter delivery details — sale added at approval"
                : "Capture load details — sale added later"
              : isSupervisor
                ? "Sale details will be added by Admin"
                : editing
                  ? "Update delivery details"
                  : undefined
        }
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          ref={scrollRef}
          onScroll={(ev) => {
            scrollY.current = ev.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={32}
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: spacing.xl }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.groupCard, styles.fieldCard]}>
          <Text style={styles.cardTitle}>TRIP DETAILS</Text>
          <View ref={anchorRef("customer")} collapsable={false} />
          <SelectRow
            height={48}
            testID="add-trip-customer"
            icon="person-outline"
            label="Customer *"
            value={custName}
            placeholder="Select customer"
            onPress={() => setShowCust(true)}
            error={errors.customer}
            locked={isLoadingStep}
          />
          {!editing && customerId ? (
            <PendingDraftBanner customerName={custName || "This customer"} trips={pendingForCustomer} />
          ) : null}
          {/* DC Date + DC No side-by-side (50/50) — same inputs, just
              sharing one row so the form stays shorter on phones. */}
          <View ref={anchorRef("date")} collapsable={false} />
          <View style={styles.dcRow}>
            <View style={styles.dcCol}>
              <DateField
                height={48}
                testID="add-trip-date"
                icon="calendar-outline"
                label="DC Date *"
                value={dateText}
                onChange={setDateText}
              />
            </View>
            {gstTrip ? null : (
            <View style={styles.dcCol}>
              {/* DC / No is PRE-FILLED with the next running serial and
                  stays editable (client request, Oct 2026) — the admin
                  can overtype it; validation keeps it numeric + unique.
                  The number becomes final only at Trip End; draft saves
                  send no DC at all. */}
              <Field
                testID="add-trip-dcno"
                icon="document-text-outline"
                label="DC No"
                height={48}
                placeholder="Auto"
                value={dcNo ? formatDcNo(dcNo) : ""}
                locked
                mono
                error={errors.dcNo}
              />
            </View>
            )}
          </View>
          {gstTrip ? (
            <View style={styles.gstDcNote} testID="add-trip-gst-dc-note">
              <Ionicons name="information-circle-outline" size={16} color={colors.brandPrimary} />
              <Text style={styles.gstDcNoteText}>
                GST customer — billed through GST Invoice, DC not needed
              </Text>
            </View>
          ) : null}
          {/* Order (client request, Jun 2026): Customer → DC Date → DC No
              → Material → Vehicle → Driver. Same single pickers as before,
              only moved here (no duplicates). Driver bhatta renders right
              under Driver once a driver is selected. */}
          <View ref={anchorRef("material")} collapsable={false} />
          <SelectRow
            height={48}
            testID="add-trip-material"
            icon="cube-outline"
            label="Material *"
            value={matName}
            placeholder="Select material"
            onPress={() => setShowMat(true)}
            error={errors.material}
            locked={isLoadingStep}
          />
          {/* Site Location text — same "Tap to pick a recent location"
              picker the Create New Trip page uses, placed right under the
              GPS route card (client request, Oct 2026). Picking or typing
              writes into siteLandmark; the GPS pin above still auto-fills
              it when empty. */}
          <View ref={anchorRef("site")} collapsable={false} />
          {custShips.length && !isLoadingStep ? (
            <View style={styles.siteChips} testID="add-trip-site-chips">
              {custShips.map((st, i) => {
                const label = fullAddress(st);
                const on = siteLandmark.trim() === label;
                return (
                  <Pressable
                    key={st.id}
                    testID={`add-trip-site-chip-${st.id}`}
                    onPress={() => {
                      setSiteLandmark(label);
                      if (errors.site) setErrors((e) => ({ ...e, site: undefined }));
                    }}
                    style={[styles.siteChip, on && styles.siteChipOn]}
                  >
                    <Ionicons name="cube-outline" size={14} color={on ? colors.onBrand : colors.brand} />
                    <Text style={[styles.siteChipText, on && { color: colors.onBrand }]} numberOfLines={1}>
                      {st.label?.trim() || st.city?.trim() || `Ship To ${i + 1}`}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {siteTyped ? (
            <View>
              <Field
                height={48}
                testID="add-trip-site"
                icon="business-outline"
                label="Site Location *"
                placeholder="Enter Site Location"
                value={siteLandmark}
                onChangeText={(v) => {
                  setSiteLandmark(v);
                  if (errors.site)
                    setErrors((e) => ({ ...e, site: undefined }));
                }}
                error={errors.site}
              />
              {pastSites.length > 0 ? (
                <Pressable
                  testID="add-trip-site-back-to-list"
                  onPress={() => setSiteTyped(false)}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.siteBackLink,
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <Ionicons name="list" size={12} color={colors.brand} />
                  <Text style={styles.siteBackLinkText}>
                    Pick from recent locations
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <SelectRow
              height={48}
              testID="add-trip-site"
              icon="business-outline"
              label="Site Location *"
              value={siteLandmark}
              placeholder="Tap to pick a recent location"
              onPress={() => setShowSitePicker(true)}
              error={errors.site}
              locked={isLoadingStep}
            />
          )}
          {isSupplier ? (
            <Field
              testID="add-trip-vehicle-no"
              icon="bus-outline"
              label="Vehicle No. (optional)"
              placeholder="e.g. TS31TA0524"
              value={supVehicleNo}
              onChangeText={setSupVehicleNo}
              autoCapitalize="characters"
            />
          ) : null}
          </View>
          {canVehicles || showDriverSection ? (
          <View style={[styles.groupCard, styles.fieldCard]}>
          <Text style={styles.cardTitle}>VEHICLE & DRIVER</Text>
          <View style={canVehicles && showDriverSection ? styles.dcRow : undefined}>
          {/* Vehicle — OPTIONAL single picker field (client request,
              Oct 2026 — Add Trip page ONLY). No side ➕ button: a new
              number is created from inside the dropdown itself — typing
              an unknown number in the search box shows a "+ Add "…"" row
              that auto-saves it to the Vehicles list and selects it. */}
          {canVehicles ? (
          <View style={canVehicles && showDriverSection ? styles.dcCol : undefined}>
          <View ref={anchorRef("vehicle")} collapsable={false} />
          <SelectRow
            testID="add-trip-vehicle"
            icon="bus-outline"
            label={vehicleRequired ? "Vehicle *" : "Vehicle"}
            height={48}
            value={vehNum}
            placeholder={showDriverSection ? "Select" : "Select vehicle"}
            onPress={() => setShowVeh(true)}
            error={errors.vehicle}
          />
          </View>
          ) : null}
          {showDriverSection ? (
            <View style={canVehicles ? styles.dcCol : undefined}>
            <View ref={anchorRef("driver")} collapsable={false} />
            <SelectRow
            height={48}
            testID="add-trip-driver"
            icon="id-card-outline"
            label="Driver *"
            value={driverName}
            placeholder={canVehicles ? "Select" : "Select driver"}
            onPress={() => setShowDriver(true)}
            error={errors.driver}
            locked={isDriver}
          />
            </View>
          ) : null}
          </View>
          {/* Driver bhatta — directly under Driver, rendered ONLY once a
              driver is selected. On Save the amount is written as that
              driver's bhatta record (save logic unchanged). */}
          {showDriverSection && driverId ? (
            <View style={styles.allowanceBox}>
              {/* Cancel Field's own bottom margin so the box padding is
                  even above and below the input. */}
              <View style={{ marginBottom: -spacing.md }}>
              <Field
                testID="add-trip-allowance"
                icon="cash-outline"
                label={driverName ? `Bhatta for ${driverName}` : "Bhatta"}
                height={48}
                placeholder="Enter amount"
                value={driverAllowance}
                onChangeText={(v) => {
                  setDriverAllowance(v.replace(/[^\d.]/g, ""));
                  // Manual edit takes ownership — the driver-switch
                  // re-resolution must not overwrite what the admin typed.
                  setAllowanceLocked(false);
                }}
                keyboardType="decimal-pad"
                mono
              />
              </View>
            </View>
          ) : null}
          </View>
          ) : null}


          {/* Sale section — hidden for supervisors and on Edit Draft */}
          {hideSale || isDraftEdit ? null : (
          <SaleSection
            anchor={<View ref={anchorRef("quantity")} collapsable={false} />}
            qty={qty}
            rate={rate}
            onChangeQty={(v) => {
              setQty(v);
              // User is manually editing sale qty — break the auto-link
              setSaleQtyManual(true);
              if (errors.quantity) setErrors((e) => ({ ...e, quantity: undefined }));
            }}
            onChangeRate={(v) => {
              setRate(v);
              saleAutoRef.current = false;
              setRateSrc(null);
              if (errors.rate) setErrors((e) => ({ ...e, rate: undefined }));
            }}
            qtyError={errors.quantity}
            rateError={errors.rate}
            amount={saleAmount}
            podItems={podItems}
            onChangePod={setPodItems}
          >
            {rateSrc ? (
              <Text style={styles.rateHint} testID="add-trip-rate-source">
                {rateSrc === "customer" ? "Rate from this customer's saved rate" : "Rate from material's saved rate"}
              </Text>
            ) : canSaveRate ? (
              <View style={styles.rateWarn}>
                {savedSale != null ? (
                  <View style={styles.rateWarnLeft} testID="add-trip-rate-warning">
                    <Ionicons name="alert-circle-outline" size={14} color={colors.warningStrong} />
                    <Text style={styles.rateWarnText}>Saved rate ₹{savedSale.toLocaleString("en-IN")}</Text>
                  </View>
                ) : (
                  <View style={{ flex: 1 }} />
                )}
                <Pressable
                  testID="add-trip-save-rate"
                  onPress={onSaveRateForCustomer}
                  disabled={savingRate}
                  hitSlop={10}
                  style={({ pressed }) => [styles.saveRateBtn, pressed && { opacity: 0.6 }]}
                  accessibilityRole="button"
                >
                  <Ionicons name="bookmark-outline" size={14} color={colors.brand} />
                  <Text style={styles.saveRateText} numberOfLines={1}>
                    Save ₹{typedRate.toLocaleString("en-IN")} for {custForRate?.name}
                  </Text>
                </Pressable>
              </View>
            ) : null}
            {/* Net Profit = Sale Amount − Purchase Cost − Trip Expenses. Live:
                recomputed from the same memos as the two pills above. */}
            {(() => {
              // No sale rate typed yet → no Profit/Loss row (avoids a
              // misleading red "Loss" before the admin enters the rate).
              if (!(parseFloat(rate) > 0)) return null;
              const profit = +(saleAmount - purchaseAmount - totalExpenses).toFixed(2);
              const loss = profit < 0;
              const tone = loss ? colors.error : colors.success;
              return (
                <View
                  testID="add-trip-net-profit"
                  style={[
                    styles.totalPill,
                    styles.profitPill,
                    loss
                      ? { backgroundColor: "#FEF2F2", borderColor: "#FECACA" }
                      : { backgroundColor: "#F0FDF4", borderColor: "#BBF7D0" },
                  ]}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={[styles.totalPillLabel, { color: tone }]}>
                      {loss ? "Loss" : "Net Profit"}
                    </Text>
                  </View>
                  <Text testID="add-trip-net-profit-value" style={[styles.totalPillValue, { color: tone }]}>
                    {loss ? "−" : ""}
                    {formatCurrency(Math.abs(profit)).replace(/\.00$/, "")}
                  </Text>
                </View>
              );
            })()}
          </SaleSection>
          )}

          {/* Purchase section (entered first) — the exact card lives in
              src/PurchaseQuantityCard.tsx so the Loading bottom sheet
              renders the identical inputs (ⓘ info icon, M.Ton/KG unit
              toggle, Weigh Slip + Royalty / E-Way Bill photos, quantity
              & rate fields, Total Cost pill). No copies, one source. */}
          <View ref={anchorRef("purchaseQuantity")} collapsable={false} />
          {purchaseCollapsed ? (
            <Pressable
              testID="add-trip-purchase-toggle"
              onPress={() => setPurchaseOpen(true)}
              style={({ pressed }) => [styles.groupCard, styles.collapseHead, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
            >
              <Ionicons name="cart-outline" size={16} color={colors.brand} />
              <Text style={styles.expTitle}>PURCHASE</Text>
              <Text style={styles.optTag}>Optional</Text>
              <View style={{ flex: 1 }} />
              <Ionicons name="add" size={16} color={colors.brand} />
              <Text style={styles.linkText}>Add</Text>
            </Pressable>
          ) : (
          <PurchaseQuantityCard
            withIcons
            required={purchaseRequired}
            showPayNow={false}
            purchaseQty={purchaseQty}
            purchaseRate={purchaseRate}
            onChangePurchaseQty={(v) => {
              setPurchaseQty(v);
              // Auto-mirror to sale unless user has manually changed sale
              if (!saleQtyManual) setQty(v);
              if (errors.purchaseQuantity || (!saleQtyManual && errors.quantity))
                setErrors((e) => ({
                  ...e,
                  purchaseQuantity: undefined,
                  ...(!saleQtyManual ? { quantity: undefined } : {}),
                }));
            }}
            onChangePurchaseRate={(v) => {
              setPurchaseRate(v);
              buyAutoRef.current = false;
              if (errors.purchaseRate)
                setErrors((e) => ({ ...e, purchaseRate: undefined }));
            }}
            purchasePhotos={purchasePhotos}
            onChangePurchasePhotos={setPurchasePhotos}
            qtyError={errors.purchaseQuantity}
            rateError={errors.purchaseRate}
            tripId={editing && params.editId ? String(params.editId) : undefined}
            onPurchasePaid={setPurchasePaidInfo}
          >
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
                    ⚠️ Insufficient Advance Balance{"\n"}
                    You only have {formatCurrency(paymentTypeBalance)}{" "}
                    available.{"\n"}
                    Ask your admin for a fresh advance of{" "}
                    {formatCurrency(purchaseAmount - paymentTypeBalance)} or
                    switch to Company Payment.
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
            {isAdminUser ? (
              <Pressable
                testID="add-trip-purchase-supplier"
                onPress={() => setShowSupplierPicker(true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.supRow, pressed && { opacity: 0.7 }]}
              >
                <Ionicons name="storefront-outline" size={16} color={colors.brand} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.supLabel}>Supplier</Text>
                  <Text
                    style={[styles.supValue, !purchaseSupplier && { color: colors.muted, fontWeight: "500" }]}
                    numberOfLines={1}
                  >
                    {purchaseSupplier?.name || "Select supplier (updates Supplier Ledger)"}
                  </Text>
                </View>
                <Ionicons name="chevron-down" size={16} color={colors.muted} />
              </Pressable>
            ) : null}
            {showPaidNow ? (
              <PaidNowField
                testID="add-trip-paid"
                total={Math.round(purchaseAmount * 100) / 100}
                mode={paidMode}
                onMode={(m) => { setPaidMode(m); setPaidErr(undefined); }}
                partial={paidPart}
                onPartial={(v) => { setPaidPart(v); setPaidErr(undefined); }}
                method={paidMethod}
                onMethod={setPaidMethod}
                error={paidErr}
              />
            ) : isAdminUser && purchaseSupplierId && (upiPaid || tripAdvancePaid) ? (
              <Text style={styles.supHint} testID="add-trip-paid-info">
                {upiPaid
                  ? `Paid ${formatCurrency(paidViaUpi || purchasePaidInfo?.purchasePaidAmount || 0)} via UPI at loading`
                  : "Paid at loading from advance — supplier ledger is settled automatically"}
              </Text>
            ) : null}
          </PurchaseQuantityCard>
          )}

          {/* Load expenses (Jun 2026) — "+ Add Expenses" opens the
              existing Expenses page linked to this load; the total of the
              linked entries is deducted once from Net Profit. */}
          <View style={[styles.groupCard, styles.collapseCard]} testID="add-trip-expenses">
            <View style={[styles.expHeader, { marginBottom: 0, gap: spacing.sm, minHeight: 44 }]}>
              <Ionicons name="receipt-outline" size={16} color={colors.brand} />
              <Text style={[styles.expTitle, { flex: 1 }]}>EXPENSES</Text>
              <Text
                style={[styles.expTotal, totalExpenses === 0 && { color: colors.muted }]}
                testID="add-trip-expenses-total"
              >
                Total {formatCurrency(totalExpenses).replace(/\.00$/, "")}
                {tripExpenses.count > 0 ? ` · ${tripExpenses.count}` : ""}
              </Text>
              <Pressable
                testID="add-trip-add-expenses"
                onPress={() =>
                  router.push({
                    pathname: "/add-expense",
                    params: {
                      tripId: expLinkId,
                      tripLabel: [dcNo ? `DC ${formatDcNo(dcNo)}` : "", custName || ""]
                        .filter(Boolean)
                        .join("  "),
                      // Expense dated on the trip's DC date (same P&L day).
                      date: dateText,
                    },
                  })
                }
                hitSlop={8}
                style={({ pressed }) => [styles.addExpBtn, pressed && { opacity: 0.6 }]}
              >
                <Ionicons name="add" size={16} color={colors.brand} />
                <Text style={styles.linkText}>Add</Text>
              </Pressable>
            </View>
          </View>
          {/* Route & Distance (Dec 2026 UX review) — optional, so it is a
              collapsed one-line row; tap to open the map pickers. The
              collapsed row shows a summary once points are set. */}
          {!isSupplier ? (
          <View style={styles.groupCard} testID="add-trip-route">
            <Pressable
              testID="add-trip-route-toggle"
              onPress={() => setRouteOpen((o) => !o)}
              style={({ pressed }) => [styles.collapseHead, pressed && { opacity: 0.7 }]}
              accessibilityRole="button"
              accessibilityState={{ expanded: routeOpen }}
            >
              <Ionicons name="map-outline" size={16} color={colors.brand} />
              <Text style={styles.expTitle}>ROUTE & DISTANCE</Text>
              <Text style={styles.optTag}>Optional</Text>
              <View style={{ flex: 1 }} />
              {!routeOpen && (selectedLp || deliveryLat != null) ? (
                <Text style={styles.collapseSummary} numberOfLines={1} testID="add-trip-route-summary">
                  {distanceKm != null ? `${distanceKm} KM` : selectedLp ? "1 of 2 set" : "Site set"}
                </Text>
              ) : null}
              <Ionicons name={routeOpen ? "chevron-up" : "chevron-down"} size={16} color={colors.muted} />
            </Pressable>
            {/* Delivery coords auto-fill from the customer's saved site pin. */}
            {routeOpen ? (
          <View style={{ marginTop: spacing.md }}>
            <View style={styles.gpsRow}>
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


              <View style={styles.gpsCol}>
                <Text style={styles.gpsLabel}>
                  Site on Map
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
                  Pick Loading Point + Site on Map
                </Text>
              </View>
            )}
            </View>
          </View>
            ) : null}
          </View>
          ) : null}

          {/* Driver + bhatta — hidden when the Drivers module is toggled
              off for this user. On edit, the trip's existing driverId is
              kept as-is in state, so saving never wipes it. Drivers see
              this section too (Loading step); their own driver row is
              locked so they can't reassign the load. */}
          {/* Driver Advance box (Give/Use advance inside the trip form)
              removed per client request (Oct 2026) — advances are given
              from the Advances page only. */}
        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <Button singleLine
            testID="add-trip-save"
            // No inline "Saving..." label (client request, Oct 2026) —
            // the centered popup communicates progress instead. Disabled
            // for the entire save so double-taps can't duplicate trips.
            label={
              isApproveMode
                ? "Approve & Publish"
                : editing
                  ? existingStatus === "new" || (isSupplier && existingStatus === "loading")
                    ? isSupplier
                      ? "Save as Delivered"
                      : "Save & Move to Draft"
                    : existingStatus === "draft"
                      ? "Save Draft"
                      : "Update Trip"
                  : isSupervisor
                    ? "Save as Draft"
                    : "Save Trip"
            }
            onPress={onSave}
            disabled={saving || saveModal === "saving"}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      {/* Save progress / result popup (client request, Oct 2026): a clean
          centered white card replaces the old inline "Saving..." label.
          saving → blue spinner while the write is genuinely in flight;
          success → green check ONLY after the save completed, with an
          honest sync line; error → red card with a guarded Retry. */}
      <ActionPopup
        visible={saveModal === "error"}
        testID="trip-save-popup"
        variant="error"
        title="Failed to save trip"
        message="Failed to save trip. Please try again."
        onRequestClose={() => setSaveModal("hidden")}
        buttons={[
          { label: "Cancel", tone: "cancel", onPress: () => setSaveModal("hidden"), testID: "trip-save-cancel" },
          { label: "Retry", onPress: () => onSave(), testID: "trip-save-retry" },
        ]}
      >
      </ActionPopup>

      <PickerModal
        visible={showCust}
        selectedId={customerId}
        onClose={() => setShowCust(false)}
        title="Select Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, badge: customerBadge(c), subtitle: c.phone || undefined }))}
        onSelect={(id) => {
          // Drop a Site Location that came from the previous customer's
          // shipping-address chip.
          if (custShips.some((a) => fullAddress(a) === siteLandmark.trim())) setSiteLandmark("");
          setCustomerId(id);
          setErrors((e) => ({ ...e, customer: undefined }));
        }}
        emptyText="No customers yet"
        onAddNew={
          !isSupervisor || me?.permissions?.canAddCustomer !== false
            ? () => {
                pickedFromHereRef.current = true;
                router.push({
                  pathname: "/add-customer",
                  params: { pickerReturn: "1" },
                });
              }
            : undefined
        }
      />
      {/* Site Location picker — previously-used locations, newest first.
          "Type new…" switches the field into free-text mode. The ✕ per
          row removes stale entries (persisted, shared with Create New
          Trip). */}
      <PickerModal
        visible={showSitePicker}
        selectedId={siteLandmark}
        onClose={() => setShowSitePicker(false)}
        title="Site Location"
        options={[
          { id: "__type_new__", label: "Type new location…" },
          ...pastSites.map((s) => ({ id: s, label: s })),
        ]}
        onSelect={(id) => {
          setShowSitePicker(false);
          if (id === "__type_new__") {
            setSiteTyped(true);
            return;
          }
          setSiteLandmark(id);
          setSiteTyped(false);
          setErrors((e) => ({ ...e, site: undefined }));
        }}
        onRemoveOption={hideSite}
        emptyText="No past locations yet — type a new one"
        testID="picker-add-trip-site"
      />
      <PickerModal
        visible={showMat}
        selectedId={materialId}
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
        selectedId={vehicleId}
        onClose={() => setShowVeh(false)}
        title="Select Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => {
          setVehicleId(id);
          setErrors((e) => ({ ...e, vehicle: undefined }));
        }}
        emptyText="No vehicles yet"
        // Quick-create: typing an unknown number in the picker search
        // shows "+ Add "…"" — tapping it saves the number to the
        // Vehicles list and selects it for this trip.
        onCreateFromQuery={
          !isSupervisor || me?.permissions?.canAddVehicle !== false
            ? async (text) => {
                const num = text.trim().toUpperCase();
                if (!num) return;
                const hit = vehicles.find(
                  (v) => v.number.trim().toUpperCase() === num,
                );
                if (hit) {
                  setVehicleId(hit.id);
                  return;
                }
                try {
                  const v = await addVehicle(num);
                  setVehicles((vs) => [...vs, v]);
                  setVehicleId(v.id);
                } catch {
                  toast.show(
                    "Couldn't save the vehicle number — try again",
                    "error",
                  );
                }
              }
            : undefined
        }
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
        selectedId={driverId}
        onClose={() => setShowDriver(false)}
        title="Select Driver"
        options={drivers
          .filter((d) => !d.disabled || d.id === driverId)
          .map((d) => ({
            id: d.id,
            label: d.name,
            subtitle: d.phone || undefined,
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
        testID="add-trip-supplier-picker"
        visible={showSupplierPicker}
        selectedId={purchaseSupplierId}
        onClose={() => setShowSupplierPicker(false)}
        title="Select Supplier"
        options={suppliers.map((s) => ({ id: s.id, label: s.name, hint: s.phone || undefined }))}
        onSelect={(sid) => {
          supplierPickedRef.current = true;
          setPurchaseSupplierId(sid);
        }}
        emptyText="No suppliers yet — add one in Parties → Suppliers"
      />
      <PickerModal
        visible={showLoadingPointPicker}
        selectedId={loadingPointId}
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
  siteChips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, marginBottom: spacing.sm },
  siteChip: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, maxWidth: "100%", paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.brandSecondary, backgroundColor: colors.brandTertiary },
  siteChipOn: { backgroundColor: colors.brand, borderColor: colors.brand },
  siteChipText: { fontSize: 13, fontWeight: "700", color: colors.brand, flexShrink: 1 },
  allowanceBox: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.sm,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  errorText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
    marginHorizontal: spacing.sm,
  },
  // Route pickers stacked (2 rows) so the full place name shows.
  gpsRow: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: 4,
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
  gpsCol: {
    minWidth: 0,
  },
  gstDcNote: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: -4,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.brandTertiary,
  },
  gstDcNoteText: { flex: 1, fontSize: 12, fontWeight: "700", color: colors.brandPrimary },
  siteBackLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-end",
    marginTop: 4,
    marginRight: spacing.sm,
    paddingVertical: 2,
  },
  siteBackLinkText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.brand,
  },
  gpsLabel: { ...fieldLabelStyle },
  gpsPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 48,
    paddingHorizontal: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: input.radius,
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
    fontSize: 12,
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
  rateWarn: { flexDirection: "row", alignItems: "center", gap: spacing.sm, marginTop: -4, marginBottom: spacing.md },
  rateWarnLeft: { flex: 1, flexDirection: "row", alignItems: "center", gap: 4 },
  saveRateBtn: { flexDirection: "row", alignItems: "center", gap: 4, maxWidth: "62%", minHeight: 28 },
  saveRateText: { flexShrink: 1, fontSize: 12, fontWeight: "700", color: colors.brand },
  rateWarnText: { fontSize: 12, fontWeight: "600", color: colors.warningStrong },
  // Sits under Total Amount with its own breathing room (was overlapping).
  rateHint: { fontSize: 12.5, color: colors.onSurfaceSecondary, marginTop: spacing.sm, marginBottom: spacing.xs, paddingHorizontal: 2 },
  footer: { ...footerBar, },
  loadingCta: {
    marginTop: spacing.md,
    backgroundColor: "#7C3AED",
    paddingVertical: 8,
    minHeight: 40,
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
    ...formCard,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  // One section-title style for every card on this page (no colour pills).
  cardTitle: { fontSize: 12, fontWeight: "700", letterSpacing: 0.8, color: colors.onSurfaceSecondary, marginBottom: spacing.md },
  // Cards that end with a field: the field's own 12px margin is the bottom gap.
  fieldCard: { paddingBottom: spacing.xs },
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
  profitPill: { marginTop: spacing.sm, gap: spacing.sm },
  expHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  expTitle: { fontSize: 12, fontWeight: "700", letterSpacing: 0.8, color: colors.onSurfaceSecondary },
  expTotal: { fontSize: 13, fontWeight: "800", color: colors.error },
  // Compact header-level "+ Add" (replaces the old full-width dashed button).
  addExpBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    minHeight: 32,
    marginLeft: spacing.md,
  },
  linkText: { fontSize: 14, fontWeight: "800", color: colors.brand },
  // One-line optional section row (Route, Purchase, Expenses).
  collapseCard: { paddingVertical: spacing.xs },
  collapseHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 44 },
  optTag: { fontSize: 12, fontWeight: "600", color: colors.muted },
  collapseSummary: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceSecondary, maxWidth: 140 },
  totalPillValue: {
    fontFamily: monoFont,
    fontWeight: "800",
    fontSize: 18,
  },
  supRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  supLabel: { fontSize: 11.5, fontWeight: "600", color: colors.muted },
  supValue: { fontSize: 14.5, fontWeight: "700", color: colors.onSurface, marginTop: 1 },
  supHint: { fontSize: 12.5, fontWeight: "600", color: colors.success, marginBottom: spacing.sm },
  paymentSourceWrap: {
    marginTop: spacing.md,
    gap: 8,
  },
  saleBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: spacing.md,
  },
  paymentSourceLabel: {
    fontSize: 12,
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
    fontSize: 12,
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
    fontSize: 12,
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
