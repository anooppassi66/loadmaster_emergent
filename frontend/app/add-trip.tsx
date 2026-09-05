import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  addTrip,
  formatCurrency,
  getTrip,
  listCustomers,
  listDrivers,
  listMaterials,
  listVehicles,
  updateTrip,
} from "../src/store";
import type { Customer, Driver, Material, Vehicle } from "../src/types";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { BillPhotoField } from "../src/BillPhotoField";

export default function AddTripScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ customerId?: string; editId?: string }>();
  const editing = !!params.editId;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);

  const [customerId, setCustomerId] = useState<string | null>(
    params.customerId || null,
  );
  const [materialId, setMaterialId] = useState<string | null>(null);
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [dcNo, setDcNo] = useState("");
  const [billPhoto, setBillPhoto] = useState<string | undefined>(undefined);
  const [phone, setPhone] = useState("");
  const [qty, setQty] = useState("");
  const [rate, setRate] = useState("");
  const [cost, setCost] = useState("");
  const [dateText, setDateText] = useState(defaultDate());
  const [showCust, setShowCust] = useState(false);
  const [showMat, setShowMat] = useState(false);
  const [showVeh, setShowVeh] = useState(false);
  const [showDriver, setShowDriver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [c, m, v, dr] = await Promise.all([
      listCustomers(),
      listMaterials(),
      listVehicles(),
      listDrivers(),
    ]);
    setCustomers(c);
    setMaterials(m);
    setVehicles(v);
    setDrivers(dr);
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Load trip when editing
  useEffect(() => {
    if (!params.editId) return;
    (async () => {
      const t = await getTrip(params.editId!);
      if (!t) return;
      setCustomerId(t.customerId);
      setMaterialId(t.materialId);
      setVehicleId(t.vehicleId ?? null);
      setDriverId(t.driverId ?? null);
      setDcNo(t.dcNo);
      setBillPhoto(t.billPhoto);
      setPhone(t.phone || "");
      setQty(String(t.quantity));
      setRate(String(t.rate));
      setCost(t.costPerUnit != null ? String(t.costPerUnit) : "");
      setDateText(isoToDateText(t.date));
    })();
  }, [params.editId]);

  const amount = useMemo(() => {
    const q = parseFloat(qty);
    const r = parseFloat(rate);
    if (isNaN(q) || isNaN(r)) return 0;
    return +(q * r).toFixed(2);
  }, [qty, rate]);

  const custName = customers.find((c) => c.id === customerId)?.name;
  const matName = materials.find((m) => m.id === materialId)?.name;
  const vehNum = vehicles.find((v) => v.id === vehicleId)?.number;
  const driverName = drivers.find((d) => d.id === driverId)?.name;

  const onSave = async () => {
    if (!customerId) {
      setError("Please select a customer");
      return;
    }
    if (!materialId) {
      setError("Please select a material");
      return;
    }
    const q = parseFloat(qty);
    const r = parseFloat(rate);
    if (isNaN(q) || q <= 0) {
      setError("Enter a valid quantity");
      return;
    }
    if (isNaN(r) || r <= 0) {
      setError("Enter a valid rate");
      return;
    }
    const iso = parseDate(dateText);
    if (!iso) {
      setError("Enter date as DD-MM-YYYY");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      if (editing && params.editId) {
        await updateTrip(params.editId, {
          customerId,
          materialId,
          vehicleId: vehicleId || null,
          driverId: driverId || null,
          dcNo,
          billPhoto,
          phone,
          quantity: q,
          rate: r,
          amount,
          costPerUnit: cost ? parseFloat(cost) || 0 : undefined,
          date: iso,
        });
      } else {
        await addTrip({
          customerId,
          materialId,
          vehicleId: vehicleId || null,
          driverId: driverId || null,
          dcNo,
          billPhoto,
          phone,
          quantity: q,
          rate: r,
          amount,
          costPerUnit: cost ? parseFloat(cost) || 0 : undefined,
          date: iso,
        });
      }
      router.back();
    } catch (e: any) {
      setError(e?.message || "Failed to save trip");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader title={editing ? "Edit Trip" : "Add Trip"} subtitle={editing ? "Update delivery details" : "Log a new delivery"} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{ padding: spacing.lg, paddingBottom: 160 }}
          keyboardShouldPersistTaps="handled"
        >
          <SelectRow
            testID="add-trip-customer"
            label="Customer"
            value={custName}
            placeholder="Select customer"
            onPress={() => setShowCust(true)}
          />
          <DateField
            testID="add-trip-date"
            label="DC Date"
            value={dateText}
            onChange={setDateText}
          />
          <Field
            testID="add-trip-dcno"
            label="DC / No"
            placeholder="e.g. 57"
            value={dcNo}
            onChangeText={setDcNo}
            keyboardType="default"
          />
          <SelectRow
            testID="add-trip-material"
            label="Material"
            value={matName}
            placeholder="Select material"
            onPress={() => setShowMat(true)}
          />
          <Field
            testID="add-trip-phone"
            label="Phone (optional)"
            placeholder="e.g. 9704301743"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            mono
          />
          <BillPhotoField
            testID="add-trip-bill-photo"
            label="Bill Photo (optional)"
            value={billPhoto}
            onChange={setBillPhoto}
          />
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Field
                testID="add-trip-qty"
                label="Quantity"
                placeholder="0.00"
                value={qty}
                onChangeText={setQty}
                keyboardType="decimal-pad"
                mono
              />
            </View>
            <View style={{ width: spacing.md }} />
            <View style={{ flex: 1 }}>
              <Field
                testID="add-trip-rate"
                label="Rate (₹)"
                placeholder="0.00"
                value={rate}
                onChangeText={setRate}
                keyboardType="decimal-pad"
                mono
              />
            </View>
          </View>

          <Field
            testID="add-trip-cost"
            label="Cost per Unit (₹, optional)"
            placeholder="0.00"
            value={cost}
            onChangeText={setCost}
            keyboardType="decimal-pad"
            mono
          />

          <View style={styles.amountCard}>
            <Text style={styles.amountLabel}>Total Amount</Text>
            <Text testID="add-trip-amount" style={styles.amountValue}>
              {formatCurrency(amount)}
            </Text>
          </View>

          <SelectRow
            testID="add-trip-vehicle"
            label="Vehicle (optional)"
            value={vehNum}
            placeholder="Select vehicle"
            onPress={() => setShowVeh(true)}
          />
          <SelectRow
            testID="add-trip-driver"
            label="Driver (optional)"
            value={driverName}
            placeholder="Select driver"
            onPress={() => setShowDriver(true)}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.sm }]}>
          <Button
            testID="add-trip-save"
            label={saving ? "Saving..." : editing ? "Update Trip" : "Save Trip"}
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
        onSelect={setCustomerId}
        emptyText="No customers yet"
        onAddNew={() => router.push("/add-customer")}
      />
      <PickerModal
        visible={showMat}
        onClose={() => setShowMat(false)}
        title="Select Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={setMaterialId}
        emptyText="No materials yet"
        onAddNew={() => router.push("/add-material")}
      />
      <PickerModal
        visible={showVeh}
        onClose={() => setShowVeh(false)}
        title="Select Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={setVehicleId}
        emptyText="No vehicles yet"
        onAddNew={() => router.push("/add-vehicle")}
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
        onSelect={setDriverId}
        emptyText="No drivers yet"
        onAddNew={() => router.push("/add-driver")}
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
  row: { flexDirection: "row" },
  footer: {
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderTopColor: colors.border,
    borderTopWidth: 1,
  },
  error: { color: colors.error, marginTop: spacing.sm },
  amountCard: {
    backgroundColor: colors.brandTertiary,
    borderColor: colors.brandSecondary,
    borderWidth: 1,
    borderRadius: 12,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  amountLabel: { color: colors.onBrandTertiary, fontWeight: "700", fontSize: 13 },
  amountValue: {
    fontFamily: monoFont,
    color: colors.brand,
    fontWeight: "800",
    fontSize: 20,
  },
});
