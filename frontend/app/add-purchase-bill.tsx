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
} from "../src/store";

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
  const params = useLocalSearchParams<{ editId?: string; supplierId?: string }>();
  const editing = !!params.editId;

  const [sellerName, setSellerName] = useState("");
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
    { sellerName, gstin, invoiceNo, invoiceDate, taxable, total, gstr2b, note },
    (d) => {
      if (d.sellerName !== undefined) setSellerName(String(d.sellerName));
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
      setGstin(b.sellerGstin || "");
      setInvoiceNo(b.invoiceNo);
      setInvoiceDate(toDMY(b.invoiceDate));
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
    const payload = {
      sellerName: sellerName.trim(),
      sellerGstin: gstin.trim(),
      invoiceNo: invoiceNo.trim(),
      invoiceDate: toDMY(invoiceDate),
      taxableAmount: parseFloat(taxable) || 0,
      totalAmount: parseFloat(total) || 0,
      gstr2bStatus: gstr2b,
      billPhoto,
      note: note.trim(),
    };
    const doSave = async () => {
      if (editing && params.editId) {
        await updatePurchaseBill(params.editId, payload);
        toast.success("Purchase bill updated");
      } else {
        await addPurchaseBill({ ...payload, supplierId: params.supplierId });
        toast.success("Purchase bill added");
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
        toast.error(e?.message || "Could not save purchase bill");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.surfaceSecondary }}>
      <ScreenHeader
        title={editing ? "Edit Purchase Bill" : "Add Purchase Bill"}
        subtitle="Enter supplier invoice for GST input"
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
            label="Seller Name *"
            value={sellerName}
            onChangeText={setSellerName}
            placeholder="Enter Seller Name"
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

          <Text style={fieldLabelStyle}>GST Bill Photo</Text>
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
              <Text style={styles.uploadText}>Upload GST Bill</Text>
              <Text style={styles.uploadHint}>Camera or gallery — JPG / PNG</Text>
            </Pressable>
          )}

          <ActionSheet
            visible={photoChooser}
            onClose={() => setPhotoChooser(false)}
            title="GST Bill Photo"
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
            label={editing ? "Update Bill" : "Save Bill"}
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
});

// Suppress unused warnings
void monoFont;
