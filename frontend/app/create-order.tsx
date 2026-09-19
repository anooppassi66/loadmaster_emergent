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
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import { addOrder, listCustomers, listMaterials } from "../src/store";
import type { Customer, Material } from "../src/types";

/**
 * Create Order — minimal 4-field form:
 *   • Customer      (required, picked from existing list)
 *   • Order Date    (defaults to today, editable via DateField)
 *   • Material      (required, picked from existing list)
 *   • Site Location (required, free-text)
 *
 * No DC No / Loading Point / Delivery / Vehicle / Driver / Purchase
 * Qty / Bill Photo — those come later in the Loading step.
 */
export default function CreateOrderScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [customerId, setCustomerId] = useState<string | undefined>();
  const [materialId, setMaterialId] = useState<string | undefined>();
  const [siteLocation, setSiteLocation] = useState("");
  // Order date — default to today in ISO-date format (used by
  // DateField). Users can change it to a future/past date if needed.
  const today = new Date();
  const isoToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const [orderDate, setOrderDate] = useState(isoToday);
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
      toast.show("Pick a customer.", "error");
      return;
    }
    if (!materialId) {
      toast.show("Pick a material.", "error");
      return;
    }
    if (!siteLocation.trim()) {
      toast.show("Enter the site location.", "error");
      return;
    }
    if (!orderDate) {
      toast.show("Pick the order date.", "error");
      return;
    }
    setSaving(true);
    try {
      await addOrder({
        customerId,
        materialId,
        siteLocation: siteLocation.trim(),
        orderDate,
      });
      toast.show("Order created.", "success");
      router.back();
    } catch (e: any) {
      toast.show(e?.message || "Could not create order.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="Create Order"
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
              testID="order-customer"
              label="Customer"
              value={customerName || "Select customer"}
              onPress={() => setShowCustomerPicker(true)}
            />
            <DateField
              testID="order-date"
              label="Order Date"
              value={orderDate}
              onChange={setOrderDate}
            />
            <SelectRow
              testID="order-material"
              label="Material"
              value={materialName || "Select material"}
              onPress={() => setShowMaterialPicker(true)}
            />
            <Field
              testID="order-site"
              label="Site Location"
              placeholder="e.g. Site 3, Kondapur Circle"
              value={siteLocation}
              onChangeText={setSiteLocation}
              multiline
              numberOfLines={2}
            />
          </View>

          <Pressable
            testID="order-create-btn"
            onPress={onSave}
            disabled={saving}
            style={({ pressed }) => [
              styles.cta,
              (pressed || saving) && { opacity: 0.85 },
            ]}
          >
            <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
            <Text style={styles.ctaText}>
              {saving ? "Creating…" : "Create Order"}
            </Text>
          </Pressable>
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
        testID="picker-order-customer"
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
        testID="picker-order-material"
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
});

// Keep the Button import happy in case unused (linter).
void Button;
