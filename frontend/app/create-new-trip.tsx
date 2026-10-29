import { useLoadingPopup } from "../src/globalLoading";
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import { addTrip, listCustomers, listMaterials, listTrips } from "../src/store";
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
    const selectedRows = matRows.filter((r) => r.materialId);
    if (selectedRows.length === 0) {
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
      for (const row of selectedRows) {
        for (let i = 0; i < row.count; i++) {
          await addTrip({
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
        }
      }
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
        title="Create New Trip"
        subtitle="Quick booking — loading details later"
        onBack={() => router.back()}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <KeyboardAwareScrollView
          bottomOffset={24}
          contentContainerStyle={{
            padding: spacing.md,
            paddingBottom: insets.bottom + 100,
            gap: spacing.lg,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <SelectRow
              testID="new-trip-customer"
              icon="person-outline"
              label="Customer *"
              value={customerName || "Select customer"}
              onPress={() => setShowCustomerPicker(true)}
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
                    hitSlop={6}
                    style={({ pressed }) => [
                      styles.siteBackLink,
                      pressed && { opacity: 0.7 },
                    ]}
                  >
                    <Ionicons name="list" size={12} color={colors.brandPrimary} />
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
            <View style={styles.matHeaderRow}>
              <Text style={styles.groupTitle}>MATERIALS & LOADS</Text>
              <Pressable
                testID="new-trip-add-material"
                onPress={addMaterialRow}
                style={({ pressed }) => [
                  styles.addMatBtn,
                  pressed && { opacity: 0.85 },
                ]}
              >
                <Ionicons name="add-circle" size={16} color={colors.brandPrimary} />
                <Text style={styles.addMatText}>Add</Text>
              </Pressable>
            </View>
            {matRows.map((row, idx) => (
              <View
                key={row.id}
                style={styles.matEntry}
                testID={`new-trip-material-row-${idx}`}
              >
                <SelectRow
                  testID={`new-trip-material-${idx}`}
                  icon="cube-outline"
                  label={`Material ${idx + 1} *`}
                  value={materialNameById(row.materialId) || "Select material"}
                  onPress={() => {
                    materialReturnRow.current = null;
                    setMaterialPickerRow(row.id);
                  }}
                />
                {row.materialId ? (
                  <View style={styles.matCountRow}>
                    <Text style={styles.matCountLabel}>Loads</Text>
                    <View style={styles.countStepperSmall}>
                      <Pressable
                        testID={`new-trip-count-minus-${idx}`}
                        onPress={() => setRowCount(row.id, row.count - 1)}
                        disabled={row.count <= 1}
                        style={({ pressed }) => [
                          styles.stepBtnSmall,
                          row.count <= 1 && { opacity: 0.4 },
                          pressed && row.count > 1 && { opacity: 0.85 },
                        ]}
                      >
                        <Ionicons name="remove" size={16} color={colors.brandPrimary} />
                      </Pressable>
                      <TextInput
                        testID={`new-trip-count-${idx}`}
                        style={styles.countInputSmall}
                        value={String(row.count)}
                        keyboardType="number-pad"
                        onChangeText={(v) => {
                          const digits = v.replace(/[^\d]/g, "");
                          setRowCount(row.id, digits ? parseInt(digits, 10) : 1);
                        }}
                      />
                      <Pressable
                        testID={`new-trip-count-plus-${idx}`}
                        onPress={() => setRowCount(row.id, row.count + 1)}
                        style={({ pressed }) => [
                          styles.stepBtnSmall,
                          pressed && { opacity: 0.85 },
                        ]}
                      >
                        <Ionicons name="add" size={16} color={colors.brandPrimary} />
                      </Pressable>
                    </View>
                    {matRows.length > 1 ? (
                      <Pressable
                        testID={`new-trip-remove-material-${idx}`}
                        onPress={() => removeMaterialRow(row.id)}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.matRemoveBtn,
                          pressed && { opacity: 0.7 },
                        ]}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.error} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.matCountRow}>
                    <Text style={styles.pickMatHint}>
                      Pick a material to enter loads.
                    </Text>
                    {matRows.length > 1 ? (
                      <Pressable
                        testID={`new-trip-remove-material-${idx}`}
                        onPress={() => removeMaterialRow(row.id)}
                        hitSlop={8}
                        style={({ pressed }) => [
                          styles.matRemoveBtn,
                          pressed && { opacity: 0.7 },
                        ]}
                      >
                        <Ionicons name="trash-outline" size={16} color={colors.error} />
                      </Pressable>
                    ) : null}
                  </View>
                )}
              </View>
            ))}
            <View style={styles.totalRow}>
              <View style={styles.totalLeft}>
                <View style={styles.totalThumb}>
                  <Ionicons name="layers" size={15} color={colors.brandPrimary} />
                </View>
                <Text style={styles.totalLabel}>TOTAL LOADS</Text>
              </View>
              <Text testID="new-trip-total-trips" style={styles.totalValue}>
                {totalTrips}
              </Text>
            </View>
            <Text style={styles.countHint}>
              Customer, date and site stay common. A DC number is generated
              only after Trip End — never at creation.
            </Text>
          </View>

          <Pressable
            testID="new-trip-create-btn"
            onPress={onSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.cta,
              pressed && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
            <Text style={styles.ctaText}>
              {totalTrips === 1
                  ? "Create New Trip"
                  : `Create ${totalTrips} Trips`}
            </Text>
          </Pressable>

          <View style={styles.helpCard}>
            <Ionicons
              name="information-circle"
              size={18}
              color={colors.brandPrimary}
            />
            <Text style={styles.helpText}>
              After creating, the admin and supervisor will get a
              notification. Tap it to open the same trip in Add Trip — the
              DC No is generated by the backend once the trip reaches Trip
              End; fill {isSupplier ? "" : "Vehicle, Driver, "}Purchase and Sale details there.
              Saving there moves the trip into your existing Main Draft
              list — same trip, same id.
            </Text>
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAvoidingView>

      {/* Site Location picker — previously-used locations, newest first.
          "Type new…" switches the field into free-text mode. The ✕ per
          row removes stale entries (persisted across sessions). */}
      <PickerModal
        visible={showSitePicker}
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
        onClose={() => setShowCustomerPicker(false)}
        title="Pick Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name, hint: c.gstin?.trim() ? `GSTIN: ${c.gstin.trim()}` : undefined }))}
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
    paddingVertical: 2,
  },
  siteBackLinkText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.brandPrimary,
  },
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
  },
  groupTitle: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.8,
    marginBottom: 6,
    textTransform: "uppercase",
  },
  matHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.sm,
  },
  addMatBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.brandTertiary,
  },
  addMatText: { fontSize: 12, fontWeight: "900", color: colors.brandPrimary },
  matEntry: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.sm,
    marginBottom: spacing.sm,
  },
  matCountRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: 2,
    minHeight: 40,
  },
  pickMatHint: {
    flex: 1,
    fontSize: 11,
    color: colors.muted,
    fontWeight: "600",
  },
  matCountLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.4,
    width: 42,
  },
  countStepperSmall: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  stepBtnSmall: {
    width: 40,
    height: 40,
    padding: 0,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
  },
  countInputSmall: {
    flex: 1,
    minWidth: 0,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    backgroundColor: colors.surface,
    textAlign: "center",
    textAlignVertical: "center",
    fontFamily: monoFont,
    fontSize: 16,
    // Semibold is enough for a small numeric count — 900 looked heavy.
    fontWeight: "600",
    color: colors.brandPrimary,
    paddingVertical: 0,
  },
  matRemoveBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    flexShrink: 0,
    backgroundColor: colors.errorBg,
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    paddingTop: spacing.sm,
    marginTop: 2,
  },
  totalLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  totalThumb: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.brandTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  totalLabel: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.onSurfaceSecondary,
    letterSpacing: 0.8,
  },
  totalValue: {
    fontFamily: monoFont,
    fontSize: 22,
    fontWeight: "900",
    color: colors.brandPrimary,
  },
  countHint: {
    fontSize: 11,
    color: colors.muted,
    lineHeight: 16,
    marginBottom: spacing.sm,
  },
  cta: {
    marginTop: spacing.lg,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  ctaText: {
    color: "#FFFFFF",
    fontWeight: "800",
    fontSize: 15,
    letterSpacing: 0.3,
  },
  helpCard: {
    marginTop: spacing.md,
    flexDirection: "row",
    gap: 8,
    backgroundColor: "#EFF6FF",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    padding: spacing.md,
  },
  helpText: {
    flex: 1,
    color: colors.onSurface,
    fontSize: 12,
    lineHeight: 18,
  },
});
