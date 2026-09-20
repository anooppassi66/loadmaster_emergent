import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, radius, spacing } from "../src/theme";
import { Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import { addTrip, listCustomers, listMaterials } from "../src/store";
import type { Customer, Material } from "../src/types";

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
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [customerId, setCustomerId] = useState<string | undefined>();
  const [materialId, setMaterialId] = useState<string | undefined>();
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
  const [showMaterialPicker, setShowMaterialPicker] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      const [c, m] = await Promise.all([listCustomers(), listMaterials()]);
      setCustomers(c);
      setMaterials(m);
    })();
  }, []);

  const customerName = customers.find((c) => c.id === customerId)?.name;
  const materialName = materials.find((m) => m.id === materialId)?.name;

  const onSave = async () => {
    if (!customerId) {
      toast.error("Pick a customer.");
      return;
    }
    if (!materialId) {
      toast.error("Pick a material.");
      return;
    }
    // Site Location is OPTIONAL in the fast create flow — it can be
    // filled in during the Loading step on Add Trip.
    if (!tripDate) {
      toast.error("Pick the trip date.");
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
    setSaving(true);
    try {
      // Save a Trip with status="new" — the Add Trip page's default
      // "editId" flow will let the user fill the rest later. Zero /
      // empty placeholders for required numeric fields; overwritten
      // during the Loading step.
      await addTrip({
        customerId,
        materialId,
        siteLandmark: siteLocation.trim(),
        siteLocation: siteLocation.trim(),
        dcNo: "",
        quantity: 0,
        rate: 0,
        amount: 0,
        date: isoDate,
        status: "new",
      } as any);
      toast.success("Trip created. Notification sent.");
      router.back();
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
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{
            padding: spacing.md,
            paddingBottom: insets.bottom + 100,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.card}>
            <SelectRow
              testID="new-trip-customer"
              label="Customer"
              value={customerName || "Select customer"}
              onPress={() => setShowCustomerPicker(true)}
            />
            <DateField
              testID="new-trip-date"
              label="Trip Date"
              value={tripDate}
              onChange={setTripDate}
            />
            <SelectRow
              testID="new-trip-material"
              label="Material"
              value={materialName || "Select material"}
              onPress={() => setShowMaterialPicker(true)}
            />
            <Field
              testID="new-trip-site"
              label="Site Location (optional)"
              placeholder="e.g. Site 3, Kondapur Circle"
              value={siteLocation}
              onChangeText={setSiteLocation}
              multiline
              numberOfLines={2}
            />
          </View>

          <Pressable
            testID="new-trip-create-btn"
            onPress={onSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.cta,
              (pressed || saving) && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
            <Text style={styles.ctaText}>
              {saving ? "Creating…" : "Create New Trip"}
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
              notification. Tap it to open the same trip in Add Trip
              and fill DC No, Vehicle, Driver, Purchase and Sale
              details. Saving there moves the trip into your existing
              Main Draft list — same trip, same id.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      <PickerModal
        visible={showCustomerPicker}
        onClose={() => setShowCustomerPicker(false)}
        title="Pick Customer"
        options={customers.map((c) => ({ id: c.id, label: c.name }))}
        onSelect={(id) => {
          setCustomerId(id);
          setShowCustomerPicker(false);
        }}
        testID="picker-new-trip-customer"
      />
      <PickerModal
        visible={showMaterialPicker}
        onClose={() => setShowMaterialPicker(false)}
        title="Pick Material"
        options={materials.map((m) => ({ id: m.id, label: m.name }))}
        onSelect={(id) => {
          setMaterialId(id);
          setShowMaterialPicker(false);
        }}
        testID="picker-new-trip-material"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.surfaceSecondary },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 4,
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
