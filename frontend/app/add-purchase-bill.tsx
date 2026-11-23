import { footerBar, footerPadBottom } from "../src/footerBar";
import { useLoadingPopup } from "../src/globalLoading";
import { KeyboardAvoidingView, KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { appAlert } from "../src/ActionPopup";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { AppText as Text } from "../src/AppText";
import { useSafeAreaInsets } from "../src/safeArea";
import Ionicons from "@react-native-vector-icons/ionicons";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import { ScreenHeader } from "../src/ScreenHeader";
import { withNativePickerSuspension } from "../src/AppLock";
import { colors, monoFont, radius, spacing, fieldLabelStyle } from "../src/theme";
import { Button, Field, SelectRow } from "../src/ui";
import { PickerModal } from "../src/Picker";
import { ActionSheet } from "../src/ActionSheet";
import { DateField } from "../src/DateField";
import { useToast } from "../src/Toast";
import { useFormDraft } from "../src/useFormDraft";
import {
  addPurchaseBill,
  clearAllBillPhotos,
  getCustomer,
  getPurchaseBill,
  StorageQuotaError,
  updatePurchaseBill,
  listVehicles,
} from "../src/store";
import type { Vehicle } from "../src/types";

/**
 * Compress + resize a picked image so the resulting base64 stays under
 * the browser's ~5 MB localStorage cap AND doesn't waste device storage
 * on native. Max width 1024 px, JPEG @ 60 %.
 */
async function compressNativeImage(uri: string): Promise<string | null> {
  try {
    const result = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1024 } }],
      {
        compress: 0.6,
        format: ImageManipulator.SaveFormat.JPEG,
        base64: true,
      },
    );
    if (result.base64) return `data:image/jpeg;base64,${result.base64}`;
    return null;
  } catch {
    return null;
  }
}

const CATEGORIES: { key: string; icon: string }[] = [
  { key: "Material", icon: "cube-outline" },
  { key: "Tyres", icon: "ellipse-outline" },
  { key: "Spare Parts", icon: "construct-outline" },
  { key: "Service", icon: "build-outline" },
  { key: "Repairs", icon: "hammer-outline" },
  { key: "Other", icon: "ellipsis-horizontal-circle-outline" },
];
const VEHICLE_CATS = ["Tyres", "Spare Parts", "Service", "Repairs"];

const GSTR2B_OPTIONS = [
  { id: "pending", label: "Pending" },
  { id: "verified", label: "Verified" },
];

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
function dmyFromDate(d: Date): string {
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()}`;
}
/** DateField speaks DD-MM-YYYY. Older saved rows may be ISO; normalize both
 *  to DD-MM-YYYY so the picker, list and reports render one format. */
function toDMY(value: string): string {
  const raw = (value || "").trim();
  const dmy = raw.match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (dmy) return `${pad2(parseInt(dmy[1], 10))}-${pad2(parseInt(dmy[2], 10))}-${dmy[3]}`;
  const ymd = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (ymd) return `${pad2(parseInt(ymd[3], 10))}-${pad2(parseInt(ymd[2], 10))}-${ymd[1]}`;
  const d = new Date(raw);
  return isNaN(d.getTime()) ? raw : dmyFromDate(d);
}
function todayDMY(): string {
  return dmyFromDate(new Date());
}

export default function AddPurchaseBillScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  // supplierId: opened from a Supplier ledger → seller prefilled & linked.
  // receive=1: opened from "Mark Received" → invoice section pre-opened.
  const params = useLocalSearchParams<{ editId?: string; supplierId?: string; receive?: string }>();
  const editing = !!params.editId;

  const [sellerName, setSellerName] = useState("");
  const [category, setCategory] = useState("Material");
  const [vehicleId, setVehicleId] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [showVehiclePicker, setShowVehiclePicker] = useState(false);
  const [paidDate, setPaidDate] = useState(() => todayDMY());
  const [invStatus, setInvStatus] = useState<"pending" | "received">("pending");
  const [gstin, setGstin] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(() => todayDMY());
  const [taxable, setTaxable] = useState("");
  const [total, setTotal] = useState("");
  const [gstr2b, setGstr2b] = useState<"pending" | "verified">("pending");
  const [note, setNote] = useState("");
  const [billPhoto, setBillPhoto] = useState<string | undefined>();
  const [showGstrPicker, setShowGstrPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  useLoadingPopup(saving, "Saving...");
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  // Preserve the in-progress bill across App Lock / process death
  // (client request, Oct 2026). Create mode only; billPhoto NOT drafted.
  const billDraft = useFormDraft(
    "add-purchase-bill",
    { sellerName, gstin, invoiceNo, invoiceDate, taxable, total, gstr2b, note, category, paidDate, invStatus, vehicleId },
    (d) => {
      if (d.sellerName !== undefined) setSellerName(String(d.sellerName));
      if (d.category !== undefined) setCategory(String(d.category));
      if (d.vehicleId !== undefined) setVehicleId(d.vehicleId ? String(d.vehicleId) : null);
      if (d.paidDate !== undefined) setPaidDate(String(d.paidDate));
      if (d.invStatus !== undefined) setInvStatus(d.invStatus === "received" ? "received" : "pending");
      if (d.gstin !== undefined) setGstin(String(d.gstin));
      if (d.invoiceNo !== undefined) setInvoiceNo(String(d.invoiceNo));
      if (d.invoiceDate !== undefined) setInvoiceDate(String(d.invoiceDate));
      if (d.taxable !== undefined) setTaxable(String(d.taxable));
      if (d.total !== undefined) setTotal(String(d.total));
      if (d.gstr2b !== undefined)
        setGstr2b(d.gstr2b as "pending" | "verified");
      if (d.note !== undefined) setNote(String(d.note));
    },
    { enabled: !editing },
  );

  useEffect(() => {
    listVehicles().then(setVehicles).catch(() => {});
  }, []);

  useEffect(() => {
    if (editing || !params.supplierId) return;
    getCustomer(params.supplierId).then((s) => {
      if (!s) return;
      setSellerName(s.name);
      if (s.gstin) setGstin(s.gstin);
    });
  }, [editing, params.supplierId]);

  useEffect(() => {
    if (!editing) return;
    (async () => {
      const b = await getPurchaseBill(params.editId!);
      if (!b) return;
      setSellerName(b.sellerName);
      setCategory(b.category || "Material");
      setVehicleId(b.vehicleId || null);
      setPaidDate(b.paidDate ? toDMY(b.paidDate) : toDMY(b.invoiceDate || b.createdAt));
      setInvStatus(params.receive === "1" || b.invoiceStatus !== "pending" ? "received" : "pending");
      setGstin(b.sellerGstin || "");
      setInvoiceNo(b.invoiceNo || "");
      setInvoiceDate(b.invoiceDate ? toDMY(b.invoiceDate) : todayDMY());
      setTaxable(b.taxableAmount ? String(b.taxableAmount) : "");
      setTotal(b.totalAmount ? String(b.totalAmount) : "");
      setGstr2b(b.gstr2bStatus === "verified" ? "verified" : "pending");
      setNote(b.note || "");
      setBillPhoto(b.billPhoto);
    })();
  }, [editing, params.editId, params.receive]);

  const validate = () => {
    const e: Record<string, string | undefined> = {};
    if (!sellerName.trim()) e.sellerName = "Vendor name is required";
    if (invStatus === "received") {
      if (!invoiceNo.trim()) e.invoiceNo = "Invoice number is required";
      if (!invoiceDate) e.invoiceDate = "Invoice date is required";
    }
    const tax = parseFloat(taxable);
    const tot = parseFloat(total);
    if (isNaN(tot) || tot <= 0) e.total = "Amount must be > 0";
    if (invStatus === "received" && !isNaN(tax) && tax > tot) e.taxable = "Taxable must be ≤ total";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  // Camera / Gallery chooser for the GST bill photo.
  const [photoChooser, setPhotoChooser] = useState(false);

  const onPickPhoto = async (fromCamera = false) => {
    // Web: use a hidden <input type="file"> + canvas resize for compression
    // so the base64 payload fits inside the ~5 MB localStorage quota.
    // The camera option adds `capture="environment"` so mobile browsers
    // open the camera instead of the file picker.
    if (Platform.OS === "web") {
      // Suspend App Lock for the WHOLE picker session — the mobile
      // browser hides the tab while its camera/file UI is open, which
      // the lock gate reads as "user left the app" (same fix as
      // BillPhotoField). The promise resolves only after the file is
      // processed or the picker is dismissed.
      return withNativePickerSuspension(
        () =>
          new Promise<void>((resolve) => {
            const input = document.createElement("input");
            input.type = "file";
            input.accept = "image/*";
            if (fromCamera) input.setAttribute("capture", "environment");
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              resolve();
            };
            input.addEventListener("cancel", done);
            const onFocusFallback = () => {
              // Give onchange a beat to deliver the file before
              // treating the session as dismissed.
              setTimeout(done, 1500);
              window.removeEventListener("focus", onFocusFallback);
            };
            window.addEventListener("focus", onFocusFallback);
            input.onchange = async (e: any) => {
              const file: File | undefined = e.target.files?.[0];
              if (!file) return done();
              setSaving(true);
              try {
                const raw: string = await new Promise((res, rej) => {
                  const r = new FileReader();
                  r.onload = () => res(String(r.result || ""));
                  r.onerror = rej;
                  r.readAsDataURL(file);
                });
                try {
                  const img: HTMLImageElement = await new Promise((res, rej) => {
                    const i = new window.Image();
                    i.onload = () => res(i);
                    i.onerror = rej;
                    i.src = raw;
                  });
                  const MAX_W = 1024;
                  const scale = Math.min(1, MAX_W / (img.width || MAX_W));
                  const w = Math.round((img.width || MAX_W) * scale);
                  const h = Math.round((img.height || MAX_W) * scale);
                  const canvas = document.createElement("canvas");
                  canvas.width = w;
                  canvas.height = h;
                  const ctx = canvas.getContext("2d");
                  if (!ctx) {
                    setBillPhoto(raw);
                    return;
                  }
                  ctx.drawImage(img, 0, 0, w, h);
                  const jpeg = canvas.toDataURL("image/jpeg", 0.6);
                  setBillPhoto(jpeg.length < raw.length ? jpeg : raw);
                } catch {
                  setBillPhoto(raw);
                }
              } finally {
                setSaving(false);
                done();
              }
            };
            input.click();
          }),
      );
    }
    setSaving(true);
    try {
      // Suppression spans the permission dialog AND the camera/gallery
      // intent so returning never hits the App Lock / Login screen.
      await withNativePickerSuspension(async () => {
        const perm = fromCamera
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          appAlert(
            "Permission needed",
            fromCamera
              ? "Allow camera access to snap the GST bill."
              : "Allow photo library access to attach the GST bill.",
          );
          return;
        }
        const res = fromCamera
          ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              quality: 0.7,
            });
        if (res.canceled || !res.assets?.[0]) return;
        const asset = res.assets[0];
        if (!asset.uri) return;
        const compressed = await compressNativeImage(asset.uri);
        setBillPhoto(compressed || asset.uri);
      });
    } finally {
      setSaving(false);
    }
  };

  const onSave = async () => {
    if (!validate()) return;
    setSaving(true);
    const rec = invStatus === "received";
    const payload = {
      sellerName: sellerName.trim(),
      category,
      vehicleId: VEHICLE_CATS.includes(category) ? vehicleId : null,
      paidDate: toDMY(paidDate),
      invoiceStatus: invStatus,
      sellerGstin: gstin.trim(),
      invoiceNo: rec ? invoiceNo.trim() : "",
      invoiceDate: rec ? toDMY(invoiceDate) : "",
      taxableAmount: rec ? parseFloat(taxable) || 0 : 0,
      totalAmount: parseFloat(total) || 0,
      gstr2bStatus: rec ? gstr2b : "pending",
      billPhoto,
      note: note.trim(),
    };
    const doSave = async () => {
      if (editing && params.editId) {
        await updatePurchaseBill(params.editId, payload);
        toast.success(params.receive === "1" ? "Invoice marked received" : "Entry updated");
      } else {
        await addPurchaseBill({ ...payload, supplierId: params.supplierId });
        toast.success(rec ? "Invoice saved" : "Saved — invoice pending");
      }
      billDraft.clear();
      router.back();
    };
    try {
      await doSave();
    } catch (e: any) {
      if (e instanceof StorageQuotaError || e?.name === "StorageQuotaError") {
        appAlert(
          "Storage is full",
          "Bill photos have filled up your device storage. Remove all saved bill photos to free space and save this bill?",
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
                } catch (err: any) {
                  toast.error(
                    err?.message || "Still couldn't save. Try deleting older records.",
                  );
                } finally {
                  setSaving(false);
                }
              },
            },
          ],
        );
      } else {
        toast.error(e?.message || "Could not save entry");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? (params.receive === "1" ? "Invoice Received" : "Edit Entry") : "Add Invoice Entry"}
        subtitle="Track vendor invoice & filing"
        fallbackHref="/purchase-bills"
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <KeyboardAwareScrollView
          bottomOffset={120}
          contentContainerStyle={{
            padding: spacing.lg,
            paddingBottom: insets.bottom + 120,
          }}
          keyboardShouldPersistTaps="handled"
        >
          <Field
            testID="pb-seller-name"
            label="Vendor / Supplier *"
            value={sellerName}
            onChangeText={setSellerName}
            placeholder="Supplier or shop name"
            error={errors.sellerName}
            autoCapitalize="words"
          />
          <Text style={fieldLabelStyle}>Category *</Text>
          <View style={styles.chips}>
            {CATEGORIES.map((c) => {
              const on = category === c.key;
              return (
                <Pressable
                  key={c.key}
                  testID={`pb-cat-${c.key.replace(/\s/g, "-").toLowerCase()}`}
                  onPress={() => setCategory(c.key)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Ionicons name={c.icon as any} size={14} color={on ? colors.onBrand : colors.onSurfaceSecondary} />
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>{c.key}</Text>
                </Pressable>
              );
            })}
          </View>
          {VEHICLE_CATS.includes(category) ? (
            <SelectRow
              testID="pb-vehicle"
              label="Vehicle"
              placeholder="Select vehicle"
              value={vehicles.find((v) => v.id === vehicleId)?.number || ""}
              onPress={() => setShowVehiclePicker(true)}
            />
          ) : null}
          <Field
            testID="pb-total"
            label="Amount Paid *"
            value={total}
            onChangeText={setTotal}
            placeholder="0.00"
            prefix="₹"
            keyboardType="decimal-pad"
            error={errors.total}
          />
          <DateField testID="pb-paid-date" label="Paid Date" value={paidDate} onChange={setPaidDate} />

          <Text style={fieldLabelStyle}>Invoice</Text>
          <View style={styles.statusRow}>
            {(["pending", "received"] as const).map((k) => {
              const on = invStatus === k;
              return (
                <Pressable
                  key={k}
                  testID={`pb-inv-${k}`}
                  onPress={() => setInvStatus(k)}
                  style={[styles.statusBtn, on && (k === "pending" ? styles.statusPendingOn : styles.statusReceivedOn)]}
                >
                  <Ionicons
                    name={k === "pending" ? "time-outline" : "checkmark-circle-outline"}
                    size={16}
                    color={on ? (k === "pending" ? colors.warningStrong : colors.success) : colors.muted}
                  />
                  <Text style={[styles.statusText, on && { color: k === "pending" ? colors.warningStrong : colors.success }]}>
                    {k === "pending" ? "Pending" : "Received"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {invStatus === "received" ? (
          <>
          <Field
            testID="pb-invoice-no"
            label="Invoice No. *"
            value={invoiceNo}
            onChangeText={setInvoiceNo}
            placeholder="Enter Invoice Number"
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
            testID="pb-seller-gstin"
            label="Vendor GSTIN"
            value={gstin}
            onChangeText={(t) => setGstin(t.toUpperCase())}
            placeholder="15-digit GSTIN"
            autoCapitalize="characters"
            maxLength={15}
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

          <Text style={fieldLabelStyle}>Invoice Photo</Text>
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
              onPress={() => setPhotoChooser(true)}
              style={({ pressed }) => [
                styles.upload,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Ionicons name="cloud-upload" size={20} color={colors.brandPrimary} />
              <Text style={styles.uploadText}>Upload Invoice</Text>
              <Text style={styles.uploadHint}>Camera or gallery — JPG / PNG</Text>
            </Pressable>
          )}
          </>
          ) : null}

          <ActionSheet
            visible={photoChooser}
            onClose={() => setPhotoChooser(false)}
            title="Invoice Photo"
            subtitle="Camera or gallery"
            testID="pb-photo-source"
            actions={[
              {
                key: "camera",
                label: "Take Photo",
                icon: "📷",
                tone: "brand",
                testID: "pb-photo-camera",
                onPress: () => onPickPhoto(true),
              },
              {
                key: "gallery",
                label: "Choose from Gallery",
                icon: "🖼️",
                testID: "pb-photo-gallery",
                onPress: () => onPickPhoto(false),
              },
            ]}
          />

          <Field
            testID="pb-note"
            label="Note"
            value={note}
            onChangeText={setNote}
            placeholder="Optional remarks"
            multiline
            numberOfLines={2}
          />
        </KeyboardAwareScrollView>

        <View
          style={[
            styles.footer,
            { paddingBottom: footerPadBottom(insets.bottom) },
          ]}
        >
          <Button singleLine
            testID="pb-save"
            label={editing ? (params.receive === "1" ? "Save Invoice" : "Update") : "Save"}
            onPress={onSave}
            disabled={saving}
            fullWidth
          />
        </View>
      </KeyboardAvoidingView>

      <PickerModal
        visible={showVehiclePicker}
        onClose={() => setShowVehiclePicker(false)}
        title="Vehicle"
        options={vehicles.map((v) => ({ id: v.id, label: v.number }))}
        onSelect={(id) => setVehicleId(id)}
      />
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
    fontSize: 12,
    fontWeight: "700",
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
  footer: { ...footerBar, },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.onSurfaceSecondary },
  chipTextOn: { color: colors.onBrand },
  statusRow: { flexDirection: "row", gap: 8, marginBottom: spacing.md },
  statusBtn: {
    flex: 1,
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  statusPendingOn: { borderColor: colors.warningStrong, backgroundColor: colors.warningBg },
  statusReceivedOn: { borderColor: colors.success, backgroundColor: colors.successBg },
  statusText: { fontSize: 14, fontWeight: "700", color: colors.muted },
});

// Suppress unused warnings
void monoFont;
