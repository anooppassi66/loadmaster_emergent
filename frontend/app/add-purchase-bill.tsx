import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Alert,
  Image,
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
import * as ImagePicker from "expo-image-picker";
import { ScreenHeader } from "../src/ScreenHeader";
import { colors, monoFont, radius, spacing } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import {
  addPurchaseBill,
  getPurchaseBill,
  updatePurchaseBill,
} from "../src/store";

const GSTR2B_OPTIONS = [
  { id: "pending", label: "Pending" },
  { id: "verified", label: "Verified" },
];

export default function AddPurchaseBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const params = useLocalSearchParams<{ editId?: string }>();
  const editing = !!params.editId;

  const [sellerName, setSellerName] = useState("");
  const [gstin, setGstin] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [taxable, setTaxable] = useState("");
  const [total, setTotal] = useState("");
  const [gstr2b, setGstr2b] = useState<"pending" | "verified">("pending");
  const [note, setNote] = useState("");
  const [billPhoto, setBillPhoto] = useState<string | undefined>();
  const [showGstrPicker, setShowGstrPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});

  useEffect(() => {
    if (!editing) return;
    (async () => {
      const b = await getPurchaseBill(params.editId!);
      if (!b) return;
      setSellerName(b.sellerName);
      setGstin(b.sellerGstin || "");
      setInvoiceNo(b.invoiceNo);
      setInvoiceDate(b.invoiceDate);
      setTaxable(b.taxableAmount ? String(b.taxableAmount) : "");
      setTotal(b.totalAmount ? String(b.totalAmount) : "");
      setGstr2b(b.gstr2bStatus === "verified" ? "verified" : "pending");
      setNote(b.note || "");
      setBillPhoto(b.billPhoto);
    })();
  }, [editing, params.editId]);

  const validate = () => {
    const e: Record<string, string | undefined> = {};
    if (!sellerName.trim()) e.sellerName = "Seller name is required";
    if (!invoiceNo.trim()) e.invoiceNo = "Invoice number is required";
    if (!invoiceDate) e.invoiceDate = "Invoice date is required";
    const tax = parseFloat(taxable);
    const tot = parseFloat(total);
    if (isNaN(tot) || tot <= 0) e.total = "Total amount must be > 0";
    if (!isNaN(tax) && tax > tot) e.taxable = "Taxable must be ≤ total";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const onPickPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(
        "Permission needed",
        "Allow photo library access to attach the GST bill.",
      );
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.55,
      base64: true,
    });
    if (!res.canceled && res.assets?.[0]) {
      const a = res.assets[0];
      const uri = a.base64 ? `data:image/jpeg;base64,${a.base64}` : a.uri;
      setBillPhoto(uri);
    }
  };

  const onSave = async () => {
    if (!validate()) return;
    setSaving(true);
    try {
      const payload = {
        sellerName: sellerName.trim(),
        sellerGstin: gstin.trim(),
        invoiceNo: invoiceNo.trim(),
        invoiceDate,
        taxableAmount: parseFloat(taxable) || 0,
        totalAmount: parseFloat(total) || 0,
        gstr2bStatus: gstr2b,
        billPhoto,
        note: note.trim(),
      };
      if (editing && params.editId) {
        await updatePurchaseBill(params.editId, payload);
        toast.success("Purchase bill updated");
      } else {
        await addPurchaseBill(payload);
        toast.success("Purchase bill added");
      }
      router.back();
    } catch (e: any) {
      toast.error(e?.message || "Could not save purchase bill");
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Purchase Bill" : "Add Purchase Bill"}
        fallbackHref="/purchase-bills"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + 120,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="pb-seller-name"
            label="Seller Name *"
            value={sellerName}
            onChangeText={setSellerName}
            placeholder="e.g. Sri Ram Cements"
            error={errors.sellerName}
            autoCapitalize="words"
          />
          <Field
            testID="pb-seller-gstin"
            label="Seller GSTIN"
            value={gstin}
            onChangeText={(t) => setGstin(t.toUpperCase())}
            placeholder="15-digit GSTIN"
            autoCapitalize="characters"
            maxLength={15}
          />
          <Field
            testID="pb-invoice-no"
            label="Invoice No. *"
            value={invoiceNo}
            onChangeText={setInvoiceNo}
            placeholder="e.g. INV-2024-123"
            error={errors.invoiceNo}
          />
          <DateField
            testID="pb-invoice-date"
            label="Invoice Date *"
            value={invoiceDate}
            onChange={setInvoiceDate}
            error={errors.invoiceDate}
          />
          <Field
            testID="pb-taxable"
            label="Taxable Amount"
            value={taxable}
            onChangeText={setTaxable}
            placeholder="0.00"
            keyboardType="decimal-pad"
            error={errors.taxable}
          />
          <Field
            testID="pb-total"
            label="Total Invoice Amount *"
            value={total}
            onChangeText={setTotal}
            placeholder="0.00"
            keyboardType="decimal-pad"
            error={errors.total}
          />
          <SelectRow
            testID="pb-gstr2b"
            label="GSTR-2B Status"
            placeholder="Pending"
            value={
              gstr2b === "verified" ? "Verified" : "Pending"
            }
            onPress={() => setShowGstrPicker(true)}
          />

          <Text style={styles.sectionTitle}>GST Bill Photo</Text>
          {billPhoto ? (
            <View style={styles.photoWrap}>
              <Image source={{ uri: billPhoto }} style={styles.photo} />
              <Pressable
                onPress={() => setBillPhoto(undefined)}
                style={styles.photoRemove}
                testID="pb-remove-photo"
              >
                <Ionicons name="close" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          ) : (
            <Pressable
              testID="pb-upload-photo"
              onPress={onPickPhoto}
              style={({ pressed }) => [
                styles.upload,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="cloud-upload" size={20} color={colors.brandPrimary} />
              <Text style={styles.uploadText}>Upload GST Bill</Text>
              <Text style={styles.uploadHint}>JPG / PNG from your gallery</Text>
            </Pressable>
          )}

          <Field
            testID="pb-note"
            label="Note"
            value={note}
            onChangeText={setNote}
            placeholder="Optional remarks"
            multiline
            numberOfLines={2}
          />
        </ScrollView>

        <View
          style={[
            styles.footer,
            { paddingBottom: insets.bottom + spacing.sm },
          ]}
        >
          <Button
            testID="pb-save"
            label={saving ? "Saving..." : editing ? "Update Bill" : "Save Bill"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      <PickerModal
        visible={showGstrPicker}
        onClose={() => setShowGstrPicker(false)}
        title="GSTR-2B Status"
        options={GSTR2B_OPTIONS}
        onSelect={(id) => setGstr2b(id as "pending" | "verified")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 11,
    fontWeight: "900",
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  upload: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    borderStyle: "dashed",
    alignItems: "center",
    gap: 4,
    marginBottom: spacing.sm,
  },
  uploadText: {
    fontWeight: "800",
    fontSize: 13,
    color: colors.brandPrimary,
  },
  uploadHint: {
    fontSize: 11,
    color: colors.muted,
  },
  photoWrap: {
    position: "relative",
    borderRadius: radius.md,
    overflow: "hidden",
    marginBottom: spacing.sm,
  },
  photo: {
    width: "100%",
    height: 220,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  photoRemove: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: "rgba(0,0,0,0.55)",
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    padding: spacing.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});

// Suppress unused warnings
void monoFont;
