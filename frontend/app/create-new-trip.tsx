import { useLoadingPopup } from "../src/globalLoading";
import { customerBadge } from "../src/gstin";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text, AppTextInput as TextInput } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, input, monoFont, radius, spacing } from "../src/theme";
import { footerBar, footerPadBottom, FOOTER_BTN_HEIGHT, FOOTER_BTN_RADIUS, FOOTER_GAP } from "../src/footerBar";
import { Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import { addTrip, listCustomers, listMaterials, listTrips, updateTrip } from "../src/store";
import { apiAssignTripDc } from "../src/api";
import { consumeLastAdded } from "../src/pickerHints";
import { useAuth } from "../src/auth";
import { useIsSupplier } from "../src/useIsSupplier";
import type { Customer, Material } from "../src/types";

type MatRow = { id: string; materialId?: string; count: number };
function newMatRow(seed: number): MatRow {
  return { id: `m${Date.now().toString(36)}_${seed}`, count: 1 };
}
function clampCount(n: number): number {
  return Math.max(1, Math.min(99, isNaN(n) ? 1 : n));
}


/**
 * Create New Trip — quick 4-field entry that creates a Trip in the
 * "new" status. Firing the create also sends an in-app notification
 * to both Admin and Supervisor roles (excluding the creator). Tapping
 * that notification deep-links to the existing Add Trip page
 * (`/add-trip?editId=<sameId>`) — every input field on the Add Trip
 * page stays exactly the way you're used to; nothing there was
 * changed.
 *
 * When the user finishes the Loading step on Add Trip and saves,
 * the trip's status is promoted to `draft` and it shows up in the
 * existing Main Draft Trips list — no separate draft section, no
 * duplicated trip.
 */
export default function CreateNewTripScreen() {
  const router = useRouter();
  const isSupplier = useIsSupplier();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const { user: me } = useAuth();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [customerId, setCustomerId] = useState<string | undefined>();
  const [matRows, setMatRows] = useState<MatRow[]>([newMatRow(0)]);
  const [siteLocation, setSiteLocation] = useState("");
  const [tripDate, setTripDate] = useState<string>(() => {
    // DateField expects DD-MM-YYYY (see /app/frontend/src/DateField.tsx).
    // Initializing with YYYY-MM-DD caused the field to render blank on
    // web because the internal parse() rejected the format.
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${d}-${m}-${y}`;
  });
  const [showCustomerPicker, setShowCustomerPicker] = useState(false);
  const [materialPickerRow, setMaterialPickerRow] = useState<string | null>(null);
  const [matErr, setMatErr] = useState(false);
  const materialReturnRow = useRef<string | null>(null);
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Creating trip...");
  // Site Location picker state — same dropdown-with-remove behaviour as
  // the Add Trip page: previously-used sites, newest first, ✕ per row
  // to drop stale entries, "Type new location…" for free text.
  const [pastSites, setPastSites] = useState<string[]>([]);
  const [hiddenSites, setHiddenSites] = useState<Set<string>>(new Set());
  const [showSitePicker, setShowSitePicker] = useState(false);
  const [siteTyped, setSiteTyped] = useState(false);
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

  useEffect(() => {
    (async () => {
      const [c, m, trips] = await Promise.all([
        listCustomers(),
        listMaterials(),
        listTrips(),
      ]);
      setCustomers(c);
      setMaterials(m);
      // Distinct previously-used site locations, most recent first.
      const seen = new Set<string>();
      const sites: string[] = [];
      const sorted = [...trips].sort((a, b) =>
        (b.createdAt || b.date || "").localeCompare(
          a.createdAt || a.date || "",
        ),
      );
      for (const t of sorted) {
        const s = (t.siteLandmark || t.siteLocation || "").trim();
        if (!s) continue;
        const key = s.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        sites.push(s);
        if (sites.length >= 50) break;
      }
      let hidden: Set<string> = new Set();
      try {
        const raw = await AsyncStorage.getItem("hidden_site_locations");
        if (raw) hidden = new Set(JSON.parse(raw));
      } catch {
        /* ignore corrupt cache */
      }
      setHiddenSites(hidden);
      setPastSites(sites.filter((s) => !hidden.has(s.toLowerCase())));
    })();
  }, []);

  // When returning from a "+ Add New" flow (launched from a picker's
  // Add New button), refresh the relevant list and pre-select the
  // freshly created record so the form keeps its momentum.
  useFocusEffect(
    useCallback(() => {
      const newCust = consumeLastAdded("customer");
      const newMat = consumeLastAdded("material");
      if (!newCust && !newMat) return;
      (async () => {
        if (newCust) {
          const c = await listCustomers();
          setCustomers(c);
          if (c.some((x) => x.id === newCust)) setCustomerId(newCust);
        }
        if (newMat) {
          const m = await listMaterials();
          setMaterials(m);
          if (m.some((x) => x.id === newMat)) {
            setMatRows((rows) => {
              const target =
                materialReturnRow.current ||
                rows.find((r) => !r.materialId)?.id ||
                rows[0]?.id;
              return rows.map((r) =>
                r.id === target ? { ...r, materialId: newMat } : r,
              );
            });
            materialReturnRow.current = null;
          }
        }
      })();
    }, []),
  );

  const customerName = customers.find((c) => c.id === customerId)?.name;
  const materialNameById = (id?: string) =>
    materials.find((m) => m.id === id)?.name;
  const totalTrips = matRows
    .filter((r) => r.materialId)
    .reduce((s, r) => s + (r.count || 0), 0);
  const setRowCount = (rowId: string, n: number) =>
    setMatRows((rows) =>
      rows.map((r) => (r.id === rowId ? { ...r, count: clampCount(n) } : r)),
    );
  const setRowMaterial = (rowId: string, materialId: string) => {
    if (matRows.some((r) => r.id !== rowId && r.materialId === materialId)) {
      toast.error("This material is already added — increase its load count.");
      return;
    }
    setMatRows((rows) =>
      rows.map((r) => (r.id === rowId ? { ...r, materialId } : r)),
    );
  };
  const addMaterialRow = () =>
    setMatRows((rows) => [...rows, newMatRow(rows.length)]);
  const removeMaterialRow = (rowId: string) =>
    setMatRows((rows) => {
      const next = rows.filter((r) => r.id !== rowId);
      return next.length > 0 ? next : [newMatRow(0)];
    });

  const onSave = async () => {
    if (!customerId) {
      toast.error("Pick a customer.");
      return;
    }
    // Site Location is REQUIRED (matches Add Trip's validation).
    if (!siteLocation.trim()) {
      toast.error("Enter the site location.");
      return;
    }
    if (!tripDate) {
      toast.error("Pick the trip date.");
      return;
    }
    if (matRows.length > 1 && matRows.some((r) => !r.materialId)) {
      setMatErr(true);
      toast.error("Select a material or remove the empty row.");
      return;
    }
    const selectedRows = matRows.filter((r) => r.materialId);
    if (selectedRows.length === 0) {
      setMatErr(true);
      toast.error("Pick at least one material.");
      return;
    }
    const chosen = new Set(selectedRows.map((r) => r.materialId));
    if (chosen.size !== selectedRows.length) {
      toast.error("Same material is listed twice — increase its load count instead.");
      return;
    }
    // tripDate is DD-MM-YYYY (from DateField). Convert to ISO for the
    // backend / list sorting.
    const dm = tripDate.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
    if (!dm) {
      toast.error("Trip date is invalid. Please re-pick.");
      return;
    }
    const isoDate = `${dm[3]}-${dm[2].padStart(2, "0")}-${dm[1].padStart(2, "0")}T12:00:00.000Z`;
    // DC numbers are NOT generated at creation (client spec, Oct 2026) —
    // the backend assigns one only when the trip reaches Trip End
    // (status "completed"). Quick-created trips stay DC-less until then.
    setSaving(true);
    try {
      // For each material row, create `row.count` separate trip records —
      // same customer/date/site, no DC number yet.
      const createdIds: string[] = [];
      for (const row of selectedRows) {
        for (let i = 0; i < row.count; i++) {
          const created = await addTrip({
            customerId,
            materialId: row.materialId,
            siteLandmark: siteLocation.trim(),
            siteLocation: siteLocation.trim(),
            dcNo: "",
            // GST customers are billed via GST invoice — no DC serial.
            gstTrip: customers.find((c) => c.id === customerId)?.customerType === "gst",
            quantity: 0,
            rate: 0,
            amount: 0,
            date: isoDate,
            status: "new",
            // Record who booked the trip so the Trips list can show
            // "Created by …" to the admin (was previously unset here,
            // leaving the line missing on quick-created trips).
            createdByUserId: me?.id || null,
          } as any);
          createdIds.push(created.id);
        }
      }
      // Central DC sequence: the server numbers each booked load in order.
      // Fetch the numbers now so they show at once (offline → next sync).
      (async () => {
        for (const id of createdIds) {
          for (let i = 0; i < 3; i++) {
            try {
              const dc = await apiAssignTripDc(id);
              if (dc) await updateTrip(id, { dcNo: dc } as any);
              break;
            } catch {
              await new Promise((r) => setTimeout(r, 1000));
            }
          }
        }
      })();
      toast.success(
        totalTrips === 1
          ? "Trip created. Notification sent."
          : `${totalTrips} trips created. Notifications sent.`,
      );
      if (router.canGoBack()) router.back();
      else router.replace("/(tabs)/trips");
    } catch (e: any) {
      toast.error(e?.message || "Could not create trip.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="New Trip"
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: spacing.xl,
            gap: spacing.lg,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.card, styles.detailsCard]}>
            <Text style={[styles.groupTitle, { marginBottom: spacing.md }]}>TRIP DETAILS</Text>
            <SelectRow
              testID="new-trip-customer"
              icon="person-outline"
              label="Customer *"
              value={customerName || "Select customer"}
              onPress={() => {
                setShowCustomerPicker(true);
                // Lists may still be empty if the first sync was finishing when the page opened.
                listCustomers().then(setCustomers);
              }}
            />
            <DateField
              testID="new-trip-date"
              icon="calendar-outline"
              label="Trip Date *"
              value={tripDate}
              onChange={setTripDate}
            />
            {siteTyped ? (
              <View>
                <Field
                  testID="new-trip-site"
                  icon="business-outline"
                  label="Site Location *"
                  placeholder="Enter Site Location"
                  value={siteLocation}
                  onChangeText={setSiteLocation}
                  multiline
                  numberOfLines={2}
                />
                {pastSites.length > 0 ? (
                  <Pressable
                    testID="new-trip-site-back-to-list"
                    onPress={() => setSiteTyped(false)}
                    hitSlop={10}
                    style={({ pressed }) => [
                      styles.siteBackLink,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="list" size={14} color={colors.brand} />
                    <Text style={styles.siteBackLinkText}>
                      Pick from recent locations
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : (
              <SelectRow
                testID="new-trip-site"
                icon="business-outline"
                label="Site Location *"
                value={siteLocation}
                placeholder="Tap to pick a recent location"
                onPress={() => setShowSitePicker(true)}
              />
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.groupTitle}>MATERIALS & LOADS</Text>
            {matRows.map((row, idx) => {
              const picked = !!row.materialId;
              const showErr = matErr && !picked;
              return (
                <View
                  key={row.id}
                  style={[styles.matEntry, idx > 0 && styles.matEntryDivider]}
                  testID={`new-trip-material-row-${idx}`}
                >
                  <View style={styles.matEntryHead}>
                    <Text style={styles.matEntryLabel}>Material {idx + 1}</Text>
                    {matRows.length > 1 ? (
                      <Pressable
                        testID={`new-trip-remove-material-${idx}`}
                        onPress={() => removeMaterialRow(row.id)}
                        hitSlop={8}
                        accessibilityLabel={`Remove material ${idx + 1}`}
                        style={({ pressed }) => [styles.matRemoveBtn, pressed && { opacity: 0.6 }]}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.error} />
                      </Pressable>
                    ) : null}
                  </View>
                  <View style={styles.matLine}>
                    <Pressable
                      testID={`new-trip-material-${idx}`}
                      onPress={() => {
                        materialReturnRow.current = null;
                        setMaterialPickerRow(row.id);
                        listMaterials().then(setMaterials);
                      }}
                      style={({ pressed }) => [
                        styles.matSelect,
                        showErr && { borderColor: colors.error },
                        pressed && { opacity: 0.85 },
                      ]}
                    >
                      <Ionicons name="cube-outline" size={16} color={colors.onSurfaceSecondary} />
                      <Text
                        style={[styles.matSelectText, !picked && { color: colors.muted }]}
                        numberOfLines={1}
                      >
                        {materialNameById(row.materialId) || "Select material"}
                      </Text>
                      <Ionicons name="chevron-down" size={16} color={colors.muted} />
                    </Pressable>
                    <View style={[styles.stepper, !picked && { opacity: 0.45 }]}>
                      <Pressable
                        testID={`new-trip-count-minus-${idx}`}
                        onPress={() => setRowCount(row.id, row.count - 1)}
                        disabled={!picked || row.count <= 1}
                        hitSlop={4}
                        style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }]}
                      >
                        <Ionicons
                          name="remove"
                          size={18}
                          color={row.count <= 1 ? colors.muted : colors.brand}
                        />
                      </Pressable>
                      <TextInput
                        testID={`new-trip-count-${idx}`}
                        style={styles.countInput}
                        value={String(row.count)}
                        editable={picked}
                        keyboardType="number-pad"
                        onChangeText={(v) => {
                          const digits = v.replace(/[^\d]/g, "");
                          setRowCount(row.id, digits ? parseInt(digits, 10) : 1);
                        }}
                      />
                      <Pressable
                        testID={`new-trip-count-plus-${idx}`}
                        onPress={() => setRowCount(row.id, row.count + 1)}
                        disabled={!picked}
                        hitSlop={4}
                        style={({ pressed }) => [styles.stepBtn, pressed && { opacity: 0.6 }]}
                      >
                        <Ionicons name="add" size={18} color={colors.brand} />
                      </Pressable>
                    </View>
                  </View>
                  {showErr ? (
                    <Text style={styles.matErrText} testID={`new-trip-material-error-${idx}`}>
                      Select a material or remove this row
                    </Text>
                  ) : null}
                </View>
              );
            })}
            <Pressable
              testID="new-trip-add-material"
              onPress={addMaterialRow}
              style={({ pressed }) => [styles.addMatBtn, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="add" size={18} color={colors.brand} />
              <Text style={styles.addMatText}>Add another material</Text>
            </Pressable>
          </View>

        </KeyboardAwareScrollView>
        <View style={[styles.footer, { paddingBottom: footerPadBottom(insets.bottom) }]}>
          <View style={styles.totalBox}>
            <Text style={styles.totalLabel}>Total loads</Text>
            <Text testID="new-trip-total-trips" style={styles.totalValue}>
              {totalTrips}
            </Text>
          </View>
          <Pressable
            testID="new-trip-create-btn"
            onPress={onSave}
            disabled={saving}
            style={({ pressed }) => [styles.cta, (pressed || saving) && { opacity: 0.85 }]}
          >
            <Text style={styles.ctaText} numberOfLines={1}>
              {totalTrips <= 1 ? "Book Trip" : `Book ${totalTrips} Trips`}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* Site Location picker — previously-used locations, newest first.
          "Type new…" switches the field into free-text mode. The ✕ per
          row removes stale entries (persisted across sessions). */}
      <PickerModal
        visible={showSitePicker}
        selectedId={siteLocation}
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
          setSiteLocation(id);
          setSiteTyped(false);
        }}
        onRemoveOption={hideSite}
        emptyText="No past locations yet — type a new one"
        testID="picker-new-trip-site"
      />

      <PickerModal
        visible={showCustomerPicker}
        selectedId={customerId}
        onClose={() => setShowCustomerPicker(false)}
        title="Pick Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, badge: customerBadge(c), subtitle: c.phone || undefined }))}
        onSelect={(id) => {
          setCustomerId(id);
          setShowCustomerPicker(false);
        }}
        onAddNew={() =>
          router.push({
            pathname: "/add-customer",
            params: { pickerReturn: "1" },
          } as any)
        }
        testID="picker-new-trip-customer"
      />
      <PickerModal
        visible={materialPickerRow !== null}
        onClose={() => setMaterialPickerRow(null)}
        title="Pick Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          if (materialPickerRow) setRowMaterial(materialPickerRow, id);
          setMaterialPickerRow(null);
        }}
        onAddNew={() => {
          materialReturnRow.current = materialPickerRow;
          setMaterialPickerRow(null);
          router.push({
            pathname: "/add-material",
            params: { pickerReturn: "1" },
          } as any);
        }}
        testID="picker-new-trip-material"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  siteBackLink: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-end",
    marginTop: 4,
    marginRight: spacing.sm,
    paddingVertical: 6,
  },
  siteBackLinkText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.brand,
  },
  root: { flex: 1, backgroundColor: colors.surfaceHome },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  // Fields already carry their own 12px bottom margin, so no extra gap here.
  detailsCard: { gap: 0, paddingBottom: spacing.xs },
  groupTitle: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
    letterSpacing: 0.6,
    marginBottom: 0,
    textTransform: "uppercase",
  },
  matEntry: { paddingVertical: spacing.sm },
  matEntryDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
  matEntryHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 28,
    marginBottom: 6,
  },
  matEntryLabel: { fontSize: 12, fontWeight: "600", color: colors.muted },
  matRemoveBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  matLine: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  matSelect: {
    flex: 1,
    minWidth: 0,
    height: input.height,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: input.radius,
    borderWidth: 1,
    borderColor: input.borderColor,
    backgroundColor: colors.surface,
  },
  matSelectText: { flex: 1, fontSize: 15, fontWeight: "600", color: colors.onSurface },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    height: input.height,
    borderRadius: input.radius,
    borderWidth: 1,
    borderColor: input.borderColor,
    backgroundColor: colors.surface,
    overflow: "hidden",
  },
  stepBtn: { width: 40, height: input.height, alignItems: "center", justifyContent: "center" },
  countInput: {
    width: 40,
    height: input.height,
    textAlign: "center",
    textAlignVertical: "center",
    fontFamily: monoFont,
    fontSize: 16,
    fontWeight: "700",
    color: colors.onSurface,
    paddingVertical: 0,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.divider,
  },
  matErrText: { marginTop: 6, fontSize: 12, fontWeight: "600", color: colors.error },
  addMatBtn: {
    marginTop: spacing.xs,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.brand,
    backgroundColor: colors.surface,
  },
  addMatText: { fontSize: 14, fontWeight: "700", color: colors.brand },
  footer: { ...footerBar, flexDirection: "row", alignItems: "center", gap: FOOTER_GAP },
  totalBox: { minWidth: 88 },
  totalLabel: { fontSize: 12, fontWeight: "600", color: colors.onSurfaceSecondary },
  totalValue: { fontFamily: monoFont, fontSize: 18, fontWeight: "800", color: colors.onSurface, marginTop: 1 },
  cta: {
    flex: 1,
    height: FOOTER_BTN_HEIGHT,
    borderRadius: FOOTER_BTN_RADIUS,
    backgroundColor: colors.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaText: { color: colors.onBrand, fontWeight: "700", fontSize: 15 },
});
