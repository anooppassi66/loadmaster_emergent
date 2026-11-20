import { useLoadingPopup } from "./globalLoading";
/**
 * Trip flow bottom sheets — the Loading → End Trip workflow shared by
 * Trip Overview (admin / supervisor) and the Driver Dashboard.
 *
 *   StartTripSheet  — opened from a trip card's "Loading" button.
 *                     Fields in this exact order: Trip Date, Vehicle
 *                     Number, Select Driver, Driver Bhatta, Loading
 *                     Point (Google Maps picker), the shared Add Trip
 *                     PURCHASE QUANTITY card (PurchaseQuantityCard —
 *                     ⓘ info icon, M.Ton/KG toggle, Weigh Slip +
 *                     Royalty / E-Way Bill photos, qty & rate, Total
 *                     Cost pill), Start Trip button. Start Trip saves
 *                     everything, flips the trip to status="loading"
 *                     (button then reads "End Trip") and syncs via
 *                     updateTrip.
 *
 *   EndTripSheet    — opened from the "End Trip" button. Contains the
 *                     Site Location map picker and the Trip End button.
 *                     Trip End saves the site location and flips the
 *                     trip to status="completed" — only then does the
 *                     card show the "Save & Move to Draft" button.
 *
 * Both sheets reuse the app's existing design language: slide-up Modal,
 * grabber, bold title, close button, Field / SelectRow / PickerModal /
 * LocationPickerModal — no new visual styles beyond the sheet chrome.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  AppState,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Modal } from "./AppModal";
import { AppText as Text } from "./AppText";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useSafeAreaInsets } from "./safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, monoFont, radius, spacing } from "./theme";
import { Field, SelectRow } from "./ui";
import { PurchaseQuantityCard } from "./PurchaseQuantityCard";
import { MultiPhotoField } from "./MultiPhotoField";
import { podItemsPatch, purchasePhotosPatch, tripPodItems, tripPurchasePhotos, type PodItem } from "./BillPhotoPreview";
import { DateField } from "./DateField";
import { PickerModal } from "./Picker";
import {
  LocationPickerModal,
  type LocationPickerResult,
} from "./LocationPickerModal";
import {
  formatDcNo,
  addBhatta,
  addLoadingPoint,
  deleteBhatta,
  formatCurrency,
  listBhattas,
  listDriverAdvanceCards,
  listDrivers,
  listLoadingPoints,
  listVehicles,
  updateTrip,
} from "./store";
import { getCurrentCoordsDetailed, reverseGeocodeCoords, coordsLabel, haversineKm, isCoordsText, splitPlace } from "./geo";
import { apiAssignTripDc } from "./api";
import type { Driver, LoadingPoint, Trip, Vehicle } from "./types";
import { useToast } from "./Toast";

/* ------------------------------ Sheet chrome ---------------------------- */

function SheetShell({
  visible,
  title,
  onClose,
  testID,
  children,
  subtitle,
  footer,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  testID: string;
  children: ReactNode;
  /** Small muted context line under the title. */
  subtitle?: string;
  /** Sticky action bar pinned under the scroll area. */
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      avoidKeyboard
        statusBarTranslucent
        navigationBarTranslucent
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          testID={`${testID}-backdrop`}
          style={{ flex: 1 }}
          onPress={onClose}
        />
        <View
          testID={testID}
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom, spacing.sm) },
          ]}
        >
          <View style={styles.grabber} />
          <View style={styles.head}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.title}>{title}</Text>
              {subtitle ? (
                <Text style={styles.subtitle} numberOfLines={1} testID={`${testID}-subtitle`}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              testID={`${testID}-close`}
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [
                styles.closeBtn,
                pressed && { opacity: 0.8 },
              ]}
            >
              <Ionicons
                name="chevron-down"
                size={20}
                color={colors.onSurface}
              />
            </Pressable>
          </View>
          <KeyboardAwareScrollView
            bottomOffset={24}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: spacing.md, paddingTop: 2 }}
          >
            {children}
          </KeyboardAwareScrollView>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

/* ------------------------------- Helpers -------------------------------- */

function toKey(iso: string | undefined): string {
  const d = iso ? new Date(iso) : new Date();
  if (!iso || isNaN(d.getTime())) {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`;
  }
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function keyToDmy(key: string): string {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : key;
}

function dmyToKey(dmy: string): string | null {
  const m = dmy.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  return m
    ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`
    : null;
}

/* ----------------------------- Start Trip ------------------------------- */

export function StartTripSheet({
  visible,
  trip,
  onClose,
  onDone,
  lockDriver,
  startedBy,
  mode = "start",
}: {
  visible: boolean;
  trip: Trip | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
  /** When set (driver role), the driver row is locked to this driver. */
  lockDriver?: { id: string; name: string } | null;
  /** Stamped on the trip when a driver starts their own load. */
  startedBy?: { userId: string; name: string } | null;
  /** "start" (default) flips a new trip into loading; "edit" reopens the
   *  same sheet for a trip that is ALREADY loading — fixes entry mistakes
   *  (date/vehicle/driver/bhatta/loading point/purchase details) without
   *  changing status. Trip-linked bhatta stays idempotent either way. */
  mode?: "start" | "edit";
}) {
  const toast = useToast();
  const [dateKey, setDateKey] = useState("");
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [driverName, setDriverName] = useState("");
  const [bhattaAmt, setBhattaAmt] = useState("");
  const [lpId, setLpId] = useState<string | null>(null);
  const [lpName, setLpName] = useState("");
  const [lpLat, setLpLat] = useState<number | null>(null);
  const [lpLng, setLpLng] = useState<number | null>(null);
  const [purchaseQty, setPurchaseQty] = useState("");
  const [purchaseRate, setPurchaseRate] = useState("");
  const [purchasePhotos, setPurchasePhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving trip...");
  // Inline red errors for required fields — set on Start Trip press,
  // cleared one-by-one as the user fixes each field.
  const [errors, setErrors] = useState<{
    date?: string;
    vehicle?: string;
    driver?: string;
    loadingPoint?: string;
    purchaseQty?: string;
    purchaseRate?: string;
  }>({});

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  // Setter-only: the sheet keeps newly created pins in the local list so
  // a reopen shows them instantly, but never renders the list itself.
  const [, setLoadingPoints] = useState<LoadingPoint[]>([]);
  const [showVeh, setShowVeh] = useState(false);
  const [showDriverPicker, setShowDriverPicker] = useState(false);
  const [showMap, setShowMap] = useState(false);
  // GPS capture in progress for the "Use current location" action.
  const [capturingGps, setCapturingGps] = useState(false);
  useLoadingPopup(capturingGps, "Reading GPS...");

  // ── Payment Type — the Advance Payment vs Company Payment picker
  // follows the SELECTED driver's advance wallet (all roles, Oct 2026).
  const [paymentSource, setPaymentSource] = useState<"advance" | "admin_paid">(
    "advance",
  );
  const [driverAdvanceBalance, setDriverAdvanceBalance] = useState<
    number | null
  >(null);

  // (Re)load option lists + prefill every time the sheet opens.
  useEffect(() => {
    if (!visible || !trip) return;
    setDateKey(toKey(trip.date));
    setVehicleId(trip.vehicleId ?? null);
    setDriverId(lockDriver?.id ?? trip.driverId ?? null);
    setDriverName(lockDriver?.name ?? trip.driverName ?? "");
    setLpId(trip.loadingPointId ?? null);
    setLpName(trip.loadingPointName || "");
    setLpLat(trip.loadingLat ?? null);
    setLpLng(trip.loadingLng ?? null);
    setPurchaseQty(
      trip.purchaseQuantity != null ? String(trip.purchaseQuantity) : "",
    );
    setPurchaseRate(
      trip.purchaseRate != null ? String(trip.purchaseRate) : "",
    );
    setPurchasePhotos(tripPurchasePhotos(trip));
    // Restore the trip's saved payment source (same as Add Trip edit).
    setPaymentSource(
      trip.paymentSource === "admin_paid" ? "admin_paid" : "advance",
    );
    // Edit Loading: prefill the trip-linked bhatta so the amount can be
    // corrected (addBhatta updates that same record — never duplicates).
    if (mode === "edit") {
      listBhattas()
        .then((bs) => {
          const b = bs.find((x) => x.tripId === trip.id);
          setBhattaAmt(b ? String(b.amount) : "");
        })
        .catch(() => {});
    } else {
      setBhattaAmt("");
    }
    setErrors({});
    setBusy(false);
    setCapturingGps(false);
    Promise.all([listVehicles(), listDrivers(), listLoadingPoints()])
      .then(([v, d, lp]) => {
        setVehicles(v);
        setDrivers(d);
        setLoadingPoints(lp);
      })
      .catch(() => {});
    // Deps: lockDriver?.id (NOT the object) — the driver dashboard
    // reloads `driver` on every sync tick with a fresh object identity,
    // and a prefill re-run here would WIPE the fields the user just
    // entered (this exact race erased the loading point right after
    // "Use current location" saved it).
  }, [visible, trip, lockDriver?.id, lockDriver?.name, mode]);

  // Advance wallet — follows the SELECTED driver for EVERY role
  // (client rule, Oct 2026): as soon as a driver name is picked, the
  // driver's advance balance loads and — if it holds money — the
  // Payment Type input auto-shows for admin, supervisor and driver
  // alike. The purchase always draws from the wallet of the driver
  // who hauls the load, never the loader's own wallet.
  const effectiveDriverId = lockDriver?.id ?? driverId;
  useEffect(() => {
    if (!visible || !effectiveDriverId) return;
    (async () => {
      try {
        const cards = await listDriverAdvanceCards();
        const mine = cards.find((c) => c.driverId === effectiveDriverId);
        setDriverAdvanceBalance(mine?.remaining ?? null);
        // Empty wallet → lock to Company Payment so a stale "advance"
        // default can't ping an empty ledger (same rule as Add Trip).
        if ((mine?.remaining || 0) <= 0) setPaymentSource("admin_paid");
      } catch {
        /* offline — picker stays hidden */
      }
    })();
  }, [visible, effectiveDriverId]);

  // Shown only once a driver is selected AND their wallet holds money.
  const paymentTypeBalance = effectiveDriverId ? driverAdvanceBalance : null;
  const showPaymentType =
    !!effectiveDriverId &&
    paymentTypeBalance !== null &&
    paymentTypeBalance > 0;
  const purchaseAmount = useMemo(() => {
    const q = parseFloat(purchaseQty);
    const r = parseFloat(purchaseRate);
    if (isNaN(q) || isNaN(r)) return 0;
    return +(q * r).toFixed(2);
  }, [purchaseQty, purchaseRate]);

  // ---- Camera-survival draft ------------------------------------------
  // Android can KILL the app process while the camera/gallery is open,
  // which used to wipe the entire Loading form (photo included) and
  // drop the user on Login. We persist the form the instant the app
  // backgrounds, and restore it when the sheet reopens with a fresh
  // draft — so Loading → Camera → OK → back always keeps every field.
  // Drafts are cleared on successful save and on user-initiated close.
  const draftKey = trip ? `gsm:startTripDraft:${trip.id}` : null;
  const clearDraft = useCallback(() => {
    if (draftKey) AsyncStorage.removeItem(draftKey).catch(() => {});
  }, [draftKey]);

  // Persist on backgrounding (camera/permission screens included).
  useEffect(() => {
    if (!visible || !trip || !draftKey || Platform.OS === "web") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      const draft = {
        savedAt: Date.now(),
        dateKey,
        vehicleId,
        driverId,
        bhatta: bhattaAmt,
        lpName,
        lpLat,
        lpLng,
        purchaseQty,
        purchaseRate,
        purchasePhotos,
        paymentSource,
      };
      AsyncStorage.setItem(draftKey, JSON.stringify(draft)).catch(() => {});
    });
    return () => sub.remove();
  }, [
    visible,
    trip,
    draftKey,
    dateKey,
    vehicleId,
    driverId,
    bhattaAmt,
    lpName,
    lpLat,
    lpLng,
    purchaseQty,
    purchaseRate,
    purchasePhotos,
    paymentSource,
  ]);

  // Restore a draft left by a process death (only fresh < 30 min).
  // Declared AFTER the prefill effect above so restored values win.
  useEffect(() => {
    if (!visible || !trip || !draftKey) return;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(draftKey);
        if (!raw) return;
        const d = JSON.parse(raw);
        if (!d || Date.now() - (d.savedAt || 0) > 30 * 60 * 1000) {
          AsyncStorage.removeItem(draftKey).catch(() => {});
          return;
        }
        if (d.dateKey) setDateKey(d.dateKey);
        if (d.vehicleId) setVehicleId(d.vehicleId);
        if (d.driverId) setDriverId(d.driverId);
        if (d.bhatta != null) setBhattaAmt(d.bhatta);
        if (d.lpName) setLpName(d.lpName);
        if (d.lpLat != null) setLpLat(d.lpLat);
        if (d.lpLng != null) setLpLng(d.lpLng);
        if (d.purchaseQty != null) setPurchaseQty(d.purchaseQty);
        if (d.purchaseRate != null) setPurchaseRate(d.purchaseRate);
        if (Array.isArray(d.purchasePhotos) && d.purchasePhotos.length)
          setPurchasePhotos(d.purchasePhotos);
        if (d.paymentSource) setPaymentSource(d.paymentSource);
      } catch {
        /* corrupted draft — ignore */
      }
    })();
  }, [visible, trip, draftKey]);

  const vehicleLabel =
    vehicles.find((v) => v.id === vehicleId)?.number ||
    trip?.vehicleNumber ||
    "";

  const onLoadingMapSave = useCallback(
    async (r: LocationPickerResult) => {
      // Same behavior as Add Trip: the picked pin is persisted as a
      // saved Loading Point. Named from the resolved address; when no
      // address could be resolved (offline) the pin is named by its
      // coordinates — never a fake "Loading Point N".
      const hasAddr = !!(r.address && r.address.trim().length > 0);
      const autoName = hasAddr
        ? r.address.split(",")[0].trim().slice(0, 60)
        : coordsLabel(r.lat, r.lng);
      try {
        const created = await addLoadingPoint({
          name: autoName,
          lat: r.lat,
          lng: r.lng,
        });
        setLoadingPoints((prev) => [...prev, created]);
        setLpId(created.id);
        setLpName(created.name);
      } catch {
        // Offline create failed — keep the raw pin on the trip itself.
        setLpId(null);
        setLpName(autoName);
      }
      setLpLat(r.lat);
      setLpLng(r.lng);
      setErrors((e) => ({ ...e, loadingPoint: undefined }));
      setShowMap(false);
      if (!hasAddr) {
        toast.show("Pin saved — area name unavailable. Check internet.");
      }
    },
    [toast],
  );

  // "Use current location" — same convention as the Add Trip page:
  // capture the device GPS on tap (contextual permission request) and
  // auto-save it as a fresh Loading Point, selected in one go — no
  // map needed.
  const onUseCurrentLocation = useCallback(async () => {
    if (capturingGps) return;
    setCapturingGps(true);
    // Clear any previous error so the red text doesn't linger while we
    // retry.
    setErrors((e) => ({ ...e, loadingPoint: undefined }));
    try {
      const res = await getCurrentCoordsDetailed();
      if (!res.coords) {
        // Specific, actionable message — and it stays visible under the
        // input, not just a toast the driver can miss.
        setErrors((e) => ({
          ...e,
          loadingPoint:
            res.error === "denied"
              ? "Location permission blocked — allow Location for this app/browser and try again, or tap above to pick on the map."
              : res.error === "unsupported"
                ? "This device/browser doesn't support GPS — tap above to pick on the map."
                : "Couldn't read GPS — turn on device Location and try again, or tap above to pick on the map.",
        }));
        toast.error("Couldn't read your current location.");
        return;
      }
      const c = res.coords;
      // Reverse-geocode so the input shows the PLACE NAME (e.g.
      // "Kukatpally, Hyderabad"). When the name can't be resolved
      // (offline / provider down) the pin is saved under its raw
      // coordinates — never a fake "Loading Point N".
      const addr = await reverseGeocodeCoords(c.lat, c.lng);
      const autoName = addr
        ? addr.split(",").slice(0, 2).join(",").trim().slice(0, 60)
        : coordsLabel(c.lat, c.lng);
      try {
        const created = await addLoadingPoint({
          name: autoName,
          lat: c.lat,
          lng: c.lng,
        });
        setLoadingPoints((prev) => [...prev, created]);
        setLpId(created.id);
        setLpName(created.name);
      } catch {
        // Offline create failed — keep the raw pin on the trip itself.
        setLpId(null);
        setLpName(autoName);
      }
      setLpLat(c.lat);
      setLpLng(c.lng);
      setErrors((e) => ({ ...e, loadingPoint: undefined }));
      if (addr) {
        toast.success(`Saved as ${autoName}`);
      } else {
        toast.show("Pin saved — area name unavailable. Check internet.");
      }
    } finally {
      setCapturingGps(false);
    }
  }, [capturingGps, toast]);

  const onStart = useCallback(async () => {
    if (!trip || busy) return;
    const drvId = lockDriver?.id ?? driverId;
    // Every input is required (only Trip Bhatta and the two photos stay
    // optional). Each empty required field gets the red inline error;
    // the toast is just the summary nudge.
    const errs: typeof errors = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) errs.date = "Select the trip date";
    if (!vehicleId) errs.vehicle = "Select the vehicle number";
    if (!drvId) errs.driver = "Select the driver";
    if (lpLat == null || lpLng == null)
      errs.loadingPoint = "Pick the loading point on the map";
    if (!purchaseQty.trim() || isNaN(Number(purchaseQty)))
      errs.purchaseQty = "Enter the quantity";
    if (!purchaseRate.trim() || isNaN(Number(purchaseRate)))
      errs.purchaseRate = "Enter the rate";
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      toast.error("Fill all required fields marked *");
      return;
    }
    setBusy(true);
    try {
      const purchaseTonsQty = purchaseQty;
      const purchaseTonsRate = purchaseRate;
      await updateTrip(trip.id, {
        date: new Date(`${dateKey}T00:00:00`).toISOString(),
        vehicleId,
        driverId: drvId,
        loadingPointId: lpId,
        loadingPointName: lpName || undefined,
        loadingLat: lpLat,
        loadingLng: lpLng,
        purchaseQuantity: purchaseTonsQty ? Number(purchaseTonsQty) : undefined,
        purchaseRate: purchaseTonsRate ? Number(purchaseTonsRate) : undefined,
        ...purchasePhotosPatch(purchasePhotos),
        // Payment Type — EVERY role saves whose cash paid the seller
        // (client rule, Oct 2026): the picker follows the SELECTED
        // driver's advance wallet, and advanceWalletDriverId pins the
        // deduction to that driver's wallet so the loader's or
        // supervisor's own wallet never double-counts the purchase.
        paymentSource,
        advanceWalletDriverId: paymentSource === "advance" ? drvId : null,
        // Start flips the trip into "loading"; Edit keeps the current
        // status (an admin may fix loading details of a delivered trip).
        ...(mode === "start" ? { status: "loading" as const } : {}),
        ...(startedBy && mode === "start"
          ? { loadingByUserId: startedBy.userId, loadingByName: startedBy.name }
          : {}),
      });
      // Optional driver bhatta — same auto-entry convention as Add Trip
      // (trip-linked, so it counts as a load on the bhatta ledger).
      // addBhatta is idempotent for trip-linked rows: Edit Loading
      // updates the same record (and moves it to a corrected driver).
      const amt = Number(bhattaAmt) || 0;
      if (amt > 0) {
        const loadLabel = `${trip.dcNo ? `DC ${formatDcNo(trip.dcNo)}` : "Load"}${
          trip.customerName ? `  ${trip.customerName}` : ""
        }`;
        await addBhatta({
          driverId: drvId,
          date: dateKey,
          amount: amt,
          tripId: trip.id,
          tripLabel: loadLabel,
        });
      } else if (mode === "edit") {
        // Bhatta cleared during Edit Loading — remove the trip-linked
        // record entirely so the driver's ledger doesn't keep a stale load.
        const bs = await listBhattas();
        const b = bs.find((x) => x.tripId === trip.id);
        if (b) await deleteBhatta(b.id);
      }
      toast.success(mode === "edit" ? "Loading details updated" : "Trip started");
      await onDone();
      // Saved — the camera-survival draft is no longer needed.
      clearDraft();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Could not start the trip.");
      // Locked by the office meanwhile — refresh so the card shows the
      // real stage, and close the now-stale sheet.
      if (/locked after delivery/i.test(String(e?.message || ""))) {
        clearDraft();
        onClose();
        await onDone();
      }
    } finally {
      setBusy(false);
    }
  }, [
    trip,
    busy,
    lockDriver,
    driverId,
    dateKey,
    vehicleId,
    lpLat,
    lpLng,
    lpId,
    lpName,
    purchaseQty,
    purchaseRate,
    purchasePhotos,
    paymentSource,
    startedBy,
    bhattaAmt,
    mode,
    clearDraft,
    toast,
    onDone,
    onClose,
  ]);

  return (
    <SheetShell
      visible={visible}
      title={mode === "edit" ? "Edit Loading" : "Loading"}
      subtitle={[trip?.customerName, trip?.materialName].filter(Boolean).join(" · ") || undefined}
      onClose={() => {
        // User-initiated close = discard the camera-survival draft.
        clearDraft();
        onClose();
      }}
      testID="start-trip-sheet"
      footer={
        <View style={styles.footerRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.footerLabel}>Total Cost</Text>
            <Text
              testID="start-trip-total"
              style={styles.footerValue}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {formatCurrency(purchaseAmount)}
            </Text>
          </View>
          <Pressable
            testID="start-trip-submit"
            onPress={onStart}
            disabled={busy}
            style={({ pressed }) => [
              styles.primaryBtn,
              styles.footerBtn,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Text style={styles.primaryBtnText}>
              {mode === "edit" ? "Save Changes" : "Start Trip"}
            </Text>
            <Ionicons
              name={mode === "edit" ? "checkmark" : "arrow-forward"}
              size={16}
              color="#FFFFFF"
            />
          </Pressable>
        </View>
      }
    >
      {/* Field order is fixed by the client: Trip Date → Vehicle Number
          → Select Driver → Driver Bhatta → Loading Point → Purchase →
          Start Trip (sticky footer with the Total Cost). */}
      <View style={styles.groupCard}>
        <Text style={styles.sectionHead}>Vehicle &amp; Driver</Text>
        <DateField
          testID="start-trip-date"
          label="Trip Date *"
          value={keyToDmy(dateKey)}
          onChange={(dmy) => {
            const k = dmyToKey(dmy);
            if (k) setDateKey(k);
            setErrors((e) => ({ ...e, date: undefined }));
          }}
          error={errors.date}
        />
        <SelectRow
          compact
          testID="start-trip-vehicle"
          label="Vehicle Number *"
          value={vehicleLabel}
          placeholder="Select Vehicle Number"
          onPress={() => setShowVeh(true)}
          error={errors.vehicle}
        />
        {/* Driver + Bhatta side-by-side (2 columns, client request). */}
        <View style={{ flexDirection: "row", gap: spacing.sm }}>
          <View style={{ flex: 1 }}>
            <SelectRow
              compact
              showLock
              testID="start-trip-driver"
              label="Select Driver *"
              value={driverName}
              placeholder="Select Driver"
              locked={!!lockDriver}
              onPress={() => (lockDriver ? null : setShowDriverPicker(true))}
              error={errors.driver}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              compact
              testID="start-trip-bhatta"
              label="Trip Bhatta"
              prefix="₹"
              placeholder="0"
              value={bhattaAmt}
              onChangeText={(v) => setBhattaAmt(v.replace(/[^\d.]/g, ""))}
              keyboardType="decimal-pad"
              mono
            />
          </View>
        </View>
        {/* Edit Loading — changing the driver mid-trip moves the
            trip-linked bhatta & advance to the new driver. */}
        {mode === "edit" &&
        !lockDriver &&
        driverId &&
        trip?.driverId &&
        driverId !== trip.driverId ? (
          <View style={styles.warnBanner}>
            <Ionicons name="alert-circle-outline" size={16} color={colors.warningStrong} />
            <Text style={styles.warnBannerText}>
              Driver change — this trip&apos;s bhatta &amp; advance records
              will move to the newly selected driver.
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.groupCard}>
        <Text style={styles.sectionHead}>Loading Point *</Text>
        <View style={styles.lpRow}>
          <Pressable
            testID="start-trip-loading-point"
            onPress={() => setShowMap(true)}
            style={({ pressed }) => [
              styles.gpsPicker,
              { flex: 1, height: 46 },
              errors.loadingPoint ? styles.gpsPickerError : null,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons
              name={lpLat != null && lpLng != null ? "location" : "map-outline"}
              size={16}
              color={
                lpLat != null && lpLng != null ? colors.success : colors.muted
              }
            />
            <Text
              style={[
                styles.gpsPickerText,
                styles.lpText,
                lpLat == null && styles.gpsPickerPlaceholder,
              ]}
              numberOfLines={1}
            >
              {lpName ||
                (lpLat != null && lpLng != null
                  ? `${lpLat.toFixed(4)}, ${lpLng.toFixed(4)}`
                  : "Tap to pick on map")}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.muted} />
          </Pressable>
          {/* One-tap GPS select — icon button beside the picker. */}
          <Pressable
            testID="start-trip-use-current-location"
            onPress={onUseCurrentLocation}
            disabled={capturingGps}
            accessibilityRole="button"
            accessibilityLabel="Use current location"
            style={({ pressed }) => [
              styles.locBtn,
              pressed && { opacity: 0.7 },
            ]}
          >
            {capturingGps ? (
              <ActivityIndicator size="small" color={colors.brandPrimary} />
            ) : (
              <Ionicons name="locate-outline" size={20} color={colors.brandPrimary} />
            )}
          </Pressable>
        </View>
        {errors.loadingPoint ? (
          <Text
            style={styles.errorText}
            testID="start-trip-loading-point-error"
          >
            {errors.loadingPoint}
          </Text>
        ) : null}
      </View>
      {/* Purchase section — shared PURCHASE card in its "section" look. */}
      <PurchaseQuantityCard
        required
        variant="section"
        purchaseQty={purchaseQty}
        purchaseRate={purchaseRate}
        onChangePurchaseQty={(v) => {
          setPurchaseQty(v);
          setErrors((e) => ({ ...e, purchaseQty: undefined }));
        }}
        onChangePurchaseRate={(v) => {
          setPurchaseRate(v);
          setErrors((e) => ({ ...e, purchaseRate: undefined }));
        }}
        purchasePhotos={purchasePhotos}
        onChangePurchasePhotos={setPurchasePhotos}
        qtyError={errors.purchaseQty}
        rateError={errors.purchaseRate}
        tripId={trip?.id}
      >
        {/* Payment Type — follows the SELECTED driver's advance wallet. */}
        {showPaymentType ? (
          <View style={styles.paymentSourceWrap} testID="payment-source">
            <View style={styles.paymentHeaderRow}>
              <Text style={styles.paymentSourceLabel}>Payment Type</Text>
              <Text style={styles.advanceBalPill}>
                Balance: {formatCurrency(paymentTypeBalance ?? 0)}
              </Text>
            </View>
            <View style={styles.segment}>
              {(
                [
                  ["advance", "Advance Payment", "payment-source-advance"],
                  ["admin_paid", "Company Payment", "payment-source-admin"],
                ] as const
              ).map(([key, label, tid]) => {
                const on = paymentSource === key;
                return (
                  <Pressable
                    key={key}
                    testID={tid}
                    onPress={() => setPaymentSource(key)}
                    style={[styles.segmentBtn, on && styles.segmentBtnActive]}
                  >
                    <Text
                      style={[
                        styles.paymentSourceText,
                        on && styles.paymentSourceTextActive,
                      ]}
                    >
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            {paymentSource === "advance" &&
            paymentTypeBalance !== null &&
            purchaseAmount > paymentTypeBalance ? (
              <View style={[styles.warnBanner, styles.errBanner]}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.danger} />
                <Text style={[styles.warnBannerText, { color: colors.danger }]}>
                  Insufficient advance balance. {driverName || "The selected driver"} has only{" "}
                  {formatCurrency(paymentTypeBalance)}. Add a fresh advance of{" "}
                  {formatCurrency(purchaseAmount - paymentTypeBalance)} or
                  switch to Company Payment.
                </Text>
              </View>
            ) : (
              <Text style={styles.paymentSourceHint}>
                {paymentSource === "advance"
                  ? `${formatCurrency(purchaseAmount)} will be deducted from ${driverName || "the selected driver"}'s advance balance.`
                  : "This trip won't touch the driver's advance balance — company paid the seller directly."}
              </Text>
            )}
          </View>
        ) : null}
      </PurchaseQuantityCard>

      <PickerModal
        visible={showVeh}
        onClose={() => setShowVeh(false)}
        title="Vehicle Number"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => {
          setVehicleId(id);
          setErrors((e) => ({ ...e, vehicle: undefined }));
          setShowVeh(false);
        }}
        emptyText="No vehicles yet — add one from Manage → Vehicles"
        testID="start-trip-vehicle-picker"
      />
      <PickerModal
        visible={showDriverPicker}
        onClose={() => setShowDriverPicker(false)}
        title="Select Driver"
        options={drivers
          .filter((d) => !d.disabled || d.id === driverId)
          .map((d) => ({ id: d.id, label: d.name }))}
        onSelect={(id) => {
          setDriverId(id);
          setDriverName(drivers.find((d) => d.id === id)?.name || "");
          setErrors((e) => ({ ...e, driver: undefined }));
          setShowDriverPicker(false);
        }}
        emptyText="No drivers yet — add one from Manage → Drivers"
        testID="start-trip-driver-picker"
      />
      <LocationPickerModal
        visible={showMap}
        onClose={() => setShowMap(false)}
        onConfirm={onLoadingMapSave}
        title="Loading Point"
        initial={
          lpLat != null && lpLng != null
            ? { address: lpName, lat: lpLat, lng: lpLng }
            : null
        }
      />
    </SheetShell>
  );
}

/* ------------------------------ End Trip -------------------------------- */

export function EndTripSheet({
  visible,
  trip,
  onClose,
  onDone,
  mode = "end",
}: {
  visible: boolean;
  trip: Trip | null;
  onClose: () => void;
  onDone: () => void | Promise<void>;
  /** "end" (default) completes a loading trip; "edit" reopens the sheet
   *  for an ALREADY completed trip so site/date/photo mistakes can be
   *  fixed without touching the status. */
  mode?: "end" | "edit";
}) {
  const toast = useToast();
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [address, setAddress] = useState("");
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [busy, setBusy] = useState(false);
  useLoadingPopup(busy, "Saving trip...");
  const [locError, setLocError] = useState<string | null>(null);
  // POD (Proof of Delivery) photo — optional, restored when re-opening
  // the sheet for a trip that already has one.
  const [podItems, setPodItems] = useState<PodItem[]>([]);
  // GPS capture in progress for the "Use current location" action.
  const [capturingGps, setCapturingGps] = useState(false);
  // Unloading date — defaults to the trip day (end mode) or the saved
  // value (edit mode), so the ledger lands the delivery on the day the
  // material actually reached the site.
  const [unloadKey, setUnloadKey] = useState("");

  useEffect(() => {
    if (!visible || !trip) return;
    setLat(trip.deliveryLat ?? null);
    setLng(trip.deliveryLng ?? null);
    setAddress(trip.deliveryAddress || "");
    setPlaceId(trip.deliveryPlaceId ?? null);
    setPlaceName(trip.deliveryPlaceName ?? null);
    setPodItems(tripPodItems(trip));
    setUnloadKey(trip.unloadingDate || toKey(trip.date));
    setLocError(null);
    setBusy(false);
  }, [visible, trip]);

  // Older trips saved "17.48936, 78.39773" as the address — look the
  // place name up once so the field reads like a real place.
  useEffect(() => {
    if (!visible || lat == null || lng == null || !isCoordsText(address)) return;
    let alive = true;
    reverseGeocodeCoords(lat, lng).then((a) => {
      if (alive && a) setAddress(a);
    });
    return () => {
      alive = false;
    };
  }, [visible, lat, lng, address]);

  const onMapSave = useCallback((r: LocationPickerResult) => {
    setLat(r.lat);
    setLng(r.lng);
    setAddress(r.address || "");
    setPlaceId(r.placeId || null);
    setPlaceName(r.name || null);
    setLocError(null);
    setShowMap(false);
    toast.success("Site location saved");
  }, [toast]);

  // "Use current location" — one-tap GPS select, same option the Loading
  // sheet offers: capture device GPS (contextual permission request),
  // reverse-geocode to a place name, fill the site pin without opening
  // the map.
  const onUseCurrentLocation = useCallback(async () => {
    if (capturingGps) return;
    setCapturingGps(true);
    setLocError(null);
    try {
      const res = await getCurrentCoordsDetailed();
      if (!res.coords) {
        // Specific, actionable message that stays visible under the
        // input — not just a toast the driver can miss.
        setLocError(
          res.error === "denied"
            ? "Location permission blocked — allow Location for this app/browser and try again, or tap above to pick on the map."
            : res.error === "unsupported"
              ? "This device/browser doesn't support GPS — tap above to pick on the map."
              : "Couldn't read GPS — turn on device Location and try again, or tap above to pick on the map.",
        );
        toast.error("Couldn't read your current location.");
        return;
      }
      const c = res.coords;
      const addr = await reverseGeocodeCoords(c.lat, c.lng);
      setLat(c.lat);
      setLng(c.lng);
      // Fall back to the raw coordinates when the area name can't be
      // resolved (offline) — the field never stays silently empty.
      setAddress(addr || coordsLabel(c.lat, c.lng));
      setPlaceId(null);
      setPlaceName(null);
      if (addr) {
        toast.success("Current location captured");
      } else {
        toast.show("Location captured — area name unavailable. Check internet.");
      }
    } finally {
      setCapturingGps(false);
    }
  }, [capturingGps, toast]);

  const onEnd = useCallback(async () => {
    if (!trip || busy) return;
    if (lat == null || lng == null) {
      setLocError("Pick the site location on the map");
      toast.error("Pick the site location on the map.");
      return;
    }
    setBusy(true);
    try {
      await updateTrip(trip.id, {
        deliveryLat: lat,
        deliveryLng: lng,
        deliveryAddress: address || null,
        deliveryPlaceId: placeId,
        deliveryPlaceName: placeName,
        // POD (Proof of Delivery) photo — saved together with the site
        // pin, same as the Weigh Slip on the Loading sheet.
        ...podItemsPatch(podItems),
        // Keep the ledger-readable landmark in sync when it was empty.
        ...(!trip.siteLandmark && address
          ? { siteLandmark: address.split(",")[0].trim().slice(0, 60) }
          : {}),
        // Persist the Loading → End great-circle distance so draft
        // cards and ledgers can show KM without recomputing pins.
        ...(trip.loadingLat != null && trip.loadingLng != null
          ? {
              distanceKm: haversineKm(
                { lat: trip.loadingLat, lng: trip.loadingLng },
                { lat, lng },
              ),
            }
          : {}),
        // Unloading date — ledger day for the delivery. completedAt is
        // stamped once at Trip End and preserved by Edit Delivery.
        unloadingDate: unloadKey || toKey(trip.date),
        completedAt:
          mode === "edit" && trip.completedAt
            ? trip.completedAt
            : new Date().toISOString(),
        status: "completed",
      });
      // The DC number is born at Trip End (client spec, Oct 2026) — the
      // backend assigned it atomically inside the update above. Fetch it
      // straight away so THIS device shows the DC immediately; offline
      // this call throws and the number arrives with the next sync pull.
      try {
        const dc = await apiAssignTripDc(trip.id);
        if (dc) await updateTrip(trip.id, { dcNo: dc } as any);
      } catch {
        /* offline — the backend assigns on the sync push of the update */
      }
      toast.success(
        mode === "edit"
          ? "Delivery details updated"
          : "Trip ended — marked Completed",
      );
      await onDone();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || "Could not end the trip.");
    } finally {
      setBusy(false);
    }
  }, [trip, busy, lat, lng, address, placeId, placeName, podItems, unloadKey, mode, toast, onDone, onClose]);

  return (
    <SheetShell
      visible={visible}
      title={mode === "edit" ? "Edit Delivery" : "End Trip"}
      onClose={onClose}
      testID="end-trip-sheet"
    >
      {/* Site Location — same map-picker design as the Add Trip page. */}
      <View style={styles.groupCard}>
        <Text style={styles.gpsLabel}>Site Location *</Text>
        <Pressable
          testID="end-trip-sitelocation"
          onPress={() => setShowMap(true)}
          style={({ pressed }) => [
            styles.gpsPicker,
            lat != null && lng != null && styles.gpsPickerDone,
            locError ? styles.gpsPickerError : null,
            pressed && { opacity: 0.85 },
          ]}
        >
          <Ionicons
            name={lat != null && lng != null ? "location" : "map-outline"}
            size={16}
            color={lat != null && lng != null ? colors.success : colors.brand}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            {lat != null && lng != null && !isCoordsText(address) ? (
              <>
                <Text style={styles.gpsPickerText} numberOfLines={1} testID="end-trip-site-title">
                  {splitPlace(address).title}
                </Text>
                {splitPlace(address).sub ? (
                  <Text style={styles.gpsPickerSub} numberOfLines={1}>
                    {splitPlace(address).sub}
                  </Text>
                ) : null}
              </>
            ) : lat != null && lng != null ? (
              <>
                <Text style={styles.gpsPickerText} numberOfLines={1}>
                  {coordsLabel(lat, lng)}
                </Text>
                <Text style={styles.gpsPickerSub} numberOfLines={1}>
                  Finding place name… (updates when online)
                </Text>
              </>
            ) : (
              <Text style={[styles.gpsPickerText, styles.gpsPickerPlaceholder]} numberOfLines={1}>
                Tap to pick on map
              </Text>
            )}
          </View>
          {lat != null && lng != null ? (
            <Ionicons name="checkmark-circle" size={16} color={colors.success} />
          ) : (
            <Ionicons name="chevron-forward" size={14} color={colors.muted} />
          )}
        </Pressable>
        {/* "Use current location" — one-tap GPS select, same option the
            Loading sheet offers. */}
        <Pressable
          testID="end-trip-use-current-location"
          onPress={onUseCurrentLocation}
          disabled={capturingGps}
          hitSlop={6}
          style={({ pressed }) => [
            styles.useLocRow,
            pressed && { opacity: 0.7 },
          ]}
        >
          {(
            <Ionicons name="locate-outline" size={14} color={colors.brand} />
          )}
          <Text style={[styles.useLocText, { color: colors.brand }]}>
            {"Use current location"}
          </Text>
        </Pressable>
        {locError ? (
          <Text style={styles.errorText} testID="end-trip-sitelocation-error">
            {locError}
          </Text>
        ) : null}
        {/* Live Loading → End distance (great-circle). Shown as soon
            as the end pin is placed so the driver sees the trip
            length before saving. Needs the trip's loading pin to
            exist — otherwise skip the row. */}
        {(() => {
          const km =
            trip && trip.loadingLat != null && trip.loadingLng != null && lat != null && lng != null
              ? haversineKm(
                  { lat: trip.loadingLat, lng: trip.loadingLng },
                  { lat, lng },
                )
              : null;
          if (km == null) return null;
          return (
            <View style={styles.distanceRow} testID="end-trip-distance">
              <Ionicons name="git-commit-outline" size={14} color={colors.brand} />
              <Text style={styles.distanceText}>
                {km.toFixed(1)} km{" "}
                <Text style={styles.distanceApprox}>from loading point (approx)</Text>
              </Text>
            </View>
          );
        })()}
      </View>

      {/* Unloading Date — the ledger day for this delivery. Defaults to
          the trip day; the driver/admin can backdate when unloading
          actually happened on a different day. */}
      <DateField
        testID="end-trip-unloading-date"
        label="Unloading Date *"
        value={keyToDmy(unloadKey)}
        onChange={(dmy) => setUnloadKey(toKey(dmy))}
      />

      {/* POD — Proof of Delivery photo (optional). Same Choose Photo
          popup (Camera / Gallery) as the Weigh Slip on the Loading
          sheet, with AppLock suspension built in. */}
      <View style={styles.groupCard}>
        <MultiPhotoField
          label="POD Photos (optional)"
          titlePrefix="POD"
          items={podItems}
          onChange={setPodItems}
          testID="end-trip-pod"
        />
      </View>

      <Pressable
        testID="end-trip-submit"
        onPress={onEnd}
        disabled={busy}
        style={({ pressed }) => [
          styles.primaryBtn,
          pressed && { opacity: 0.85 },
        ]}
      >
        {(
          <>
            <Ionicons name="checkmark-circle" size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>
              {mode === "edit" ? "Save Changes" : "End Trip"}
            </Text>
          </>
        )}
      </Pressable>

      <LocationPickerModal
        visible={showMap}
        onClose={() => setShowMap(false)}
        onConfirm={onMapSave}
        title="Site Location"
        initial={
          lat != null && lng != null ? { address, lat, lng } : null
        }
      />
    </SheetShell>
  );
}

/* -------------------------------- Styles -------------------------------- */

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.45)",
    justifyContent: "flex-end",
    // Web: pin the modal above sticky headers.
    ...(Platform.OS === "web"
      ? ({
          position: "fixed",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 999,
        } as any)
      : {}),
  },
  sheet: {
    backgroundColor: colors.surface,
    maxHeight: "92%",
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  grabber: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: spacing.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  title: {
    fontSize: 16,
    fontWeight: "900",
    color: colors.onSurface,
    letterSpacing: -0.2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surfaceTertiary,
  },
  // ── Add Trip page design tokens (copied 1:1 so the popup inputs look
  // exactly like the Add Trip loading-step inputs). ──
  groupCard: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  gpsLabel: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    marginBottom: 6,
    letterSpacing: 0.2,
  },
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
  gpsPickerDone: { borderColor: colors.success },
  gpsPickerSub: { fontSize: 11.5, color: colors.muted, marginTop: 1 },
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
  gpsPickerError: {
    borderColor: colors.error,
    backgroundColor: colors.errorBg,
  },
  useLocRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
    alignSelf: "flex-start",
    paddingVertical: 4,
  },
  useLocText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.success,
  },
  errorText: {
    color: colors.error,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 6,
  },
  distanceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  distanceText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.onSurface,
  },
  distanceApprox: {
    color: colors.muted,
    fontWeight: "500",
  },
  // Payment Type block — copied 1:1 from the Add Trip page so the
  // Loading sheet shows the identical input.
  paymentSourceWrap: {
    marginTop: spacing.md,
    gap: 8,
  },
  paymentHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  paymentSourceLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.5,
    textTransform: "uppercase",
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
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: colors.brand,
    borderRadius: radius.md,
    paddingVertical: 12,
    marginTop: spacing.md,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 14,
  },
  subtitle: { fontSize: 12, color: colors.muted, fontWeight: "500", marginTop: 1 },
  sectionHead: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.2,
    marginBottom: spacing.sm,
  },
  lpRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  lpText: { fontFamily: undefined as any, fontSize: 14, fontWeight: "600" },
  locBtn: {
    width: 46,
    height: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 10,
    padding: 3,
  },
  segmentBtn: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentBtnActive: {
    backgroundColor: colors.surface,
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  warnBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: colors.warningBg,
    borderRadius: 8,
    padding: spacing.sm,
    marginTop: spacing.xs,
  },
  errBanner: { backgroundColor: colors.dangerBg },
  warnBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: "600",
    lineHeight: 17,
    color: colors.warningStrong,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    backgroundColor: colors.surface,
  },
  footerRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  footerLabel: { fontSize: 11.5, color: colors.muted, fontWeight: "600" },
  footerValue: {
    fontSize: 18,
    fontWeight: "800",
    color: colors.onSurface,
    fontFamily: monoFont,
  },
  footerBtn: { marginTop: 0, minHeight: 48, paddingHorizontal: spacing.xl },
});
